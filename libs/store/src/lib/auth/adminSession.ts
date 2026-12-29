import {
	clearServerIssuedToken,
	fetchSessionRefresh,
	getSessionUserId,
	isAllowedHost,
	isExplicitlyLoggedOutInStorage,
	isJwtExpired,
	isRefreshRefused,
	isSameSessionAccount,
	isServerIssuedTokenFresh,
	noteServerIssuedToken,
	persistSessionTokens,
	publishSessionUpdate,
	readStoredSession,
	withSessionRecoveryLock
} from '@mezon/transport';
import type { GetThunkAPI } from '@reduxjs/toolkit';
import { createAsyncThunk } from '@reduxjs/toolkit';
import type { AuthState, ISession } from './auth.slice';
import { authActions } from './auth.slice';

export type AdminSessionContext = Pick<GetThunkAPI<unknown>, 'getState' | 'dispatch'>;

export const ADMIN_SESSION_EXPIRED_ERROR = 'AdminSessionExpiredError';

const pendingRefreshes = new WeakMap<AdminSessionContext['getState'], { session: ISession; promise: Promise<ISession> }>();
// Trust a token just issued by the server despite local clock skew, as the chat recovery path does.
const SERVER_TOKEN_TRUST_MS = 5 * 60 * 1000;
const REFRESH_REFUSAL_CONFIRM_MS = 1000;
const MAX_REJECTED_TOKENS = 32;
const serverTokens = new WeakMap<AdminSessionContext['getState'], { token: string; receivedAt: number }>();
const rejectedTokens = new WeakMap<AdminSessionContext['getState'], Set<string>>();

const readSession = (context: AdminSessionContext) => (context.getState() as { auth: AuthState }).auth.session;

function isTrustedApiUrl(candidate: string | undefined): string | null {
	const trimmed = candidate?.trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
		if (typeof isAllowedHost === 'function' && !isAllowedHost(parsed.hostname)) {
			return null;
		}
		return trimmed.replace(/\/+$/, '');
	} catch {
		return null;
	}
}

function hasDifferentOrigin(urlA: string, urlB: string): boolean {
	try {
		return new URL(urlA).origin !== new URL(urlB).origin;
	} catch {
		return urlA !== urlB;
	}
}

export function getAdminApiUrl(session?: Pick<ISession, 'api_url'> | null): string {
	const host = process.env.NX_CHAT_APP_API_HOST?.trim();
	const port = process.env.NX_CHAT_APP_API_PORT?.trim();
	const scheme = process.env.NX_CHAT_APP_API_SECURE === 'true' ? 'https' : 'http';
	if (host) {
		return port ? `${scheme}://${host}:${port}` : `${scheme}://${host}`;
	}
	return isTrustedApiUrl(session?.api_url) || '';
}

function createSessionExpiredError(message = 'Your session has expired. Please sign in again.'): Error {
	const error = new Error(message);
	error.name = ADMIN_SESSION_EXPIRED_ERROR;
	return error;
}

export function isAdminSessionExpiredError(error: unknown): boolean {
	return Boolean(error && typeof error === 'object' && (error as { name?: string }).name === ADMIN_SESSION_EXPIRED_ERROR);
}

const isSameAdminSession = isSameSessionAccount;

const hasSameCredentials = (candidate: ISession, session: ISession) =>
	(candidate.token?.trim() || '') === (session.token?.trim() || '') &&
	(candidate.refresh_token?.trim() || '') === (session.refresh_token?.trim() || '');

function createSessionChangedError(): Error {
	return new Error('Your session has changed. Please try again.');
}

function markRejectedToken(context: AdminSessionContext, token: string | undefined): void {
	const trimmed = token?.trim();
	if (!trimmed) return;
	serverTokens.delete(context.getState);
	if (typeof clearServerIssuedToken === 'function') {
		clearServerIssuedToken(trimmed);
	}
	let set = rejectedTokens.get(context.getState);
	if (!set) {
		set = new Set<string>();
		rejectedTokens.set(context.getState, set);
	}
	if (set.has(trimmed)) {
		set.delete(trimmed);
	} else if (set.size >= MAX_REJECTED_TOKENS) {
		const oldest = set.values().next().value;
		if (oldest !== undefined) {
			set.delete(oldest);
		}
	}
	set.add(trimmed);
}

function isTokenRejected(context: AdminSessionContext, token: string | undefined): boolean {
	const trimmed = token?.trim();
	return Boolean(trimmed && rejectedTokens.get(context.getState)?.has(trimmed));
}

function clearStoredSessionIfMatching(expiredSession: ISession): void {
	try {
		if (typeof localStorage === 'undefined') return;
		const raw = localStorage.getItem('persist:auth');
		if (!raw) return;
		const outer = JSON.parse(raw);
		const stored = readStoredSession() as ISession | null;
		if (stored && (!isSameAdminSession(stored, expiredSession) || (stored.token?.trim() || '') !== (expiredSession.token?.trim() || ''))) {
			return;
		}
		outer.session = 'null';
		outer.isLogin = 'false';
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch {
		return;
	}
}

export function expireAdminSession(context: AdminSessionContext, session: ISession, message?: string): never {
	const current = readSession(context);
	const stored = readStoredSession() as ISession | null;
	// A late response must not sign out a session that has since been replaced or refreshed.
	if (current && isSameAdminSession(current, session)) {
		const matchesCurrent = hasSameCredentials(current, session);
		const matchesStoredWithStaleRedux =
			!hasFreshToken(context, current) && Boolean(stored && isSameAdminSession(stored, session) && hasSameCredentials(stored, session));
		if (matchesCurrent || matchesStoredWithStaleRedux) {
			// A sibling tab can update storage with a newer access token or different account before its event reaches this store.
			if (stored && (!isSameAdminSession(stored, session) || (stored.token?.trim() || '') !== (session.token?.trim() || ''))) {
				throw createSessionChangedError();
			}
			markRejectedToken(context, current.token);
			markRejectedToken(context, session.token);
			if (typeof clearServerIssuedToken === 'function') {
				clearServerIssuedToken(current.token);
				clearServerIssuedToken(session.token);
			}
			clearStoredSessionIfMatching(session);
			context.dispatch(authActions.resetSession());
			publishSessionUpdate(null, 'logout');
		}
	}
	throw Object.assign(createSessionExpiredError(message), { status: 401 });
}

function hasFreshToken(context: AdminSessionContext, session: ISession): boolean {
	const token = session.token?.trim();
	if (!token || isTokenRejected(context, token)) return false;
	const issued = serverTokens.get(context.getState);
	return (
		(issued?.token === token && Date.now() - issued.receivedAt < SERVER_TOKEN_TRUST_MS) ||
		(typeof isServerIssuedTokenFresh === 'function' && isServerIssuedTokenFresh(token, SERVER_TOKEN_TRUST_MS)) ||
		!isJwtExpired(token)
	);
}

function mergeRenewedAdminSession(
	current: ISession,
	tokens: { token: string; refresh_token: string; api_url?: string; id_token?: string; user_id?: string }
): ISession {
	const safeApiUrl = isTrustedApiUrl(tokens.api_url) ?? current.api_url;
	const cleanRenewedUserId = tokens.user_id?.trim() && tokens.user_id.trim() !== '0' ? tokens.user_id.trim() : undefined;
	const cleanCurrentUserId = current.user_id?.trim() && current.user_id.trim() !== '0' ? current.user_id.trim() : undefined;
	const derivedUserId =
		cleanRenewedUserId ??
		cleanCurrentUserId ??
		(typeof getSessionUserId === 'function'
			? (getSessionUserId({ token: tokens.token, refresh_token: tokens.refresh_token }) ?? undefined)
			: undefined);
	return {
		...current,
		...tokens,
		api_url: safeApiUrl,
		...(derivedUserId ? { user_id: derivedUserId } : {})
	};
}

export async function getAdminSession(context: AdminSessionContext, { rejectedSession }: { rejectedSession?: ISession } = {}): Promise<ISession> {
	let session = readSession(context);
	if (!session) {
		throw createSessionExpiredError();
	}
	if (typeof isExplicitlyLoggedOutInStorage === 'function' && isExplicitlyLoggedOutInStorage()) {
		markRejectedToken(context, session.token);
		if (typeof clearServerIssuedToken === 'function') {
			clearServerIssuedToken(session.token);
		}
		context.dispatch(authActions.resetSession());
		publishSessionUpdate(null, 'logout');
		throw createSessionExpiredError();
	}
	if (rejectedSession) {
		if (!isSameAdminSession(session, rejectedSession)) {
			throw createSessionChangedError();
		}
		// A server rejection overrides both the JWT expiry and the clock-skew trust window.
		markRejectedToken(context, rejectedSession.token);
	}
	const storedOnEntry = readStoredSession() as ISession | null;
	if (storedOnEntry) {
		if (!isSameAdminSession(storedOnEntry, session)) {
			throw createSessionChangedError();
		}
		if (!hasSameCredentials(storedOnEntry, session) && hasFreshToken(context, storedOnEntry)) {
			session = storedOnEntry;
			context.dispatch(authActions.updateSession(storedOnEntry));
		}
	}
	if (hasFreshToken(context, session)) {
		return session;
	}
	if (!session.refresh_token?.trim()) {
		expireAdminSession(context, session);
	}

	const pending = pendingRefreshes.get(context.getState);
	if (pending && isSameAdminSession(pending.session, session)) {
		return pending.promise;
	}

	// Read before queuing as well: a logout can remove storage before its event reaches Redux.
	let hadStoredSession = Boolean(readStoredSession());

	const readLatestSession = (): ISession => {
		const current = readSession(context);
		if (typeof isExplicitlyLoggedOutInStorage === 'function' && isExplicitlyLoggedOutInStorage()) {
			throw createSessionChangedError();
		}
		const stored = readStoredSession() as ISession | null;
		if (!isSameAdminSession(current, session) || (stored && !isSameAdminSession(stored, session)) || (hadStoredSession && !stored)) {
			throw createSessionChangedError();
		}
		hadStoredSession ||= Boolean(stored);
		// A second sibling refresh may reach storage before its event updates Redux. Prefer
		// those credentials to an intermediate Redux token, but keep a fresh local update
		// when storage still contains the original request's session.
		if (stored && !hasSameCredentials(stored, session) && hasFreshToken(context, stored)) return stored;
		if (hasFreshToken(context, current)) return current;
		if (stored && hasFreshToken(context, stored)) return stored;
		// Redux may already have received a newer session while persistence is still pending.
		return !hasSameCredentials(current, session) ? current : (stored ?? current);
	};

	const adoptFreshSession = (latest: ISession): ISession | null => {
		if (!hasFreshToken(context, latest)) return null;
		const stored = readStoredSession() as ISession | null;
		if (!stored || !hasSameCredentials(stored, latest)) {
			persistSessionTokens(latest);
		}
		const currentRedux = readSession(context);
		if (!currentRedux || !hasSameCredentials(currentRedux, latest) || currentRedux.session_id !== latest.session_id) {
			context.dispatch(authActions.updateSession(latest));
			publishSessionUpdate(latest, 'refresh');
		}
		return latest;
	};

	const commitRenewedSession = (
		current: ISession,
		tokens: { token: string; refresh_token: string; api_url?: string; id_token?: string; user_id?: string }
	): ISession => {
		const nextSession = mergeRenewedAdminSession(current, tokens);
		if (!isSameAdminSession(nextSession, session)) throw createSessionChangedError();
		const receivedAt = Date.now();
		serverTokens.set(context.getState, { token: tokens.token, receivedAt });
		if (typeof noteServerIssuedToken === 'function') {
			noteServerIssuedToken(tokens.token, receivedAt);
		}
		persistSessionTokens(nextSession);
		context.dispatch(authActions.updateSession(nextSession));
		publishSessionUpdate(nextSession, 'refresh');
		return nextSession;
	};

	const requestRefresh = async (candidate: ISession, refreshToken: string) => {
		const primaryUrl = getAdminApiUrl(candidate);
		const serverKey = process.env.NX_CHAT_APP_API_KEY?.trim() || '';
		let result = await fetchSessionRefresh(primaryUrl, serverKey, refreshToken, !!candidate.is_remember);
		if (result.status === 0 && !result.tokens) {
			const fallbackUrl = isTrustedApiUrl(candidate.api_url);
			if (fallbackUrl && (!primaryUrl || hasDifferentOrigin(fallbackUrl, primaryUrl))) {
				result = await fetchSessionRefresh(fallbackUrl, serverKey, refreshToken, !!candidate.is_remember);
			}
		}
		return result;
	};

	type PhaseOneResult = { kind: 'done'; session: ISession } | { kind: 'confirm_refusal' };

	const promise = (async (): Promise<ISession> => {
		const phaseOne = await withSessionRecoveryLock(async (): Promise<PhaseOneResult> => {
			const refreshSession = readLatestSession();
			const fresh = adoptFreshSession(refreshSession);
			if (fresh) return { kind: 'done', session: fresh };
			const refreshToken = refreshSession.refresh_token?.trim();
			if (!refreshToken) expireAdminSession(context, refreshSession);

			const { status, tokens } = await requestRefresh(refreshSession, refreshToken);
			const latest = readLatestSession();
			const recovered = adoptFreshSession(latest);
			if (recovered) return { kind: 'done', session: recovered };

			if (tokens) {
				return { kind: 'done', session: commitRenewedSession(latest, tokens) };
			}

			const siblingRotatedRefresh = Boolean(latest.refresh_token?.trim() && latest.refresh_token.trim() !== refreshToken);
			if (isRefreshRefused(status) && (!isJwtExpired(refreshToken) || siblingRotatedRefresh)) {
				return { kind: 'confirm_refusal' };
			}

			if (!hasSameCredentials(latest, refreshSession)) throw createSessionChangedError();
			if (isRefreshRefused(status)) {
				expireAdminSession(context, latest, `SessionRefresh HTTP ${status}`);
			}
			throw new Error(status === 200 ? 'SessionRefresh returned an invalid access token' : `SessionRefresh HTTP ${status}`);
		});

		if (phaseOne.kind === 'done') {
			return phaseOne.session;
		}

		// Release the Web Lock while waiting so a sibling tab holding/awaiting the lock can finish persisting rotated tokens.
		await new Promise((resolve) => setTimeout(resolve, REFRESH_REFUSAL_CONFIRM_MS));

		return withSessionRecoveryLock(async (): Promise<ISession> => {
			let refreshSession = readLatestSession();
			const recoveredAfterWait = adoptFreshSession(refreshSession);
			if (recoveredAfterWait) return recoveredAfterWait;
			const retryToken = refreshSession.refresh_token?.trim();
			if (!retryToken) expireAdminSession(context, refreshSession);

			let { status, tokens } = await requestRefresh(refreshSession, retryToken);
			let current = readLatestSession();
			const recovered = adoptFreshSession(current);
			if (recovered) return recovered;

			// If a sibling tab rotated refresh_token while this confirmation request was in flight, try the rotated token once.
			if (!tokens && current.refresh_token?.trim() && current.refresh_token.trim() !== retryToken) {
				refreshSession = current;
				({ status, tokens } = await requestRefresh(refreshSession, refreshSession.refresh_token.trim()));
				current = readLatestSession();
				const recoveredFinal = adoptFreshSession(current);
				if (recoveredFinal) return recoveredFinal;
			}

			if (!tokens) {
				if (!hasSameCredentials(current, refreshSession)) throw createSessionChangedError();
				if (isRefreshRefused(status)) {
					expireAdminSession(context, current, `SessionRefresh HTTP ${status}`);
				}
				throw new Error(status === 200 ? 'SessionRefresh returned an invalid access token' : `SessionRefresh HTTP ${status}`);
			}
			return commitRenewedSession(current, tokens);
		});
	})();

	pendingRefreshes.set(context.getState, { session, promise });
	try {
		return await promise;
	} finally {
		if (pendingRefreshes.get(context.getState)?.promise === promise) {
			pendingRefreshes.delete(context.getState);
		}
	}
}

export const ensureAdminSession = createAsyncThunk<ISession, void, { rejectedMeta: { error: { toast: boolean } } }>(
	'auth/ensureAdminSession',
	async (_, context) => {
		try {
			return await getAdminSession(context);
		} catch (error) {
			return context.rejectWithValue(error, { error: { toast: false } });
		}
	}
);
