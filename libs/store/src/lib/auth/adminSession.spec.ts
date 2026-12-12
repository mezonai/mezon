import { fetchSessionRefresh, isJwtExpired, publishSessionUpdate, readStoredSession } from '@mezon/transport';
import { getAdminSession, isAdminSessionExpiredError } from './adminSession';
import type { ISession } from './auth.slice';

jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../transport/src/lib/sessionRecovery'),
		fetchSessionRefresh: jest.fn(),
		isJwtExpired: jest.fn(),
		isRefreshRefused: (status: number) => status === 400 || status === 401 || status === 403,
		publishSessionUpdate: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('./auth.slice', () => ({
	authActions: {
		updateSession: (session: ISession) => ({ type: 'auth/updateSession', payload: session }),
		resetSession: () => ({ type: 'auth/resetSession' })
	}
}));

const token = (version: string, uid = '1767478432163199777') =>
	`header.${Buffer.from(`{"uid":${uid},"jti":"${version}"}`).toString('base64url')}.signature`;

const baseSession: ISession = {
	token: token('expired-access'),
	refresh_token: token('valid-refresh'),
	created: true,
	created_at: 1000,
	user_id: 'user-1',
	session_id: 'sid-1',
	api_url: 'https://api.mezon.ai',
	is_remember: true
};

const storage = new Map<string, string>();
const storeSession = (session: ISession) => storage.set('persist:auth', JSON.stringify({ session: JSON.stringify(session), isLogin: 'true' }));

const makeContext = (session: ISession | null) => {
	const state = { auth: { session } };
	const dispatch = jest.fn((action: { type?: string; payload?: ISession }) => {
		if (action?.type === 'auth/updateSession' && action.payload) {
			state.auth.session = action.payload;
		}
		if (action?.type === 'auth/resetSession') state.auth.session = null;
		return action;
	});
	return {
		getState: () => state,
		dispatch
	};
};

beforeEach(() => {
	jest.useFakeTimers();
	jest.resetAllMocks();
	storage.clear();
	storeSession(baseSession);
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value)
		},
		configurable: true
	});
	process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
	process.env.NX_CHAT_APP_API_PORT = '443';
	process.env.NX_CHAT_APP_API_KEY = 'key';
	process.env.NX_CHAT_APP_API_SECURE = 'true';
});

afterEach(() => {
	jest.useRealTimers();
	delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('getAdminSession', () => {
	it('refreshes and persists numeric-uid sessions once for concurrent callers', async () => {
		const tokens = { token: token('fresh-access'), refresh_token: token('new-refresh') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status: 200, tokens });
		const ctx = makeContext({ ...baseSession });

		const results = await Promise.all([getAdminSession(ctx as never), getAdminSession(ctx as never)]);

		expect(results).toEqual([
			{ ...baseSession, ...tokens },
			{ ...baseSession, ...tokens }
		]);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(readStoredSession()).toEqual({ ...baseSession, ...tokens });
		expect(ctx.getState().auth.session).toEqual({ ...baseSession, ...tokens });
		expect(publishSessionUpdate).toHaveBeenCalledTimes(1);
	});

	it('throws AdminSessionExpiredError when session or refresh_token is missing', async () => {
		try {
			await getAdminSession(makeContext(null) as never);
			throw new Error('expected throw');
		} catch (error) {
			expect(isAdminSessionExpiredError(error)).toBe(true);
		}

		jest.mocked(isJwtExpired).mockReturnValue(true);
		try {
			await getAdminSession(makeContext({ ...baseSession, refresh_token: '' }) as never);
			throw new Error('expected throw');
		} catch (error) {
			expect(isAdminSessionExpiredError(error)).toBe(true);
		}
	});

	it('throws AdminSessionExpiredError on confirmed 401 refusal after retry', async () => {
		jest.mocked(isJwtExpired).mockImplementation((token) => token === baseSession.token);
		jest.mocked(fetchSessionRefresh).mockResolvedValue({ status: 401, tokens: null });

		const promise = getAdminSession(makeContext({ ...baseSession }) as never);
		const caught = promise.catch((error) => error);
		await jest.advanceTimersByTimeAsync(1000);
		const error = await caught;

		expect(fetchSessionRefresh).toHaveBeenCalledTimes(2);
		expect(isAdminSessionExpiredError(error)).toBe(true);
	});

	it('recovers when a sibling tab wrote a fresh session to localStorage after initial 401 refusal', async () => {
		const rotated: ISession = { ...baseSession, token: token('fresh-access'), refresh_token: token('new-refresh') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh).mockImplementationOnce(async () => {
			storeSession(rotated);
			return { status: 401, tokens: null };
		});

		const ctx = makeContext({ ...baseSession });
		const result = await getAdminSession(ctx as never);

		expect(result).toEqual(rotated);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		expect(ctx.dispatch).toHaveBeenCalledWith({ type: 'auth/updateSession', payload: rotated });
	});

	it('retries with rotated refresh_token from localStorage when sibling tab rotated tokens', async () => {
		const rotatedStored: ISession = { ...baseSession, refresh_token: token('rotated-refresh') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh)
			.mockImplementationOnce(async () => {
				storeSession(rotatedStored);
				return { status: 401, tokens: null };
			})
			.mockResolvedValueOnce({ status: 200, tokens: { token: token('new-access'), refresh_token: token('newest-refresh') } });

		const ctx = makeContext({ ...baseSession });
		const promise = getAdminSession(ctx as never);
		await jest.advanceTimersByTimeAsync(1000);
		const result = await promise;

		expect(fetchSessionRefresh).toHaveBeenNthCalledWith(2, 'https://api.mezon.ai:443', 'key', rotatedStored.refresh_token, true);
		expect(result.token).toBe(token('new-access'));
		expect(publishSessionUpdate).toHaveBeenCalledWith(expect.objectContaining({ token: token('new-access') }), 'refresh');
	});

	it.each(['logout', 'account switch'])('does not overwrite a sibling %s while refresh is pending', async (change) => {
		const replacement =
			change === 'logout'
				? null
				: {
						...baseSession,
						token: token('other-access', '1767478432163199778'),
						refresh_token: token('other-refresh', '1767478432163199778')
					};
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh).mockImplementationOnce(async () => {
			if (replacement) storeSession(replacement);
			else storage.delete('persist:auth');
			return { status: 200, tokens: { token: token('fresh-access'), refresh_token: token('new-refresh') } };
		});
		const ctx = makeContext({ ...baseSession });

		await expect(getAdminSession(ctx as never)).rejects.toThrow('Your session has changed');

		expect(readStoredSession()).toEqual(replacement);
		expect(ctx.dispatch).not.toHaveBeenCalled();
		expect(publishSessionUpdate).not.toHaveBeenCalled();
	});

	it('throws a non-expired error on transient 503 or network failures without retrying refusal path', async () => {
		jest.mocked(isJwtExpired).mockReturnValue(true);
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status: 503, tokens: null });

		try {
			await getAdminSession(makeContext({ ...baseSession }) as never);
			throw new Error('expected throw');
		} catch (error) {
			expect(isAdminSessionExpiredError(error)).toBe(false);
		}
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
	});
});
