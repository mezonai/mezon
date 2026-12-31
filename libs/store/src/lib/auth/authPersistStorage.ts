import { isDifferentSessionAccount, isJwtExpired, isSameSessionAccount, isServerIssuedTokenFresh } from '@mezon/transport';
import type { ApiSession } from 'mezon-js';
import type { WebStorage } from 'redux-persist';

const AUTH_PERSIST_KEY = 'persist:auth';
const SERVER_TOKEN_TRUST_MS = 5 * 60 * 1000;
let authPersistPaused = false;

export function setAuthPersistPaused(paused: boolean): void {
	authPersistPaused = paused;
}

function readJwtExp(token: string | undefined): number | null {
	const trimmed = token?.trim();
	if (!trimmed) return null;
	try {
		const claims = JSON.parse(atob(trimmed.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
		return typeof claims?.exp === 'number' ? claims.exp : null;
	} catch {
		return null;
	}
}

function isTokenConsideredFresh(token: string | undefined): boolean {
	const trimmed = token?.trim();
	if (!trimmed) return false;
	return isServerIssuedTokenFresh(trimmed, SERVER_TOKEN_TRUST_MS) || !isJwtExpired(trimmed);
}

function shouldPreserveExistingTokens(existingSession: ApiSession, incomingSession: ApiSession): boolean {
	if (!isTokenConsideredFresh(existingSession.token)) {
		return false;
	}
	if (!isTokenConsideredFresh(incomingSession.token)) {
		return true;
	}
	if (
		isServerIssuedTokenFresh(existingSession.token, SERVER_TOKEN_TRUST_MS) &&
		!isServerIssuedTokenFresh(incomingSession.token, SERVER_TOKEN_TRUST_MS)
	) {
		return true;
	}
	const existingExp = readJwtExp(existingSession.token);
	const incomingExp = readJwtExp(incomingSession.token);
	return existingExp !== null && incomingExp !== null && existingExp > incomingExp;
}

function parseSessionField(rawSession: unknown): ApiSession | null {
	if (typeof rawSession !== 'string') return null;
	try {
		const parsed = JSON.parse(rawSession);
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ApiSession) : null;
	} catch {
		return null;
	}
}

/**
 * Wraps redux-persist storage for `persist:auth` so its asynchronous macrotask flush (`setInterval(..., 0)`)
 * cannot overwrite freshly rotated tokens written inside `withSessionRecoveryLock` with an expired in-memory
 * `stagedState.session`.
 */
export function createAuthPersistStorage(baseStorage: WebStorage): WebStorage {
	return {
		getItem: (key: string) => baseStorage.getItem(key),
		removeItem: (key: string) => baseStorage.removeItem(key),
		setItem: (key: string, value: string) => {
			if (key !== AUTH_PERSIST_KEY) {
				return baseStorage.setItem(key, value);
			}
			if (authPersistPaused) {
				return Promise.resolve();
			}
			if (typeof localStorage === 'undefined') {
				return baseStorage.setItem(key, value);
			}
			try {
				const existingRaw = localStorage.getItem(AUTH_PERSIST_KEY);
				if (!existingRaw) {
					return baseStorage.setItem(key, value);
				}
				const incomingOuter = JSON.parse(value);
				const existingOuter = JSON.parse(existingRaw);
				const incomingSession = parseSessionField(incomingOuter?.session);
				const existingSession = parseSessionField(existingOuter?.session);

				if (incomingSession && existingSession) {
					if (
						typeof isDifferentSessionAccount === 'function' &&
						isDifferentSessionAccount(existingSession, incomingSession) &&
						shouldPreserveExistingTokens(existingSession, incomingSession)
					) {
						return Promise.resolve();
					}
					if (
						isSameSessionAccount(existingSession, incomingSession) &&
						(existingSession.token !== incomingSession.token || existingSession.refresh_token !== incomingSession.refresh_token) &&
						shouldPreserveExistingTokens(existingSession, incomingSession)
					) {
						incomingOuter.session = JSON.stringify({ ...incomingSession, ...existingSession });
						if (existingOuter?.isLogin === 'true') {
							incomingOuter.isLogin = 'true';
						}
						return baseStorage.setItem(key, JSON.stringify(incomingOuter));
					}
				}
			} catch {
				// Fall through to default write if storage or JSON cannot be inspected.
			}
			return baseStorage.setItem(key, value);
		}
	};
}
