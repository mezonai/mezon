import { captureSentryError } from '@mezon/logger';
import { TypeSearch, isCtrlkSearchTooShort, type IUserChannel, type LoadingStatus, type SearchItemProps } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiAllUsersAddChannelResponse, ApiSearchCtrlKRequest, ApiSearchCtrlKResponse, ApiSession, Client } from 'mezon-js';
import { profileBannerUpdated } from '../account/profileBanner.actions';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import { fetchUnknownUserDecorations } from '../decorations/decorations.slice';
import type { MezonValueContext } from '../helpers';
import { ensureSession, fetchDataWithSocketFallback, getMezonCtx } from '../helpers';
import type { RootState } from '../store';
import type { ChannelMembersEntity } from './channel.members';

export const ALL_USERS_BY_ADD_CHANNEL = 'allUsersByAddChannel';

/** Identity of a member added before the channel listing is fetched again, shaped like the listing's own columns. */
export type AddedChannelUserProfile = {
	username?: string;
	display_name?: string;
	avatar?: string;
};

type ChannelListingColumns = Pick<IUserChannel, 'user_ids' | 'usernames' | 'display_names' | 'avatars'>;

/**
 * The listing ships names and avatars as arrays parallel to `user_ids`. Members added locally are appended to `user_ids`
 * only, so a member the clan roster does not hold (it is capped at 1000) rendered as a bare id until the next fetch.
 * This writes their identity at the same index, padding any gap the listing left. The socket event for the same add can
 * append the id first, so an entry the listing counts but left blank is filled too; one it named is kept.
 */
export const withAddedProfiles = (
	existing: ChannelListingColumns | undefined,
	userIds: string[],
	profiles?: Record<string, AddedChannelUserProfile>
): Partial<ChannelListingColumns> => {
	if (!profiles || Object.keys(profiles).length === 0) return {};
	const known = existing?.user_ids?.length ?? 0;
	const usernames = [...(existing?.usernames ?? [])];
	const displayNames = [...(existing?.display_names ?? [])];
	const avatars = [...(existing?.avatars ?? [])];
	userIds.forEach((userId, index) => {
		const profile = profiles[userId];
		const named = !!(usernames[index] || displayNames[index] || avatars[index]);
		if (named || (index < known && !profile)) return;
		usernames[index] = profile?.username ?? '';
		displayNames[index] = profile?.display_name ?? '';
		avatars[index] = profile?.avatar ?? '';
	});
	const filled = (values: string[]) => Array.from(values, (value) => value ?? '');
	return { usernames: filled(usernames), display_names: filled(displayNames), avatars: filled(avatars) };
};

export interface UsersByAddChannelState extends EntityState<IUserChannel, string> {
	profileBanners?: Record<string, string>;
	loadingStatus: LoadingStatus;
	error?: string | null;
	cacheByChannels: Record<string, CacheMetadata>;
	userIdToChannelIds: Record<string, string[]>;
	listSearch: EntityState<SearchItemProps, string>;
	accessVersionByChannel: Record<string, number>;
}

export const UserChannelAdapter = createEntityAdapter({
	selectId: (userChannel: IUserChannel) => userChannel.channel_id || '0'
});

export const ItemSearchCtrlKAdapter = createEntityAdapter({
	selectId: (item: SearchItemProps) => item.id || '0'
});

export const initialUserChannelState: UsersByAddChannelState = UserChannelAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null,
	cacheByChannels: {},
	userIdToChannelIds: {},
	listSearch: ItemSearchCtrlKAdapter.getInitialState({}),
	accessVersionByChannel: {}
});

const cacheSearchKey = new Set<string>();

type SearchCtrlKOptions = { signal?: AbortSignal };

/**
 * mezon-js takes an options bag so a superseded keystroke can abandon its request
 * (`searchCtrlK(session, request, { signal })`). The installed build may predate that
 * parameter, which is why the call is typed here instead of relying on its signature.
 */
const searchCtrlKWithSignal = (
	client: Client,
	session: ApiSession,
	request: ApiSearchCtrlKRequest,
	options: SearchCtrlKOptions
): Promise<ApiSearchCtrlKResponse> =>
	(client.searchCtrlK as (session: ApiSession, request: ApiSearchCtrlKRequest, options?: SearchCtrlKOptions) => Promise<ApiSearchCtrlKResponse>)(
		session,
		request,
		options
	);

export const fetchUserChannelsCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	channelId: string,
	limit: number,
	noCache = false
) => {
	const currentState = getState();
	const userChannelsState = currentState[ALL_USERS_BY_ADD_CHANNEL];
	const apiKey = createApiKey('fetchUserChannels', channelId, limit, ensuredMezon.session?.token || '');
	const shouldForceCall = shouldForceApiCall(apiKey, userChannelsState?.cacheByChannels?.[channelId], noCache);
	if (!shouldForceCall) {
		const cachedData = userChannelsState.entities[channelId];
		return {
			...cachedData,
			time: Date.now(),
			fromCache: true
		};
	}

	const response = await fetchDataWithSocketFallback(
		ensuredMezon,
		{
			api_name: 'ListChannelUsersUC',
			list_channel_users_uc_req: {
				channel_id: channelId,
				limit
			}
		},
		(session) => ensuredMezon.client.listChannelUsersUC(session, channelId, limit),
		'channel_users_uc_list'
	);

	markApiFirstCalled(apiKey);

	return {
		...response,
		time: Date.now(),
		fromCache: false
	};
};

export const fetchUserChannels = createAsyncThunk(
	'allUsersByAddChannel/fetchUserChannels',
	async ({ channelId, noCache, isGroup = false }: { channelId: string; noCache?: boolean; isGroup?: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await fetchUserChannelsCached(thunkAPI.getState as () => RootState, mezon, channelId, 500, noCache);

			if (isGroup && response?.user_ids?.length) {
				thunkAPI.dispatch(fetchUnknownUserDecorations(response.user_ids));
			}

			if (response.fromCache || Date.now() - response.time > 1000) {
				return {
					channelId,
					user_ids: response,
					fromCache: response.fromCache || true
				};
			}

			return {
				channelId,
				user_ids: response,
				fromCache: false
			};
		} catch (error) {
			captureSentryError(error, 'allUsersByAddChannel/fetchUserChannels');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const fetchSearchCtrlK = createAsyncThunk(
	'allUsersByAddChannel/fetchSearchCtrlK',
	async ({ textSearch, signal }: { textSearch: string; signal?: AbortSignal }, thunkAPI) => {
		const typeSearch = textSearch.startsWith('@') ? 1 : textSearch.startsWith('#') ? 2 : 0;
		const textSearchValue = !typeSearch ? textSearch.trim() : textSearch.slice(1).trim();
		// The server rejects a one-character query: a 1-rune prefix matches nearly the whole
		// edge_ngram index, so asking would only spend a round trip on a 400.
		if (isCtrlkSearchTooShort(textSearchValue)) {
			return true;
		}
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			if (cacheSearchKey.has(textSearch)) {
				return true;
			}

			const response = await searchCtrlKWithSignal(
				mezon.client,
				mezon.session,
				{
					text: textSearchValue,
					type: typeSearch
				},
				{ signal }
			);

			if (cacheSearchKey.size >= 500) {
				cacheSearchKey.clear();
			}
			if (!typeSearch) {
				cacheSearchKey.add(`@${textSearch}`);
				cacheSearchKey.add(`#${textSearch}`);
			} else {
				cacheSearchKey.add(textSearch);
			}

			return response;
		} catch (error) {
			// An abandoned keystroke is not a failure: a newer request owns the result now.
			if ((error as { name?: string } | undefined)?.name === 'AbortError') {
				return true;
			}
			// Search-as-you-type: a rejection would reach the global error listener and cover the app with the
			// error modal. The local matches stay on screen and the next keystroke retries, since the key is not cached.
			captureSentryError(error, 'allUsersByAddChannel/fetchSearchCtrlK');
			return true;
		}
	}
);

export const userChannelsSlice = createSlice({
	name: ALL_USERS_BY_ADD_CHANNEL,
	initialState: initialUserChannelState,
	reducers: {
		add: UserChannelAdapter.addOne,
		upsertMany: UserChannelAdapter.upsertMany,
		remove: UserChannelAdapter.removeOne,
		update: UserChannelAdapter.updateOne,
		upsert: UserChannelAdapter.upsertOne,
		removeMany: UserChannelAdapter.removeMany,
		updateUserInfo: (state, action: PayloadAction<{ userId: string; displayName?: string; avatarUrl?: string }>) => {
			const { userId, displayName, avatarUrl } = action.payload;

			const channelIds = state.userIdToChannelIds[userId] || [];

			channelIds.forEach((channelId) => {
				const channel = state.entities[channelId];
				if (!channel?.user_ids) return;

				const userIndex = channel.user_ids.indexOf(userId);
				if (userIndex !== -1) {
					const changes: Partial<IUserChannel> = {};

					if (displayName !== undefined && channel.display_names) {
						const newDisplayNames = [...channel.display_names];
						newDisplayNames[userIndex] = displayName;
						changes.display_names = newDisplayNames;
					}
					if (avatarUrl !== undefined && channel.avatars) {
						const newAvatars = [...channel.avatars];
						newAvatars[userIndex] = avatarUrl;
						changes.avatars = newAvatars;
					}

					if (Object.keys(changes).length > 0) {
						UserChannelAdapter.updateOne(state, {
							id: channelId,
							changes
						});
					}
				}
			});
		},
		addUserChannel: (
			state,
			action: PayloadAction<{ channelId: string; userAdds: Array<string>; profiles?: Record<string, AddedChannelUserProfile> }>
		) => {
			const { channelId, userAdds, profiles } = action.payload;

			if (userAdds.length <= 0) return;

			const existingChannel = state.entities[channelId];

			if (existingChannel) {
				const updatedUserIds = Array.from(new Set([...(existingChannel?.user_ids || []), ...userAdds]));

				UserChannelAdapter.updateOne(state, {
					id: channelId,
					changes: {
						user_ids: updatedUserIds,
						...withAddedProfiles(existingChannel, updatedUserIds, profiles)
					}
				});
			} else {
				UserChannelAdapter.addOne(state, {
					id: channelId,
					channel_id: channelId,
					user_ids: userAdds,
					...withAddedProfiles(undefined, userAdds, profiles)
				});
			}

			userAdds.forEach((userId) => {
				if (!state.userIdToChannelIds[userId]) {
					state.userIdToChannelIds[userId] = [];
				}
				if (!state.userIdToChannelIds[userId].includes(channelId)) {
					state.userIdToChannelIds[userId].push(channelId);
				}
			});
		},
		removeUserChannel: (state, action: PayloadAction<{ channelId: string; userRemoves: Array<string> }>) => {
			const { channelId, userRemoves } = action.payload;

			if (userRemoves.length <= 0) return;
			const existingChannel = state.entities[channelId];

			if (existingChannel) {
				const user_ids = existingChannel.user_ids;
				const display_names = existingChannel.display_names;
				const usernames = existingChannel.usernames;
				const onlines = existingChannel.onlines;
				const avatars = existingChannel.avatars;
				userRemoves.forEach((user) => {
					const indexRemove = user_ids?.indexOf(user);
					if (indexRemove !== -1 && indexRemove !== undefined) {
						user_ids?.splice(indexRemove, 1);
						display_names?.splice(indexRemove, 1);
						usernames?.splice(indexRemove, 1);
						onlines?.splice(indexRemove, 1);
						avatars?.splice(indexRemove, 1);
					}
				});

				UserChannelAdapter.updateOne(state, {
					id: channelId,
					changes: {
						user_ids,
						display_names,
						avatars,
						onlines,
						usernames
					}
				});
			}

			userRemoves.forEach((userId) => {
				if (state.userIdToChannelIds[userId]) {
					state.userIdToChannelIds[userId] = state.userIdToChannelIds[userId].filter((id) => id !== channelId);
					if (state.userIdToChannelIds[userId].length === 0) {
						delete state.userIdToChannelIds[userId];
					}
				}
			});
			ItemSearchCtrlKAdapter.removeOne(state.listSearch, channelId);
		},
		// Access changed on the server (private <-> public): drop the list so the next read refetches it.
		invalidateUserChannel: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			state.entities[channelId]?.user_ids?.forEach((userId) => {
				const channelIds = state.userIdToChannelIds[userId]?.filter((id) => id !== channelId);
				if (channelIds?.length) {
					state.userIdToChannelIds[userId] = channelIds;
				} else {
					delete state.userIdToChannelIds[userId];
				}
			});
			UserChannelAdapter.removeOne(state, channelId);
			delete state.cacheByChannels[channelId];
		},
		// The server added or removed someone's access (as a member or through a role); an open Permissions view
		// rereads its lists, since the event names neither the role nor whether the user is a direct member.
		markAccessChanged: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			state.accessVersionByChannel[channelId] = (state.accessVersionByChannel[channelId] ?? 0) + 1;
		},
		removeOneCtrlK: (state, action: PayloadAction<{ channelId: string }>) => {
			const { channelId } = action.payload;

			if (!state.listSearch) return;

			ItemSearchCtrlKAdapter.removeOne(state.listSearch, channelId);
		}
	},
	extraReducers(builder) {
		builder
			.addCase(profileBannerUpdated, (state, action) => {
				const { userId, banner } = action.payload;
				if (userId && banner) {
					(state.profileBanners ??= {})[userId] = banner;
				}
			})
			.addCase(
				fetchUserChannels.fulfilled,
				(
					state: UsersByAddChannelState,
					action: PayloadAction<{ channelId: string; user_ids: ApiAllUsersAddChannelResponse; fromCache?: boolean }>
				) => {
					const { channelId, user_ids, fromCache } = action.payload;
					state.loadingStatus = 'loaded';

					if (!fromCache && user_ids) {
						const userIdsEntity = {
							id: channelId,
							...user_ids
						};
						UserChannelAdapter.upsertOne(state, userIdsEntity);
						state.cacheByChannels[channelId] = createCacheMetadata();

						// Update reverse lookup map
						user_ids.user_ids?.forEach((userId) => {
							if (!state.userIdToChannelIds[userId]) {
								state.userIdToChannelIds[userId] = [];
							}
							if (!state.userIdToChannelIds[userId].includes(channelId)) {
								state.userIdToChannelIds[userId].push(channelId);
							}
						});
					} else if (!user_ids) {
						state.error = 'No data received';
					}
				}
			)
			.addCase(fetchUserChannels.pending, (state: UsersByAddChannelState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchUserChannels.rejected, (state: UsersByAddChannelState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchSearchCtrlK.fulfilled, (state: UsersByAddChannelState, action: PayloadAction<boolean | ApiSearchCtrlKResponse>) => {
				if (typeof action.payload === 'boolean') {
					return;
				}
				const results: SearchItemProps[] = [];

				for (const channel of action.payload?.channels ?? []) {
					if (!channel.channel_id) {
						continue;
					}
					results.push({
						count_messsage_unread: channel.count_mess_unread,
						channelId: channel.channel_id,
						id: channel.channel_id,
						channel_private: channel.channel_private || 0,
						name: channel?.channel_label ?? '',
						subText: channel.clan_name || '',
						icon: '#',
						clanId: channel?.clan_id ?? '',
						typeChat: TypeSearch.Channel_Type,
						prioritizeName: channel?.channel_label ?? '',
						age_restricted: channel.age_restricted,
						type: channel?.type,
						parent_id: channel?.parent_id
					});
				}

				for (const user of action.payload?.users ?? []) {
					if (!user.id) {
						continue;
					}
					results.push({
						channelId: user.id,
						idDM: user.id,
						id: user.id,
						name: user?.display_name || user?.username || '',
						subText: user?.username || '',
						icon: '@',
						typeChat: TypeSearch.Dm_Type,
						prioritizeName: user?.display_name || user?.username || '',
						searchName: [user?.display_name, user?.username, ...(user?.list_nick_names ?? [])].filter(Boolean).join('.'),
						avatarUser: user?.avatar_url || ''
					});
				}

				state.listSearch = ItemSearchCtrlKAdapter.upsertMany(state.listSearch, results);
			});
	}
});

export const userChannelsActions = {
	...userChannelsSlice.actions,
	fetchUserChannels,
	fetchSearchCtrlK
};

export const userChannelsReducer = userChannelsSlice.reducer;

export const getUserChannelsState = (rootState: { [ALL_USERS_BY_ADD_CHANNEL]: UsersByAddChannelState }): UsersByAddChannelState =>
	rootState[ALL_USERS_BY_ADD_CHANNEL];
const { selectById } = UserChannelAdapter.getSelectors();

export const selectUserChannelIds = createSelector(
	[getUserChannelsState, (state, channelId: string) => channelId],
	(state, channelId) => selectById(state, channelId)?.user_ids || []
);

export const selectChannelAccessVersion = (rootState: { [ALL_USERS_BY_ADD_CHANNEL]: UsersByAddChannelState }, channelId: string) =>
	getUserChannelsState(rootState).accessVersionByChannel?.[channelId] ?? 0;

export const selectRawDataUserGroup = createSelector([getUserChannelsState, (state, channelId: string) => channelId], (state, channelId) =>
	selectById(state, channelId)
);
export const selectMemberByGroupId = createSelector([getUserChannelsState, (state, channelId: string) => channelId], (state, channelId) => {
	const entities = selectById(state, channelId);
	if (!entities) {
		return undefined;
	}
	const listMember: ChannelMembersEntity[] = [];
	entities?.user_ids?.forEach((id, index) => {
		listMember.push({
			id,
			user: {
				id,
				username: entities.usernames?.[index] || '',
				display_name: entities.display_names?.[index] || '',
				avatar_url: entities.avatars?.[index] || '',
				online: entities.onlines?.[index],
				create_time_seconds: entities?.create_time_seconds
			}
		});
	});
	return listMember;
});

const { selectEntities, selectAll } = ItemSearchCtrlKAdapter.getSelectors();
export const selectEntitiesCtrlK = createSelector(getUserChannelsState, (state) => selectEntities(state.listSearch));
export const selectAllCtrlK = createSelector(getUserChannelsState, (state) => selectAll(state.listSearch));
