import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { channelMembersActions } from '../channelmembers/channel.members';
import { channelsReducer, channelsSlice, joinChannel } from './channels.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	ModeResponsive: { MODE_CLAN: 'clan', MODE_DM: 'dm' },
	ThreadStatus: {},
	TypeCheck: {},
	checkIsThread: jest.fn(() => false),
	isDmOrGroupChannelType: jest.fn(() => false),
	isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
	mapChannelToAppEntity: jest.fn((c: unknown) => c)
}));
jest.mock('i18next', () => ({ t: (k: string) => k }));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_CHANNEL: 1 } }));
jest.mock('../app/app.slice', () => ({
	appActions: {
		setMediaChannelViewMode: jest.fn((payload: unknown) => ({ type: 'app/setMediaChannelViewMode', payload }))
	}
}));
jest.mock('../cache-metadata', () => ({
	createApiKey: jest.fn(),
	createCacheMetadata: jest.fn(),
	markApiFirstCalled: jest.fn(),
	shouldForceApiCall: jest.fn()
}));
jest.mock('../categories/categories.slice', () => ({
	fetchCategoriesCached: jest.fn(),
	mapCategoryToEntity: jest.fn()
}));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({
	cdnSignatureActions: {
		fetchCdnSignature: jest.fn((payload: unknown) => ({ type: 'cdnSignature/fetchCdnSignature', payload }))
	}
}));
jest.mock('../channelmembers/channel.members', () => ({
	channelMembersActions: {
		fetchChannelMembers: jest.fn((payload: unknown) => ({ type: 'channelMembers/fetchChannelMembers', payload })),
		checkBanInChannel: jest.fn((payload: unknown) => ({ type: 'channelMembers/checkBanInChannel', payload }))
	}
}));
jest.mock('../clans/clans.slice', () => ({
	selectClansEntities: jest.fn(() => ({})),
	waitForClanJoin: jest.fn()
}));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(() => ({})),
	withRetry: jest.fn()
}));
jest.mock('../messages/messages.slice', () => ({
	messagesActions: {
		fetchMessages: jest.fn((payload: unknown) => ({ type: 'messages/fetchMessages', payload })),
		jumpToMessage: jest.fn((payload: unknown) => ({ type: 'messages/jumpToMessage', payload }))
	},
	processQueuedLastSeenMessages: jest.fn()
}));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({
	notificationSettingActions: {
		getNotificationSetting: jest.fn((payload: unknown) => ({ type: 'notificationSetting/getNotificationSetting', payload }))
	}
}));
jest.mock('../policies/overriddenPolicies.slice', () => ({
	overriddenPoliciesActions: {
		fetchMaxChannelPermission: jest.fn((payload: unknown) => ({
			type: 'overriddenPolicies/fetchMaxChannelPermission',
			payload
		}))
	}
}));
jest.mock('../reactionMessage/reactionMessage.slice', () => ({
	reactionActions: {
		removeAll: jest.fn(() => ({ type: 'reaction/removeAll' }))
	}
}));
jest.mock('../threads/threads.slice', () => ({
	selectListThreadId: jest.fn(() => []),
	threadsActions: {}
}));
jest.mock('./channelListBadgeThunks', () => ({
	bulkUpdateClanBadgeRender: jest.fn()
}));
jest.mock('./channelUser.slice', () => ({
	listChannelsByUserActions: {},
	selectAllChannelsByUser: jest.fn(() => []),
	selectEntitiesChannelsByUser: jest.fn(() => ({}))
}));
jest.mock('./channelmeta.slice', () => ({
	channelMetaActions: {},
	selectChannelMetaById: jest.fn(() => undefined)
}));

describe('joinChannel ban verification', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('dispatches checkBanInChannel even when joining a private channel', async () => {
		const privateChannel = {
			id: 'chan-private',
			channel_id: 'chan-private',
			clan_id: 'clan-1',
			parent_id: '0',
			channel_private: 1,
			type: 1
		};
		const state = {
			channels: {
				byClans: {
					'clan-1': {
						currentChannelId: 'chan-private',
						fetchChannelSuccess: true,
						entities: {
							ids: ['chan-private'],
							entities: {
								'chan-private': privateChannel
							}
						}
					}
				}
			},
			channelmeta: {
				entities: {},
				dmEntities: {}
			},
			messages: {}
		};
		const dispatched: unknown[] = [];
		const dispatch = jest.fn((action: unknown) => {
			dispatched.push(action);
			return Promise.resolve(action);
		});

		await joinChannel({ clanId: 'clan-1', channelId: 'chan-private' })(dispatch as never, () => state as never, undefined);

		expect(channelMembersActions.fetchChannelMembers).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'chan-private',
			channelType: 1
		});
		expect(channelMembersActions.checkBanInChannel).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'chan-private'
		});
		expect(dispatched).toContainEqual({
			type: 'channelMembers/checkBanInChannel',
			payload: { clanId: 'clan-1', channelId: 'chan-private' }
		});
	});
});

describe('threads follow a channel that moves to another category', () => {
	const row = (id: string, parent_id: string) => ({
		id,
		channel_id: id,
		clan_id: 'clan-1',
		parent_id,
		category_id: 'old',
		category_name: 'Old',
		channel_label: id
	});
	const rows = [row('moved', '0'), row('its-thread', 'moved'), row('other', '0'), row('other-thread', 'other')];
	const before = {
		byClans: { 'clan-1': { entities: { ids: rows.map((r) => r.id), entities: Object.fromEntries(rows.map((r) => [r.id, r])) } } }
	} as never;
	const { update, updateChannelSocket, upsertOne } = channelsSlice.actions as never as Record<string, (payload: unknown) => { type: string }>;
	const place = (state: ReturnType<typeof channelsReducer>) =>
		Object.values(state.byClans['clan-1'].entities.entities).map((r) => `${r?.id} ${r?.category_id} ${r?.category_name}`);

	const target = { category_id: 'new', category_name: 'New' };
	const event = { clan_id: 'clan-1', channel_id: 'moved', channel_type: 1, channel_label: 'moved' };

	it.each([
		['the event about a public channel', () => updateChannelSocket({ ...event, ...target })],
		['a move made here or of a private channel', () => update({ clanId: 'clan-1', update: { id: 'moved', changes: { ...event, ...target } } })]
	])('%s', (_, move) => {
		expect(place(channelsReducer(before, move()))).toEqual(['moved new New', 'its-thread new New', 'other old Old', 'other-thread old Old']);
	});

	it('an event without a category leaves the threads where they are', () => {
		const state = channelsReducer(before, updateChannelSocket({ ...event, category_id: '0' }));
		expect(place(state)).toContain('its-thread old Old');
	});

	it('a thread opened from a list saved before the move stays with its channel', () => {
		const moved = channelsReducer(before, updateChannelSocket({ ...event, ...target }));
		const open = (id: string) => upsertOne({ clanId: 'clan-1', channel: row(id, 'moved') });
		const state = channelsReducer(channelsReducer(moved, open('its-thread')), open('unseen-thread'));
		expect(place(state)).toEqual(expect.arrayContaining(['its-thread new New', 'unseen-thread new New', 'other-thread old Old']));
	});
});
