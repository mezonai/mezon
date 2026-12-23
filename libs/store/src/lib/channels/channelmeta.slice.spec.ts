import { configureStore } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import {
	channelMetaActions,
	channelMetaReducer,
	selectAnyUnreadChannel,
	selectIsChannelManuallyUnread,
	selectIsUnreadChannelById,
	selectIsUnreadDMById,
	selectManualUnreadMessageId
} from './channelmeta.slice';

jest.mock('@mezon/utils', () => jest.requireActual('../../../../utils/src/lib/utils/clanChannel'));
jest.mock('mezon-js', () => ({
	ChannelType: {
		CHANNEL_TYPE_CHANNEL: 1,
		CHANNEL_TYPE_GROUP: 2,
		CHANNEL_TYPE_DM: 3,
		CHANNEL_TYPE_MEZON_VOICE: 4,
		CHANNEL_TYPE_APP: 8
	},
	ChannelStreamMode: {
		STREAM_MODE_CHANNEL: 2,
		STREAM_MODE_GROUP: 3,
		STREAM_MODE_DM: 4,
		STREAM_MODE_THREAD: 6
	}
}));
const mockAccount = { user: { id: 'user-me' } };
let mockAccountEnabled = false;
jest.mock('../account/account.slice', () => ({
	selectAllAccount: () => (mockAccountEnabled ? mockAccount : undefined)
}));

const createStore = () => configureStore({ reducer: { channelmeta: channelMetaReducer } });

describe('channelmeta.slice synthetic negative clan_id handling', () => {
	beforeEach(() => {
		mockAccountEnabled = false;
	});
	it('routes negative synthetic clanId updates to dmEntities and normalizes clanId to "0"', () => {
		const store = createStore();

		store.dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				clanId: '-999001',
				data: [
					{
						channel_id: 'dm-1',
						clan_id: '-999001',
						type: ChannelType.CHANNEL_TYPE_DM,
						count_mess_unread: 2,
						last_sent_message: { timestamp_seconds: 100, sender_id: 'u1' },
						last_seen_message: { timestamp_seconds: 50 }
					} as any
				]
			})
		);

		expect(store.getState().channelmeta.entities['dm-1']).toBeUndefined();
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.clanId).toBe('0');
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.count_mess_unread).toBe(2);

		store.dispatch(
			channelMetaActions.setChannelLastSentTimestamp({
				channelId: 'dm-1',
				clanId: '-999001',
				senderId: 'u1',
				timestamp: 250
			})
		);
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.lastSentTimestamp).toBe(250);

		store.dispatch(
			channelMetaActions.updateChannelBadgeCount({
				clanId: '-999001',
				channelId: 'dm-2',
				count: 3
			})
		);
		expect(store.getState().channelmeta.entities['dm-2']).toBeUndefined();
		expect(store.getState().channelmeta.dmEntities.entities['dm-2']?.clanId).toBe('0');
		expect(store.getState().channelmeta.dmEntities.entities['dm-2']?.count_mess_unread).toBe(3);
	});

	it('keeps real positive clanId channels in clan entities', () => {
		const store = createStore();

		store.dispatch(
			channelMetaActions.updateChannelBadgeCount({
				clanId: '1840654629384729600',
				channelId: 'ch-1',
				count: 4
			})
		);

		expect(store.getState().channelmeta.dmEntities.entities['ch-1']).toBeUndefined();
		expect(store.getState().channelmeta.entities['ch-1']?.clanId).toBe('1840654629384729600');
		expect(store.getState().channelmeta.entities['ch-1']?.count_mess_unread).toBe(4);
	});

	it('tracks and clears manual unread state per channel', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectIsChannelManuallyUnread>[0];

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: 'ch-manual', messageId: 'msg-10' }));

		let state = store.getState() as unknown as RootStateArg;
		expect(selectIsChannelManuallyUnread(state, 'ch-manual')).toBe(true);
		expect(selectManualUnreadMessageId(state, 'ch-manual')).toBe('msg-10');

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: 'ch-manual', messageId: null }));

		state = store.getState() as unknown as RootStateArg;
		expect(selectIsChannelManuallyUnread(state, 'ch-manual')).toBe(false);
		expect(selectManualUnreadMessageId(state, 'ch-manual')).toBeUndefined();
	});

	it('keeps manual unread marker on leave when keepMarker is true and clears it on clearManualUnreadMarker', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectIsChannelManuallyUnread>[0];

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: 'ch-keep', messageId: 'msg-1' }));
		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: 'ch-keep', messageId: null, keepMarker: true }));

		let state = store.getState() as unknown as RootStateArg;
		expect(selectIsChannelManuallyUnread(state, 'ch-keep')).toBe(false);
		expect(selectManualUnreadMessageId(state, 'ch-keep')).toBe('msg-1');

		store.dispatch(channelMetaActions.clearManualUnreadMarker({ channelId: 'ch-keep' }));

		state = store.getState() as unknown as RootStateArg;
		expect(selectManualUnreadMessageId(state, 'ch-keep')).toBeUndefined();

		store.dispatch(channelMetaActions.setChannelManuallyUnread({ channelId: 'ch-active', messageId: 'msg-2' }));
		store.dispatch(channelMetaActions.clearManualUnreadMarker({ channelId: 'ch-active' }));

		state = store.getState() as unknown as RootStateArg;
		expect(selectIsChannelManuallyUnread(state, 'ch-active')).toBe(true);
		expect(selectManualUnreadMessageId(state, 'ch-active')).toBe('msg-2');
	});

	it('rewinds channel last seen timestamp and marks channel unread including messageId zero', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectIsUnreadChannelById>[0];

		store.dispatch(
			channelMetaActions.setChannelLastSeenTimestamp({
				channelId: 'ch-2',
				clanId: '1840654629384729600',
				timestamp: 200,
				messageId: 'msg-2',
				lastSentTimestamp: 200
			})
		);

		let state = store.getState() as unknown as RootStateArg;
		expect(selectIsUnreadChannelById(state, 'ch-2')).toBe(false);

		store.dispatch(
			channelMetaActions.setChannelLastSeenTimestamp({
				channelId: 'ch-2',
				clanId: '1840654629384729600',
				timestamp: 0,
				messageId: '0',
				lastSentTimestamp: 250
			})
		);

		state = store.getState() as unknown as RootStateArg;
		const entity = store.getState().channelmeta.entities['ch-2'];
		expect(entity?.lastSeenTimestamp).toBe(0);
		expect(entity?.lastSeenMessageId).toBe('0');
		expect(entity?.lastSentTimestamp).toBe(250);
		expect(selectIsUnreadChannelById(state, 'ch-2')).toBe(true);
	});

	it('rewinds DM last seen timestamp preserving unreadCount and clears on catch-up', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectIsUnreadDMById>[0];

		store.dispatch(
			channelMetaActions.setDirectLastSeenTimestamp({
				channelId: 'dm-1',
				timestamp: 200,
				messageId: 'msg-2',
				lastSentTimestamp: 200
			})
		);

		let state = store.getState() as unknown as RootStateArg;
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.count_mess_unread).toBe(0);
		expect(selectIsUnreadDMById(state, 'dm-1')).toBe(false);

		store.dispatch(
			channelMetaActions.setDirectLastSeenTimestamp({
				channelId: 'dm-1',
				timestamp: 100,
				messageId: 'msg-1',
				unreadCount: 2,
				lastSentTimestamp: 200,
				isMarkUnread: true
			})
		);

		state = store.getState() as unknown as RootStateArg;
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.lastSeenTimestamp).toBe(100);
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.count_mess_unread).toBe(2);
		expect(selectIsUnreadDMById(state, 'dm-1')).toBe(true);

		store.dispatch(
			channelMetaActions.setDirectLastSeenTimestamp({
				channelId: 'dm-1',
				timestamp: 200,
				messageId: 'msg-2',
				lastSentTimestamp: 200
			})
		);

		state = store.getState() as unknown as RootStateArg;
		expect(store.getState().channelmeta.dmEntities.entities['dm-1']?.count_mess_unread).toBe(0);
		expect(selectIsUnreadDMById(state, 'dm-1')).toBe(false);
	});

	it('clears DM unread and clamps lastSeenTimestamp on normal read when client clock lags behind server', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectIsUnreadDMById>[0];

		store.dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				clanId: '0',
				data: [
					{
						channel_id: 'dm-lag',
						clan_id: '0',
						type: ChannelType.CHANNEL_TYPE_DM,
						count_mess_unread: 2,
						last_sent_message: { id: 'msg-2', timestamp_seconds: 200, sender_id: 'u1' },
						last_seen_message: { id: 'msg-1', timestamp_seconds: 100 }
					} as never
				]
			})
		);

		store.dispatch(
			channelMetaActions.setDirectLastSeenTimestamp({
				channelId: 'dm-lag',
				timestamp: 199,
				messageId: 'msg-2'
			})
		);

		const state = store.getState() as unknown as RootStateArg;
		expect(store.getState().channelmeta.dmEntities.entities['dm-lag']?.count_mess_unread).toBe(0);
		expect(store.getState().channelmeta.dmEntities.entities['dm-lag']?.lastSeenTimestamp).toBe(200);
		expect(selectIsUnreadDMById(state, 'dm-lag')).toBe(false);
	});

	it('selectAnyUnreadChannel handles lastSeenTimestamp 0, own messages marked unread, and muted channels', () => {
		const store = createStore();
		type RootStateArg = Parameters<typeof selectAnyUnreadChannel>[0];
		mockAccountEnabled = true;

		store.dispatch(
			channelMetaActions.setChannelLastSentTimestamp({
				channelId: 'ch-zero',
				clanId: '1840654629384729600',
				senderId: 'user-other',
				timestamp: 200
			})
		);
		store.dispatch(
			channelMetaActions.setChannelLastSeenTimestamp({
				channelId: 'ch-zero',
				clanId: '1840654629384729600',
				timestamp: 0,
				messageId: '0',
				lastSentTimestamp: 200
			})
		);
		expect(selectAnyUnreadChannel(store.getState() as unknown as RootStateArg)).toBe(true);

		const ownStore = createStore();
		ownStore.dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				clanId: '1840654629384729600',
				data: [
					{
						channel_id: 'ch-own',
						clan_id: '1840654629384729600',
						type: ChannelType.CHANNEL_TYPE_CHANNEL,
						last_sent_message: { id: '200', timestamp_seconds: 500, sender_id: 'user-me' },
						last_seen_message: { id: '200', timestamp_seconds: 500 }
					} as never
				]
			})
		);
		ownStore.dispatch(
			channelMetaActions.setChannelLastSeenTimestamp({
				channelId: 'ch-own',
				clanId: '1840654629384729600',
				timestamp: 400,
				messageId: '100',
				lastSentTimestamp: 500
			})
		);
		expect(selectAnyUnreadChannel(ownStore.getState() as unknown as RootStateArg)).toBe(true);

		ownStore.dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				clanId: '1840654629384729600',
				data: [
					{
						channel_id: 'ch-own',
						clan_id: '1840654629384729600',
						type: ChannelType.CHANNEL_TYPE_CHANNEL,
						is_mute: true,
						last_sent_message: { id: '200', timestamp_seconds: 500, sender_id: 'user-me' },
						last_seen_message: { id: '100', timestamp_seconds: 400 }
					} as never
				]
			})
		);
		expect(selectAnyUnreadChannel(ownStore.getState() as unknown as RootStateArg)).toBe(false);
	});
});
