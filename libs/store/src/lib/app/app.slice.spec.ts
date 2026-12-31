import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { channelMembersActions } from '../channelmembers/channel.members';
import { refreshApp } from './app.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/themes', () => ({ DEFAULT_THEME: 'dark', THEME_NAMES: ['dark', 'light'] }), { virtual: true });
jest.mock('@mezon/utils', () => ({
	isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
}));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_MEZON_VOICE: 4, CHANNEL_TYPE_STREAMING: 5 } }));
jest.mock('../badge/badgeService', () => ({
	badgeService: {
		onReconnect: jest.fn(),
		syncClanBadge: jest.fn()
	}
}));
jest.mock('../cache-metadata', () => ({ clearApiCallTracker: jest.fn() }));
jest.mock('../channelmembers/channel.members', () => ({
	channelMembersActions: {
		checkBanInChannel: jest.fn((payload: unknown) => ({ type: 'channelMembers/checkBanInChannel', payload }))
	}
}));
jest.mock('../clanMembers/clan.members', () => ({
	selectClanMembersReconnectTargetPages: jest.fn(() => 1),
	usersClanActions: {
		markAllCachedClansStaleForReconnect: jest.fn(() => ({ type: 'usersClan/markAllCachedClansStaleForReconnect' })),
		reconcileClanMembersAfterReconnect: jest.fn((payload: unknown) => ({
			type: 'usersClan/reconcileClanMembersAfterReconnect',
			payload
		}))
	}
}));
jest.mock('../clans/clans.slice', () => ({
	clansActions: {
		clearJoinList: jest.fn(() => ({ type: 'clans/clearJoinList' })),
		joinClan: jest.fn((payload: unknown) => ({ type: 'clans/joinClan', payload })),
		fetchClans: jest.fn((payload: unknown) => ({ type: 'clans/fetchClans', payload }))
	}
}));
jest.mock('../direct/direct.slice', () => ({
	directActions: {
		joinDirectMessageSpace: jest.fn((payload: unknown) => ({ type: 'direct/joinDirectMessageSpace', payload }))
	}
}));
jest.mock('../helpers', () => ({
	sleep: jest.fn(() => Promise.resolve())
}));
jest.mock('../messages/messages.slice', () => ({
	createCachedSelector: jest.fn((...args: unknown[]) => args[args.length - 1]),
	messagesActions: {
		fetchMessages: jest.fn((payload: unknown) => ({ type: 'messages/fetchMessages', payload }))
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
jest.mock('../stream/usersStream.slice', () => ({
	usersStreamActions: {
		fetchStreamChannelMembers: jest.fn((payload: unknown) => ({
			type: 'usersStream/fetchStreamChannelMembers',
			payload
		}))
	}
}));
jest.mock('../voice/voice.slice', () => ({
	voiceActions: {
		fetchVoiceChannelMembers: jest.fn((payload: unknown) => ({
			type: 'voice/fetchVoiceChannelMembers',
			payload
		}))
	}
}));

describe('refreshApp ban verification', () => {
	const originalWindow = (globalThis as { window?: unknown }).window;

	beforeEach(() => {
		jest.clearAllMocks();
		(globalThis as { window?: unknown }).window = {
			location: { pathname: '/chat/clans/clan-1/channels/chan-private' }
		};
	});

	afterEach(() => {
		if (originalWindow === undefined) {
			delete (globalThis as { window?: unknown }).window;
		} else {
			(globalThis as { window?: unknown }).window = originalWindow;
		}
	});

	it('dispatches checkBanInChannel with noCache even when the active channel is private', async () => {
		const state = {
			clans: { currentClanId: 'clan-1' },
			channels: {
				byClans: {
					'clan-1': {
						currentChannelId: 'chan-private',
						entities: {
							entities: {
								'chan-private': { id: 'chan-private', channel_id: 'chan-private', channel_private: 1 }
							}
						}
					}
				}
			},
			direct: { currentDirectMessageId: '' },
			usersClan: { byClans: { 'clan-1': { page: 1, staleForReconnect: false } } }
		};
		const dispatched: unknown[] = [];
		const dispatch = jest.fn((action: unknown) => {
			dispatched.push(action);
			return Promise.resolve(action);
		});

		await refreshApp()(dispatch as never, () => state as never, undefined);

		expect(channelMembersActions.checkBanInChannel).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'chan-private',
			noCache: true
		});
		expect(dispatched).toContainEqual({
			type: 'channelMembers/checkBanInChannel',
			payload: { clanId: 'clan-1', channelId: 'chan-private', noCache: true }
		});
	});
});
