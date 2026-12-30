import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import { configureStore, createNextState } from '@reduxjs/toolkit';
import type { ChannelUserListChannelUser } from 'mezon-js';
import { ACCOUNT_FEATURE_KEY } from '../account/account.slice';
import { clearApiCallTracker } from '../cache-metadata';
import { USERS_CLANS_FEATURE_KEY, selectBanMeInChannel, usersClanActions, usersClanReducer } from '../clanMembers/clan.members';
import { USER_STATUS_FEATURE_KEY } from '../direct/status.slice';
import { ensureSession } from '../helpers';
import {
	CHANNEL_MEMBERS_FEATURE_KEY,
	channelMembersActions,
	channelMembersReducer,
	checkBanInChannel,
	selectAllChannelMembers,
	selectChannelMemberByUserId,
	selectChannelMembersSortedByName,
	selectChannelMembersSortedByStatus,
	selectIsPublicClanMemberList,
	selectMemberByUsername,
	selectUserAddedByUserId
} from './channel.members';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	EUserStatus: { ONLINE: 'Online', INVISIBLE: 'Invisible' },
	notificationService: { setUserStatus: jest.fn() }
}));
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_CHANNEL: 1 } }));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../auth/auth.slice', () => ({ authActions: {} }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../decorations/decorations.slice', () => ({
	fetchClanUserDecorations: jest.fn((clanId: string) => ({ type: 'decorations/fetchClanUserDecorations', payload: clanId })),
	selectUserDecorationPro: jest.fn(() => false)
}));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: {} }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: {} }));
jest.mock('../direct/direct.slice', () => ({ selectDirectMessageEntities: jest.fn(() => ({})) }));
jest.mock('../notificationSetting/notificationSettingChannel.slice', () => ({ notificationSettingActions: {} }));
jest.mock('../policies/overriddenPolicies.slice', () => ({ selectMaxPermissionForChannel: jest.fn() }));
jest.mock('./AllUsersChannelByAddChannel.slice', () => ({ selectMemberByGroupId: jest.fn(() => []) }));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	withRetry: jest.fn()
}));

const CLAN_ID = 'clan-1';
const PUBLIC_CHANNEL_ID = 'channel-public';
const PRIVATE_CHANNEL_ID = 'channel-private';

function makeMember(id: string, opts: { clan_nick?: string; display_name?: string; username?: string }): UsersClanEntity {
	return {
		id,
		clan_nick: opts.clan_nick,
		user: {
			id,
			display_name: opts.display_name,
			username: opts.username
		}
	} as UsersClanEntity;
}

function buildState({
	members,
	onlineIds,
	channelMembers = {},
	channels = {
		[PUBLIC_CHANNEL_ID]: { id: PUBLIC_CHANNEL_ID, channel_private: 0, parent_id: '0' },
		[PRIVATE_CHANNEL_ID]: { id: PRIVATE_CHANNEL_ID, channel_private: 1, parent_id: '0' }
	},
	accountUserId = 'self-id',
	accountInvisible = false
}: {
	members: UsersClanEntity[];
	onlineIds: string[];
	channelMembers?: Record<string, string[]>;
	channels?: Record<string, { id: string; channel_private?: number; parent_id?: string }>;
	accountUserId?: string;
	accountInvisible?: boolean;
}) {
	const usersClanState = usersClanReducer(undefined, usersClanActions.upsertMany({ clanId: CLAN_ID, users: members }));
	const baseChannelMembersState = channelMembersReducer(undefined, { type: 'init' });
	const memberChannels: Record<string, { id: string; ids: string[]; entities: Record<string, never> }> = {};
	for (const [channelId, ids] of Object.entries(channelMembers)) {
		memberChannels[channelId] = { id: channelId, ids, entities: {} };
	}

	const statusEntities: Record<string, { id: string; online: boolean; status: string }> = {};
	for (const id of onlineIds) {
		statusEntities[id] = { id, online: true, status: 'Online' };
	}

	return {
		[USERS_CLANS_FEATURE_KEY]: usersClanState,
		[CHANNEL_MEMBERS_FEATURE_KEY]: {
			...baseChannelMembersState,
			memberChannels
		},
		[USER_STATUS_FEATURE_KEY]: {
			ids: onlineIds,
			entities: statusEntities,
			loadingStatus: 'loaded',
			error: null
		},
		[ACCOUNT_FEATURE_KEY]: {
			userProfile: {
				user: {
					id: accountUserId,
					status: accountInvisible ? 'Invisible' : 'Online'
				}
			}
		},
		clans: { currentClanId: CLAN_ID },
		channels: {
			byClans: {
				[CLAN_ID]: {
					entities: {
						entities: channels
					}
				}
			}
		}
	};
}

describe('selectChannelMembersSortedByStatus', () => {
	const mixedMembers: UsersClanEntity[] = [
		makeMember('u-charlie', { clan_nick: 'Charlie', display_name: 'Zed', username: 'zuser' }),
		makeMember('u-alice', { display_name: 'Alice', username: 'xuser' }),
		makeMember('u-bob', { username: 'Bob' }),
		makeMember('u-alpha-dup-1', { display_name: 'alpha' }),
		makeMember('u-alpha-dup-2', { clan_nick: 'ALPHA' })
	];

	beforeEach(() => {
		jest.restoreAllMocks();
	});

	it('sorts a mixed pool by resolved member name and partitions into online and offline', () => {
		const state = buildState({
			members: mixedMembers,
			onlineIds: ['u-charlie', 'u-alpha-dup-2']
		});

		const result = selectChannelMembersSortedByStatus(state as never, PUBLIC_CHANNEL_ID);

		expect(result).toEqual({
			online: ['u-alpha-dup-2', 'u-charlie'],
			offline: ['u-alice', 'u-alpha-dup-1', 'u-bob']
		});
	});

	it('does not re-run localeCompare sort when only the online user set changes', () => {
		const localeCompareSpy = jest.spyOn(String.prototype, 'localeCompare');

		const state1 = buildState({
			members: mixedMembers,
			onlineIds: ['u-charlie', 'u-alpha-dup-2']
		});

		const first = selectChannelMembersSortedByStatus(state1 as never, PUBLIC_CHANNEL_ID);
		expect(first).toEqual({
			online: ['u-alpha-dup-2', 'u-charlie'],
			offline: ['u-alice', 'u-alpha-dup-1', 'u-bob']
		});
		expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);

		localeCompareSpy.mockClear();

		const state2 = {
			...state1,
			[USER_STATUS_FEATURE_KEY]: {
				ids: ['u-alice', 'u-bob'],
				entities: {
					'u-alice': { id: 'u-alice', online: true, status: 'Online' },
					'u-bob': { id: 'u-bob', online: true, status: 'Online' }
				},
				loadingStatus: 'loaded',
				error: null
			}
		};

		const second = selectChannelMembersSortedByStatus(state2 as never, PUBLIC_CHANNEL_ID);
		expect(second).toEqual({
			online: ['u-alice', 'u-bob'],
			offline: ['u-alpha-dup-1', 'u-alpha-dup-2', 'u-charlie']
		});
		expect(localeCompareSpy).toHaveBeenCalledTimes(0);
	});

	it('filters private channel members and skips re-sorting on online-only updates', () => {
		const localeCompareSpy = jest.spyOn(String.prototype, 'localeCompare');

		const state1 = buildState({
			members: mixedMembers,
			onlineIds: ['u-charlie'],
			channelMembers: {
				[PRIVATE_CHANNEL_ID]: ['u-charlie', 'u-bob', 'u-alice']
			}
		});

		const first = selectChannelMembersSortedByStatus(state1 as never, PRIVATE_CHANNEL_ID);
		expect(first).toEqual({
			online: ['u-charlie'],
			offline: ['u-alice', 'u-bob']
		});
		expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);

		localeCompareSpy.mockClear();

		const state2 = {
			...state1,
			[USER_STATUS_FEATURE_KEY]: {
				ids: ['u-bob'],
				entities: {
					'u-bob': { id: 'u-bob', online: true, status: 'Online' }
				},
				loadingStatus: 'loaded',
				error: null
			}
		};

		const second = selectChannelMembersSortedByStatus(state2 as never, PRIVATE_CHANNEL_ID);
		expect(second).toEqual({
			online: ['u-bob'],
			offline: ['u-alice', 'u-charlie']
		});
		expect(localeCompareSpy).toHaveBeenCalledTimes(0);
	});

	it('re-sorts when the member pool changes', () => {
		const localeCompareSpy = jest.spyOn(String.prototype, 'localeCompare');

		const state1 = buildState({
			members: mixedMembers,
			onlineIds: ['u-charlie']
		});
		selectChannelMembersSortedByStatus(state1 as never, PUBLIC_CHANNEL_ID);

		localeCompareSpy.mockClear();

		const updatedUsersClanState = usersClanReducer(
			state1[USERS_CLANS_FEATURE_KEY],
			usersClanActions.upsertMany({
				clanId: CLAN_ID,
				users: [makeMember('u-aardvark', { display_name: 'Aardvark' })]
			})
		);

		const state2 = {
			...state1,
			[USERS_CLANS_FEATURE_KEY]: updatedUsersClanState
		};

		const result = selectChannelMembersSortedByStatus(state2 as never, PUBLIC_CHANNEL_ID);
		expect(localeCompareSpy.mock.calls.length).toBeGreaterThan(0);
		expect(result).toEqual({
			online: ['u-charlie'],
			offline: ['u-aardvark', 'u-alice', 'u-alpha-dup-1', 'u-alpha-dup-2', 'u-bob']
		});
	});
});

describe('setMemberChannels', () => {
	const members = [
		{ user_id: 'u-banned', is_banned: true },
		{ user_id: 'u-member' },
		{ user_id: 'u-banned', is_banned: true }
	] as ChannelUserListChannelUser[];

	it('keeps banned user ids as a plain array that reducers can read and persist can save', () => {
		const state = channelMembersReducer(undefined, channelMembersActions.setMemberChannels({ channelId: PUBLIC_CHANNEL_ID, members }));

		expect(state.bannedUserIds[PUBLIC_CHANNEL_ID]).toEqual(['u-banned']);
		expect(() => createNextState(state, (draft) => void draft.bannedUserIds[PUBLIC_CHANNEL_ID].includes('u-banned'))).not.toThrow();
		expect(JSON.parse(JSON.stringify(state.bannedUserIds))).toEqual({ [PUBLIC_CHANNEL_ID]: ['u-banned'] });
	});

	it('stores hydrated clan_nick and clan_avatar in memberChannels entities for private channels', () => {
		const channelState = channelMembersReducer(
			undefined,
			channelMembersActions.setMemberChannels({
				channelId: PRIVATE_CHANNEL_ID,
				members: [
					{
						user_id: 'u-unloaded',
						clan_nick: 'Private Nick',
						clan_avatar: 'https://cdn.example/avatar.png',
						clan_id: CLAN_ID,
						role_id: ['r-1']
					}
				] as ChannelUserListChannelUser[]
			})
		);

		const state = {
			...buildState({
				members: [],
				onlineIds: []
			}),
			[CHANNEL_MEMBERS_FEATURE_KEY]: channelState
		};

		const sorted = selectChannelMembersSortedByName(state as never, PRIVATE_CHANNEL_ID);
		expect(sorted).toEqual(['u-unloaded']);

		const allMembers = selectAllChannelMembers(state as never, PRIVATE_CHANNEL_ID);
		expect(allMembers).toHaveLength(1);
		expect(allMembers[0].clan_nick).toBe('Private Nick');
		expect(allMembers[0].clan_avatar).toBe('https://cdn.example/avatar.png');

		const resolved = selectChannelMemberByUserId(state as never, PRIVATE_CHANNEL_ID, 'u-unloaded');
		expect(resolved?.clan_nick).toBe('Private Nick');
		expect(resolved?.clan_avatar).toBe('https://cdn.example/avatar.png');
		expect(resolved?.user?.username).toBe('');
	});
});

describe('selectIsPublicClanMemberList and selectChannelMembersSortedByName', () => {
	const members: UsersClanEntity[] = [
		makeMember('u-charlie', { clan_nick: 'Charlie' }),
		makeMember('u-alice', { display_name: 'Alice' }),
		makeMember('u-bob', { username: 'Bob' })
	];

	it('distinguishes public channels from private channels, threads, and missing channels', () => {
		const THREAD_ID = 'thread-1';
		const state = buildState({
			members,
			onlineIds: [],
			channels: {
				[PUBLIC_CHANNEL_ID]: { id: PUBLIC_CHANNEL_ID, channel_private: 0, parent_id: '0' },
				[PRIVATE_CHANNEL_ID]: { id: PRIVATE_CHANNEL_ID, channel_private: 1, parent_id: '0' },
				[THREAD_ID]: { id: THREAD_ID, channel_private: 0, parent_id: PUBLIC_CHANNEL_ID }
			}
		});

		expect(selectIsPublicClanMemberList(state as never, PUBLIC_CHANNEL_ID)).toBe(true);
		expect(selectIsPublicClanMemberList(state as never, PRIVATE_CHANNEL_ID)).toBe(false);
		expect(selectIsPublicClanMemberList(state as never, THREAD_ID)).toBe(false);
		expect(selectIsPublicClanMemberList(state as never, null)).toBe(false);
	});

	it('sorts members alphabetically and preserves reference across online-only changes', () => {
		const state1 = buildState({
			members,
			onlineIds: ['u-charlie'],
			channelMembers: {
				[PRIVATE_CHANNEL_ID]: ['u-charlie', 'u-alice']
			}
		});

		const publicFirst = selectChannelMembersSortedByName(state1 as never, PUBLIC_CHANNEL_ID);
		expect(publicFirst).toEqual(['u-alice', 'u-bob', 'u-charlie']);
		expect(selectChannelMembersSortedByName(state1 as never, PRIVATE_CHANNEL_ID)).toEqual(['u-alice', 'u-charlie']);

		const state2 = {
			...state1,
			[USER_STATUS_FEATURE_KEY]: {
				ids: ['u-bob'],
				entities: {
					'u-bob': { id: 'u-bob', online: true, status: 'Online' }
				},
				loadingStatus: 'loaded',
				error: null
			}
		};

		expect(selectChannelMembersSortedByName(state2 as never, PUBLIC_CHANNEL_ID)).toBe(publicFirst);
	});

	it('resolves members present only in profileCache for private channels', () => {
		const cachedMember = makeMember('u-cached', { clan_nick: 'Beta', username: 'cached_user' });
		const baseState = buildState({
			members,
			onlineIds: [],
			channelMembers: {
				[PRIVATE_CHANNEL_ID]: ['u-charlie', 'u-cached', 'u-alice']
			}
		});
		const usersClanWithCache = usersClanReducer(
			baseState[USERS_CLANS_FEATURE_KEY],
			usersClanActions.fetchClanUserById.fulfilled({ clanId: CLAN_ID, userId: 'u-cached', member: cachedMember, fromCache: false }, 'req-1', {
				clanId: CLAN_ID,
				userId: 'u-cached'
			})
		);
		const stateWithCache = {
			...baseState,
			[USERS_CLANS_FEATURE_KEY]: usersClanWithCache
		};

		const resolved = selectAllChannelMembers(stateWithCache as never, PRIVATE_CHANNEL_ID);
		expect(resolved.map((m) => m.id)).toEqual(['u-charlie', 'u-cached', 'u-alice']);
		expect(selectChannelMembersSortedByName(stateWithCache as never, PRIVATE_CHANNEL_ID)).toEqual(['u-alice', 'u-cached', 'u-charlie']);
	});

	it('resolves members present only in profileCache in selectMemberByUsername and selectUserAddedByUserId for public channels', () => {
		const cachedAdder = makeMember('u-adder', { display_name: 'Adder Display', username: 'adder_user' });
		const baseState = buildState({
			members,
			onlineIds: []
		});
		const usersClanWithCache = usersClanReducer(
			baseState[USERS_CLANS_FEATURE_KEY],
			usersClanActions.fetchClanUserById.fulfilled({ clanId: CLAN_ID, userId: 'u-adder', member: cachedAdder, fromCache: false }, 'req-1', {
				clanId: CLAN_ID,
				userId: 'u-adder'
			})
		);
		const stateWithCache = {
			...baseState,
			[USERS_CLANS_FEATURE_KEY]: usersClanWithCache,
			[CHANNEL_MEMBERS_FEATURE_KEY]: {
				...baseState[CHANNEL_MEMBERS_FEATURE_KEY],
				memberChannels: {
					...baseState[CHANNEL_MEMBERS_FEATURE_KEY].memberChannels,
					[PUBLIC_CHANNEL_ID]: {
						id: PUBLIC_CHANNEL_ID,
						ids: ['u-target'],
						entities: {},
						memberAddedByUserId: {
							'u-target': { addedBy: 'u-adder', joinTime: 1000 }
						}
					}
				}
			}
		};

		expect(selectMemberByUsername(stateWithCache as never, PUBLIC_CHANNEL_ID, 'adder_user')?.id).toBe('u-adder');
		expect(selectUserAddedByUserId(stateWithCache as never, PUBLIC_CHANNEL_ID, 'u-target')).toEqual({
			id: 'u-adder',
			username: 'adder_user',
			display_name: 'Adder Display'
		});
	});
});

describe('checkBanInChannel', () => {
	it('clears a stale channel ban from both entity ban_list and bansByUserId when isBanned reports not banned', async () => {
		clearApiCallTracker();
		const isBanned = jest.fn().mockResolvedValueOnce({ is_banned: false }).mockResolvedValueOnce({ is_banned: true, expired_ban_time: 60_000 });
		jest.mocked(ensureSession).mockResolvedValue({ client: { isBanned }, session: { token: 't' } } as never);

		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				[ACCOUNT_FEATURE_KEY]: () => ({ userProfile: { user: { id: 'me-1' } } }),
				clans: () => ({ currentClanId: CLAN_ID })
			}
		});

		store.dispatch(usersClanActions.upsertMany({ clanId: CLAN_ID, users: [makeMember('me-1', { username: 'me' })] }));
		store.dispatch(
			usersClanActions.addBannedUser({
				clanId: CLAN_ID,
				channelId: PUBLIC_CHANNEL_ID,
				userIds: ['me-1'],
				banner_id: 'mod',
				ban_time: 60_000
			})
		);
		expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toBeTruthy();

		await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PUBLIC_CHANNEL_ID, noCache: true }) as never);

		expect(isBanned).toHaveBeenCalledWith({ token: 't' }, PUBLIC_CHANNEL_ID);
		expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toBeFalsy();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN_ID].entities.entities['me-1']?.ban_list?.[PUBLIC_CHANNEL_ID]).toBeUndefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN_ID].bansByUserId?.['me-1']).toBeUndefined();

		await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PUBLIC_CHANNEL_ID, noCache: true }) as never);
		expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toBeTruthy();
	});

	it('converts expired_ban_time seconds to millisecond expiry, keeps it intact across cached channel switches, and clears it once expired', async () => {
		clearApiCallTracker();
		let fakeNow = 1_700_000_000_000;
		const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);

		try {
			const isBanned = jest
				.fn()
				.mockResolvedValueOnce({ is_banned: true, expired_ban_time: 892 })
				.mockResolvedValueOnce({ is_banned: true, expired_ban_time: 0 });
			jest.mocked(ensureSession).mockResolvedValue({ client: { isBanned }, session: { token: 't-cache' } } as never);

			const store = configureStore({
				reducer: {
					[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
					[ACCOUNT_FEATURE_KEY]: () => ({ userProfile: { user: { id: 'me-1' } } }),
					clans: () => ({ currentClanId: CLAN_ID })
				}
			});

			// Seed clan cache metadata via roster initialization (as in normal clan open)
			store.dispatch(usersClanActions.upsertMany({ clanId: CLAN_ID, users: [makeMember('me-1', { username: 'me' })] }));
			store.dispatch({
				type: 'UsersClan/initClanMembers',
				payload: { clanId: CLAN_ID, users: [makeMember('me-1', { username: 'me' })], page: 1, totalCount: 1, hasMore: false }
			});

			// 1st open of channel: fetches from server (892 seconds remaining)
			await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PUBLIC_CHANNEL_ID }) as never);
			expect(isBanned).toHaveBeenCalledTimes(1);
			const expectedExpiryMs = fakeNow + 892_000;
			expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toEqual({
				banner_id: '',
				ban_time: expectedExpiryMs
			});

			// 2nd open after switching away and back 15s later: hits cache without corrupting millisecond ban_time
			fakeNow += 15_000;
			await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PUBLIC_CHANNEL_ID }) as never);
			expect(isBanned).toHaveBeenCalledTimes(1);
			expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toEqual({
				banner_id: '',
				ban_time: expectedExpiryMs
			});

			// Re-opening after the 892s timed ban expires while user was in another channel: clears expired cached ban
			fakeNow = expectedExpiryMs + 1_000;
			await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PUBLIC_CHANNEL_ID }) as never);
			expect(isBanned).toHaveBeenCalledTimes(1);
			expect(selectBanMeInChannel(store.getState() as never, PUBLIC_CHANNEL_ID)).toBeUndefined();

			// Permanent ban (expired_ban_time = 0) stays indefinite across cached channel switches
			await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PRIVATE_CHANNEL_ID }) as never);
			expect(isBanned).toHaveBeenCalledTimes(2);
			expect(selectBanMeInChannel(store.getState() as never, PRIVATE_CHANNEL_ID)).toEqual({
				banner_id: '',
				ban_time: undefined
			});

			fakeNow += 60_000;
			await store.dispatch(checkBanInChannel({ clanId: CLAN_ID, channelId: PRIVATE_CHANNEL_ID }) as never);
			expect(isBanned).toHaveBeenCalledTimes(2);
			expect(selectBanMeInChannel(store.getState() as never, PRIVATE_CHANNEL_ID)).toEqual({
				banner_id: '',
				ban_time: undefined
			});
		} finally {
			dateSpy.mockRestore();
		}
	});
});
