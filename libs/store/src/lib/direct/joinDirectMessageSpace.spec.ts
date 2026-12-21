import { configureStore } from '@reduxjs/toolkit';

const calls: string[] = [];
const mockListChannelDescs = jest.fn();
const mockJoinClanChat = jest.fn();
const mockGetDMSetting = jest.fn();
const mockUpdateDMSetting = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	ActiveDm: { OPEN_DM: 1 }
}));
jest.mock('react-toastify', () => ({ toast: jest.fn() }));
jest.mock('mezon-js', () => ({
	ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 },
	ChannelStreamMode: { STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4 }
}));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => undefined }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({ userChannelsActions: {} }));
jest.mock('../channels/channelmeta.slice', () => ({ channelMetaActions: {} }));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {} }));
jest.mock('../messages/messages.slice', () => ({ messagesActions: {} }));
jest.mock('../helpers', () => {
	const mezon = () => ({
		client: {
			listChannelDescs: mockListChannelDescs,
			getDMSetting: mockGetDMSetting,
			updateDMSetting: mockUpdateDMSetting
		},
		clientRef: { current: { joinClanChat: mockJoinClanChat } },
		session: { token: 'session' }
	});
	return {
		getMezonCtx: () => ({}),
		ensureSession: async () => mezon(),
		ensureSocket: async () => mezon(),
		withRetry: (fn: () => unknown) => fn()
	};
});
jest.mock('../clans/clans.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return {
		joinClan: createAsyncThunk('direct/joinClan', async ({ clanId }: { clanId: string }, thunkAPI) => {
			try {
				await mockJoinClanChat({ token: 'session' }, clanId);
			} catch (error) {
				return thunkAPI.rejectWithValue((error as Error).message);
			}
		}),
		listChannelBadgeCount: createAsyncThunk('clans/listChannelBadgeCount', async () => ({ channeldesc: [] }))
	};
});

const deferred = () => {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => (resolve = r));
	return { promise, resolve };
};

const load = () => {
	let slice!: typeof import('./direct.slice');
	jest.isolateModules(() => {
		slice = require('./direct.slice');
	});
	const store = configureStore({ reducer: { direct: slice.directReducer } });
	return { slice, joinDirectMessageSpace: slice.joinDirectMessageSpace, store };
};

beforeEach(() => {
	calls.length = 0;
	mockListChannelDescs.mockReset().mockImplementation(async () => {
		calls.push('list');
		return { channeldesc: [] };
	});
	mockJoinClanChat.mockReset().mockImplementation(async (_session: unknown, clanId: string) => {
		calls.push(`join:${clanId}`);
	});
	mockGetDMSetting.mockReset().mockResolvedValue({});
	mockUpdateDMSetting.mockReset().mockResolvedValue({});
});

it('loads the DM list before joining, and callers that are not a login or reconnect only wait for it', async () => {
	const { joinDirectMessageSpace, store } = load();
	const list = deferred();
	mockListChannelDescs.mockImplementationOnce(async () => {
		await list.promise;
		calls.push('list');
		return { channeldesc: [] };
	});

	await store.dispatch(joinDirectMessageSpace({}));
	expect(calls).toEqual([]);

	const login = store.dispatch(joinDirectMessageSpace({ restart: true }));
	const friends = store.dispatch(joinDirectMessageSpace({}));
	await Promise.resolve();
	expect(mockJoinClanChat).not.toHaveBeenCalled();

	list.resolve();
	await Promise.all([login, friends]);
	await store.dispatch(joinDirectMessageSpace({}));

	expect(calls).toEqual(['list', 'join:0']);
});

it('reloads the list and joins again on every reconnect', async () => {
	const { joinDirectMessageSpace, store } = load();

	await store.dispatch(joinDirectMessageSpace({ restart: true }));
	await store.dispatch(joinDirectMessageSpace({ restart: true }));

	expect(calls).toEqual(['list', 'join:0', 'list', 'join:0']);
});

it('lets a later caller retry a join that failed', async () => {
	const { joinDirectMessageSpace, store } = load();
	mockJoinClanChat.mockImplementationOnce(async () => {
		calls.push('join failed');
		throw new Error('socket closed');
	});

	await store.dispatch(joinDirectMessageSpace({ restart: true }));
	await store.dispatch(joinDirectMessageSpace({}));
	await store.dispatch(joinDirectMessageSpace({}));

	expect(calls).toEqual(['list', 'join failed', 'list', 'join:0']);
});

it('normalizes negative synthetic clan_id to "0" and reopens inactive DMs in direct.slice', () => {
	const { slice, store } = load();
	const mapped = slice.mapDmGroupToEntity({
		channel_id: 'dm-1',
		clan_id: '-999001',
		type: 3,
		active: 0
	});
	expect(mapped.clan_id).toBe('0');

	store.dispatch(slice.directActions.upsertOne({ ...mapped, clan_id: '-999001' }));
	store.dispatch(slice.directActions.setDmGroupCurrentId('dm-1'));
	expect(store.getState().direct.entities['dm-1']?.clan_id).toBe('0');
	expect(slice.selectCurrentDmClanId(store.getState())).toBe('0');

	store.dispatch(
		slice.directActions.updateOne({
			channel_id: 'dm-1',
			clan_id: '-123456',
			channel_label: 'Renamed Group'
		})
	);
	expect(store.getState().direct.entities['dm-1']?.clan_id).toBe('0');
	expect(store.getState().direct.entities['dm-1']?.channel_label).toBe('Renamed Group');

	store.dispatch(
		slice.directActions.updateMoreData({
			id: 'dm-1',
			channel_id: 'dm-1',
			clan_id: '-999001',
			type: 3
		})
	);
	expect(store.getState().direct.entities['dm-1']?.active).toBe(1);
});

it('saves each DM setting independently without changing the other', async () => {
	const { slice, store } = load();
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: true, allow_friend_search: false });
	await store.dispatch(slice.fetchDMSetting());
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);

	await store.dispatch(slice.updateDMSetting({ allow_friend_search: true }));
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { allow_friend_search: true });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);

	await store.dispatch(slice.updateDMSetting({ only_friends_dm: false }));
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: false });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);

	const saveBoth = deferred();
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await saveBoth.promise;
		return {};
	});
	const fulfilledReq = store.dispatch(slice.updateDMSetting({ only_friends_dm: true, allow_friend_search: false }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);
	saveBoth.resolve();
	await fulfilledReq;
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: true, allow_friend_search: false });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);

	const failBoth = deferred();
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await failBoth.promise;
		throw new Error('fail-both');
	});
	const rejectedReq = store.dispatch(slice.updateDMSetting({ only_friends_dm: true, allow_friend_search: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);
	failBoth.resolve();
	await rejectedReq;
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: true, allow_friend_search: true });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);
});

it('shows friend search as on until the server says it is off', async () => {
	const { slice, store } = load();
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-search'));
	await store.dispatch(slice.updateDMSetting({ allow_friend_search: false }));
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);

	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: false, allow_friend_search: false });
	await store.dispatch(slice.fetchDMSetting());
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);
});

it('rolls back only the setting whose save fails', async () => {
	const { slice, store } = load();
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: true, allow_friend_search: false });
	await store.dispatch(slice.fetchDMSetting());

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-search'));
	await store.dispatch(slice.updateDMSetting({ allow_friend_search: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-dm'));
	await store.dispatch(slice.updateDMSetting({ only_friends_dm: false }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);
});

it('rolls back A while keeping B when A and B are saved together and A fails', async () => {
	const { slice, store } = load();
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: false, allow_friend_search: false });
	await store.dispatch(slice.fetchDMSetting());
	const saveA = deferred();
	mockUpdateDMSetting
		.mockImplementationOnce(async () => {
			await saveA.promise;
			throw new Error('fail-a');
		})
		.mockResolvedValueOnce({});

	const reqA = store.dispatch(slice.updateDMSetting({ only_friends_dm: true }));
	const reqB = store.dispatch(slice.updateDMSetting({ allow_friend_search: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);

	saveA.resolve();
	await Promise.all([reqA, reqB]);
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(true);
});

it('ignores a DM setting read started before a save and skips reads during a search save', async () => {
	const { slice, store } = load();
	const read = deferred();
	const save = deferred();
	mockGetDMSetting.mockImplementationOnce(async () => {
		await read.promise;
		return { only_friends_dm: true, allow_friend_search: true };
	});
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await save.promise;
		return {};
	});

	const readReq = store.dispatch(slice.fetchDMSetting());
	await Promise.resolve();
	const saveReq = store.dispatch(slice.updateDMSetting({ allow_friend_search: false }));
	await store.dispatch(slice.fetchDMSetting());
	expect(mockGetDMSetting).toHaveBeenCalledTimes(1);

	read.resolve();
	await readReq;
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);

	save.resolve();
	await saveReq;
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFriendSearch(store.getState() as never)).toBe(false);
});
