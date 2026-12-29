import { captureSentryError } from '@mezon/logger';
import type { LoadingStatus, UsersClanEntity } from '@mezon/utils';
import { EUserStatus } from '@mezon/utils';
import type { EntityState, PayloadAction, Update } from '@reduxjs/toolkit';
import { createAction, createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiMentionUser, ChannelUserListChannelUser, ClanUserListClanUser } from 'mezon-js';
import { batch } from 'react-redux';
import { ACCOUNT_FEATURE_KEY, selectAllAccount, selectCurrentUserId, type AccountState } from '../account/account.slice';
import { profileBannerUpdated } from '../account/profileBanner.actions';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import {
	NAME_BADGE_PRO,
	fetchClanUserDecorations,
	selectUserDecorationMessageClanBadge,
	selectUserDecorationPro,
	selectUserDecorationShowProBadge,
	type DECORATIONS_FEATURE_KEY,
	type DecorationsState
} from '../decorations/decorations.slice';
import { selectStatusEntities, statusActions } from '../direct/status.slice';
import type { MezonValueContext } from '../helpers';
import { ensureSession, ensureSocket, fetchDataWithSocketFallback, getMezonCtx } from '../helpers';
import type { RootState } from '../store';
export const USERS_CLANS_FEATURE_KEY = 'usersClan';

// ListClanUsers stops at this many members, newest joiners first: a clan that fills it has members the store never sees.
type WithProPlan = { pro_plan?: boolean };
const readProPlan = (value: unknown): boolean | undefined => (value as WithProPlan | null | undefined)?.pro_plan;

export type PeerProfileUpdatePayload = {
	userId: string;
	avatar?: string;
	display_name?: string;
	about_me?: string;
};

export const buildPeerClanProfileUpdate = (event: {
	user_id: string;
	avatar?: string;
	display_name?: string;
	about_me?: string;
}): PeerProfileUpdatePayload => ({
	userId: event.user_id,
	...(event.avatar ? { avatar: event.avatar } : {}),
	...(event.display_name ? { display_name: event.display_name } : {}),
	...(event.about_me ? { about_me: event.about_me } : {})
});

export const CLAN_USERS_PAGE_SIZE = 100;
export const CLAN_USERS_LIST_LIMIT = CLAN_USERS_PAGE_SIZE;
export const CLAN_PROFILE_CACHE_MAX = 500;
export const CLAN_PROFILE_LOOKUP_MAX = 100;
export const CLAN_PROFILE_NOT_FOUND_TTL_MS = 2 * 60 * 1000;
const CLAN_PROFILE_LOOKUP_CONCURRENCY = 4;
const MAX_ACROSS_CLAN_LOOKUPS = 10;

type BanEntry = { banner_id?: string; ban_time?: number };
type ClanBanMap = Record<string, Record<string, BanEntry>>;

type ClanRoster = {
	users: UsersClanEntity[];
	clanId: string;
	skipCacheStamp?: boolean;
	page?: number;
	totalCount?: number;
	hasMore?: boolean;
	staleForReconnect?: boolean;
	clearReconnectTargetPages?: boolean;
};

type ClanRosterPage = {
	users: UsersClanEntity[];
	clanId: string;
	page: number;
	totalCount: number;
	hasMore: boolean;
	expectedGen?: number;
	reconciled?: boolean;
};

export const initClanMembersAction = createAction<ClanRoster>('UsersClan/initClanMembers');

/*
 * Update these interfaces according to your requirements.
 */

export const mapUsersClanToEntity = (UsersClanRes: ClanUserListClanUser) => {
	const id = (UsersClanRes as unknown as any)?.user.id;
	return { ...UsersClanRes, id };
};

export interface UsersClanState {
	profileBanners: Record<string, string>;
	byClans: Record<
		string,
		{
			entities: EntityState<UsersClanEntity, string>;
			cache?: CacheMetadata;
			// The last ListClanUsers answer still has remaining pages, so `entities` is only part of the clan.
			rosterCapped?: boolean;
			page?: number;
			scrolledPage?: number;
			totalCount?: number;
			hasMore?: boolean;
			paginationLoading?: boolean;
			paginationError?: boolean;
			fetchGeneration?: number;
			staleForReconnect?: boolean;
			reconciling?: boolean;
			reconnectTargetPages?: number;
			removedUserIds?: Record<string, true>;
			profileCache?: Record<string, UsersClanEntity>;
			profileCacheOrder?: string[];
			profileNotFound?: Record<string, number>;
			profileCacheEpoch?: number;
			partialProfileIds?: Record<string, true>;
			bansByUserId?: ClanBanMap;
		}
	>;
	loadingStatus: LoadingStatus;
	error?: string | null;
	reconnectEpoch?: number;
}

export const UsersClanAdapter = createEntityAdapter<UsersClanEntity>();

type UsersClanPayload = {
	clanId: string;
};

const selectCachedMembersByClan = createSelector(
	[(state: RootState, clanId: string) => state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.entities],
	(entitiesState) => {
		return entitiesState ? UsersClanAdapter.getSelectors().selectAll(entitiesState) : [];
	}
);

const getCurrentSelfUserId = (state: RootState, ensuredMezon: MezonValueContext): string => {
	const fromAccount = state?.account?.userProfile?.user?.id;
	if (fromAccount) return fromAccount;
	const fromAuth = state?.auth?.session?.user_id;
	if (fromAuth) return fromAuth;
	return (ensuredMezon.session as { user_id?: string } | undefined)?.user_id || '';
};

const collectRoleIdsFromClanStore = (state: RootState, clanId: string, userId: string): string[] => {
	const clanRoles = state?.rolesclan?.byClans?.[clanId]?.roles;
	if (!clanRoles) return [];
	const roleIds: string[] = [];
	for (const role of Object.values(clanRoles)) {
		if (role?.id && role.role_user_list?.role_users?.some((user) => user?.id === userId)) {
			roleIds.push(role.id);
		}
	}
	return roleIds;
};

const loadSelfClanMemberIfMissing = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	users: UsersClanEntity[],
	hasMore: boolean
): Promise<UsersClanEntity[]> => {
	if (!clanId || clanId === '0' || !hasMore) return users;
	const state = getState();
	const myUserId = getCurrentSelfUserId(state, ensuredMezon);
	if (!myUserId || users.some((user) => user?.id === myUserId)) return users;

	const [profileResult, rolesResult] = await Promise.allSettled([
		typeof ensuredMezon.client?.getUserProfileOnClan === 'function'
			? ensuredMezon.client.getUserProfileOnClan(ensuredMezon.session, clanId)
			: Promise.resolve(undefined),
		typeof ensuredMezon.client?.GetRoleOfUserInTheClan === 'function'
			? ensuredMezon.client.GetRoleOfUserInTheClan(ensuredMezon.session, clanId)
			: Promise.resolve(undefined)
	]);

	const latestState = getState();
	const clanProfile = profileResult.status === 'fulfilled' ? profileResult.value : undefined;
	const accountUser = latestState?.account?.userProfile?.user;
	const existingSelf = latestState?.[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId]?.entities?.entities?.[myUserId];
	const cachedClanProfile = latestState?.userClanProfile?.entities?.[`${clanId}${myUserId}`];

	let roleIds: string[];
	if (rolesResult.status === 'fulfilled' && rolesResult.value !== undefined) {
		roleIds = (rolesResult.value.roles || []).map((role) => role.id).filter((id): id is string => Boolean(id));
	} else {
		const storeRoleIds = collectRoleIdsFromClanStore(latestState, clanId, myUserId);
		roleIds = storeRoleIds.length > 0 ? storeRoleIds : (existingSelf?.role_id ?? []);
	}

	const selfEntity: UsersClanEntity = {
		id: myUserId,
		clan_id: clanId,
		clan_nick: clanProfile?.nick_name || cachedClanProfile?.nick_name || existingSelf?.clan_nick || '',
		clan_avatar: clanProfile?.avatar || cachedClanProfile?.avatar || existingSelf?.clan_avatar || '',
		role_id: roleIds,
		...(existingSelf?.ban_list ? { ban_list: existingSelf.ban_list } : {}),
		user: {
			...existingSelf?.user,
			...accountUser,
			id: myUserId,
			...(clanProfile?.about ? { about_me: clanProfile.about } : {})
		}
	};

	return [...users, selfEntity];
};

export const fetchUsersClanCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	noCache = false,
	includeSelf = true
) => {
	const currentState = getState();
	const clanData = currentState[USERS_CLANS_FEATURE_KEY].byClans[clanId];

	const apiKey = createApiKey('fetchUsersClan', clanId, ensuredMezon.session?.token || '');
	const shouldForceCall = shouldForceApiCall(apiKey, clanData?.cache, noCache);

	if (!shouldForceCall) {
		const cachedUsers = selectCachedMembersByClan(currentState, clanId);
		return {
			users: cachedUsers,
			fromCache: true,
			page: clanData?.page ?? 1,
			totalCount: Math.max(clanData?.totalCount ?? 0, cachedUsers.length),
			hasMore: Boolean(clanData?.hasMore ?? clanData?.rosterCapped)
		};
	}

	const response = await fetchDataWithSocketFallback(
		ensuredMezon,
		{
			api_name: 'ListClanUsers',
			list_clan_user_req: {
				clan_id: clanId,
				page: 1,
				limit: CLAN_USERS_PAGE_SIZE
			}
		},
		(session) => ensuredMezon.client.listClanUsers(session, clanId, CLAN_USERS_PAGE_SIZE, 1),
		'clan_user_list'
	);

	const rawUsers = response?.clan_users?.map(mapUsersClanToEntity) || [];
	const hasMore = Boolean(response?.has_more && rawUsers.length > 0);
	const users = includeSelf ? await loadSelfClanMemberIfMissing(getState, ensuredMezon, clanId, rawUsers, hasMore) : rawUsers;
	const totalCount = Math.max(response?.total_count ?? 0, users.length);

	markApiFirstCalled(apiKey);

	return {
		users,
		fromCache: false,
		page: 1,
		totalCount,
		hasMore
	};
};

type FetchUsersClanPayload = UsersClanPayload & {
	noCache?: boolean;
};

type ReconcileClanMembersPayload = UsersClanPayload & {
	targetPages?: number;
};

export const reconcileClanMembersAfterReconnect = createAsyncThunk(
	'UsersClan/reconcileClanMembersAfterReconnect',
	async ({ clanId, targetPages: requestedTargetPages }: ReconcileClanMembersPayload, thunkAPI) => {
		try {
			const getState = thunkAPI.getState as () => RootState;
			const usersClanState = getState()[USERS_CLANS_FEATURE_KEY];
			const clanData = usersClanState.byClans[clanId];
			const targetPages = Math.max(requestedTargetPages ?? 1, getClanReconnectPages(clanData), 1);
			const expectedGen = clanData?.fetchGeneration ?? 0;
			const reconnectEpoch = usersClanState.reconnectEpoch ?? 0;
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const accumulated: UsersClanEntity[] = [];
			const seen = new Set<string>();
			let lastPage = 1;
			let lastHasMore = false;
			let lastTotalCount = 0;

			for (let page = 1; page <= targetPages; page += 1) {
				const response = await mezon.client.listClanUsers(mezon.session, clanId, CLAN_USERS_PAGE_SIZE, page);
				const pageUsers = response?.clan_users?.map(mapUsersClanToEntity) || [];
				for (const user of pageUsers) {
					if (user?.id && !seen.has(user.id)) {
						seen.add(user.id);
						accumulated.push(user);
					}
				}
				lastPage = page;
				lastHasMore = Boolean(response?.has_more && pageUsers.length > 0);
				if ((response?.total_count ?? 0) > 0) {
					lastTotalCount = response.total_count ?? 0;
				}
				if (!lastHasMore || pageUsers.length === 0) {
					break;
				}
			}

			const members = await loadSelfClanMemberIfMissing(getState, mezon, clanId, accumulated, lastHasMore);

			const apiKey = createApiKey('fetchUsersClan', clanId, mezon.session?.token || '');
			markApiFirstCalled(apiKey);
			if (clanId && clanId !== '0') {
				thunkAPI.dispatch(fetchClanUserDecorations({ clanId, members }));
			}

			return {
				clanId,
				users: members,
				page: lastPage,
				totalCount: lastTotalCount > 0 ? Math.max(lastTotalCount, members.length) : members.length,
				hasMore: lastHasMore,
				expectedGen,
				reconnectEpoch
			};
		} catch (error) {
			captureSentryError(error, 'UsersClan/reconcileClanMembersAfterReconnect');
			return thunkAPI.rejectWithValue(error);
		}
	},
	{
		condition: ({ clanId }, { getState }) => {
			if (!clanId || clanId === '0') return false;
			const clanData = (getState() as RootState)[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
			return !clanData?.reconciling;
		}
	}
);

export const fetchUsersClan = createAsyncThunk('UsersClan/fetchUsersClan', async ({ clanId, noCache }: FetchUsersClanPayload, thunkAPI) => {
	try {
		const getState = thunkAPI.getState as () => RootState;
		const initialState = getState();
		const clanData = initialState[USERS_CLANS_FEATURE_KEY].byClans[clanId];
		if (clanData?.reconciling) {
			const cachedUsers = selectCachedMembersByClan(initialState, clanId);
			return {
				users: cachedUsers,
				fromCache: true,
				clanId,
				page: clanData.page ?? 1,
				totalCount: Math.max(clanData.totalCount ?? 0, cachedUsers.length),
				hasMore: Boolean(clanData.hasMore ?? clanData.rosterCapped)
			};
		}
		if (clanData?.staleForReconnect && getClanReconnectPages(clanData) > 1) {
			const result = await thunkAPI.dispatch(reconcileClanMembersAfterReconnect({ clanId }));
			if (reconcileClanMembersAfterReconnect.rejected.match(result) && !result.meta.condition) {
				return thunkAPI.rejectWithValue(result.payload ?? result.error);
			}
			const nextState = getState();
			const nextClan = nextState[USERS_CLANS_FEATURE_KEY].byClans[clanId];
			const cachedUsers = selectCachedMembersByClan(nextState, clanId);
			return {
				users: cachedUsers,
				fromCache: true,
				clanId,
				page: nextClan?.page ?? 1,
				totalCount: Math.max(nextClan?.totalCount ?? 0, cachedUsers.length),
				hasMore: Boolean(nextClan?.hasMore ?? nextClan?.rosterCapped)
			};
		}
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await fetchUsersClanCached(thunkAPI.getState as () => RootState, mezon, clanId, noCache);
		if (clanId && clanId !== '0') {
			thunkAPI.dispatch(fetchClanUserDecorations({ clanId, members: response?.users }));
		}
		return {
			users: response?.users,
			fromCache: response.fromCache,
			clanId,
			page: response.page,
			totalCount: response.totalCount,
			hasMore: response.hasMore
		};
	} catch (error) {
		captureSentryError(error, 'UsersClan/fetchUsersClan');
		return thunkAPI.rejectWithValue(error);
	}
});

export const selectClanMemberInLoadedClans = (state: RootState, userId?: string): UsersClanEntity | undefined => {
	if (!userId) return undefined;
	const byClans = state[USERS_CLANS_FEATURE_KEY]?.byClans;
	if (!byClans) return undefined;
	const currentClanId = state.clans?.currentClanId;
	const currentClan = currentClanId ? byClans[currentClanId] : undefined;
	const currentMember = currentClan?.entities?.entities?.[userId] ?? currentClan?.profileCache?.[userId];
	if (currentMember) return currentMember;
	for (const clanId of Object.keys(byClans)) {
		const clan = byClans[clanId];
		const member = clan?.entities?.entities?.[userId] ?? clan?.profileCache?.[userId];
		if (member) return member;
	}
	return undefined;
};

export const isProfileNotFoundFreshInClan = (state: RootState, clanId?: string | null, userId?: string | null, now = Date.now()): boolean => {
	if (!clanId || !userId || userId === '0') return false;
	const clan = state[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
	return isProfileNotFoundFresh(clan, userId, now);
};

export const selectIsProfileNotFoundFresh = isProfileNotFoundFreshInClan;

// A shared QR supplies an untrusted ID. The username in the path is the actual friend request target.
export const selectInviteProfile = (state: RootState, username?: string, userId?: string) => {
	if (!username || !userId || userId === '0') return undefined;
	const self = state.account?.userProfile?.user;
	const friend = state.friends?.entities[userId]?.user;
	const user = self?.id === userId ? self : friend?.username ? friend : selectClanMemberInLoadedClans(state, userId)?.user;
	return user?.id === userId && user.username === username ? user : undefined;
};

export const fetchClanMemberAcrossClans = createAsyncThunk(
	'UsersClan/fetchClanMemberAcrossClans',
	async ({ userId }: { userId: string }, thunkAPI) => {
		const getState = thunkAPI.getState as () => RootState;
		if (!userId || userId === '0' || selectClanMemberInLoadedClans(getState(), userId)) return;
		try {
			const state = getState();
			const currentClanId = state.clans?.currentClanId;
			const allClanIds = (state.clans?.ids ?? []) as string[];
			const orderedClanIds = Array.from(new Set([currentClanId, ...allClanIds].filter((id): id is string => Boolean(id && id !== '0'))));
			let lookups = 0;
			for (const clanId of orderedClanIds) {
				if (lookups >= MAX_ACROSS_CLAN_LOOKUPS) break;
				const clan = getState()[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
				const isCompleteRoster = Boolean(
					clan && !clan.hasMore && !clan.rosterCapped && !clan.staleForReconnect && (clan.entities?.ids?.length ?? 0) > 0
				);
				if (isCompleteRoster || isProfileNotFoundFresh(clan, userId)) continue;
				lookups += 1;
				try {
					await thunkAPI.dispatch(fetchClanUserById({ clanId, userId }));
				} catch (error) {
					captureSentryError(error, 'UsersClan/fetchClanMemberAcrossClans');
				}
				if (selectClanMemberInLoadedClans(getState(), userId)) return;
			}
		} catch (error) {
			captureSentryError(error, 'UsersClan/fetchClanMemberAcrossClans');
		}
	}
);

// Finds members of a clan (or of a private channel, a thread under one included) by name on the server, for clans the
// store only holds part of. Needs mezon-api with SearchMentionUsers: an older socket server answers 404.
export const searchMentionUsers = createAsyncThunk(
	'UsersClan/searchMentionUsers',
	async (
		{ clanId, channelId, text }: { clanId: string; channelId: string; text: string },
		thunkAPI
	): Promise<{ users: ApiMentionUser[] } | { errorCode?: number }> => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.searchMentionUsers(mezon.session, { clan_id: clanId, channel_id: channelId, text });
			return { users: response?.users ?? [] };
		} catch (error) {
			// Resolved rather than rejected: a rejection raises the global error toast, while the picker just keeps the
			// members it already has.
			// The socket rejects with { code, error: { code, message } }; the status sits in the inner code.
			const failure = error as { code?: unknown; error?: { code?: unknown } } | null;
			const code = failure?.error?.code ?? failure?.code;
			return { errorCode: typeof code === 'number' ? code : undefined };
		}
	}
);

export const fetchMoreUsersClan = createAsyncThunk(
	'UsersClan/fetchMoreUsersClan',
	async ({ clanId }: UsersClanPayload, thunkAPI) => {
		try {
			const getState = thunkAPI.getState as () => RootState;
			const clanData = getState()[USERS_CLANS_FEATURE_KEY].byClans[clanId];
			if (clanData?.staleForReconnect) {
				const result = await thunkAPI.dispatch(reconcileClanMembersAfterReconnect({ clanId }));
				if (reconcileClanMembersAfterReconnect.rejected.match(result) && !result.meta.condition) {
					return thunkAPI.rejectWithValue(result.payload ?? result.error);
				}
				const nextClan = getState()[USERS_CLANS_FEATURE_KEY].byClans[clanId];
				return {
					clanId,
					users: [],
					page: nextClan?.page ?? 1,
					totalCount: nextClan?.totalCount ?? 0,
					hasMore: Boolean(nextClan?.hasMore),
					expectedGen: nextClan?.fetchGeneration ?? 0,
					reconciled: true
				};
			}
			const nextPage = Math.max((clanData?.page ?? 1) + 1, 2);
			const expectedGen = clanData?.fetchGeneration ?? 0;
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.listClanUsers(mezon.session, clanId, CLAN_USERS_PAGE_SIZE, nextPage);
			const users = response?.clan_users?.map(mapUsersClanToEntity) || [];
			if (clanId && clanId !== '0' && users.length > 0) {
				thunkAPI.dispatch(fetchClanUserDecorations({ clanId, members: users }));
			}
			return {
				clanId,
				users,
				page: nextPage,
				totalCount: Math.max(response?.total_count ?? 0, users.length),
				hasMore: Boolean(response?.has_more && users.length > 0),
				expectedGen,
				reconciled: false
			};
		} catch (error) {
			captureSentryError(error, 'UsersClan/fetchMoreUsersClan');
			return thunkAPI.rejectWithValue(error);
		}
	},
	{
		condition: ({ clanId }, { getState }) => {
			if (!clanId || clanId === '0') return false;
			const clanData = (getState() as RootState)[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
			return Boolean(clanData && !clanData.paginationLoading && !clanData.reconciling && (clanData.hasMore || clanData.staleForReconnect));
		}
	}
);

type FetchClanUserByIdResult = {
	clanId: string;
	userId: string;
	member: UsersClanEntity | null;
	notFound?: boolean;
	fromCache?: boolean;
};

const inFlightSingleLookups = new Map<string, Promise<FetchClanUserByIdResult | null>>();

const findMissingClanMemberIds = (state: RootState, clanId: string, userIds: string[], now = Date.now()): string[] => {
	const clan = state[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
	if (!clan) return userIds;
	return userIds.filter(
		(id) =>
			!(clan.entities?.entities?.[id] && !clan.partialProfileIds?.[id]) && !clan.profileCache?.[id] && !isProfileNotFoundFresh(clan, id, now)
	);
};

export const fetchClanUserById = createAsyncThunk(
	'UsersClan/fetchClanUserById',
	async ({ clanId, userId, force }: { clanId: string; userId: string; force?: boolean }, thunkAPI): Promise<FetchClanUserByIdResult | null> => {
		if (!clanId || clanId === '0' || !userId || userId === '0') return null;

		const getState = thunkAPI.getState as () => RootState;
		const now = Date.now();
		const clan = getState()[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
		if (!force) {
			const existing = (!clan?.partialProfileIds?.[userId] ? clan?.entities?.entities?.[userId] : undefined) ?? clan?.profileCache?.[userId];
			if (existing) {
				return { clanId, userId, member: existing, fromCache: true };
			}
			if (isProfileNotFoundFresh(clan, userId, now)) {
				return { clanId, userId, member: null, notFound: true, fromCache: true };
			}
			if (clan && !clan.hasMore && !clan.rosterCapped && !clan.staleForReconnect && clan.entities.ids.length > 0) {
				return { clanId, userId, member: null, notFound: true, fromCache: false };
			}
		}

		const lookupKey = `${clanId}:${userId}`;
		const active = inFlightSingleLookups.get(lookupKey);
		if (active) {
			return active;
		}

		const promise = (async (): Promise<FetchClanUserByIdResult | null> => {
			try {
				const mezon = await ensureSession(getMezonCtx(thunkAPI));
				if (typeof mezon.client?.getClanUserById !== 'function') {
					return null;
				}
				const response = await mezon.client.getClanUserById(mezon.session, clanId, userId);
				const raw = response?.clan_users?.[0];
				if (raw) {
					const member = mapUsersClanToEntity(raw);
					thunkAPI.dispatch(fetchClanUserDecorations({ clanId, members: [member] }));
					return { clanId, userId, member, fromCache: false };
				}
				return { clanId, userId, member: null, notFound: true, fromCache: false };
			} catch (error) {
				captureSentryError(error, 'UsersClan/fetchClanUserById');
				return null;
			}
		})();

		const tracked = promise.finally(() => {
			if (inFlightSingleLookups.get(lookupKey) === tracked) {
				inFlightSingleLookups.delete(lookupKey);
			}
		});
		inFlightSingleLookups.set(lookupKey, tracked);
		return tracked;
	}
);

export const fetchMissingClanMembers = createAsyncThunk(
	'UsersClan/fetchMissingClanMembers',
	async ({ clanId, userIds }: { clanId: string; userIds: string[] }, thunkAPI) => {
		const uniqueIds = Array.from(new Set(userIds.filter((id) => Boolean(id) && id !== '0')));
		if (!clanId || clanId === '0' || uniqueIds.length === 0) return;

		try {
			const getState = thunkAPI.getState as () => RootState;
			const clanData = getState()[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
			const missing = findMissingClanMemberIds(getState(), clanId, uniqueIds);
			if (missing.length === 0) return;

			if (clanData && !clanData.hasMore && !clanData.rosterCapped && !clanData.staleForReconnect && clanData.entities.ids.length > 0) {
				thunkAPI.dispatch(usersClanActions.markProfileNotFound({ clanId, userIds: missing }));
				return;
			}

			const lookupBatch = missing.slice(0, CLAN_PROFILE_LOOKUP_MAX);
			let cursor = 0;
			const workerCount = Math.min(CLAN_PROFILE_LOOKUP_CONCURRENCY, lookupBatch.length);
			await Promise.all(
				Array.from({ length: workerCount }, async () => {
					while (cursor < lookupBatch.length) {
						const targetId = lookupBatch[cursor++];
						await thunkAPI.dispatch(fetchClanUserById({ clanId, userId: targetId }));
					}
				})
			);
		} catch (error) {
			captureSentryError(error, 'UsersClan/fetchMissingClanMembers');
		}
	}
);

export const fetchClanMembersWithStatus = createAsyncThunk(
	'UsersClan/fetchClanMembersWithStatus',
	async ({ clanId }: { clanId: string }, thunkAPI) => {
		try {
			const mezon = await ensureSocket(getMezonCtx(thunkAPI));
			const getState = thunkAPI.getState as () => RootState;
			const clanData = getState()[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
			const skipMemberFetch = Boolean(clanData?.reconciling || (clanData?.staleForReconnect && getClanReconnectPages(clanData) > 1));

			const [membersResult, statusResult] = await Promise.allSettled([
				skipMemberFetch ? Promise.resolve(undefined) : fetchUsersClanCached(getState, mezon, clanId),
				mezon.client.listClanUsersStatus(mezon.session, clanId)
			]);

			let membersResponse: Awaited<ReturnType<typeof fetchUsersClanCached>> | undefined;
			let statusResponse: Awaited<ReturnType<typeof mezon.client.listClanUsersStatus>> | undefined;

			if (membersResult.status === 'fulfilled') {
				membersResponse = membersResult.value;
			} else {
				console.error('[fetchUsersClanCached] failed:', membersResult.reason);
				captureSentryError(membersResult.reason, 'UsersClan/fetchUsersClanCached');
			}

			if (statusResult.status === 'fulfilled') {
				statusResponse = statusResult.value;
			} else {
				console.error('[listClanUsersStatus] failed:', statusResult.reason);
				captureSentryError(statusResult.reason, 'UsersClan/listClanUsersStatus');
			}

			const customStatuses: Array<{ user_id: string; user_status: string }> = [];
			if (statusResponse?.clan_user_statuses) {
				for (const s of statusResponse.clan_user_statuses) {
					if (s.user_id) {
						customStatuses.push({ user_id: s.user_id, user_status: s.user_status || '' });
					}
				}
			}

			batch(() => {
				if (!membersResponse?.fromCache && membersResponse?.users?.length) {
					thunkAPI.dispatch(
						initClanMembersAction({
							users: membersResponse.users,
							clanId,
							page: membersResponse.page,
							totalCount: membersResponse.totalCount,
							hasMore: membersResponse.hasMore,
							clearReconnectTargetPages: true
						})
					);
				}

				if (customStatuses.length > 0) {
					thunkAPI.dispatch(statusActions.upsertCustomStatuses(customStatuses));
				}
			});
			if (membersResponse && clanId && clanId !== '0') {
				thunkAPI.dispatch(fetchClanUserDecorations(clanId));
			}
		} catch (error) {
			captureSentryError(error, 'UsersClan/fetchClanMembersWithStatus');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const fetchListBanMembersCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	channelId: string,
	noCache = false
) => {
	const currentState = getState();
	const clanData = currentState[USERS_CLANS_FEATURE_KEY].byClans[clanId];

	const apiKey = createApiKey('listBannedUsers', clanId, channelId, ensuredMezon.session?.token || '');
	const shouldForceCall = shouldForceApiCall(apiKey, clanData?.cache, noCache);

	if (!shouldForceCall) {
		return {
			ban_list: [],
			fromCache: true
		};
	}

	const response = await ensuredMezon.client.listBannedUsers(ensuredMezon.session, clanId, channelId);

	markApiFirstCalled(apiKey);

	return {
		ban_list: response.banned_users,
		fromCache: false
	};
};

export const fetchListBanUser = createAsyncThunk(
	'channelMembers/fetchListBanUser',
	async ({ clanId, channelId = '0' }: { clanId: string; channelId?: string }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await fetchListBanMembersCached(thunkAPI.getState as () => RootState, mezon, clanId, channelId);
			if (!response || !response.ban_list) {
				return {
					ban_list: [],
					fromCache: false,
					clanId,
					channelId
				};
			}
			return {
				ban_list: response.ban_list,
				clanId,
				channelId,
				fromCache: response.fromCache
			};
		} catch (error) {
			captureSentryError(error, 'channelMembers/banUserChannel');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

const getInitialClanState = () => {
	return {
		entities: UsersClanAdapter.getInitialState()
	};
};

export const initialUsersClanState: UsersClanState = {
	profileBanners: {},
	byClans: {},
	loadingStatus: 'not loaded',
	error: null,
	reconnectEpoch: 0
};

const getClanReconnectPages = (clan?: UsersClanState['byClans'][string]): number => {
	if (!clan) return 1;
	return Math.max(clan.reconnectTargetPages ?? 1, clan.scrolledPage ?? clan.page ?? 1, 1);
};

const deleteProfileNotFoundEntry = (clan: UsersClanState['byClans'][string], userId: string) => {
	if (clan.profileNotFound?.[userId] !== undefined) {
		delete clan.profileNotFound[userId];
		if (Object.keys(clan.profileNotFound).length === 0) {
			delete clan.profileNotFound;
		}
	}
};

const deletePartialProfileId = (clan: UsersClanState['byClans'][string] | undefined, userId: string) => {
	if (clan?.partialProfileIds?.[userId]) {
		delete clan.partialProfileIds[userId];
		if (Object.keys(clan.partialProfileIds).length === 0) {
			delete clan.partialProfileIds;
		}
	}
};

const mergeMentionUserFields = (base: UsersClanEntity, mentionUser: ApiMentionUser) => {
	const clanNick = mentionUser.clan_nick !== undefined ? mentionUser.clan_nick : base.clan_nick;
	const clanAvatar = mentionUser.clan_avatar || base.clan_avatar;
	const username = mentionUser.username || base.user?.username;
	const displayName = mentionUser.display_name !== undefined ? mentionUser.display_name : base.user?.display_name;
	const avatarUrl = mentionUser.avatar_url || base.user?.avatar_url;
	return { clanNick, clanAvatar, username, displayName, avatarUrl };
};

const deleteProfileCacheEntry = (clan: UsersClanState['byClans'][string], userId: string) => {
	if (clan.profileCache?.[userId]) {
		delete clan.profileCache[userId];
		if (Object.keys(clan.profileCache).length === 0) {
			delete clan.profileCache;
		}
	}
	if (clan.profileCacheOrder) {
		const idx = clan.profileCacheOrder.indexOf(userId);
		if (idx !== -1) {
			clan.profileCacheOrder.splice(idx, 1);
		}
		if (clan.profileCacheOrder.length === 0) {
			delete clan.profileCacheOrder;
		}
	}
};

const setProfileCacheEntry = (clan: UsersClanState['byClans'][string], user: UsersClanEntity) => {
	if (!user?.id || user.id === '0') return;
	if (!clan.profileCache) clan.profileCache = {};
	if (!clan.profileCacheOrder) clan.profileCacheOrder = [];
	clan.profileCache[user.id] = user;
	const existingIdx = clan.profileCacheOrder.indexOf(user.id);
	if (existingIdx !== -1) {
		clan.profileCacheOrder.splice(existingIdx, 1);
	}
	clan.profileCacheOrder.push(user.id);
	while (clan.profileCacheOrder.length > CLAN_PROFILE_CACHE_MAX) {
		const evictedId = clan.profileCacheOrder.shift();
		if (evictedId) {
			delete clan.profileCache[evictedId];
		}
	}
	deleteProfileNotFoundEntry(clan, user.id);
};

const clearClanProfileCache = (clan: UsersClanState['byClans'][string] | undefined) => {
	if (!clan) return;
	delete clan.profileCache;
	delete clan.profileCacheOrder;
	delete clan.profileNotFound;
	clan.profileCacheEpoch = (clan.profileCacheEpoch ?? 0) + 1;
};

const deleteProfileCacheAcrossClans = (state: UsersClanState, userId: string) => {
	if (!userId) return;
	for (const clan of Object.values(state.byClans)) {
		if (clan) {
			deleteProfileCacheEntry(clan, userId);
		}
	}
};

const isProfileNotFoundFresh = (clan: UsersClanState['byClans'][string] | undefined, userId: string, now = Date.now()): boolean => {
	const ts = clan?.profileNotFound?.[userId];
	return typeof ts === 'number' && now - ts < CLAN_PROFILE_NOT_FOUND_TTL_MS;
};

function replaceClanRoster(
	state: UsersClanState,
	{ clanId, users, skipCacheStamp, page = 1, totalCount, hasMore, staleForReconnect, clearReconnectTargetPages }: ClanRoster
) {
	const prevClan = state.byClans[clanId];
	const bansByUserId = prevClan?.bansByUserId
		? Object.fromEntries(Object.entries(prevClan.bansByUserId).map(([uid, channels]) => [uid, { ...channels }]))
		: undefined;
	const entities: Record<string, UsersClanEntity> = {};
	for (const user of users) {
		const prevBanList = bansByUserId?.[user.id] ?? prevClan?.entities?.entities?.[user.id]?.ban_list;
		entities[user.id] =
			prevBanList || user.ban_list
				? {
						...user,
						ban_list: {
							...(prevBanList || {}),
							...(user.ban_list || {})
						}
					}
				: user;
		// A fresh roster supersedes socket updates, including when a cover was removed.
		delete state.profileBanners[user.id];
	}
	const prevProfileCacheEpoch = prevClan?.profileCacheEpoch ?? 0;
	let preservedProfileCache: Record<string, UsersClanEntity> | undefined;
	let preservedProfileCacheOrder: string[] | undefined;
	let preservedProfileNotFound: Record<string, number> | undefined;
	let nextProfileCacheEpoch = prevProfileCacheEpoch;
	if (prevClan?.staleForReconnect) {
		if (prevClan.profileCache) {
			const remainingCache: Record<string, UsersClanEntity> = {};
			for (const [uid, entry] of Object.entries(prevClan.profileCache)) {
				if (!entities[uid]) {
					remainingCache[uid] = entry;
				}
			}
			if (Object.keys(remainingCache).length > 0) {
				preservedProfileCache = remainingCache;
				if (prevClan.profileCacheOrder) {
					const remainingOrder = prevClan.profileCacheOrder.filter((uid) => Boolean(remainingCache[uid]));
					if (remainingOrder.length > 0) {
						preservedProfileCacheOrder = remainingOrder;
					}
				}
			}
		}
		if (prevClan.profileNotFound) {
			const remainingNotFound: Record<string, number> = {};
			for (const [uid, ts] of Object.entries(prevClan.profileNotFound)) {
				if (!entities[uid]) {
					remainingNotFound[uid] = ts;
				}
			}
			if (Object.keys(remainingNotFound).length > 0) {
				preservedProfileNotFound = remainingNotFound;
			}
		}
	} else if (prevClan?.profileCache || prevClan?.profileNotFound) {
		nextProfileCacheEpoch = prevProfileCacheEpoch + 1;
	}
	const resolvedHasMore = hasMore !== undefined ? Boolean(hasMore && users.length > 0) : users.length >= CLAN_USERS_PAGE_SIZE;
	const resolvedTotalCount = (totalCount ?? 0) > 0 ? Math.max(totalCount ?? 0, users.length) : users.length;
	const prevGen = prevClan?.fetchGeneration ?? 0;
	state.byClans[clanId] = {
		entities: { ids: users.map((user) => user.id), entities },
		...(!skipCacheStamp && { cache: createCacheMetadata() }),
		rosterCapped: resolvedHasMore,
		page,
		scrolledPage: page,
		totalCount: resolvedTotalCount,
		hasMore: resolvedHasMore,
		paginationLoading: false,
		paginationError: false,
		fetchGeneration: prevGen + 1,
		staleForReconnect: Boolean(staleForReconnect),
		reconciling: false,
		...(nextProfileCacheEpoch > 0 ? { profileCacheEpoch: nextProfileCacheEpoch } : {}),
		...(preservedProfileCache ? { profileCache: preservedProfileCache } : {}),
		...(preservedProfileCacheOrder ? { profileCacheOrder: preservedProfileCacheOrder } : {}),
		...(preservedProfileNotFound ? { profileNotFound: preservedProfileNotFound } : {}),
		...(!clearReconnectTargetPages && prevClan?.reconnectTargetPages !== undefined
			? { reconnectTargetPages: prevClan.reconnectTargetPages }
			: {}),
		...(bansByUserId ? { bansByUserId } : {})
	};
}

function appendClanRosterPage(state: UsersClanState, { clanId, users, page, totalCount, hasMore, expectedGen }: ClanRosterPage) {
	const existingClan = state.byClans[clanId];
	if (expectedGen !== undefined && existingClan && (existingClan.fetchGeneration ?? 0) !== expectedGen) {
		existingClan.paginationLoading = false;
		return;
	}
	if (!state.byClans[clanId]) {
		state.byClans[clanId] = getInitialClanState();
	}
	const clan = state.byClans[clanId];
	const mergedUsers = users.map((user) => {
		delete state.profileBanners[user.id];
		if (clan.removedUserIds?.[user.id]) {
			delete clan.removedUserIds[user.id];
		}
		deleteProfileCacheEntry(clan, user.id);
		deleteProfileNotFoundEntry(clan, user.id);
		deletePartialProfileId(clan, user.id);
		const storedBan = clan.bansByUserId?.[user.id] ?? clan.entities.entities[user.id]?.ban_list;
		if (!storedBan) return user;
		return {
			...user,
			ban_list: {
				...storedBan,
				...(user.ban_list || {})
			}
		};
	});
	clan.entities = UsersClanAdapter.upsertMany(clan.entities, mergedUsers);
	const prevPage = clan.page ?? 1;
	clan.scrolledPage = Math.max(clan.scrolledPage ?? prevPage, page);
	clan.page = Math.max(prevPage, page);
	const resolvedHasMore = Boolean(hasMore && users.length > 0);
	clan.hasMore = resolvedHasMore;
	clan.rosterCapped = resolvedHasMore;
	if ((totalCount ?? 0) > 0) {
		clan.totalCount = Math.max(totalCount ?? 0, clan.entities.ids.length);
	} else if (!resolvedHasMore) {
		clan.totalCount = clan.entities.ids.length;
	} else {
		clan.totalCount = Math.max(clan.totalCount ?? 0, clan.entities.ids.length);
	}
	clan.paginationLoading = false;
	clan.paginationError = false;
}

export const UsersClanSlice = createSlice({
	name: USERS_CLANS_FEATURE_KEY,
	initialState: initialUsersClanState,
	reducers: {
		markAllCachedClansStaleForReconnect: (state) => {
			state.reconnectEpoch = (state.reconnectEpoch ?? 0) + 1;
			for (const clanId of Object.keys(state.byClans)) {
				const clan = state.byClans[clanId];
				if (clan) {
					clearClanProfileCache(clan);
					if (clan.entities.ids.length > 0) {
						clan.staleForReconnect = true;
						clan.reconnectTargetPages = getClanReconnectPages(clan);
						delete clan.cache;
					}
				}
			}
		},
		deleteProfileCacheEntry: (state, action: PayloadAction<{ clanId: string; userId: string }>) => {
			const { clanId, userId } = action.payload;
			const clan = state.byClans[clanId];
			if (clan && userId) {
				deleteProfileCacheEntry(clan, userId);
				deleteProfileNotFoundEntry(clan, userId);
			}
		},
		clearPaginationError: (state, action: PayloadAction<{ clanId: string }>) => {
			const clan = state.byClans[action.payload.clanId];
			if (clan) {
				clan.paginationError = false;
			}
		},
		markProfileNotFound: (state, action: PayloadAction<{ clanId: string; userIds: string[] }>) => {
			const { clanId, userIds } = action.payload;
			const clan = state.byClans[clanId];
			if (!clan || !userIds.length) return;
			const now = Date.now();
			for (const id of userIds) {
				if (!id || id === '0' || clan.entities.entities[id] || clan.profileCache?.[id]) continue;
				if (!clan.profileNotFound) {
					clan.profileNotFound = {};
				}
				clan.profileNotFound[id] = now;
			}
		},
		add: (state, action: PayloadAction<{ clanId: string; user: UsersClanEntity }>) => {
			const { clanId, user } = action.payload;

			if (!state.byClans[clanId]) {
				state.byClans[clanId] = getInitialClanState();
			}

			const clan = state.byClans[clanId];
			if (clan.removedUserIds?.[user.id]) {
				delete clan.removedUserIds[user.id];
			}
			deleteProfileCacheEntry(clan, user.id);
			deleteProfileNotFoundEntry(clan, user.id);
			deletePartialProfileId(clan, user.id);
			const prevLen = clan.entities.ids.length;
			const existed = Boolean(clan.entities.entities[user.id]);
			UsersClanAdapter.addOne(clan.entities, user);
			if (!existed) {
				clan.totalCount = Math.max((clan.totalCount ?? prevLen) + 1, clan.entities.ids.length);
			}
		},
		upsertMany: (state, action: PayloadAction<{ clanId: string; users: UsersClanEntity[] }>) => {
			const { clanId, users } = action.payload;
			if (!state.byClans[clanId]) {
				state.byClans[clanId] = getInitialClanState();
			}
			const clan = state.byClans[clanId];
			const existingEntities = clan.entities.entities;
			const mergedUsers = users.map((incoming) => {
				if (clan.removedUserIds?.[incoming.id]) {
					delete clan.removedUserIds[incoming.id];
				}
				deleteProfileCacheEntry(clan, incoming.id);
				deleteProfileNotFoundEntry(clan, incoming.id);
				deletePartialProfileId(clan, incoming.id);
				const existingProPlan = readProPlan(existingEntities[incoming.id]?.user);
				const incomingProPlan = readProPlan(incoming.user);
				if (incomingProPlan === undefined && existingProPlan !== undefined && incoming.user) {
					return {
						...incoming,
						user: {
							...incoming.user,
							pro_plan: existingProPlan
						}
					};
				}
				return incoming;
			});
			clan.entities = UsersClanAdapter.upsertMany(clan.entities, mergedUsers);
			clan.totalCount = Math.max(clan.totalCount ?? 0, clan.entities.ids.length);
		},
		upsertMentionUsers: (state, action: PayloadAction<{ clanId: string; users: ApiMentionUser[] }>) => {
			const { clanId, users } = action.payload;
			if (!clanId || clanId === '0' || clanId.startsWith('-') || !users?.length) return;
			if (!state.byClans[clanId]) {
				state.byClans[clanId] = getInitialClanState();
			}
			const clan = state.byClans[clanId];
			for (const mentionUser of users) {
				const userId = mentionUser?.id;
				if (!userId || userId === '0') continue;
				if (clan.removedUserIds?.[userId]) {
					delete clan.removedUserIds[userId];
				}
				deleteProfileNotFoundEntry(clan, userId);

				const existing = clan.entities.entities[userId];
				if (existing) {
					const merged = mergeMentionUserFields(existing, mentionUser);
					if (
						merged.clanNick === existing.clan_nick &&
						merged.clanAvatar === existing.clan_avatar &&
						merged.username === existing.user?.username &&
						merged.displayName === existing.user?.display_name &&
						merged.avatarUrl === existing.user?.avatar_url
					) {
						continue;
					}
					UsersClanAdapter.updateOne(clan.entities, {
						id: userId,
						changes: {
							clan_nick: merged.clanNick,
							clan_avatar: merged.clanAvatar,
							user: {
								...existing.user,
								id: userId,
								username: merged.username,
								display_name: merged.displayName,
								avatar_url: merged.avatarUrl
							}
						}
					});
					continue;
				}

				const cached = clan.profileCache?.[userId];
				if (cached) {
					const merged = mergeMentionUserFields(cached, mentionUser);
					UsersClanAdapter.upsertOne(clan.entities, {
						...cached,
						clan_nick: merged.clanNick,
						clan_avatar: merged.clanAvatar,
						user: {
							...cached.user,
							id: userId,
							username: merged.username,
							display_name: merged.displayName,
							avatar_url: merged.avatarUrl
						}
					});
					deleteProfileCacheEntry(clan, userId);
					deletePartialProfileId(clan, userId);
					continue;
				}

				const nextEntity: UsersClanEntity = {
					id: userId,
					clan_id: clanId,
					clan_nick: mentionUser.clan_nick ?? '',
					clan_avatar: mentionUser.clan_avatar ?? '',
					...(clan.bansByUserId?.[userId] ? { ban_list: { ...clan.bansByUserId[userId] } } : {}),
					user: {
						id: userId,
						username: mentionUser.username ?? '',
						display_name: mentionUser.display_name ?? '',
						avatar_url: mentionUser.avatar_url ?? ''
					}
				};
				UsersClanAdapter.upsertOne(clan.entities, nextEntity);
				if (!clan.partialProfileIds) {
					clan.partialProfileIds = {};
				}
				clan.partialProfileIds[userId] = true;
			}
			if (clan.totalCount !== undefined) {
				clan.totalCount = Math.max(clan.totalCount, clan.entities.ids.length);
			}
		},

		remove: (state, action: PayloadAction<{ clanId: string; userId: string }>) => {
			const { clanId, userId } = action.payload;
			const clan = state.byClans[clanId];
			if (clan) {
				if (userId && userId !== '0') {
					deleteProfileCacheEntry(clan, userId);
					deletePartialProfileId(clan, userId);
					if (!clan.profileNotFound) {
						clan.profileNotFound = {};
					}
					clan.profileNotFound[userId] = Date.now();
				}
				const prevLen = clan.entities.ids.length;
				const existed = Boolean(clan.entities.entities[userId]);
				UsersClanAdapter.removeOne(clan.entities, userId);
				if (clan.removedUserIds?.[userId]) {
					delete clan.removedUserIds[userId];
					clan.totalCount = Math.max(clan.totalCount ?? prevLen, clan.entities.ids.length);
					return;
				}
				if (existed || clan.hasMore) {
					clan.totalCount = Math.max((clan.totalCount ?? prevLen) - 1, clan.entities.ids.length);
					if (!clan.removedUserIds) {
						clan.removedUserIds = {};
					}
					clan.removedUserIds[userId] = true;
				}
			}
		},
		removeUsersAndClearCache: (state, action: PayloadAction<{ clanId: string; userIds: string[] }>) => {
			const { clanId, userIds } = action.payload;
			const clan = state.byClans[clanId];
			if (clan) {
				const prevLen = clan.entities.ids.length;
				const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
				let removed = 0;
				for (const id of uniqueIds) {
					if (id !== '0') {
						deleteProfileCacheEntry(clan, id);
						deletePartialProfileId(clan, id);
						if (!clan.profileNotFound) {
							clan.profileNotFound = {};
						}
						clan.profileNotFound[id] = Date.now();
					}
					const existed = Boolean(clan.entities.entities[id]);
					if (clan.removedUserIds?.[id]) {
						delete clan.removedUserIds[id];
						continue;
					}
					if (existed || clan.hasMore) {
						removed += 1;
						if (!clan.removedUserIds) {
							clan.removedUserIds = {};
						}
						clan.removedUserIds[id] = true;
					}
				}
				UsersClanAdapter.removeMany(clan.entities, uniqueIds);
				if (removed > 0) {
					clan.totalCount = Math.max((clan.totalCount ?? prevLen) - removed, clan.entities.ids.length);
				}
				delete clan.cache;
			}
		},
		updateUserClan: (state, action: PayloadAction<{ clanId: string; userId: string; clanNick: string; clanAvt: string }>) => {
			const { clanId, userId, clanNick, clanAvt } = action.payload;
			if (state.byClans[clanId]) {
				deleteProfileCacheEntry(state.byClans[clanId], userId);
				const dataCurrent = UsersClanAdapter.getSelectors().selectEntities(state.byClans[clanId].entities)[userId];
				UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
					id: userId,
					changes: {
						clan_nick: clanNick || dataCurrent?.clan_nick,
						clan_avatar: clanAvt || dataCurrent?.clan_avatar
					}
				});
			}
		},
		updateManyRoleIds: (state, action: PayloadAction<{ clanId: string; updates: Array<{ userId: string; roleId: string }> }>) => {
			const { clanId, updates } = action.payload;
			if (state.byClans[clanId]) {
				for (const { userId } of updates) {
					deleteProfileCacheEntry(state.byClans[clanId], userId);
				}
				const entityUpdates = updates.map(({ userId, roleId }) => ({
					id: userId,
					changes: {
						role_id: state.byClans[clanId].entities.entities[userId]?.role_id
							? [...new Set([...(state.byClans[clanId].entities.entities[userId].role_id || []), roleId])]
							: [roleId]
					}
				}));
				UsersClanAdapter.updateMany(state.byClans[clanId].entities, entityUpdates);
			}
		},
		removeManyRoleIds: (state, action: PayloadAction<{ clanId: string; updates: Array<{ userId: string; roleId: string }> }>) => {
			const { clanId, updates } = action.payload;
			if (state.byClans[clanId]) {
				for (const { userId } of updates) {
					deleteProfileCacheEntry(state.byClans[clanId], userId);
				}
				const entityUpdates = updates
					.map(({ userId, roleId }) => {
						const existingMember = state.byClans[clanId].entities.entities[userId];
						if (existingMember) {
							return {
								id: userId,
								changes: {
									role_id: existingMember.role_id?.filter((id) => id !== roleId) || []
								}
							};
						}
						return null;
					})
					.filter(Boolean) as Update<UsersClanEntity, string>[];
				UsersClanAdapter.updateMany(state.byClans[clanId].entities, entityUpdates);
			}
		},
		updateUserChannel: (state, action: PayloadAction<{ userId: string; clanId: string; clanNick: string; clanAvt: string }>) => {
			const { userId, clanId, clanNick, clanAvt } = action.payload;
			if (state.byClans[clanId]) {
				deleteProfileCacheEntry(state.byClans[clanId], userId);
				const entities = state.byClans[clanId].entities.entities;
				const userToUpdate = entities[userId];
				if (userToUpdate && userToUpdate.clan_id === clanId) {
					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: {
							clan_nick: clanNick,
							clan_avatar: clanAvt
						}
					});
				}
			}
		},
		addRoleIdUser: (state, action: PayloadAction<{ clanId: string; userId: string; id: string }>) => {
			const { clanId, userId, id } = action.payload;
			if (state.byClans[clanId]) {
				deleteProfileCacheEntry(state.byClans[clanId], userId);
				const existingMember = state.byClans[clanId].entities.entities[userId];
				if (existingMember) {
					const roleIds = existingMember.role_id || [];
					const updatedRoleIds = [...roleIds, id];
					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: { role_id: updatedRoleIds }
					});
				}
			}
		},
		removeRoleIdUser: (state, action: PayloadAction<{ clanId: string; userId: string; id: string }>) => {
			const { clanId, userId, id } = action.payload;
			if (state.byClans[clanId]) {
				deleteProfileCacheEntry(state.byClans[clanId], userId);
				const existingMember = state.byClans[clanId].entities.entities[userId];
				if (existingMember) {
					const roleIds = existingMember.role_id || [];
					const updatedRoleIds = roleIds.filter((roleId) => roleId !== id);
					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: { role_id: updatedRoleIds }
					});
				}
			}
		},
		updateUserDisplayName: (state, action: PayloadAction<{ clanId: string; userId: string; displayName: string; avatarUrl: string }>) => {
			const { clanId, userId, displayName, avatarUrl } = action.payload;
			if (state.byClans[clanId]) {
				deleteProfileCacheEntry(state.byClans[clanId], userId);
				const existingMember = state.byClans[clanId].entities.entities[userId];
				if (existingMember) {
					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: {
							user: {
								...existingMember.user,
								display_name: displayName,
								avatar_url: avatarUrl
							}
						}
					});
				}
			}
		},
		updateUserStatus: (state, action: PayloadAction<{ userId: string; user_status: string }>) => {
			const { userId, user_status } = action.payload;
			deleteProfileCacheAcrossClans(state, userId);
			Object.keys(state.byClans).forEach((clanId) => {
				const existingMember = state.byClans[clanId].entities.entities[userId];
				if (existingMember) {
					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: {
							user: {
								...existingMember.user,
								user_status
							}
						}
					});
				}
			});
		},
		updateUserProfileAcrossClans: (state, action: PayloadAction<PeerProfileUpdatePayload>) => {
			const { userId, avatar, display_name, about_me } = action.payload;
			deleteProfileCacheAcrossClans(state, userId);
			Object.keys(state.byClans).forEach((clanId) => {
				const existingMember = state.byClans[clanId].entities.entities[userId];
				if (existingMember) {
					const hasAvatarChange = avatar !== undefined && existingMember.user?.avatar_url !== avatar;
					const hasDisplayNameChange = display_name !== undefined && existingMember.user?.display_name !== display_name;
					const hasAboutMeChange = about_me !== undefined && existingMember.user?.about_me !== about_me;

					if (!hasAvatarChange && !hasDisplayNameChange && !hasAboutMeChange) {
						return;
					}

					const nextUser = {
						...existingMember.user,
						...(hasAvatarChange ? { avatar_url: avatar } : {}),
						...(hasDisplayNameChange ? { display_name } : {}),
						...(hasAboutMeChange ? { about_me } : {})
					};

					UsersClanAdapter.updateOne(state.byClans[clanId].entities, {
						id: userId,
						changes: {
							user: nextUser
						}
					});
				}
			});
		},
		addBannedUser: (
			state,
			action: PayloadAction<{ clanId: string; channelId: string; userIds: string[]; banner_id?: string; ban_time?: number }>
		) => {
			const { clanId, channelId, userIds, banner_id, ban_time } = action.payload;
			if (!state.byClans[clanId]) {
				state.byClans[clanId] = getInitialClanState();
			}
			const clan = state.byClans[clanId];
			if (!clan.bansByUserId) {
				clan.bansByUserId = {};
			}
			const banList: Update<UsersClanEntity, string>[] = userIds.map((id) => {
				const oldBanList = clan.entities?.entities[id]?.ban_list || clan.bansByUserId?.[id] || {};
				const nextBanEntry = {
					banner_id,
					ban_time: ban_time ? Date.now() + (ban_time || 0) : ban_time
				};
				clan.bansByUserId![id] = {
					...(clan.bansByUserId?.[id] || {}),
					[channelId]: nextBanEntry
				};
				return {
					id,
					changes: {
						ban_list: {
							...oldBanList,
							[channelId]: nextBanEntry
						}
					}
				};
			});
			if (clan.entities) {
				UsersClanAdapter.updateMany(clan.entities, banList);
			}
		},
		removeBannedUser: (state, action: PayloadAction<{ clanId: string; channelId: string; userIds: string[] }>) => {
			const { clanId, channelId, userIds } = action.payload;
			const clan = state.byClans?.[clanId];
			const clanEntities = clan?.entities;
			if (!clanEntities || !userIds?.length) return;
			const banList: Update<UsersClanEntity, string>[] = userIds.flatMap((id) => {
				if (clan.bansByUserId?.[id]) {
					delete clan.bansByUserId[id][channelId];
					if (Object.keys(clan.bansByUserId[id]).length === 0) {
						delete clan.bansByUserId[id];
					}
				}
				const member = clanEntities.entities[id];
				if (!member) return [];
				const newBanList = { ...(member.ban_list || {}) };
				delete newBanList[channelId];
				return [{ id, changes: { ban_list: newBanList } }];
			});
			UsersClanAdapter.updateMany(clanEntities, banList);
		},
		upsertBanFromChannel: (state, action: PayloadAction<{ clanId: string; channelId: string; users: ChannelUserListChannelUser[] }>) => {
			const { clanId, channelId, users } = action.payload;
			const clan = state.byClans?.[clanId];
			const clanEntities = clan?.entities?.entities;
			if (!clan || !clanEntities) return;
			const updates: Update<UsersClanEntity, string>[] = [];
			for (let i = 0; i < users.length; i++) {
				const user = users[i];
				if (!user?.is_banned || !user?.user_id) continue;
				if (!clan.bansByUserId) {
					clan.bansByUserId = {};
				}
				const nextBanEntry = {
					ban_time: user?.expired_ban_time ? Date.now() + (user?.expired_ban_time || 0) : undefined,
					banner_id: ''
				};
				clan.bansByUserId[user.user_id] = {
					...(clan.bansByUserId[user.user_id] || {}),
					[channelId]: nextBanEntry
				};
				const userEntity = clanEntities[user.user_id];
				if (!userEntity) continue;

				const oldBanList = userEntity.ban_list || {};
				const newBanList = {
					...oldBanList,
					[channelId]: nextBanEntry
				};
				updates.push({
					id: user.user_id,
					changes: { ban_list: newBanList }
				});
			}
			if (updates.length > 0) {
				UsersClanAdapter.updateMany(clan.entities, updates);
			}
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(profileBannerUpdated, (state, action) => {
				const { userId, banner } = action.payload;
				if (!userId || !banner) return;

				state.profileBanners[userId] = banner;
				deleteProfileCacheAcrossClans(state, userId);
				for (const clan of Object.values(state.byClans)) {
					const user = clan.entities.entities[userId]?.user;
					if (user) user.banner = banner;
				}
			})
			.addCase(fetchClanUserById.fulfilled, (state, action) => {
				const payload = action.payload;
				if (!payload || payload.fromCache) return;
				const { clanId, userId, member, notFound } = payload;
				if (!clanId || clanId === '0' || !userId || userId === '0') return;
				if (!state.byClans[clanId]) {
					state.byClans[clanId] = getInitialClanState();
				}
				const clan = state.byClans[clanId];
				if (member) {
					if (clan.removedUserIds?.[userId]) {
						delete clan.removedUserIds[userId];
					}
					if (member.user?.banner !== undefined) {
						state.profileBanners[userId] = member.user.banner;
					}
					const existing = clan.entities.entities[userId];
					if (existing) {
						deleteProfileNotFoundEntry(clan, userId);
						deleteProfileCacheEntry(clan, userId);
						deletePartialProfileId(clan, userId);
						const preservedBanList = member.ban_list ?? existing.ban_list;
						const existingProPlan = readProPlan(existing.user);
						const incomingProPlan = readProPlan(member.user);
						const nextUser =
							incomingProPlan === undefined && existingProPlan !== undefined && member.user
								? { ...member.user, pro_plan: existingProPlan }
								: member.user;
						UsersClanAdapter.upsertOne(clan.entities, {
							...member,
							...(preservedBanList ? { ban_list: preservedBanList } : {}),
							...(nextUser ? { user: nextUser } : {})
						});
					} else {
						deletePartialProfileId(clan, userId);
						setProfileCacheEntry(clan, member);
					}
				} else if (notFound) {
					deleteProfileCacheEntry(clan, userId);
					deletePartialProfileId(clan, userId);
					if (!clan.profileNotFound) {
						clan.profileNotFound = {};
					}
					clan.profileNotFound[userId] = Date.now();
				}
			})
			.addCase(initClanMembersAction, (state, action) => {
				replaceClanRoster(state, action.payload);
			})
			.addCase(fetchUsersClan.pending, (state: UsersClanState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchUsersClan.fulfilled, (state, action) => {
				state.loadingStatus = 'loaded';
				if (!action.payload.fromCache) replaceClanRoster(state, { ...action.payload, clearReconnectTargetPages: true });
			})
			.addCase(fetchUsersClan.rejected, (state: UsersClanState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchMoreUsersClan.pending, (state, action) => {
				const clan = state.byClans[action.meta.arg.clanId];
				if (clan) {
					clan.paginationError = false;
					if (!clan.staleForReconnect) {
						clan.paginationLoading = true;
					}
				}
			})
			.addCase(fetchMoreUsersClan.fulfilled, (state, action) => {
				if (action.payload.reconciled) {
					const clan = state.byClans[action.payload.clanId];
					if (clan) {
						clan.paginationLoading = false;
						clan.paginationError = false;
					}
					return;
				}
				appendClanRosterPage(state, action.payload);
			})
			.addCase(fetchMoreUsersClan.rejected, (state, action) => {
				if (action.meta.condition) return;
				const clan = state.byClans[action.meta.arg.clanId];
				if (clan) {
					clan.paginationLoading = false;
					clan.paginationError = true;
				}
			})
			.addCase(reconcileClanMembersAfterReconnect.pending, (state, action) => {
				const clanId = action.meta.arg.clanId;
				if (!state.byClans[clanId]) {
					state.byClans[clanId] = {
						...getInitialClanState(),
						reconciling: true,
						fetchGeneration: 0
					};
				} else {
					state.byClans[clanId].reconciling = true;
					state.byClans[clanId].paginationLoading = false;
					state.byClans[clanId].paginationError = false;
				}
			})
			.addCase(reconcileClanMembersAfterReconnect.fulfilled, (state, action) => {
				const existingClan = state.byClans[action.payload.clanId];
				const isCurrentEpoch = (state.reconnectEpoch ?? 0) === action.payload.reconnectEpoch;
				if (!existingClan || (existingClan.fetchGeneration ?? 0) === action.payload.expectedGen) {
					replaceClanRoster(state, {
						clanId: action.payload.clanId,
						users: action.payload.users,
						page: action.payload.page,
						totalCount: action.payload.totalCount,
						hasMore: action.payload.hasMore,
						staleForReconnect: !isCurrentEpoch,
						clearReconnectTargetPages: isCurrentEpoch
					});
				} else {
					existingClan.reconciling = false;
				}
			})
			.addCase(reconcileClanMembersAfterReconnect.rejected, (state, action) => {
				const clan = state.byClans[action.meta.arg.clanId];
				if (clan) {
					clan.reconciling = false;
				}
			})
			.addCase(fetchListBanUser.fulfilled, (state, action) => {
				const { ban_list, fromCache, clanId, channelId } = action.payload;
				const targetChannelId = channelId ?? action.meta?.arg?.channelId ?? '0';
				state.loadingStatus = 'loaded';

				if (!fromCache) {
					if (!state.byClans[clanId]) {
						state.byClans[clanId] = getInitialClanState();
					}
					const clan = state.byClans[clanId];
					const grouped: Record<string, Record<string, BanEntry>> = {};

					for (const user of ban_list) {
						if (!user.banned_id || !user.channel_id) continue;
						if (grouped[user.banned_id]) {
							grouped[user.banned_id][user.channel_id] = {
								banner_id: user.banner_id || '',
								ban_time: user?.ban_time ? Date.now() + (user?.ban_time || 0) : user?.ban_time
							};
						} else {
							grouped[user.banned_id] = {
								[user.channel_id]: {
									banner_id: user.banner_id || '',
									ban_time: user?.ban_time ? Date.now() + (user?.ban_time || 0) : user?.ban_time
								}
							};
						}
					}

					const isChannelScoped = Boolean(targetChannelId && targetChannelId !== '0');
					const affectedEntityIds = new Set<string>(Object.keys(grouped));

					if (isChannelScoped) {
						if (clan.bansByUserId) {
							for (const userId of Object.keys(clan.bansByUserId)) {
								if (clan.bansByUserId[userId]?.[targetChannelId] !== undefined && grouped[userId]?.[targetChannelId] === undefined) {
									delete clan.bansByUserId[userId][targetChannelId];
									affectedEntityIds.add(userId);
									if (Object.keys(clan.bansByUserId[userId]).length === 0) {
										delete clan.bansByUserId[userId];
									}
								}
							}
						}
						for (const [bannedId, channelSet] of Object.entries(grouped)) {
							if (!clan.bansByUserId) {
								clan.bansByUserId = {};
							}
							clan.bansByUserId[bannedId] = {
								...(clan.bansByUserId[bannedId] || {}),
								...channelSet
							};
						}
						if (clan.bansByUserId && Object.keys(clan.bansByUserId).length === 0) {
							delete clan.bansByUserId;
						}
					} else {
						if (clan.bansByUserId) {
							for (const userId of Object.keys(clan.bansByUserId)) {
								affectedEntityIds.add(userId);
							}
						}
						if (Object.keys(grouped).length > 0) {
							clan.bansByUserId = Object.fromEntries(
								Object.entries(grouped).map(([bannedId, channelSet]) => [bannedId, { ...channelSet }])
							);
						} else {
							delete clan.bansByUserId;
						}
					}

					if (clan.entities) {
						for (const id of clan.entities.ids) {
							const entity = clan.entities.entities[id];
							if (!entity?.ban_list) continue;
							if (isChannelScoped) {
								if (entity.ban_list[targetChannelId] !== undefined) {
									affectedEntityIds.add(id);
								}
							} else if (Object.keys(entity.ban_list).length > 0) {
								affectedEntityIds.add(id);
							}
						}

						const banUpdates: Update<UsersClanEntity, string>[] = [];
						for (const id of affectedEntityIds) {
							const entity = clan.entities.entities[id];
							if (!entity) continue;
							let nextBanList: Record<string, BanEntry>;
							if (isChannelScoped) {
								nextBanList = { ...(entity.ban_list || {}) };
								delete nextBanList[targetChannelId];
								if (grouped[id]) {
									Object.assign(nextBanList, grouped[id]);
								}
							} else {
								nextBanList = grouped[id] ? { ...grouped[id] } : {};
							}
							banUpdates.push({
								id,
								changes: {
									ban_list: nextBanList
								}
							});
						}

						if (banUpdates.length > 0) {
							UsersClanAdapter.updateMany(clan.entities, banUpdates);
						}
						clan.cache = createCacheMetadata();
					}
				}
			})
			.addMatcher(
				(action): action is { type: string; meta?: { arg?: { clanId?: string } } } => action.type === 'DeleteRole/fetchDeleteRole/fulfilled',
				(state, action) => {
					const clanId = action.meta?.arg?.clanId;
					if (clanId) {
						clearClanProfileCache(state.byClans[clanId]);
					}
				}
			)
			.addMatcher(
				(action): action is { type: string; payload?: { user?: { id?: string } } } => action.type === 'account/setUpdateAccount',
				(state, action) => {
					const uid = action.payload?.user?.id;
					if (uid) {
						deleteProfileCacheAcrossClans(state, uid);
					}
				}
			);
	}
});

/*
 * Export reducer for store configuration.
 */
export const usersClanReducer = UsersClanSlice.reducer;
export const usersClanActions = {
	...UsersClanSlice.actions,
	fetchUsersClan,
	fetchMoreUsersClan,
	fetchClanUserById,
	fetchMissingClanMembers,
	reconcileClanMembersAfterReconnect,
	fetchListBanUser,
	searchMentionUsers,
	fetchClanMemberAcrossClans
};

const { selectAll, selectById, selectEntities } = UsersClanAdapter.getSelectors();

export const getUsersClanState = (rootState: { [USERS_CLANS_FEATURE_KEY]: UsersClanState }): UsersClanState => rootState[USERS_CLANS_FEATURE_KEY];

export const selectClanMemberByClanId = createSelector([getUsersClanState, (_, clanId: string) => clanId], (state, clanId) => state.byClans[clanId]);

export const selectProfileCacheCurrentClan = createSelector(
	[getUsersClanState, (state: RootState) => state.clans?.currentClanId as string],
	(state, clanId) => (clanId ? state.byClans[clanId]?.profileCache : undefined)
);

export const selectMemberByIdAndClanId = createSelector(
	[getUsersClanState, (_, clanId: string) => clanId, (_, __, userId: string) => userId],
	(state, clanId, userId) => {
		const clan = state.byClans[clanId];
		if (!clan) return null;
		return selectById(clan.entities, userId) ?? clan.profileCache?.[userId] ?? null;
	}
);

export const selectAllUserClans = createSelector([getUsersClanState, (state: RootState) => state.clans.currentClanId as string], (state, clanId) => {
	const clanState = state.byClans[clanId]?.entities;
	return clanState ? selectAll(clanState) : [];
});

export const selectEntitesUserClans = createSelector(
	[getUsersClanState, (state: RootState) => state.clans.currentClanId as string],
	(state, clanId) => {
		const clanState = state.byClans[clanId]?.entities;
		return clanState ? selectEntities(clanState) : {};
	}
);

export const selectClanMemberPointEntities = createSelector([selectEntitesUserClans, selectProfileCacheCurrentClan], (entities, profileCache) =>
	profileCache ? { ...profileCache, ...entities } : entities
);

export const selectMemberClanByUserId = createSelector(
	[selectEntitesUserClans, selectProfileCacheCurrentClan, (_state, userId: string) => userId],
	(entities, profileCache, userId) => entities[userId] ?? profileCache?.[userId]
);

export const selectMembersByUserIds = createSelector(
	[selectEntitesUserClans, selectProfileCacheCurrentClan, (_, userIds: string[]) => userIds],
	(entities, profileCache, userIds) => userIds.map((userId) => entities[userId] ?? profileCache?.[userId] ?? null)
);

export const selectClanRosterCapped = (state: RootState, clanId: string) =>
	Boolean(state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.hasMore ?? state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.rosterCapped);

export const selectClanOverPageSize = (state: RootState, clanId?: string | null): boolean => {
	if (!clanId) return false;
	const clan = state[USERS_CLANS_FEATURE_KEY]?.byClans?.[clanId];
	if (!clan) return false;
	return Boolean(
		clan.hasMore || clan.rosterCapped || (clan.totalCount ?? 0) > CLAN_USERS_PAGE_SIZE || (clan.entities?.ids?.length ?? 0) > CLAN_USERS_PAGE_SIZE
	);
};

export const selectClanMembersHasMore = (state: RootState, clanId?: string | null) =>
	clanId ? Boolean(state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.hasMore) : false;

export const selectClanMembersPaginationLoading = (state: RootState, clanId?: string | null) =>
	clanId ? Boolean(state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.paginationLoading) : false;

export const selectClanMembersPaginationError = (state: RootState, clanId?: string | null) =>
	clanId ? Boolean(state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.paginationError) : false;

export const selectClanMembersLoadedPage = (state: RootState, clanId?: string | null) =>
	clanId ? (state[USERS_CLANS_FEATURE_KEY].byClans[clanId]?.page ?? 1) : 1;

export const selectClanMembersReconnectTargetPages = (state: RootState, clanId?: string | null) =>
	clanId ? getClanReconnectPages(state[USERS_CLANS_FEATURE_KEY].byClans[clanId]) : 1;

export const selectClanMembersTotalCount = createSelector(
	[getUsersClanState, (_state: RootState, clanId?: string | null) => clanId || ''],
	(state, clanId) => {
		const clanState = state.byClans[clanId];
		if (!clanState) return 0;
		return Math.max(clanState.totalCount ?? 0, clanState.entities.ids.length);
	}
);

export const selectMembersClanCount = createSelector(
	[getUsersClanState, (state: RootState) => state.clans.currentClanId as string],
	(state, clanId) => {
		const clanState = state.byClans[clanId];
		if (!clanState) return 0;
		return Math.max(clanState.totalCount ?? 0, clanState.entities.ids.length);
	}
);

const getName = (user: UsersClanEntity) =>
	user.clan_nick?.toLowerCase() || user.user?.display_name?.toLowerCase() || user.user?.username?.toLowerCase() || '';

export const selectOnlineUserIdsSet = createSelector(
	selectStatusEntities,
	selectAllAccount,
	(metas, userProfile) => {
		const onlineIds = new Set<string>();
		for (const id in metas) {
			const meta = metas[id];
			if (meta && meta.status !== EUserStatus.INVISIBLE && meta.online) {
				onlineIds.add(id);
			}
		}
		const myId = userProfile?.user?.id;
		if (myId && userProfile?.user?.status !== EUserStatus.INVISIBLE) {
			onlineIds.add(myId);
		}
		return onlineIds;
	},
	{
		memoizeOptions: {
			resultEqualityCheck: (a: Set<string>, b: Set<string>) => {
				if (a.size !== b.size) return false;
				for (const id of a) {
					if (!b.has(id)) return false;
				}
				return true;
			}
		}
	}
);

export const selectClanMemberWithStatusIds = createSelector(
	selectAllUserClans,
	selectOnlineUserIdsSet,
	(members, onlineIds) => {
		const online: string[] = [];
		const offline: string[] = [];

		const sorted = [...members].sort((a, b) => {
			const aOnline = onlineIds.has(a.id);
			const bOnline = onlineIds.has(b.id);
			if (aOnline !== bOnline) return aOnline ? -1 : 1;
			return getName(a).localeCompare(getName(b));
		});

		for (const member of sorted) {
			if (onlineIds.has(member.id)) {
				online.push(member.id);
			} else {
				offline.push(member.id);
			}
		}

		return { online, offline };
	},
	{
		memoizeOptions: {
			resultEqualityCheck: (a: { online: string[]; offline: string[] }, b: { online: string[]; offline: string[] }) =>
				a.online.length === b.online.length &&
				a.offline.length === b.offline.length &&
				a.online.every((id, i) => id === b.online[i]) &&
				a.offline.every((id, i) => id === b.offline[i])
		}
	}
);

export const selectBanMemberCurrentClanById = createSelector(
	[
		getUsersClanState,
		(state: RootState) => state.clans.currentClanId as string,
		(_: RootState, channelId: string) => channelId,
		(_: RootState, __: string, userId: string) => userId
	],
	(state, clanId, channelId, userId) => {
		const clan = state.byClans?.[clanId];
		if (!clan?.entities) return false;
		return selectById(clan.entities, userId)?.ban_list?.[channelId] ?? clan.bansByUserId?.[userId]?.[channelId];
	}
);

export const selectBanMeInChannel = createSelector(
	[
		getUsersClanState,
		selectCurrentUserId,
		(state: RootState) => state.clans.currentClanId as string,
		(_: RootState, channelId?: string | null) => channelId
	],
	(state, userId, clanId, channelId) => {
		if (!channelId) return false;
		const clan = state.byClans?.[clanId];
		if (!clan?.entities) return false;
		return selectById(clan.entities, userId)?.ban_list?.[channelId] ?? clan.bansByUserId?.[userId]?.[channelId];
	}
);

export const selectBanMemberByChannelId = createSelector(
	[getUsersClanState, (state: RootState) => state.clans.currentClanId as string, (_: RootState, channelId: string) => channelId],
	(state, clanId, channelId) => {
		const clanState = state.byClans?.[clanId]?.entities;
		if (!clanState) return [];
		return selectAll(state.byClans?.[clanId]?.entities).filter((user) => user.ban_list?.[channelId]);
	}
);

type ProUserRootState = {
	[ACCOUNT_FEATURE_KEY]?: AccountState;
	[USERS_CLANS_FEATURE_KEY]?: UsersClanState;
	[DECORATIONS_FEATURE_KEY]?: DecorationsState;
	clans?: { currentClanId?: string | null };
};

const EMPTY_PRO_USER_SET: ReadonlySet<string> = new Set();

export const selectProUserIdSet = createSelector(
	[(state: ProUserRootState) => state[USERS_CLANS_FEATURE_KEY]?.byClans],
	(byClans): ReadonlySet<string> => {
		if (!byClans) return EMPTY_PRO_USER_SET;
		const ids = new Set<string>();
		for (const clanId of Object.keys(byClans)) {
			const clan = byClans[clanId];
			const entities = clan?.entities?.entities;
			if (entities) {
				for (const memberId of Object.keys(entities)) {
					if (readProPlan(entities[memberId]?.user)) {
						ids.add(memberId);
					}
				}
			}
			const profileCache = clan?.profileCache;
			if (profileCache) {
				for (const memberId of Object.keys(profileCache)) {
					if (readProPlan(profileCache[memberId]?.user)) {
						ids.add(memberId);
					}
				}
			}
		}
		return ids;
	}
);

export const selectIsProUser = (state: ProUserRootState, userId?: string): boolean => {
	if (!userId) return false;
	const accountProfile = state[ACCOUNT_FEATURE_KEY]?.userProfile;
	if (accountProfile?.user?.id === userId) {
		return Boolean(readProPlan(accountProfile) || readProPlan(accountProfile?.user));
	}
	if (selectUserDecorationPro(state, userId) === true) {
		return true;
	}
	const byClans = state[USERS_CLANS_FEATURE_KEY]?.byClans;
	if (!byClans) return false;
	const currentClanId = state.clans?.currentClanId;
	if (currentClanId) {
		const currentClan = byClans[currentClanId];
		const currentMember = currentClan?.entities?.entities?.[userId] ?? currentClan?.profileCache?.[userId];
		const currentPro = readProPlan(currentMember?.user);
		if (currentPro !== undefined) {
			return Boolean(currentPro);
		}
	}
	return selectProUserIdSet(state).has(userId);
};

export const selectNameBadge = (state: ProUserRootState, userId?: string): string => {
	const clanBadge = selectUserDecorationMessageClanBadge(state, userId);
	if (clanBadge) return clanBadge;
	return selectUserDecorationShowProBadge(state, userId) && selectIsProUser(state, userId) ? NAME_BADGE_PRO : '';
};
