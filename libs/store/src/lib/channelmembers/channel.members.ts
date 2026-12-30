import { captureSentryError } from '@mezon/logger';
import {
	EOverriddenPermission,
	type BanClanUsers,
	type IChannelMember,
	type LoadingStatus,
	type RemoveChannelUsers,
	type UsersClanEntity
} from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSelectorCreator, createSlice, weakMapMemoize } from '@reduxjs/toolkit';
import type { ChannelUserListChannelUser, StatusPresenceEvent } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import { accountActions, selectAllAccount } from '../account/account.slice';
import type { CacheMetadata } from '../cache-metadata';
import { clearApiCallTracker, createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import { cdnSignatureActions } from '../cdnSignature/cdnSignature.slice';
import {
	USERS_CLANS_FEATURE_KEY,
	selectAllUserClans,
	selectClanMemberPointEntities,
	selectMemberClanByUserId,
	selectOnlineUserIdsSet,
	usersClanActions
} from '../clanMembers/clan.members';
import type { DirectEntity } from '../direct/direct.slice';
import { selectDirectMessageEntities } from '../direct/direct.slice';
import type { MezonValueContext } from '../helpers';
import { ensureSession, ensureSocket, fetchDataWithSocketFallback, getMezonCtx } from '../helpers';
import { notificationSettingActions } from '../notificationSetting/notificationSettingChannel.slice';
import { selectMaxPermissionForChannel } from '../policies/overriddenPolicies.slice';
import type { RootState } from '../store';
import { selectMemberByGroupId } from './AllUsersChannelByAddChannel.slice';
export const CHANNEL_MEMBERS_FEATURE_KEY = 'channelMembers';

/*
 * Update these interfaces according to your requirements.
 */

type IMemberAddedByUserId = {
	id?: string;
	addedBy?: string;
};

export interface ChannelMembersEntity extends IChannelMember {
	id: string; // Primary ID
	name?: string;
	type?: number;
}

export interface ChannelMemberAvatar {
	avatar: string;
	name: string;
}

export interface ChannelMembersState extends EntityState<ChannelMembersEntity, string> {
	loadingStatus: LoadingStatus;
	error?: string | null;
	currentChannelId?: string | null;
	followingUserIds?: string[];
	onlineStatusUser: Record<string, boolean>;
	customStatusUser: Record<string, { status: string; time_reset?: number; no_clear?: boolean }>;
	toFollowUserIds: string[];
	memberChannels: Record<
		string,
		EntityState<ChannelMembersEntity, string> & {
			id: string;
			cache?: CacheMetadata;
			memberAddedByUserId?: Record<string, IMemberAddedByUserId>;
		}
	>;
	dmGroupUsers?: ChannelUserListChannelUser[];
	bannedUserIds: Record<string, string[]>;
}

export const mapUserIdToEntity = (userId: string, username: string, online: boolean) => {
	return { username, id: userId, online };
};

export interface ChannelMemberRootState {
	[CHANNEL_MEMBERS_FEATURE_KEY]: ChannelMembersState;
}

export const channelMembersAdapter = createEntityAdapter<ChannelMembersEntity>();

export const fetchChannelMembersCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	channelId: string,
	channelType: ChannelType,
	noCache = false
) => {
	const currentState = getState();
	const channelMembersState = currentState[CHANNEL_MEMBERS_FEATURE_KEY];

	const apiKey = createApiKey('fetchChannelMembers', clanId, channelId, channelType, ensuredMezon.session?.token || '');

	const shouldForceCall = shouldForceApiCall(apiKey, channelMembersState?.memberChannels?.[channelId]?.cache, noCache);

	if (!shouldForceCall) {
		const cachedChannelData = channelMembersState.memberChannels[channelId];
		return {
			channel_users:
				cachedChannelData.ids?.map((item) => {
					const entity = cachedChannelData.entities?.[item];
					return entity
						? {
								user_id: item,
								clan_nick: entity.clan_nick,
								clan_avatar: entity.clan_avatar,
								clan_id: entity.clan_id,
								role_id: entity.role_id
							}
						: { user_id: item };
				}) || [],
			time: Date.now(),
			fromCache: true
		};
	}

	const response = await fetchDataWithSocketFallback(
		ensuredMezon,
		{
			api_name: 'ListChannelUsers',
			list_channel_users_req: {
				channel_id: channelId,
				limit: 2000,
				clan_id: clanId,
				channel_type: channelType,
				state: 1
			}
		},
		(session) => ensuredMezon.client.listChannelUsers(session, clanId, channelId, channelType, 1, 2000, ''),
		'channel_user_list'
	);

	markApiFirstCalled(apiKey);

	return {
		...response,
		time: Date.now(),
		fromCache: false
	};
};

type fetchChannelMembersPayload = {
	clanId: string;
	channelId: string;
	noCache?: boolean;
	channelType: ChannelType;
	repace?: boolean;
};

export const fetchChannelMembers = createAsyncThunk(
	'channelMembers/fetchChannelMembers',
	async ({ clanId, channelId, noCache, channelType, repace = false }: fetchChannelMembersPayload, thunkAPI) => {
		try {
			const currentState = thunkAPI.getState() as RootState;
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			if (noCache) {
				const apiKey = createApiKey(
					'fetchChannelMembers',
					clanId,
					channelId,
					channelType,
					mezon.session?.token || currentState.auth?.session?.token || ''
				);
				clearApiCallTracker(apiKey);
				thunkAPI.dispatch(channelMembersActions.invalidateChannelCache(channelId));
			}

			const state = thunkAPI.getState() as RootState;
			const currentChannel = state?.channels?.byClans?.[clanId as string]?.entities?.entities[channelId] || {};

			if (currentChannel?.parent_id && currentChannel.parent_id !== '0' && !state?.channelMembers?.entities?.[currentChannel.parent_id]) {
				const response = await fetchChannelMembersCached(
					thunkAPI.getState as () => RootState,
					mezon,
					clanId,
					currentChannel.parent_id,
					channelType
				);

				if (!response.fromCache && !response.fromCache) {
					thunkAPI.dispatch(
						channelMembersActions.setMemberChannels({ channelId: currentChannel.parent_id, members: response.channel_users ?? [] })
					);
				}
			}

			const response = await fetchChannelMembersCached(thunkAPI.getState as () => RootState, mezon, clanId, channelId, channelType, noCache);

			if (response.fromCache && response.channel_users) {
				return { channel_users: response.channel_users || [], fromCache: true, channelId };
			}

			if (!response.channel_users) {
				return { channel_users: [], fromCache: false, channelId };
			}

			if (repace) {
				thunkAPI.dispatch(channelMembersActions.removeUserByChannel(channelId));
			}
			const overriddenPermissions = selectMaxPermissionForChannel(thunkAPI.getState() as RootState, channelId || '');
			if (overriddenPermissions[EOverriddenPermission.sendMessage]) {
				thunkAPI.dispatch(usersClanActions.upsertBanFromChannel({ channelId, clanId, users: response.channel_users }));
			}
			thunkAPI.dispatch(channelMembersActions.setMemberChannels({ channelId, members: response.channel_users }));
			return { channel_users: response.channel_users, fromCache: false, channelId };
		} catch (error) {
			captureSentryError(error, 'channelMembers/fetchChannelMembers');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const updateStatusUser = createAsyncThunk('channelMembers/fetchUserStatus', async (statusPresence: StatusPresenceEvent, thunkAPI) => {
	if (statusPresence?.leaves?.length) {
		for (const leave of statusPresence.leaves) {
			const userId = leave.user_id;
			const isMobile = leave.is_mobile;
			thunkAPI.dispatch(channelMembersActions.setStatusUser({ userId, online: false, isMobile }));
		}
	}
	if (statusPresence?.joins?.length) {
		for (const join of statusPresence.joins) {
			const userId = join.user_id;
			const isMobile = join.is_mobile;
			thunkAPI.dispatch(channelMembersActions.setStatusUser({ userId, online: true, isMobile }));
		}
	}
});

export const removeMemberChannel = createAsyncThunk(
	'channelMembers/removeChannelUser',
	async ({ channelId, userIds, kickMember = true }: RemoveChannelUsers & { kickMember?: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.removeChannelUsers(mezon.session, channelId, userIds);
			if (!response) {
				return;
			}
			if (kickMember) {
				await thunkAPI.dispatch(fetchChannelMembers({ clanId: '', channelId, noCache: true, channelType: ChannelType.CHANNEL_TYPE_CHANNEL }));
				return;
			} else {
				thunkAPI.dispatch(notificationSettingActions.removeNotiSetting(channelId));
				thunkAPI.dispatch(cdnSignatureActions.removeByChannelId(channelId));
			}

			return true;
		} catch (error) {
			captureSentryError(error, 'channelMembers/removeChannelUser');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

type UpdateCustomStatus = {
	clanId: string;
	customStatus: string;
	minutes: number;
	noClear: boolean;
	isMobile?: boolean;
};

export const updateCustomStatus = createAsyncThunk(
	'channelMembers/updateCustomStatusUser',
	async ({ clanId, customStatus, minutes, noClear, isMobile = false }: UpdateCustomStatus, thunkAPI) => {
		try {
			const mezon = await ensureSocket(getMezonCtx(thunkAPI));
			if (minutes === 0 && !isMobile) {
				const now = new Date();
				const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
				const timeDifference = endOfDay.getTime() - now.getTime();
				minutes = Math.floor(timeDifference / (1000 * 60));
			}
			const response = await mezon.client.updateUserCustomStatus(mezon.session, {
				status: customStatus,
				minutes,
				until_turn_on: noClear
			});

			const state = thunkAPI.getState() as RootState;
			const userId = state.account?.userProfile?.user?.id;

			thunkAPI.dispatch(accountActions.setCustomStatus(customStatus));

			if (userId) {
				thunkAPI.dispatch(
					usersClanActions.updateUserStatus({
						userId,
						user_status: customStatus
					})
				);
			}

			if (response) {
				return {
					status: customStatus,
					user_id: userId || '',
					time_reset: minutes,
					no_clear: noClear
				};
			}
		} catch (error) {
			captureSentryError(error, 'channelMembers/updateCustomStatusUser');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const banUserChannel = createAsyncThunk(
	'channelMembers/banUserChannel',
	async ({ clanId, channelId, userIds, banTime }: BanClanUsers & { banTime?: number }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.banClanUsers(mezon.session, clanId, channelId, userIds, banTime);
			if (!response) {
				return;
			}
			thunkAPI.dispatch(usersClanActions.addBannedUser({ clanId, channelId, userIds, banner_id: '', ban_time: banTime }));
			return true;
		} catch (error) {
			captureSentryError(error, 'channelMembers/banUserChannel');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const unbanUserChannel = createAsyncThunk(
	'channelMembers/unbanUserChannel',
	async ({ clanId, channelId, userIds }: BanClanUsers, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.unbanClanUsers(mezon.session, clanId, channelId, userIds);
			if (!response) {
				return;
			}
			thunkAPI.dispatch(usersClanActions.removeBannedUser({ clanId, channelId, userIds }));
			return true;
		} catch (error) {
			captureSentryError(error, 'channelMembers/unbanUserChannel');
			return thunkAPI.rejectWithValue(error);
		}
	}
);
export const checkBanInChannelCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	channelId: string,
	userId: string,
	noCache = false
) => {
	const currentState = getState();
	const clanMemberState = currentState[USERS_CLANS_FEATURE_KEY];

	const apiKey = createApiKey('checkBanInChannel', clanId, channelId, ensuredMezon.session?.token || '');

	const shouldForceCall = shouldForceApiCall(apiKey, clanMemberState.byClans?.[clanId]?.cache, noCache);

	if (!shouldForceCall) {
		const cachedBan =
			clanMemberState.byClans?.[clanId]?.entities?.entities?.[userId]?.ban_list?.[channelId] ??
			clanMemberState.byClans?.[clanId]?.bansByUserId?.[userId]?.[channelId];
		const now = Date.now();
		const expiredInCache =
			Boolean(cachedBan) && typeof cachedBan?.ban_time === 'number' && Number.isFinite(cachedBan.ban_time) && cachedBan.ban_time <= now;
		if (!cachedBan || expiredInCache) {
			return {
				isBan: false,
				time: undefined,
				fromCache: true,
				expiredInCache
			};
		}
		const remainingSec =
			typeof cachedBan.ban_time === 'number' && Number.isFinite(cachedBan.ban_time)
				? Math.max(1, Math.ceil((cachedBan.ban_time - now) / 1000))
				: Infinity;
		return {
			isBan: true,
			time: remainingSec,
			fromCache: true,
			expiredInCache: false
		};
	}

	const response = await ensuredMezon.client.isBanned(ensuredMezon.session, channelId);

	markApiFirstCalled(apiKey);

	return {
		isBan: response.is_banned || false,
		time: !response.is_banned ? undefined : response.expired_ban_time || Infinity,
		fromCache: false,
		expiredInCache: false
	};
};
export const checkBanInChannel = createAsyncThunk(
	'channelMembers/checkBanInChannel',
	async ({ clanId, channelId, noCache = false }: { clanId: string; channelId: string; noCache?: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as RootState;
			const userId = state.account?.userProfile?.user?.id || state.auth?.session?.user_id;
			if (!userId) {
				return;
			}
			const response = await checkBanInChannelCached(thunkAPI.getState as () => RootState, mezon, clanId, channelId, userId, noCache);
			if (!response) {
				return;
			}
			if (response.fromCache) {
				if (response.expiredInCache) {
					thunkAPI.dispatch(usersClanActions.removeBannedUser({ clanId, channelId, userIds: [userId] }));
				}
				return true;
			}
			if (response.isBan) {
				thunkAPI.dispatch(usersClanActions.addBannedUser({ clanId, channelId, userIds: [userId], banner_id: '', ban_time: response.time }));
			} else {
				thunkAPI.dispatch(usersClanActions.removeBannedUser({ clanId, channelId, userIds: [userId] }));
			}
			return true;
		} catch (error) {
			captureSentryError(error, 'channelMembers/checkBanInChannel');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const initialChannelMembersState: ChannelMembersState = channelMembersAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null,
	onlineStatusUser: {},
	toFollowUserIds: [],
	customStatusUser: {},
	memberChannels: {},
	userRemoved: {},
	userRemovedClan: {},
	bannedUserIds: {}
});

export type StatusUserArgs = {
	userId: string;
	online: boolean;
	isMobile: boolean;
};

export type CustomStatusUserArgs = {
	userId: string;
	customStatus: string;
};

export const channelMembers = createSlice({
	name: CHANNEL_MEMBERS_FEATURE_KEY,
	initialState: initialChannelMembersState,
	reducers: {
		remove: (state, action: PayloadAction<{ channelId: string; userId: string }>) => {
			const { channelId, userId } = action.payload;
			const channelEntity = state.memberChannels[channelId];

			if (channelEntity) {
				const memberIds = (channelEntity.ids || []).filter((id) => id !== userId);
				state.memberChannels[channelId].ids = memberIds;
				if (state.memberChannels[channelId].entities) {
					delete state.memberChannels[channelId].entities[userId];
				}
			}
		},
		removeUserByChannel: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			const channelEntity = state.memberChannels[channelId];
			if (channelEntity) {
				channelEntity.ids = [];
				channelEntity.entities = {};
			}
		},
		setFollowingUserIds: (state: ChannelMembersState, action: PayloadAction<string[]>) => {
			state.followingUserIds = action.payload;
		},
		setStatusUser: (state, action: PayloadAction<StatusUserArgs>) => {
			state.onlineStatusUser[action.payload.userId] = action.payload.online;
		},
		setMemberChannels: (state, action: PayloadAction<{ channelId: string; members: ChannelUserListChannelUser[] }>) => {
			const { channelId, members } = action.payload;
			if (!state.memberChannels[channelId]) {
				state.memberChannels[channelId] = {
					...channelMembersAdapter.getInitialState(),
					id: channelId
				};
			}
			const memberIds = members.map((member) => member.user_id as string);

			const entities: Record<string, ChannelMembersEntity> = {};
			const memberAddedByUserId: Record<string, IMemberAddedByUserId> = {};
			const membersBanned = new Set<string>();

			members.forEach((member) => {
				if (member?.user_id) {
					entities[member.user_id] = {
						...member,
						id: member.user_id,
						user: {
							id: member.user_id,
							display_name: member.clan_nick,
							username: '',
							avatar_url: member.clan_avatar
						}
					};
					memberAddedByUserId[member.user_id] = {
						id: member.user_id,
						addedBy: member.added_by
					};
				}
				if (member.is_banned && member.user_id) {
					membersBanned.add(member.user_id);
				}
			});
			state.memberChannels[channelId] = {
				...state.memberChannels[channelId],
				ids: [...new Set(memberIds)],
				entities,
				memberAddedByUserId
			};
			state.bannedUserIds[channelId] = [...membersBanned];
		},
		addNewMember: (state, action: PayloadAction<{ channel_id: string; user_ids: string[]; addedByUserId?: string }>) => {
			const payload = action.payload;
			const userIds = payload.user_ids;
			const channelId = payload.channel_id;
			const addedByUserId = payload?.addedByUserId;

			if (!state?.memberChannels?.[channelId]) {
				state.memberChannels[channelId] = {
					...channelMembersAdapter.getInitialState(),
					id: channelId,
					memberAddedByUserId: state.memberChannels[channelId]?.memberAddedByUserId || {}
				};
			}
			userIds.forEach((userId) => {
				if (!state.memberChannels[channelId]?.ids.includes(userId) && userId !== process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID) {
					state.memberChannels[channelId].ids.push(userId);
					if (addedByUserId && state?.memberChannels?.[channelId]?.memberAddedByUserId) {
						if (!state?.memberChannels[channelId]?.memberAddedByUserId) {
							state.memberChannels[channelId].memberAddedByUserId = {};
						}
						const isExist = state.memberChannels[channelId].memberAddedByUserId?.[userId];
						if (!isExist && state.memberChannels[channelId].memberAddedByUserId) {
							state.memberChannels[channelId].memberAddedByUserId = {
								...state.memberChannels[channelId].memberAddedByUserId,
								[userId]: {
									id: userId,
									addedBy: addedByUserId
								}
							};
						}
					}
				}
			});
		},
		removeUserByUserIdAndClan: (state, action: PayloadAction<{ userId: string; channelIds: string[]; clanId: string }>) => {
			const { userId, channelIds } = action.payload;

			channelIds.forEach((channelId) => {
				const channelEntity = state.memberChannels[channelId];
				if (channelEntity) {
					state.memberChannels[channelId].ids = channelEntity.ids.filter((id) => id !== userId);
					if (state.memberChannels[channelId].entities) {
						delete state.memberChannels[channelId].entities[userId];
					}
				}
			});
		},
		invalidateChannelCache: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			if (state.memberChannels[channelId]?.cache) {
				delete state.memberChannels[channelId].cache;
			}
		},
		switchChannelOutPrivate: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			if (state.memberChannels[channelId]) {
				delete state.memberChannels[channelId];
			}
		},
		setCustomStatusUser: (state, action: PayloadAction<{ userId: string; status: string; time_reset?: number; no_clear?: boolean }>) => {
			const { userId, status, time_reset, no_clear } = action.payload;
			state.customStatusUser[userId] = { status, time_reset, no_clear };
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchChannelMembers.pending, (state: ChannelMembersState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(
				fetchChannelMembers.fulfilled,
				(
					state: ChannelMembersState,
					action: PayloadAction<{ channel_users: ChannelUserListChannelUser[]; fromCache: boolean; channelId: string }>
				) => {
					const { channel_users, fromCache, channelId } = action.payload;

					if (channel_users !== null) {
						state.loadingStatus = 'loaded';

						if (!fromCache && state.memberChannels[channelId]) {
							state.memberChannels[channelId].cache = createCacheMetadata();
						}
					} else {
						state.loadingStatus = 'not loaded';
					}
				}
			)
			.addCase(fetchChannelMembers.rejected, (state: ChannelMembersState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(updateCustomStatus.fulfilled, (state: ChannelMembersState, action) => {
				if (action.payload) {
					state.customStatusUser[action.payload?.user_id] = {
						status: action.payload.status,
						time_reset: action.payload.time_reset,
						no_clear: action.payload.no_clear
					};
				}
			});
	}
});

export const channelMembersReducer = channelMembers.reducer;

/*
 * Export action creators to be dispatched. For use with the `useDispatch` hook.
 *
 * e.g.
 * ```
 * import React, { useEffect } from 'react';
 * import { useDispatch } from 'react-redux';
 *
 * // ...
 *
 * const dispatch = useDispatch();
 * useEffect(() => {
 *   dispatch(channelMembersActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */
export const channelMembersActions = {
	...channelMembers.actions,
	fetchChannelMembers,
	updateStatusUser,
	removeMemberChannel,
	updateCustomStatus,
	banUserChannel,
	unbanUserChannel,
	checkBanInChannel
};

/*
 * Export selectors to query state. For use with the `useSelector` hook.
 *
 * e.g.
 * ```
 * import { useSelector } from 'react-redux';
 *
 * // ...
 *
 * const entities = useSelector(fetchChannelMembers);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#useselector
 */

export const getChannelMembersState = (rootState: { [CHANNEL_MEMBERS_FEATURE_KEY]: ChannelMembersState }): ChannelMembersState => {
	return rootState[CHANNEL_MEMBERS_FEATURE_KEY];
};

export const selectMemberCustomStatus = createSelector(getChannelMembersState, (state) => state.customStatusUser);
export const selectMemberCustomStatusById = createSelector(
	[selectMemberCustomStatus, (_: RootState, userId: string) => userId],
	(customStatusUser, userId) => customStatusUser[userId]
);

export const selectMemberIdsByChannelId = createSelector(
	[getChannelMembersState, (state, channelId: string) => channelId],
	(getChannelMembersState, channelId) => {
		return getChannelMembersState?.memberChannels?.[channelId]?.ids;
	}
);

export const selectChannelMemberEntitiesByChannelId = createSelector(
	[getChannelMembersState, (_state: RootState, channelId: string) => channelId],
	(channelMembersState, channelId) => {
		return channelMembersState?.memberChannels?.[channelId]?.entities;
	}
);

export const selectChannelMemberByUserId = (state: RootState, channelId: string, userId: string) => {
	return selectMemberClanByUserId(state, userId) ?? state?.[CHANNEL_MEMBERS_FEATURE_KEY]?.memberChannels?.[channelId]?.entities?.[userId];
};

function resolveChannelMemberEntity(
	usersClanEntities: Record<string, UsersClanEntity>,
	channelEntities: Record<string, ChannelMembersEntity> | undefined,
	id: string,
	channelId: string
): ChannelMembersEntity | undefined {
	const base = usersClanEntities[id] ?? channelEntities?.[id];
	if (!base) return undefined;
	return {
		...base,
		channelId,
		userChannelId: channelId
	};
}

export const selectMemberCustomStatusByUserId = createSelector(
	[
		selectClanMemberPointEntities,
		selectMemberCustomStatus,
		(state: RootState, userId: string) => {
			return userId;
		}
	],
	(usersClanEntities, usersStatus, userId) => {
		const userClan = usersClanEntities[userId];
		return usersStatus?.[userId]?.status || userClan?.user?.user_status || '';
	}
);

export const selectGroupMembersEntities = createSelector([selectMemberByGroupId], (groupMembers): Record<string, ChannelMembersEntity> => {
	if (!groupMembers) return {};

	const groupMembersEntities = groupMembers.reduce<Record<string, ChannelMembersEntity>>((acc, member) => {
		acc[member.id as string] = member;
		return acc;
	}, {});
	return groupMembersEntities;
});

export const selectMemberGroupByUserId = createSelector(
	[(state: any, channelId: string) => selectMemberByGroupId(state, channelId), (_: any, __: string, userId: string) => userId],
	(users, userId): ChannelMembersEntity | undefined => {
		if (!users || !userId) return undefined;

		const index = users.findIndex((user) => user.id === userId);
		if (index === -1) return undefined;

		return users[index] as ChannelMembersEntity;
	}
);

export const selectAllChannelMembers = createSelector(
	[
		selectMemberIdsByChannelId,
		selectChannelMemberEntitiesByChannelId,
		selectAllUserClans,
		selectClanMemberPointEntities,
		selectMemberByGroupId,
		(state: RootState, channelId: string) => {
			const currentClanId = state.clans?.currentClanId;
			const channel = state?.channels?.byClans?.[currentClanId as string]?.entities?.entities?.[channelId];
			const isPrivate = channel?.channel_private;
			const parentId = channel?.parent_id;
			const isDm = state.direct?.currentDirectMessageId === channelId || '';
			return `${channelId},${isPrivate},${isDm},${parentId}`;
		}
	],
	(channelMembers, channelEntities, allUserClans, usersClanEntities, directs, payload) => {
		const [channelId, isPrivate, isDm, parentId] = payload.split(',');

		const membersOfChannel: ChannelMembersEntity[] = [];
		if (isDm) return directs || [];

		const isChannelScoped = isPrivate === '1' || (parentId !== '0' && parentId !== '');
		if (!isChannelScoped && !allUserClans?.length) return membersOfChannel;

		const ids = isChannelScoped ? channelMembers : allUserClans.map((u: any) => u.id);

		if (!ids?.length) return membersOfChannel;

		const result: ChannelMembersEntity[] = [];

		ids.forEach((id: string) => {
			const resolved = resolveChannelMemberEntity(usersClanEntities, channelEntities, id, channelId);
			if (resolved) {
				result.push(resolved);
			}
		});
		return result;
	}
);
export const selectAllChannelMembersClan = createSelector(
	[
		selectMemberIdsByChannelId,
		selectChannelMemberEntitiesByChannelId,
		selectAllUserClans,
		selectClanMemberPointEntities,
		(state: RootState, channelId: string) => {
			const currentClanId = state.clans?.currentClanId;
			const channel = state?.channels?.byClans?.[currentClanId as string]?.entities?.entities?.[channelId];
			const isPrivate = channel?.channel_private;
			const parentId = channel?.parent_id;
			const creatorId = channel?.creator_id;
			return `${channelId},${isPrivate},${parentId},${creatorId || ''}`;
		}
	],
	(channelMembers, channelEntities, allUserClans, usersClanEntities, payload) => {
		const [channelId, isPrivate, parentId] = payload.split(',');
		const membersOfChannel: ChannelMembersEntity[] = [];

		const isChannelScoped = isPrivate === '1' || (parentId !== '0' && parentId !== '');
		if (!isChannelScoped && !allUserClans?.length) return membersOfChannel;

		const ids = isChannelScoped ? channelMembers : allUserClans.map((u: any) => u.id);

		if (!ids?.length) return membersOfChannel;

		return ids
			.map((id: string) => resolveChannelMemberEntity(usersClanEntities, channelEntities, id, channelId))
			.filter((member): member is ChannelMembersEntity => Boolean(member));
	}
);

export const selectMemberByUsername = createSelector(
	[
		selectMemberIdsByChannelId,
		selectChannelMemberEntitiesByChannelId,
		selectClanMemberPointEntities,
		(state: RootState, channelId: string, username: string) => {
			const currentClanId = state.clans?.currentClanId;
			const channel = state.channels?.byClans[currentClanId as string]?.entities?.entities?.[channelId];
			const isPrivate = channel?.channel_private;
			const parentId = channel?.parent_id;
			return `${channelId},${isPrivate},${parentId},${username}`;
		}
	],
	(channelMembers, channelEntities, usersClanEntities, payload) => {
		const [channelId, isPrivate, parentId, username] = payload.split(',');
		const isChannelScoped = isPrivate === '1' || (parentId !== '0' && parentId !== '');
		const ids = isChannelScoped ? channelMembers : Object.keys(usersClanEntities);
		if (!ids?.length) return null;
		for (const id of ids) {
			const member = resolveChannelMemberEntity(usersClanEntities, channelEntities, id, channelId);
			if (member && member.user?.username === username) {
				return member;
			}
		}

		return null;
	}
);

export const selectAllChannelMemberIds = createSelector(
	[
		getChannelMembersState,
		selectAllUserClans,
		selectMemberByGroupId,
		(state: RootState, channelId: string, isDm?: boolean) => {
			const currentClanId = state.clans?.currentClanId;
			const channel = state.channels?.byClans[currentClanId as string]?.entities?.entities?.[channelId];
			const isPrivate = channel?.channel_private;
			const parentId = channel?.parent_id;
			return `${channelId},${isPrivate},${isDm ? 1 : ''},${parentId}`;
		}
	],
	(channelMembersState, allUserClans, directs, payload) => {
		const [channelId, isPrivate, isDm, parentId] = payload.split(',');
		if (isDm) return directs;
		const memberIds =
			isPrivate === '1' || (parentId !== '0' && parentId !== '')
				? channelMembersState.memberChannels[channelId]?.ids || []
				: allUserClans.map((u: any) => u.id);
		return memberIds;
	}
);

export const selectChannelMemberByUserIds = createSelector(
	[
		selectClanMemberPointEntities,
		selectDirectMessageEntities,
		selectAllAccount,
		selectGroupMembersEntities,
		(state, channelId: string, userIds?: string, isDm?: string) => {
			return `${channelId},${userIds},${isDm}`;
		}
	],
	(usersClanEntities, directs, currentUser, dmMembers, payload) => {
		const [channelId, userIds, isDm] = payload.split(',');

		const users = isDm ? directs : usersClanEntities;
		if (!userIds.trim() || !users) return [];
		const members: ChannelMembersEntity[] = [];
		userIds.split('/')?.forEach((userId) => {
			const userInfo = users[isDm ? channelId : userId];
			if (!userInfo) return;
			if (isDm) {
				if (currentUser?.user?.id === userId) {
					members.push({
						...currentUser,
						channelId,
						userChannelId: channelId,
						id: currentUser?.user?.id as string
					} as ChannelMembersEntity);
					return;
				}
				const { channel_label, user_ids, onlines, usernames, display_names } = userInfo as DirectEntity;
				const currentUserIndex = Array.isArray(user_ids) ? user_ids.findIndex((id) => id === userId) : -1;
				if (currentUserIndex === -1) return;
				members.push({
					channelId,
					userChannelId: channelId,
					user: {
						online: onlines?.[currentUserIndex],
						...dmMembers?.[userId]?.user,
						display_name: display_names?.[currentUserIndex],
						username: usernames?.[currentUserIndex]
					},
					id: userId
				} as ChannelMembersEntity);
			} else {
				members.push({
					channelId,
					userChannelId: channelId,
					...userInfo,
					id: userInfo?.id
				} as ChannelMembersEntity);
			}
		});
		return members as ChannelMembersEntity[];
	}
);

export const selectAllMembersInClan = createSelector([selectAllUserClans], (allUserClans) => {
	return allUserClans;
});

export const selectUserAddedByUserId = createSelector(
	[
		getChannelMembersState,
		selectAllChannelMembers,
		selectClanMemberPointEntities,
		(_state: RootState, channelId: string, userId: string) => `${channelId}\0${userId}`
	],
	(channelMembersState, channelMembers, usersClanEntities, key) => {
		const [channelId, userId] = key.split('\0');
		const memberChannelsData = channelMembersState.memberChannels[channelId];
		const addedByInfo = memberChannelsData?.memberAddedByUserId?.[userId];

		if (!addedByInfo?.addedBy) {
			return null;
		}

		const addedByUser = channelMembers.find((member) => member.id === addedByInfo.addedBy) ?? usersClanEntities?.[addedByInfo.addedBy];

		if (!addedByUser) {
			return null;
		}

		return {
			id: addedByInfo.addedBy,
			username: addedByUser.user?.username,
			display_name: addedByUser.user?.display_name
		};
	}
);

const createCachedSelector = createSelectorCreator({
	memoize: weakMapMemoize,
	argsMemoize: weakMapMemoize
});

const getMemberName = (user: UsersClanEntity) =>
	user.clan_nick?.toLowerCase() || user.user?.display_name?.toLowerCase() || user.user?.username?.toLowerCase() || '';

const getChannelPrivacyMeta = (state: RootState, channelId?: string | null) => {
	const currentClanId = state.clans?.currentClanId;
	const channel = channelId ? state?.channels?.byClans?.[currentClanId as string]?.entities?.entities?.[channelId] : undefined;
	return `${channel?.channel_private},${channel?.parent_id}`;
};

const useChannelFilterFromMeta = (privacyMeta: string) => {
	const [isPrivate, parentId] = privacyMeta.split(',');
	return isPrivate === '1' || Boolean(parentId && parentId !== '0' && parentId !== '');
};

export const selectIsPublicClanMemberList = createSelector(
	[getChannelPrivacyMeta, (_state: RootState, channelId?: string | null) => channelId],
	(privacyMeta, channelId) => {
		if (!channelId) return false;
		return !useChannelFilterFromMeta(privacyMeta);
	}
);

export const selectChannelMembersSortedByName = createCachedSelector(
	selectMemberIdsByChannelId,
	selectChannelMemberEntitiesByChannelId,
	selectAllUserClans,
	selectClanMemberPointEntities,
	getChannelPrivacyMeta,
	(channelMemberIds, channelEntities, allClanMembers, entities, privacyMeta) => {
		const useChannelFilter = useChannelFilterFromMeta(privacyMeta);

		const memberPool: UsersClanEntity[] = useChannelFilter
			? ((channelMemberIds || []).map((id) => entities[id] ?? channelEntities?.[id]).filter(Boolean) as UsersClanEntity[])
			: allClanMembers;

		return [...memberPool].sort((a, b) => getMemberName(a).localeCompare(getMemberName(b))).map((member) => member.id);
	}
);

export const selectChannelMembersSortedByStatus = createCachedSelector(
	selectChannelMembersSortedByName,
	selectOnlineUserIdsSet,
	(sortedMemberIds, onlineIds) => {
		const online: string[] = [];
		const offline: string[] = [];

		for (const memberId of sortedMemberIds) {
			if (onlineIds.has(memberId)) {
				online.push(memberId);
			} else {
				offline.push(memberId);
			}
		}

		return { online, offline };
	}
);
