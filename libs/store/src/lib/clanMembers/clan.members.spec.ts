import { describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { ensureSession, ensureSocket, fetchDataWithSocketFallback } from '../helpers';
import type { RootState } from '../store';
import type { UsersClanState } from './clan.members';
import {
	USERS_CLANS_FEATURE_KEY,
	UsersClanAdapter,
	fetchClanMembersWithStatus,
	fetchMoreUsersClan,
	fetchUsersClan,
	initialUsersClanState,
	reconcileClanMembersAfterReconnect,
	selectClanMembersHasMore,
	selectClanMembersLoadedPage,
	selectClanMembersPaginationLoading,
	selectClanMembersTotalCount,
	selectClanOverPageSize,
	selectClanRosterCapped,
	selectInviteProfile,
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

	it('takes the clan name when the friend request hides who the person is', () => {
		const hidden = { ...state, friends: { entities: { '42': { user: { id: '42', username: '', display_name: 'Hidden user' } } } } } as RootState;
		expect(selectInviteProfile(hidden, 'alice', '42')).toEqual(user);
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
});
