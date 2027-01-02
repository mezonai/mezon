import { configureStore } from '@reduxjs/toolkit';
import { AppList, Session, SessionLogoutRequest, SessionRefreshRequest } from 'mezon-js-protobuf';
import { PAUSE, persistReducer, persistStore } from 'redux-persist';
import { clearApiCallTracker } from '../cache-metadata';

// Provide browser globals before loading store slices that read window.navigator on module import.
const memoryLocal = new Map<string, string>();
const windowListeners = new Map<string, Set<(event?: unknown) => void>>();
const documentListeners = new Map<string, Set<(event?: unknown) => void>>();

const localStorageMock = {
	getItem: (key: string) => (memoryLocal.has(key) ? (memoryLocal.get(key) as string) : null),
	setItem: (key: string, value: string) => {
		memoryLocal.set(key, String(value));
	},
	removeItem: (key: string) => {
		memoryLocal.delete(key);
	},
	clear: () => {
		memoryLocal.clear();
	},
	key: (index: number) => Array.from(memoryLocal.keys())[index] ?? null,
	get length() {
		return memoryLocal.size;
	}
};

Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, configurable: true, writable: true });
Object.defineProperty(globalThis, 'navigator', {
	value: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64' },
	configurable: true,
	writable: true
});
Object.defineProperty(globalThis, 'Audio', {
	value: class MockAudio {
		canPlayType() {
			return '';
		}
	},
	configurable: true,
	writable: true
});
Object.defineProperty(globalThis, 'document', {
	value: {
		visibilityState: 'visible',
		addEventListener: (type: string, cb: (event?: unknown) => void) => {
			if (!documentListeners.has(type)) documentListeners.set(type, new Set());
			documentListeners.get(type)?.add(cb);
		},
		removeEventListener: (type: string, cb: (event?: unknown) => void) => {
			documentListeners.get(type)?.delete(cb);
		}
	},
	configurable: true,
	writable: true
});
Object.defineProperty(globalThis, 'window', {
	value: {
		navigator: globalThis.navigator,
		localStorage: localStorageMock,
		matchMedia: () => ({
			matches: false,
			addListener: () => undefined,
			removeListener: () => undefined,
			addEventListener: () => undefined,
			removeEventListener: () => undefined
		}),
		location: {
			origin: 'https://mezon.ai',
			pathname: '/developers/dashboard',
			search: '',
			hash: '',
			reload: jest.fn(),
			replace: jest.fn()
		},
		addEventListener: (type: string, cb: (event?: unknown) => void) => {
			if (!windowListeners.has(type)) windowListeners.set(type, new Set());
			windowListeners.get(type)?.add(cb);
		},
		removeEventListener: (type: string, cb: (event?: unknown) => void) => {
			windowListeners.get(type)?.delete(cb);
		},
		dispatchEvent: () => true
	},
	configurable: true,
	writable: true
});

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/translations', () => ({ t: (k: string) => k }), { virtual: true });
jest.mock('@mezon/utils', () => ({
	cancelAllEagerPreUploads: jest.fn(),
	clearPendingUploads: jest.fn(async () => undefined),
	LIMIT_CLAN_ITEM: 50,
	trackError: jest.fn()
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../badge/badgeService', () => ({ badgeService: { onReconnect: jest.fn() } }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({
	cdnSignatureActions: { removeAll: jest.fn(() => ({ type: 'cdnSignature/removeAll' })) }
}));
jest.mock('../channels/channelUser.slice', () => ({
	listChannelsByUserActions: { removeAll: jest.fn(() => ({ type: 'channelUser/removeAll' })) }
}));
jest.mock('../fcm/fcm.slice', () => ({
	fcmActions: { clearGotifyToken: jest.fn(() => ({ type: 'fcm/clearGotifyToken' })) }
}));
jest.mock('../gallery/gallery.slice', () => ({
	galleryActions: { removeAll: jest.fn(() => ({ type: 'gallery/removeAll' })) }
}));
jest.mock('../messages/messages.slice', () => ({
	messagesActions: { removeAll: jest.fn(() => ({ type: 'messages/removeAll' })) }
}));
jest.mock('../stream/videoStream.slice', () => ({
	getVideoStreamState: jest.fn(),
	videoStreamActions: { resetPlayback: jest.fn(() => ({ type: 'videoStream/resetPlayback' })) },
	watchStream: jest.fn()
}));
jest.mock('../voice/voice.slice', () => ({
	voiceActions: { resetVoiceControl: jest.fn(() => ({ type: 'voice/resetVoiceControl' })) }
}));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: { fetchZkProofs: jest.fn(), setLogout: jest.fn(() => ({ type: 'wallet/setLogout' })) }
}));
jest.mock('mmn-client-js', () => ({
	ZkClient: jest.fn(() => ({})),
	DongClient: jest.fn(() => ({})),
	MmnClient: jest.fn(() => ({})),
	IndexerClient: jest.fn(() => ({}))
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const { clearServerIssuedToken, getLastSessionSnapshot, noteServerIssuedToken, readStoredSession, resetSessionBridge } =
	require('@mezon/transport') as typeof import('@mezon/transport');
const { adminApplicationReducer, fetchApplications } =
	require('../application/applications.slice') as typeof import('../application/applications.slice');
const { dashboardReducer, exportClansCsv, fetchAllClansMetrics, fetchClansList, fetchRoomStatisticsByRoomId, fetchRooms } =
	require('../dashboard/dashboard.slice') as typeof import('../dashboard/dashboard.slice');
const { errorListenerMiddleware } = require('../errors/errors.listener') as typeof import('../errors/errors.listener');
const { TOASTS_FEATURE_KEY, toastsReducer } = require('../toasts') as typeof import('../toasts');
const { ensureAdminSession, getAdminSession } = require('./adminSession') as typeof import('./adminSession');
const { AUTH_FEATURE_KEY, authActions, authReducer, logOut, setupSessionSyncListener } = require('./auth.slice') as typeof import('./auth.slice');
const { createAuthPersistStorage, setAuthPersistPaused } = require('./authPersistStorage') as typeof import('./authPersistStorage');
const { setupAuthStorageSync } = require('./authStorageSync') as typeof import('./authStorageSync');
/* eslint-enable @typescript-eslint/no-var-requires */

const makeRealJwt = (uid: string, jti: string, expSeconds: number): string => {
	const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
	const payload = Buffer.from(`{"uid":${uid},"jti":"${jti}","exp":${expSeconds}}`).toString('base64url');
	return `${header}.${payload}.sig-${jti}`;
};

const protoResponse = (status: number, bytes: Uint8Array) =>
	({
		status,
		ok: status >= 200 && status < 300,
		arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
		text: async () => ''
	}) as Response;

const jsonResponse = (status: number, payload: unknown) =>
	({
		status,
		ok: status >= 200 && status < 300,
		statusText: status === 401 ? 'Unauthorized' : 'OK',
		json: async () => payload,
		text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload))
	}) as Response;

const encodeSessionProto = (token: string, refreshToken: string, extra: Partial<Session> = {}) =>
	Session.encode(
		Session.fromPartial({
			token,
			refresh_token: refreshToken,
			...extra
		})
	).finish();

const encodeAppListProto = (ids: string[]) =>
	AppList.encode(
		AppList.fromPartial({
			apps: ids.map((id) => ({ id, appname: `App ${id}` }))
		})
	).finish();

const asyncWebStorage = {
	getItem: async (key: string) => localStorageMock.getItem(key),
	setItem: async (key: string, value: string) => localStorageMock.setItem(key, value),
	removeItem: async (key: string) => localStorageMock.removeItem(key)
};

async function createRealAdminRuntime(extraMezon?: unknown) {
	const store = configureStore({
		reducer: {
			[AUTH_FEATURE_KEY]: persistReducer({ key: 'auth', storage: createAuthPersistStorage(asyncWebStorage), timeout: 0 }, authReducer),
			adminApplication: adminApplicationReducer,
			dashboard: dashboardReducer,
			[TOASTS_FEATURE_KEY]: toastsReducer
		},
		middleware: (getDefaultMiddleware) =>
			getDefaultMiddleware({
				thunk: { extraArgument: { mezon: extraMezon ?? {} } },
				immutableCheck: false,
				serializableCheck: false
			}).prepend(errorListenerMiddleware.middleware)
	});

	const persistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
		const p = persistStore(store, undefined, () => resolve(p));
	});
	const unsubSync = setupSessionSyncListener(store);
	const unsubStorage = setupAuthStorageSync(() => store.getState().auth.session ?? null);

	return {
		store,
		persistor,
		cleanup: async () => {
			unsubSync();
			unsubStorage();
			persistor.pause();
			await persistor.flush();
		}
	};
}

describe('Admin Full-Stack Refresh Token & Multi-Tab Chaos Integration', () => {
	const originalFetch = globalThis.fetch;
	const originalEnv = { ...process.env };
	const fetchMock = jest.fn();
	const UID = '1767478432163199777';

	beforeEach(() => {
		jest.clearAllMocks();
		memoryLocal.clear();
		windowListeners.clear();
		documentListeners.clear();
		setAuthPersistPaused(false);
		clearServerIssuedToken();
		resetSessionBridge();
		clearApiCallTracker();
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		(window.location.reload as jest.Mock).mockClear();
		(window.location.replace as jest.Mock).mockClear();
		process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
		process.env.NX_CHAT_APP_API_PORT = '443';
		process.env.NX_CHAT_APP_API_SECURE = 'true';
		process.env.NX_CHAT_APP_API_KEY = 'prod-key';
		process.env.NX_CHAT_APP_API_GW_HOST = 'gw.mezon.ai';
		process.env.NX_CHAT_APP_API_GW_PORT = '443';
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		process.env = { ...originalEnv };
	});

	it('rehydrates an expired Chat JWT on Admin entry, refreshes once, sets isLogin=true, and runs ListApps + Dashboard with 0 error toasts', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const expiredJwt = makeRealJwt(UID, 'chat-expired', nowSec - 300);
		const validRefresh = makeRealJwt(UID, 'chat-rt-1', nowSec + 86400 * 20);
		const renewedJwt = makeRealJwt(UID, 'admin-fresh', nowSec + 600);
		const renewedRefresh = makeRealJwt(UID, 'admin-rt-2', nowSec + 86400 * 30);

		// Simulate persist:auth where isLogin accidentally drifted to 'false' while session has refresh_token.
		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: expiredJwt,
					refresh_token: validRefresh,
					session_id: 'sid-chat-1',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'false'
			})
		);

		let refreshCalls = 0;
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				refreshCalls += 1;
				const decodedReq = SessionRefreshRequest.decode(init?.body as Uint8Array);
				expect(decodedReq.token).toBe(validRefresh);
				expect(decodedReq.is_remember).toBe(true);
				return protoResponse(200, encodeSessionProto(renewedJwt, renewedRefresh));
			}
			const authHeader = (init?.headers as Record<string, string>)?.Authorization;
			expect(authHeader).toBe(`Bearer ${renewedJwt}`);
			if (url.endsWith('/mezon.api.Mezon/ListApps')) {
				return protoResponse(200, encodeAppListProto(['1001', '1002']));
			}
			if (url.includes('/dashboard/rooms')) {
				return jsonResponse(200, { status: 'ok', total: 1, limit: 10, page: 1, rooms: [] });
			}
			return jsonResponse(200, { success: true, data: { labels: [], clans: [], pagination: { total: 0, totalPages: 0, page: 1 } } });
		});

		const runtime = await createRealAdminRuntime();
		try {
			const gateSession = await runtime.store.dispatch(ensureAdminSession()).unwrap();
			expect(gateSession.token).toBe(renewedJwt);
			expect(runtime.store.getState().auth.isLogin).toBe(true);

			const [apps, metrics, clans, rooms] = await Promise.all([
				runtime.store.dispatch(fetchApplications({})),
				runtime.store.dispatch(fetchAllClansMetrics({ start: '2026-12-20', end: '2026-12-29' })),
				runtime.store.dispatch(fetchClansList({ start: '2026-12-20', end: '2026-12-29', page: 1, limit: 10 })),
				runtime.store.dispatch(fetchRooms({ page: 1, limit: 10 }))
			]);

			expect(fetchApplications.fulfilled.match(apps)).toBe(true);
			expect(fetchAllClansMetrics.fulfilled.match(metrics)).toBe(true);
			expect(fetchClansList.fulfilled.match(clans)).toBe(true);
			expect(fetchRooms.fulfilled.match(rooms)).toBe(true);
			expect(refreshCalls).toBe(1);
			expect(runtime.store.getState()[TOASTS_FEATURE_KEY].toastErrors).toEqual([]);

			await runtime.persistor.flush();
			const persistedOuter = JSON.parse(memoryLocal.get('persist:auth') ?? '{}');
			expect(persistedOuter.isLogin).toBe('true');
			expect(JSON.parse(persistedOuter.session).token).toBe(renewedJwt);
			expect(JSON.parse(persistedOuter.session).user_id).toBeUndefined();
		} finally {
			await runtime.cleanup();
		}
	});

	it('recovers 5 simultaneous API + Dashboard requests from server-side 401 "invalid token" (clock lag / revoked JWT) with 1 refresh and 0 error toasts', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		// Unexpired by client clock, but server will reject it with 401 "invalid token"!
		const revokedButLocallyUnexpiredJwt = makeRealJwt(UID, 'revoked-early', nowSec + 500);
		const validRefresh = makeRealJwt(UID, 'rt-ok', nowSec + 86400 * 10);
		const freshJwt = makeRealJwt(UID, 'fresh-after-401', nowSec + 600);
		const freshRefresh = makeRealJwt(UID, 'rt-rotated', nowSec + 86400 * 30);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: revokedButLocallyUnexpiredJwt,
					refresh_token: validRefresh,
					session_id: 'sid-1',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let refreshCalls = 0;
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				refreshCalls += 1;
				return protoResponse(200, encodeSessionProto(freshJwt, freshRefresh));
			}
			const authHeader = (init?.headers as Record<string, string>)?.Authorization;
			if (authHeader === `Bearer ${revokedButLocallyUnexpiredJwt}`) {
				return jsonResponse(401, 'invalid token');
			}
			expect(authHeader).toBe(`Bearer ${freshJwt}`);
			if (url.endsWith('/mezon.api.Mezon/ListApps')) {
				return protoResponse(200, encodeAppListProto(['1001']));
			}
			if (url.includes('export-csv')) {
				return jsonResponse(200, { csv_data: 'Y2xhbg==', filename: 'clans.csv' });
			}
			if (url.includes('/dashboard/rooms')) {
				return jsonResponse(200, { status: 'ok', total: 0, limit: 10, page: 1, rooms: [] });
			}
			return jsonResponse(200, { success: true, data: { labels: [], clans: [], pagination: { total: 0, totalPages: 0, page: 1 } } });
		});

		const runtime = await createRealAdminRuntime();
		try {
			// AdminGate passes initially because JWT appears unexpired locally.
			await runtime.store.dispatch(ensureAdminSession()).unwrap();
			expect(refreshCalls).toBe(0);

			// All 5 requests fire concurrently and all 5 hit 401 "invalid token".
			const results = await Promise.all([
				runtime.store.dispatch(fetchApplications({})),
				runtime.store.dispatch(fetchAllClansMetrics({ start: '2026-12-20', end: '2026-12-29' })),
				runtime.store.dispatch(fetchClansList({ start: '2026-12-20', end: '2026-12-29', page: 1, limit: 10 })),
				runtime.store.dispatch(fetchRooms({ page: 1, limit: 10 })),
				runtime.store.dispatch(exportClansCsv({ start: '2026-12-20', end: '2026-12-29', rangeType: 'daily', columns: ['clan_name'] }))
			]);

			for (const action of results) {
				expect(action.meta.requestStatus).toBe('fulfilled');
			}
			expect(refreshCalls).toBe(1);
			expect(runtime.store.getState().auth.session?.token).toBe(freshJwt);
			expect(runtime.store.getState()[TOASTS_FEATURE_KEY].toastErrors).toEqual([]);

			// Subsequent fetchApplications must hit the 20-minute cache even though the short-lived JWT rotated!
			fetchMock.mockClear();
			const cachedApps = await runtime.store.dispatch(fetchApplications({}));
			expect(fetchApplications.fulfilled.match(cachedApps)).toBe(true);
			expect((cachedApps.payload as { fromCache?: boolean }).fromCache).toBe(true);
			expect(fetchMock).not.toHaveBeenCalled();
		} finally {
			await runtime.cleanup();
		}
	});

	it('keeps the renewed session alive and surfaces the error when Dashboard still returns 401 right after a successful renewal, while expiring on Mezon API 401', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const initialJwt = makeRealJwt(UID, 'tok-1', nowSec + 500);
		const initialRefresh = makeRealJwt(UID, 'rt-1', nowSec + 86400);
		const rotatedJwt = makeRealJwt(UID, 'tok-2', nowSec + 600);
		const rotatedRefresh = makeRealJwt(UID, 'rt-2', nowSec + 86400);
		const rotatedJwt2 = makeRealJwt(UID, 'tok-3', nowSec + 700);
		const rotatedRefresh2 = makeRealJwt(UID, 'rt-3', nowSec + 86400);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: initialJwt,
					refresh_token: initialRefresh,
					session_id: 'sid-1',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let refreshCall = 0;
		fetchMock.mockImplementation(async (url: string) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				refreshCall += 1;
				return refreshCall === 1
					? protoResponse(200, encodeSessionProto(rotatedJwt, rotatedRefresh))
					: protoResponse(200, encodeSessionProto(rotatedJwt2, rotatedRefresh2));
			}
			if (url.endsWith('/mezon.api.Mezon/ListApps')) {
				return protoResponse(401, new Uint8Array());
			}
			return jsonResponse(401, 'invalid token');
		});

		const runtime = await createRealAdminRuntime();
		try {
			// 1. Dashboard 401 after a successful renewal MUST NOT sign the user out of Admin or Chat, and MUST surface the error.
			const dashAction = await runtime.store.dispatch(fetchRoomStatisticsByRoomId({ roomId: 'room-42' }));
			expect(fetchRoomStatisticsByRoomId.rejected.match(dashAction)).toBe(true);
			expect(runtime.store.getState().auth.isLogin).toBe(true);
			expect(runtime.store.getState().auth.session?.token).toBe(rotatedJwt);
			expect(readStoredSession()?.token).toBe(rotatedJwt);
			expect(runtime.store.getState().dashboard.transcriptRoomDetailsById['room-42']?.statisticsError).toBe('invalid token');
			expect(runtime.store.getState()[TOASTS_FEATURE_KEY].toastErrors.length).toBe(1);

			// 2. Core Mezon API 401 after renewal still clears persist:auth synchronously with 0 additional auth-token error toasts.
			const appsAction = await runtime.store.dispatch(fetchApplications({}));
			expect(fetchApplications.rejected.match(appsAction)).toBe(true);
			expect(runtime.store.getState().auth.session).toBeNull();
			expect(runtime.store.getState().auth.isLogin).toBe(false);
			expect(readStoredSession()).toBeNull();
			expect(getLastSessionSnapshot()?.session).toBeNull();
			expect(JSON.parse(memoryLocal.get('persist:auth') ?? '{}').session).toBe('null');
			expect(JSON.parse(memoryLocal.get('persist:auth') ?? '{}').isLogin).toBe('false');
			expect(runtime.store.getState()[TOASTS_FEATURE_KEY].toastErrors.length).toBe(1);
		} finally {
			setAuthPersistPaused(true);
			await runtime.cleanup();
		}
	});

	it('prevents cross-tab ping-pong refresh storm between two live Admin stores when local PC clock is +15 minutes ahead of server', async () => {
		// Server issues JWTs with exp = realServerNow + 600s, while local Date.now() is +15 min (+900s) ahead -> exp is already 300s in the past locally!
		const localNowSec = Math.floor(Date.now() / 1000);
		const initialJwt = makeRealJwt(UID, 'skew-0', localNowSec - 1000);
		const initialRt = makeRealJwt(UID, 'skew-rt-0', localNowSec + 86400 * 20);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: initialJwt,
					refresh_token: initialRt,
					session_id: 'sid-1',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let refreshCount = 0;
		fetchMock.mockImplementation(async (url: string) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				refreshCount += 1;
				const nextJwt = makeRealJwt(UID, `skew-${refreshCount}`, localNowSec - 300);
				const nextRt = makeRealJwt(UID, `skew-rt-${refreshCount}`, localNowSec + 86400 * 25);
				return protoResponse(200, encodeSessionProto(nextJwt, nextRt));
			}
			return protoResponse(200, encodeAppListProto(['1001']));
		});

		const tabA = await createRealAdminRuntime();
		const tabB = await createRealAdminRuntime();
		try {
			// Tab A refreshes once and persists skewed-but-just-issued token + mezon_issued_token timestamp.
			const renewedA = await getAdminSession(tabA.store);
			expect(refreshCount).toBe(1);

			// Deliver storage event to Tab B.
			windowListeners.get('storage')?.forEach((cb) => cb({ key: 'persist:auth', storageArea: window.localStorage }));

			// Tab B calls getAdminSession -> must trust the server-issued token from Tab A WITHOUT refreshing again!
			const verifiedB = await getAdminSession(tabB.store);
			expect(verifiedB.token).toBe(renewedA.token);
			expect(refreshCount).toBe(1);
		} finally {
			await tabA.cleanup();
			await tabB.cleanup();
		}
	});

	it('prevents an unpaused/paused stale tab from overwriting a sibling account login via redux-persist flush', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const userASession = {
			token: makeRealJwt(UID, 'a-old', nowSec - 100),
			refresh_token: makeRealJwt(UID, 'a-rt', nowSec + 86400),
			session_id: 'sid-a',
			api_url: 'https://api.mezon.ai',
			is_remember: true,
			created: true
		};
		const userBSession = {
			token: makeRealJwt('1767478432163199778', 'b-fresh', nowSec + 600),
			refresh_token: makeRealJwt('1767478432163199778', 'b-rt', nowSec + 86400),
			session_id: 'sid-b',
			api_url: 'https://api.mezon.ai',
			is_remember: true,
			created: true
		};

		memoryLocal.set('persist:auth', JSON.stringify({ session: JSON.stringify(userASession), isLogin: 'true' }));
		const tabA = await createRealAdminRuntime();
		try {
			// Sibling tab signs in as User B in localStorage.
			const userBPersisted = JSON.stringify({ session: JSON.stringify(userBSession), isLogin: 'true' });
			memoryLocal.set('persist:auth', userBPersisted);

			// Even BEFORE pausing, an older/expired User A flush from redux-persist REHYDRATE must be dropped by createAuthPersistStorage.
			await tabA.persistor.flush();
			expect(memoryLocal.get('persist:auth')).toBe(userBPersisted);

			// AdminGate pauses auth persistence & redux-persist before resetting local Redux state prior to redirect.
			setAuthPersistPaused(true);
			tabA.store.dispatch({ type: PAUSE });
			tabA.store.dispatch(authActions.resetSession());
			await tabA.persistor.flush();

			expect(memoryLocal.get('persist:auth')).toBe(userBPersisted);
			expect(readStoredSession()?.token).toBe(userBSession.token);
		} finally {
			await tabA.cleanup();
		}
	});

	it('revokes server session via SessionLogout and clears server-issued token cache when logging out from Admin', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const activeJwt = makeRealJwt(UID, 'admin-active', nowSec + 500);
		const activeRt = makeRealJwt(UID, 'admin-rt', nowSec + 86400);
		noteServerIssuedToken(activeJwt);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: activeJwt,
					refresh_token: activeRt,
					session_id: 'sid-admin-99',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let logoutDecoded: SessionLogoutRequest | null = null;
		let logoutAuthHeader = '';
		const mockRevokeSession = jest.fn(async (session: { token: string; refresh_token: string; session_id?: string }) => {
			const res = await fetch('https://api.mezon.ai/mezon.api.Mezon/SessionLogout', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${session.session_id || session.token}`,
					'Content-Type': 'application/proto',
					Accept: 'application/proto'
				},
				body: SessionLogoutRequest.encode(
					SessionLogoutRequest.fromPartial({
						token: session.token,
						refresh_token: session.refresh_token,
						platform: 'web'
					})
				).finish()
			});
			return void res;
		});

		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/mezon.api.Mezon/SessionLogout')) {
				logoutAuthHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
				logoutDecoded = SessionLogoutRequest.decode(init?.body as Uint8Array);
				return protoResponse(200, new Uint8Array());
			}
			return protoResponse(200, new Uint8Array());
		});

		const runtime = await createRealAdminRuntime({ client: {}, revokeSession: mockRevokeSession });
		try {
			await runtime.store.dispatch(logOut({ platform: 'web' }));
			expect(mockRevokeSession).toHaveBeenCalledTimes(1);
			expect(logoutAuthHeader).toBe('Bearer sid-admin-99');
			expect(logoutDecoded).toMatchObject({
				token: activeJwt,
				refresh_token: activeRt,
				platform: 'web'
			});
			expect(runtime.store.getState().auth.session).toBeNull();
			expect(runtime.store.getState().auth.isLogin).toBe(false);
		} finally {
			await runtime.cleanup();
		}
	});

	it('blocks background Chat persist flush from overwriting fresher Admin-rotated tokens and resyncs Chat on foreground wakeup', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const staleChatJwt = makeRealJwt(UID, 'chat-stale', nowSec - 120);
		const staleChatRt = makeRealJwt(UID, 'chat-rt-stale', nowSec + 86400 * 10);
		const adminRotatedJwt = makeRealJwt(UID, 'admin-rotated', nowSec + 600);
		const adminRotatedRt = makeRealJwt(UID, 'admin-rt-rotated', nowSec + 86400 * 30);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: staleChatJwt,
					refresh_token: staleChatRt,
					session_id: 'sid-shared',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		fetchMock.mockImplementation(async (url: string) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				return protoResponse(200, encodeSessionProto(adminRotatedJwt, adminRotatedRt));
			}
			return protoResponse(200, encodeAppListProto(['1001']));
		});

		const chatTab = await createRealAdminRuntime();
		try {
			// Isolate in-process sessionBridge while Admin tab refreshes in its own tab isolate.
			const adminTab = await createRealAdminRuntime();
			try {
				await adminTab.store.dispatch(ensureAdminSession()).unwrap();
				await adminTab.persistor.flush();
			} finally {
				await adminTab.cleanup();
			}
			// Reset chatTab back to its pre-wakeup stale Redux state (simulating separate browser tab JS isolate that missed storage event).
			resetSessionBridge();
			chatTab.store.dispatch(
				authActions.updateSession({
					token: staleChatJwt,
					refresh_token: staleChatRt,
					session_id: 'sid-shared',
					api_url: 'https://api.mezon.ai',
					is_remember: true
				})
			);
			expect(readStoredSession()?.token).toBe(adminRotatedJwt);

			// Simulate a delayed persist write from Chat tab trying to write its older staged token.
			const safeStorage = createAuthPersistStorage(asyncWebStorage);
			await safeStorage.setItem(
				'persist:auth',
				JSON.stringify({
					session: JSON.stringify({
						token: staleChatJwt,
						refresh_token: staleChatRt,
						session_id: 'sid-shared',
						api_url: 'https://api.mezon.ai',
						is_remember: true
					}),
					isLogin: 'true'
				})
			);
			expect(readStoredSession()?.token).toBe(adminRotatedJwt);
			expect(readStoredSession()?.refresh_token).toBe(adminRotatedRt);
			expect(chatTab.store.getState().auth.session?.token).toBe(staleChatJwt);

			// Chat tab returns to foreground (missed storage event while backgrounded/throttled).
			documentListeners.get('visibilitychange')?.forEach((cb) => cb());
			expect(chatTab.store.getState().auth.session?.token).toBe(adminRotatedJwt);
			expect(chatTab.store.getState().auth.session?.refresh_token).toBe(adminRotatedRt);
			expect(chatTab.store.getState().auth.session?.user_id).toBeUndefined();
		} finally {
			await chatTab.cleanup();
		}
	});

	it('refreshes once on 403 token rejection, and keeps valid session alive when Dashboard returns genuine 403 permission denial after refresh', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const oldJwt = makeRealJwt(UID, 'dev-old', nowSec + 400);
		const oldRt = makeRealJwt(UID, 'dev-rt-1', nowSec + 86400);
		const freshJwt = makeRealJwt(UID, 'dev-fresh', nowSec + 600);
		const freshRt = makeRealJwt(UID, 'dev-rt-2', nowSec + 86400);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: oldJwt,
					refresh_token: oldRt,
					session_id: 'sid-dev',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let refreshCalls = 0;
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				refreshCalls += 1;
				return protoResponse(200, encodeSessionProto(freshJwt, freshRt));
			}
			const authHeader = (init?.headers as Record<string, string>)?.Authorization;
			if (url.endsWith('/mezon.api.Mezon/ListApps')) {
				if (authHeader === `Bearer ${oldJwt}`) {
					return protoResponse(403, new Uint8Array());
				}
				return protoResponse(200, encodeAppListProto(['1001']));
			}
			// Non-super-admin developer gets 403 Forbidden on super-admin Dashboard metrics even with a valid fresh token.
			return jsonResponse(403, 'forbidden: super-admin role required');
		});

		const runtime = await createRealAdminRuntime();
		try {
			const appsResult = await runtime.store.dispatch(fetchApplications({}));
			expect(fetchApplications.fulfilled.match(appsResult)).toBe(true);
			expect(refreshCalls).toBe(1);

			const dashResult = await runtime.store.dispatch(fetchAllClansMetrics({ start: '2026-12-20', end: '2026-12-29' }));
			expect(fetchAllClansMetrics.rejected.match(dashResult)).toBe(true);
			// Dashboard 403 must NOT trigger a second SessionRefresh on the shared session.
			expect(refreshCalls).toBe(1);

			// User's valid session MUST remain intact (persistent 403 is RBAC denial, not invalid session!).
			expect(runtime.store.getState().auth.isLogin).toBe(true);
			expect(runtime.store.getState().auth.session).not.toBeNull();
			expect(readStoredSession()).not.toBeNull();
		} finally {
			await runtime.cleanup();
		}
	});

	it('immediately aborts Admin requests with 0 network calls and 0 error toasts when sibling Chat tab explicitly logged out in localStorage', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const activeJwt = makeRealJwt(UID, 'still-unexpired', nowSec + 500);
		const activeRt = makeRealJwt(UID, 'still-valid-rt', nowSec + 86400);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: activeJwt,
					refresh_token: activeRt,
					session_id: 'sid-1',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		const runtime = await createRealAdminRuntime();
		try {
			// Sibling Chat tab logs out in localStorage BEFORE storage event reaches Admin tab.
			memoryLocal.set('persist:auth', JSON.stringify({ session: 'null', isLogin: 'false' }));

			const appsResult = await runtime.store.dispatch(fetchApplications({}));
			expect(fetchApplications.rejected.match(appsResult)).toBe(true);
			expect(fetchMock).not.toHaveBeenCalled();
			expect(runtime.store.getState().auth.session).toBeNull();
			expect(runtime.store.getState().auth.isLogin).toBe(false);
			expect(runtime.store.getState()[TOASTS_FEATURE_KEY].toastErrors).toEqual([]);
		} finally {
			setAuthPersistPaused(true);
			await runtime.cleanup();
		}
	});

	it('preserves 64-bit sub claim when uid is absent and trims whitespace on renewed tokens end-to-end', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
		const makeSubJwt = (jti: string, exp: number) =>
			`${header}.${Buffer.from(`{"sub":${UID},"jti":"${jti}","exp":${exp}}`).toString('base64url')}.sig`;

		const expiredSubJwt = makeSubJwt('sub-old', nowSec - 60);
		const subRt = makeSubJwt('sub-rt-1', nowSec + 86400);
		const freshSubJwt = makeSubJwt('sub-fresh', nowSec + 600);
		const freshSubRt = makeSubJwt('sub-rt-2', nowSec + 86400 * 7);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: expiredSubJwt,
					refresh_token: subRt,
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		let seenAuthHeader = '';
		fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
			if (url.endsWith('/mezon.api.Mezon/SessionRefresh')) {
				return protoResponse(200, encodeSessionProto(`  ${freshSubJwt} \n`, `\t${freshSubRt}  `));
			}
			seenAuthHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
			return protoResponse(200, encodeAppListProto(['2002']));
		});

		const runtime = await createRealAdminRuntime();
		try {
			await runtime.store.dispatch(ensureAdminSession()).unwrap();
			const apps = await runtime.store.dispatch(fetchApplications({}));
			expect(fetchApplications.fulfilled.match(apps)).toBe(true);
			expect(seenAuthHeader).toBe(`Bearer ${freshSubJwt}`);
			expect(runtime.store.getState().auth.session?.token).toBe(freshSubJwt);
			expect(runtime.store.getState().auth.session?.refresh_token).toBe(freshSubRt);
			expect(runtime.store.getState().auth.session?.user_id).toBeUndefined();
		} finally {
			await runtime.cleanup();
		}
	});

	it('prevents an unloading tab with queued redux-persist writes from resurrecting persist:auth after cross-tab localStorage.clear() logout', async () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const activeJwt = makeRealJwt(UID, 'tab-a-active', nowSec + 500);
		const activeRt = makeRealJwt(UID, 'tab-a-rt', nowSec + 86400);
		const rotatedJwt = makeRealJwt(UID, 'tab-a-just-updated', nowSec + 600);

		memoryLocal.set(
			'persist:auth',
			JSON.stringify({
				session: JSON.stringify({
					token: activeJwt,
					refresh_token: activeRt,
					session_id: 'sid-a',
					api_url: 'https://api.mezon.ai',
					is_remember: true,
					created: true
				}),
				isLogin: 'true'
			})
		);

		const tabA = await createRealAdminRuntime();
		try {
			// Queue an in-flight redux-persist setInterval write in Tab A right before Tab B logs out.
			tabA.store.dispatch(
				authActions.updateSession({
					token: rotatedJwt,
					refresh_token: activeRt,
					session_id: 'sid-a',
					api_url: 'https://api.mezon.ai',
					is_remember: true
				})
			);

			// Sibling Tab B runs logOut -> localStorage.clear() removes persist:auth and fires storage event with key === null.
			memoryLocal.clear();
			windowListeners.get('storage')?.forEach((cb) => cb({ key: null, storageArea: window.localStorage }));

			expect(window.location.reload).toHaveBeenCalledTimes(1);

			// Even if Tab A's redux-persist timer ticks before page unload completes, persist:auth MUST stay empty!
			await tabA.persistor.flush();
			expect(memoryLocal.get('persist:auth')).toBeUndefined();
			expect(readStoredSession()).toBeNull();
		} finally {
			await tabA.cleanup();
		}
	});
});
