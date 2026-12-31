import { publishSessionUpdate } from '@mezon/transport';
import type { ApiSession } from 'mezon-js';
import { createAuthPersistStorage } from './authPersistStorage';
import { setupAuthStorageSync } from './authStorageSync';

jest.mock('@mezon/transport', () => {
	const actualRecovery = jest.requireActual('../../../../transport/src/lib/sessionRecovery');
	return {
		...actualRecovery,
		isJwtExpired: jest.fn((tok: string) => tok.includes('expired')),
		publishSessionUpdate: jest.fn(),
		WINDOW_EVENTS: { storage: 'storage', focus: 'focus' }
	};
});

const makeToken = (label: string, uid = '1767478432163199777') =>
	`header.${Buffer.from(JSON.stringify({ uid, jti: label })).toString('base64url')}.${label}`;

const makeSession = (accessLabel: string, refreshLabel: string, sid = 'sid-1'): ApiSession => ({
	token: makeToken(accessLabel),
	refresh_token: makeToken(refreshLabel),
	session_id: sid,
	api_url: 'https://api.mezon.ai',
	created: true
});

describe('createAuthPersistStorage', () => {
	const store = new Map<string, string>();
	const baseStorage = {
		getItem: jest.fn(async (key: string) => store.get(key) ?? null),
		setItem: jest.fn(async (key: string, value: string) => {
			store.set(key, value);
		}),
		removeItem: jest.fn(async (key: string) => {
			store.delete(key);
		})
	};

	beforeEach(() => {
		jest.clearAllMocks();
		store.clear();
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (key: string) => store.get(key) ?? null,
				setItem: (key: string, value: string) => store.set(key, value),
				removeItem: (key: string) => store.delete(key)
			},
			configurable: true
		});
	});

	afterEach(() => {
		delete (globalThis as { localStorage?: unknown }).localStorage;
	});

	it('prevents an async redux-persist flush from overwriting a freshly rotated session with an expired staged session', async () => {
		const freshInStorage = makeSession('fresh-v2', 'refresh-v2', 'sid-2');
		const staleInPersistoid = makeSession('expired-v1', 'refresh-v1', 'sid-1');
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify(freshInStorage), isLogin: 'true' }));

		const guardedStorage = createAuthPersistStorage(baseStorage);
		await guardedStorage.setItem(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify(staleInPersistoid),
				isLogin: 'true',
				redirectUrl: '"/developers/applications"'
			})
		);

		const savedOuter = JSON.parse(store.get('persist:auth') ?? '{}');
		expect(JSON.parse(savedOuter.session)).toEqual(freshInStorage);
		expect(savedOuter.redirectUrl).toBe('"/developers/applications"');
	});

	it('preserves a newer rotated token (higher exp) even when the older staged token is not yet locally expired', async () => {
		const makeExpSession = (jti: string, exp: number): ApiSession => ({
			token: `header.${Buffer.from(JSON.stringify({ uid: '1767478432163199777', jti, exp })).toString('base64url')}.${jti}`,
			refresh_token: makeToken(`r-${jti}`),
			session_id: 'sid-1',
			api_url: 'https://api.mezon.ai',
			created: true
		});
		const newerRotated = makeExpSession('fresh-newer', 2000);
		const olderUnexpired = makeExpSession('fresh-older', 1500);
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify(newerRotated), isLogin: 'true' }));

		const guardedStorage = createAuthPersistStorage(baseStorage);
		await guardedStorage.setItem('persist:auth', JSON.stringify({ session: JSON.stringify(olderUnexpired), isLogin: 'true' }));

		const savedOuter = JSON.parse(store.get('persist:auth') ?? '{}');
		expect(JSON.parse(savedOuter.session)).toEqual(newerRotated);
	});

	it('allows explicit logout and different-account writes without interference', async () => {
		const freshInStorage = makeSession('fresh-v2', 'refresh-v2');
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify(freshInStorage), isLogin: 'true' }));

		const guardedStorage = createAuthPersistStorage(baseStorage);
		await guardedStorage.setItem('persist:auth', JSON.stringify({ session: 'null', isLogin: 'false' }));

		expect(JSON.parse(store.get('persist:auth') ?? '{}')).toEqual({ session: 'null', isLogin: 'false' });
	});
});

describe('setupAuthStorageSync', () => {
	const store = new Map<string, string>();
	const listeners = new Map<string, Set<(event?: unknown) => void>>();

	beforeEach(() => {
		jest.clearAllMocks();
		store.clear();
		listeners.clear();
		const localStorageMock = {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => store.set(key, value),
			removeItem: (key: string) => store.delete(key)
		};
		Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, configurable: true });
		Object.defineProperty(globalThis, 'window', {
			value: {
				localStorage: localStorageMock,
				addEventListener: (type: string, cb: (event?: unknown) => void) => {
					if (!listeners.has(type)) listeners.set(type, new Set());
					listeners.get(type)?.add(cb);
				},
				removeEventListener: (type: string, cb: (event?: unknown) => void) => {
					listeners.get(type)?.delete(cb);
				}
			},
			configurable: true
		});
	});

	afterEach(() => {
		delete (globalThis as { localStorage?: unknown }).localStorage;
		delete (globalThis as { window?: unknown }).window;
	});

	it('syncs a session that has an empty access token when refresh_token is still present', () => {
		let currentSession: ApiSession | null = null;
		const cleanup = setupAuthStorageSync(() => currentSession);

		const refreshOnly: ApiSession = { ...makeSession('fresh-1', 'refresh-1'), token: '' };
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify(refreshOnly), isLogin: 'true' }));
		listeners.get('storage')?.forEach((cb) => cb({ key: 'persist:auth', storageArea: window.localStorage }));

		expect(publishSessionUpdate).toHaveBeenCalledWith(refreshOnly, 'cross-tab');
		currentSession = refreshOnly;
		cleanup();
	});

	it('adopts fresher same-account tokens when the tab regains focus without falsely logging out unflushed logins', () => {
		const currentSession: ApiSession | null = makeSession('expired-old', 'refresh-old');
		store.set('persist:auth', JSON.stringify({ session: 'null', isLogin: 'false' }));
		const cleanup = setupAuthStorageSync(() => currentSession);

		// Unflushed same-tab login (storage still says null): focus must NOT publish a null logout.
		listeners.get('focus')?.forEach((cb) => cb());
		expect(publishSessionUpdate).not.toHaveBeenCalled();

		// Another tab wrote fresh rotated tokens for the same account while this tab was unfocused.
		const rotatedFresh = makeSession('fresh-new', 'refresh-new');
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify(rotatedFresh), isLogin: 'true' }));
		listeners.get('focus')?.forEach((cb) => cb());

		expect(publishSessionUpdate).toHaveBeenCalledWith(rotatedFresh, 'cross-tab');
		cleanup();
	});
});
