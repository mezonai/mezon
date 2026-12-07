import { publishSessionUpdate, WINDOW_EVENTS } from '@mezon/transport';
import type { ApiSession } from 'mezon-js';

const AUTH_STORAGE_KEY = 'persist:auth';

// undefined means malformed persistence data; only an explicit null session is a logout.
const readPersistedSession = (value: string | null): ApiSession | null | undefined => {
	if (value === null) return null;
	try {
		const auth = JSON.parse(value);
		if (!auth || typeof auth.session !== 'string') return undefined;
		const session = JSON.parse(auth.session);
		if (session === null) return null;
		if (!session || typeof session !== 'object' || typeof session.token !== 'string' || !session.token) return undefined;
		return session;
	} catch {
		return undefined;
	}
};

export const setupAuthStorageSync = (getCurrentSession: () => ApiSession | null | undefined): (() => void) => {
	if (typeof window === 'undefined') return () => undefined;
	let storage: Storage;
	let lastStorageValue: string | null;
	try {
		storage = window.localStorage;
		lastStorageValue = storage.getItem(AUTH_STORAGE_KEY);
	} catch {
		return () => undefined;
	}
	let lastStoredSession = readPersistedSession(lastStorageValue);

	const handleStorageChange = (event: StorageEvent) => {
		if (event.key !== AUTH_STORAGE_KEY && event.key !== null) return;
		if (event.storageArea && event.storageArea !== storage) return;

		try {
			// Storage events may be queued while this tab logs in or out. Read the
			// latest persisted state so an older event cannot restore stale credentials.
			const value = storage.getItem(AUTH_STORAGE_KEY);
			if (value !== lastStorageValue) {
				lastStorageValue = value;
				lastStoredSession = readPersistedSession(value);
			}
			if (lastStoredSession === undefined) return;

			const currentSession = getCurrentSession();
			// A same-tab login does not emit a storage event. Compare with live state even
			// when the persisted value repeats, so a later logout cannot be deduplicated away.
			const hasSessionChanged =
				Boolean(lastStoredSession) !== Boolean(currentSession) ||
				lastStoredSession?.token !== currentSession?.token ||
				lastStoredSession?.refresh_token !== currentSession?.refresh_token ||
				lastStoredSession?.session_id !== currentSession?.session_id;
			if (hasSessionChanged) {
				publishSessionUpdate(lastStoredSession, 'cross-tab');
			}
		} catch (err) {
			console.error('[Storage Sync] Failed to sync auth state:', err);
		}
	};

	window.addEventListener(WINDOW_EVENTS.storage, handleStorageChange);
	return () => window.removeEventListener(WINDOW_EVENTS.storage, handleStorageChange);
};
