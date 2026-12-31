import { configureStore } from '@reduxjs/toolkit';
import { clansActions, clansReducer, joinClan, selectBadgeCountAllClan, selectClanView, waitForClanJoin } from './clans.slice';

const calls: string[] = [];
const mockFetchChannels = jest.fn();
const mockJoinClanChat = jest.fn();
const mockFetchVoiceMembers = jest.fn();
const mockFetchStreamMembers = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/translations', () => ({ __esModule: true, default: { t: (k: string) => k }, t: (k: string) => k }), { virtual: true });
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	FOR_1_HOUR_SEC: 3600,
	LIMIT_CLAN_ITEM: 50,
	ONE_MILISECONDS: 1
}));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_STREAMING: 6, CHANNEL_TYPE_MEZON_VOICE: 10 } }));
jest.mock('mezon-js-protobuf', () => ({ ClanDescList: {}, ListClanDescRequest: {} }));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: jest.fn() }));
jest.mock('../account/account.slice', () => ({ accountActions: {} }));
jest.mock('../application/adminAPI.slice', () => ({ callApiAdmin: jest.fn() }));
jest.mock('../avatarOverride/avatarOverride', () => ({ setUserAvatarOverride: jest.fn() }));
jest.mock('../channels/channelmeta.slice', () => ({ channelMetaActions: {} }));
jest.mock('../channels/channels.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return { channelsActions: { fetchChannels: createAsyncThunk('channels/fetchChannels', (arg: unknown) => mockFetchChannels(arg)) } };
});
jest.mock('../clanMembers/clan.members', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return { usersClanActions: {}, fetchClanMembersWithStatus: createAsyncThunk('clanMembers/fetch', async () => undefined) };
});
jest.mock('../emojiSuggestion/emojiSuggestion.slice', () => ({ emojiSuggestionSlice: {} }));
jest.mock('../eventManagement/eventManagement.slice', () => ({ eventManagementActions: {} }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {}, processQueuedLastSeenMessages: jest.fn() }));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../notificationSetting/notificationSettingClan.slice', () => ({ defaultNotificationActions: {} }));
jest.mock('../policies/policies.slice', () => ({ policiesActions: {} }));
jest.mock('../roleclan/roleclan.slice', () => ({ rolesClanActions: {} }));
jest.mock('../settingSticker/settingSticker.slice', () => ({ settingClanStickerSlice: {}, soundEffectActions: {} }));
jest.mock('../stream/usersStream.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return {
		usersStreamActions: { fetchStreamChannelMembers: createAsyncThunk('stream/fetch', (arg: unknown) => mockFetchStreamMembers(arg)) }
	};
});
jest.mock('../voice/voice.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return { voiceActions: { fetchVoiceChannelMembers: createAsyncThunk('voice/fetch', (arg: unknown) => mockFetchVoiceMembers(arg)) } };
});
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSocket: async () => ({ clientRef: { current: { joinClanChat: mockJoinClanChat } }, session: {} }),
	ensureSession: async () => {
		throw new Error('no session in this test');
	},
	ensureClient: jest.fn(),
	fetchDataWithSocketFallback: jest.fn()
}));

const deferred = () => {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => (resolve = r));
	return { promise, resolve };
};

const createStore = () => configureStore({ reducer: { app: (state: Record<string, never> = {}) => state } });

beforeEach(() => {
	calls.length = 0;
	mockFetchChannels.mockReset().mockImplementation(async ({ clanId, noCache }: { clanId: string; noCache: boolean }) => {
		calls.push(`list:${clanId}${noCache ? ':noCache' : ''}`);
	});
	mockJoinClanChat.mockReset().mockImplementation(async (_session: unknown, clanId: string) => {
		calls.push(`join:${clanId}`);
	});
	mockFetchVoiceMembers.mockReset();
	mockFetchStreamMembers.mockReset();
});

it('loads the clan channel list before joining the clan, and exposes the join while it runs', async () => {
	const store = createStore();
	const list = deferred();
	mockFetchChannels.mockImplementationOnce(async ({ clanId }: { clanId: string }) => {
		await list.promise;
		calls.push(`list:${clanId}`);
	});

	const joining = store.dispatch(joinClan({ clanId: '42' }));
	const waiting = waitForClanJoin('42');
	expect(waiting).toBeDefined();
	await Promise.resolve();
	expect(mockJoinClanChat).not.toHaveBeenCalled();

	list.resolve();
	await waiting;
	expect(calls).toEqual(['list:42', 'join:42']);
	await joining;
	expect(waitForClanJoin('42')).toBeUndefined();
});

it('passes noCache to the channel list and skips it for the DM space', async () => {
	const store = createStore();

	await store.dispatch(joinClan({ clanId: '42', noCache: true }));
	await store.dispatch(joinClan({ clanId: '0' }));

	expect(calls).toEqual(['list:42:noCache', 'join:42', 'join:0']);
});

it('releases waiting channel joins when the clan join fails', async () => {
	const store = createStore();
	mockJoinClanChat.mockImplementationOnce(async () => {
		throw new Error('socket closed');
	});

	const joining = store.dispatch(joinClan({ clanId: '42' }));
	await expect(waitForClanJoin('42')).resolves.toBeUndefined();
	await joining;
	expect(waitForClanJoin('42')).toBeUndefined();
});

it('refetches the voice and stream members once the clan join is done, on the first join only', async () => {
	const store = configureStore({ reducer: { clans: clansReducer } });
	const joined = deferred();
	mockJoinClanChat.mockImplementationOnce(() => joined.promise);

	const joining = store.dispatch(joinClan({ clanId: '42' }));
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(mockJoinClanChat).toHaveBeenCalledTimes(1);
	expect(mockFetchVoiceMembers).not.toHaveBeenCalled();
	expect(mockFetchStreamMembers).not.toHaveBeenCalled();

	joined.resolve();
	await joining;
	expect(mockFetchVoiceMembers).toHaveBeenCalledWith({ clanId: '42', channelId: '0', channelType: 10, noCache: true });
	expect(mockFetchStreamMembers).toHaveBeenCalledWith({ clanId: '42', channelId: '0', channelType: 6, noCache: true });

	store.dispatch({ type: 'clans/listChannelBadgeCount/fulfilled', payload: { channeldesc: [], clanId: '42' } });
	await store.dispatch(joinClan({ clanId: '42' }));
	await store.dispatch(joinClan({ clanId: '0' }));
	expect(mockFetchVoiceMembers).toHaveBeenCalledTimes(1);
	expect(mockFetchStreamMembers).toHaveBeenCalledTimes(1);
});

it('treats negative synthetic DM/Group clan IDs as non-clan in joinClan, unread state, and selectors', async () => {
	const store = configureStore({ reducer: { clans: clansReducer } });

	await store.dispatch(joinClan({ clanId: '-999001' }));
	expect(calls).toEqual(['join:0']);

	store.dispatch(clansActions.setCurrentClanId('-999001'));
	expect(selectClanView(store.getState())).toBe(false);

	store.dispatch(clansActions.setCurrentClanId('42'));
	expect(selectClanView(store.getState())).toBe(true);

	store.dispatch(clansActions.setHasUnreadMessage({ clanId: '-999001', hasUnread: true }));
	expect(store.getState().clans.clanUnreadStates.entities['-999001']).toBeUndefined();
	expect(selectBadgeCountAllClan(store.getState())).toBe(0);
});
