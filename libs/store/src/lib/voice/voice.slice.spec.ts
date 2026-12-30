import { configureStore } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import { VOICE_FEATURE_KEY, fetchVoiceChannelMembers, selectVoiceChannelMembersByChannelId, voiceActions, voiceReducer } from './voice.slice';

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
				user_id: USER_A,
				user_name: 'Alice Server',
				user_avatar: 'https://cdn/alice.png'
			},
			{
				user_id: USER_B,
				user_name: 'Existing B',
				user_avatar: 'https://cdn/old-b.png'
			}
		]);
	});
});
