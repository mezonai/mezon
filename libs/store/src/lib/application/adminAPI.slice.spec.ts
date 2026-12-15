import { fetchSessionRefresh, isJwtExpired, publishSessionUpdate } from '@mezon/transport';
import type { AdminSessionContext } from '../auth/adminSession';
import { getAdminSession } from '../auth/adminSession';
import type { ISession } from '../auth/auth.slice';
import { callApiAdmin } from './adminAPI.slice';

jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../transport/src/lib/sessionRecovery'),
		fetchSessionRefresh: jest.fn(),
		isJwtExpired: jest.fn(),
		isRefreshRefused: (status: number) => [400, 401, 403].includes(status),
		publishSessionUpdate: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('../auth/auth.slice', () => ({
	authActions: {
		updateSession: (session: ISession) => ({ type: 'auth/updateSession', payload: session }),
		resetSession: () => ({ type: 'auth/resetSession' })
	}
}));

const token = (version: string, uid = '1767478432163199777') =>
	`header.${Buffer.from(`{"uid":${uid},"jti":"${version}"}`).toString('base64url')}.signature`;

const baseSession: ISession = {
	token: token('unexpired-access'),
	refresh_token: token('valid-refresh'),
	created: true,
	created_at: 1000,
	user_id: 'user-1',
	session_id: 'sid-1',
	api_url: 'https://api.mezon.ai:8088',
	is_remember: true
};
const makeContext = (session: ISession = { ...baseSession }) => {
	const state = { auth: { session: session as ISession | null } };
	const dispatch = jest.fn((action: { type: string; payload?: ISession }) => {
		if (action.type === 'auth/updateSession' && action.payload) state.auth.session = action.payload;
		if (action.type === 'auth/resetSession') state.auth.session = null;
		return action;
	});
	return { context: { getState: () => state, dispatch } as unknown as AdminSessionContext, state, dispatch };
};
const response = (status = 200, detail = '') =>
	({
		status,
		ok: status === 200,
		arrayBuffer: async () => Uint8Array.from([42]).buffer,
		text: async () => detail
	}) as Response;
const deferred = <T>() => {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => (resolve = done));
	return { promise, resolve };
};
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalEnv = { ...process.env };
const data = Uint8Array.from([1, 2, 3]);
const path = '/mezon.api.Mezon/ListApps';
const decodeBody = jest.fn((bytes: Uint8Array) => ({ value: bytes[0] }));
const request = (context: AdminSessionContext) => callApiAdmin({ path, data, thunkAPI: context, decodeBody });
const storage = new Map<string, string>();
const storeSession = (session: ISession) => storage.set('persist:auth', JSON.stringify({ session: JSON.stringify(session) }));

beforeEach(() => {
	jest.useFakeTimers();
	jest.clearAllMocks();
	storage.clear();
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value)
		},
		configurable: true
	});
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	globalThis.fetch = fetchMock;
	fetchMock.mockReset().mockResolvedValue(response());
	jest.mocked(isJwtExpired).mockImplementation((value) =>
		[token('expired-original'), token('expired-by-local-clock'), token('expired-access')].includes(value ?? '')
	);
	jest.mocked(fetchSessionRefresh)
		.mockReset()
		.mockResolvedValue({ status: 200, tokens: { token: token('new-access'), refresh_token: token('new-refresh') } });
	process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
	process.env.NX_CHAT_APP_API_PORT = '8088';
	process.env.NX_CHAT_APP_API_SECURE = 'true';
	process.env.NX_CHAT_APP_API_KEY = 'key';
});

afterEach(() => {
	globalThis.fetch = originalFetch;
	if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
	else delete (globalThis as { navigator?: unknown }).navigator;
	process.env = { ...originalEnv };
	delete (globalThis as { localStorage?: unknown }).localStorage;
	jest.restoreAllMocks();
	jest.useRealTimers();
});

describe('callApiAdmin authentication recovery', () => {
	it('sends and decodes protobuf without refreshing a valid session', async () => {
		const { context } = makeContext();
		await expect(request(context)).resolves.toEqual({ value: 42 });
		expect(fetchMock).toHaveBeenCalledWith(`https://api.mezon.ai:8088${path}`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token('unexpired-access')}`, Accept: 'application/proto', 'Content-Type': 'application/proto' },
			body: data
		});
		expect(decodeBody).toHaveBeenCalledWith(Uint8Array.from([42]));
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
	});

	it.each([401, 403])('refreshes a rejected JWT after HTTP %i and replays the request once', async (status) => {
		const { context, state } = makeContext();
		fetchMock.mockResolvedValueOnce(response(status));
		await expect(request(context)).resolves.toEqual({ value: 42 });

		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchSessionRefresh).toHaveBeenCalledWith('https://api.mezon.ai:8088', 'key', token('valid-refresh'), true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[1][1]).toEqual({
			method: 'POST',
			headers: { Authorization: `Bearer ${token('new-access')}`, Accept: 'application/proto', 'Content-Type': 'application/proto' },
			body: data
		});
		expect(state.auth.session?.token).toBe(token('new-access'));
		expect(publishSessionUpdate).toHaveBeenCalledWith(state.auth.session, 'refresh');
	});

	it('invalidates the trust window for a freshly issued token when the server returns 401', async () => {
		const { context } = makeContext({ ...baseSession, token: token('expired-original') });
		jest.mocked(fetchSessionRefresh)
			.mockResolvedValueOnce({ status: 200, tokens: { token: token('expired-by-local-clock'), refresh_token: token('rotated-refresh') } })
			.mockResolvedValueOnce({ status: 200, tokens: { token: token('accepted-access'), refresh_token: token('new-refresh') } });
		await getAdminSession(context);
		await getAdminSession(context);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		fetchMock.mockResolvedValueOnce(response(401));
		await request(context);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(2);
		expect(fetchSessionRefresh).toHaveBeenLastCalledWith('https://api.mezon.ai:8088', 'key', token('rotated-refresh'), true);
		expect(fetchMock.mock.calls.map(([, options]) => options.headers.Authorization)).toEqual([
			`Bearer ${token('expired-by-local-clock')}`,
			`Bearer ${token('accepted-access')}`
		]);
	});

	it('clears the session for AdminGate when the replay also returns 401, without a refresh loop', async () => {
		const { context, state, dispatch } = makeContext();
		fetchMock.mockResolvedValue(response(401));
		await expect(request(context)).rejects.toMatchObject({ name: 'AdminSessionExpiredError', status: 401 });
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(state.auth.session).toBeNull();
		expect(dispatch).toHaveBeenCalledWith({ type: 'auth/resetSession' });
		expect(decodeBody).not.toHaveBeenCalled();
	});

	it('clears a revoked session with no refresh token', async () => {
		const { context, state } = makeContext({ ...baseSession, refresh_token: '' });
		fetchMock.mockResolvedValue(response(401));
		await expect(request(context)).rejects.toMatchObject({ name: 'AdminSessionExpiredError' });
		expect(state.auth.session).toBeNull();
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('refreshes the current session even when optional user metadata is absent', async () => {
		const { context, state } = makeContext({ ...baseSession, user_id: undefined });
		fetchMock.mockResolvedValueOnce(response(401));
		await expect(request(context)).resolves.toEqual({ value: 42 });
		expect(state.auth.session?.token).toBe(token('new-access'));
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
	});

	it.each([400, 401, 403])(
		'clears the session on confirmed refresh refusal %s, even if storage retains the unexpired revoked JWT',
		async (status) => {
			const { context, state } = makeContext();
			storeSession({ ...baseSession });
			fetchMock.mockResolvedValue(response(401));
			jest.mocked(fetchSessionRefresh).mockResolvedValue({ status, tokens: null });
			const result = request(context).catch((error) => error);
			await jest.advanceTimersByTimeAsync(1000);
			expect(await result).toMatchObject({ name: 'AdminSessionExpiredError' });
			expect(state.auth.session).toBeNull();
			expect(fetchSessionRefresh).toHaveBeenCalledTimes(2);
			expect(fetchMock).toHaveBeenCalledTimes(1);
		}
	);

	it.each([0, 408, 429, 500, 503])(
		'preserves the session on transient refresh failure %s and refreshes again on the next request',
		async (status) => {
			const { context, state, dispatch } = makeContext();
			fetchMock.mockResolvedValueOnce(response(401));
			jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status, tokens: null });
			await expect(request(context)).rejects.toThrow(`SessionRefresh HTTP ${status}`);
			expect(state.auth.session).toEqual(baseSession);
			expect(dispatch).not.toHaveBeenCalledWith({ type: 'auth/resetSession' });
			expect(fetchMock).toHaveBeenCalledTimes(1);

			await expect(request(context)).resolves.toEqual({ value: 42 });
			expect(fetchSessionRefresh).toHaveBeenCalledTimes(2);
			expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${token('new-access')}`);
		}
	);

	it('propagates a persistent 403 after one replay and keeps the refreshed session', async () => {
		const { context, state, dispatch } = makeContext();
		fetchMock.mockResolvedValue(response(403, 'Permission denied'));
		await expect(request(context)).rejects.toMatchObject({ status: 403, message: 'Permission denied' });
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(state.auth.session?.token).toBe(token('new-access'));
		expect(dispatch).not.toHaveBeenCalledWith({ type: 'auth/resetSession' });
	});

	it.each([400, 500])('propagates HTTP %s without refreshing or clearing the session', async (status) => {
		const { context, state } = makeContext();
		fetchMock.mockResolvedValue(response(status, 'server detail'));
		await expect(request(context)).rejects.toMatchObject({ status, message: 'server detail' });
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
		expect(state.auth.session).toEqual(baseSession);
	});

	it('propagates fetch failures without logging out', async () => {
		const { context, state } = makeContext();
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		await expect(request(context)).rejects.toThrow('Failed to fetch');
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
		expect(state.auth.session).toEqual(baseSession);
	});

	it.each([
		['true', 'https'],
		['false', 'http'],
		[undefined, 'http']
	])('uses NX_CHAT_APP_API_SECURE=%s for both refresh and API requests', async (secure, scheme) => {
		if (secure === undefined) delete process.env.NX_CHAT_APP_API_SECURE;
		else process.env.NX_CHAT_APP_API_SECURE = secure;
		const { context } = makeContext({ ...baseSession, token: token('expired-access') });
		await request(context);
		expect(fetchSessionRefresh).toHaveBeenCalledWith(`${scheme}://api.mezon.ai:8088`, 'key', token('valid-refresh'), true);
		expect(fetchMock).toHaveBeenCalledWith(`${scheme}://api.mezon.ai:8088${path}`, expect.anything());
	});

	it('shares one in-flight refresh across simultaneous 401 responses', async () => {
		const { context } = makeContext();
		const refresh = deferred<Awaited<ReturnType<typeof fetchSessionRefresh>>>();
		jest.mocked(fetchSessionRefresh).mockReturnValueOnce(refresh.promise);
		fetchMock.mockImplementation(async (_url, options) =>
			response(options.headers.Authorization === `Bearer ${token('unexpired-access')}` ? 401 : 200)
		);
		const requests = Promise.all([request(context), request(context)]);
		await jest.advanceTimersByTimeAsync(0);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		refresh.resolve({ status: 200, tokens: { token: token('new-access'), refresh_token: token('new-refresh') } });
		await expect(requests).resolves.toEqual([{ value: 42 }, { value: 42 }]);
		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(publishSessionUpdate).toHaveBeenCalledTimes(1);
	});

	it('uses the newer token for a late 401 instead of starting another refresh', async () => {
		const { context } = makeContext();
		const late = deferred<Response>();
		fetchMock.mockReturnValueOnce(late.promise).mockResolvedValueOnce(response(401));
		const lateRequest = request(context);
		await request(context);
		late.resolve(response(401));
		await expect(lateRequest).resolves.toEqual({ value: 42 });
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe(`Bearer ${token('new-access')}`);
	});

	it('shares recovery across separate stores through the browser lock and persisted tokens', async () => {
		let queue = Promise.resolve();
		const lockRequest = jest.fn((_name: string, work: () => Promise<unknown>) => {
			const pending = queue.then(work);
			queue = pending.then(
				() => undefined,
				() => undefined
			);
			return pending;
		});
		Object.defineProperty(globalThis, 'navigator', { value: { locks: { request: lockRequest } }, configurable: true });
		storeSession(baseSession);
		const first = makeContext();
		const second = makeContext();
		fetchMock.mockImplementation(async (_url, options) =>
			response(options.headers.Authorization === `Bearer ${token('unexpired-access')}` ? 401 : 200)
		);

		await expect(Promise.all([request(first.context), request(second.context)])).resolves.toEqual([{ value: 42 }, { value: 42 }]);

		expect(lockRequest).toHaveBeenCalledTimes(2);
		expect(lockRequest).toHaveBeenCalledWith('mezon-session-recovery', expect.any(Function));
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(first.state.auth.session?.token).toBe(token('new-access'));
		expect(second.state.auth.session?.token).toBe(token('new-access'));
	});

	it('does not replay an old request under a different logged-in account', async () => {
		const { context, state } = makeContext();
		const late = deferred<Response>();
		fetchMock.mockReturnValueOnce(late.promise);
		const result = request(context).catch((error) => error);
		await jest.advanceTimersByTimeAsync(0);
		state.auth.session = { ...baseSession, user_id: 'other-user', token: token('other-token', '1767478432163199778') };
		late.resolve(response(401));
		expect(await result).toMatchObject({ message: 'Your session has changed. Please try again.' });
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
		expect(state.auth.session.user_id).toBe('other-user');
	});

	it('does not sign out a newer session when an old retry eventually returns 401', async () => {
		const { context, state, dispatch } = makeContext();
		const late = deferred<Response>();
		fetchMock.mockResolvedValueOnce(response(401)).mockReturnValueOnce(late.promise);
		const result = request(context).catch((error) => error);
		await jest.advanceTimersByTimeAsync(0);
		state.auth.session = { ...baseSession, token: token('even-newer-access'), refresh_token: token('even-newer-refresh') };
		late.resolve(response(401));
		expect(await result).toMatchObject({ name: 'AdminSessionExpiredError' });
		expect(state.auth.session.token).toBe(token('even-newer-access'));
		expect(dispatch).not.toHaveBeenCalledWith({ type: 'auth/resetSession' });
	});

	it.each(['refresh', 'account switch'])(
		'preserves a sibling %s when a late retry returns 401 before Redux receives the storage event',
		async (change) => {
			const { context, state, dispatch } = makeContext();
			const late = deferred<Response>();
			fetchMock.mockResolvedValueOnce(response(401)).mockReturnValueOnce(late.promise);
			const result = request(context).catch((error) => error);
			await jest.advanceTimersByTimeAsync(0);
			const uid = change === 'refresh' ? '1767478432163199777' : '1767478432163199778';
			const sibling = { ...baseSession, token: token('sibling-access', uid), refresh_token: token('sibling-refresh', uid) };
			storeSession(sibling);
			late.resolve(response(401));

			expect(await result).toMatchObject({ message: 'Your session has changed. Please try again.' });
			expect(state.auth.session).not.toBeNull();
			expect(JSON.parse(JSON.parse(storage.get('persist:auth') ?? '{}').session)).toEqual(sibling);
			expect(dispatch).not.toHaveBeenCalledWith({ type: 'auth/resetSession' });
		}
	);

	it('uses fresh tokens from a sibling tab when the refresh token was rotated there', async () => {
		const { context, state } = makeContext();
		const rotated = { ...baseSession, token: token('tab-access'), refresh_token: token('tab-refresh') };
		fetchMock.mockResolvedValueOnce(response(401));
		jest.mocked(fetchSessionRefresh).mockImplementationOnce(async () => {
			storeSession(rotated);
			return { status: 401, tokens: null };
		});
		const result = request(context);
		await jest.advanceTimersByTimeAsync(1000);
		await expect(result).resolves.toEqual({ value: 42 });
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(state.auth.session).toEqual(rotated);
		expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${token('tab-access')}`);
	});

	it('does not restore persisted credentials if the user logs out while waiting to confirm refresh refusal', async () => {
		const { context, state, dispatch } = makeContext();
		storeSession(baseSession);
		fetchMock.mockResolvedValueOnce(response(401));
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status: 401, tokens: null });
		const result = request(context).catch((error) => error);
		await jest.advanceTimersByTimeAsync(0);
		storeSession({ ...baseSession, token: token('tab-access') });
		state.auth.session = null;
		await jest.advanceTimersByTimeAsync(1000);
		expect(await result).toMatchObject({ message: 'Your session has changed. Please try again.' });
		expect(state.auth.session).toBeNull();
		expect(dispatch).not.toHaveBeenCalled();
	});
});
