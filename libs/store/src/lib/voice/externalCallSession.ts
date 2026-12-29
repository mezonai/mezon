import * as transport from '@mezon/transport';
import type { ApiGenerateMeetTokenExternalResponse, ApiSession } from 'mezon-js';
import type { MezonValueContext } from '../helpers';

const JWT_EXPIRY_MARGIN_SECONDS = 60;
const REFUSED_EXTERNAL_SID_HOLD_MS = 30_000;
export const REFUSED_EXTERNAL_REFRESH_HOLD_MS = 10 * 60 * 1000;

let refusedExternalSid = '';
let refusedExternalSidAt = 0;
let refusedExternalRefreshToken = '';
let refusedExternalRefreshTokenAt = 0;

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

export function isUnauthorizedExternalError(error: unknown): boolean {
	if (typeof Response !== 'undefined' && error instanceof Response) {
		return error.status === 401;
	}
	if (!error || typeof error !== 'object') return false;
	const err = error as { status?: number; code?: number };
	return err.status === 401 || err.code === 16;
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

export async function refreshExternalCallSession(mezon: MezonValueContext, failedSession: ApiSession): Promise<ApiSession | null> {
	const refreshedViaHttp = await runWithRecoveryLock(async (): Promise<ApiSession | null | 'unconfigured'> => {
		const stored = typeof transport.readStoredSession === 'function' ? transport.readStoredSession() : null;
		const inMemory = mezon.getLatestSession?.() ?? mezon.sessionRef?.current ?? null;
		for (const candidate of [stored, inMemory]) {
			if (
				sameAccount(candidate, failedSession) &&
				candidate.token?.trim() &&
				candidate.token !== failedSession.token &&
				!isExternalJwtExpired(candidate.token)
			) {
				adoptRecoveredSession(mezon, candidate);
				return candidate;
			}
		}

		const latest = sameAccount(stored, failedSession) ? stored : sameAccount(inMemory, failedSession) ? inMemory : failedSession;
		const refreshToken = latest.refresh_token?.trim();
		if (!refreshToken || isExternalRefreshTokenRefused(refreshToken)) {
			return null;
		}

		const apiUrl = typeof transport.allowedApiUrl === 'function' ? transport.allowedApiUrl(latest) : latest.api_url?.trim() || null;
		const serverKey = typeof transport.getMezonConfig === 'function' ? transport.getMezonConfig()?.key : '';
		if (!apiUrl || !serverKey || typeof transport.fetchSessionRefresh !== 'function') {
			return 'unconfigured';
		}

		let { status, tokens } = await transport.fetchSessionRefresh(apiUrl, serverKey, refreshToken, Boolean(latest.is_remember));
		let attemptedRefreshToken = refreshToken;
		const checkRefused = (code: number) =>
			typeof transport.isRefreshRefused === 'function' ? transport.isRefreshRefused(code) : code === 400 || code === 401 || code === 403;

		if (!tokens && checkRefused(status) && !isExternalJwtExpired(refreshToken) && typeof transport.readStoredSession === 'function') {
			const storedAfter = transport.readStoredSession();
			if (sameAccount(storedAfter, failedSession)) {
				if (storedAfter.token?.trim() && storedAfter.token !== latest.token && !isExternalJwtExpired(storedAfter.token)) {
					adoptRecoveredSession(mezon, storedAfter);
					return storedAfter;
				}
				const rotatedRefresh = storedAfter.refresh_token?.trim();
				if (rotatedRefresh && rotatedRefresh !== refreshToken) {
					attemptedRefreshToken = rotatedRefresh;
					({ status, tokens } = await transport.fetchSessionRefresh(apiUrl, serverKey, rotatedRefresh, Boolean(storedAfter.is_remember)));
				}
			}
		}

		if (!tokens?.token) {
			if (checkRefused(status)) {
				markExternalRefreshTokenRefused(attemptedRefreshToken);
			}
			return null;
		}

		const currentNow = mezon.getLatestSession?.() ?? mezon.sessionRef?.current ?? latest;
		if (currentNow && !sameAccount(currentNow, failedSession)) {
			return null;
		}
		// Keep existing session_id intact in storage so BootstrapGate never sees a missing session_id on reload.
		const nextSession: ApiSession = { ...(currentNow ?? latest), ...tokens };
		adoptRecoveredSession(mezon, nextSession);
		return nextSession;
	});

	if (refreshedViaHttp && refreshedViaHttp !== 'unconfigured') {
		return refreshedViaHttp;
	}

	if (refreshedViaHttp === 'unconfigured' && typeof mezon.askHealthyEndpoint === 'function') {
		const verdict = await mezon.askHealthyEndpoint({ force: true }).catch(() => 'failed' as const);
		if (verdict === 'rejected') {
			return null;
		}
		const latest = mezon.getLatestSession?.() ?? mezon.sessionRef?.current ?? null;
		if (
			latest &&
			sameAccount(latest, failedSession) &&
			((latest.session_id?.trim() && latest.session_id.trim() !== failedSession.session_id?.trim()) ||
				(latest.token?.trim() && !isExternalJwtExpired(latest.token)))
		) {
			return latest;
		}
	}

	return null;
}

export interface GenerateExternalMeetArgs {
	token: string;
	username?: string;
	metadata?: string;
	isGuest?: boolean;
}

export async function callGenerateMeetTokenExternalWithRecovery(
	mezon: MezonValueContext,
	{ token, username, metadata, isGuest }: GenerateExternalMeetArgs
): Promise<ApiGenerateMeetTokenExternalResponse> {
	const rawSession = mezon.getLatestSession?.() ?? mezon.session;
	const rawSid = rawSession?.session_id?.trim() || '';
	const rawToken = rawSession?.token?.trim() || '';
	const rawRefresh = rawSession?.refresh_token?.trim() || '';
	const sidUsable = Boolean(rawSid && !isExternalSessionIdRefused(rawSid));

	let requestSession: ApiSession | undefined = rawSession ?? undefined;
	let effectiveIsGuest = isGuest;
	let refreshedBeforeFirstCall = false;

	if (!sidUsable && (rawSid || rawToken || rawRefresh)) {
		if (rawSid && rawSession) {
			requestSession = { ...rawSession, session_id: '' };
		}
		if (!rawToken || isExternalJwtExpired(rawToken)) {
			if (!rawRefresh || isExternalRefreshTokenRefused(rawRefresh)) {
				requestSession = undefined;
				effectiveIsGuest = true;
			} else if (rawSession) {
				const refreshed = await refreshExternalCallSession(mezon, rawSession);
				refreshedBeforeFirstCall = true;
				if (refreshed) {
					const nextSid = refreshed.session_id?.trim() || '';
					requestSession = nextSid && !isExternalSessionIdRefused(nextSid) ? refreshed : { ...refreshed, session_id: '' };
				} else {
					requestSession = undefined;
					effectiveIsGuest = true;
				}
			}
		}
	}

	const sentCredential = Boolean(requestSession?.session_id?.trim() || requestSession?.token?.trim());

	try {
		return await mezon.client.generateMeetTokenExternal(token, username, metadata, effectiveIsGuest, requestSession);
	} catch (firstError) {
		if (!sentCredential || !isUnauthorizedExternalError(firstError)) {
			throw firstError;
		}

		const failedSession = requestSession as ApiSession;
		const refusedSid = failedSession.session_id?.trim() || '';

		// 1. If mezon-js led with a dead session_id while we already hold a non-expired JWT, retry immediately with the JWT.
		if (refusedSid && failedSession.token?.trim() && !isExternalJwtExpired(failedSession.token)) {
			try {
				const res = await mezon.client.generateMeetTokenExternal(token, username, metadata, effectiveIsGuest, {
					...failedSession,
					session_id: ''
				});
				markExternalSessionIdRefused(refusedSid);
				return res;
			} catch (jwtRetryError) {
				if (!isUnauthorizedExternalError(jwtRetryError)) {
					throw jwtRetryError;
				}
			}
		}

		// 2. If the session has a refresh_token and we haven't refreshed yet, renew tokens and retry authenticated once.
		if (!refreshedBeforeFirstCall && failedSession.refresh_token?.trim() && !isExternalRefreshTokenRefused(failedSession.refresh_token.trim())) {
			const refreshed = await refreshExternalCallSession(mezon, failedSession);
			if (refreshed) {
				const nextSid = refreshed.session_id?.trim() || '';
				const retrySession: ApiSession = nextSid && nextSid !== refusedSid ? refreshed : { ...refreshed, session_id: '' };
				try {
					const res = await mezon.client.generateMeetTokenExternal(token, username, metadata, effectiveIsGuest, retrySession);
					if (refusedSid && (!nextSid || nextSid === refusedSid)) {
						markExternalSessionIdRefused(refusedSid);
					}
					return res;
				} catch (refreshRetryError) {
					if (!isUnauthorizedExternalError(refreshRetryError)) {
						throw refreshRetryError;
					}
				}
			}
		}

		// 3. Guest fallback: if user auth cannot be recovered, still allow joining valid external meeting links as guest.
		// If the meeting link itself is invalid, this unauthenticated call also rejects with 401.
		const guestRes = await mezon.client.generateMeetTokenExternal(token, username, metadata, true, undefined);
		if (refusedSid) {
			markExternalSessionIdRefused(refusedSid);
		}
		return guestRes;
	}
}
