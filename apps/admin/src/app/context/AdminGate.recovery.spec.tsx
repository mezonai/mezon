import type { ISession } from '@mezon/store';
import { fetchSessionRefresh } from '@mezon/transport';
import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import AdminGate from './AdminGate';

jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../../libs/transport/src/lib/sessionRecovery'),
		fetchSessionRefresh: jest.fn(),
		isJwtExpired: () => false,
		isRefreshRefused: (status: number) => [400, 401, 403].includes(status),
		publishSessionUpdate: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../../../../../libs/store/src/lib/auth/auth.slice', () => ({
	authActions: {
		updateSession: (session: ISession) => ({ type: 'auth/updateSession', payload: session }),
		resetSession: () => ({ type: 'auth/resetSession' })
	}
}));
jest.mock(
	'@mezon/store',
	() => ({
		...jest.requireActual('../../../../../libs/store/src/lib/auth/adminSession'),
		...jest.requireActual('../../../../../libs/store/src/lib/auth/auth.slice'),
		selectAllSession: (state: { auth: { session: ISession | null } }) => state.auth.session,
		useAppDispatch: jest.requireActual('react-redux').useDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => jest.requireActual('../../../../../libs/utils/src/lib/utils/developerPortalRedirect'), { virtual: true });

// The integration test needs the internal helper without adding it to the public store exports.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
const { callApiAdmin } = jest.requireActual<typeof import('../../../../../libs/store/src/lib/application/adminAPI.slice')>(
	'../../../../../libs/store/src/lib/application/adminAPI.slice'
);

type TestRenderer = { root: { findAllByType: (type: string) => unknown[] }; unmount: () => void };
const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');
const token = (version: string, uid = '1767478432163199777') =>
	`header.${Buffer.from(`{"uid":${uid},"jti":"${version}"}`).toString('base64url')}.signature`;

const session: ISession = {
	token: token('unexpired-access'),
	refresh_token: token('valid-refresh'),
	created: true,
	created_at: 1000,
	user_id: 'user-1',
	session_id: 'sid-1',
	api_url: 'https://api.mezon.ai',
	is_remember: true
};
const makeStore = () =>
	configureStore({
		reducer: (state = { auth: { session: session as ISession | null } }, action: { type: string; payload?: ISession }) => {
			if (action.type === 'auth/resetSession' && state.auth.session) return { auth: { session: null } };
			if (action.type === 'auth/updateSession' && action.payload) return { auth: { session: action.payload } };
			return state;
		}
	});
const response = (status: number) => ({ status, ok: status === 200, arrayBuffer: async () => new ArrayBuffer(0) }) as Response;
const fetchMock = jest.fn();
const replaceMock = jest.fn();
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
let localStore: Map<string, string>;
let sessionStore: Map<string, string>;
let renderer: TestRenderer | undefined;
const mountGate = async (store: ReturnType<typeof makeStore>) => {
	await act(async () => {
		renderer = create(
			<Provider store={store}>
				<AdminGate>
					<main>Portal</main>
				</AdminGate>
			</Provider>
		);
	});
	expect(renderer?.root.findAllByType('main')).toHaveLength(1);
};
const request = (store: ReturnType<typeof makeStore>) =>
	callApiAdmin({ path: '/mezon.api.Mezon/ListApps', data: new Uint8Array(), thunkAPI: store, decodeBody: () => ['app-1'] });

beforeEach(() => {
	jest.useFakeTimers();
	jest.clearAllMocks();
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	globalThis.fetch = fetchMock;
	fetchMock.mockReset().mockResolvedValue(response(200));
	jest.mocked(fetchSessionRefresh)
		.mockReset()
		.mockResolvedValue({ status: 200, tokens: { token: token('new-access'), refresh_token: token('new-refresh') } });
	process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
	process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
	process.env.NX_CHAT_APP_API_PORT = '443';
	process.env.NX_CHAT_APP_API_SECURE = 'true';
	localStore = new Map([['persist:auth', JSON.stringify({ session: JSON.stringify(session), isLogin: 'true' })]]);
	sessionStore = new Map();
	Object.defineProperty(globalThis, 'window', {
		value: {
			location: { origin: 'https://mezon.ai', pathname: '/developers/applications', search: '?tab=oauth', hash: '#top', replace: replaceMock }
		},
		configurable: true
	});
	for (const [name, map] of [
		['localStorage', localStore],
		['sessionStorage', sessionStore]
	] as const) {
		Object.defineProperty(globalThis, name, {
			value: {
				getItem: (key: string) => map.get(key) ?? null,
				setItem: (key: string, value: string) => map.set(key, value),
				removeItem: (key: string) => map.delete(key)
			},
			configurable: true
		});
	}
});

afterEach(async () => {
	await act(async () => renderer?.unmount());
	renderer = undefined;
	globalThis.fetch = originalFetch;
	process.env = { ...originalEnv };
	jest.restoreAllMocks();
	jest.useRealTimers();
});

describe('Admin API to AdminGate recovery', () => {
	it('keeps the portal open when a revoked token is refreshed and the replay succeeds', async () => {
		const store = makeStore();
		await mountGate(store);
		fetchMock.mockResolvedValueOnce(response(401));
		await act(async () => {
			await expect(request(store)).resolves.toEqual(['app-1']);
		});
		expect(renderer?.root.findAllByType('main')).toHaveLength(1);
		expect(store.getState().auth.session?.token).toBe(token('new-access'));
		expect(replaceMock).not.toHaveBeenCalled();
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
	});

	it.each(['refresh refused', 'replay refused'])(
		'returns to login through AdminGate when %s, clearing persistence and preserving the URL',
		async (failure) => {
			const store = makeStore();
			await mountGate(store);
			fetchMock.mockResolvedValue(response(401));
			if (failure === 'refresh refused') jest.mocked(fetchSessionRefresh).mockResolvedValue({ status: 401, tokens: null });
			await act(async () => {
				const result = request(store).catch((error) => error);
				await jest.advanceTimersByTimeAsync(1000);
				expect(await result).toMatchObject({ name: 'AdminSessionExpiredError' });
			});
			expect(store.getState().auth.session).toBeNull();
			expect(renderer?.root.findAllByType('main')).toHaveLength(0);
			expect(JSON.parse(localStore.get('persist:auth') ?? '{}')).toEqual({ session: 'null', isLogin: 'false' });
			expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/applications?tab=oauth#top');
			expect(replaceMock).toHaveBeenCalledWith('https://mezon.ai/login?redirect=%2Fdevelopers%2Fapplications%3Ftab%3Doauth%23top');
			expect(fetchMock).toHaveBeenCalledTimes(failure === 'refresh refused' ? 1 : 2);
		}
	);

	it('preserves login and persisted credentials when refresh fails temporarily', async () => {
		const store = makeStore();
		await mountGate(store);
		fetchMock.mockResolvedValueOnce(response(401));
		jest.mocked(fetchSessionRefresh).mockResolvedValue({ status: 503, tokens: null });
		await act(async () => {
			await expect(request(store)).rejects.toThrow('SessionRefresh HTTP 503');
		});
		expect(store.getState().auth.session).toEqual(session);
		expect(renderer?.root.findAllByType('main')).toHaveLength(1);
		expect(replaceMock).not.toHaveBeenCalled();
		expect(JSON.parse(localStore.get('persist:auth') ?? '{}').isLogin).toBe('true');
	});
});
