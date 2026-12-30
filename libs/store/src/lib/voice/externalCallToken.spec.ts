import type { CredentialProbe } from '@mezon/transport';
import { configureStore } from '@reduxjs/toolkit';
import type { ApiSession } from 'mezon-js';
import { ensureClientAsync } from '../helpers';
import { normalizeSfuWsUrl } from '../meet/sfuUrl';
import {
	REFUSED_EXTERNAL_REFRESH_HOLD_MS,
	isExternalRefreshTokenRefused,
	isExternalSessionIdRefused,
	markExternalRefreshTokenRefused,
	resetExternalSessionIdHold
} from './externalCallSession';
import {
	VOICE_FEATURE_KEY,
	generateMeetTokenExternal,
	getMeetJoinStatus,
	initialVoiceState,
	selectExternalSfuUrl,
	selectExternalToken,
	selectGuestAccessToken,
	selectGuestUserId,
	voiceActions,
	voiceReducer
} from './voice.slice';

const mockFetchSessionRefresh = jest.fn();
const mockProbeCredential = jest.fn<(apiUrl: string, credential: string) => Promise<CredentialProbe>>(async () => 'alive');
const mockPersistSessionTokens = jest.fn();
const mockPublishSessionUpdate = jest.fn();
const mockReadStoredSession = jest.fn<() => ApiSession | null>(() => null);
const mockAllowedApiUrl = jest.fn<(s: Pick<ApiSession, 'api_url'>) => string | null>((s) => s.api_url || 'https://api.mezon.ai');
const mockGetMezonConfig = jest.fn(() => ({ key: 'mezon-server-key' }));

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/transport',
	() => ({
		SfuBreakoutApiError: class SfuBreakoutApiError extends Error {},
		callSfuBreakoutMerge: jest.fn(),
		callSfuBreakoutRoom: jest.fn(),
		allowedApiUrl: (s: Pick<ApiSession, 'api_url'>) => mockAllowedApiUrl(s),
		fetchSessionRefresh: (...args: unknown[]) => mockFetchSessionRefresh(...args),
		getMezonConfig: () => mockGetMezonConfig(),
		isRefreshRefused: (status: number) => status === 400 || status === 401 || status === 403,
		persistSessionTokens: (...args: unknown[]) => mockPersistSessionTokens(...args),
		probeCredential: (apiUrl: string, credential: string) => mockProbeCredential(apiUrl, credential),
		publishSessionUpdate: (...args: unknown[]) => mockPublishSessionUpdate(...args),
		readStoredSession: () => mockReadStoredSession(),
		withSessionRecoveryLock: <T>(work: () => Promise<T>) => work()
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	LENGHT_USER_ID: 19
}));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_MEZON_VOICE: 4 } }));
jest.mock('../account/account.slice', () => ({ selectCurrentUserId: jest.fn() }));
jest.mock('../cache-metadata', () => ({
	createApiKey: jest.fn(),
	createCacheMetadata: jest.fn(),
	markApiFirstCalled: jest.fn(),
	shouldForceApiCall: jest.fn()
}));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {}, selectCurrentChannelId: jest.fn() }));
jest.mock('../clans/clans.slice', () => ({ selectCurrentClanId: jest.fn() }));
jest.mock('../helpers', () => ({
	ensureClientAsync: jest.fn(),
	ensureSession: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(() => ({}))
}));
jest.mock('../meet/meet.slice', () => ({ generateMeetToken: jest.fn() }));

const ensureClientAsyncMock = ensureClientAsync as jest.Mock;

function buildJwt(claims: Record<string, unknown>): string {
	const encode = (obj: Record<string, unknown>) =>
		Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
	return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.sig`;
}

function makeSession(overrides: Partial<ApiSession> = {}): ApiSession {
	const nowSec = Math.floor(Date.now() / 1000);
	return {
		token: buildJwt({ uid: '101', exp: nowSec + 600 }),
		refresh_token: buildJwt({ uid: '101', exp: nowSec + 86_400 }),
		session_id: 'sid-1',
		api_url: 'https://api.mezon.ai',
		is_remember: true,
		...overrides
	} as ApiSession;
}

describe('external call pre-call session validation, SFU URL routing, and host actions', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		resetExternalSessionIdHold();
		mockProbeCredential.mockResolvedValue('alive');
		mockReadStoredSession.mockReturnValue(null);
		mockAllowedApiUrl.mockImplementation((s) => s.api_url || 'https://api.mezon.ai');
		mockGetMezonConfig.mockReturnValue({ key: 'mezon-server-key' });
	});

	describe('normalizeSfuWsUrl, guest_user_id "0" normalization, and externalSfuUrl state', () => {
		it('normalizes SFU URLs across protocols and paths without mutating clan sfuUrl', () => {
			expect(normalizeSfuWsUrl('https://sfu2.mezon.vn')).toBe('wss://sfu2.mezon.vn/ws');
			expect(normalizeSfuWsUrl('http://sfu1.mezon.vn/')).toBe('ws://sfu1.mezon.vn/ws');
			expect(normalizeSfuWsUrl('sfu3.mezon.vn')).toBe('wss://sfu3.mezon.vn/ws');
			expect(normalizeSfuWsUrl('wss://sfu4.mezon.vn/custom-ws')).toBe('wss://sfu4.mezon.vn/custom-ws');
			expect(normalizeSfuWsUrl('')).toBe('');
			expect(normalizeSfuWsUrl('   ')).toBe('');
		});

		it('treats protobuf zero guest_user_id "0" and guest_access_token "0" as undefined for authenticated hosts', async () => {
			const generate = jest.fn().mockResolvedValue({
				token: 'host-sfu-token',
				url: 'https://sfu1.mezon.vn',
				guest_user_id: '0',
				guest_access_token: '0'
			});
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: makeSession()
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-code', username: 'host', isGuest: false }));

			expect(selectGuestUserId(store.getState() as never)).toBeUndefined();
			expect(selectGuestAccessToken(store.getState() as never)).toBeUndefined();
			expect(selectExternalToken(store.getState() as never)).toBe('host-sfu-token');
		});

		it('stores normalized externalSfuUrl from generateMeetTokenExternal and getMeetJoinStatus and resets cleanly', async () => {
			const generate = jest.fn().mockResolvedValue({
				token: 'ext-sfu-token',
				url: 'https://sfu2.mezon.vn',
				guest_access_token: 'guest-jwt',
				guest_user_id: 'guest-42'
			});
			const joinStatus = jest.fn().mockResolvedValue({
				status: 1,
				token: 'approved-sfu-token',
				url: 'sfu3.mezon.vn'
			});
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate, getMeetJoinStatus: joinStatus },
				session: undefined
			});

			const store = configureStore({
				reducer: { [VOICE_FEATURE_KEY]: voiceReducer },
				preloadedState: {
					[VOICE_FEATURE_KEY]: { ...initialVoiceState, sfuUrl: 'wss://clan-sfu.mezon.vn/ws' }
				}
			});

			await store.dispatch(generateMeetTokenExternal({ token: 'room-code', username: 'guest', isGuest: true }));
			let state = store.getState();
			expect(selectExternalToken(state as never)).toBe('ext-sfu-token');
			expect(selectExternalSfuUrl(state as never)).toBe('wss://sfu2.mezon.vn/ws');
			expect(selectGuestUserId(state as never)).toBe('guest-42');
			expect(state[VOICE_FEATURE_KEY].sfuUrl).toBe('wss://clan-sfu.mezon.vn/ws');

			store.dispatch(voiceActions.resetExternalCall());
			await store.dispatch(getMeetJoinStatus({ token: 'room-code', guestUserId: 'guest-42' }));
			state = store.getState();
			expect(selectExternalSfuUrl(state as never)).toBe('wss://sfu3.mezon.vn/ws');

			generate.mockRejectedValueOnce(new Response(null, { status: 500 }));
			await store.dispatch(generateMeetTokenExternal({ token: 'room-code', username: 'guest', isGuest: true, silent: true }));
			expect(store.getState()[VOICE_FEATURE_KEY].joinCallExtStatus).toBeNull();

			store.dispatch(voiceActions.resetExternalCall());
			state = store.getState();
			expect(selectExternalToken(state as never)).toBeUndefined();
			expect(selectExternalSfuUrl(state as never)).toBeUndefined();
			expect(state[VOICE_FEATURE_KEY].guestAccessToken).toBeUndefined();
			expect(state[VOICE_FEATURE_KEY].guestUserId).toBeUndefined();
			expect(state[VOICE_FEATURE_KEY].sfuUrl).toBe('wss://clan-sfu.mezon.vn/ws');
		});

		it('ignores late in-flight generateMeetTokenExternal responses after resetExternalCall or a newer room join', async () => {
			let resolveRoomA!: (value: { token: string; url: string }) => void;
			let resolveRoomB!: (value: { token: string; url: string }) => void;
			const generate = jest
				.fn()
				.mockImplementationOnce(
					() =>
						new Promise<{ token: string; url: string }>((resolve) => {
							resolveRoomA = resolve;
						})
				)
				.mockImplementationOnce(
					() =>
						new Promise<{ token: string; url: string }>((resolve) => {
							resolveRoomB = resolve;
						})
				);

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: undefined
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });

			const joinA = store.dispatch(generateMeetTokenExternal({ token: 'room-A', username: 'guest', isGuest: true }));
			store.dispatch(voiceActions.resetExternalCall());
			const joinB = store.dispatch(generateMeetTokenExternal({ token: 'room-B', username: 'guest', isGuest: true }));

			await new Promise((resolve) => setTimeout(resolve, 0));
			resolveRoomA({ token: 'stale-room-A-token', url: 'https://sfu1.mezon.vn' });
			await joinA;

			expect(selectExternalToken(store.getState() as never)).toBeUndefined();

			resolveRoomB({ token: 'fresh-room-B-token', url: 'https://sfu2.mezon.vn' });
			await joinB;

			expect(selectExternalToken(store.getState() as never)).toBe('fresh-room-B-token');
			expect(selectExternalSfuUrl(store.getState() as never)).toBe('wss://sfu2.mezon.vn/ws');
		});

		it('expires refused refresh_token hold after TTL so transient 403 rate-limits recover before mid-call token refresh', () => {
			markExternalRefreshTokenRefused('rt-temp-403', 1_000);
			expect(isExternalRefreshTokenRefused('rt-temp-403', 1_000 + REFUSED_EXTERNAL_REFRESH_HOLD_MS - 1)).toBe(true);
			expect(isExternalRefreshTokenRefused('rt-temp-403', 1_000 + REFUSED_EXTERNAL_REFRESH_HOLD_MS)).toBe(false);
		});
	});

	describe('pre-call session validation & recovery before generateMeetTokenExternal', () => {
		it('switches to fresh in-memory JWT BEFORE calling generateMeetTokenExternal when probeCredential reports session_id is dead', async () => {
			const session = makeSession({ session_id: 'evicted-sid' });
			const sessionRef = { current: session };
			mockProbeCredential.mockImplementation(async (_url, cred) => (cred === 'evicted-sid' ? 'rejected' : 'alive'));

			// Simulate real mezon-gw api.go L586 behavior: if evicted-sid were sent, gateway would return 200 waiting guest instead of 401!
			const generate = jest.fn(async (_t, _u, _m, _g, reqSession?: ApiSession) => {
				if (reqSession?.session_id === 'evicted-sid') {
					return { token: '', guest_user_id: '900' };
				}
				return { token: 'host-admitted-token', guest_user_id: '0', url: 'wss://sfu2.mezon.vn/ws' };
			});

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('fulfilled');
			expect(generate).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledWith(
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: session.token })
			);
			expect(mockFetchSessionRefresh).not.toHaveBeenCalled();
			expect(isExternalSessionIdRefused('evicted-sid')).toBe(true);
			// Persisted session_id stays intact in memory/storage so BootstrapGate never force-logs out on reload
			expect(sessionRef.current.session_id).toBe('evicted-sid');
			expect(selectExternalToken(store.getState() as never)).toBe('host-admitted-token');
			expect(selectGuestUserId(store.getState() as never)).toBeUndefined();
		});

		it('refreshes expired JWT BEFORE calling generateMeetTokenExternal when session_id is dead so host never lands in waiting room', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const expiredJwt = buildJwt({ uid: '101', exp: nowSec - 300 });
			const freshJwt = buildJwt({ uid: '101', exp: nowSec + 600 });
			const rotatedRefresh = buildJwt({ uid: '101', exp: nowSec + 86_400 });
			const session = makeSession({ session_id: 'evicted-sid', token: expiredJwt });
			const sessionRef = { current: session };

			mockProbeCredential.mockImplementation(async (_url, cred) => (cred === 'evicted-sid' ? 'rejected' : 'alive'));
			mockFetchSessionRefresh.mockResolvedValue({
				status: 200,
				tokens: { token: freshJwt, refresh_token: rotatedRefresh }
			});

			const generate = jest.fn(async (_t, _u, _m, _g, reqSession?: ApiSession) => {
				if (!reqSession?.token || reqSession.token !== freshJwt || reqSession.session_id) {
					return { token: '', guest_user_id: '900' };
				}
				return { token: 'host-sfu-token', guest_user_id: '0', url: 'https://sfu1.mezon.vn' };
			});

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('fulfilled');
			expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledWith(
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: freshJwt, refresh_token: rotatedRefresh })
			);
			expect(sessionRef.current).toEqual(
				expect.objectContaining({
					session_id: 'evicted-sid',
					token: freshJwt,
					refresh_token: rotatedRefresh
				})
			);
			expect(mockPublishSessionUpdate).toHaveBeenCalledWith(expect.objectContaining({ token: freshJwt }), 'refresh');
			expect(store.getState()[VOICE_FEATURE_KEY].externalToken).toBe('host-sfu-token');
		});

		it('reuses tokens already rotated by a sibling tab (Admin/Chat) before calling generateMeetTokenExternal', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const expiredJwt = buildJwt({ uid: '101', exp: nowSec - 120 });
			const siblingFreshJwt = buildJwt({ uid: '101', exp: nowSec + 600 });
			const siblingRefresh = buildJwt({ uid: '101', exp: nowSec + 86_400 });
			const staleTabSession = makeSession({ session_id: 'evicted-sid', token: expiredJwt });
			const siblingStoredSession = makeSession({
				session_id: 'evicted-sid',
				token: siblingFreshJwt,
				refresh_token: siblingRefresh
			});
			const sessionRef = { current: staleTabSession };
			mockProbeCredential.mockImplementation(async (_url, cred) => (cred === 'evicted-sid' ? 'rejected' : 'alive'));
			mockReadStoredSession.mockReturnValue(siblingStoredSession);

			const generate = jest.fn().mockResolvedValue({ token: 'recovered-from-sibling-tab', guest_user_id: '0' });

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: staleTabSession,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('fulfilled');
			expect(mockFetchSessionRefresh).not.toHaveBeenCalled();
			expect(generate).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledWith(
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: siblingFreshJwt })
			);
			expect(store.getState()[VOICE_FEATURE_KEY].externalToken).toBe('recovered-from-sibling-tab');
		});

		it('rejects instead of silently demoting a signed-in host to a waiting guest when SessionRefresh hits a transient 503', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const session = makeSession({
				session_id: 'evicted-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 300 })
			});
			mockProbeCredential.mockResolvedValue('rejected');
			mockFetchSessionRefresh.mockResolvedValue({ status: 503, tokens: null });

			const generate = jest.fn();
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session,
				sessionRef: { current: session },
				getLatestSession: () => session
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('rejected');
			expect(generate).not.toHaveBeenCalled();
		});

		it('strips expired unrefreshable guest tokens upfront before calling generateMeetTokenExternal', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const expiredGuestSession = {
				token: buildJwt({ uid: 'guest-9', exp: nowSec - 10 }),
				session_id: '',
				refresh_token: ''
			} as ApiSession;
			const generate = jest.fn().mockResolvedValue({ token: 'guest-sfu-token' });

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: expiredGuestSession,
				sessionRef: { current: expiredGuestSession },
				getLatestSession: () => expiredGuestSession
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'bob', metadata: 'bob;', isGuest: false }));

			expect(generate).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledWith('room-1', 'bob', 'bob;', true, undefined);
			expect(store.getState()[VOICE_FEATURE_KEY].externalToken).toBe('guest-sfu-token');
		});

		it('falls back to guest join before calling gateway when refresh_token itself is refused (401)', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const deadSession = makeSession({
				session_id: 'dead-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 600 }),
				refresh_token: buildJwt({ uid: '101', exp: nowSec - 10 })
			});
			mockProbeCredential.mockResolvedValue('rejected');
			mockFetchSessionRefresh.mockResolvedValue({ status: 401, tokens: null });

			const generate = jest.fn().mockResolvedValue({ token: '', guest_user_id: 'waiting-guest-77' });

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: deadSession,
				sessionRef: { current: deadSession },
				getLatestSession: () => deadSession
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'valid-room', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('fulfilled');
			expect(generate).toHaveBeenCalledTimes(1);
			expect(generate).toHaveBeenCalledWith('valid-room', 'alice', 'alice;', true, undefined);
			expect(store.getState()[VOICE_FEATURE_KEY].guestUserId).toBe('waiting-guest-77');
			expect(store.getState()[VOICE_FEATURE_KEY].joinCallExtStatus).toBeNull();

			// Subsequent call skips both dead-sid and refused refresh_token without re-probing or re-refreshing
			generate.mockResolvedValueOnce({ token: 'mid-call-guest-token' });
			await store.dispatch(
				generateMeetTokenExternal({ token: 'valid-room', username: 'alice', metadata: 'alice;', isGuest: false, silent: true })
			);
			expect(generate).toHaveBeenCalledTimes(2);
			expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(1);
		});

		it('preserves valid session_id and reports 401 invalid_meeting_link without extra retries when the meeting link is invalid', async () => {
			const liveSession = makeSession({ session_id: 'live-sid' });
			const sessionRef = { current: liveSession };
			mockProbeCredential.mockResolvedValue('alive');
			const generate = jest.fn().mockRejectedValue(new Response(null, { status: 401 }));

			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: liveSession,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			const action = await store.dispatch(
				generateMeetTokenExternal({ token: 'invalid-room-code', username: 'alice', metadata: 'alice;', isGuest: false })
			);

			expect(action.meta.requestStatus).toBe('rejected');
			expect(generate).toHaveBeenCalledTimes(1);
			expect(action.payload).toEqual({ status: 401, meetingFull: false });
			expect(store.getState()[VOICE_FEATURE_KEY].joinCallExtStatus).toBe(401);
			expect(sessionRef.current.session_id).toBe('live-sid');
		});

		it('trusts a freshly server-issued JWT despite a fast local laptop clock and fails over from a dead session.api_url node', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			// Simulate a laptop whose local clock is 15 minutes ahead of the server: server-issued 10m JWT looks expired by local clock
			const serverMintedJwt = buildJwt({ uid: '101', exp: nowSec - 300 });
			const rotatedRefresh = buildJwt({ uid: '101', exp: nowSec + 86_400 });
			const session = makeSession({
				session_id: 'evicted-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 900 }),
				api_url: 'https://retired-node.mezon.ai'
			});
			const sessionRef = { current: session };

			mockAllowedApiUrl.mockImplementation((s) => (s.api_url ? s.api_url : 'https://api.mezon.ai'));
			mockProbeCredential.mockImplementation(async (url, cred) => {
				if (url === 'https://retired-node.mezon.ai') return 'inconclusive';
				return cred === 'evicted-sid' ? 'rejected' : 'alive';
			});
			mockFetchSessionRefresh.mockImplementation(async (url: string) => {
				if (url === 'https://retired-node.mezon.ai') return { status: 0, tokens: null };
				return { status: 200, tokens: { token: serverMintedJwt, refresh_token: rotatedRefresh } };
			});

			const generate = jest.fn().mockResolvedValue({ token: 'host-token', guest_user_id: '0' });
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', isGuest: false }));
			expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(2); // 1 failed on retired node + 1 succeeded on fallback api.mezon.ai
			expect(generate).toHaveBeenLastCalledWith(
				'room-1',
				'alice',
				undefined,
				false,
				expect.objectContaining({ session_id: '', token: serverMintedJwt })
			);

			// Immediate second call trusts serverMintedJwt without calling fetchSessionRefresh again despite fast local clock
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', isGuest: false, silent: true }));
			expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(2);
		});

		it('does not write the old session back to storage when another tab signs out and clears sessionRef while refresh runs', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const initialSession = makeSession({
				session_id: 'evicted-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 300 })
			});
			const sessionRef: { current: ApiSession | null } = { current: initialSession };
			let storedSession: ApiSession | null = initialSession;
			mockReadStoredSession.mockImplementation(() => storedSession);
			mockProbeCredential.mockResolvedValue('rejected');
			mockFetchSessionRefresh.mockImplementation(async () => {
				// User signs out in another tab while SessionRefresh is in flight; storage and sessionRef both become null.
				storedSession = null;
				sessionRef.current = null;
				return {
					status: 200,
					tokens: {
						token: buildJwt({ uid: '101', exp: nowSec + 600 }),
						refresh_token: buildJwt({ uid: '101', exp: nowSec + 86_400 })
					}
				};
			});

			const generate = jest.fn().mockResolvedValue({ token: '', guest_user_id: 'guest-after-logout' });
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: initialSession,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false }));

			expect(sessionRef.current).toBeNull();
			expect(mockPersistSessionTokens).not.toHaveBeenCalled();
			expect(mockPublishSessionUpdate).not.toHaveBeenCalled();
			expect(generate).toHaveBeenCalledWith('room-1', 'alice', 'alice;', true, undefined);
		});

		it('re-reads readStoredSession first so a cross-tab sign-out before storage event delivery cannot be overwritten', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const initialSession = makeSession({
				session_id: 'evicted-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 300 })
			});
			const sessionRef: { current: ApiSession | null } = { current: initialSession };
			let storedSession: ApiSession | null = initialSession;
			mockReadStoredSession.mockImplementation(() => storedSession);
			mockProbeCredential.mockImplementation(async () => {
				// Another tab clears localStorage during probeCredential BEFORE the storage event clears sessionRef.current!
				storedSession = null;
				return 'rejected';
			});
			mockFetchSessionRefresh.mockResolvedValue({
				status: 200,
				tokens: {
					token: buildJwt({ uid: '101', exp: nowSec + 600 }),
					refresh_token: buildJwt({ uid: '101', exp: nowSec + 86_400 })
				}
			});

			const generate = jest.fn().mockResolvedValue({ token: '', guest_user_id: 'guest-after-cross-tab-logout' });
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: initialSession,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false }));

			expect(mockPersistSessionTokens).not.toHaveBeenCalled();
			expect(mockPublishSessionUpdate).not.toHaveBeenCalled();
			expect(mockFetchSessionRefresh).not.toHaveBeenCalled();
			expect(generate).toHaveBeenCalledWith('room-1', 'alice', 'alice;', true, undefined);
		});

		it('does not overwrite another account in storage when a sibling tab switches accounts while SessionRefresh runs', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const accountASession = makeSession({
				session_id: 'evicted-sid-a',
				token: buildJwt({ uid: '101', exp: nowSec - 300 }),
				refresh_token: buildJwt({ uid: '101', exp: nowSec + 86_400 })
			});
			const accountBSession = makeSession({
				session_id: 'live-sid-b',
				token: buildJwt({ uid: '202', exp: nowSec + 600 }),
				refresh_token: buildJwt({ uid: '202', exp: nowSec + 86_400 })
			});
			const sessionRef: { current: ApiSession | null } = { current: accountASession };
			let storedSession: ApiSession | null = accountASession;
			mockReadStoredSession.mockImplementation(() => storedSession);
			mockProbeCredential.mockResolvedValue('rejected');
			mockFetchSessionRefresh.mockImplementation(async () => {
				// Sibling tab signs in as Account B before storage event reaches this tab's sessionRef!
				storedSession = accountBSession;
				return {
					status: 200,
					tokens: {
						token: buildJwt({ uid: '101', exp: nowSec + 600 }),
						refresh_token: buildJwt({ uid: '101', exp: nowSec + 86_400 })
					}
				};
			});

			const generate = jest.fn().mockResolvedValue({ token: '', guest_user_id: 'guest-fallback' });
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: accountASession,
				sessionRef,
				getLatestSession: () => sessionRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false }));

			expect(mockPersistSessionTokens).not.toHaveBeenCalled();
			expect(mockPublishSessionUpdate).not.toHaveBeenCalled();
			expect(storedSession).toBe(accountBSession);
		});

		it('allows refresh when redux-persist has not flushed persist:auth yet, unless sessionRef becomes null before completion', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const prePersistSession = makeSession({
				session_id: 'evicted-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 300 })
			});
			const freshJwt = buildJwt({ uid: '101', exp: nowSec + 600 });
			const freshRt = buildJwt({ uid: '101', exp: nowSec + 86_400 });

			// Case 1: storedAtStart is null (not yet flushed), sessionRef.current stays live -> succeeds
			mockReadStoredSession.mockReturnValue(null);
			mockProbeCredential.mockImplementation(async (_url, cred) => (cred === 'evicted-sid' ? 'rejected' : 'alive'));
			mockFetchSessionRefresh.mockResolvedValueOnce({
				status: 200,
				tokens: { token: freshJwt, refresh_token: freshRt }
			});
			const liveRef: { current: ApiSession | null } = { current: prePersistSession };
			const generate = jest.fn().mockResolvedValue({ token: 'host-admitted', guest_user_id: '0' });
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: prePersistSession,
				sessionRef: liveRef,
				getLatestSession: () => liveRef.current
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', isGuest: false }));
			expect(mockPersistSessionTokens).toHaveBeenCalledTimes(1);
			expect(liveRef.current?.token).toBe(freshJwt);

			// Case 2: storedAtStart is null, and user signs out (sessionRef.current = null) during refresh -> must NOT write to storage!
			jest.clearAllMocks();
			resetExternalSessionIdHold();
			mockReadStoredSession.mockReturnValue(null);
			mockProbeCredential.mockResolvedValue('rejected');
			const clearedRef: { current: ApiSession | null } = { current: prePersistSession };
			mockFetchSessionRefresh.mockImplementationOnce(async () => {
				clearedRef.current = null;
				return { status: 200, tokens: { token: freshJwt, refresh_token: freshRt } };
			});
			ensureClientAsyncMock.mockResolvedValue({
				client: { generateMeetTokenExternal: generate },
				session: prePersistSession,
				sessionRef: clearedRef,
				getLatestSession: () => clearedRef.current
			});

			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', isGuest: false }));
			expect(clearedRef.current).toBeNull();
			expect(mockPersistSessionTokens).not.toHaveBeenCalled();
			expect(mockPublishSessionUpdate).not.toHaveBeenCalled();
		});
	});
});
