import {
	fetchSessionRefresh,
	isJwtExpired,
	isRefreshRefused,
	isSameSessionAccount,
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
const serverTokens = new WeakMap<AdminSessionContext['getState'], { token: string; receivedAt: number }>();
const rejectedTokens = new WeakMap<AdminSessionContext['getState'], string>();

const readSession = (context: AdminSessionContext) => (context.getState() as { auth: AuthState }).auth.session;

export function getAdminApiUrl(): string {
	const scheme = process.env.NX_CHAT_APP_API_SECURE === 'true' ? 'https' : 'http';
	return `${scheme}://${process.env.NX_CHAT_APP_API_HOST}:${process.env.NX_CHAT_APP_API_PORT}`;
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
	candidate.token === session.token && candidate.refresh_token === session.refresh_token;

function createSessionChangedError(): Error {
	return new Error('Your session has changed. Please try again.');
}

export function expireAdminSession(context: AdminSessionContext, session: ISession, message?: string): never {
	const current = readSession(context);
	// A late response must not sign out a session that has since been replaced or refreshed.
	if (isSameAdminSession(current, session) && hasSameCredentials(current, session)) {
		// A sibling tab can update storage before its event reaches this store.
		const stored = readStoredSession();
		if (stored && (!isSameAdminSession(stored, session) || stored.token !== session.token)) {
			throw createSessionChangedError();
		}
		serverTokens.delete(context.getState);
		rejectedTokens.set(context.getState, session.token);
		context.dispatch(authActions.resetSession());
	}
	throw Object.assign(createSessionExpiredError(message), { status: 401 });
}

function hasFreshToken(context: AdminSessionContext, session: ISession): boolean {
	const issued = serverTokens.get(context.getState);
	return (
		!!session.token &&
		session.token !== rejectedTokens.get(context.getState) &&
		((issued?.token === session.token && Date.now() - issued.receivedAt < SERVER_TOKEN_TRUST_MS) || !isJwtExpired(session.token))
	);
}

export async function getAdminSession(context: AdminSessionContext, { rejectedSession }: { rejectedSession?: ISession } = {}): Promise<ISession> {
	const session = readSession(context);
	if (!session) {
		throw createSessionExpiredError();
	}
	if (rejectedSession) {
		if (!isSameAdminSession(session, rejectedSession)) {
			throw createSessionChangedError();
		}
		if (session.token === rejectedSession.token) {
			// A server rejection overrides both the JWT expiry and the clock-skew trust window.
			serverTokens.delete(context.getState);
			rejectedTokens.set(context.getState, session.token);
		}
	}
	if (hasFreshToken(context, session)) {
		return session;
	}
	if (!session.refresh_token) {
		expireAdminSession(context, session);
	}

	const pending = pendingRefreshes.get(context.getState);
	if (pending?.session.token === session.token && pending.session.refresh_token === session.refresh_token) {
		return pending.promise;
	}

	// Read before queuing as well: a logout can remove storage before its event reaches Redux.
	let hadStoredSession = Boolean(readStoredSession());
	const promise = withSessionRecoveryLock(async () => {
		const readLatestSession = (): ISession => {
			const current = readSession(context);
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
			persistSessionTokens(latest);
			if (latest !== readSession(context)) {
				context.dispatch(authActions.updateSession(latest));
				publishSessionUpdate(latest, 'refresh');
			}
			return latest;
		};

		let refreshSession = readLatestSession();
		const fresh = adoptFreshSession(refreshSession);
		if (fresh) return fresh;
		if (!refreshSession.refresh_token) expireAdminSession(context, refreshSession);

		const apiUrl = getAdminApiUrl();
		const serverKey = process.env.NX_CHAT_APP_API_KEY?.trim() || '';
		let { status, tokens } = await fetchSessionRefresh(apiUrl, serverKey, refreshSession.refresh_token, !!refreshSession.is_remember);

		if (!tokens && isRefreshRefused(status) && !isJwtExpired(refreshSession.refresh_token)) {
			// Validate both sources before and after waiting so an old refusal cannot sign out a new account.
			const latest = readLatestSession();
			const recovered = adoptFreshSession(latest);
			if (recovered) return recovered;
			await new Promise((resolve) => setTimeout(resolve, REFRESH_REFUSAL_CONFIRM_MS));
			refreshSession = readLatestSession();
			const recoveredAfterWait = adoptFreshSession(refreshSession);
			if (recoveredAfterWait) return recoveredAfterWait;
			if (!refreshSession.refresh_token) expireAdminSession(context, refreshSession);
			({ status, tokens } = await fetchSessionRefresh(apiUrl, serverKey, refreshSession.refresh_token, !!refreshSession.is_remember));
		}

		const current = readLatestSession();
		const recovered = adoptFreshSession(current);
		if (recovered) return recovered;
		if (!hasSameCredentials(current, refreshSession)) throw createSessionChangedError();
		if (!tokens) {
			if (isRefreshRefused(status)) {
				expireAdminSession(context, session, `SessionRefresh HTTP ${status}`);
			}
			throw new Error(status === 200 ? 'SessionRefresh returned an invalid access token' : `SessionRefresh HTTP ${status}`);
		}
		const nextSession: ISession = { ...current, ...tokens };
		if (!isSameAdminSession(nextSession, session)) throw createSessionChangedError();
		serverTokens.set(context.getState, { token: tokens.token, receivedAt: Date.now() });
		persistSessionTokens(nextSession);
		context.dispatch(authActions.updateSession(nextSession));
		publishSessionUpdate(nextSession, 'refresh');
		return nextSession;
	});
	pendingRefreshes.set(context.getState, { session, promise });
	try {
		return await promise;
	} finally {
		if (pendingRefreshes.get(context.getState)?.promise === promise) {
			pendingRefreshes.delete(context.getState);
		}
	}
}

export const ensureAdminSession = createAsyncThunk('auth/ensureAdminSession', async (_, context) => getAdminSession(context));
