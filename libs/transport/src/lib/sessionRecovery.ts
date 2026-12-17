import type { ApiSession } from 'mezon-js';

type SessionCredentials = Pick<ApiSession, 'token' | 'refresh_token'>;

function tokenUserId(token: string | undefined): string | null {
	if (!token) return null;
	try {
		const rawPayload = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
		const payload = JSON.parse(rawPayload);
		if (typeof payload?.uid === 'number') {
			if (Number.isSafeInteger(payload.uid)) return String(payload.uid);
			if (!Number.isInteger(payload.uid)) return null;
			// Gateway UIDs are int64 JSON numbers. Preserve their original digits so distinct
			// accounts cannot compare equal after JavaScript rounds an unsafe integer.
			// Match whole strings first so digits inside keys or string claims stay untouched.
			const exactPayload = JSON.parse(
				rawPayload.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (value) => (/^-?\d+$/.test(value) ? `"${value}"` : value))
			);
			return typeof exactPayload.uid === 'string' ? exactPayload.uid : null;
		}
		return typeof payload?.uid === 'string' && payload.uid.trim() ? payload.uid : null;
	} catch {
		return null;
	}
}

// ApiSession carries identity in its JWT claims, not in a user_id property.
export function getSessionUserId(session: SessionCredentials): string | null {
	return tokenUserId(session.token) ?? tokenUserId(session.refresh_token);
}

export function isSameSessionAccount<T extends SessionCredentials>(current: T | null | undefined, expected: SessionCredentials): current is T {
	if (!current) return false;
	const currentUser = getSessionUserId(current);
	const expectedUser = getSessionUserId(expected);
	if (currentUser || expectedUser) return !!currentUser && currentUser === expectedUser;
	// Legacy/unreadable credentials only match themselves; missing identity must never match any account.
	return !!current.token && current.token === expected.token && current.refresh_token === expected.refresh_token;
}

export function isDifferentSessionAccount(current: SessionCredentials | null | undefined, next: SessionCredentials): boolean {
	if (!current) return false;
	const currentUser = getSessionUserId(current);
	const nextUser = getSessionUserId(next);
	return !!currentUser && !!nextUser && currentUser !== nextUser;
}

export function readStoredSession(): ApiSession | null {
	try {
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : null;
		const session = outer?.session ? JSON.parse(outer.session) : null;
		return session && typeof session === 'object' && !Array.isArray(session) ? (session as ApiSession) : null;
	} catch {
		return null;
	}
}

// Persist before releasing the recovery lock: Redux persistence runs asynchronously, so a waiting
// tab otherwise still sees the consumed refresh token when it acquires the lock.
export function persistSessionTokens(session: ApiSession): void {
	try {
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : {};
		outer.session = JSON.stringify(session);
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch (error) {
		console.error('[Session Recovery] Failed to persist session:', error);
	}
}

export function withSessionRecoveryLock<T>(work: () => Promise<T>): Promise<T> {
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	return locks?.request ? locks.request('mezon-session-recovery', work) : work();
}
