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
	selectVoiceInfo,
	voiceActions,
	voiceReducer
} from './voice.slice';

const mockFetchSessionRefresh = jest.fn();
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

describe('external call token recovery, SFU URL routing, and host actions', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		resetExternalSessionIdHold();
		mockReadStoredSession.mockReturnValue(null);
		mockAllowedApiUrl.mockImplementation((s) => s.api_url || 'https://api.mezon.ai');
		mockGetMezonConfig.mockReturnValue({ key: 'mezon-server-key' });
	});

	describe('normalizeSfuWsUrl and dynamic externalSfuUrl state', () => {
		it('normalizes SFU URLs across protocols and paths without mutating clan sfuUrl', () => {
			expect(normalizeSfuWsUrl('https://sfu2.mezon.vn')).toBe('wss://sfu2.mezon.vn/ws');
			expect(normalizeSfuWsUrl('http://sfu1.mezon.vn/')).toBe('ws://sfu1.mezon.vn/ws');
			expect(normalizeSfuWsUrl('sfu3.mezon.vn')).toBe('wss://sfu3.mezon.vn/ws');
			expect(normalizeSfuWsUrl('wss://sfu4.mezon.vn/custom-ws')).toBe('wss://sfu4.mezon.vn/custom-ws');
			expect(normalizeSfuWsUrl('')).toBe('');
			expect(normalizeSfuWsUrl('   ')).toBe('');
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
			// Clan Voice sfuUrl must remain completely isolated
			expect(state[VOICE_FEATURE_KEY].sfuUrl).toBe('wss://clan-sfu.mezon.vn/ws');

			// Once already in-call (externalToken set), silent background refresh or getMeetJoinStatus does not overwrite externalSfuUrl or joinCallExtStatus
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

			// 1. Start joining room-A, then switch to room-B and start joining room-B before room-A resolves
			const joinA = store.dispatch(generateMeetTokenExternal({ token: 'room-A', username: 'guest', isGuest: true }));
			store.dispatch(voiceActions.resetExternalCall());
			const joinB = store.dispatch(generateMeetTokenExternal({ token: 'room-B', username: 'guest', isGuest: true }));

			await Promise.resolve();
			resolveRoomA({ token: 'stale-room-A-token', url: 'https://sfu1.mezon.vn' });
			await joinA;

			// Stale room-A token must NOT leak into Redux while room-B is pending!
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

	describe('generateMeetTokenExternal auth recovery & fallback', () => {
		it('retries immediately with in-memory fresh JWT when dead session_id returns 401 and clears dead session_id', async () => {
			const session = makeSession({ session_id: 'evicted-sid' });
			const sessionRef = { current: session };
			const generate = jest
				.fn()
				.mockRejectedValueOnce(new Response(null, { status: 401 }))
				.mockResolvedValueOnce({ token: 'sfu-ok', url: 'wss://sfu2.mezon.vn/ws' });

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
			expect(generate).toHaveBeenCalledTimes(2);
			expect(generate).toHaveBeenNthCalledWith(1, 'room-1', 'alice', 'alice;', false, session);
			// Second call strips session_id so mezon-js sends Bearer <fresh_jwt> instead of evicted-sid
			expect(generate).toHaveBeenNthCalledWith(
				2,
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: session.token })
			);
			expect(mockFetchSessionRefresh).not.toHaveBeenCalled();
			// Holds refused session_id in memory so subsequent calls lead directly with JWT, while keeping persisted session_id intact for BootstrapGate!
			expect(isExternalSessionIdRefused('evicted-sid')).toBe(true);
			expect(sessionRef.current.session_id).toBe('evicted-sid');

			// Next call within hold window skips evicted-sid upfront in 1 single round-trip
			generate.mockResolvedValueOnce({ token: 'sfu-second-call' });
			await store.dispatch(generateMeetTokenExternal({ token: 'room-1', username: 'alice', metadata: 'alice;', isGuest: false }));
			expect(generate).toHaveBeenCalledTimes(3);
			expect(generate).toHaveBeenNthCalledWith(
				3,
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: session.token })
			);
		});

		it('refreshes expired JWT via fetchSessionRefresh when dead session_id returns 401, persists tokens, and succeeds as authenticated user', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const expiredJwt = buildJwt({ uid: '101', exp: nowSec - 300 });
			const freshJwt = buildJwt({ uid: '101', exp: nowSec + 600 });
			const rotatedRefresh = buildJwt({ uid: '101', exp: nowSec + 86_400 });
			const session = makeSession({ session_id: 'evicted-sid', token: expiredJwt });
			const sessionRef = { current: session };

			mockFetchSessionRefresh.mockResolvedValue({
				status: 200,
				tokens: { token: freshJwt, refresh_token: rotatedRefresh }
			});

			const generate = jest
				.fn()
				.mockRejectedValueOnce(new Response(null, { status: 401 }))
				.mockResolvedValueOnce({ token: 'host-sfu-token', url: 'https://sfu1.mezon.vn' });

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
			expect(generate).toHaveBeenCalledTimes(2);
			expect(generate).toHaveBeenNthCalledWith(
				2,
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
			expect(isExternalSessionIdRefused('evicted-sid')).toBe(true);
			expect(mockPublishSessionUpdate).toHaveBeenCalledWith(expect.objectContaining({ token: freshJwt }), 'refresh');
			expect(store.getState()[VOICE_FEATURE_KEY].externalToken).toBe('host-sfu-token');
			expect(store.getState()[VOICE_FEATURE_KEY].externalSfuUrl).toBe('wss://sfu1.mezon.vn/ws');
		});

		it('reuses tokens already rotated by a sibling tab (Admin/Chat) without failing on consumed refresh_token', async () => {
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
			mockReadStoredSession.mockReturnValue(siblingStoredSession);

			const generate = jest
				.fn()
				.mockRejectedValueOnce(new Response(null, { status: 401 }))
				.mockResolvedValueOnce({ token: 'recovered-from-sibling-tab' });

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
			expect(generate).toHaveBeenNthCalledWith(
				2,
				'room-1',
				'alice',
				'alice;',
				false,
				expect.objectContaining({ session_id: '', token: siblingFreshJwt })
			);
			expect(store.getState()[VOICE_FEATURE_KEY].externalToken).toBe('recovered-from-sibling-tab');
		});

		it('strips expired unrefreshable guest tokens upfront before the first API request', async () => {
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

		it('falls back to guest join when user refresh_token itself is expired/refused, allowing valid meeting links to work', async () => {
			const nowSec = Math.floor(Date.now() / 1000);
			const deadSession = makeSession({
				session_id: 'dead-sid',
				token: buildJwt({ uid: '101', exp: nowSec - 600 }),
				refresh_token: buildJwt({ uid: '101', exp: nowSec - 10 })
			});
			mockFetchSessionRefresh.mockResolvedValue({ status: 401, tokens: null });

			const generate = jest
				.fn()
				.mockRejectedValueOnce(new Response(null, { status: 401 }))
				.mockResolvedValueOnce({ token: '', guest_user_id: 'waiting-guest-77' });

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
			expect(generate).toHaveBeenCalledTimes(2);
			expect(generate).toHaveBeenNthCalledWith(2, 'valid-room', 'alice', 'alice;', true, undefined);
			expect(store.getState()[VOICE_FEATURE_KEY].guestUserId).toBe('waiting-guest-77');
			expect(store.getState()[VOICE_FEATURE_KEY].joinCallExtStatus).toBeNull();

			// Subsequent call in the same tab skips both dead-sid and refused refresh_token in 1 single guest call without 401 spam
			generate.mockResolvedValueOnce({ token: 'mid-call-guest-token' });
			await store.dispatch(
				generateMeetTokenExternal({ token: 'valid-room', username: 'alice', metadata: 'alice;', isGuest: false, silent: true })
			);
			expect(generate).toHaveBeenCalledTimes(3);
			expect(generate).toHaveBeenNthCalledWith(3, 'valid-room', 'alice', 'alice;', true, undefined);
			expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(1);
		});

		it('preserves valid session_id and reports 401 invalid_meeting_link when the meeting link itself is invalid', async () => {
			const liveSession = makeSession({ session_id: 'live-sid' });
			const sessionRef = { current: liveSession };
			const generate = jest.fn().mockImplementation(async () => {
				throw new Response(null, { status: 401 });
			});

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
			expect(action.payload).toEqual({ status: 401, meetingFull: false });
			expect(store.getState()[VOICE_FEATURE_KEY].joinCallExtStatus).toBe(401);
			// Live session_id must NOT be wiped when the link itself was invalid!
			expect(sessionRef.current.session_id).toBe('live-sid');
		});
	});

	describe('host kickVoiceMember and muteVoiceMember in external calls', () => {
		it('uses explicit external channel_id and clan_id without touching Clan Voice selectVoiceInfo', async () => {
			const removeParticipant = jest.fn().mockResolvedValue({ message: 'kick-action-token' });
			const muteParticipant = jest.fn().mockResolvedValue({ message: 'mute-action-token' });
			const session = makeSession();

			ensureClientAsyncMock.mockResolvedValue({
				client: {
					removeMezonMeetParticipant: removeParticipant,
					muteMezonMeetParticipant: muteParticipant
				},
				session
			});

			const store = configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });
			expect(selectVoiceInfo(store.getState() as never)).toBeNull();

			await store.dispatch(voiceActions.kickVoiceMember({ user_id: 'guest-99', clan_id: '0', channel_id: '42' }));
			await store.dispatch(voiceActions.muteVoiceMember({ user_id: 'guest-99', clan_id: '0', channel_id: '42' }));

			expect(removeParticipant).toHaveBeenCalledWith(session, {
				clan_id: '0',
				channel_id: '42',
				user_id: 'guest-99'
			});
			expect(muteParticipant).toHaveBeenCalledWith(session, {
				clan_id: '0',
				channel_id: '42',
				user_id: 'guest-99'
			});
			expect(selectVoiceInfo(store.getState() as never)).toBeNull();
		});
	});
});
