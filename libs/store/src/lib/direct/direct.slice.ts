import { captureSentryError } from '@mezon/logger';
import { isSameSessionAccount } from '@mezon/transport';
import type { BuzzArgs, IChannel, IMessage, IUserChannel, IUserProfileActivity, LoadingStatus } from '@mezon/utils';
import { ActiveDm, isDmOrGroupChannelType, isRealClanId, normalizeClanId } from '@mezon/utils';
import type { EntityState, GetThunkAPI, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import { t } from 'i18next';
import type {
	ApiChannelDescription,
	ApiChannelMessageHeader,
	ApiCreateChannelDescRequest,
	ApiDeleteChannelDescRequest,
	ApiUpdateDMSettingRequest,
	ChannelMessage,
	ChannelUpdatedEvent,
	UserProfile
} from 'mezon-js';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { toast } from 'react-toastify';
import { selectAllAccount } from '../account/account.slice';
import { settingActions } from '../app/setting.slice';
import { cdnSignatureActions } from '../cdnSignature/cdnSignature.slice';
import { userChannelsActions } from '../channelmembers/AllUsersChannelByAddChannel.slice';
import type { ChannelMetaEntity } from '../channels/channelmeta.slice';
import { channelMetaActions } from '../channels/channelmeta.slice';
import { channelsActions } from '../channels/channels.slice';
import { joinClan, listChannelBadgeCount } from '../clans/clans.slice';
import { fetchUnknownUserDecorations } from '../decorations/decorations.slice';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx, withRetry } from '../helpers';
import type { MessagesEntity } from '../messages/messages.slice';
import { messagesActions } from '../messages/messages.slice';
import type { RootState } from '../store';

export const DIRECT_FEATURE_KEY = 'direct';

export interface DirectEntity extends IChannel {
	id: string;
	showPinBadge?: boolean;
}

export type DMMetaEntity = DirectEntity;

export const DM_PAGE_SIZE = 500;

interface DMSettingState {
	onlyFriendsDM: boolean;
	confirmedOnlyFriendsDM: boolean;
	allowFindMe: boolean;
	confirmedAllowFindMe: boolean;
	saveGeneration: number;
	searchSaveGeneration: number;
	resetGeneration: number;
	loadRequestId?: string;
	saveRequestId?: string;
	searchSaveRequestId?: string;
}

const initialDMSettingState: DMSettingState = {
	onlyFriendsDM: false,
	confirmedOnlyFriendsDM: false,
	allowFindMe: true,
	confirmedAllowFindMe: true,
	saveGeneration: 0,
	searchSaveGeneration: 0,
	resetGeneration: 0
};

const dmSettingSaveQueues = new WeakMap<() => unknown, Promise<unknown>>();

type SavedDMSetting = {
	field: 'onlyFriendsDM' | 'allowFindMe';
	value: boolean;
	resetGeneration: number;
};

export interface DirectState extends EntityState<DirectEntity, string> {
	apiOrderedIds?: string[];
	loadingStatus: LoadingStatus;
	socketStatus: LoadingStatus;
	error?: string | null;
	currentDirectMessageId?: string | null;
	currentDirectMessageType?: number;
	buzzStateDirect: Record<string, BuzzArgs | null>;
	updateDmGroupLoading: Record<string, boolean>;
	updateDmGroupError: Record<string, string | null>;
	currentPage: number;
	hasMore: boolean;
	paginationLoading: boolean;
	dmSetting?: DMSettingState;
}

export interface DirectRootState {
	[DIRECT_FEATURE_KEY]: DirectState;
}

const getDMSettingState = (state: RootState): DMSettingState => state.direct.dmSetting ?? initialDMSettingState;

export const directAdapter = createEntityAdapter<DirectEntity>();

export const mapDmGroupToEntity = (channelRes: ApiChannelDescription, existingEntity?: DirectEntity) => {
	const mapped = { ...channelRes, id: channelRes.channel_id || '0', clan_id: '0' };
	if (existingEntity?.channel_avatar && !mapped.channel_avatar) {
		mapped.channel_avatar = existingEntity.channel_avatar;
	} else if (!mapped.channel_avatar) {
		mapped.channel_avatar = '/assets/images/avatar-group.png';
	}

	if (existingEntity?.last_sent_message && !mapped?.last_sent_message) {
		mapped.last_sent_message = existingEntity?.last_sent_message;
	}

	if (existingEntity?.last_seen_message && !mapped?.last_seen_message) {
		mapped.last_seen_message = existingEntity?.last_seen_message;
	}

	return mapped;
};

export const fetchDMSetting = createAsyncThunk<
	{ onlyFriendsDM: boolean; allowFindMe: boolean; saveGeneration: number; searchSaveGeneration: number },
	void,
	ThunkConfigWithError
>(
	'direct/fetchDMSetting',
	async (_, thunkAPI) => {
		const { saveGeneration, searchSaveGeneration } = getDMSettingState(thunkAPI.getState() as RootState);
		try {
			const { client, session } = await ensureSession(getMezonCtx(thunkAPI));
			const setting = await client.getDMSetting(session);
			return {
				onlyFriendsDM: setting.only_friends_dm ?? false,
				allowFindMe: setting.allow_find_me ?? false,
				saveGeneration,
				searchSaveGeneration
			};
		} catch (error) {
			captureSentryError(error, 'direct/fetchDMSetting');
			return thunkAPI.rejectWithValue(null, { error: { toast: false } });
		}
	},
	{
		condition: (_, { getState }) => {
			const dmSetting = getDMSettingState(getState() as RootState);
			return !dmSetting.saveRequestId && !dmSetting.searchSaveRequestId;
		}
	}
);

export const updateDMSetting = createAsyncThunk<SavedDMSetting | undefined, ApiUpdateDMSettingRequest, ThunkConfigWithError>(
	'direct/updateDMSetting',
	async (setting, thunkAPI) => {
		const resetGeneration = getDMSettingState(thunkAPI.getState() as RootState).resetGeneration;
		const previousSave = dmSettingSaveQueues.get(thunkAPI.getState) ?? Promise.resolve();
		const save = previousSave
			.catch(() => undefined)
			.then(async () => {
				const isCurrentSession = () => getDMSettingState(thunkAPI.getState() as RootState).resetGeneration === resetGeneration;
				if (!isCurrentSession()) return;
				const { client, session } = await ensureSession(getMezonCtx(thunkAPI));
				if (!isCurrentSession()) return;
				await client.updateDMSetting(session, setting);
				if (setting.allow_find_me !== undefined) {
					return { field: 'allowFindMe' as const, value: setting.allow_find_me, resetGeneration };
				}
				return { field: 'onlyFriendsDM' as const, value: setting.only_friends_dm ?? false, resetGeneration };
			});
		dmSettingSaveQueues.set(thunkAPI.getState, save);
		try {
			return await save;
		} catch (error) {
			captureSentryError(error, 'direct/updateDMSetting');
			return thunkAPI.rejectWithValue(null, { error: { toast: false } });
		} finally {
			if (dmSettingSaveQueues.get(thunkAPI.getState) === save) dmSettingSaveQueues.delete(thunkAPI.getState);
		}
	}
);

const fetchOpenDmPeerDecoration = (dispatch: (action: unknown) => unknown, state: RootState, direct?: DirectEntity) => {
	if (!direct || direct.type !== ChannelType.CHANNEL_TYPE_DM || direct.id !== selectDmGroupCurrentId(state)) return;
	const ownId = selectAllAccount(state)?.user?.id;
	const peerIds = (direct.user_ids ?? []).filter((id) => id && id !== ownId);
	if (peerIds.length) {
		dispatch(fetchUnknownUserDecorations(ownId ? [...peerIds, ownId] : peerIds));
	}
};

const loadDirectDetail = async (directId: string, thunkAPI: GetThunkAPI<unknown>) => {
	const mezon = await ensureSession(getMezonCtx(thunkAPI));
	const response = await withRetry((session) => mezon.client.listChannelDetail(session, directId), {
		maxRetries: 3,
		initialDelay: 1000,
		scope: 'dm-detail',
		mezon
	});

	return processDmChannels([response], [], selectAllAccount(thunkAPI.getState() as RootState)?.user, thunkAPI)[0];
};

export const fetchDirectDetail = createAsyncThunk('direct/fetchDirectDetail', async ({ directId }: { directId: string }, thunkAPI) => {
	try {
		const direct = await loadDirectDetail(directId, thunkAPI);
		fetchOpenDmPeerDecoration(thunkAPI.dispatch, thunkAPI.getState() as RootState, direct);
		return direct;
	} catch (error) {
		captureSentryError(error, 'direct/fetchDirectDetail');
		return thunkAPI.rejectWithValue(error);
	}
});

type CreateDirectMessagePayload = {
	body: ApiCreateChannelDescRequest;
	display_names?: string | string[];
	username?: string | string[];
	avatar?: string | string[];
	suppressDeniedToast?: boolean;
};

const isNewDMDenied = (error: unknown): boolean => {
	if (typeof error !== 'object' || error === null) return false;
	const outer = error as Record<string, unknown>;
	const inner = typeof outer.error === 'object' && outer.error !== null ? (outer.error as Record<string, unknown>) : {};
	return [outer.code, outer.status, inner.code, inner.status].some((code) => code === 7 || code === 403);
};

export const createNewDirectMessage = createAsyncThunk<ApiChannelDescription, CreateDirectMessagePayload, ThunkConfigWithError>(
	'direct/createNewDirectMessage',
	async ({ body, username, avatar, display_names, suppressDeniedToast }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.createChannelDesc(mezon.session, body);

			if (response) {
				const state = thunkAPI.getState() as RootState;
				const isSelfDm =
					body.type === ChannelType.CHANNEL_TYPE_DM &&
					body.user_ids?.length === 1 &&
					body.user_ids[0] === selectAllAccount(state)?.user?.id;
				// My Documents opens without sending a message. Keep the actual last message and read position.
				const channel = isSelfDm
					? mapDmGroupToEntity(response, selectDirectById(state, response.channel_id || ''))
					: { ...response, last_sent_message: { timestamp_seconds: Math.floor(Date.now() / 1000) } };
				thunkAPI.dispatch(
					directActions.upsertOne({
						...channel,
						id: response.channel_id || '0',
						clan_id: '0',
						usernames: Array.isArray(username) ? username : username ? [username] : undefined,
						display_names: Array.isArray(display_names) ? display_names : display_names ? [display_names] : undefined,
						channel_label: Array.isArray(display_names)
							? display_names.join(',')
							: Array.isArray(username)
								? username.join(',')
								: display_names || username || undefined,
						channel_avatar: Array.isArray(avatar)
							? avatar[0]
							: avatar || (response.type === ChannelType.CHANNEL_TYPE_GROUP ? '/assets/images/avatar-group.png' : undefined),
						avatars: Array.isArray(avatar) ? avatar : avatar ? [avatar] : undefined,
						user_ids: body.user_ids,
						active: 1
					})
				);

				await thunkAPI.dispatch(
					channelsActions.joinChat({
						clanId: '0',
						channelId: response.channel_id as string,
						channelType: response.type as number,
						isPublic: false
					})
				);

				return response;
			} else {
				captureSentryError('no response', 'direct/createNewDirectMessage');
				return thunkAPI.rejectWithValue('no reponse', {});
			}
		} catch (error) {
			if (body.type === ChannelType.CHANNEL_TYPE_DM && isNewDMDenied(error)) {
				const message = t('setting:chat.onlyFriendsDm.denied');
				if (!suppressDeniedToast) {
					toast.error(message);
				}
				return thunkAPI.rejectWithValue({ message }, { error: { toast: false } });
			}
			captureSentryError(error, 'direct/createNewDirectMessage');
			return thunkAPI.rejectWithValue(error, {});
		}
	}
);

export const closeDirectMessage = createAsyncThunk('direct/closeDirectMessage', async (body: ApiDeleteChannelDescRequest, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.closeDirectMess(mezon.session, body);
		if (response) {
			thunkAPI.dispatch(directActions.remove(body?.channel_id || ''));
			thunkAPI.dispatch(settingActions.removePinDm({ dmId: body?.channel_id || '' }));

			return response;
		} else {
			captureSentryError('no reponse', 'direct/createNewDirectMessage');
			return thunkAPI.rejectWithValue('no reponse');
		}
	} catch (error) {
		captureSentryError(error, 'direct/closeDirectMessage');
		return thunkAPI.rejectWithValue(error);
	}
});

export const openDirectMessage = createAsyncThunk(
	'direct/openDirectMessage',
	async ({ channelId, clanId }: { channelId: string; clanId: string }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const state = thunkAPI.getState() as RootState;
			const dmChannel = selectDirectById(state, channelId) || {};
			if (dmChannel?.active !== ActiveDm.OPEN_DM && !isRealClanId(clanId)) {
				await mezon.client.openDirectMess(mezon.session, { channel_id: channelId });
				thunkAPI.dispatch(
					channelMetaActions.dmMetaAdd({
						channelId,
						clanId: '0'
					})
				);
			}
		} catch (error) {
			captureSentryError(error, 'direct/openDirectMessage');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

type fetchDmGroupArgs = {
	cursor?: string;
	limit?: number;
	forward?: number;
	channelType?: number;
	noCache?: boolean;
	isMobile?: boolean;
};

const processDmChannels = (channelDescs: ApiChannelDescription[], existingEntities: DirectEntity[], userProfile: any, thunkAPI: any) => {
	const listDM: IUserChannel[] = [];
	const toBigIntSafe = (id: string | undefined): bigint => {
		if (!id) return 0n;
		try {
			return BigInt(id);
		} catch {
			return 0n;
		}
	};
	const sorted = [...channelDescs].sort((a: ApiChannelDescription, b: ApiChannelDescription) => {
		const aId = a?.last_sent_message?.id;
		const bId = b?.last_sent_message?.id;
		if (!aId || !bId) return 0;
		const diff = toBigIntSafe(bId) - toBigIntSafe(aId);
		return diff > 0n ? 1 : diff < 0n ? -1 : 0;
	});

	channelDescs.map((channel: ApiChannelDescription) => {
		if (channel.type === ChannelType.CHANNEL_TYPE_DM) {
			listDM.push({
				id: channel.channel_id || '0',
				channel_id: channel.channel_id || '0',
				avatars: [userProfile?.avatar_url || '', channel.avatars?.[0] || ''],
				display_names: [userProfile?.display_name || '', channel.display_names?.[0] || ''],
				usernames: [userProfile?.username || '', channel.usernames?.[0] || ''],
				onlines: [true, !!channel?.onlines?.[0]],
				user_ids: [userProfile?.id || '', channel.user_ids?.[0] || ''],
				create_time_seconds: channel.create_time_seconds
			});
		}
	});

	const channels = sorted.map((channelRes) => {
		const existingEntity = existingEntities.find((entity) => entity.id === channelRes.channel_id);
		return mapDmGroupToEntity(channelRes, existingEntity);
	});

	thunkAPI.dispatch(userChannelsActions.upsertMany(listDM));

	return channels;
};

export const fetchDirectMessage = createAsyncThunk(
	'direct/fetchDirectMessage',
	async ({ channelType = ChannelType.CHANNEL_TYPE_GROUP, isMobile = false }: fetchDmGroupArgs, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.listChannelDescs(mezon.session, DM_PAGE_SIZE, 1, 1, '0', channelType, false);
			if (!response.channeldesc || response.channeldesc.length === 0) {
				thunkAPI.dispatch(directActions.setApiOrderedIds([]));
				return { channels: [], hasMore: false, page: 1 };
			}
			const apiOrderedIds = response.channeldesc.map((channel) => channel.channel_id || '0');

			const state = thunkAPI.getState() as RootState;
			const checkJoinDM = state.clans?.checkJoinList?.['0'];

			const existingEntities = selectAllDirectMessages(state);
			const userProfile = selectAllAccount(state)?.user;
			const openDmId = selectDmGroupCurrentId(state);
			const openDmPeerKnown = Boolean(openDmId && selectDirectById(state, openDmId)?.user_ids?.some((id) => id && id !== userProfile?.id));

			const channels = processDmChannels(response.channeldesc, existingEntities, userProfile, thunkAPI);

			thunkAPI.dispatch(directActions.setDirectMetaEntities(channels));
			thunkAPI.dispatch(directActions.setAll({ channels, apiOrderedIds }));
			if (openDmId && !openDmPeerKnown) {
				const loadedState = thunkAPI.getState() as RootState;
				fetchOpenDmPeerDecoration(thunkAPI.dispatch, loadedState, selectDirectById(loadedState, selectDmGroupCurrentId(loadedState)));
			}

			if (!checkJoinDM) {
				try {
					const res = await thunkAPI.dispatch(listChannelBadgeCount({ clanId: '0' })).unwrap();
					const listBadgeDM = res.channeldesc;

					if (!listBadgeDM?.length) {
						throw new Error('Empty badge list');
					}
				} catch (err) {
					thunkAPI.dispatch(
						channelMetaActions.updateBulkChannelMetadata({
							data: response?.channeldesc as ChannelMetaEntity[],
							clanId: '0'
						})
					);
				}
			}
			const hasMore = response.channeldesc.length >= DM_PAGE_SIZE;
			return { channels, hasMore, page: 1 };
		} catch (error) {
			captureSentryError(error, 'direct/fetchDirectMessage');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

let directMessageSpaceJoin: Promise<boolean> | null = null;
let directMessageSpaceJoinFailed = false;

// clan_join{0} subscribes the socket only to the DMs in the server's cached DM list and a repeat join on the same
// connection is a no-op, so every connection loads the list before it joins. Login and reconnect restart the join;
// other callers wait for it, or retry one that failed.
export const joinDirectMessageSpace = createAsyncThunk(
	'direct/joinDirectMessageSpace',
	async ({ restart = false }: { restart?: boolean }, thunkAPI) => {
		if (!restart) {
			if (directMessageSpaceJoin) {
				await directMessageSpaceJoin;
				return;
			}
			if (!directMessageSpaceJoinFailed) {
				return;
			}
		}
		const join = (async () => {
			await thunkAPI.dispatch(fetchDirectMessage({}));
			return joinClan.fulfilled.match(await thunkAPI.dispatch(joinClan({ clanId: '0' })));
		})();
		directMessageSpaceJoin = join;
		const joined = await join;
		if (directMessageSpaceJoin === join) {
			directMessageSpaceJoin = null;
			directMessageSpaceJoinFailed = !joined;
		}
	}
);

// A DM the peer reopened by messaging was not in the list the socket subscribed from, so it needs its own join.
export const followReopenedDirectMessage = createAsyncThunk(
	'direct/followReopenedDirectMessage',
	async ({ channelId }: { channelId: string }, thunkAPI) => {
		const currentSession = () => (thunkAPI.getState() as RootState).auth.session;
		const session = currentSession();
		await directMessageSpaceJoin;
		const listed = () => selectDirectById(thunkAPI.getState() as RootState, channelId);
		const direct =
			listed() ??
			(await loadDirectDetail(channelId, thunkAPI).catch((error) => {
				captureSentryError(error, 'direct/followReopenedDirectMessage');
				return isNewDMDenied(error) ? null : undefined;
			}));
		if (direct === null || !session || !isSameSessionAccount(currentSession(), session)) return;
		if (direct && !listed()) {
			thunkAPI.dispatch(directActions.upsertOne({ ...direct, active: ActiveDm.OPEN_DM }));
			thunkAPI.dispatch(channelMetaActions.updateChannelBadgeCount({ clanId: '0', channelId, count: 1 }));
			thunkAPI.dispatch(channelMetaActions.setDirectLastSentTimestamp({ channelId, timestamp: Date.now() / 1000 }));
			fetchOpenDmPeerDecoration(thunkAPI.dispatch, thunkAPI.getState() as RootState, direct);
		}
		await thunkAPI.dispatch(
			channelsActions.joinChat({
				clanId: '0',
				channelId,
				channelType: direct?.type ?? ChannelType.CHANNEL_TYPE_DM,
				isPublic: false
			})
		);
	}
);

export const fetchMoreDirectMessages = createAsyncThunk(
	'direct/fetchMoreDirectMessages',
	async ({ channelType = ChannelType.CHANNEL_TYPE_GROUP }: { channelType?: number }, thunkAPI) => {
		try {
			const currentState = thunkAPI.getState() as RootState;
			const { hasMore, currentPage } = currentState[DIRECT_FEATURE_KEY];

			if (!hasMore) {
				return { channels: [], apiOrderedIds: [], hasMore: false, page: currentPage };
			}

			const nextPage = currentPage + 1;
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.listChannelDescs(mezon.session, DM_PAGE_SIZE, 1, nextPage, '0', channelType);

			if (!response.channeldesc || response.channeldesc.length === 0) {
				return { channels: [], apiOrderedIds: [], hasMore: false, page: nextPage };
			}
			const apiOrderedIds = response.channeldesc.map((channel) => channel.channel_id || '0');

			const state = thunkAPI.getState() as RootState;
			const existingEntities = selectAllDirectMessages(state);
			const userProfile = selectAllAccount(state)?.user;

			const channels = processDmChannels(response.channeldesc, existingEntities, userProfile, thunkAPI);
			thunkAPI.dispatch(directActions.setDirectMetaEntities(channels));

			const hasMoreResult = response.channeldesc.length >= DM_PAGE_SIZE;
			return { channels, apiOrderedIds, hasMore: hasMoreResult, page: nextPage };
		} catch (error) {
			captureSentryError(error, 'direct/fetchMoreDirectMessages');
			return thunkAPI.rejectWithValue(error);
		}
	},
	{
		condition: (_, { getState }) => {
			const state = (getState() as RootState)[DIRECT_FEATURE_KEY];
			return !state.paginationLoading;
		}
	}
);

export const getDmEntityByChannelId = createAsyncThunk('channels/getChannelEntityById', async ({ channelId }: { channelId: string }, thunkAPI) => {
	try {
		const state = thunkAPI.getState() as RootState;
		const channelEntity = state?.direct?.entities?.[channelId];
		return channelEntity ?? null;
	} catch (error) {
		captureSentryError(error, 'channels/getChannelEntityById');
		return thunkAPI.rejectWithValue(error);
	}
});

export const updateDmGroup = createAsyncThunk(
	'direct/updateDmGroup',
	async (body: { channel_id: string; channel_label?: string; channel_avatar?: string }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const state = thunkAPI.getState() as RootState;
			const current = state?.direct?.entities?.[body.channel_id];
			const updatePayload: any = {};
			if (typeof body.channel_label !== 'undefined') {
				updatePayload.channel_label = body.channel_label;
			} else if (typeof current?.channel_label !== 'undefined') {
				updatePayload.channel_label = current.channel_label;
			}
			if (typeof body.channel_avatar !== 'undefined') {
				updatePayload.channel_avatar = body.channel_avatar;
			} else if (typeof current?.channel_avatar !== 'undefined' && current?.channel_avatar !== '/assets/images/avatar-group.png') {
				updatePayload.channel_avatar = current.channel_avatar;
			}

			const response = await mezon.client.updateChannelDesc(mezon.session, body.channel_id, updatePayload);

			if (response) {
				thunkAPI.dispatch(
					directActions.updateOne({
						channel_id: body.channel_id,
						...(typeof body.channel_label !== 'undefined' ? { channel_label: body.channel_label } : {}),
						...(typeof body.channel_avatar !== 'undefined' ? { channel_avatar: body.channel_avatar } : {})
					})
				);
			}

			return response;
		} catch (error) {
			captureSentryError(error, 'direct/updateDmGroup');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

function mapChannelsToUsers(channels: ApiChannelDescription[]): IUserProfileActivity[] {
	const userList: IUserProfileActivity[] = [];
	channels.map((channel) => {
		if (channel.type === ChannelType.CHANNEL_TYPE_DM) {
			userList.push({
				id: channel.user_ids?.[0] || '',
				avatar_url: channel.avatars?.[0],
				online: channel.onlines?.[0],
				display_name: channel.display_names?.[0],
				username: channel.usernames?.[0]
			});
		}
	});
	return userList;
}

interface JoinDirectMessagePayload {
	directMessageId: string;
	channelName?: string;
	type?: number;
	noCache?: boolean;
	isFetchingLatestMessages?: boolean;
	isClearMessage?: boolean;
	messageId?: string;
}
export const joinDirectMessage = createAsyncThunk<void, JoinDirectMessagePayload>(
	'direct/joinDirectMessage',
	async ({ directMessageId, type, noCache = false, isFetchingLatestMessages = false, isClearMessage = false, messageId }, thunkAPI) => {
		try {
			if (directMessageId !== '') {
				thunkAPI.dispatch(directActions.setDmGroupCurrentId(directMessageId));
				thunkAPI.dispatch(directActions.setDmGroupCurrentType(type ?? ChannelType.CHANNEL_TYPE_DM));
				const openedState = thunkAPI.getState() as RootState;
				fetchOpenDmPeerDecoration(thunkAPI.dispatch, openedState, selectDirectById(openedState, directMessageId));
				thunkAPI.dispatch(cdnSignatureActions.fetchCdnSignature({ channelId: directMessageId }));
				const fetchLatest = () =>
					thunkAPI.dispatch(
						messagesActions.fetchMessages({
							clanId: '0',
							channelId: directMessageId,
							isFetchingLatestMessages,
							isClearMessage
						})
					);
				if (messageId) {
					thunkAPI
						.dispatch(messagesActions.jumpToMessage({ clanId: '0', channelId: directMessageId, messageId, mode: type }))
						.then((action) => {
							if (action.payload !== true) fetchLatest();
						});
				} else {
					fetchLatest();
				}
			}
			thunkAPI.dispatch(
				channelsActions.joinChat({
					clanId: '0',
					channelId: directMessageId,
					channelType: type ?? 0,
					isPublic: false
				})
			);
		} catch (error) {
			captureSentryError(error, 'direct/joinDirectMessage');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

const mapMessageToConversation = (message: ChannelMessage): DirectEntity => {
	return {
		id: message.channel_id,
		clan_id: '0',
		parent_id: '0',
		channel_id: message.channel_id,
		category_id: '0',
		type: message?.mode === ChannelStreamMode.STREAM_MODE_GROUP ? ChannelType.CHANNEL_TYPE_GROUP : ChannelType.CHANNEL_TYPE_DM,
		creator_id: message.sender_id,
		channel_label: message.display_name || message.username,
		channel_private: 1,
		channel_avatar: message.avatar,
		avatars: [message.avatar as string],
		user_ids: [message.sender_id],
		last_sent_message: {
			id: message.id,
			timestamp_seconds: message.create_time_seconds,
			sender_id: message.sender_id,
			content: JSON.stringify(message.content)
		},
		last_seen_message: {
			id: message.id,
			timestamp_seconds: message.create_time_seconds ? message.create_time_seconds - 1 : undefined
		},
		onlines: [true],
		active: ActiveDm.OPEN_DM,
		usernames: [message.username as string],
		display_names: [message.display_name as string],
		creator_name: message.username as string,
		create_time_seconds: message.create_time_seconds,
		update_time_seconds: message.create_time_seconds
	};
};

export const addDirectByMessageWS = createAsyncThunk('direct/addDirectByMessageWS', async (message: IMessage, thunkAPI) => {
	try {
		const state = thunkAPI.getState() as RootState;
		const existingDirect = selectDirectById(state, message.channel_id);

		const directEntity = mapMessageToConversation(message);
		if (!existingDirect) {
			thunkAPI.dispatch(directActions.upsertOne({ ...directEntity, active: 1 }));
			return directEntity;
		} else {
			thunkAPI.dispatch(directActions.updateMoreData({ ...directEntity, active: 1 }));
		}

		return null;
	} catch (error) {
		captureSentryError(error, 'direct/addDirectByMessageWS');
		return thunkAPI.rejectWithValue(error);
	}
});

interface AddGroupUserWSPayload {
	channel_desc: ApiChannelDescription;
	users: UserProfile[];
	myId: string;
}

export const addGroupUserWS = createAsyncThunk('direct/addGroupUserWS', async (payload: AddGroupUserWSPayload, thunkAPI) => {
	try {
		const { channel_desc, users, myId } = payload;
		const userIds: string[] = [];
		const usernames: string[] = [];
		const avatars: string[] = [];
		const onlines: boolean[] = [];
		const label: string[] = [];
		const listMember: { user_ids: string[]; avatars: string[]; onlines: boolean[]; usernames: string[]; display_names: string[] } = {
			user_ids: [],
			avatars: [],
			onlines: [],
			usernames: [],
			display_names: []
		};

		const isDM = channel_desc.type === ChannelType.CHANNEL_TYPE_DM;
		const isSelfDM = isDM && Boolean(myId) && Boolean(users?.length) && users.every((u) => u?.user_id === myId);

		for (const user of users || []) {
			if (!user || !user.user_id) {
				continue;
			}

			listMember.avatars.push(user.avatar);
			listMember.user_ids.push(user.user_id);
			listMember.usernames.push(user.username);
			listMember.onlines.push(user.online);
			listMember.display_names.push(user.display_name || user.username);

			const isMe = user.user_id === myId;
			if (isDM && !isSelfDM && isMe) {
				continue;
			}

			if (isSelfDM && userIds.length > 0) {
				continue;
			}

			userIds.push(user.user_id);
			usernames.push(user.username);
			avatars.push(user.avatar);
			onlines.push(user.online);
			label.push(user.display_name || user.username);
		}

		const state = thunkAPI.getState() as RootState;
		const existingEntity = selectDmGroupById(state, channel_desc.channel_id || '0');

		const directEntity: DirectEntity = {
			...channel_desc,
			id: channel_desc.channel_id || '0',
			clan_id: '0',
			user_ids: userIds,
			usernames,
			display_names: label,
			channel_avatar: channel_desc.channel_avatar || (isSelfDM ? avatars[0] : undefined) || '/assets/images/avatar-group.png',
			avatars,
			onlines,
			active: 1,
			channel_label: isDM ? label.toString() : channel_desc?.channel_label || existingEntity?.channel_label || label.toString(),
			topic: channel_desc.topic || existingEntity?.topic,
			member_count: channel_desc.member_count,
			last_sent_message: {
				timestamp_seconds: Date.now() / 1000
			}
		};
		thunkAPI.dispatch(
			userChannelsActions.upsert({
				...listMember,
				id: channel_desc.channel_id || '',
				channel_id: channel_desc.channel_id,
				create_time_seconds: Date.now() / 1000
			})
		);
		thunkAPI.dispatch(
			channelMetaActions.dmMetaAdd({
				channelId: directEntity.channel_id || directEntity.id,
				clanId: '0'
			})
		);
		thunkAPI.dispatch(directActions.upsertOne(directEntity));

		return directEntity;
	} catch (error) {
		captureSentryError(error, 'direct/addGroupUserWS');
		return thunkAPI.rejectWithValue(error);
	}
});

export const initialDirectState: DirectState = directAdapter.getInitialState({
	apiOrderedIds: [],
	loadingStatus: 'not loaded',
	socketStatus: 'not loaded',
	error: null,
	buzzStateDirect: {},
	updateDmGroupLoading: {},
	updateDmGroupError: {},
	currentPage: 0,
	hasMore: true,
	paginationLoading: false
});

const resetDMSetting = (state: DirectState) => {
	if (!state.dmSetting) return;
	state.dmSetting = {
		...initialDMSettingState,
		saveGeneration: state.dmSetting.saveGeneration + 1,
		resetGeneration: state.dmSetting.resetGeneration + 1
	};
};

export const directSlice = createSlice({
	name: DIRECT_FEATURE_KEY,
	initialState: initialDirectState,
	reducers: {
		remove: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			directAdapter.removeOne(state, channelId);
			if (state.currentDirectMessageId === channelId) {
				state.currentDirectMessageId = null;
			}
		},
		upsertOne: (state, action: PayloadAction<DirectEntity>) => {
			const { entities } = state;
			const existingEntity = entities[action.payload.id];
			const existingShowPinBadge = existingEntity?.showPinBadge;
			const dataUpdate = { ...action.payload, clan_id: '0' };

			if (!dataUpdate.channel_id) {
				dataUpdate.channel_id = existingEntity?.channel_id || dataUpdate.id;
			}

			if ((dataUpdate.channel_label === undefined || dataUpdate.channel_label.trim()) && existingEntity?.channel_label?.trim()) {
				dataUpdate.channel_label = existingEntity.channel_label;
			}
			if (dataUpdate.channel_avatar === undefined && existingEntity?.channel_avatar) {
				dataUpdate.channel_avatar = existingEntity.channel_avatar;
			}
			if (dataUpdate.avatars === undefined && existingEntity?.avatars?.length) {
				dataUpdate.avatars = existingEntity.avatars;
			}
			if (dataUpdate.display_names === undefined && existingEntity?.display_names?.length) {
				dataUpdate.display_names = existingEntity.display_names;
			}
			if (dataUpdate.usernames === undefined && existingEntity?.usernames?.length) {
				dataUpdate.usernames = existingEntity.usernames;
			}
			if (dataUpdate.user_ids === undefined && existingEntity?.user_ids?.length) {
				dataUpdate.user_ids = existingEntity.user_ids;
			}

			if (existingShowPinBadge !== undefined) {
				dataUpdate.showPinBadge = existingShowPinBadge;
			}
			directAdapter.upsertOne(state, dataUpdate);
		},
		update: directAdapter.updateOne,
		setApiOrderedIds: (state, action: PayloadAction<string[]>) => {
			state.apiOrderedIds = [...new Set(action.payload)];
		},
		setAll: (state, action: PayloadAction<DirectEntity[] | { channels: DirectEntity[]; apiOrderedIds: string[] }>) => {
			const channels = Array.isArray(action.payload) ? action.payload : action.payload.channels;
			if (!Array.isArray(action.payload)) {
				state.apiOrderedIds = [...new Set(action.payload.apiOrderedIds)];
			}
			const entitiesWithPreservedBadges = channels.map((newEntity: DirectEntity) => {
				const existingEntity = state.entities[newEntity.id];
				return {
					...newEntity,
					showPinBadge: existingEntity?.showPinBadge || newEntity.showPinBadge
				};
			});
			directAdapter.setAll(state, entitiesWithPreservedBadges);
		},
		updateOne: (state, action: PayloadAction<Partial<ChannelUpdatedEvent & { currentUserId: string }>>) => {
			if (!action.payload?.channel_id) return;
			const { channel_id, creator_id: _creator_id, currentUserId: _currentUserId, clan_id: _clan_id, ...changes } = action.payload;
			directAdapter.updateOne(state, {
				id: channel_id,
				changes
			});
		},
		updateE2EE: (state, action: PayloadAction<Partial<ChannelUpdatedEvent & { currentUserId: string }>>) => {
			if (!action.payload?.channel_id) return;
			const { creator_id, channel_id, e2ee } = action.payload;
			const notCurrentUser = action.payload?.currentUserId !== creator_id;
			const existingDirect = state.entities[channel_id];
			const showE2EEToast = existingDirect && existingDirect.e2ee !== e2ee && notCurrentUser;
			if (showE2EEToast) {
				// TODO: This toast needs i18n but it's in Redux slice, need to handle differently
				toast.info(existingDirect.usernames + (e2ee === 1 ? ' enabled E2EE' : ' disabled E2EE'), {
					closeButton: true
				});
			}
			directAdapter.updateOne(state, {
				id: channel_id,
				changes: {
					e2ee
				}
			});
		},
		removeGroupMember: (state, action: PayloadAction<{ userId: string; currentUserId: string; channelId: string }>) => {
			const currentDirect = state.entities[action.payload.channelId];
			directAdapter.updateOne(state, {
				id: action.payload.channelId,
				changes: {
					member_count: (currentDirect?.member_count || 0) > 0 ? (currentDirect?.member_count || 1) - 1 : 0
				}
			});
		},
		changeE2EE: (state, action: PayloadAction<Partial<ChannelUpdatedEvent>>) => {
			if (!action.payload?.channel_id) return;
			const { clan_id: _clan_id, ...changes } = action.payload;
			directAdapter.updateOne(state, {
				id: action.payload.channel_id,
				changes
			});
		},
		setDmGroupCurrentId: (state, action: PayloadAction<string | null>) => {
			state.currentDirectMessageId = action.payload;
			if (action.payload && state.buzzStateDirect[action.payload]) {
				state.buzzStateDirect[action.payload] = null;
			}
		},
		setDmGroupCurrentType: (state, action: PayloadAction<number>) => {
			state.currentDirectMessageType = action.payload;
		},
		removeByDirectID: (state, action: PayloadAction<string>) => {
			directAdapter.removeOne(state, action.payload);
		},
		setActiveDirect: (state, action: PayloadAction<{ directId: string }>) => {
			const existingDirect = state.entities[action.payload.directId];
			if (existingDirect && existingDirect.active !== 1) {
				directAdapter.updateOne(state, {
					id: action.payload.directId,
					changes: {
						active: 1
					}
				});
			}
		},

		setBuzzStateDirect: (state, action: PayloadAction<{ channelId: string; buzzState: BuzzArgs | null }>) => {
			state.buzzStateDirect[action.payload.channelId] = action.payload.buzzState;
		},
		setShowPinBadgeOfDM: (state, action: PayloadAction<{ dmId: string; isShow: boolean }>) => {
			const { dmId, isShow } = action.payload;
			if (!state.entities?.[dmId]) return;
			state.entities[dmId].showPinBadge = isShow;
		},
		addMemberDmGroup: (state, action: PayloadAction<DirectEntity>) => {
			const dmGroup = state.entities?.[action.payload.channel_id as string];
			if (dmGroup) {
				const existingChannelAvatar = dmGroup.channel_avatar;

				dmGroup.user_ids = [...(dmGroup.user_ids ?? []), ...(action.payload.user_ids ?? [])];
				dmGroup.usernames = [...(dmGroup.usernames ?? []), ...(action.payload.usernames ?? [])];
				dmGroup.avatars = [...(dmGroup.avatars ?? []), ...(action.payload.avatars ?? [])];
				dmGroup.channel_avatar = action.payload.channel_avatar ?? '';
				if (existingChannelAvatar && !action.payload.channel_avatar) {
					dmGroup.channel_avatar = existingChannelAvatar;
				}
			}
		},
		updateMemberDMGroup: (
			state,
			action: PayloadAction<{ dmId: string; user_id: string; avatar: string; display_name: string; about_me?: string }>
		) => {
			const { dmId, user_id, avatar, display_name } = action.payload;
			const dmGroup = state.entities?.[dmId];

			if (!dmGroup || !user_id) return;

			const index = (dmGroup.user_ids ??= []).indexOf(user_id);
			if (index === -1) return;

			if (dmGroup.type === ChannelType.CHANNEL_TYPE_DM) {
				if (avatar && (dmGroup.avatars?.length !== 1 || dmGroup.avatars[0] !== avatar)) {
					dmGroup.avatars = [avatar];
				}
				if (display_name) {
					if (dmGroup.channel_label !== display_name) dmGroup.channel_label = display_name;
					if (dmGroup.display_names?.length !== 1 || dmGroup.display_names[0] !== display_name) {
						dmGroup.display_names = [display_name];
					}
				}
				return;
			}

			if (avatar && dmGroup.channel_avatar) dmGroup.channel_avatar = avatar;

			if (avatar && dmGroup.avatars?.[index] !== avatar) {
				const avatars = [...(dmGroup.avatars ?? [])];
				while (avatars.length <= index) avatars.push('');
				avatars[index] = avatar;
				dmGroup.avatars = avatars;
			}

			if (display_name && dmGroup.display_names) {
				if (dmGroup.channel_label) {
					const labels = dmGroup.channel_label.split(',');
					if (labels[index] === dmGroup.display_names[index]) labels[index] = display_name;
					dmGroup.channel_label = labels.join(',');
				}
				dmGroup.display_names[index] = display_name;
			}
		},
		updateCurrentUserInDMs: (state, action: PayloadAction<{ userId: string; displayName?: string; avatarUrl?: string }>) => {
			const { userId, displayName, avatarUrl } = action.payload;
			if (!userId) return;

			Object.keys(state.entities).forEach((dmId) => {
				const dmGroup = state.entities[dmId];
				if (!dmGroup?.user_ids?.includes(userId) || dmGroup.type !== ChannelType.CHANNEL_TYPE_DM) return;

				const isSelfDm = dmGroup.user_ids.length > 0 && dmGroup.user_ids.every((id) => id === userId);
				if (!isSelfDm) return;

				const changes: Partial<DirectEntity> = {};

				if (displayName !== undefined) {
					changes.channel_label = displayName;
					if (dmGroup.display_names) {
						const display_names = [...dmGroup.display_names];
						dmGroup.user_ids.forEach((id, index) => {
							if (id === userId) display_names[index] = displayName;
						});
						changes.display_names = display_names;
					}
				}

				if (avatarUrl !== undefined) {
					const avatars = [...(dmGroup.avatars ?? [])];
					dmGroup.user_ids.forEach((id, index) => {
						if (id === userId) {
							while (avatars.length <= index) avatars.push('');
							avatars[index] = avatarUrl;
						}
					});
					changes.avatars = avatars;
				}

				if (Object.keys(changes).length > 0) {
					directAdapter.updateOne(state, { id: dmId, changes });
				}
			});
		},
		addBadgeDirect: (state, action: PayloadAction<{ channelId: string }>) => {
			const channelId = action.payload.channelId;
			const currentBadge = state.entities[channelId]?.count_mess_unread || 0;
			if (currentBadge !== currentBadge + 1) {
				directAdapter.updateOne(state, {
					id: channelId,
					changes: {
						count_mess_unread: currentBadge + 1
					}
				});
			}
		},
		removeBadgeDirect: (state, action: PayloadAction<{ channelId: string }>) => {
			const currentBadge = state.entities[action.payload.channelId]?.count_mess_unread || 0;
			if (currentBadge) {
				directAdapter.updateOne(state, {
					id: action.payload.channelId,
					changes: {
						count_mess_unread: 0
					}
				});
			}
		},
		updateMoreData: (state, action: PayloadAction<DirectEntity>) => {
			const data = action.payload;
			const channelId = data?.channel_id || data.id;
			const currentData = state.entities[channelId];
			if (!currentData) return;

			const changes: Partial<DirectEntity> = {};
			const timestamp = Math.floor(Date.now() / 1000);

			if (data?.last_sent_message) {
				changes.last_sent_message = {
					...(currentData?.last_sent_message ?? {}),
					...data?.last_sent_message,
					timestamp_seconds: timestamp
				};
			}

			if ((isDmOrGroupChannelType(data?.type) || !isRealClanId(data?.clan_id)) && currentData?.active !== ActiveDm.OPEN_DM) {
				changes.active = ActiveDm.OPEN_DM;
			}

			if (data?.update_time_seconds) {
				changes.update_time_seconds = data?.update_time_seconds;
			}

			if (currentData?.type === ChannelType.CHANNEL_TYPE_GROUP) {
				if (data?.display_names) changes.display_names = data?.display_names;
				if (data?.usernames) changes.usernames = data?.usernames;
				if (data?.user_ids) changes.user_ids = data?.user_ids;
			}

			directAdapter.updateOne(state, {
				id: channelId,
				changes
			});
		},
		setCountMessUnread: (state, action: PayloadAction<{ channelId: string; isMention?: boolean; count?: number; isReset?: boolean }>) => {
			const { channelId, isMention = false, count = 1, isReset = false } = action.payload;
			const entity = state.entities[channelId];
			if (entity?.is_mute !== true || isMention === true) {
				const newCountMessUnread = isReset ? 0 : (entity?.count_mess_unread || 0) + count;
				const finalCount = Math.max(0, newCountMessUnread);
				directAdapter.updateOne(state, {
					id: channelId,
					changes: {
						count_mess_unread: finalCount
					}
				});
			}
		},
		updateLastSeenTime: (state, action: PayloadAction<MessagesEntity>) => {
			const payload = action.payload;
			const entity = state.entities[payload.channel_id];
			if (entity?.last_seen_message?.id === payload.id) {
				return;
			}

			const timestamp = Math.floor(Date.now() / 1000);
			directAdapter.updateOne(state, {
				id: payload.channel_id,
				changes: {
					last_seen_message: {
						content: payload.content,
						id: payload.id,
						sender_id: payload.sender_id,
						timestamp_seconds: timestamp
					} as ApiChannelMessageHeader,
					count_mess_unread: 0
				}
			});
		},
		setDirectLastSeenMessage: (
			state,
			action: PayloadAction<{
				channelId: string;
				messageId: string;
				timestamp: number;
				unreadCount?: number;
				lastSentTimestamp?: number;
				isMarkUnread?: boolean;
			}>
		) => {
			const { channelId, messageId, timestamp, unreadCount, lastSentTimestamp, isMarkUnread = false } = action.payload;
			const entity = state.entities[channelId];
			if (!entity) return;

			const flooredTimestamp = Math.floor(timestamp);
			const existingLastSent = Number(entity.last_sent_message?.timestamp_seconds ?? 0);
			const effectiveLastSent = Math.max(
				Number.isFinite(existingLastSent) ? existingLastSent : 0,
				lastSentTimestamp !== undefined ? Math.floor(lastSentTimestamp) : 0
			);
			const isRewind = isMarkUnread && effectiveLastSent > 0 && flooredTimestamp < effectiveLastSent;
			const nextTimestamp = isMarkUnread ? flooredTimestamp : Math.max(flooredTimestamp, effectiveLastSent);
			const nextUnreadCount = isRewind ? (unreadCount !== undefined ? unreadCount : Math.max(entity.count_mess_unread ?? 0, 1)) : 0;
			directAdapter.updateOne(state, {
				id: channelId,
				changes: {
					last_seen_message: {
						...entity.last_seen_message,
						id: messageId,
						timestamp_seconds: nextTimestamp
					} as ApiChannelMessageHeader,
					count_mess_unread: nextUnreadCount
				}
			});
		},
		setDirectMetaEntities: (state, action: PayloadAction<IChannel[]>) => {
			const channels = action.payload;
			if (channels) {
				for (const ch of channels) {
					const entity = state.entities[ch.channel_id || '0'];
					if (entity) {
						const changes: Partial<DirectEntity> = {};
						if (ch.last_seen_message) {
							changes.last_seen_message = ch.last_seen_message;
						}
						if (ch.last_sent_message) {
							changes.last_sent_message = ch.last_sent_message;
						}
						if (Object.keys(changes).length > 0) {
							directAdapter.updateOne(state, {
								id: ch.channel_id || '0',
								changes
							});
						}
					}
				}
			}
		},
		updateMuteDM: (state, action: PayloadAction<{ channelId: string; isMute: boolean }>) => {
			const payload = action.payload;
			directAdapter.updateOne(state, {
				id: payload.channelId,
				changes: {
					is_mute: payload.isMute
				}
			});
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase('auth/setLogout', resetDMSetting)
			.addCase('auth/resetSession', resetDMSetting)
			.addCase(fetchDMSetting.pending, (state, action) => {
				state.dmSetting ??= { ...initialDMSettingState };
				state.dmSetting.loadRequestId = action.meta.requestId;
			})
			.addCase(fetchDMSetting.fulfilled, (state, action) => {
				if (state.dmSetting?.loadRequestId !== action.meta.requestId) return;
				if (state.dmSetting.saveGeneration === action.payload.saveGeneration) {
					state.dmSetting.onlyFriendsDM = action.payload.onlyFriendsDM;
					state.dmSetting.confirmedOnlyFriendsDM = action.payload.onlyFriendsDM;
				}
				if (state.dmSetting.searchSaveGeneration === action.payload.searchSaveGeneration) {
					state.dmSetting.allowFindMe = action.payload.allowFindMe;
					state.dmSetting.confirmedAllowFindMe = action.payload.allowFindMe;
				}
			})
			.addCase(updateDMSetting.pending, (state, action) => {
				state.dmSetting ??= { ...initialDMSettingState };
				if (action.meta.arg.allow_find_me !== undefined) {
					state.dmSetting.searchSaveGeneration++;
					state.dmSetting.allowFindMe = action.meta.arg.allow_find_me;
					state.dmSetting.searchSaveRequestId = action.meta.requestId;
				} else {
					state.dmSetting.saveGeneration++;
					state.dmSetting.onlyFriendsDM = action.meta.arg.only_friends_dm ?? false;
					state.dmSetting.saveRequestId = action.meta.requestId;
				}
			})
			.addCase(updateDMSetting.fulfilled, (state, action) => {
				if (!action.payload || state.dmSetting?.resetGeneration !== action.payload.resetGeneration) return;
				if (action.payload.field === 'allowFindMe') {
					state.dmSetting.confirmedAllowFindMe = action.payload.value;
					if (state.dmSetting.searchSaveRequestId === action.meta.requestId) state.dmSetting.searchSaveRequestId = undefined;
				} else {
					state.dmSetting.confirmedOnlyFriendsDM = action.payload.value;
					if (state.dmSetting.saveRequestId === action.meta.requestId) {
						state.dmSetting.onlyFriendsDM = action.payload.value;
						state.dmSetting.saveRequestId = undefined;
					}
				}
			})
			.addCase(updateDMSetting.rejected, (state, action) => {
				if (!state.dmSetting) return;
				if (action.meta.arg.allow_find_me !== undefined) {
					if (state.dmSetting.searchSaveRequestId !== action.meta.requestId) return;
					state.dmSetting.allowFindMe = state.dmSetting.confirmedAllowFindMe;
					state.dmSetting.searchSaveRequestId = undefined;
				} else {
					if (state.dmSetting.saveRequestId !== action.meta.requestId) return;
					state.dmSetting.onlyFriendsDM = state.dmSetting.confirmedOnlyFriendsDM;
					state.dmSetting.saveRequestId = undefined;
				}
			})
			.addCase(fetchDirectMessage.pending, (state: DirectState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchDirectMessage.fulfilled, (state: DirectState, action) => {
				state.loadingStatus = 'loaded';
				state.currentPage = action.payload.page;
				state.hasMore = action.payload.hasMore;
			})
			.addCase(fetchDirectMessage.rejected, (state: DirectState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchMoreDirectMessages.pending, (state: DirectState) => {
				state.paginationLoading = true;
			})
			.addCase(fetchMoreDirectMessages.fulfilled, (state: DirectState, action) => {
				state.paginationLoading = false;
				state.currentPage = action.payload.page;
				state.hasMore = action.payload.hasMore;
				if (action.payload.channels.length > 0) {
					state.apiOrderedIds = [...new Set([...(state.apiOrderedIds ?? state.ids), ...action.payload.apiOrderedIds])];
					directAdapter.upsertMany(state, action.payload.channels);
				}
			})
			.addCase(fetchMoreDirectMessages.rejected, (state: DirectState) => {
				state.paginationLoading = false;
			})
			.addCase(updateDmGroup.pending, (state: DirectState, action) => {
				const channelId = action.meta.arg.channel_id;
				state.updateDmGroupLoading[channelId] = true;
				state.updateDmGroupError[channelId] = null;
			})
			.addCase(updateDmGroup.fulfilled, (state: DirectState, action) => {
				const channelId = action.meta.arg.channel_id;
				state.updateDmGroupLoading[channelId] = false;
				state.updateDmGroupError[channelId] = null;
				toast.success('Group updated successfully!');
			})
			.addCase(updateDmGroup.rejected, (state: DirectState, action) => {
				const channelId = action.meta.arg.channel_id;
				state.updateDmGroupLoading[channelId] = false;
				state.updateDmGroupError[channelId] = action.error.message || 'Failed to update group';
				toast.error(action.error.message || 'Failed to update group');
			})
			.addCase(fetchDirectDetail.fulfilled, (state: DirectState, action) => {
				const { directId } = action.meta.arg;
				if (state.currentDirectMessageId !== directId) {
					return;
				}
				directAdapter.upsertOne(state, action.payload);
			});
	}
});

export const directReducer = directSlice.reducer;

export const directActions = {
	...directSlice.actions,
	fetchDMSetting,
	updateDMSetting,
	fetchDirectMessage,
	joinDirectMessageSpace,
	followReopenedDirectMessage,
	fetchMoreDirectMessages,
	updateDmGroup,
	createNewDirectMessage,
	joinDirectMessage,
	closeDirectMessage,
	openDirectMessage,
	addGroupUserWS,
	addDirectByMessageWS,
	fetchDirectDetail
};

export const directMetaActions = directActions;

const { selectAll, selectEntities, selectIds } = directAdapter.getSelectors();

export const getDirectState = (rootState: { [DIRECT_FEATURE_KEY]: DirectState }): DirectState => rootState[DIRECT_FEATURE_KEY];
export const selectDirectMessageEntities = createSelector(getDirectState, selectEntities);
export const selectDirectMessageIds = createSelector(getDirectState, selectIds);

export const selectOnlyFriendsDM = (state: RootState) => getDMSettingState(state).onlyFriendsDM;
export const selectAllowFindMe = (state: RootState) => getDMSettingState(state).allowFindMe;

export const selectAllDirectMessages = createSelector(getDirectState, selectAll);
export const selectDmGroupCurrentId = createSelector(getDirectState, (state) => state.currentDirectMessageId);

export const selectCurrentDM = createSelector(getDirectState, (state) => state.entities[state.currentDirectMessageId as string]);

export const selectCurrentDmType = createSelector(getDirectState, (state) => state.entities[state.currentDirectMessageId as string]?.type);
export const selectCurrentDmUserIds = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.user_ids || []
);
export const selectCurrentDmUsernames = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.usernames || []
);
export const selectCurrentDmDisplayNames = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.display_names || []
);
export const selectCurrentDmAvatars = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.avatars || []
);
export const selectCurrentDmChannelAvatar = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.channel_avatar
);
export const selectCurrentDmChannelLabel = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.channel_label || ''
);
export const selectCurrentDmChannelPrivate = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.channel_private
);
export const selectCurrentDmCreatorId = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.creator_id || ''
);
export const selectCurrentDmChannelId = createSelector(
	getDirectState,
	(state) => state.entities[state.currentDirectMessageId as string]?.channel_id || '0'
);
export const selectCurrentDmId = createSelector(getDirectState, (state) => state.entities[state.currentDirectMessageId as string]?.id || '');
export const selectCurrentDmClanId = createSelector(getDirectState, (state) =>
	normalizeClanId(state.entities[state.currentDirectMessageId as string]?.clan_id)
);

export const selectDmGroupCurrentType = createSelector(getDirectState, (state) => state.currentDirectMessageType);

export const selectUserIdCurrentDm = createSelector(selectAllDirectMessages, selectDmGroupCurrentId, (directMessages, currentId) => {
	const currentDm = directMessages.find((dm) => dm.id === currentId);
	return currentDm?.user_ids || [];
});

export const selectIsLoadDMData = createSelector(getDirectState, (state) => state.loadingStatus !== 'not loaded');

export const selectDmGroupById = createSelector(
	[selectDirectMessageEntities, (state, dmId: string) => dmId],
	(channelEntities, dmId) => channelEntities[dmId]
);

// Fine-grained selectors for DM/group properties
export const selectDmTypeById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.type
);
export const selectDmUserIdsById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.user_ids || []
);
export const selectDmUsernamesById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.usernames || []
);
export const selectDmDisplayNamesById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.display_names || []
);
export const selectDmAvatarsById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.avatars || []
);
export const selectDmChannelAvatarById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.channel_avatar
);
export const selectDmChannelLabelById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.channel_label || ''
);
export const selectDmChannelPrivateById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.channel_private
);
export const selectDmCreatorIdById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.creator_id || ''
);
export const selectDmChannelIdById = createSelector(
	[selectDirectMessageEntities, (_: RootState, dmId: string) => dmId],
	(entities, dmId) => entities[dmId]?.channel_id || '0'
);

export const selectUpdateDmGroupLoading = (channelId: string) =>
	createSelector(getDirectState, (state) => state.updateDmGroupLoading[channelId] || false);

export const selectUpdateDmGroupError = (channelId: string) => createSelector(getDirectState, (state) => state.updateDmGroupError[channelId] || null);

export const selectDirectsOpenlist = createSelector(selectAllDirectMessages, (directMessages) => {
	return directMessages.filter((dm) => {
		return dm?.active === 1;
	});
});

export const selectDirectOpenListIds = createSelector(selectAllDirectMessages, (directMessages) => {
	return directMessages.map((dm) => dm.id);
});

export const selectDirectById = createSelector([selectDirectMessageEntities, (state, id) => id], (clansEntities, id) => clansEntities?.[id]);

export const selectAllUserDM = createSelector(selectAllDirectMessages, (directMessages) => {
	return directMessages.reduce<IUserProfileActivity[]>((acc, dm) => {
		if (dm?.active === 1) {
			dm?.user_ids?.forEach((userId: string, index: number) => {
				if (!acc.some((existingUser) => existingUser.id === userId)) {
					const user = {
						avatar_url: dm?.avatars ? dm?.avatars[index] : '',
						display_name: dm?.display_names ? dm?.display_names[index] : '',
						id: userId,
						username: dm?.usernames ? dm?.usernames[index] : '',
						online: dm?.onlines ? dm?.onlines[index] : false
					};

					acc.push({
						...user
					});
				}
			});
		}
		return acc;
	}, []);
});

export const selectMemberDMByUserId = createSelector([selectAllUserDM, (state, userId: string) => userId], (entities, userId) => {
	return entities.find((item) => item?.id === userId);
});

const selectDirectPeers = createSelector(
	selectAllDirectMessages,
	(directMessages) =>
		new Map(
			directMessages
				.filter(({ type }) => type === ChannelType.CHANNEL_TYPE_DM)
				.flatMap(({ user_ids = [], usernames, display_names, avatars }) =>
					user_ids.map((id, index) => {
						const pick = (values?: string[]) => values?.[index] ?? values?.[0];
						return [id, { id, username: pick(usernames), display_name: pick(display_names), avatar_url: pick(avatars) }] as const;
					})
				)
		)
);

export const selectDirectPeer = (state: RootState, userId: string) => selectDirectPeers(state).get(userId);

export const selectBuzzStateByDirectId = createSelector(
	[getDirectState, (state, channelId: string) => channelId],
	(state, channelId) => state.buzzStateDirect?.[channelId]
);

export const selectIsShowPinBadgeByDmId = createSelector([getDirectState, (state, dmId: string) => dmId], (state, dmId) => {
	const result = state?.entities[dmId]?.showPinBadge;
	return result;
});

export const selectLastSeenMessageIdDM = createSelector([selectDirectMessageEntities, (state, dmId: string) => dmId], (entities, channelId) => {
	const dm = entities?.[channelId];
	return dm?.last_seen_message?.id;
});

export const selectDirectLoadingStatus = createSelector(getDirectState, (state) => state.loadingStatus);

export const selectDirectHasMore = createSelector(getDirectState, (state) => state.hasMore);
export const selectDirectPaginationLoading = createSelector(getDirectState, (state) => state.paginationLoading);
