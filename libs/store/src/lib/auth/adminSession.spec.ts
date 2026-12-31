import { fetchSessionRefresh, isJwtExpired, publishSessionUpdate, readStoredSession } from '@mezon/transport';
import { getAdminApiUrl, getAdminSession, isAdminSessionExpiredError } from './adminSession';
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

	it('adopts a fresher rotated session from localStorage on the fast path before returning a stale Redux token', async () => {
		const siblingFresh: ISession = { ...baseSession, token: token('sibling-fresh'), refresh_token: token('sibling-refresh') };
		storeSession(siblingFresh);
		jest.mocked(isJwtExpired).mockReturnValue(false);
		const ctx = makeContext({ ...baseSession, token: token('still-unexpired-locally') });

		const result = await getAdminSession(ctx as never);

		expect(result).toEqual(siblingFresh);
		expect(ctx.getState().auth.session).toEqual(siblingFresh);
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
	});

	it('expires immediately on the fast path when localStorage records an explicit cross-tab logout', async () => {
		storage.set('persist:auth', JSON.stringify({ session: 'null', isLogin: 'false' }));
		jest.mocked(isJwtExpired).mockReturnValue(false);
		const ctx = makeContext({ ...baseSession });

		await expect(getAdminSession(ctx as never)).rejects.toMatchObject({ name: 'AdminSessionExpiredError' });
		expect(ctx.getState().auth.session).toBeNull();
		expect(fetchSessionRefresh).not.toHaveBeenCalled();
	});

	it('remembers multiple rejected tokens so a second rejection cannot resurrect an earlier rejected token from storage', async () => {
		const t1 = token('rejected-1');
		const t2 = token('rejected-2');
		const t3 = token('accepted-3');
		jest.mocked(isJwtExpired).mockReturnValue(false);
		jest.mocked(fetchSessionRefresh)
			.mockResolvedValueOnce({ status: 200, tokens: { token: t2, refresh_token: token('refresh-2') } })
			.mockResolvedValueOnce({ status: 200, tokens: { token: t3, refresh_token: token('refresh-3') } });

		const s1 = { ...baseSession, token: t1 };
		storeSession(s1);
		const ctx = makeContext(s1);

		const afterFirst = await getAdminSession(ctx as never, { rejectedSession: s1 });
		expect(afterFirst.token).toBe(t2);

		// Simulate a stale writer clobbering localStorage back to t1 before t2 is also rejected.
		storeSession(s1);
		const afterSecond = await getAdminSession(ctx as never, { rejectedSession: afterFirst });
		expect(afterSecond.token).toBe(t3);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(2);
	});

	it('resets Redux session when a sibling-rotated refresh_token in storage is also refused on retry', async () => {
		const rotatedDead: ISession = { ...baseSession, refresh_token: token('rotated-dead-refresh') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh)
			.mockImplementationOnce(async () => {
				storeSession(rotatedDead);
				return { status: 401, tokens: null };
			})
			.mockResolvedValueOnce({ status: 401, tokens: null });

		const ctx = makeContext({ ...baseSession });
		const promise = getAdminSession(ctx as never).catch((err) => err);
		await jest.advanceTimersByTimeAsync(1000);
		const error = await promise;

		expect(isAdminSessionExpiredError(error)).toBe(true);
		expect(ctx.getState().auth.session).toBeNull();
	});

	it('releases the Web Lock during the 1s refusal confirmation wait so a sibling tab can complete its refresh', async () => {
		let lockHeld = false;
		const lockEvents: string[] = [];
		Object.defineProperty(globalThis, 'navigator', {
			value: {
				locks: {
					request: async (_name: string, work: () => Promise<unknown>) => {
						lockHeld = true;
						lockEvents.push('acquire');
						try {
							return await work();
						} finally {
							lockHeld = false;
							lockEvents.push('release');
						}
					}
				}
			},
			configurable: true
		});

		const siblingRotated: ISession = { ...baseSession, token: token('sibling-access'), refresh_token: token('sibling-refresh') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === baseSession.token);
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status: 401, tokens: null });

		const ctx = makeContext({ ...baseSession });
		const promise = getAdminSession(ctx as never);
		await jest.advanceTimersByTimeAsync(100);

		// Lock must NOT be held during the 1000ms confirmation sleep.
		expect(lockHeld).toBe(false);
		expect(lockEvents).toEqual(['acquire', 'release']);
		storeSession(siblingRotated);

		await jest.advanceTimersByTimeAsync(1000);
		const result = await promise;
		expect(result).toEqual(siblingRotated);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
		delete (globalThis as { navigator?: unknown }).navigator;
	});

	it('trusts a freshly server-issued token across separate stores despite fast local clock skew', async () => {
		const skewedFreshToken = token('skewed-fresh');
		// Simulate fast PC clock where even a newly issued JWT looks expired locally.
		jest.mocked(isJwtExpired).mockReturnValue(true);
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({
			status: 200,
			tokens: { token: skewedFreshToken, refresh_token: token('new-refresh') }
		});

		const tabA = makeContext({ ...baseSession });
		const renewed = await getAdminSession(tabA as never);
		expect(renewed.token).toBe(skewedFreshToken);

		// Tab B has an independent getState WeakMap key, but trusts the cross-tab server-issued timestamp without refreshing again.
		const tabB = makeContext({ ...renewed });
		const verifiedInTabB = await getAdminSession(tabB as never);
		expect(verifiedInTabB.token).toBe(skewedFreshToken);
		expect(fetchSessionRefresh).toHaveBeenCalledTimes(1);
	});

	it('falls back to trusted session.api_url when primary host fails with status 0 or NX_CHAT_APP_API_HOST is unset', async () => {
		const regionalSession: ISession = { ...baseSession, api_url: 'https://api-vn.mezon.ai/' };
		storeSession(regionalSession);
		jest.mocked(isJwtExpired).mockImplementation((val) => val === baseSession.token);
		jest.mocked(fetchSessionRefresh)
			.mockResolvedValueOnce({ status: 0, tokens: null })
			.mockResolvedValueOnce({ status: 200, tokens: { token: token('regional-access'), refresh_token: token('regional-rt') } });

		const ctx = makeContext({ ...regionalSession });
		const renewed = await getAdminSession(ctx as never);

		expect(renewed.token).toBe(token('regional-access'));
		expect(fetchSessionRefresh).toHaveBeenNthCalledWith(1, 'https://api.mezon.ai:443', 'key', regionalSession.refresh_token, true);
		expect(fetchSessionRefresh).toHaveBeenNthCalledWith(2, 'https://api-vn.mezon.ai', 'key', regionalSession.refresh_token, true);

		delete process.env.NX_CHAT_APP_API_HOST;
		expect(getAdminApiUrl(regionalSession)).toBe('https://api-vn.mezon.ai');

		process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';
		delete process.env.NX_CHAT_APP_API_PORT;
		expect(getAdminApiUrl(regionalSession)).toBe('https://api.mezon.ai');
	});

	it('recovers on a 3rd attempt when a sibling rotates refresh_token again while the 2nd confirmation request is in flight', async () => {
		const rotated1: ISession = { ...baseSession, refresh_token: token('rt-sibling-1') };
		const rotated2: ISession = { ...baseSession, refresh_token: token('rt-sibling-2') };
		jest.mocked(isJwtExpired).mockImplementation((val) => val === baseSession.token);
		jest.mocked(fetchSessionRefresh)
			.mockImplementationOnce(async () => {
				storeSession(rotated1);
				return { status: 401, tokens: null };
			})
			.mockImplementationOnce(async () => {
				storeSession(rotated2);
				return { status: 401, tokens: null };
			})
			.mockResolvedValueOnce({
				status: 200,
				tokens: { token: token('third-try-access'), refresh_token: token('third-try-rt') }
			});

		const ctx = makeContext({ ...baseSession });
		const promise = getAdminSession(ctx as never);
		await jest.advanceTimersByTimeAsync(1000);
		const result = await promise;

		expect(fetchSessionRefresh).toHaveBeenCalledTimes(3);
		expect(fetchSessionRefresh).toHaveBeenNthCalledWith(2, 'https://api.mezon.ai:443', 'key', rotated1.refresh_token, true);
		expect(fetchSessionRefresh).toHaveBeenNthCalledWith(3, 'https://api.mezon.ai:443', 'key', rotated2.refresh_token, true);
		expect(result.token).toBe(token('third-try-access'));
	});

	it('does not inject user_id onto a renewed sign-in session that had none so fcm.slice keeps notifications active', async () => {
		const { user_id: _omitted, ...signInSessionWithoutUserId } = baseSession;
		storeSession(signInSessionWithoutUserId);
		const tokens = { token: token('fresh-access-no-uid-field'), refresh_token: token('fresh-refresh-no-uid-field') };
		jest.mocked(isJwtExpired).mockImplementation((value) => value === signInSessionWithoutUserId.token);
		jest.mocked(fetchSessionRefresh).mockResolvedValueOnce({ status: 200, tokens });

		const ctx = makeContext({ ...signInSessionWithoutUserId });
		const renewed = await getAdminSession(ctx as never);

		expect('user_id' in renewed).toBe(false);
		expect(renewed.user_id).toBeUndefined();
		expect('user_id' in (readStoredSession() ?? {})).toBe(false);
		expect('user_id' in (ctx.getState().auth.session ?? {})).toBe(false);
	});

	it('evicts oldest entries cleanly after 40+ rejected tokens while keeping recent rejections blocked', async () => {
		jest.mocked(isJwtExpired).mockReturnValue(false);
		let counter = 0;
		jest.mocked(fetchSessionRefresh).mockImplementation(async () => {
			counter += 1;
			return {
				status: 200,
				tokens: { token: token(`issued-${counter}`), refresh_token: token(`rt-${counter}`) }
			};
		});

		let current: ISession = { ...baseSession, token: token('issued-0') };
		storeSession(current);
		const ctx = makeContext(current);

		for (let i = 0; i < 40; i += 1) {
			current = await getAdminSession(ctx as never, { rejectedSession: current });
		}

		expect(fetchSessionRefresh).toHaveBeenCalledTimes(40);
		expect(current.token).toBe(token('issued-40'));

		// Recent rejected token #39 written back into storage must NOT be re-adopted!
		const recentRejected = { ...baseSession, token: token('issued-39'), refresh_token: token('rt-39') };
		storeSession(recentRejected);
		const after41 = await getAdminSession(ctx as never, { rejectedSession: current });
		expect(after41.token).toBe(token('issued-41'));
	});
});
