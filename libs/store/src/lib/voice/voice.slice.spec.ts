import { configureStore } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import {
	VOICE_FEATURE_KEY,
	fetchVoiceChannelMembers,
	selectNumberMemberVoiceChannel,
	selectStatusInVoice,
	selectVoiceChannelMembersByChannelId,
	voiceActions,
	voiceReducer
} from './voice.slice';

const mockFetchDataWithSocketFallback = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/transport',
	() => ({
		SfuBreakoutApiError: class SfuBreakoutApiError extends Error {},
		callSfuBreakoutMerge: jest.fn(),
		callSfuBreakoutRoom: jest.fn()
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
	createApiKey: jest.fn(() => 'voice-cache-key'),
	createCacheMetadata: jest.fn(() => ({ fetchedAt: 1 })),
	markApiFirstCalled: jest.fn(),
	shouldForceApiCall: jest.fn(() => true)
}));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {}, selectCurrentChannelId: jest.fn() }));
jest.mock('../clans/clans.slice', () => ({ selectCurrentClanId: jest.fn() }));
jest.mock('../helpers', () => ({
	ensureClientAsync: jest.fn(),
	ensureSession: jest.fn(async () => ({ client: {}, session: {} })),
	fetchDataWithSocketFallback: (...args: unknown[]) => mockFetchDataWithSocketFallback(...args),
	getMezonCtx: jest.fn(() => ({}))
}));
jest.mock('../meet/meet.slice', () => ({ generateMeetToken: jest.fn() }));

const createStore = () => configureStore({ reducer: { [VOICE_FEATURE_KEY]: voiceReducer } });

const USER_A = '1000000000000000001';
const USER_B = '1000000000000000002';

beforeEach(() => {
	mockFetchDataWithSocketFallback.mockReset();
});

describe('fetchVoiceChannelMembers', () => {
	it('maps server names and avatars by original index across duplicate IDs and keeps known values when blank', async () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_B,
				user_name: 'Existing B',
				user_avatar: 'https://cdn/old-b.png'
			})
		);

		mockFetchDataWithSocketFallback.mockResolvedValueOnce({
			voice_channel_users: [
				{
					channel_id: 'ch-1',
					user_ids: ['short', USER_A, USER_A, USER_B],
					names: ['Ignored', '  Alice Server  ', 'Duplicate Alice', '   '],
					avatars: ['https://cdn/short.png', ' https://cdn/alice.png ', 'https://cdn/dup.png', ''],
					share_screen_ids: [USER_B]
				}
			]
		});

		await store.dispatch(
			fetchVoiceChannelMembers({
				clanId: 'clan-1',
				channelId: '',
				channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
				noCache: true
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([
			{
				id: `${USER_A}:desktop`,
				user_id: USER_A,
				user_name: 'Alice Server',
				user_avatar: 'https://cdn/alice.png',
				device_type: 'desktop',
				sharing_screen: false
			},
			{
				id: `${USER_B}:desktop`,
				user_id: USER_B,
				user_name: 'Existing B',
				user_avatar: 'https://cdn/old-b.png',
				device_type: 'desktop',
				sharing_screen: true
			}
		]);
	});

	it('clears stale rooms and listInVoiceStatus for the clan when voice_channel_users is empty without affecting other clans', async () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/alice.png'
			})
		);
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-2',
				channel_id: 'ch-other',
				user_id: USER_B,
				user_name: 'Bob',
				user_avatar: 'https://cdn/bob.png'
			})
		);

		mockFetchDataWithSocketFallback.mockResolvedValueOnce({
			voice_channel_users: []
		});

		await store.dispatch(
			fetchVoiceChannelMembers({
				clanId: 'clan-1',
				channelId: '',
				channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
				noCache: true
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([]);
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toBeUndefined();
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-other', 'clan-2')).toEqual([
			{
				id: `${USER_B}:desktop`,
				user_id: USER_B,
				user_name: 'Bob',
				user_avatar: 'https://cdn/bob.png',
				device_type: 'desktop',
				sharing_screen: false
			}
		]);
		expect(selectStatusInVoice(store.getState() as never, USER_B)).toEqual({
			clanId: 'clan-2',
			channelId: 'ch-other',
			status: 0
		});
	});

	it('removes previously stored channels in the same clan that are omitted from the server snapshot', async () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/alice.png'
			})
		);

		mockFetchDataWithSocketFallback.mockResolvedValueOnce({
			voice_channel_users: [
				{
					channel_id: 'ch-2',
					user_ids: [USER_B],
					names: ['Bob'],
					avatars: ['https://cdn/bob.png'],
					share_screen_ids: []
				}
			]
		});

		await store.dispatch(
			fetchVoiceChannelMembers({
				clanId: 'clan-1',
				channelId: '',
				channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
				noCache: true
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([]);
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toBeUndefined();
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toEqual([
			{
				id: `${USER_B}:desktop`,
				user_id: USER_B,
				user_name: 'Bob',
				user_avatar: 'https://cdn/bob.png',
				device_type: 'desktop',
				sharing_screen: false
			}
		]);
	});

	it('removes a user from any previous channel in the same clan when voiceActions.add moves them', () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/alice.png'
			})
		);
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-2',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/alice.png'
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([]);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toEqual([
			{
				id: `${USER_A}:desktop`,
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/alice.png',
				device_type: 'desktop',
				sharing_screen: false
			}
		]);
	});

	it('keeps desktop and mobile sessions for the same user in one channel from snapshot', async () => {
		const store = createStore();
		mockFetchDataWithSocketFallback.mockResolvedValueOnce({
			voice_channel_users: [
				{
					channel_id: 'ch-1',
					user_ids: [USER_A, USER_A],
					peer_ids: [101, 202],
					device_types: ['desktop', 'mobile'],
					names: ['Alice Desktop', 'Alice Mobile'],
					avatars: ['https://cdn/a1.png', 'https://cdn/a2.png'],
					share_screen_ids: []
				}
			]
		});

		await store.dispatch(
			fetchVoiceChannelMembers({
				clanId: 'clan-1',
				channelId: '',
				channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE,
				noCache: true
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([
			{
				id: `${USER_A}:desktop`,
				user_id: USER_A,
				user_name: 'Alice Desktop',
				user_avatar: 'https://cdn/a1.png',
				peer_id: 101,
				device_type: 'desktop',
				sharing_screen: false
			},
			{
				id: `${USER_A}:mobile`,
				user_id: USER_A,
				user_name: 'Alice Mobile',
				user_avatar: 'https://cdn/a2.png',
				peer_id: 202,
				device_type: 'mobile',
				sharing_screen: false
			}
		]);
	});

	it('coexists across different channels for desktop and mobile and removes only the matching device with stale peer guard', () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/a.png',
				peer_id: 10,
				device_type: 'desktop'
			})
		);
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-2',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: 'https://cdn/a.png',
				peer_id: 20,
				device_type: 'mobile'
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toHaveLength(1);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toHaveLength(1);

		store.dispatch(
			voiceActions.remove({
				id: 'ev-stale',
				clan_id: 'clan-1',
				voice_channel_id: 'ch-1',
				voice_user_id: USER_A,
				peer_id: 9,
				device_type: 'desktop'
			})
		);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toHaveLength(1);

		store.dispatch(
			voiceActions.remove({
				id: 'ev-1',
				clan_id: 'clan-1',
				voice_channel_id: 'ch-1',
				voice_user_id: USER_A,
				peer_id: 10,
				device_type: 'desktop'
			})
		);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toEqual([]);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toHaveLength(1);
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toEqual({
			clanId: 'clan-1',
			channelId: 'ch-2',
			status: 0
		});

		store.dispatch(
			voiceActions.voiceEnded({
				clanId: 'clan-1',
				channelId: 'ch-2'
			})
		);
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toBeUndefined();
	});

	it('keeps listInVoiceStatus when voiceEnded closes one channel while the other device stays in another channel and removes all sessions on removeFromClanInvoice', () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: '',
				peer_id: 10,
				device_type: 'desktop'
			})
		);
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-2',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: '',
				peer_id: 20,
				device_type: 'mobile'
			})
		);

		store.dispatch(voiceActions.voiceEnded({ clanId: 'clan-1', channelId: 'ch-1' }));
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toEqual({
			clanId: 'clan-1',
			channelId: 'ch-2',
			status: 0
		});

		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-2',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: '',
				peer_id: 30,
				device_type: 'desktop'
			})
		);
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toHaveLength(2);

		store.dispatch(voiceActions.removeFromClanInvoice({ clanId: 'clan-1', id: USER_A }));
		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-2', 'clan-1')).toEqual([]);
		expect(selectStatusInVoice(store.getState() as never, USER_A)).toBeUndefined();
	});

	it('counts distinct user_ids in selectNumberMemberVoiceChannel across multi-device sessions', () => {
		const store = createStore();
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: '',
				peer_id: 10,
				device_type: 'desktop'
			})
		);
		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_A,
				user_name: 'Alice',
				user_avatar: '',
				peer_id: 20,
				device_type: 'mobile'
			})
		);

		expect(selectVoiceChannelMembersByChannelId(store.getState() as never, 'ch-1', 'clan-1')).toHaveLength(2);
		expect(selectNumberMemberVoiceChannel(store.getState() as never, 'ch-1', 'clan-1')).toBe(1);

		store.dispatch(
			voiceActions.add({
				clan_id: 'clan-1',
				channel_id: 'ch-1',
				user_id: USER_B,
				user_name: 'Bob',
				user_avatar: '',
				peer_id: 30,
				device_type: 'desktop'
			})
		);
		expect(selectNumberMemberVoiceChannel(store.getState() as never, 'ch-1', 'clan-1')).toBe(2);

		store.dispatch(
			voiceActions.remove({
				id: 'ev-a-desktop',
				clan_id: 'clan-1',
				voice_channel_id: 'ch-1',
				voice_user_id: USER_A,
				peer_id: 10,
				device_type: 'desktop'
			})
		);
		expect(selectNumberMemberVoiceChannel(store.getState() as never, 'ch-1', 'clan-1')).toBe(2);

		store.dispatch(
			voiceActions.remove({
				id: 'ev-b-desktop',
				clan_id: 'clan-1',
				voice_channel_id: 'ch-1',
				voice_user_id: USER_B,
				peer_id: 30,
				device_type: 'desktop'
			})
		);
		expect(selectNumberMemberVoiceChannel(store.getState() as never, 'ch-1', 'clan-1')).toBe(1);
	});
});
