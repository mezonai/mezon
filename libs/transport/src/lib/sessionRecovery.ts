import type { ApiSession } from 'mezon-js';

type SessionCredentials = Pick<ApiSession, 'token' | 'refresh_token'> & { user_id?: string };

const SERVER_ISSUED_TOKEN_KEY = 'mezon_issued_token';
let lastIssuedToken: { token: string; receivedAt: number } | null = null;
let fallbackRecoveryQueue: Promise<void> = Promise.resolve();

function readExactIdentityClaim(payload: Record<string, unknown>, rawPayload: string, claim: 'uid' | 'sub'): string | null {
	if (!(claim in payload)) return null;
	const value = payload[claim];
	if (typeof value === 'number') {
		if (value === 0 || !Number.isInteger(value)) return null;
		if (Number.isSafeInteger(value)) return String(value);
		// Gateway UIDs are int64 JSON numbers. Preserve their original digits so distinct
		// accounts cannot compare equal after JavaScript rounds an unsafe integer.
		// Match whole strings first so digits inside keys or string claims stay untouched.
		const exactPayload = JSON.parse(
			rawPayload.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (token) => (/^-?\d+$/.test(token) ? `"${token}"` : token))
		);
		const exactValue = exactPayload?.[claim];
		return typeof exactValue === 'string' && exactValue !== '0' ? exactValue : null;
	}
	if (typeof value === 'string') {
		const trimmed = value.trim();
		return trimmed && trimmed !== '0' ? trimmed : null;
	}
	return null;
}

function tokenUserId(token: string | undefined): string | null {
	const trimmed = token?.trim();
	if (!trimmed) return null;
	try {
		const rawPayload = atob(trimmed.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
		const payload = JSON.parse(rawPayload);
		if (!payload || typeof payload !== 'object') return null;
		return (
			readExactIdentityClaim(payload as Record<string, unknown>, rawPayload, 'uid') ??
			readExactIdentityClaim(payload as Record<string, unknown>, rawPayload, 'sub')
		);
	} catch {
		return null;
	}
}

// ApiSession carries identity in its JWT claims, falling back to an explicit user_id property if claims lack uid/sub.
export function getSessionUserId(session: SessionCredentials): string | null {
	const rawExplicit = typeof session.user_id === 'string' ? session.user_id.trim() : '';
	const explicitUserId = rawExplicit && rawExplicit !== '0' ? rawExplicit : null;
	return tokenUserId(session.token) ?? tokenUserId(session.refresh_token) ?? explicitUserId;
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
		if (typeof localStorage === 'undefined') return null;
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : null;
		const session = outer?.session ? JSON.parse(outer.session) : null;
		return session && typeof session === 'object' && !Array.isArray(session) ? (session as ApiSession) : null;
	} catch {
		return null;
	}
}

export function isExplicitlyLoggedOutInStorage(): boolean {
	try {
		if (typeof localStorage === 'undefined') return false;
		const raw = localStorage.getItem('persist:auth');
		if (!raw) return false;
		const outer = JSON.parse(raw);
		return Boolean(outer && typeof outer === 'object' && outer.session === 'null');
	} catch {
		return false;
	}
}

// Persist before releasing the recovery lock: Redux persistence runs asynchronously, so a waiting
// tab otherwise still sees the consumed refresh token when it acquires the lock.
export function persistSessionTokens(session: ApiSession): void {
	try {
		if (typeof localStorage === 'undefined') return;
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : {};
		outer.session = JSON.stringify(session);
		if (outer.isLogin === 'false') {
			outer.isLogin = 'true';
		}
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch (error) {
		console.error('[Session Recovery] Failed to persist session:', error);
	}
}

export function noteServerIssuedToken(token: string | undefined, now: number = Date.now()): void {
	const trimmed = token?.trim();
	if (!trimmed) return;
	lastIssuedToken = { token: trimmed, receivedAt: now };
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(SERVER_ISSUED_TOKEN_KEY, JSON.stringify(lastIssuedToken));
	} catch {
		// In-memory record still protects the current tab when storage is unavailable.
	}
}

export function clearServerIssuedToken(token?: string): void {
	const trimmed = token?.trim();
	if (!trimmed || lastIssuedToken?.token === trimmed) {
		lastIssuedToken = null;
	}
	try {
		if (typeof localStorage === 'undefined') return;
		if (!trimmed) {
			localStorage.removeItem(SERVER_ISSUED_TOKEN_KEY);
			return;
		}
		const raw = localStorage.getItem(SERVER_ISSUED_TOKEN_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as { token?: string } | null;
		if (parsed?.token === trimmed) {
			localStorage.removeItem(SERVER_ISSUED_TOKEN_KEY);
		}
	} catch {
		// Ignore malformed or inaccessible storage.
	}
}

export function isServerIssuedTokenFresh(token: string | undefined, trustWindowMs: number, now: number = Date.now()): boolean {
	const trimmed = token?.trim();
	if (!trimmed) return false;
	if (lastIssuedToken?.token === trimmed && lastIssuedToken.receivedAt <= now && now - lastIssuedToken.receivedAt < trustWindowMs) {
		return true;
	}
	try {
		if (typeof localStorage === 'undefined') return false;
		const raw = localStorage.getItem(SERVER_ISSUED_TOKEN_KEY);
		if (!raw) return false;
		const parsed = JSON.parse(raw) as { token?: string; receivedAt?: number } | null;
		return Boolean(
			parsed?.token === trimmed && typeof parsed.receivedAt === 'number' && parsed.receivedAt <= now && now - parsed.receivedAt < trustWindowMs
		);
	} catch {
		return false;
	}
}

export function withSessionRecoveryLock<T>(work: () => Promise<T>): Promise<T> {
	const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
	if (locks?.request) {
		return locks.request('mezon-session-recovery', work);
	}
	const run = fallbackRecoveryQueue.then(work, work);
	fallbackRecoveryQueue = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}
