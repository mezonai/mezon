import { isJwtExpired, isSameSessionAccount, isServerIssuedTokenFresh, publishSessionUpdate, WINDOW_EVENTS } from '@mezon/transport';
import type { ApiSession } from 'mezon-js';

const AUTH_STORAGE_KEY = 'persist:auth';
const SERVER_TOKEN_TRUST_MS = 5 * 60 * 1000;

// undefined means malformed persistence data; only an explicit null session is a logout.
const readPersistedSession = (value: string | null): ApiSession | null | undefined => {
	if (value === null) return null;
	try {
		const auth = JSON.parse(value);
		if (!auth || typeof auth.session !== 'string') return undefined;
		const session = JSON.parse(auth.session);
		if (session === null) return null;
		if (!session || typeof session !== 'object' || Array.isArray(session)) return undefined;
		const hasToken = typeof session.token === 'string' && session.token.trim().length > 0;
		const hasRefreshToken = typeof session.refresh_token === 'string' && session.refresh_token.trim().length > 0;
		if (!hasToken && !hasRefreshToken) return undefined;
		return session;
	} catch {
		return undefined;
	}
};

const isStoredTokenFresh = (token: string | undefined): boolean => {
	const trimmed = token?.trim();
	if (!trimmed) return false;
	return (typeof isServerIssuedTokenFresh === 'function' && isServerIssuedTokenFresh(trimmed, SERVER_TOKEN_TRUST_MS)) || !isJwtExpired(trimmed);
};

export const setupAuthStorageSync = (getCurrentSession: () => ApiSession | null | undefined): (() => void) => {
	if (typeof window === 'undefined') return () => undefined;
	let storage: Storage;
	try {
		storage = window.localStorage;
		// Verify read access upfront so restricted environments bail cleanly.
		storage.getItem(AUTH_STORAGE_KEY);
	} catch {
		return () => undefined;
	}

	const handleStorageChange = (event: StorageEvent) => {
		if (event.key !== AUTH_STORAGE_KEY && event.key !== null) return;
		if (event.storageArea && event.storageArea !== storage) return;

		try {
			// Always parse current storage directly instead of caching lastStorageValue: same-tab
			// writes do not emit storage events, so a cached baseline would go stale and allow an
			// older repeated payload from another tab to roll back newer tokens.
			const storedSession = readPersistedSession(storage.getItem(AUTH_STORAGE_KEY));
			if (storedSession === undefined) return;

			const currentSession = getCurrentSession();
			const hasSessionChanged =
				Boolean(storedSession) !== Boolean(currentSession) ||
				storedSession?.token !== currentSession?.token ||
				storedSession?.refresh_token !== currentSession?.refresh_token ||
				storedSession?.session_id !== currentSession?.session_id;
			if (hasSessionChanged) {
				publishSessionUpdate(storedSession, 'cross-tab');
			}
		} catch (err) {
			console.error('[Storage Sync] Failed to sync auth state:', err);
		}
	};

	const syncFreshSameAccountTokensOnForeground = () => {
		if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
		try {
			const currentSession = getCurrentSession();
			if (!currentSession) return;
			const storedSession = readPersistedSession(storage.getItem(AUTH_STORAGE_KEY));
			if (!storedSession || !isSameSessionAccount(storedSession, currentSession)) return;
			const credentialsChanged =
				storedSession.token !== currentSession.token ||
				storedSession.refresh_token !== currentSession.refresh_token ||
				storedSession.session_id !== currentSession.session_id;
			if (credentialsChanged && isStoredTokenFresh(storedSession.token)) {
				publishSessionUpdate(storedSession, 'cross-tab');
			}
		} catch {
			// Ignore transient storage errors on focus.
		}
	};

	window.addEventListener(WINDOW_EVENTS.storage, handleStorageChange);
	window.addEventListener(WINDOW_EVENTS.focus, syncFreshSameAccountTokensOnForeground);
	if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
		document.addEventListener('visibilitychange', syncFreshSameAccountTokensOnForeground);
	}
	return () => {
		window.removeEventListener(WINDOW_EVENTS.storage, handleStorageChange);
		window.removeEventListener(WINDOW_EVENTS.focus, syncFreshSameAccountTokensOnForeground);
		if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
			document.removeEventListener('visibilitychange', syncFreshSameAccountTokensOnForeground);
		}
	};
};
