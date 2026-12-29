import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { channelMembersActions } from '../channelmembers/channel.members';
import { joinChannel } from './channels.slice';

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
