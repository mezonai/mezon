import { configureStore } from '@reduxjs/toolkit';

const calls: string[] = [];
const mockListChannelDescs = jest.fn();
const mockJoinClanChat = jest.fn();
const mockGetDMSetting = jest.fn();
const mockUpdateDMSetting = jest.fn();
const mockListChannelDetail = jest.fn();
const mockStoreMembers = jest.fn();
const mockOnJoin = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/transport', () => jest.requireActual('../../../../transport/src/lib/sessionRecovery'), { virtual: true });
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
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({
	userChannelsActions: { upsertMany: (members: unknown) => ({ type: 'userChannels/upsertMany', members: mockStoreMembers(members) }) }
}));
jest.mock('../channels/channels.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return {
		channelsActions: {
			joinChat: createAsyncThunk('channels/joinChat', async ({ channelId, channelType }: { channelId: string; channelType: number }) => {
				calls.push(`joinChat:${channelId}:${channelType}`);
				mockOnJoin();
			})
		}
	};
});
jest.mock('../messages/messages.slice', () => ({ messagesActions: {} }));
jest.mock('../helpers', () => {
	const mezon = () => ({
		client: {
			listChannelDescs: mockListChannelDescs,
			listChannelDetail: mockListChannelDetail,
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

const sessionOf = (uid: number, header = 'old') => ({ token: `${header}.${btoa(JSON.stringify({ uid }))}.sig`, refresh_token: '' });

const load = () => {
	let slice!: typeof import('./direct.slice');
	let meta!: typeof import('../channels/channelmeta.slice');
	let selectors!: typeof import('./direct.selectors');
	jest.isolateModules(() => {
		slice = require('./direct.slice');
		meta = require('../channels/channelmeta.slice');
		selectors = require('./direct.selectors');
	});
	const auth = (state = { session: sessionOf(1) }, action: { type: string; session?: typeof state.session }) =>
		action.type === 'test/session' ? { session: action.session } : state;
	const store = configureStore({ reducer: { direct: slice.directReducer, channelmeta: meta.channelMetaReducer, auth } });
	return { slice, meta, selectors, joinDirectMessageSpace: slice.joinDirectMessageSpace, store };
};

const tick = () => new Promise((r) => setTimeout(r, 0));

const loadWithOlderDm = () => {
	const loaded = load();
	const { slice, meta, store } = loaded;
	store.dispatch(slice.directActions.upsertOne({ id: 'dm-old', type: 3 }));
	store.dispatch(meta.channelMetaActions.dmMetaAdd({ channelId: 'dm-old', clanId: '0' }));
	store.dispatch(meta.channelMetaActions.setDirectLastSentTimestamp({ channelId: 'dm-old', timestamp: 100 }));
	const follow = () => store.dispatch(slice.followReopenedDirectMessage({ channelId: 'dm-new' }));
	const state = () => ({
		order: loaded.selectors.selectOrderedDirectMessageIds(store.getState() as never),
		name: store.getState().direct.entities['dm-new']?.channel_label,
		unread: meta.selectTotalUnreadDM(store.getState())
	});
	return { ...loaded, follow, state };
};

const reopened = { order: ['dm-new', 'dm-old'], name: 'Peer', unread: 1 };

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
	mockStoreMembers.mockReset();
	mockOnJoin.mockReset();
	mockListChannelDetail.mockReset().mockResolvedValue({ channel_id: 'dm-new', type: 3, channel_label: 'Peer' });
});

it('adds a reopened DM the server list lacks on top with one unread, without reloading the list', async () => {
	const { follow, state } = loadWithOlderDm();

	await follow();

	expect(state()).toEqual(reopened);
	expect(calls).toEqual(['joinChat:dm-new:3']);
});

it('stores the peer of a DM it loads, so reactions and the profile can name them', async () => {
	mockListChannelDetail.mockResolvedValue({ channel_id: 'dm-new', type: 3, user_ids: ['peer'], display_names: ['Peer'] });
	const { slice, store, follow } = loadWithOlderDm();
	const peer = [expect.objectContaining({ id: 'dm-new', user_ids: ['', 'peer'], display_names: ['', 'Peer'] })];

	await follow();
	expect(mockStoreMembers).toHaveBeenLastCalledWith(peer);

	mockStoreMembers.mockClear();
	await store.dispatch(slice.fetchDirectDetail({ directId: 'dm-new' }));
	expect(mockStoreMembers).toHaveBeenLastCalledWith(peer);
});

it('puts a DM closed earlier in this session on top again', async () => {
	const { meta, store, follow, state } = loadWithOlderDm();
	store.dispatch(meta.channelMetaActions.dmMetaAdd({ channelId: 'dm-new', clanId: '0' }));
	store.dispatch(meta.channelMetaActions.setDirectLastSentTimestamp({ channelId: 'dm-new', timestamp: 50 }));

	await follow();

	expect(state()).toEqual(reopened);
	expect(store.getState().channelmeta.dmEntities.entities['dm-new'].lastSentTimestamp).toBeCloseTo(Date.now() / 1000, -1);
});

it('counts the message also when that DM is the one the user opened last', async () => {
	const { slice, store, follow, state } = loadWithOlderDm();
	store.dispatch(slice.directActions.setDmGroupCurrentId('dm-new'));

	await follow();

	expect(state()).toEqual(reopened);
});

it('lists and counts the DM before it joins, so a message the join lets in counts on top', async () => {
	const { slice, meta, store, follow, state } = loadWithOlderDm();
	mockOnJoin.mockImplementationOnce(() => {
		if (!store.getState().direct.entities['dm-new']) {
			store.dispatch(slice.directActions.upsertOne({ id: 'dm-new', type: 3, channel_label: 'Sender' }));
		}
		store.dispatch(meta.channelMetaActions.updateChannelBadgeCount({ clanId: '0', channelId: 'dm-new', count: 1 }));
	});

	await follow();

	expect(state()).toEqual({ ...reopened, unread: 2 });
});

it('only joins a DM that is already listed', async () => {
	const { slice, store, follow, state } = loadWithOlderDm();
	store.dispatch(slice.directActions.upsertOne({ id: 'dm-new', type: 3 }));

	await follow();

	expect(state().unread).toBe(0);
	expect(mockListChannelDetail).not.toHaveBeenCalled();
	expect(calls).toEqual(['joinChat:dm-new:3']);
});

it('does not count a message twice when it arrives while the DM detail is loading', async () => {
	const { slice, meta, store, follow, state } = loadWithOlderDm();
	const detail = deferred();
	mockListChannelDetail.mockImplementationOnce(async () => {
		await detail.promise;
		return { channel_id: 'dm-new', type: 3, channel_label: 'Stale' };
	});

	const following = follow();
	await tick();
	store.dispatch(slice.directActions.upsertOne({ id: 'dm-new', type: 3, channel_label: 'Peer' }));
	store.dispatch(meta.channelMetaActions.updateChannelBadgeCount({ clanId: '0', channelId: 'dm-new', count: 1 }));
	detail.resolve();
	await following;

	expect(mockListChannelDetail).toHaveBeenCalledTimes(1);
	expect(state()).toMatchObject({ name: 'Peer', unread: 1 });
});

it.each([
	['adds, counts and joins nothing when the user signs out', undefined, { order: ['dm-old'], name: undefined, unread: 0 }, []],
	['adds, counts and joins nothing when another account signs in', sessionOf(2), { order: ['dm-old'], name: undefined, unread: 0 }, []],
	['still adds the DM when the session only gets a new token', sessionOf(1, 'new'), reopened, ['joinChat:dm-new:3']]
])('%s while the DM detail is loading', async (_case, session, expected, joined) => {
	const { store, follow, state } = loadWithOlderDm();
	const detail = deferred();
	mockListChannelDetail.mockImplementationOnce(async () => {
		await detail.promise;
		return { channel_id: 'dm-new', type: 3, channel_label: 'Peer' };
	});

	const following = follow();
	await tick();
	store.dispatch({ type: 'test/session', session });
	detail.resolve();
	await following;

	expect(mockListChannelDetail).toHaveBeenCalledTimes(1);
	expect(state()).toEqual(expected);
	expect(calls).toEqual(joined);
});

it('keeps the reopened DM when a login or reconnect list load that lacks it finishes afterwards', async () => {
	const { joinDirectMessageSpace, store, follow, state } = loadWithOlderDm();
	const list = deferred();
	mockListChannelDescs.mockImplementationOnce(async () => {
		await list.promise;
		return { channeldesc: [{ channel_id: 'dm-old', type: 3 }] };
	});

	const login = store.dispatch(joinDirectMessageSpace({ restart: true }));
	const following = follow();
	await tick();
	list.resolve();
	await Promise.all([login, following]);

	expect(state()).toEqual(reopened);
});

it('adds, counts, joins and reports nothing to the user when the server refuses the DM detail', async () => {
	const { slice, follow, state } = loadWithOlderDm();
	mockListChannelDetail.mockRejectedValueOnce({ code: 7 });

	expect(slice.followReopenedDirectMessage.fulfilled.match(await follow())).toBe(true);

	expect(state()).toEqual({ order: ['dm-old'], name: undefined, unread: 0 });
	expect(calls).toEqual([]);
});

it.each([
	['still joins a DM whose detail fails to load, so its next message arrives', sessionOf(1), ['joinChat:dm-new:3']],
	['joins nothing when the user signs out before the DM detail fails to load', undefined, []]
])('%s', async (_case, session, joined) => {
	const { store, follow, state } = loadWithOlderDm();
	mockListChannelDetail.mockImplementationOnce(async () => {
		store.dispatch({ type: 'test/session', session });
		throw new Error('Request timed out.');
	});

	await follow();

	expect(state()).toEqual({ order: ['dm-old'], name: undefined, unread: 0 });
	expect(calls).toEqual(joined);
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
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: true, allow_find_me: false });
	await store.dispatch(slice.fetchDMSetting());
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);

	await store.dispatch(slice.updateDMSetting({ allow_find_me: true }));
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { allow_find_me: true });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);

	await store.dispatch(slice.updateDMSetting({ only_friends_dm: false }));
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: false });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);

	const saveBoth = deferred();
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await saveBoth.promise;
		return {};
	});
	const fulfilledReq = store.dispatch(slice.updateDMSetting({ only_friends_dm: true, allow_find_me: false }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);
	saveBoth.resolve();
	await fulfilledReq;
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: true, allow_find_me: false });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);

	const failBoth = deferred();
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await failBoth.promise;
		throw new Error('fail-both');
	});
	const rejectedReq = store.dispatch(slice.updateDMSetting({ only_friends_dm: true, allow_find_me: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);
	failBoth.resolve();
	await rejectedReq;
	expect(mockUpdateDMSetting).toHaveBeenLastCalledWith({ token: 'session' }, { only_friends_dm: true, allow_find_me: true });
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);
});

it('shows friend search as on until the server says it is off', async () => {
	const { slice, store } = load();
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-search'));
	await store.dispatch(slice.updateDMSetting({ allow_find_me: false }));
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);

	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: false, allow_find_me: false });
	await store.dispatch(slice.fetchDMSetting());
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);
});

it('rolls back only the setting whose save fails', async () => {
	const { slice, store } = load();
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: true, allow_find_me: false });
	await store.dispatch(slice.fetchDMSetting());

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-search'));
	await store.dispatch(slice.updateDMSetting({ allow_find_me: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);

	mockUpdateDMSetting.mockRejectedValueOnce(new Error('fail-dm'));
	await store.dispatch(slice.updateDMSetting({ only_friends_dm: false }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);
});

it('rolls back A while keeping B when A and B are saved together and A fails', async () => {
	const { slice, store } = load();
	mockGetDMSetting.mockResolvedValueOnce({ only_friends_dm: false, allow_find_me: false });
	await store.dispatch(slice.fetchDMSetting());
	const saveA = deferred();
	mockUpdateDMSetting
		.mockImplementationOnce(async () => {
			await saveA.promise;
			throw new Error('fail-a');
		})
		.mockResolvedValueOnce({});

	const reqA = store.dispatch(slice.updateDMSetting({ only_friends_dm: true }));
	const reqB = store.dispatch(slice.updateDMSetting({ allow_find_me: true }));
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);

	saveA.resolve();
	await Promise.all([reqA, reqB]);
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(false);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(true);
});

it.each([
	{ stored: { only_friends_dm: true, allow_find_me: true }, saved: { allow_find_me: false } },
	{ stored: { only_friends_dm: false, allow_find_me: false }, saved: { only_friends_dm: true } }
])('keeps $saved from a DM setting read started before it, takes the other one, and skips reads meanwhile', async ({ stored, saved }) => {
	const { slice, store } = load();
	const read = deferred();
	const save = deferred();
	mockGetDMSetting.mockImplementationOnce(async () => {
		await read.promise;
		return stored;
	});
	mockUpdateDMSetting.mockImplementationOnce(async () => {
		await save.promise;
		return {};
	});

	const readReq = store.dispatch(slice.fetchDMSetting());
	await Promise.resolve();
	const saveReq = store.dispatch(slice.updateDMSetting(saved));
	await store.dispatch(slice.fetchDMSetting());
	expect(mockGetDMSetting).toHaveBeenCalledTimes(1);

	read.resolve();
	await readReq;
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);

	save.resolve();
	await saveReq;
	expect(slice.selectOnlyFriendsDM(store.getState() as never)).toBe(true);
	expect(slice.selectAllowFindMe(store.getState() as never)).toBe(false);
});
