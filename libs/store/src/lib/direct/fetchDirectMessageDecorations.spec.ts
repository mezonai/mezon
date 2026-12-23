import { configureStore } from '@reduxjs/toolkit';
import type * as DirectSliceModule from './direct.slice';

const mockListChannelDescs = jest.fn();
const mockListChannelDetail = jest.fn();
const mockFetchUserDecorations = jest.fn();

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
jest.mock('../account/account.slice', () => ({
	selectAllAccount: () => ({ user: { id: 'self-1', username: 'me', display_name: 'Me', avatar_url: '' } })
}));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({
	cdnSignatureActions: { fetchCdnSignature: (payload: unknown) => ({ type: 'cdnSignature/fetchCdnSignature', payload }) }
}));
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({
	userChannelsActions: {
		upsertMany: (payload: unknown) => ({ type: 'allUsersByAddChannel/upsertMany', payload })
	}
}));
jest.mock('../channels/channelmeta.slice', () => ({
	channelMetaActions: {
		setDirectLastSentTimestamp: (payload: unknown) => ({ type: 'channelmeta/setDirectLastSentTimestamp', payload }),
		updateBulkChannelMetadata: (payload: unknown) => ({ type: 'channelmeta/updateBulkChannelMetadata', payload }),
		updateChannelBadgeCount: (payload: unknown) => ({ type: 'channelmeta/updateChannelBadgeCount', payload })
	}
}));
jest.mock('../channels/channels.slice', () => ({
	channelsActions: { joinChat: (payload: unknown) => ({ type: 'channels/joinChat', payload }) }
}));
jest.mock('../messages/messages.slice', () => ({
	messagesActions: { fetchMessages: (payload: unknown) => ({ type: 'messages/fetchMessages', payload }) }
}));
jest.mock('../decorations/decorations.slice', () => ({
	fetchUnknownUserDecorations: (ids: string[]) => {
		mockFetchUserDecorations(ids);
		return { type: 'decorations/fetchUnknownUserDecorations', payload: ids };
	}
}));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: async () => ({
		client: { listChannelDescs: mockListChannelDescs, listChannelDetail: mockListChannelDetail },
		session: { token: 'session' }
	}),
	ensureSocket: async () => ({}),
	withRetry: (fn: () => unknown) => fn()
}));
jest.mock('../clans/clans.slice', () => {
	const { createAsyncThunk } = jest.requireActual('@reduxjs/toolkit');
	return {
		joinClan: createAsyncThunk('direct/joinClan', async () => undefined),
		listChannelBadgeCount: createAsyncThunk('clans/listChannelBadgeCount', async () => ({ channeldesc: [{ channel_id: 'dm-1' }] }))
	};
});

const load = () => {
	let slice!: typeof DirectSliceModule;
	jest.isolateModules(() => {
		slice = require('./direct.slice');
	});
	const auth = () => ({ session: { token: `h.${btoa('{"uid":1}')}.s`, refresh_token: '' } });
	const store = configureStore({ reducer: { direct: slice.directReducer, auth } });
	return {
		directActions: slice.directActions,
		fetchDirectDetail: slice.fetchDirectDetail,
		fetchDirectMessage: slice.fetchDirectMessage,
		fetchMoreDirectMessages: slice.fetchMoreDirectMessages,
		followReopenedDirectMessage: slice.followReopenedDirectMessage,
		joinDirectMessage: slice.joinDirectMessage,
		store
	};
};

beforeEach(() => {
	mockListChannelDescs.mockReset();
	mockListChannelDetail.mockReset();
	mockFetchUserDecorations.mockReset();
});

it('does not fetch decorations when the DM list loads', async () => {
	const { fetchDirectMessage, store } = load();
	mockListChannelDescs.mockResolvedValueOnce({
		channeldesc: [
			{ channel_id: 'dm-1', type: 3, user_ids: ['peer-1'] },
			{ channel_id: 'grp-1', type: 2, user_ids: ['group-only-peer'] }
		]
	});

	const result = await store.dispatch(fetchDirectMessage({}));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(store.getState().direct.ids).toEqual(['dm-1', 'grp-1']);
	expect(mockFetchUserDecorations).not.toHaveBeenCalled();
});

it('does not fetch decorations when another DM page loads', async () => {
	const { fetchMoreDirectMessages, store } = load();
	mockListChannelDescs.mockResolvedValueOnce({
		channeldesc: [{ channel_id: 'dm-3', type: 3, user_ids: ['peer-3'] }]
	});

	const result = await store.dispatch(fetchMoreDirectMessages({}));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(store.getState().direct.ids).toContain('dm-3');
	expect(mockFetchUserDecorations).not.toHaveBeenCalled();
});

it('fetches the peer decoration when a 1:1 DM opens and not when a group opens', async () => {
	const { directActions, joinDirectMessage, store } = load();
	store.dispatch(
		directActions.setAll([
			{ id: 'dm-1', channel_id: 'dm-1', type: 3, user_ids: ['self-1', 'peer-1'] },
			{ id: 'grp-1', channel_id: 'grp-1', type: 2, user_ids: ['self-1', 'g-1', 'g-2'] }
		])
	);

	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-1', type: 3 }));

	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
	expect(mockFetchUserDecorations).toHaveBeenCalledWith(['peer-1', 'self-1']);

	await store.dispatch(joinDirectMessage({ directMessageId: 'grp-1', type: 2 }));

	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
});

it('fetches the open DM peer once the DM list arrives after the DM was opened', async () => {
	const { fetchDirectMessage, joinDirectMessage, store } = load();
	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-1', type: 3 }));
	expect(mockFetchUserDecorations).not.toHaveBeenCalled();

	mockListChannelDescs.mockResolvedValueOnce({
		channeldesc: [
			{ channel_id: 'dm-1', type: 3, user_ids: ['peer-1'] },
			{ channel_id: 'dm-2', type: 3, user_ids: ['peer-2'] }
		]
	});
	const result = await store.dispatch(fetchDirectMessage({}));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
	expect(mockFetchUserDecorations).toHaveBeenCalledWith(['peer-1', 'self-1']);
});

it('fetches the open DM peer when the DM is loaded on its own past the first page', async () => {
	const { fetchDirectDetail, joinDirectMessage, store } = load();
	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-9', type: 3 }));
	mockListChannelDetail.mockResolvedValueOnce({ channel_id: 'dm-9', type: 3, user_ids: ['self-1', 'peer-9'] });

	const result = await store.dispatch(fetchDirectDetail({ directId: 'dm-9' }));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
	expect(mockFetchUserDecorations).toHaveBeenCalledWith(['peer-9', 'self-1']);
});

it('fetches the open DM peer when their message reopens a DM that was not listed', async () => {
	const { followReopenedDirectMessage, joinDirectMessage, store } = load();
	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-9', type: 3 }));
	mockListChannelDetail.mockResolvedValueOnce({ channel_id: 'dm-9', type: 3, user_ids: ['peer-9'] });

	await store.dispatch(followReopenedDirectMessage({ channelId: 'dm-9' }));

	expect(store.getState().direct.ids).toEqual(['dm-9']);
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
	expect(mockFetchUserDecorations).toHaveBeenCalledWith(['peer-9', 'self-1']);
});

it('does not refetch the open DM peer when the DM list reloads with the peer already known', async () => {
	const { directActions, fetchDirectMessage, joinDirectMessage, store } = load();
	store.dispatch(directActions.setAll([{ id: 'dm-1', channel_id: 'dm-1', type: 3, user_ids: ['self-1', 'peer-1'] }]));
	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-1', type: 3 }));
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);

	mockListChannelDescs.mockResolvedValueOnce({ channeldesc: [{ channel_id: 'dm-1', type: 3, user_ids: ['peer-1'] }] });
	const result = await store.dispatch(fetchDirectMessage({}));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
});

it('fetches the open DM peer on a DM list reload when the open DM only knew the own user', async () => {
	const { directActions, fetchDirectMessage, joinDirectMessage, store } = load();
	store.dispatch(directActions.setAll([{ id: 'dm-1', channel_id: 'dm-1', type: 3, user_ids: ['self-1'] }]));
	await store.dispatch(joinDirectMessage({ directMessageId: 'dm-1', type: 3 }));
	expect(mockFetchUserDecorations).not.toHaveBeenCalled();

	mockListChannelDescs.mockResolvedValueOnce({ channeldesc: [{ channel_id: 'dm-1', type: 3, user_ids: ['peer-1'] }] });
	const result = await store.dispatch(fetchDirectMessage({}));

	expect(result.meta.requestStatus).toBe('fulfilled');
	expect(mockFetchUserDecorations).toHaveBeenCalledTimes(1);
	expect(mockFetchUserDecorations).toHaveBeenCalledWith(['peer-1', 'self-1']);
});
