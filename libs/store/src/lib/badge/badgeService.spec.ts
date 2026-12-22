import type { Middleware } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import {
	channelMetaActions,
	channelMetaReducer,
	selectChannelMetaById,
	selectIsChannelManuallyUnread,
	selectIsUnreadChannelById,
	selectIsUnreadDMById,
	selectManualUnreadMessageId
} from '../channels/channelmeta.slice';
import { directMetaActions, directReducer } from '../direct/direct.slice';
import { badgeService } from './badgeService';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	...jest.requireActual('../../../../utils/src/lib/utils/clanChannel'),
	ID_MENTION_HERE: '@here',
	TypeMessage: { Chat: 0, ChatUpdate: 1, ChatRemove: 2 },
	ActiveDm: { OPEN_DM: 1 }
}));
jest.mock('mezon-js', () => ({
	safeJSONParse: JSON.parse,
	ChannelType: { CHANNEL_TYPE_CHANNEL: 1, CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_THREAD: 7 },
	ChannelStreamMode: { STREAM_MODE_CHANNEL: 2, STREAM_MODE_GROUP: 3, STREAM_MODE_DM: 4, STREAM_MODE_THREAD: 6 }
}));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => undefined }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../channelmembers/AllUsersChannelByAddChannel.slice', () => ({ userChannelsActions: {} }));
jest.mock('../channels/channels.slice', () => ({ channelsActions: {} }));
jest.mock('../channels/channelUser.slice', () => ({
	listChannelsByUserActions: {
		updateChannelBadgeCount: (payload: unknown) => ({ type: 'listchannelsByUser/updateChannelBadgeCount', payload }),
		resetBadgeCount: (payload: unknown) => ({ type: 'listchannelsByUser/resetBadgeCount', payload }),
		updateLastSeenTime: (payload: unknown) => ({ type: 'listchannelsByUser/updateLastSeenTime', payload }),
		markAsReadChannel: (payload: unknown) => ({ type: 'listchannelsByUser/markAsReadChannel', payload })
	}
}));
jest.mock('../clanMembers/clan.members', () => ({ selectMemberByIdAndClanId: jest.fn() }));
jest.mock('../clans/clans.slice', () => ({
	clansActions: {
		updateClanBadgeCount: (payload: unknown) => ({ type: 'clans/updateClanBadgeCount', payload }),
		setHasUnreadMessage: (payload: unknown) => ({ type: 'clans/setHasUnreadMessage', payload }),
		updateHasUnreadBasedOnChannels: (payload: unknown) => ({ type: 'clans/updateHasUnreadBasedOnChannels', payload }),
		setClanBadgeCount: (payload: unknown) => ({ type: 'clans/setClanBadgeCount', payload }),
		syncClanBadgeFromServer: jest.fn()
	},
	serverClanBadgeDelta: () => 0,
	joinClan: jest.fn(),
	listChannelBadgeCount: jest.fn()
}));
jest.mock('../decorations/decorations.slice', () => ({ fetchUnknownUserDecorations: jest.fn() }));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	withRetry: (fn: () => unknown) => fn()
}));
jest.mock('../messages/messages.slice', () => ({
	messagesActions: {},
	selectLatestMessageId: () => undefined
}));
jest.mock('../topicDiscussion/topicDiscussions.slice', () => ({
	topicsActions: {
		markTopicRead: (payload: unknown) => ({ type: 'topics/markTopicRead', payload })
	}
}));

interface RecordedAction {
	type: string;
	payload?: unknown;
}

function createBadgeTestStore() {
	const dispatched: RecordedAction[] = [];
	const recorder: Middleware = () => (next) => (action) => {
		if (typeof action === 'object' && action !== null && 'type' in action && typeof action.type === 'string') {
			dispatched.push({
				type: action.type,
				payload: 'payload' in action ? action.payload : undefined
			});
		}
		return next(action);
	};

	const store = configureStore({
		reducer: {
			channelmeta: channelMetaReducer,
			direct: directReducer,
			clans: () => ({ clanUnreadStates: { entities: {} } }),
			channels: () => ({ byClans: {} }),
			topicdiscussions: () => ({})
		},
		middleware: (defaults) => defaults({ serializableCheck: false }).concat(recorder)
	});

	badgeService.init(
		store.dispatch as unknown as Parameters<typeof badgeService.init>[0],
		store.getState as unknown as Parameters<typeof badgeService.init>[1]
	);
	return { store, dispatched };
}

describe('badgeService mark unread', () => {
	afterEach(() => {
		badgeService.destroy();
		jest.clearAllMocks();
	});

	it('honors zero timestamp and zero messageId in resetChannel and marks clan unread on rewind', () => {
		const { store, dispatched } = createBadgeTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-1';

		badgeService.resetChannel({
			clanId,
			channelId,
			timestamp: 200,
			messageId: 'msg-2',
			lastSentTimestamp: 200
		});
		expect(selectIsUnreadChannelById(store.getState() as unknown as Parameters<typeof selectIsUnreadChannelById>[0], channelId)).toBe(false);

		dispatched.length = 0;

		badgeService.resetChannel({
			clanId,
			channelId,
			timestamp: 0,
			messageId: '0',
			lastSentTimestamp: 200
		});

		const metaState = store.getState() as unknown as Parameters<typeof selectChannelMetaById>[0];
		const meta = selectChannelMetaById(metaState, channelId);
		expect(meta?.lastSeenTimestamp).toBe(0);
		expect(meta?.lastSeenMessageId).toBe('0');
		expect(selectIsUnreadChannelById(metaState, channelId)).toBe(true);

		expect(dispatched).toContainEqual({
			type: 'listchannelsByUser/updateLastSeenTime',
			payload: { channelId, timestamp: 0 }
		});
		expect(dispatched).toContainEqual({
			type: 'clans/setHasUnreadMessage',
			payload: { clanId, hasUnread: true }
		});
	});

	it('does not deduplicate read -> mark unread -> re-read transitions within DEDUP_WINDOW', () => {
		const { store } = createBadgeTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-dedup';
		type MetaRoot = Parameters<typeof selectIsUnreadChannelById>[0];

		badgeService.resetChannel({
			clanId,
			channelId,
			timestamp: 200,
			messageId: 'msg-10',
			lastSentTimestamp: 200
		});
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(false);

		badgeService.resetChannel({
			clanId,
			channelId,
			timestamp: 100,
			messageId: 'msg-9',
			lastSentTimestamp: 200
		});
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(true);

		badgeService.resetChannel({
			clanId,
			channelId,
			timestamp: 200,
			messageId: 'msg-10',
			lastSentTimestamp: 200
		});
		expect(selectIsUnreadChannelById(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
		expect(selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId)?.lastSeenMessageId).toBe('msg-10');
	});

	it('updates both channelmeta and direct entities on DM rewind and clears unread on catch-up', () => {
		const { store } = createBadgeTestStore();
		const dmId = 'dm-1';
		type MetaRoot = Parameters<typeof selectIsUnreadDMById>[0];

		store.dispatch(
			directMetaActions.upsertOne({
				id: dmId,
				channel_id: dmId,
				type: ChannelType.CHANNEL_TYPE_DM,
				count_mess_unread: 0,
				last_sent_message: { id: 'msg-2', timestamp_seconds: 200 },
				last_seen_message: { id: 'msg-2', timestamp_seconds: 200 }
			} as Parameters<typeof directMetaActions.upsertOne>[0])
		);

		badgeService.resetDm(dmId, 100, 'msg-1', 2, 200, true);

		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(2);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(2);
		expect(store.getState().direct.entities[dmId]?.last_seen_message?.id).toBe('msg-1');
		expect(store.getState().direct.entities[dmId]?.last_seen_message?.timestamp_seconds).toBe(100);
		expect(selectIsUnreadDMById(store.getState() as unknown as MetaRoot, dmId)).toBe(true);

		badgeService.resetDm(dmId, 0, '0', 3, 200, true);
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.lastSeenTimestamp).toBe(0);
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.lastSeenMessageId).toBe('0');
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(3);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(3);
		expect(store.getState().direct.entities[dmId]?.last_seen_message?.timestamp_seconds).toBe(0);

		badgeService.resetDm(dmId, 200, 'msg-2');
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(0);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(0);
		expect(selectIsUnreadDMById(store.getState() as unknown as MetaRoot, dmId)).toBe(false);
	});

	it('clears unread and clamps timestamps on normal DM read when client timestamp lags behind server', () => {
		const { store } = createBadgeTestStore();
		const dmId = 'dm-lag';
		type MetaRoot = Parameters<typeof selectIsUnreadDMById>[0];

		store.dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				clanId: '0',
				data: [
					{
						channel_id: dmId,
						clan_id: '0',
						type: ChannelType.CHANNEL_TYPE_DM,
						count_mess_unread: 2,
						last_sent_message: { id: 'msg-2', timestamp_seconds: 200 },
						last_seen_message: { id: 'msg-1', timestamp_seconds: 100 }
					} as never
				]
			})
		);
		store.dispatch(
			directMetaActions.upsertOne({
				id: dmId,
				channel_id: dmId,
				type: ChannelType.CHANNEL_TYPE_DM,
				count_mess_unread: 2,
				last_sent_message: { id: 'msg-2', timestamp_seconds: 200 },
				last_seen_message: { id: 'msg-1', timestamp_seconds: 100 }
			} as Parameters<typeof directMetaActions.upsertOne>[0])
		);

		badgeService.resetDm(dmId, 199, 'msg-2');

		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.count_mess_unread).toBe(0);
		expect(store.getState().channelmeta.dmEntities.entities[dmId]?.lastSeenTimestamp).toBe(200);
		expect(store.getState().direct.entities[dmId]?.count_mess_unread).toBe(0);
		expect(store.getState().direct.entities[dmId]?.last_seen_message?.timestamp_seconds).toBe(200);
		expect(selectIsUnreadDMById(store.getState() as unknown as MetaRoot, dmId)).toBe(false);
	});

	it('clears manuallyUnreadChannelIds and manualUnreadMarkerIds on markAsReadChannel', () => {
		const { store } = createBadgeTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-mark-read';
		type MetaRoot = Parameters<typeof selectIsChannelManuallyUnread>[0];

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId, messageId: 'msg-5' }));
		expect(selectIsChannelManuallyUnread(store.getState() as unknown as MetaRoot, channelId)).toBe(true);
		expect(selectManualUnreadMessageId(store.getState() as unknown as MetaRoot, channelId)).toBe('msg-5');

		badgeService.markAsReadChannel(clanId, channelId, [channelId], [{ channelId, messageId: 'msg-5' }], []);
		expect(selectIsChannelManuallyUnread(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
		expect(selectManualUnreadMessageId(store.getState() as unknown as MetaRoot, channelId)).toBeUndefined();

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId, messageId: 'msg-6' }));
		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId, messageId: null, keepMarker: true }));
		expect(selectIsChannelManuallyUnread(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
		expect(selectManualUnreadMessageId(store.getState() as unknown as MetaRoot, channelId)).toBe('msg-6');

		badgeService.markAsReadChannel(clanId, channelId, [channelId], [{ channelId, messageId: 'msg-6' }], []);
		expect(selectIsChannelManuallyUnread(store.getState() as unknown as MetaRoot, channelId)).toBe(false);
		expect(selectManualUnreadMessageId(store.getState() as unknown as MetaRoot, channelId)).toBeUndefined();
	});

	it('updates last-seen state and dedup cache without resetting badges when preserveBadge is true', () => {
		const { store, dispatched } = createBadgeTestStore();
		const clanId = '1840654629384729600';
		const channelId = 'ch-preserve-badge';
		type MetaRoot = Parameters<typeof selectChannelMetaById>[0];

		store.dispatch(channelMetaActions.updateChannelBadgeCount({ clanId, channelId, count: 2 }));
		dispatched.length = 0;

		badgeService.resetChannel({
			clanId,
			channelId,
			badgeCount: 2,
			timestamp: 200,
			messageId: 'msg-2',
			preserveBadge: true
		});

		const meta = selectChannelMetaById(store.getState() as unknown as MetaRoot, channelId);
		expect(meta?.lastSeenTimestamp).toBe(200);
		expect(meta?.lastSeenMessageId).toBe('msg-2');
		expect(meta?.count_mess_unread).toBe(2);
		expect(dispatched).toContainEqual({
			type: 'listchannelsByUser/updateLastSeenTime',
			payload: { channelId, timestamp: 200 }
		});
		expect(dispatched.some((a) => a.type === 'clans/updateClanBadgeCount')).toBe(false);
		expect(dispatched.some((a) => a.type === 'channelmeta/updateChannelBadgeCount')).toBe(false);
		expect(dispatched.some((a) => a.type === 'listchannelsByUser/resetBadgeCount')).toBe(false);

		const dedupChannelId = 'ch-preserve-dedup';
		badgeService.resetChannel({ clanId, channelId: dedupChannelId, timestamp: 100, messageId: 'msg-1' });
		badgeService.resetChannel({
			clanId,
			channelId: dedupChannelId,
			badgeCount: 2,
			timestamp: 200,
			messageId: 'msg-2',
			preserveBadge: true
		});
		dispatched.length = 0;

		badgeService.resetChannel({
			clanId,
			channelId: dedupChannelId,
			badgeCount: 2,
			timestamp: 200,
			messageId: 'msg-2'
		});
		expect(dispatched).toHaveLength(0);
	});
});
