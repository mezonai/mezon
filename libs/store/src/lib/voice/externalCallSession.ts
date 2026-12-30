import * as transport from '@mezon/transport';
import type { ApiGenerateMeetTokenExternalResponse, ApiSession } from 'mezon-js';
import type { MezonValueContext } from '../helpers';

const JWT_EXPIRY_MARGIN_SECONDS = 60;
const REFUSED_EXTERNAL_SID_HOLD_MS = 30_000;
const RENEWED_JWT_TRUST_MS = 5 * 60 * 1000;
export const REFUSED_EXTERNAL_REFRESH_HOLD_MS = 10 * 60 * 1000;

let refusedExternalSid = '';
let refusedExternalSidAt = 0;
let refusedExternalRefreshToken = '';
let refusedExternalRefreshTokenAt = 0;
let renewedExternalJwt = '';
let renewedExternalJwtAt = 0;

export function markExternalSessionIdRefused(sessionId: string, now: number = Date.now()): void {
	if (!sessionId) return;
	refusedExternalSid = sessionId;
	refusedExternalSidAt = now;
}

export function isExternalSessionIdRefused(sessionId: string | undefined, now: number = Date.now()): boolean {
	return Boolean(sessionId && sessionId === refusedExternalSid && now - refusedExternalSidAt < REFUSED_EXTERNAL_SID_HOLD_MS);
}

export function markExternalRefreshTokenRefused(refreshToken: string, now: number = Date.now()): void {
	if (!refreshToken) return;
	refusedExternalRefreshToken = refreshToken;
	refusedExternalRefreshTokenAt = now;
}

export function isExternalRefreshTokenRefused(refreshToken: string | undefined, now: number = Date.now()): boolean {
	return Boolean(
		refreshToken && refreshToken === refusedExternalRefreshToken && now - refusedExternalRefreshTokenAt < REFUSED_EXTERNAL_REFRESH_HOLD_MS
	);
}

export function resetExternalSessionIdHold(): void {
	refusedExternalSid = '';
	refusedExternalSidAt = 0;
	refusedExternalRefreshToken = '';
	refusedExternalRefreshTokenAt = 0;
	renewedExternalJwt = '';
	renewedExternalJwtAt = 0;
}

// Voice slice unit specs partially mock @mezon/transport, so transport helpers fall back cleanly when absent.
function fallbackIsJwtExpired(token: string, now: number = Date.now()): boolean {
	try {
		const part = token.split('.')[1];
		if (!part) return true;
		const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
		return typeof claims?.exp !== 'number' || claims.exp - JWT_EXPIRY_MARGIN_SECONDS <= now / 1000;
	} catch {
		return true;
	}
}

export function isExternalJwtExpired(token: string | undefined, now: number = Date.now()): boolean {
	const trimmed = token?.trim();
	if (!trimmed) return true;
	return typeof transport.isJwtExpired === 'function' ? transport.isJwtExpired(trimmed, now) : fallbackIsJwtExpired(trimmed, now);
}

function isExternalTokenFresh(token: string | undefined, now: number = Date.now()): boolean {
	const trimmed = token?.trim();
	if (!trimmed) return false;
	if (trimmed === renewedExternalJwt && now - renewedExternalJwtAt < RENEWED_JWT_TRUST_MS) {
		return true;
	}
	return !isExternalJwtExpired(trimmed, now);
}

function resolveCandidateApiUrls(session: Pick<ApiSession, 'api_url'>): string[] {
	const urls: string[] = [];
	const primary = typeof transport.allowedApiUrl === 'function' ? transport.allowedApiUrl(session) : session.api_url?.trim() || null;
	if (primary) urls.push(primary);
	if (typeof transport.allowedApiUrl === 'function') {
		const fallback = transport.allowedApiUrl({ api_url: '' } as Pick<ApiSession, 'api_url'>);
		if (fallback && !urls.includes(fallback)) {
			urls.push(fallback);
		}
	}
	return urls;
}

async function probeCredentialWithFallback(apiUrls: string[], credential: string): Promise<transport.CredentialProbe> {
	if (typeof transport.probeCredential !== 'function' || apiUrls.length === 0) {
		return 'alive';
	}
	let result: transport.CredentialProbe = 'inconclusive';
	for (const url of apiUrls) {
		result = await transport.probeCredential(url, credential);
		if (result !== 'inconclusive') {
			return result;
		}
	}
	return result;
}

function runWithRecoveryLock<T>(work: () => Promise<T>): Promise<T> {
	return typeof transport.withSessionRecoveryLock === 'function' ? transport.withSessionRecoveryLock(work) : work();
}

function fallbackJwtUid(token: string | undefined): string | null {
	if (!token) return null;
	try {
		const part = token.split('.')[1];
		if (!part) return null;
		const rawPayload = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
		const claims = JSON.parse(rawPayload);
		if (typeof claims?.uid === 'number') {
			if (Number.isSafeInteger(claims.uid)) return String(claims.uid);
			if (!Number.isInteger(claims.uid)) return null;
			const exactPayload = JSON.parse(
				rawPayload.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (value) => (/^-?\d+$/.test(value) ? `"${value}"` : value))
			);
			return typeof exactPayload?.uid === 'string' ? exactPayload.uid : null;
		}
		return typeof claims?.uid === 'string' && claims.uid.trim() ? claims.uid : null;
	} catch {
		return null;
	}
}

function sameAccount(current: ApiSession | null | undefined, expected: ApiSession): current is ApiSession {
	if (!current) return false;
	if (typeof transport.isSameSessionAccount === 'function') {
		return transport.isSameSessionAccount(current, expected);
	}
	const currentUid = fallbackJwtUid(current.token) ?? fallbackJwtUid(current.refresh_token);
	const expectedUid = fallbackJwtUid(expected.token) ?? fallbackJwtUid(expected.refresh_token);
	if (currentUid || expectedUid) {
		return Boolean(currentUid && currentUid === expectedUid);
	}
	return Boolean(
		(current.refresh_token && current.refresh_token === expected.refresh_token) || (current.token && current.token === expected.token)
	);
}

function adoptRecoveredSession(mezon: MezonValueContext, nextSession: ApiSession): void {
	if (mezon.sessionRef) {
		mezon.sessionRef.current = nextSession;
	}
	if (typeof transport.persistSessionTokens === 'function') {
		transport.persistSessionTokens(nextSession);
	}
	if (typeof transport.publishSessionUpdate === 'function') {
		transport.publishSessionUpdate(nextSession, 'refresh');
	}
}

function isStoredAccountCurrent(session: ApiSession, storedAtStart: ApiSession | null): boolean {
	if (typeof transport.readStoredSession !== 'function') {
		return true;
	}
	const stored = transport.readStoredSession();
	return stored ? sameAccount(stored, session) : !storedAtStart;
}

function readLiveInMemorySession(mezon: MezonValueContext): { tracked: boolean; session: ApiSession | null } {
	if (typeof mezon.getLatestSession === 'function') {
		return { tracked: true, session: mezon.getLatestSession() ?? null };
	}
	if (mezon.sessionRef) {
		return { tracked: true, session: mezon.sessionRef.current ?? null };
	}
	return { tracked: false, session: null };
}

function isSessionCurrent(mezon: MezonValueContext, session: ApiSession, storedAtStart: ApiSession | null): boolean {
	if (!isStoredAccountCurrent(session, storedAtStart)) {
		return false;
	}
	const live = readLiveInMemorySession(mezon);
	return live.tracked ? sameAccount(live.session, session) : true;
}

type RefreshOutcome = { kind: 'renewed'; session: ApiSession } | { kind: 'refused' } | { kind: 'transient' } | { kind: 'unconfigured' };

export async function refreshExternalCallSession(
	mezon: MezonValueContext,
	failedSession: ApiSession,
	storedAtStart?: ApiSession | null
): Promise<RefreshOutcome> {
	const canReadStorage = typeof transport.readStoredSession === 'function';
	const initialStored = storedAtStart !== undefined ? storedAtStart : canReadStorage ? transport.readStoredSession() : null;
	const canContinue = () => isSessionCurrent(mezon, failedSession, initialStored);

	const outcome = await runWithRecoveryLock(async (): Promise<RefreshOutcome> => {
		if (!canContinue()) {
			return { kind: 'refused' };
		}
		const stored = canReadStorage ? transport.readStoredSession() : null;
		const inMemory = readLiveInMemorySession(mezon).session;
		for (const candidate of [stored, inMemory]) {
			if (
				sameAccount(candidate, failedSession) &&
				candidate.token?.trim() &&
				candidate.token !== failedSession.token &&
				isExternalTokenFresh(candidate.token)
			) {
				adoptRecoveredSession(mezon, candidate);
				return { kind: 'renewed', session: candidate };
			}
		}

		const latest = sameAccount(stored, failedSession) ? stored : sameAccount(inMemory, failedSession) ? inMemory : failedSession;
		const refreshToken = latest.refresh_token?.trim();
		if (!refreshToken || isExternalRefreshTokenRefused(refreshToken)) {
			return { kind: 'refused' };
		}

		const apiUrls = resolveCandidateApiUrls(latest);
		const serverKey = typeof transport.getMezonConfig === 'function' ? transport.getMezonConfig()?.key : '';
		if (apiUrls.length === 0 || !serverKey || typeof transport.fetchSessionRefresh !== 'function') {
			return { kind: 'unconfigured' };
		}

		const callRefreshWithFallback = async (rt: string, remember: boolean) => {
			let last = { status: 0, tokens: null as transport.RenewedTokens | null };
			for (const url of apiUrls) {
				last = await transport.fetchSessionRefresh(url, serverKey, rt, remember);
				if (last.tokens?.token || (last.status !== 0 && last.status < 500)) {
					return last;
				}
			}
			return last;
		};

		let { status, tokens } = await callRefreshWithFallback(refreshToken, Boolean(latest.is_remember));
		if (!canContinue()) {
			return { kind: 'refused' };
		}
		let attemptedRefreshToken = refreshToken;
		const checkRefused = (code: number) =>
			typeof transport.isRefreshRefused === 'function' ? transport.isRefreshRefused(code) : code === 400 || code === 401 || code === 403;

		if (!tokens && checkRefused(status) && !isExternalJwtExpired(refreshToken) && canReadStorage) {
			const storedAfter = transport.readStoredSession();
			if (sameAccount(storedAfter, failedSession)) {
				if (storedAfter.token?.trim() && storedAfter.token !== latest.token && isExternalTokenFresh(storedAfter.token)) {
					adoptRecoveredSession(mezon, storedAfter);
					return { kind: 'renewed', session: storedAfter };
				}
				const rotatedRefresh = storedAfter.refresh_token?.trim();
				if (rotatedRefresh && rotatedRefresh !== refreshToken) {
					attemptedRefreshToken = rotatedRefresh;
					({ status, tokens } = await callRefreshWithFallback(rotatedRefresh, Boolean(storedAfter.is_remember)));
					if (!canContinue()) {
						return { kind: 'refused' };
					}
				}
			}
		}

		if (!tokens?.token) {
			if (checkRefused(status)) {
				markExternalRefreshTokenRefused(attemptedRefreshToken);
				return { kind: 'refused' };
			}
			return { kind: 'transient' };
		}

		if (!canContinue()) {
			return { kind: 'refused' };
		}
		const live = readLiveInMemorySession(mezon);
		const currentNow = live.tracked ? live.session : latest;
		if (!sameAccount(currentNow, failedSession)) {
			return { kind: 'refused' };
		}
		renewedExternalJwt = tokens.token;
		renewedExternalJwtAt = Date.now();
		// Keep existing session_id intact in storage so BootstrapGate never sees a missing session_id on reload.
		const nextSession: ApiSession = { ...currentNow, ...tokens };
		adoptRecoveredSession(mezon, nextSession);
		return { kind: 'renewed', session: nextSession };
	});

	if (outcome.kind !== 'unconfigured') {
		return outcome;
	}

	if (typeof mezon.askHealthyEndpoint === 'function') {
		if (!canContinue()) {
			return { kind: 'refused' };
		}
		const verdict = await mezon.askHealthyEndpoint({ force: true }).catch(() => 'failed' as const);
		if (!canContinue() || verdict === 'rejected') {
			return { kind: 'refused' };
		}
		const latest = readLiveInMemorySession(mezon).session;
		if (
			latest &&
			sameAccount(latest, failedSession) &&
			((latest.session_id?.trim() && latest.session_id.trim() !== failedSession.session_id?.trim()) ||
				(latest.token?.trim() && !isExternalJwtExpired(latest.token)))
		) {
			return { kind: 'renewed', session: latest };
		}
		return { kind: 'transient' };
	}

	return { kind: 'unconfigured' };
}

export interface GenerateExternalMeetArgs {
	token: string;
	username?: string;
	metadata?: string;
	isGuest?: boolean;
}

/**
 * Validates and recovers the caller's session BEFORE calling `generateMeetTokenExternal`.
 * `mezon-gw` does not return 401 for a dead Bearer credential on `/v2/meet/external/{token}`—it
 * silently downgrades the caller to a waiting guest (HTTP 200), which traps a host in their own
 * waiting room if an evicted `session_id` or expired JWT is sent.
 */
async function prepareSessionBeforeExternalJoin(
	mezon: MezonValueContext,
	isGuest: boolean | undefined
): Promise<{ session: ApiSession | undefined; isGuest: boolean | undefined }> {
	const rawSession = mezon.getLatestSession?.() ?? mezon.session;
	const rawSid = rawSession?.session_id?.trim() || '';
	const rawToken = rawSession?.token?.trim() || '';
	const rawRefresh = rawSession?.refresh_token?.trim() || '';

	if (!rawSession || (!rawSid && !rawToken && !rawRefresh)) {
		return { session: rawSession ?? undefined, isGuest };
	}

	const storedAtStart = typeof transport.readStoredSession === 'function' ? transport.readStoredSession() : null;
	const apiUrls = resolveCandidateApiUrls(rawSession);
	const canProbe = Boolean(apiUrls.length > 0 && typeof transport.probeCredential === 'function');

	// 1. Check session_id before sending it: mezon-js prioritizes session_id over token.
	if (rawSid && !isExternalSessionIdRefused(rawSid)) {
		if (!canProbe) {
			return { session: rawSession, isGuest };
		}
		const sidProbe = await probeCredentialWithFallback(apiUrls, rawSid);
		if (!isSessionCurrent(mezon, rawSession, storedAtStart)) {
			return { session: undefined, isGuest: true };
		}
		if (sidProbe !== 'rejected') {
			return { session: rawSession, isGuest };
		}
		markExternalSessionIdRefused(rawSid);
	}

	// 2. session_id is absent or dead: check if the current JWT is still fresh and accepted.
	if (rawToken && isExternalTokenFresh(rawToken)) {
		if (!canProbe) {
			return { session: { ...rawSession, session_id: '' }, isGuest };
		}
		const tokenProbe = await probeCredentialWithFallback(apiUrls, rawToken);
		if (!isSessionCurrent(mezon, rawSession, storedAtStart)) {
			return { session: undefined, isGuest: true };
		}
		if (tokenProbe !== 'rejected') {
			return { session: { ...rawSession, session_id: '' }, isGuest };
		}
	}

	// 3. Both session_id and JWT are unusable: refresh tokens before calling the gateway.
	if (rawRefresh && !isExternalRefreshTokenRefused(rawRefresh)) {
		const refreshOutcome = await refreshExternalCallSession(mezon, rawSession, storedAtStart);
		if (refreshOutcome.kind === 'renewed') {
			const nextSid = refreshOutcome.session.session_id?.trim() || '';
			const usableSession =
				nextSid && nextSid !== rawSid && !isExternalSessionIdRefused(nextSid)
					? refreshOutcome.session
					: { ...refreshOutcome.session, session_id: '' };
			return { session: usableSession, isGuest };
		}
		if (refreshOutcome.kind === 'transient' && !isGuest) {
			// Do not silently demote a signed-in user/host to a waiting guest on a transient network failure.
			throw new Error('Failed to refresh session before joining external meeting');
		}
	}

	// 4. Unrefreshable or refused session: strip dead credentials and join cleanly as guest.
	return { session: undefined, isGuest: true };
}

export async function callGenerateMeetTokenExternalWithRecovery(
	mezon: MezonValueContext,
	{ token, username, metadata, isGuest }: GenerateExternalMeetArgs
): Promise<ApiGenerateMeetTokenExternalResponse> {
	const prepared = await prepareSessionBeforeExternalJoin(mezon, isGuest);
	return await mezon.client.generateMeetTokenExternal(token, username, metadata, prepared.isGuest, prepared.session);
}
