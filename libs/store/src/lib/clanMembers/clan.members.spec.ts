import { describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { ACCOUNT_FEATURE_KEY, selectProfileBannerByUserId } from '../account/account.slice';
import { clearApiCallTracker } from '../cache-metadata';
import { ensureSession, ensureSocket, fetchDataWithSocketFallback } from '../helpers';
import type { RootState } from '../store';
import type { UsersClanState } from './clan.members';
import {
	CLAN_PROFILE_CACHE_MAX,
	CLAN_PROFILE_LOOKUP_MAX,
	CLAN_PROFILE_NOT_FOUND_TTL_MS,
	USERS_CLANS_FEATURE_KEY,
	UsersClanAdapter,
	fetchClanMemberAcrossClans,
	fetchClanMembersWithStatus,
	fetchClanUserById,
	fetchListBanUser,
	fetchMissingClanMembers,
	fetchMoreUsersClan,
	fetchUsersClan,
	initClanMembersAction,
	initialUsersClanState,
	isProfileNotFoundFreshInClan,
	reconcileClanMembersAfterReconnect,
	selectAllUserClans,
	selectBanMeInChannel,
	selectBanMemberCurrentClanById,
	selectClanMemberInLoadedClans,
	selectClanMembersHasMore,
	selectClanMembersLoadedPage,
	selectClanMembersPaginationError,
	selectClanMembersPaginationLoading,
	selectClanMembersReconnectTargetPages,
	selectClanMembersTotalCount,
	selectClanOverPageSize,
	selectClanRosterCapped,
	selectEntitesUserClans,
	selectInviteProfile,
	selectIsProfileNotFoundFresh,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectMembersByUserIds,
	selectMembersClanCount,
	usersClanActions,
	usersClanReducer
} from './clan.members';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	EUserStatus: { ONLINE: 'Online', INVISIBLE: 'Invisible' },
	notificationService: { setUserStatus: jest.fn() }
}));
jest.mock('mezon-js', () => ({}));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../auth/auth.slice', () => ({ authActions: {} }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../decorations/decorations.slice', () => ({
	fetchClanUserDecorations: jest.fn((payload: unknown) => ({ type: 'decorations/fetchClanUserDecorations', payload }))
}));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: {} }));
jest.mock('../direct/status.slice', () => ({
	convertStatusClan: jest.fn(),
	selectStatusEntities: jest.fn(),
	statusActions: {
		upsertCustomStatuses: jest.fn((payload: unknown) => ({ type: 'status/upsertCustomStatuses', payload }))
	}
}));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	withRetry: jest.fn()
}));

const CLAN = 'clan-1';
const CHANNEL = 'channel-1';
const OTHER_CHANNEL = 'channel-2';

const withMembers = (members: UsersClanEntity[]): UsersClanState => ({
	...initialUsersClanState,
	byClans: { [CLAN]: { entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), members) } }
});

describe('selectInviteProfile', () => {
	const user = { id: '42', username: 'alice' };
	const state = {
		account: { userProfile: { user: { id: '1', username: 'self' } } },
		friends: { entities: { '2': { user: { id: '2', username: 'bob' } } } },
		usersClan: withMembers([{ id: user.id, user }])
	} as unknown as RootState;

	it('requires an exact match for both the path username and the claimed ID', () => {
		expect(selectInviteProfile(state, 'alice', '42')).toEqual(user);
		expect(selectInviteProfile(state, 'bob', '2')?.id).toBe('2');
		expect(selectInviteProfile(state, 'self', '1')?.id).toBe('1');
		expect(selectInviteProfile(state, 'alice', '2')).toBeUndefined();
		expect(selectInviteProfile(state, 'bob', '42')).toBeUndefined();
		expect(selectInviteProfile(state, 'unknown', '404')).toBeUndefined();
	});

	it.each([
		{ username: '', display_name: 'Hidden user' },
		{ username: 'alice', display_name: 'Name before a rename' }
	])('takes the clan member before the friend, who is hidden or not renamed (%o)', (friend) => {
		const known = { ...state, friends: { entities: { '42': { user: { id: '42', ...friend } } } } } as unknown as RootState;
		expect(selectInviteProfile(known, 'alice', '42')).toEqual(user);
	});
});

const bannedMember: UsersClanEntity = {
	id: 'loaded',
	ban_list: { [CHANNEL]: { banner_id: 'mod', ban_time: 60 }, [OTHER_CHANNEL]: { banner_id: 'mod' } }
};

describe('removeBannedUser', () => {
	it('lifts the channel ban of loaded members and skips members this client has not loaded', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(
			state,
			usersClanActions.removeBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: ['not-loaded', 'loaded'] })
		);

		expect(next.byClans[CLAN].entities.entities['loaded']?.ban_list).toEqual({ [OTHER_CHANNEL]: { banner_id: 'mod' } });
		expect(next.byClans[CLAN].entities.ids).toEqual(['loaded']);
		expect(next.byClans[CLAN].entities.entities['not-loaded']).toBeUndefined();
	});

	it('leaves the state alone when the clan roster is not loaded', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(state, usersClanActions.removeBannedUser({ clanId: 'other-clan', channelId: CHANNEL, userIds: ['loaded'] }));

		expect(next).toBe(state);
	});

	it('ignores a ban event that carries no user ids', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(
			state,
			usersClanActions.removeBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: undefined as unknown as string[] })
		);

		expect(next).toBe(state);
	});
});

const makeMemberEntity = (id: string, username = `user-${id}`): UsersClanEntity =>
	({
		id,
		user: { id, username }
	}) as UsersClanEntity;

describe('usersClan paging, selectors, and status fetch', () => {
	const makeStore = (preloadedState?: UsersClanState) =>
		configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer
			},
			preloadedState: preloadedState ? { [USERS_CLANS_FEATURE_KEY]: preloadedState } : undefined
		});

	it('loads page 1 with limit 100 and populates paging metadata and selectors', async () => {
		const listClanUsers = jest.fn().mockResolvedValueOnce({
			clan_users: [{ user: { id: 'u-1', username: 'alice' } }, { user: { id: 'u-2', username: 'bob' } }],
			total_count: 250,
			has_more: true
		});
		const session = { token: 't' };
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers }, session } as never);
		jest.mocked(fetchDataWithSocketFallback).mockImplementationOnce(async (_mezon, _req, restFallback) => restFallback(session as never));

		const store = makeStore();
		await store.dispatch(fetchUsersClan({ clanId: CLAN, noCache: true }) as never);

		expect(listClanUsers).toHaveBeenCalledWith(session, CLAN, 100, 1);

		const rootState = { ...store.getState(), clans: { currentClanId: CLAN } } as unknown as RootState;
		expect(selectClanMembersLoadedPage(rootState, CLAN)).toBe(1);
		expect(selectClanMembersHasMore(rootState, CLAN)).toBe(true);
		expect(selectClanRosterCapped(rootState, CLAN)).toBe(true);
		expect(selectClanMembersPaginationLoading(rootState, CLAN)).toBe(false);
		expect(selectClanMembersTotalCount(rootState, CLAN)).toBe(250);
		expect(selectMembersClanCount(rootState)).toBe(250);
	});

	it('appends page 2 in fetchMoreUsersClan and respects condition and stale-generation guards', async () => {
		const listClanUsers = jest
			.fn()
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'u-1', username: 'alice' } }],
				total_count: 2,
				has_more: true
			})
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'u-2', username: 'bob' } }],
				total_count: 2,
				has_more: false
			});
		const session = { token: 't' };
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers }, session } as never);
		jest.mocked(fetchDataWithSocketFallback).mockImplementationOnce(async (_mezon, _req, restFallback) => restFallback(session as never));

		const store = makeStore();
		await store.dispatch(fetchUsersClan({ clanId: CLAN, noCache: true }) as never);
		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);

		expect(listClanUsers).toHaveBeenNthCalledWith(2, session, CLAN, 100, 2);

		const rootState = store.getState() as unknown as RootState;
		expect(rootState[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.ids).toEqual(['u-1', 'u-2']);
		expect(selectClanMembersLoadedPage(rootState, CLAN)).toBe(2);
		expect(selectClanMembersHasMore(rootState, CLAN)).toBe(false);
		expect(selectClanRosterCapped(rootState, CLAN)).toBe(false);

		listClanUsers.mockClear();
		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(listClanUsers).not.toHaveBeenCalled();

		const initial = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 150,
					hasMore: true,
					paginationLoading: true,
					fetchGeneration: 2
				}
			}
		});
		const nextAfterStale = usersClanReducer(
			initial.getState()[USERS_CLANS_FEATURE_KEY],
			fetchMoreUsersClan.fulfilled(
				{
					clanId: CLAN,
					users: [makeMemberEntity('u-stale')],
					page: 2,
					totalCount: 150,
					hasMore: true,
					expectedGen: 1
				},
				'req-stale',
				{ clanId: CLAN }
			)
		);
		expect(nextAfterStale.byClans[CLAN].entities.ids).toEqual(['u-1']);
		expect(nextAfterStale.byClans[CLAN].paginationLoading).toBe(false);
	});

	it('fetchClanMembersWithStatus upserts custom statuses without calling listUserOnline', async () => {
		const listClanUsersStatus = jest.fn().mockResolvedValueOnce({
			clan_user_statuses: [{ user_id: 'u-1', user_status: 'Focus' }]
		});
		const session = { token: 't' };
		jest.mocked(ensureSocket).mockResolvedValueOnce({ client: { listClanUsersStatus }, session } as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: [{ user: { id: 'u-1', username: 'alice' } }],
			total_count: 1,
			has_more: false
		} as never);

		const store = makeStore();
		const dispatched: unknown[] = [];
		const spyDispatch = (action: unknown) => {
			dispatched.push(action);
			if (typeof action === 'function') {
				return (action as (d: typeof spyDispatch, g: typeof store.getState) => unknown)(spyDispatch, store.getState);
			}
			return store.dispatch(action as never);
		};

		await fetchClanMembersWithStatus({ clanId: CLAN })(spyDispatch as never, store.getState, undefined);

		expect(listClanUsersStatus).toHaveBeenCalledWith(session, CLAN);
		expect(dispatched).toContainEqual({
			type: 'status/upsertCustomStatuses',
			payload: [{ user_id: 'u-1', user_status: 'Focus' }]
		});
	});

	it('keeps totalCount synchronized across add, remove, and removeUsersAndClearCache', () => {
		let state: UsersClanState = {
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1'), makeMemberEntity('u-2')]),
					page: 1,
					totalCount: 150,
					hasMore: true
				}
			}
		};

		state = usersClanReducer(state, usersClanActions.add({ clanId: CLAN, user: makeMemberEntity('u-3') }));
		expect(state.byClans[CLAN].totalCount).toBe(151);

		state = usersClanReducer(state, usersClanActions.remove({ clanId: CLAN, userId: 'u-unloaded' }));
		expect(state.byClans[CLAN].totalCount).toBe(150);

		state = usersClanReducer(state, usersClanActions.removeUsersAndClearCache({ clanId: CLAN, userIds: ['u-1', 'u-unloaded-2'] }));
		expect(state.byClans[CLAN].totalCount).toBe(148);
		expect(state.byClans[CLAN].cache).toBeUndefined();
	});

	it('keeps selectClanOverPageSize true when totalCount exceeds page size even after hasMore becomes false', () => {
		const rootState = {
			[USERS_CLANS_FEATURE_KEY]: {
				...initialUsersClanState,
				byClans: {
					[CLAN]: {
						entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
						page: 2,
						totalCount: 150,
						hasMore: false
					}
				}
			}
		} as unknown as RootState;

		expect(selectClanRosterCapped(rootState, CLAN)).toBe(false);
		expect(selectClanOverPageSize(rootState, CLAN)).toBe(true);
	});

	it('reconciles multi-page roster sequentially on reconnect, delegates stale loadMore, and tracks reconnectEpoch', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [
						makeMemberEntity('old-1'),
						makeMemberEntity('old-2'),
						makeMemberEntity('old-3')
					]),
					page: 2,
					totalCount: 205,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());

		let resolveBlockedPage1!: (value: unknown) => void;
		const inflightPage1 = new Promise((resolve) => {
			resolveBlockedPage1 = resolve;
		});
		const inflightListClanUsers = jest
			.fn()
			.mockReturnValueOnce(inflightPage1)
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'p2-mid', username: 'p2m' } }],
				total_count: 180,
				has_more: false
			});
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers: inflightListClanUsers }, session: { token: 't' } } as never);

		const reconcilingPromise = store.dispatch(reconcileClanMembersAfterReconnect({ clanId: CLAN }) as never);
		await Promise.resolve();
		await Promise.resolve();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].reconciling).toBe(true);

		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(inflightListClanUsers).toHaveBeenCalledTimes(1);

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
		resolveBlockedPage1({
			clan_users: [{ user: { id: 'p1-mid', username: 'p1m' } }],
			total_count: 180,
			has_more: true
		});
		await reconcilingPromise;
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].staleForReconnect).toBe(true);

		const failingListClanUsers = jest
			.fn()
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'new-1', username: 'new1' } }],
				total_count: 150,
				has_more: true
			})
			.mockRejectedValueOnce(new Error('network error'));
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers: failingListClanUsers }, session: { token: 't' } } as never);

		await store.dispatch(reconcileClanMembersAfterReconnect({ clanId: CLAN }) as never);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.ids).toEqual(['p1-mid', 'p2-mid']);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].staleForReconnect).toBe(true);

		const successListClanUsers = jest
			.fn()
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'p1-1', username: 'p1' } }],
				total_count: 180,
				has_more: true
			})
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'p2-1', username: 'p2' } }],
				total_count: 180,
				has_more: false
			});
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers: successListClanUsers }, session: { token: 't' } } as never);

		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(successListClanUsers).toHaveBeenNthCalledWith(1, expect.anything(), CLAN, 100, 1);
		expect(successListClanUsers).toHaveBeenNthCalledWith(2, expect.anything(), CLAN, 100, 2);
		const reconciled = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(reconciled.entities.ids).toEqual(['p1-1', 'p2-1']);
		expect(reconciled.page).toBe(2);
		expect(reconciled.totalCount).toBe(180);
		expect(reconciled.hasMore).toBe(false);
		expect(reconciled.staleForReconnect).toBe(false);
	});

	it('tracks paginationError on failed fetchMoreUsersClan, ignores condition rejections, and clears on retry or clearPaginationError', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 200,
					hasMore: true,
					paginationLoading: false,
					fetchGeneration: 1
				}
			}
		});

		const failingListClanUsers = jest.fn().mockRejectedValueOnce(new Error('network error'));
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers: failingListClanUsers }, session: { token: 't' } } as never);

		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(selectClanMembersPaginationError(store.getState() as unknown as RootState, CLAN)).toBe(true);
		expect(selectClanMembersPaginationLoading(store.getState() as unknown as RootState, CLAN)).toBe(false);

		const busyState = usersClanReducer(
			{
				...initialUsersClanState,
				byClans: {
					[CLAN]: {
						entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
						page: 1,
						totalCount: 200,
						hasMore: true,
						paginationLoading: true,
						paginationError: false
					}
				}
			},
			{
				type: fetchMoreUsersClan.rejected.type,
				meta: { arg: { clanId: CLAN }, requestId: 'cond-1', rejectedWithValue: false, condition: true }
			} as never
		);
		expect(busyState.byClans[CLAN].paginationLoading).toBe(true);
		expect(busyState.byClans[CLAN].paginationError).toBe(false);

		store.dispatch(usersClanActions.clearPaginationError({ clanId: CLAN }));
		expect(selectClanMembersPaginationError(store.getState() as unknown as RootState, CLAN)).toBe(false);

		const okListClanUsers = jest.fn().mockResolvedValueOnce({
			clan_users: [{ user: { id: 'u-2', username: 'bob' } }],
			total_count: 200,
			has_more: true
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers: okListClanUsers }, session: { token: 't' } } as never);
		await store.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(selectClanMembersPaginationError(store.getState() as unknown as RootState, CLAN)).toBe(false);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.ids).toEqual(['u-1', 'u-2']);
	});

	it('loads own clan row when missing past page 1 and preserves channel bans across roster reloads', async () => {
		const listClanUsers = jest.fn().mockResolvedValueOnce({
			clan_users: [{ user: { id: 'other-1', username: 'other' } }],
			total_count: 150,
			has_more: true
		});
		const getUserProfileOnClan = jest.fn().mockResolvedValue({
			user_id: 'me-1',
			clan_id: CLAN,
			nick_name: 'My Clan Nick',
			avatar: 'https://cdn/me.png',
			about: 'My clan bio'
		});
		const GetRoleOfUserInTheClan = jest.fn().mockResolvedValue({
			roles: [{ id: 'role-admin' }, { id: 'role-mod' }]
		});
		const session = { token: 't', user_id: 'me-1' };
		jest.mocked(ensureSession).mockResolvedValue({
			client: { listClanUsers, getUserProfileOnClan, GetRoleOfUserInTheClan },
			session
		} as never);
		jest.mocked(fetchDataWithSocketFallback).mockImplementationOnce(async (_mezon, _req, restFallback) => restFallback(session as never));

		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				account: () => ({ userProfile: { user: { id: 'me-1', username: 'me', display_name: 'Me' } } }),
				clans: () => ({ currentClanId: CLAN })
			}
		});

		store.dispatch(usersClanActions.addBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: ['me-1'], banner_id: 'mod', ban_time: 600 }));
		expect(selectBanMeInChannel(store.getState() as unknown as RootState, CHANNEL)).toBeTruthy();

		await store.dispatch(fetchUsersClan({ clanId: CLAN, noCache: true }) as never);

		expect(getUserProfileOnClan).toHaveBeenCalledWith(session, CLAN);
		expect(GetRoleOfUserInTheClan).toHaveBeenCalledWith(session, CLAN);
		const selfEntity = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.entities['me-1'];
		expect(selfEntity?.clan_nick).toBe('My Clan Nick');
		expect(selfEntity?.clan_avatar).toBe('https://cdn/me.png');
		expect(selfEntity?.role_id).toEqual(['role-admin', 'role-mod']);
		expect(selfEntity?.ban_list?.[CHANNEL]).toBeTruthy();
		expect(selectBanMeInChannel(store.getState() as unknown as RootState, CHANNEL)).toBeTruthy();

		getUserProfileOnClan.mockClear();
		GetRoleOfUserInTheClan.mockClear();
		listClanUsers.mockResolvedValueOnce({
			clan_users: [{ user: { id: 'me-1', username: 'me' } }],
			total_count: 150,
			has_more: true
		});
		jest.mocked(fetchDataWithSocketFallback).mockImplementationOnce(async (_mezon, _req, restFallback) => restFallback(session as never));
		await store.dispatch(fetchUsersClan({ clanId: CLAN, noCache: true }) as never);
		expect(getUserProfileOnClan).not.toHaveBeenCalled();
		expect(GetRoleOfUserInTheClan).not.toHaveBeenCalled();
		expect(selectBanMeInChannel(store.getState() as unknown as RootState, CHANNEL)).toBeTruthy();
	});

	it('fetchMissingClanMembers resolves missing IDs via getClanUserById into profileCache without scanning pages', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 350,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});

		const listClanUsers = jest.fn();
		const getClanUserById = jest.fn().mockImplementation(async (_session: unknown, clanId: string, userId: string) => {
			if (userId === 'u-250') {
				return {
					clan_id: clanId,
					clan_users: [{ user: { id: 'u-250', username: 'found-user', display_name: 'Found User' }, clan_nick: 'FoundNick' }]
				};
			}
			return { clan_id: clanId, clan_users: [] };
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers, getClanUserById }, session: { token: 't' } } as never);

		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-1', 'u-250'] }) as never);

		expect(listClanUsers).not.toHaveBeenCalled();
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(getClanUserById).toHaveBeenCalledWith(expect.anything(), CLAN, 'u-250');

		const clanState = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(clanState.profileCache?.['u-250']?.user?.display_name).toBe('Found User');
		expect(clanState.entities.entities['u-250']).toBeUndefined();
		expect(clanState.page).toBe(1);

		const rootState = {
			...store.getState(),
			clans: { currentClanId: CLAN }
		} as unknown as RootState;
		expect(selectMemberClanByUserId(rootState, 'u-250')?.clan_nick).toBe('FoundNick');
		expect(selectMemberByIdAndClanId(rootState, CLAN, 'u-250')?.user?.display_name).toBe('Found User');
		expect(selectMembersByUserIds(rootState, ['u-1', 'u-250']).map((m) => m?.id)).toEqual(['u-1', 'u-250']);
		expect(selectClanMemberInLoadedClans(rootState, 'u-250')?.id).toBe('u-250');
		expect(selectAllUserClans(rootState).map((m) => m.id)).toEqual(['u-1']);
		expect(selectEntitesUserClans(rootState)['u-250']).toBeUndefined();
		expect(selectMembersClanCount(rootState)).toBe(350);

		getClanUserById.mockClear();
		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-250'] }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();

		const action = await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-never-found'] }) as never);
		expect(action.type).toBe(fetchMissingClanMembers.fulfilled.type);
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-never-found']).toBeDefined();

		getClanUserById.mockClear();
		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-never-found'] }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();

		const errStore = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 200,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});
		jest.mocked(ensureSession).mockRejectedValueOnce(new Error('lookup failed'));
		const failedAction = await errStore.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-x'] }) as never);
		expect(failedAction.type).toBe(fetchMissingClanMembers.fulfilled.type);
		expect(errStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound).toBeUndefined();
	});

	it('preserves multi-page scrolled count across joinClan/fetchClanMembersWithStatus on reconnect', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [
						makeMemberEntity('p1'),
						makeMemberEntity('p2'),
						makeMemberEntity('p3')
					]),
					page: 3,
					totalCount: 250,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});

		const savedTargetPages = selectClanMembersReconnectTargetPages(store.getState() as unknown as RootState, CLAN);
		expect(savedTargetPages).toBe(3);

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());

		const listClanUsersStatus = jest.fn().mockResolvedValueOnce({ clan_user_statuses: [] });
		const listClanUsers = jest
			.fn()
			.mockResolvedValueOnce({ clan_users: [{ user: { id: 'r1', username: 'r1' } }], total_count: 250, has_more: true })
			.mockResolvedValueOnce({ clan_users: [{ user: { id: 'r2', username: 'r2' } }], total_count: 250, has_more: true })
			.mockResolvedValueOnce({ clan_users: [{ user: { id: 'r3', username: 'r3' } }], total_count: 250, has_more: false });

		jest.mocked(ensureSocket).mockResolvedValueOnce({ client: { listClanUsersStatus, listClanUsers }, session: { token: 't' } } as never);
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers }, session: { token: 't' } } as never);

		await store.dispatch(fetchClanMembersWithStatus({ clanId: CLAN }) as never);
		expect(listClanUsersStatus).toHaveBeenCalledWith({ token: 't' }, CLAN);
		expect(listClanUsers).not.toHaveBeenCalled();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].page).toBe(3);

		await store.dispatch(reconcileClanMembersAfterReconnect({ clanId: CLAN, targetPages: savedTargetPages }) as never);
		expect(listClanUsers).toHaveBeenCalledTimes(3);
		expect(listClanUsers).toHaveBeenNthCalledWith(1, expect.anything(), CLAN, 100, 1);
		expect(listClanUsers).toHaveBeenNthCalledWith(2, expect.anything(), CLAN, 100, 2);
		expect(listClanUsers).toHaveBeenNthCalledWith(3, expect.anything(), CLAN, 100, 3);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.ids).toEqual(['r1', 'r2', 'r3']);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].page).toBe(3);
	});

	it('subtracts kicked member from totalCount only once when both removeUsersAndClearCache and remove fire in either order', () => {
		let state: UsersClanState = {
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1'), makeMemberEntity('u-2')]),
					page: 1,
					totalCount: 150,
					hasMore: true
				}
			}
		};

		state = usersClanReducer(state, usersClanActions.removeUsersAndClearCache({ clanId: CLAN, userIds: ['u-2'] }));
		expect(state.byClans[CLAN].totalCount).toBe(149);
		state = usersClanReducer(state, usersClanActions.remove({ clanId: CLAN, userId: 'u-2' }));
		expect(state.byClans[CLAN].totalCount).toBe(149);

		state = usersClanReducer(state, usersClanActions.remove({ clanId: CLAN, userId: 'u-unloaded-kick' }));
		expect(state.byClans[CLAN].totalCount).toBe(148);
		state = usersClanReducer(state, usersClanActions.removeUsersAndClearCache({ clanId: CLAN, userIds: ['u-unloaded-kick'] }));
		expect(state.byClans[CLAN].totalCount).toBe(148);

		state = usersClanReducer(state, usersClanActions.add({ clanId: CLAN, user: makeMemberEntity('u-2') }));
		expect(state.byClans[CLAN].totalCount).toBe(149);
		state = usersClanReducer(state, usersClanActions.remove({ clanId: CLAN, userId: 'u-2' }));
		expect(state.byClans[CLAN].totalCount).toBe(148);
	});

	it('preserves active bans in upsertBanFromChannel when is_banned is false or omitted and clears reconnectTargetPages on fresh page-1 load', async () => {
		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				account: () => ({ userProfile: { user: { id: 'me-1' } } }),
				clans: () => ({ currentClanId: CLAN })
			},
			preloadedState: {
				[USERS_CLANS_FEATURE_KEY]: {
					...initialUsersClanState,
					byClans: {
						[CLAN]: {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [
								makeMemberEntity('me-1'),
								makeMemberEntity('u-2')
							]),
							page: 2,
							reconnectTargetPages: 2,
							staleForReconnect: true,
							totalCount: 2,
							hasMore: false
						}
					}
				}
			}
		});

		store.dispatch(usersClanActions.addBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: ['me-1'], banner_id: 'mod', ban_time: 600 }));
		expect(selectBanMeInChannel(store.getState() as unknown as RootState, CHANNEL)).toBeTruthy();

		store.dispatch(
			usersClanActions.upsertBanFromChannel({
				clanId: CLAN,
				channelId: CHANNEL,
				users: [{ user_id: 'me-1', is_banned: false }, { user_id: 'me-1' }, { user_id: 'u-2', is_banned: true }] as never
			})
		);
		expect(selectBanMeInChannel(store.getState() as unknown as RootState, CHANNEL)).toBeTruthy();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].bansByUserId?.['me-1']?.[CHANNEL]).toBeTruthy();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].bansByUserId?.['u-2']?.[CHANNEL]).toBeTruthy();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.entities['u-2']?.ban_list?.[CHANNEL]).toBeTruthy();

		const listClanUsersStatus = jest.fn().mockResolvedValueOnce({ clan_user_statuses: [] });
		jest.mocked(ensureSocket).mockResolvedValueOnce({ client: { listClanUsersStatus }, session: { token: 't' } } as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: [{ user: { id: 'me-1', username: 'me-1' } }],
			total_count: 1,
			has_more: false
		} as never);

		const page1Store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('me-1')]),
					page: 1,
					reconnectTargetPages: 1,
					staleForReconnect: true,
					totalCount: 1,
					hasMore: false
				}
			}
		});
		await page1Store.dispatch(fetchClanMembersWithStatus({ clanId: CLAN }) as never);
		expect(page1Store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].staleForReconnect).toBe(false);
		expect(page1Store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].reconnectTargetPages).toBeUndefined();
	});

	it('keeps profile-lookup pages out of reconnect count and clears profileNotFound across reconnect so rejoined members resolve', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 1500,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});

		const getClanUserById = jest.fn().mockResolvedValue({ clan_users: [] });
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't' } } as never);

		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-departed'] }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].page).toBe(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].scrolledPage ?? 1).toBe(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-departed']).toEqual(expect.any(Number));
		expect(selectClanMembersReconnectTargetPages(store.getState() as unknown as RootState, CLAN)).toBe(1);

		store.dispatch(usersClanActions.markProfileNotFound({ clanId: CLAN, userIds: ['u-full-miss'] }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-full-miss']).toEqual(expect.any(Number));

		getClanUserById.mockClear();
		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-full-miss'] }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();

		store.dispatch(usersClanActions.add({ clanId: CLAN, user: makeMemberEntity('u-full-miss') }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-full-miss']).toBeUndefined();

		store.dispatch(usersClanActions.remove({ clanId: CLAN, userId: 'u-full-miss' }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-full-miss']).toEqual(expect.any(Number));

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound).toBeUndefined();
		expect(selectClanMembersReconnectTargetPages(store.getState() as unknown as RootState, CLAN)).toBe(1);

		const listClanUsersStatus = jest.fn().mockResolvedValueOnce({ clan_user_statuses: [] });
		jest.mocked(ensureSocket).mockResolvedValueOnce({ client: { listClanUsersStatus }, session: { token: 't' } } as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: [{ user: { id: 'u-1', username: 'u-1' } }],
			total_count: 1500,
			has_more: true
		} as never);

		await store.dispatch(fetchClanMembersWithStatus({ clanId: CLAN }) as never);
		const afterReconnect = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(afterReconnect.page).toBe(1);
		expect(afterReconnect.scrolledPage).toBe(1);
		expect(afterReconnect.staleForReconnect).toBe(false);
		expect(afterReconnect.profileNotFound).toBeUndefined();

		getClanUserById.mockResolvedValueOnce({
			clan_users: [{ user: { id: 'u-full-miss', username: 'rejoined', display_name: 'Rejoined User' } }]
		});
		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-full-miss'] }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-full-miss']?.user?.display_name).toBe('Rejoined User');
	});

	it('preserves explicit scrolledPage when looking up missing profiles via GetClanUserById, skips network when hasMore is false, and does not mark on error', async () => {
		const scrolledStore = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					scrolledPage: 1,
					totalCount: 1500,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});

		const listClanUsers = jest
			.fn()
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'u-101', username: 'p2' } }],
				total_count: 1500,
				has_more: true
			})
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'u-201', username: 'p3' } }],
				total_count: 1500,
				has_more: true
			});
		const getClanUserById = jest.fn().mockResolvedValue({ clan_users: [] });
		jest.mocked(ensureSession).mockResolvedValue({ client: { listClanUsers, getClanUserById }, session: { token: 't' } } as never);

		await scrolledStore.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		await scrolledStore.dispatch(fetchMoreUsersClan({ clanId: CLAN }) as never);
		expect(selectClanMembersReconnectTargetPages(scrolledStore.getState() as unknown as RootState, CLAN)).toBe(3);

		listClanUsers.mockClear();
		await scrolledStore.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-missing'] }) as never);
		expect(listClanUsers).not.toHaveBeenCalled();
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(scrolledStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].page).toBe(3);
		expect(selectClanMembersReconnectTargetPages(scrolledStore.getState() as unknown as RootState, CLAN)).toBe(3);
		expect(scrolledStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-missing']).toEqual(expect.any(Number));

		const exhaustedStore = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 1,
					hasMore: false,
					fetchGeneration: 1
				}
			}
		});
		listClanUsers.mockClear();
		getClanUserById.mockClear();
		await exhaustedStore.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-gone'] }) as never);
		expect(listClanUsers).not.toHaveBeenCalled();
		expect(getClanUserById).not.toHaveBeenCalled();
		expect(exhaustedStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-gone']).toEqual(expect.any(Number));

		getClanUserById.mockClear();
		await exhaustedStore.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-gone-2' }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();
		expect(exhaustedStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound?.['u-gone-2']).toEqual(expect.any(Number));

		const errStore = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 500,
					hasMore: true,
					fetchGeneration: 1
				}
			}
		});
		jest.mocked(ensureSession).mockRejectedValueOnce(new Error('network error'));
		await errStore.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-transient'] }) as never);
		expect(errStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileNotFound).toBeUndefined();
	});

	it('deduplicates concurrent fetchClanUserById, enforces LRU 500 cap, expires negative cache TTL, and deletes profileCache on change', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.getInitialState(),
					page: 1,
					totalCount: 600,
					hasMore: true
				},
				'clan-2': {
					entities: UsersClanAdapter.getInitialState(),
					page: 1,
					totalCount: 100,
					hasMore: true
				}
			}
		});

		let resolveRpc: (val: unknown) => void = () => undefined;
		const getClanUserById = jest.fn(
			() =>
				new Promise((resolve) => {
					resolveRpc = resolve;
				})
		);
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't' } } as never);

		const p1 = store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-9' }) as never);
		const p2 = store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-9' }) as never);
		await new Promise((r) => setTimeout(r, 0));
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		resolveRpc({ clan_users: [{ user: { id: 'u-9', username: 'u9', display_name: 'Nine' }, clan_nick: 'Nick9' }] });
		await Promise.all([p1, p2]);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-9']?.clan_nick).toBe('Nick9');

		store.dispatch(usersClanActions.updateUserClan({ clanId: CLAN, userId: 'u-9', clanNick: 'Edited9', clanAvt: '' }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-9']).toBeUndefined();

		getClanUserById.mockResolvedValue({ clan_users: [{ user: { id: 'u-9', username: 'u9', display_name: 'NineV2' } }] });
		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-9' }) as never);
		await store.dispatch(fetchClanUserById({ clanId: 'clan-2', userId: 'u-9' }) as never);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-9']).toBeDefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-2'].profileCache?.['u-9']).toBeDefined();

		store.dispatch(usersClanActions.updateUserProfileAcrossClans({ userId: 'u-9', display_name: 'NewGlobal' }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-9']).toBeUndefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-2'].profileCache?.['u-9']).toBeUndefined();

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-9' }) as never);
		store.dispatch(usersClanActions.updateManyRoleIds({ clanId: CLAN, updates: [{ userId: 'u-9', roleId: 'r-1' }] }));
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-9']).toBeUndefined();

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-9' }) as never);
		store.dispatch({ type: 'DeleteRole/fetchDeleteRole/fulfilled', meta: { arg: { clanId: CLAN, roleId: 'r-1' } } });
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache).toBeUndefined();

		let fakeNow = 1_000_000;
		const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
		try {
			getClanUserById.mockResolvedValue({ clan_users: [] });
			getClanUserById.mockClear();
			await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ghost' }) as never);
			expect(getClanUserById).toHaveBeenCalledTimes(1);
			await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ghost' }) as never);
			expect(getClanUserById).toHaveBeenCalledTimes(1);
			fakeNow += CLAN_PROFILE_NOT_FOUND_TTL_MS + 1;
			await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ghost' }) as never);
			expect(getClanUserById).toHaveBeenCalledTimes(2);
		} finally {
			dateSpy.mockRestore();
		}

		const lruStore = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.getInitialState(),
					page: 1,
					totalCount: 1000,
					hasMore: true
				}
			}
		});
		getClanUserById.mockImplementation(async (_s: unknown, _c: string, uid: string) => ({
			clan_users: [{ user: { id: uid, username: uid } }]
		}));
		for (let i = 0; i < CLAN_PROFILE_CACHE_MAX + 5; i++) {
			await lruStore.dispatch(fetchClanUserById({ clanId: CLAN, userId: `lru-${i}` }) as never);
		}
		const lruClan = lruStore.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(lruClan.profileCacheOrder).toHaveLength(CLAN_PROFILE_CACHE_MAX);
		expect(lruClan.profileCache?.['lru-0']).toBeUndefined();
		expect(lruClan.profileCache?.['lru-4']).toBeUndefined();
		expect(lruClan.profileCache?.[`lru-${CLAN_PROFILE_CACHE_MAX + 4}`]).toBeDefined();
	});

	it('reads banner from profileCache in selectProfileBannerByUserId, populates profileBanners and updates existing entities on force: true', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [
						{
							id: 'u-ent',
							ban_list: { [CHANNEL]: { banner_id: 'mod', ban_time: 100 } },
							user: { id: 'u-ent', username: 'ent', display_name: 'Old Ent', banner: 'old-ent.png' }
						} as UsersClanEntity
					]),
					page: 1,
					totalCount: 200,
					hasMore: true
				},
				'clan-2': {
					entities: UsersClanAdapter.getInitialState(),
					profileCache: {
						'u-cross': {
							id: 'u-cross',
							user: { id: 'u-cross', username: 'cross', banner: 'cross-cache.png' }
						} as UsersClanEntity
					}
				}
			}
		});

		const getClanUserById = jest
			.fn()
			.mockResolvedValueOnce({
				clan_users: [{ user: { id: 'u-cache-banner', username: 'cb', banner: 'cache-banner.png' } }]
			})
			.mockResolvedValueOnce({
				clan_users: [{ clan_nick: 'Forced Nick', user: { id: 'u-ent', username: 'ent', display_name: 'New Ent', banner: 'new-ent.png' } }]
			});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't' } } as never);

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-cache-banner' }) as never);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].profileBanners['u-cache-banner']).toBe('cache-banner.png');

		const rootWithoutProfileBanners = {
			[ACCOUNT_FEATURE_KEY]: { userProfile: { user: { id: 'me' } } },
			[USERS_CLANS_FEATURE_KEY]: {
				...store.getState()[USERS_CLANS_FEATURE_KEY],
				profileBanners: {}
			},
			clans: { currentClanId: CLAN }
		} as unknown as RootState;
		expect(selectProfileBannerByUserId(rootWithoutProfileBanners, 'u-cache-banner')).toBe('cache-banner.png');
		expect(selectProfileBannerByUserId(rootWithoutProfileBanners, 'u-cross')).toBe('cross-cache.png');

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ent', force: true }) as never);
		const updatedEnt = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.entities['u-ent'];
		expect(updatedEnt?.clan_nick).toBe('Forced Nick');
		expect(updatedEnt?.user?.display_name).toBe('New Ent');
		expect(updatedEnt?.ban_list?.[CHANNEL]).toEqual({ banner_id: 'mod', ban_time: 100 });
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].profileBanners['u-ent']).toBe('new-ent.png');
	});

	it('expires 2-min profileNotFound TTL for misses and removals and clears immediately on reconnect', async () => {
		let fakeNow = 5_000_000;
		const dateSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
		try {
			const store = makeStore({
				...initialUsersClanState,
				byClans: {
					[CLAN]: {
						entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
						page: 1,
						totalCount: 500,
						hasMore: true
					}
				}
			});
			const getClanUserById = jest
				.fn()
				.mockResolvedValueOnce({ clan_users: [] })
				.mockResolvedValueOnce({ clan_users: [{ user: { id: 'u-ttl', username: 'ttl_user' } }] });
			jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't' } } as never);

			await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ttl' }) as never);
			const clanAfterMiss = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
			expect(clanAfterMiss.profileNotFound?.['u-ttl']).toBe(fakeNow);
			expect(selectIsProfileNotFoundFresh(store.getState() as unknown as RootState, CLAN, 'u-ttl', fakeNow)).toBe(true);
			expect(isProfileNotFoundFreshInClan(store.getState() as unknown as RootState, CLAN, 'u-ttl', fakeNow)).toBe(true);

			fakeNow += CLAN_PROFILE_NOT_FOUND_TTL_MS + 1;
			expect(selectIsProfileNotFoundFresh(store.getState() as unknown as RootState, CLAN, 'u-ttl', fakeNow)).toBe(false);

			// Removal marks profileNotFound with TTL and clears immediately on reconnect so rejoined members can resolve
			store.dispatch(usersClanActions.remove({ clanId: CLAN, userId: 'u-ttl' }));
			expect(selectIsProfileNotFoundFresh(store.getState() as unknown as RootState, CLAN, 'u-ttl', fakeNow)).toBe(true);
			store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
			expect(selectIsProfileNotFoundFresh(store.getState() as unknown as RootState, CLAN, 'u-ttl', fakeNow)).toBe(false);

			await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-ttl' }) as never);
			expect(getClanUserById).toHaveBeenCalledTimes(2);
			expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['u-ttl']?.user?.username).toBe('ttl_user');
		} finally {
			dateSpy.mockRestore();
		}
	});

	it('fetchClanMemberAcrossClans checks profileCache first, skips complete rosters, and stops on first fetchClanUserById hit', async () => {
		const getClanUserById = jest.fn(async (_s: unknown, clanId: string, userId: string) => {
			if (clanId === 'clan-unloaded-hit' && userId === 'u-target') {
				return { clan_users: [{ user: { id: 'u-target', username: 'target' } }] };
			}
			return { clan_users: [] };
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't' } } as never);

		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				clans: () => ({
					currentClanId: 'clan-complete',
					ids: ['clan-complete', 'clan-capped', 'clan-unloaded-hit', 'clan-never-reached']
				})
			},
			preloadedState: {
				[USERS_CLANS_FEATURE_KEY]: {
					...initialUsersClanState,
					byClans: {
						'clan-complete': {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-other')]),
							hasMore: false,
							rosterCapped: false,
							page: 1,
							totalCount: 1
						},
						'clan-capped': {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-other')]),
							profileCache: { 'u-cached': makeMemberEntity('u-cached') },
							hasMore: true,
							rosterCapped: true,
							page: 1,
							totalCount: 500
						}
					}
				}
			}
		});

		await store.dispatch(fetchClanMemberAcrossClans({ userId: 'u-cached' }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();

		await store.dispatch(fetchClanMemberAcrossClans({ userId: 'u-target' }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(2);
		expect(getClanUserById).toHaveBeenNthCalledWith(1, expect.anything(), 'clan-capped', 'u-target');
		expect(getClanUserById).toHaveBeenNthCalledWith(2, expect.anything(), 'clan-unloaded-hit', 'u-target');
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-unloaded-hit'].profileCache?.['u-target']).toBeDefined();
	});

	it('drops lifted channel bans in fetchListBanUser.fulfilled after reconnect while preserving other channels and scoping cache by channelId', async () => {
		clearApiCallTracker();
		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				clans: () => ({ currentClanId: CLAN })
			},
			preloadedState: {
				[USERS_CLANS_FEATURE_KEY]: {
					...initialUsersClanState,
					byClans: {
						[CLAN]: {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [
								makeMemberEntity('u-lifted'),
								makeMemberEntity('u-kept')
							]),
							page: 1,
							totalCount: 150,
							hasMore: true
						}
					}
				}
			}
		});

		store.dispatch(
			usersClanActions.addBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: ['u-lifted', 'u-kept', 'u-unloaded'], banner_id: 'mod' })
		);
		store.dispatch(
			usersClanActions.addBannedUser({ clanId: CLAN, channelId: OTHER_CHANNEL, userIds: ['u-lifted', 'u-unloaded'], banner_id: 'mod' })
		);

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
		clearApiCallTracker();

		store.dispatch(
			initClanMembersAction({
				clanId: CLAN,
				users: [makeMemberEntity('u-lifted'), makeMemberEntity('u-kept'), makeMemberEntity('u-new')],
				page: 1,
				totalCount: 150,
				hasMore: true
			})
		);

		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-lifted')).toBeTruthy();

		const listBannedUsers = jest
			.fn()
			.mockResolvedValueOnce({
				banned_users: [
					{ banned_id: 'u-kept', channel_id: CHANNEL, banner_id: 'mod' },
					{ banned_id: 'u-new', channel_id: CHANNEL, banner_id: 'mod' }
				]
			})
			.mockResolvedValueOnce({ banned_users: [] })
			.mockResolvedValueOnce({
				banned_users: [{ banned_id: 'u-kept', channel_id: CHANNEL, banner_id: 'mod' }]
			});
		jest.mocked(ensureSession).mockResolvedValue({ client: { listBannedUsers }, session: { token: 't-ban' } } as never);

		await store.dispatch(fetchListBanUser({ clanId: CLAN, channelId: CHANNEL }) as never);
		expect(listBannedUsers).toHaveBeenCalledTimes(1);
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-lifted')).toBeUndefined();
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, OTHER_CHANNEL, 'u-lifted')).toBeTruthy();
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-kept')).toBeTruthy();
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-new')).toBeTruthy();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].bansByUserId?.['u-unloaded']?.[CHANNEL]).toBeUndefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].bansByUserId?.['u-unloaded']?.[OTHER_CHANNEL]).toBeTruthy();

		// Repeat call in same channel hits cache; switching channel still fetches.
		await store.dispatch(fetchListBanUser({ clanId: CLAN, channelId: CHANNEL }) as never);
		expect(listBannedUsers).toHaveBeenCalledTimes(1);

		await store.dispatch(fetchListBanUser({ clanId: CLAN, channelId: OTHER_CHANNEL }) as never);
		expect(listBannedUsers).toHaveBeenCalledTimes(2);
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, OTHER_CHANNEL, 'u-lifted')).toBeUndefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].bansByUserId?.['u-unloaded']).toBeUndefined();
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-kept')).toBeTruthy();

		await store.dispatch(fetchListBanUser({ clanId: CLAN, channelId: '0' }) as never);
		expect(listBannedUsers).toHaveBeenCalledTimes(3);
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-new')).toBeUndefined();
		expect(selectBanMemberCurrentClanById(store.getState() as unknown as RootState, CHANNEL, 'u-kept')).toBeTruthy();
	});

	it('caps fetchMissingClanMembers lookups at CLAN_PROFILE_LOOKUP_MAX and tracks profileCacheEpoch across reconnect and roster replace', async () => {
		const loaded = Array.from({ length: 10 }, (_, i) => makeMemberEntity(`loaded-${i}`));
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), loaded),
					page: 1,
					totalCount: 500,
					hasMore: true
				}
			}
		});

		const requestedIds: string[] = [];
		const getClanUserById = jest.fn(async (_s: unknown, _c: string, uid: string) => {
			requestedIds.push(uid);
			return { clan_users: [{ user: { id: uid, username: uid } }] };
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't-cap' } } as never);

		const allIds = [...loaded.map((m) => m.id), ...Array.from({ length: CLAN_PROFILE_LOOKUP_MAX + 25 }, (_, i) => `missing-${i}`)];
		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: allIds }) as never);

		expect(getClanUserById).toHaveBeenCalledTimes(CLAN_PROFILE_LOOKUP_MAX);
		expect(requestedIds.slice().sort()).toEqual(Array.from({ length: CLAN_PROFILE_LOOKUP_MAX }, (_, i) => `missing-${i}`).sort());
		expect(requestedIds).not.toContain('loaded-0');
		expect(requestedIds).not.toContain(`missing-${CLAN_PROFILE_LOOKUP_MAX}`);

		store.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].reconnectEpoch).toBeGreaterThan(0);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCacheEpoch).toBe(1);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].staleForReconnect).toBe(true);

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'post-reconnect-user' }) as never);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['post-reconnect-user']).toBeDefined();

		store.dispatch(
			initClanMembersAction({
				clanId: CLAN,
				users: [makeMemberEntity('loaded-0')],
				page: 1,
				totalCount: 500,
				hasMore: true
			})
		);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache?.['post-reconnect-user']).toBeDefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCacheEpoch).toBe(1);

		store.dispatch({ type: 'DeleteRole/fetchDeleteRole/fulfilled', meta: { arg: { clanId: CLAN } } });
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCacheEpoch).toBe(2);

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'after-role-delete' }) as never);
		store.dispatch(
			initClanMembersAction({
				clanId: CLAN,
				users: [makeMemberEntity('loaded-0')],
				page: 1,
				totalCount: 500,
				hasMore: true
			})
		);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCache).toBeUndefined();
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].profileCacheEpoch).toBe(3);
	});
});

describe('upsertMentionUsers and partialProfileIds', () => {
	const makeStore = (preloadedState?: UsersClanState) =>
		configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer
			},
			preloadedState: preloadedState ? { [USERS_CLANS_FEATURE_KEY]: preloadedState } : undefined
		});

	it('inserts a new remote mention user without incrementing totalCount or altering pagination, and marks partialProfileIds', () => {
		const initial: UsersClanState = {
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 150,
					hasMore: true,
					rosterCapped: true
				}
			}
		};

		const mentionUser = {
			id: 'u-remote',
			username: 'alice_dev',
			display_name: 'Alice Dev',
			clan_nick: 'Ali',
			avatar_url: 'https://cdn/a.png',
			clan_avatar: 'https://cdn/ca.png'
		};

		const next = usersClanReducer(initial, usersClanActions.upsertMentionUsers({ clanId: CLAN, users: [mentionUser] }));
		const clan = next.byClans[CLAN];

		expect(clan.entities.entities['u-remote']).toEqual({
			id: 'u-remote',
			clan_id: CLAN,
			clan_nick: 'Ali',
			clan_avatar: 'https://cdn/ca.png',
			user: {
				id: 'u-remote',
				username: 'alice_dev',
				display_name: 'Alice Dev',
				avatar_url: 'https://cdn/a.png'
			}
		});
		expect(clan.totalCount).toBe(150);
		expect(clan.page).toBe(1);
		expect(clan.hasMore).toBe(true);
		expect(clan.rosterCapped).toBe(true);
		expect(clan.partialProfileIds).toEqual({ 'u-remote': true });

		const rootState = { [USERS_CLANS_FEATURE_KEY]: next, clans: { currentClanId: CLAN } } as unknown as RootState;
		expect(selectAllUserClans(rootState).map((m) => m.id)).toEqual(['u-1', 'u-remote']);

		const nextAgain = usersClanReducer(next, usersClanActions.upsertMentionUsers({ clanId: CLAN, users: [mentionUser] }));
		expect(nextAgain).toBe(next);
		expect(nextAgain.byClans[CLAN].entities.ids).toEqual(['u-1', 'u-remote']);
	});

	it('ignores invalid clanIds, empty user lists, and zero user ids', () => {
		const initial = withMembers([makeMemberEntity('u-1')]);

		expect(usersClanReducer(initial, usersClanActions.upsertMentionUsers({ clanId: '0', users: [{ id: 'u-2', username: 'b' }] }))).toBe(initial);
		expect(usersClanReducer(initial, usersClanActions.upsertMentionUsers({ clanId: '-999001', users: [{ id: 'u-2', username: 'b' }] }))).toBe(
			initial
		);
		expect(usersClanReducer(initial, usersClanActions.upsertMentionUsers({ clanId: CLAN, users: [] }))).toBe(initial);

		const afterZero = usersClanReducer(initial, usersClanActions.upsertMentionUsers({ clanId: CLAN, users: [{ id: '0', username: 'zero' }] }));
		expect(afterZero.byClans[CLAN].entities.ids).toEqual(['u-1']);
	});

	it('leaves an existing clan member completely untouched even when search result carries older or empty fields', () => {
		const fullMember = {
			id: 'u-full',
			clan_id: CLAN,
			clan_nick: 'UpdatedNick',
			clan_avatar: 'https://cdn/new-ca.png',
			role_id: ['role-1'],
			ban_list: { [CHANNEL]: { banner_id: 'mod' } },
			user: {
				id: 'u-full',
				username: 'orig_user',
				display_name: 'Updated Display',
				avatar_url: 'https://cdn/new-av.png',
				about_me: 'keep bio',
				pro_plan: true
			}
		} as unknown as UsersClanEntity;

		const initial = withMembers([fullMember]);
		const next = usersClanReducer(
			initial,
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [
					{
						id: 'u-full',
						username: 'stale_user',
						display_name: 'Stale Display',
						clan_nick: '',
						avatar_url: 'https://cdn/old-av.png',
						clan_avatar: 'https://cdn/old-ca.png'
					}
				]
			})
		);

		expect(next).toBe(initial);
		expect(next.byClans[CLAN].entities.entities['u-full']).toBe(fullMember);
		expect(next.byClans[CLAN].partialProfileIds).toBeUndefined();
	});

	it('leaves an existing partial member untouched when picked again with stale or empty fields', () => {
		const state = usersClanReducer(
			withMembers([]),
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [{ id: 'u-part', username: 'part_u', display_name: 'Part Current', clan_nick: 'CurrentNick' }]
			})
		);

		const next = usersClanReducer(
			state,
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [{ id: 'u-part', username: 'part_u', display_name: 'Old Display', clan_nick: '' }]
			})
		);

		expect(next).toBe(state);
		expect(next.byClans[CLAN].entities.entities['u-part']?.clan_nick).toBe('CurrentNick');
		expect(next.byClans[CLAN].entities.entities['u-part']?.user?.display_name).toBe('Part Current');
		expect(next.byClans[CLAN].partialProfileIds).toEqual({ 'u-part': true });
	});

	it('promotes a profileCache entry into entities as-is and clears profileCache without marking partialProfileIds', () => {
		const cachedMember = {
			id: 'u-cached',
			clan_id: CLAN,
			clan_nick: 'CurrentCached',
			clan_avatar: 'https://cdn/ca-1.png',
			role_id: ['role-2'],
			user: {
				id: 'u-cached',
				username: 'cached_u',
				display_name: 'Current Cached',
				avatar_url: 'https://cdn/av-1.png',
				about_me: 'keep'
			}
		} as UsersClanEntity;
		const initial: UsersClanState = {
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.getInitialState(),
					profileCache: {
						'u-cached': cachedMember
					},
					profileCacheOrder: ['u-cached']
				}
			}
		};

		const next = usersClanReducer(
			initial,
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [
					{
						id: 'u-cached',
						username: 'stale_cached',
						display_name: 'Stale Cached',
						clan_nick: '',
						avatar_url: 'https://cdn/av-2.png',
						clan_avatar: 'https://cdn/ca-2.png'
					}
				]
			})
		);

		const promoted = next.byClans[CLAN].entities.entities['u-cached'];
		expect(promoted).toEqual(cachedMember);
		expect(next.byClans[CLAN].profileCache).toBeUndefined();
		expect(next.byClans[CLAN].profileCacheOrder).toBeUndefined();
		expect(next.byClans[CLAN].partialProfileIds).toBeUndefined();
	});

	it('still fetches full profile in fetchClanUserById for partialProfileIds users and clears partialProfileIds on fulfillment', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
					page: 1,
					totalCount: 200,
					hasMore: true
				}
			}
		});

		store.dispatch(
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [{ id: 'u-partial', username: 'alice_dev', display_name: 'Alice Dev', clan_nick: 'Ali' }]
			})
		);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].partialProfileIds).toEqual({ 'u-partial': true });

		const getClanUserById = jest.fn().mockResolvedValue({
			clan_id: CLAN,
			clan_users: [
				{
					clan_id: CLAN,
					clan_nick: 'Ali Full',
					role_id: ['role-9'],
					user: { id: 'u-partial', username: 'alice_dev', display_name: 'Alice Full', about_me: 'full bio' }
				}
			]
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't-partial' } } as never);

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-partial' }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(1);

		const clan = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(clan.entities.entities['u-partial']?.role_id).toEqual(['role-9']);
		expect(clan.entities.entities['u-partial']?.user?.about_me).toBe('full bio');
		expect(clan.partialProfileIds).toBeUndefined();

		getClanUserById.mockClear();
		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-partial' }) as never);
		expect(getClanUserById).not.toHaveBeenCalled();
	});

	it('clears partialProfileIds on fetchMoreUsersClan and remove', () => {
		let state: UsersClanState = {
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.getInitialState(),
					page: 1,
					totalCount: 150,
					hasMore: true
				}
			}
		};

		state = usersClanReducer(
			state,
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [
					{ id: 'u-p1', username: 'p1', display_name: 'P1', clan_nick: 'P1' },
					{ id: 'u-p2', username: 'p2', display_name: 'P2', clan_nick: 'P2' }
				]
			})
		);
		expect(state.byClans[CLAN].partialProfileIds).toEqual({ 'u-p1': true, 'u-p2': true });

		state = usersClanReducer(
			state,
			fetchMoreUsersClan.fulfilled(
				{
					clanId: CLAN,
					users: [makeMemberEntity('u-p1')],
					page: 2,
					totalCount: 150,
					hasMore: true,
					reconciled: false
				},
				'req-more',
				{ clanId: CLAN }
			)
		);
		expect(state.byClans[CLAN].partialProfileIds).toEqual({ 'u-p2': true });

		state = usersClanReducer(state, usersClanActions.remove({ clanId: CLAN, userId: 'u-p2' }));
		expect(state.byClans[CLAN].partialProfileIds).toBeUndefined();
	});

	it('removes partial entry from entities on fetchClanUserById notFound while preserving complete entities', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-complete')]),
					page: 1,
					totalCount: 150,
					hasMore: true
				}
			}
		});

		store.dispatch(
			usersClanActions.upsertMentionUsers({
				clanId: CLAN,
				users: [{ id: 'u-left', username: 'left_u', display_name: 'Left User' }]
			})
		);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.entities['u-left']).toBeDefined();

		const getClanUserById = jest.fn().mockResolvedValue({ clan_users: [] });
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't-not-found' } } as never);

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-left' }) as never);
		const clanAfterPartialNotFound = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(clanAfterPartialNotFound.entities.entities['u-left']).toBeUndefined();
		expect(clanAfterPartialNotFound.partialProfileIds).toBeUndefined();
		expect(clanAfterPartialNotFound.profileNotFound?.['u-left']).toEqual(expect.any(Number));

		await store.dispatch(fetchClanUserById({ clanId: CLAN, userId: 'u-complete', force: true }) as never);
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN].entities.entities['u-complete']).toBeDefined();
	});

	it('ignores partial entries in selectClanMemberInLoadedClans and prioritizes partial clans in fetchClanMemberAcrossClans', async () => {
		const store = configureStore({
			reducer: {
				[USERS_CLANS_FEATURE_KEY]: usersClanReducer,
				clans: () => ({
					currentClanId: 'clan-other',
					ids: ['clan-other', 'clan-1', 'clan-partial']
				})
			},
			preloadedState: {
				[USERS_CLANS_FEATURE_KEY]: {
					...initialUsersClanState,
					byClans: {
						'clan-other': {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-other')]),
							hasMore: false,
							rosterCapped: false,
							page: 1,
							totalCount: 1
						},
						'clan-1': {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-1')]),
							hasMore: true,
							rosterCapped: true,
							page: 1,
							totalCount: 200
						},
						'clan-partial': {
							entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-target')]),
							partialProfileIds: { 'u-target': true },
							hasMore: false,
							rosterCapped: false,
							page: 1,
							totalCount: 1
						}
					}
				}
			}
		});

		expect(selectClanMemberInLoadedClans(store.getState() as unknown as RootState, 'u-target')).toBeUndefined();

		const completeOtherClanState = {
			...store.getState(),
			[USERS_CLANS_FEATURE_KEY]: {
				...store.getState()[USERS_CLANS_FEATURE_KEY],
				byClans: {
					...store.getState()[USERS_CLANS_FEATURE_KEY].byClans,
					'clan-1': {
						...store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-1'],
						entities: UsersClanAdapter.upsertOne(store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-1'].entities, {
							...makeMemberEntity('u-target'),
							clan_id: CLAN
						})
					}
				}
			}
		} as unknown as RootState;
		expect(selectClanMemberInLoadedClans(completeOtherClanState, 'u-target')?.clan_id).toBe(CLAN);

		const getClanUserById = jest.fn(async (_s: unknown, clanId: string, userId: string) => {
			if (clanId === 'clan-partial' && userId === 'u-target') {
				return {
					clan_id: 'clan-partial',
					clan_users: [
						{
							clan_id: 'clan-partial',
							clan_nick: 'Target Full',
							user: { id: 'u-target', username: 'target', display_name: 'Target Full', about_me: 'dm bio' }
						}
					]
				};
			}
			return { clan_users: [] };
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't-across' } } as never);

		await store.dispatch(fetchClanMemberAcrossClans({ userId: 'u-target' }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(getClanUserById).toHaveBeenCalledWith(expect.anything(), 'clan-partial', 'u-target');
		expect(store.getState()[USERS_CLANS_FEATURE_KEY].byClans['clan-partial'].partialProfileIds).toBeUndefined();
		expect(selectClanMemberInLoadedClans(store.getState() as unknown as RootState, 'u-target')?.user?.about_me).toBe('dm bio');
	});

	it('still fetches partialProfileIds entries via fetchMissingClanMembers even when roster is not capped', async () => {
		const store = makeStore({
			...initialUsersClanState,
			byClans: {
				[CLAN]: {
					entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), [makeMemberEntity('u-partial-full-roster')]),
					partialProfileIds: { 'u-partial-full-roster': true },
					hasMore: false,
					rosterCapped: false,
					page: 1,
					totalCount: 1
				}
			}
		});

		const getClanUserById = jest.fn().mockResolvedValue({
			clan_id: CLAN,
			clan_users: [
				{
					clan_id: CLAN,
					user: {
						id: 'u-partial-full-roster',
						username: 'hydrated',
						display_name: 'Hydrated',
						create_time_seconds: 1700000000,
						join_time_seconds: 1700001000
					}
				}
			]
		});
		jest.mocked(ensureSession).mockResolvedValue({ client: { getClanUserById }, session: { token: 't-missing' } } as never);

		await store.dispatch(fetchMissingClanMembers({ clanId: CLAN, userIds: ['u-partial-full-roster', 'u-absent'] }) as never);
		expect(getClanUserById).toHaveBeenCalledTimes(1);
		expect(getClanUserById).toHaveBeenCalledWith(expect.anything(), CLAN, 'u-partial-full-roster');

		const clan = store.getState()[USERS_CLANS_FEATURE_KEY].byClans[CLAN];
		expect(clan.partialProfileIds).toBeUndefined();
		expect(clan.entities.entities['u-partial-full-roster']?.user?.join_time_seconds).toBe(1700001000);
		expect(clan.profileNotFound?.['u-absent']).toEqual(expect.any(Number));
	});
});
