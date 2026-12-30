import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ACCOUNT_FEATURE_KEY, accountActions, accountReducer, selectProfileBannerByUserId } from '../account/account.slice';
import type * as DecorationsSliceModule from '../decorations/decorations.slice';
import {
	DECORATIONS_FEATURE_KEY,
	NAME_BADGE_PRO,
	decorationsActions,
	decorationsReducer,
	reconcileRehydratedDecorations
} from '../decorations/decorations.slice';
import { ensureSession, ensureSocket, fetchDataWithSocketFallback } from '../helpers';
import {
	USERS_CLANS_FEATURE_KEY,
	buildPeerClanProfileUpdate,
	fetchClanMembersWithStatus,
	fetchUsersClan,
	initClanMembersAction,
	selectIsProUser,
	selectNameBadge,
	selectProUserIdSet,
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
	...jest.requireActual<typeof DecorationsSliceModule>('../decorations/decorations.slice'),
	fetchClanUserDecorations: jest.fn((clanId: string) => ({ type: 'decorations/fetchClanUserDecorations', payload: clanId }))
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

const ME = 'user-me-1';
const CLAN_1 = 'clan-1';
const CLAN_2 = 'clan-2';
const PEER_PRO = 'user-peer-pro';
const PEER_FREE = 'user-peer-free';

const makeRootState = ({
	accountProfile,
	clan1Users = [],
	clan2Users = [],
	currentClanId = CLAN_1
}: {
	accountProfile?: Record<string, unknown> | null;
	clan1Users?: Record<string, unknown>[];
	clan2Users?: Record<string, unknown>[];
	currentClanId?: string;
}) => {
	let accountState = accountReducer(undefined, { type: 'init' });
	if (accountProfile !== undefined) {
		accountState = { ...accountState, userProfile: accountProfile as never };
	}

	let usersClanState = usersClanReducer(undefined, { type: 'init' });
	if (clan1Users.length) {
		usersClanState = usersClanReducer(usersClanState, usersClanActions.upsertMany({ clanId: CLAN_1, users: clan1Users as never }));
	}
	if (clan2Users.length) {
		usersClanState = usersClanReducer(usersClanState, usersClanActions.upsertMany({ clanId: CLAN_2, users: clan2Users as never }));
	}

	return {
		[ACCOUNT_FEATURE_KEY]: accountState,
		[USERS_CLANS_FEATURE_KEY]: usersClanState,
		clans: { currentClanId }
	};
};

describe('profile banners on clan roster refresh', () => {
	const member = (banner: string) => ({ id: PEER_PRO, user: { id: PEER_PRO, banner } });
	const socketUpdate = accountActions.profileBannerUpdated({ userId: PEER_PRO, banner: 'socket.png' });
	const bannerFor = (usersClan: ReturnType<typeof usersClanReducer>) =>
		selectProfileBannerByUserId({ ...makeRootState({}), usersClan } as never, PEER_PRO, member('stale.png').user);

	it('keeps the live banner in a cached clan after loading another clan with the same member', () => {
		let state = usersClanReducer(undefined, initClanMembersAction({ clanId: CLAN_1, users: [member('old.png')] }));
		state = usersClanReducer(state, socketUpdate);
		state = usersClanReducer(state, initClanMembersAction({ clanId: CLAN_2, users: [member('socket.png')] }));

		expect(bannerFor(state)).toBe('socket.png');
	});

	it('updates every loaded clan and ignores empty banners from unrelated profile events', () => {
		const { usersClan } = makeRootState({ clan1Users: [member('old.png')], clan2Users: [member('old.png')] });
		const updated = usersClanReducer(usersClan, socketUpdate);

		for (const clanId of [CLAN_1, CLAN_2]) {
			expect(updated.byClans[clanId].entities.entities[PEER_PRO].user?.banner).toBe('socket.png');
		}
		expect(usersClanReducer(updated, accountActions.profileBannerUpdated({ userId: PEER_PRO, banner: '' }))).toBe(updated);
	});

	it.each(['new.png', ''])('uses the refetched banner "%s" and keeps updates for members outside the response', (banner) => {
		let state = usersClanReducer(undefined, socketUpdate);
		state = usersClanReducer(state, accountActions.profileBannerUpdated({ userId: PEER_FREE, banner: 'other.png' }));
		expect(bannerFor(state)).toBe('socket.png');
		const roster = { clanId: CLAN_1, users: [member(banner)] as never };
		state = usersClanReducer(state, fetchUsersClan.fulfilled({ ...roster, fromCache: true }, 'cached', { clanId: CLAN_1 }));
		expect(bannerFor(state)).toBe('socket.png');
		state = usersClanReducer(state, fetchUsersClan.fulfilled({ ...roster, fromCache: false }, 'fresh', { clanId: CLAN_1 }));
		expect(bannerFor(state)).toBe(banner);
		expect(state.profileBanners).toEqual({ [PEER_FREE]: 'other.png' });
	});

	it('clears a socket override when opening a freshly loaded roster and accepts subsequent events', () => {
		let state = usersClanReducer(undefined, socketUpdate);
		state = usersClanReducer(state, initClanMembersAction({ clanId: CLAN_1, users: [member('')] as never, skipCacheStamp: true }));
		expect(bannerFor(state)).toBe('');
		expect(bannerFor(usersClanReducer(state, socketUpdate))).toBe('socket.png');
	});
});

describe('selectIsProUser and pro_plan preservation', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('returns true for the signed-in account when Account.pro_plan is true', () => {
		const state = makeRootState({
			accountProfile: { pro_plan: true, user: { id: ME, username: 'me' } }
		});
		expect(selectIsProUser(state, ME)).toBe(true);
	});

	it('returns true for the signed-in account when Account.user.pro_plan is true', () => {
		const state = makeRootState({
			accountProfile: { user: { id: ME, username: 'me', pro_plan: true } }
		});
		expect(selectIsProUser(state, ME)).toBe(true);
	});

	it('returns false for the signed-in account when pro_plan is false even if clan member has true', () => {
		const state = makeRootState({
			accountProfile: { pro_plan: false, user: { id: ME, username: 'me', pro_plan: false } },
			clan1Users: [{ id: ME, user: { id: ME, username: 'me', pro_plan: true } }]
		});
		expect(selectIsProUser(state, ME)).toBe(false);
	});

	it('reads pro_plan from clan members in the current clan and across clans in DM view', () => {
		const clanState = makeRootState({
			accountProfile: { user: { id: ME } },
			clan1Users: [
				{ id: PEER_PRO, user: { id: PEER_PRO, pro_plan: true } },
				{ id: PEER_FREE, user: { id: PEER_FREE, pro_plan: false } }
			],
			clan2Users: [{ id: 'other-pro', user: { id: 'other-pro', pro_plan: true } }],
			currentClanId: CLAN_1
		});
		expect(selectIsProUser(clanState, PEER_PRO)).toBe(true);
		expect(selectIsProUser(clanState, PEER_FREE)).toBe(false);
		expect(selectIsProUser(clanState, 'unknown-user')).toBe(false);
		expect(selectIsProUser(clanState, '')).toBe(false);

		const dmState = { ...clanState, clans: { currentClanId: '0' } };
		expect(selectIsProUser(dmState, PEER_PRO)).toBe(true);
		expect(selectIsProUser(dmState, 'other-pro')).toBe(true);
		expect(selectIsProUser(dmState, PEER_FREE)).toBe(false);
	});

	it('keeps pro_plan across clan member profile updates and upserts lacking pro_plan', () => {
		let usersClanState = usersClanReducer(undefined, { type: 'init' });
		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.upsertMany({
				clanId: CLAN_1,
				users: [{ id: PEER_PRO, user: { id: PEER_PRO, display_name: 'Old', pro_plan: true } }] as never
			})
		);

		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.updateUserProfileAcrossClans({
				userId: PEER_PRO,
				display_name: 'New Name',
				avatar: 'https://cdn/new.png',
				about_me: 'Updated bio'
			})
		);
		let member = usersClanState.byClans[CLAN_1].entities.entities[PEER_PRO] as { user?: { pro_plan?: boolean; display_name?: string } };
		expect(member.user?.display_name).toBe('New Name');
		expect(member.user?.pro_plan).toBe(true);

		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.updateUserDisplayName({
				clanId: CLAN_1,
				userId: PEER_PRO,
				displayName: 'Clan Name',
				avatarUrl: 'https://cdn/avt.png'
			})
		);
		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.updateUserStatus({
				userId: PEER_PRO,
				user_status: 'Busy'
			})
		);
		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.upsertMany({
				clanId: CLAN_1,
				users: [{ id: PEER_PRO, user: { id: PEER_PRO, display_name: 'From GetUsers' } }] as never
			})
		);

		member = usersClanState.byClans[CLAN_1].entities.entities[PEER_PRO] as { user?: { pro_plan?: boolean; display_name?: string } };
		expect(member.user?.display_name).toBe('From GetUsers');
		expect(member.user?.pro_plan).toBe(true);

		const state = {
			[ACCOUNT_FEATURE_KEY]: accountReducer(undefined, { type: 'init' }),
			[USERS_CLANS_FEATURE_KEY]: usersClanState,
			clans: { currentClanId: CLAN_1 }
		};
		expect(selectIsProUser(state, PEER_PRO)).toBe(true);
	});

	it('keeps pro_plan when accountActions.setUpdateAccount applies partial updates', () => {
		let accountState = accountReducer(undefined, { type: 'init' });
		accountState = {
			...accountState,
			userProfile: {
				pro_plan: true,
				user: { id: ME, display_name: 'Me', pro_plan: true }
			} as never
		};

		accountState = accountReducer(accountState, accountActions.setUpdateAccount({ encrypt_private_key: 'key-1' } as never));
		accountState = accountReducer(
			accountState,
			accountActions.setUpdateAccount({
				pro_plan: undefined,
				user: { display_name: 'Me Updated', pro_plan: undefined }
			} as never)
		);

		const profile = accountState.userProfile as { pro_plan?: boolean; user?: { pro_plan?: boolean; display_name?: string } };
		expect(profile.user?.display_name).toBe('Me Updated');
		expect(profile.pro_plan).toBe(true);
		expect(profile.user?.pro_plan).toBe(true);

		const state = {
			[ACCOUNT_FEATURE_KEY]: accountState,
			[USERS_CLANS_FEATURE_KEY]: usersClanReducer(undefined, { type: 'init' }),
			clans: { currentClanId: CLAN_1 }
		};
		expect(selectIsProUser(state, ME)).toBe(true);
	});

	it('memoizes selectProUserIdSet on byClans across clan switches and updates on member pro changes', () => {
		const state = makeRootState({
			accountProfile: { user: { id: ME } },
			clan1Users: [
				{ id: PEER_PRO, user: { id: PEER_PRO, pro_plan: true } },
				{ id: PEER_FREE, user: { id: PEER_FREE, pro_plan: false } }
			],
			clan2Users: [{ id: 'other-pro', user: { id: 'other-pro', pro_plan: true } }],
			currentClanId: CLAN_1
		});

		const firstSet = selectProUserIdSet(state);
		expect(firstSet.has(PEER_PRO)).toBe(true);
		expect(firstSet.has('other-pro')).toBe(true);
		expect(firstSet.has(PEER_FREE)).toBe(false);

		const sameByClansState = { ...state, clans: { currentClanId: '0' } };
		expect(selectProUserIdSet(sameByClansState)).toBe(firstSet);

		const updatedUsersClan = usersClanReducer(
			state[USERS_CLANS_FEATURE_KEY],
			usersClanActions.upsertMany({
				clanId: CLAN_2,
				users: [{ id: 'new-pro', user: { id: 'new-pro', pro_plan: true } }] as never
			})
		);
		const updatedSet = selectProUserIdSet({ ...state, [USERS_CLANS_FEATURE_KEY]: updatedUsersClan });
		expect(updatedSet).not.toBe(firstSet);
		expect(updatedSet.has('new-pro')).toBe(true);
		expect(updatedSet.has(PEER_PRO)).toBe(true);
	});
	it('returns true for a non-clan user when decoration pro is true alone and preserves own account precedence', () => {
		const decorations = {
			...decorationsReducer(undefined, { type: 'init' }),
			pro: {
				'dm-only-pro': true,
				[ME]: true,
				[PEER_FREE]: false
			}
		};
		const state = {
			...makeRootState({
				accountProfile: { pro_plan: false, user: { id: ME, pro_plan: false } },
				clan1Users: [{ id: PEER_FREE, user: { id: PEER_FREE, pro_plan: true } }]
			}),
			[DECORATIONS_FEATURE_KEY]: decorations
		};
		expect(selectIsProUser(state, 'dm-only-pro')).toBe(true);
		expect(selectIsProUser(state, ME)).toBe(false);
		expect(selectIsProUser(state, PEER_FREE)).toBe(true);
		expect(selectIsProUser({ [DECORATIONS_FEATURE_KEY]: decorations }, 'dm-only-pro')).toBe(true);
		expect(selectIsProUser({ [DECORATIONS_FEATURE_KEY]: decorations }, 'unknown')).toBe(false);
	});

	it('decides the one badge next to a name: the clan badge, else PRO when it is shown, else nothing', () => {
		const decorations = {
			...decorationsReducer(undefined, { type: 'init' }),
			pro: { 'dm-pro-hidden': true, 'dm-pro-shown': true, both: true },
			showProBadge: { [ME]: false, 'dm-pro-hidden': false, 'dm-pro-shown': true, [PEER_FREE]: true, both: true },
			messageClanBadge: { [ME]: '', [PEER_PRO]: '7:71', free: '7:72', both: '7:71', broken: 'x' }
		};
		const state = {
			...makeRootState({
				accountProfile: { pro_plan: true, user: { id: ME, pro_plan: true } },
				clan1Users: [
					{ id: PEER_PRO, user: { id: PEER_PRO, pro_plan: true } },
					{ id: PEER_FREE, user: { id: PEER_FREE, pro_plan: false } }
				]
			}),
			[DECORATIONS_FEATURE_KEY]: decorations
		};

		expect(selectIsProUser(state, ME)).toBe(true);
		expect(selectNameBadge(state, ME)).toBe('');
		expect(selectIsProUser(state, PEER_PRO)).toBe(true);
		expect(selectNameBadge(state, PEER_PRO)).toBe('7:71');
		expect(selectIsProUser(state, 'dm-pro-hidden')).toBe(true);
		expect(selectNameBadge(state, 'dm-pro-hidden')).toBe('');
		expect(selectNameBadge(state, 'dm-pro-shown')).toBe(NAME_BADGE_PRO);
		expect(selectNameBadge(state, PEER_FREE)).toBe('');
		expect(selectNameBadge(state, 'free')).toBe('7:72');
		expect(selectNameBadge(state, 'both')).toBe('7:71');
		expect(selectNameBadge(state, 'broken')).toBe('');
		expect(selectNameBadge(state, '')).toBe('');
	});

	it('keeps a clan badge exclusive over PRO on rehydrate and shows no badge after leaving the clan', () => {
		const now = Date.now();
		const mixedPersisted = reconcileRehydratedDecorations(
			{
				frames: { both: 4, 'pro-only': 2 },
				pro: { both: true, 'pro-only': true },
				showProBadge: { both: true, 'pro-only': true },
				messageClanBadge: { both: '7:71', 'pro-only': '' },
				profileClanBadges: { both: ['7:71'], 'pro-only': ['7:71'] },
				fetchedAt: { both: now, 'pro-only': now }
			},
			decorationsReducer(undefined, { type: 'init' }),
			decorationsReducer(undefined, { type: 'init' })
		);
		expect(mixedPersisted.showProBadge.both).toBe(false);

		const makeState = (decorations: typeof mixedPersisted) => ({
			...makeRootState({
				clan1Users: [
					{ id: 'both', user: { id: 'both', pro_plan: true } },
					{ id: 'pro-only', user: { id: 'pro-only', pro_plan: true } }
				]
			}),
			[DECORATIONS_FEATURE_KEY]: decorations
		});

		expect(selectNameBadge(makeState(mixedPersisted), 'both')).toBe('7:71');

		const rawMixed = {
			...decorationsReducer(undefined, { type: 'init' }),
			pro: { both: true, 'pro-only': true },
			showProBadge: { both: true, 'pro-only': true },
			messageClanBadge: { both: '7:71', 'pro-only': '' },
			profileClanBadges: { both: ['7:71'], 'pro-only': ['7:71'] }
		};
		const afterLeave = decorationsReducer(rawMixed, decorationsActions.removeClanBadgesForUsers({ clanId: '7', userIds: ['both', 'pro-only'] }));
		expect(selectNameBadge(makeState(afterLeave), 'both')).toBe('');
		expect(selectNameBadge(makeState(afterLeave), 'pro-only')).toBe(NAME_BADGE_PRO);
	});
});

describe('peer profile bio preservation and clan decoration fetch', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('keeps stored about_me when peer UserProfileUpdatedEvent omits or blanks about_me', () => {
		let usersClanState = usersClanReducer(undefined, { type: 'init' });
		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.upsertMany({
				clanId: CLAN_1,
				users: [{ id: PEER_PRO, user: { id: PEER_PRO, about_me: 'Keep my bio' } }] as never
			})
		);

		const payload = buildPeerClanProfileUpdate({
			user_id: PEER_PRO,
			avatar: '',
			display_name: 'Alice',
			about_me: ''
		});
		expect(payload).toEqual({ userId: PEER_PRO, display_name: 'Alice' });

		usersClanState = usersClanReducer(usersClanState, usersClanActions.updateUserProfileAcrossClans(payload));
		const clan1User = usersClanState.byClans[CLAN_1].entities.entities[PEER_PRO]?.user as { about_me?: string; display_name?: string };
		expect(clan1User?.about_me).toBe('Keep my bio');
		expect(clan1User?.display_name).toBe('Alice');
	});

	it('skips updateOne in updateUserProfileAcrossClans when all provided fields match stored values', () => {
		let usersClanState = usersClanReducer(undefined, { type: 'init' });
		usersClanState = usersClanReducer(
			usersClanState,
			usersClanActions.upsertMany({
				clanId: CLAN_1,
				users: [
					{
						id: PEER_PRO,
						user: {
							id: PEER_PRO,
							avatar_url: 'https://cdn/a.png',
							display_name: 'Alice',
							about_me: 'Bio'
						}
					}
				] as never
			})
		);

		const afterEcho = usersClanReducer(
			usersClanState,
			usersClanActions.updateUserProfileAcrossClans({
				userId: PEER_PRO,
				avatar: 'https://cdn/a.png',
				display_name: 'Alice',
				about_me: 'Bio'
			})
		);
		expect(afterEcho).toBe(usersClanState);
	});

	it('dispatches fetchClanUserDecorations after fetchUsersClan loads', async () => {
		jest.mocked(ensureSession).mockResolvedValueOnce({
			client: { listClanUsers: jest.fn() },
			session: { token: 't' }
		} as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: [{ user: { id: PEER_PRO, pro_plan: true } }, { user: { id: PEER_FREE, pro_plan: false } }]
		} as never);

		const dispatched: unknown[] = [];
		const dispatch = jest.fn((action: unknown) => {
			dispatched.push(action);
			return action;
		});
		const getState = () => ({ [USERS_CLANS_FEATURE_KEY]: usersClanReducer(undefined, { type: 'init' }) });

		await fetchUsersClan({ clanId: CLAN_1, noCache: true })(dispatch as never, getState, undefined);
		expect(dispatched).toContainEqual({
			type: 'decorations/fetchClanUserDecorations',
			payload: {
				clanId: CLAN_1,
				members: expect.arrayContaining([expect.objectContaining({ user: expect.objectContaining({ id: PEER_PRO, pro_plan: true }) })])
			}
		});
	});

	it('dispatches fetchClanUserDecorations after fetchClanMembersWithStatus loads and skips on member fetch error', async () => {
		const listClanUsersStatus = jest.fn().mockResolvedValue({ clan_user_statuses: [{ user_id: PEER_PRO, user_status: 'Busy' }] });
		jest.mocked(ensureSocket).mockResolvedValue({
			client: {
				listClanUsersStatus
			},
			session: { token: 't' }
		} as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: [{ user: { id: PEER_PRO, pro_plan: true } }]
		} as never);

		const dispatched: unknown[] = [];
		const dispatch = jest.fn((action: unknown) => {
			dispatched.push(action);
			return action;
		});
		const getState = () => ({ [USERS_CLANS_FEATURE_KEY]: usersClanReducer(undefined, { type: 'init' }) });

		await fetchClanMembersWithStatus({ clanId: CLAN_1 })(dispatch as never, getState, undefined);
		expect(listClanUsersStatus).toHaveBeenCalledWith({ token: 't' }, CLAN_1);
		expect(dispatched).toContainEqual({
			type: 'status/upsertCustomStatuses',
			payload: [{ user_id: PEER_PRO, user_status: 'Busy' }]
		});
		expect(dispatched).toContainEqual({ type: 'decorations/fetchClanUserDecorations', payload: CLAN_1 });

		dispatched.length = 0;
		jest.mocked(fetchDataWithSocketFallback).mockRejectedValueOnce(new Error('network'));
		await fetchClanMembersWithStatus({ clanId: CLAN_2 })(dispatch as never, getState, undefined);
		expect(dispatched.some((a) => (a as { type?: string }).type === 'decorations/fetchClanUserDecorations')).toBe(false);
	});
});
