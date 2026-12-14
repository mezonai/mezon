import { captureSentryError } from '@mezon/logger';
import type { ApiChannelMessageHeaderWithChannel, IClan, LoadingStatus } from '@mezon/utils';
import { CLAN_PRO_PLAN_ITEM_TYPE, FOR_1_HOUR_SEC, LIMIT_CLAN_ITEM, ONE_MILISECONDS, isRealClanId } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type {
	ApiChannelDescription,
	ApiCheckDuplicateNameRequest,
	ApiCheckDuplicateNameResponse,
	ApiClanDesc,
	ApiClanDescList,
	ApiJoinPendingItem,
	ApiListJoinPendingRequest,
	ApiListJoinPendingResponse,
	ApiReviewJoinPendingRequest,
	ApiReviewJoinPendingResponse,
	ApiUpdateAccountRequest,
	ClanUpdatedEvent,
	MezonUpdateClanDescBody
} from 'mezon-js';
import { ChannelType } from 'mezon-js';
import { ClanDescList, ListClanDescRequest } from 'mezon-js-protobuf';
import { ETransferType } from 'mmn-client-js';
import { batch } from 'react-redux';
import { accountActions } from '../account/account.slice';
import { callApiAdmin } from '../application/adminAPI.slice';
import type { AdminSessionContext } from '../auth/adminSession';
import { setUserAvatarOverride } from '../avatarOverride/avatarOverride';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import type { ChannelMetaEntity } from '../channels/channelmeta.slice';
import { channelMetaActions } from '../channels/channelmeta.slice';
import { channelsActions } from '../channels/channels.slice';
import { fetchClanMembersWithStatus, usersClanActions } from '../clanMembers/clan.members';

import { t } from 'i18next';
import { toast } from 'react-toastify';
import { emojiSuggestionSlice } from '../emojiSuggestion/emojiSuggestion.slice';
import { eventManagementActions } from '../eventManagement/eventManagement.slice';
import type { MezonValueContext } from '../helpers';
import { ensureClient, ensureSession, ensureSocket, fetchDataWithSocketFallback, getMezonCtx } from '../helpers';
import { messagesActions, processQueuedLastSeenMessages } from '../messages/messages.slice';
import { notificationSettingActions } from '../notificationSetting/notificationSettingChannel.slice';
import { defaultNotificationActions } from '../notificationSetting/notificationSettingClan.slice';
import { policiesActions } from '../policies/policies.slice';
import { rolesClanActions } from '../roleclan/roleclan.slice';
import { settingClanStickerSlice, soundEffectActions } from '../settingSticker/settingSticker.slice';
import type { RootState } from '../store';
import { usersStreamActions } from '../stream/usersStream.slice';
import { voiceActions } from '../voice/voice.slice';
import { walletActions } from '../wallet/wallet.slice';

export const CLANS_FEATURE_KEY = 'clans';

/*
 * Update these interfaces according to your requirements.
 */

export interface ClansEntity extends IClan {
	id: string; // Primary ID
}

export const mapClanToEntity = (clanRes: ApiClanDesc) => {
	return { ...clanRes, id: clanRes.clan_id || '0' };
};

interface ClanMeta {
	id: string;
	showNumEvent: boolean;
}

interface ClanUnreadState {
	clan_id: string; // clanId
	has_unread: boolean;
	badge: number;
}

const clanMetaAdapter = createEntityAdapter<ClanMeta>();
const clanUnreadAdapter = createEntityAdapter({
	selectId: (clan: ClanUnreadState) => clan.clan_id
});

function extractClanMeta(clan: ClansEntity): ClanMeta {
	return {
		id: clan.id,
		showNumEvent: true
	};
}

export interface ClansState extends EntityState<ClansEntity, string> {
	loadingStatus: LoadingStatus;
	error?: string | null;
	currentClanId?: string | null;
	clanMetadata: EntityState<ClanMeta, string>;
	clanUnreadStates: EntityState<ClanUnreadState, string>; // Normalized unread state
	invitePeople: boolean;

	cache?: CacheMetadata;
	checkJoinList: Record<string, true>;
}

export const clansAdapter = createEntityAdapter<ClansEntity>();

export type ChangeCurrentClanArgs = {
	clanId: string;
	noCache?: boolean;
};

export const changeCurrentClan = createAsyncThunk<void, ChangeCurrentClanArgs>(
	'clans/changeCurrentClan',
	async ({ clanId, noCache: _noCache = false }: ChangeCurrentClanArgs, thunkAPI) => {
		try {
			batch(() => {
				thunkAPI.dispatch(clansActions.setCurrentClanId(clanId as string));
				thunkAPI.dispatch(channelsActions.setCurrentChannelId({ clanId, channelId: '' }));
				thunkAPI.dispatch(channelsActions.fetchChannels({ clanId }));

				thunkAPI.dispatch(usersClanActions.fetchUsersClan({ clanId }));
				thunkAPI.dispatch(rolesClanActions.fetchRolesClan({ clanId }));
				thunkAPI.dispatch(eventManagementActions.fetchEventManagement({ clanId }));
				thunkAPI.dispatch(policiesActions.fetchPermissionsUser({ clanId }));
				thunkAPI.dispatch(policiesActions.fetchPermission({}));
				thunkAPI.dispatch(defaultNotificationActions.getDefaultNotificationClan({ clanId }));
				thunkAPI.dispatch(notificationSettingActions.fetchMutedChannels({ clanId }));
				thunkAPI.dispatch(channelsActions.setStatusChannelFetch(clanId));
				thunkAPI.dispatch(
					voiceActions.fetchVoiceChannelMembers({
						clanId: clanId ?? '0',
						channelId: '0',
						channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE
					})
				);
				thunkAPI.dispatch(
					usersStreamActions.fetchStreamChannelMembers({
						clanId: clanId ?? '0',
						channelId: '0',
						channelType: ChannelType.CHANNEL_TYPE_STREAMING
					})
				);
			});
		} catch (error) {
			captureSentryError(error, 'clans/changeCurrentClan');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

const selectCachedClans = createSelector([(state: RootState) => state[CLANS_FEATURE_KEY]], (clansState) => {
	return clansAdapter.getSelectors().selectAll(clansState);
});

export const listChannelBadgeCount = createAsyncThunk('clans/listChannelBadgeCount', async ({ clanId }: { clanId: string }, thunkAPI) => {
	const state = thunkAPI.getState() as RootState;
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		const response = await fetchDataWithSocketFallback(
			mezon,
			{
				api_name: 'ListChannelBadgeCount',
				list_channel_badge_count_req: {
					clan_id: clanId
				}
			},
			(session) => mezon.client.listChannelBadgeCount(session, clanId),
			'channel_badge_count'
		);

		if (response.channeldesc && clanId && !state.clans.checkJoinList[clanId]) {
			thunkAPI.dispatch(channelMetaActions.updateBulkChannelMetadata({ data: response?.channeldesc as ChannelMetaEntity[], clanId }));

			const listLastMessage = (response.channeldesc ?? []).reduce<ApiChannelMessageHeaderWithChannel[]>((acc, channel) => {
				if (channel.channel_id && channel.last_seen_message) {
					acc.push({
						...channel.last_sent_message,
						channel_id: channel.channel_id
					});
				}
				return acc;
			}, []);

			thunkAPI.dispatch(messagesActions.setManyLastMessages(listLastMessage));
		}
		return { channeldesc: (response as any)?.channeldesc as ApiChannelDescription[], clanId };
	} catch (error) {
		captureSentryError(error, 'clans/listClanBadgeCount');
		return thunkAPI.rejectWithValue(error);
	}
});

export const fetchClansCached = async (
	thunkAPI: AdminSessionContext,
	ensuredMezon: MezonValueContext,
	limit?: number,
	state?: number,
	cursor?: string,
	noCache = false
) => {
	const rootState = thunkAPI.getState() as RootState;
	const clansState = rootState[CLANS_FEATURE_KEY];
	const apiKey = createApiKey('fetchClans', limit?.toString() || '0', state?.toString() || '0', cursor || '');

	const shouldForceCall = shouldForceApiCall(apiKey, clansState.cache, noCache);

	if (!shouldForceCall) {
		const clans = selectCachedClans(rootState);
		return {
			clandesc: clans,
			fromCache: true
		};
	}

	if (!ensuredMezon.session && rootState.auth?.session) {
		ensuredMezon.session = rootState.auth.session;
	}

	const token = rootState.auth?.session?.token;
	if (token && !ensuredMezon.clientRef?.current) {
		const response = await callApiAdmin({
			path: '/mezon.api.Mezon/ListClanDescs',
			data: ListClanDescRequest.encode(ListClanDescRequest.fromPartial({ limit, state: 1, cursor: cursor || '' })).finish(),
			decodeBody: (bytes) => ClanDescList.decode(bytes) as ApiClanDescList,
			thunkAPI
		});
		markApiFirstCalled(apiKey);
		return {
			...response,
			fromCache: false
		};
	}

	const response = await fetchDataWithSocketFallback(
		ensuredMezon,
		{
			api_name: 'ListClanDescs',
			list_clan_req: {
				limit,
				state: 1
			}
		},
		(session) => ensuredMezon.client.listClanDescs(session, limit, state, cursor || ''),
		'clan_desc_list'
	);

	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false
	};
};

type UpdateUserName = {
	username?: string;
};

export const updateUsername = createAsyncThunk('clans/updateUsername', async ({ username }: UpdateUserName, thunkAPI) => {
	try {
		const mezon = ensureClient(getMezonCtx(thunkAPI));

		const response = await mezon.client.updateUsername(mezon.session, { username });
		if (!response) {
			return thunkAPI.rejectWithValue([]);
		}
		return false;
	} catch (error) {
		captureSentryError(error, 'clans/updateUsername');
		return thunkAPI.rejectWithValue(error);
	}
});

export type FetchClansPayload = {
	clans: IClan[];
	fromCache?: boolean;
};

export const fetchClans = createAsyncThunk(
	'clans/fetchClans',
	async ({ noCache = false, isMobile: _isMobile = false }: { noCache?: boolean; isMobile?: boolean }, thunkAPI) => {
		try {
			const mezonCtx = getMezonCtx(thunkAPI);
			const mezon = mezonCtx?.clientRef?.current ? await ensureSession(mezonCtx) : (mezonCtx as any);
			const response = await fetchClansCached(thunkAPI, mezon, LIMIT_CLAN_ITEM, 1, '0', noCache);
			if (!response.clandesc) {
				return { clans: [], fromCache: response.fromCache };
			}
			const clans = response.clandesc.map(mapClanToEntity);
			const meta = clans.map((clan: ClansEntity) => extractClanMeta(clan));
			thunkAPI.dispatch(clansActions.updateBulkClanMetadata(meta));

			const state = thunkAPI.getState() as RootState;
			const queuedMessages = state.messages?.queuedLastSeenMessages;
			if (queuedMessages && queuedMessages.length > 0) {
				thunkAPI.dispatch(processQueuedLastSeenMessages());
			}

			const payload: FetchClansPayload = {
				clans,
				fromCache: response.fromCache
			};
			return payload;
		} catch (error) {
			captureSentryError(error, 'clans/fetchClans');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const applyClanUpdatedEvent = createAsyncThunk<void, ClanUpdatedEvent>(
	'clans/applyClanUpdatedEvent',
	async (event, { dispatch, getState }) => {
		if (!event?.clan_id) return;

		const state = getState() as RootState;
		dispatch(clansActions.update({ dataUpdate: event }));

		if (event.prevent_anonymous) {
			const clanChannels = state.channels?.byClans[event.clan_id];
			const channelIds = Object.keys(state.account?.anonymousMode ?? {}).filter(
				(channelId) =>
					clanChannels?.entities.entities[channelId] ||
					clanChannels?.currentChannelId === channelId ||
					state.listchannelbyusers?.entities[channelId]?.clan_id === event.clan_id
			);
			dispatch(accountActions.turnOffAnonymous({ channelIds, topic: state.clans.currentClanId === event.clan_id }));
		}
	}
);

type CreatePayload = {
	clan_name: string;
	logo?: string;
};

export const createClan = createAsyncThunk('clans/createClans', async ({ clan_name, logo }: CreatePayload, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const body = {
			banner: '',
			clan_name,
			creator_id: '0',
			logo: logo ?? ''
		};
		const response = await mezon.client.createClanDesc(mezon.session, body);
		if (!response) {
			return thunkAPI.rejectWithValue([]);
		}
		toast.success(t('clanSettings:toast.clanCreatedSuccess'));
		return mapClanToEntity(response);
	} catch (error) {
		captureSentryError(error, 'clans/createClans');
		return thunkAPI.rejectWithValue(error);
	}
});

export const checkDuplicateNameApi = createAsyncThunk('clans/duplicateNameApi', async (request: ApiCheckDuplicateNameRequest, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.checkDuplicateName(mezon.session, request);
		return response as ApiCheckDuplicateNameResponse;
	} catch (error) {
		captureSentryError(error, 'clans/duplicateNameApi');
		return thunkAPI.rejectWithValue(error);
	}
});

export const deleteClan = createAsyncThunk('clans/deleteClans', async (body: ChangeCurrentClanArgs, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.deleteClanDesc(mezon.session, body.clanId);
		if (response) {
			toast.success(t('clanSettings:toast.clanDeletedSuccess'));
			thunkAPI.dispatch(emojiSuggestionSlice.actions.invalidateCache());
			thunkAPI.dispatch(settingClanStickerSlice.actions.invalidateCache());
			thunkAPI.dispatch(soundEffectActions.invalidateCache());
			return body.clanId;
		}
		return null;
	} catch (error) {
		captureSentryError(error, 'clans/deleteClans');
		return thunkAPI.rejectWithValue(error);
	}
});

export const transferClan = createAsyncThunk('clans/transferClan', async (body: { clanId: string; new_clan_owner: string }, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.transferOwnership(mezon.session, {
			clan_id: body.clanId,
			new_owner_id: body.new_clan_owner
		});
		if (response) {
			return {
				clanId: body.clanId,
				new_clan_owner: body.new_clan_owner
			};
		}
		return null;
	} catch (error) {
		captureSentryError(error, 'clans/deleteClans');
		return thunkAPI.rejectWithValue(error);
	}
});

export const buyClanProPlan = createAsyncThunk(
	'clans/buyClanProPlan',
	async (
		{
			clanId,
			clanPrice,
			proPlanRecipientUserId,
			senderUserId,
			senderUsername
		}: {
			clanId: string;
			clanPrice: number | string;
			proPlanRecipientUserId: string;
			senderUserId: string;
			senderUsername: string;
		},
		thunkAPI
	) => {
		try {
			const normalizedRecipientUserId = (proPlanRecipientUserId || '').trim();
			if (!clanId || !normalizedRecipientUserId || !senderUserId) {
				return thunkAPI.rejectWithValue('Clan Pro purchase details are incomplete');
			}

			const price = BigInt(clanPrice);
			if (price <= 0n) {
				return thunkAPI.rejectWithValue('Clan Pro price must be greater than zero');
			}

			const response = await thunkAPI
				.dispatch(
					walletActions.sendTransaction({
						sender: senderUserId,
						recipient: normalizedRecipientUserId,
						isSendByAddress: true,
						amount: clanPrice,
						textData: ETransferType.UnlockItem,
						extraInfo: {
							type: ETransferType.UnlockItem,
							ItemId: String(clanId),
							ItemType: CLAN_PRO_PLAN_ITEM_TYPE.toString(),
							UserReceiverId: normalizedRecipientUserId,
							UserSenderId: String(senderUserId),
							UserSenderUsername: senderUsername
						}
					})
				)
				.unwrap();

			if (!response?.ok) {
				return thunkAPI.rejectWithValue(response?.error || 'Clan Pro purchase failed');
			}

			return response;
		} catch (error) {
			console.error('buyClanProPlan: ', error);
			captureSentryError(error, 'clans/buyClanProPlan');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const applyCouponPro = createAsyncThunk(
	'clans/applyCouponPro',
	async (
		{
			clanId,
			code
		}: {
			clanId?: string;
			code: string;
		},
		thunkAPI
	) => {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		try {
			await mezon.client.redeemProPlanCoupon(mezon.session, {
				clan_id: clanId,
				code
			});

			return true;
		} catch (error) {
			return thunkAPI.rejectWithValue(error || 'Clan Pro purchase failed');
		}
	}
);

type removeClanUsersPayload = {
	clanId: string;
	userIds: string[];
};

export const removeClanUsers = createAsyncThunk('clans/removeClanUsers', async ({ clanId, userIds }: removeClanUsersPayload, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.removeClanUsers(mezon.session, clanId, userIds);
		if (!response) {
			return thunkAPI.rejectWithValue([]);
		}
		thunkAPI.dispatch(usersClanActions.removeUsersAndClearCache({ clanId, userIds }));
		userIds.forEach((userId) => {
			thunkAPI.dispatch(rolesClanActions.updateRemoveUserRole({ userId, clanId }));
		});
		return response;
	} catch (error) {
		captureSentryError(error, 'clans/removeClanUsers');
		return thunkAPI.rejectWithValue(error);
	}
});

export const CLAN_JOIN_MODE_INSTANT = 0;
export const CLAN_JOIN_MODE_REQUEST_APPROVAL = 1;

export type ClanUpdateDescRequest = MezonUpdateClanDescBody;
export type JoinPendingItem = ApiJoinPendingItem;
export type ListJoinPendingRequest = ApiListJoinPendingRequest;
export type ListJoinPendingResponse = ApiListJoinPendingResponse;
export type ReviewJoinPendingRequest = ApiReviewJoinPendingRequest;
export type ReviewJoinPendingResponse = ApiReviewJoinPendingResponse;

export const updateClan = createAsyncThunk(
	'clans/updateClans',
	async ({ clan_id, request }: { clan_id: string; request: ClanUpdateDescRequest }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await mezon.client.updateClanDesc(mezon.session, clan_id, request);

			if (!response) {
				return thunkAPI.rejectWithValue([]);
			}
			return response;
		} catch (error) {
			captureSentryError(error, 'clans/updateClans');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const listJoinPending = createAsyncThunk<ListJoinPendingResponse, ListJoinPendingRequest>(
	'clans/listJoinPending',
	async (request, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			return await mezon.client.listJoinPending(mezon.session, request);
		} catch (error) {
			captureSentryError(error, 'clans/listJoinPending');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const reviewJoinPending = createAsyncThunk<ReviewJoinPendingResponse, ReviewJoinPendingRequest>(
	'clans/reviewJoinPending',
	async (request, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			return await mezon.client.reviewJoinPending(mezon.session, request);
		} catch (error) {
			captureSentryError(error, 'clans/reviewJoinPending');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

type UpdateLinkUser = {
	avatar_url: string;
	display_name: string;
	about_me: string;
	dob: number;
	noCache?: boolean;
	logo?: string;
	banner?: string;
	encrypt_private_key?: string;
};

export const updateUser = createAsyncThunk<boolean, UpdateLinkUser, { rejectedMeta: { error: { toast: boolean } } }>(
	'clans/updateUser',
	async ({ avatar_url, display_name, about_me, logo, banner, noCache: _noCache = false, dob, encrypt_private_key }: UpdateLinkUser, thunkAPI) => {
		const errorMeta = { error: { toast: banner === undefined } };
		try {
			const state = thunkAPI.getState() as RootState;
			const currentUser = state.account?.userProfile;

			const mezon = ensureClient(getMezonCtx(thunkAPI));

			const body: Partial<ApiUpdateAccountRequest> = {};

			if (avatar_url && avatar_url !== currentUser?.user?.avatar_url) {
				body.avatar_url = avatar_url || '';
			}

			if (display_name !== currentUser?.user?.display_name) {
				body.display_name = display_name || '';
			}

			if (about_me !== undefined) {
				body.about_me = about_me || '';
			}

			if (dob && dob !== currentUser?.user?.dob_seconds) {
				if (!Number.isNaN(dob)) {
					body.dob_seconds = dob;
				}
			}

			if (logo !== undefined && logo !== currentUser?.logo) {
				body.logo = logo;
			}

			if (banner !== undefined && banner !== (currentUser?.banner ?? currentUser?.user?.banner ?? '')) {
				body.banner = banner;
			}

			if (encrypt_private_key && encrypt_private_key !== currentUser?.encrypt_private_key) {
				body.encrypt_private_key = encrypt_private_key;
			}

			if (Object.keys(body).length === 0) {
				return true;
			}

			if (banner !== undefined && process.env.NODE_ENV !== 'production') {
				// eslint-disable-next-line no-console -- Requested diagnostics before protobuf encoding.
				console.info(
					'[Profile cover] UpdateAccount request (before protobuf)',
					JSON.stringify({
						fields: Object.keys(body),
						banner: body.banner?.split('?')[0],
						bannerLength: body.banner?.length,
						displayNameLength: body.display_name?.length,
						about_me_length: body.about_me?.length,
						dob_seconds: body.dob_seconds
					})
				);
			}
			const response = await mezon.client.updateAccount(mezon.session, body as ApiUpdateAccountRequest);
			if (banner !== undefined && process.env.NODE_ENV !== 'production') {
				// eslint-disable-next-line no-console -- Requested diagnostics for the cover save response.
				console.info('[Profile cover] UpdateAccount response', JSON.stringify({ ok: !!response }));
			}
			if (!response) {
				return thunkAPI.rejectWithValue([], errorMeta);
			}
			if ((thunkAPI.getState() as RootState).account.userProfile?.user?.id !== currentUser?.user?.id) {
				return thunkAPI.rejectWithValue('Account changed', errorMeta);
			}
			if (response) {
				thunkAPI.dispatch(
					accountActions.setUpdateAccount({
						...(body.banner !== undefined && { banner: body.banner }),
						...(body.logo !== undefined && { logo: body.logo }),
						...(body.encrypt_private_key !== undefined && { encrypt_private_key: body.encrypt_private_key }),
						user: {
							...(body.banner !== undefined && { banner: body.banner }),
							...(body.avatar_url !== undefined && { avatar_url: body.avatar_url }),
							...(body.display_name !== undefined && { display_name: body.display_name }),
							...(body.about_me !== undefined && { about_me: body.about_me }),
							...(body.dob_seconds !== undefined && { dob_seconds: body.dob_seconds })
						}
					})
				);

				if (avatar_url && currentUser?.user?.id && avatar_url !== currentUser?.user?.avatar_url) {
					setUserAvatarOverride(currentUser.user.id, avatar_url);
					thunkAPI.dispatch(accountActions.incrementAvatarVersion());
				}
			}
			return response as true;
		} catch (error) {
			captureSentryError(error, 'clans/updateUser');
			if (banner !== undefined && process.env.NODE_ENV !== 'production') {
				const failure = error as { code?: number; status?: number };
				console.error(
					'[Profile cover] UpdateAccount failed',
					JSON.stringify({ code: failure?.code, status: failure?.status, errorType: error instanceof Error ? error.name : typeof error })
				);
			}
			return thunkAPI.rejectWithValue(error, errorMeta);
		}
	}
);

interface JoinClanPayload {
	clanId: string;
	noCache?: boolean;
}

const clanJoinsInFlight = new Map<string, Promise<void>>();

export const waitForClanJoin = (clanId: string) => clanJoinsInFlight.get(clanId);

// clan_join subscribes the socket only to the private channels and threads in the server's cached channel list of the clan,
// and the server ignores a repeat clan join, or one sent after a public channel join of that clan, so the list is loaded first
// and channel joins wait for the clan join.
export const joinClan = createAsyncThunk<void, JoinClanPayload>('direct/joinClan', async ({ clanId, noCache = false }, thunkAPI) => {
	const isRealClan = isRealClanId(clanId);
	const targetClanId = isRealClan ? clanId : '0';
	const join = (async () => {
		if (isRealClan) {
			await thunkAPI.dispatch(channelsActions.fetchChannels({ clanId: targetClanId, noCache }));
		}
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));
		await mezon.clientRef.current?.joinClanChat(mezon.session, targetClanId);
	})();
	const settled = join.then(
		() => undefined,
		() => undefined
	);
	clanJoinsInFlight.set(targetClanId, settled);
	settled.then(() => {
		if (clanJoinsInFlight.get(targetClanId) === settled) {
			clanJoinsInFlight.delete(targetClanId);
		}
	});
	try {
		await join;
		const state = thunkAPI.getState() as RootState;
		if (!state.clans?.checkJoinList?.[targetClanId] && isRealClan) {
			thunkAPI.dispatch(listChannelBadgeCount({ clanId: targetClanId }));
			await thunkAPI.dispatch(fetchClanMembersWithStatus({ clanId: targetClanId }));
		}
	} catch (error) {
		captureSentryError(error, 'clans/joinClan');
		return thunkAPI.rejectWithValue(error);
	}
});

export const listClanBadgeCount = createAsyncThunk<any, void>('clans/listClanBadgeCount', async (_, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		const apiKey = createApiKey('listClanBadgeCount', mezon.session.session_id || '');

		const shouldForceCall = shouldForceApiCall(apiKey, { expiresAt: Date.now() + FOR_1_HOUR_SEC * ONE_MILISECONDS, lastFetched: Date.now() });
		if (shouldForceCall) {
			const response = await fetchDataWithSocketFallback(
				mezon,
				{
					api_name: 'ListClanBadgeCount'
				},
				(session) => mezon.client.listClanBadgeCount(session),
				'clan_badge_count'
			);

			markApiFirstCalled(apiKey);
			return response?.list_badge || [];
		}
		return null;
	} catch (error) {
		captureSentryError(error, 'clans/listClanBadgeCount');
		return thunkAPI.rejectWithValue(error);
	}
});

export const serverClanBadgeDelta = (server: number | null, current: number, localFloor: number): number => {
	if (server === null) return 0;
	const target = Math.max(server, localFloor, 0);
	return target < current ? target - current : 0;
};

export const syncClanBadgeFromServer = createAsyncThunk<number | null, { clanId: string }>(
	'clans/syncClanBadgeFromServer',
	async ({ clanId }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await fetchDataWithSocketFallback(
				mezon,
				{
					api_name: 'ListClanBadgeCount'
				},
				(session) => mezon.client.listClanBadgeCount(session),
				'clan_badge_count'
			);

			const item = response?.list_badge?.find((entry) => entry.clan_id === clanId);
			return item ? Math.max(0, item.badge ?? 0) : null;
		} catch (error) {
			captureSentryError(error, 'clans/syncClanBadgeFromServer');
			return null;
		}
	}
);

export const updateHasUnreadBasedOnChannels = createAsyncThunk<{ clanId: string; hasUnread: boolean }, { clanId: string }>(
	'clans/updateHasUnreadBasedOnChannels',
	async ({ clanId }, thunkAPI) => {
		try {
			const state = thunkAPI.getState() as RootState;
			const channelMeta = state.channelmeta.entities;

			const clanChannelState = state.channels.byClans?.[clanId];
			if (!clanChannelState?.entities) {
				return { clanId, hasUnread: false };
			}

			const channelEntities = clanChannelState.entities.entities;
			const channelIds = clanChannelState.entities.ids;

			let hasUnread = false;
			for (const channelId of channelIds) {
				const channel = channelEntities[channelId];
				if (channel?.id) {
					const meta = channelMeta[channel.id];
					if (meta && meta.lastSentTimestamp > meta.lastSeenTimestamp) {
						hasUnread = true;
						break;
					}
				}
			}

			return { clanId, hasUnread };
		} catch (error) {
			captureSentryError(error, 'clans/updateHasUnreadBasedOnChannels');
			return thunkAPI.rejectWithValue(error);
		}
	}
);

export const initialClansState: ClansState = clansAdapter.getInitialState({
	loadingStatus: 'not loaded',
	clans: [],
	error: null,
	clanMetadata: clanMetaAdapter.getInitialState(),
	clanUnreadStates: clanUnreadAdapter.getInitialState(),
	invitePeople: false,
	inviteChannelId: undefined,
	inviteClanId: undefined,
	checkJoinList: {}
});

type UpdateClanBadgeCountPayload = {
	clanId: string;
	channels: {
		channelId: string;
		count: number;
	}[];
};

export const clansSlice = createSlice({
	name: CLANS_FEATURE_KEY,
	initialState: initialClansState,
	reducers: {
		add: clansAdapter.addOne,
		remove: clansAdapter.removeOne,
		removeAll: clansAdapter.removeAll,
		setCurrentClanId: (state, action: PayloadAction<string>) => {
			state.currentClanId = action.payload;
		},

		updateClanOwner: (state, action: PayloadAction<{ clanId: string; newOwnerId: string }>) => {
			clansAdapter.updateOne(state, {
				id: action.payload.clanId,
				changes: { creator_id: action.payload.newOwnerId }
			});
		},
		setClanProPlan: (state, action: PayloadAction<{ clanId: string; proPlan: boolean }>) => {
			clansAdapter.updateOne(state, {
				id: action.payload.clanId,
				changes: { pro_plan: action.payload.proPlan }
			});
		},

		toggleInvitePeople: (state, action: PayloadAction<{ status: boolean }>) => {
			state.invitePeople = action.payload.status;
		},
		updateBulkClanMetadata: (state, action: PayloadAction<ClanMeta[]>) => {
			state.clanMetadata = clanMetaAdapter.upsertMany(state.clanMetadata, action.payload);
		},
		setClanShowNumEvent: (state, action: PayloadAction<{ clanId: string; status: boolean }>) => {
			const clan = state.clanMetadata.entities[action.payload.clanId];
			if (clan) {
				clan.showNumEvent = action.payload.status;
			}
		},
		removeByClanID: (state, action: PayloadAction<string>) => {
			clansAdapter.removeOne(state, action.payload);
		},
		setClanBadgeCount: (state: ClansState, action: PayloadAction<{ clanId: string; badgeCount: number }>) => {
			const { clanId, badgeCount } = action.payload;
			if (!isRealClanId(clanId)) return;
			const entity = state.entities[clanId];
			if (entity) {
				clanUnreadAdapter.upsertOne(state.clanUnreadStates, {
					clan_id: clanId,
					has_unread: !!badgeCount,
					badge: Math.max(0, badgeCount)
				});
			}
		},
		updateClanBadgeCount: (state: ClansState, action: PayloadAction<{ clanId: string; count: number; isReset?: boolean }>) => {
			const { clanId, count, isReset } = action.payload;
			if (!isRealClanId(clanId)) return;
			const entity = state.clanUnreadStates.entities[clanId];

			if (!entity) return;

			const newBadgeCount = isReset ? 0 : (entity.badge ?? 0) + count;
			const finalBadgeCount = Math.max(0, newBadgeCount);

			if (!entity.badge && finalBadgeCount === 0) return;

			if (finalBadgeCount === 0 && entity.has_unread !== false) {
				clanUnreadAdapter.updateOne(state.clanUnreadStates, {
					id: clanId,
					changes: { has_unread: false }
				});
			}

			if (entity.badge !== finalBadgeCount) {
				clanUnreadAdapter.updateOne(state.clanUnreadStates, {
					id: clanId,
					changes: { badge: finalBadgeCount }
				});
			}
		},
		updateClanBadgeCountFromChannels: (state, action: PayloadAction<UpdateClanBadgeCountPayload>) => {
			const { clanId, channels } = action.payload;
			const clan = state.clanUnreadStates.entities[clanId];

			if (clan) {
				const totalCount = channels.reduce((sum, { count }) => sum + count, 0);
				clan.badge = Math.max(0, (clan.badge ?? 0) + totalCount);
			}
		},
		setHasUnreadMessage: (state, action: PayloadAction<{ clanId: string; hasUnread: boolean }>) => {
			const { clanId, hasUnread } = action.payload;
			if (!isRealClanId(clanId)) return;
			const currentUnreadState = state.clanUnreadStates.entities[clanId];

			if (!currentUnreadState) {
				clanUnreadAdapter.addOne(state.clanUnreadStates, {
					clan_id: clanId,
					has_unread: hasUnread,
					badge: 0
				});
			} else if (currentUnreadState.has_unread !== hasUnread) {
				clanUnreadAdapter.updateOne(state.clanUnreadStates, {
					id: clanId,
					changes: {
						has_unread: hasUnread
					}
				});
			}
		},
		refreshStatus(state) {
			state.loadingStatus = 'not loaded';
		},
		updateOnboardingMode: (state, action: PayloadAction<{ clanId: string; onboarding: boolean }>) => {
			const { clanId, onboarding } = action.payload;
			clansAdapter.updateOne(state, {
				id: clanId,
				changes: {
					is_onboarding: onboarding
				}
			});
		},
		update: (state, action: PayloadAction<{ dataUpdate: ClanUpdatedEvent }>) => {
			const { dataUpdate } = action.payload;

			const currentClanData = clansAdapter.getSelectors().selectById(state, dataUpdate.clan_id);
			const rawData = dataUpdate as ClanUpdatedEvent & {
				description?: string;
				is_community?: boolean;
				community_banner?: string;
				short_url?: string;
				hashtags?: string;
			};

			clansAdapter.updateOne(state, {
				id: dataUpdate.clan_id as string,
				changes: {
					clan_id: dataUpdate.clan_id,
					clan_name: dataUpdate.clan_name,
					logo: dataUpdate.logo,
					banner: dataUpdate.banner,
					status: dataUpdate.status ?? currentClanData?.status,
					is_onboarding: dataUpdate.is_onboarding,
					welcome_channel_id: dataUpdate.welcome_channel_id !== '-1' ? dataUpdate.welcome_channel_id : currentClanData?.welcome_channel_id,
					onboarding_banner: dataUpdate.onboarding_banner ?? currentClanData?.onboarding_banner,
					prevent_anonymous: dataUpdate?.prevent_anonymous ?? currentClanData?.prevent_anonymous,
					about: dataUpdate.about ?? currentClanData?.about,
					description: rawData.description ?? currentClanData?.description,
					is_community: rawData.is_community ?? currentClanData?.is_community,
					community_banner: rawData.community_banner ?? currentClanData?.community_banner,
					short_url: rawData.short_url ?? currentClanData?.short_url,
					hashtags: rawData.hashtags ?? currentClanData?.hashtags,
					join_mode: dataUpdate.join_mode ?? currentClanData?.join_mode,
					direct_voice_access: dataUpdate.direct_voice_access ?? currentClanData?.direct_voice_access,
					frame: dataUpdate.frame ?? currentClanData?.frame
				}
			});
		},
		invalidateCache: (state) => {
			if (state.cache) {
				state.cache = undefined;
			}
		},

		clearJoinList: (state) => {
			state.checkJoinList = {};
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchClans.pending, (state: ClansState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchClans.fulfilled, (state: ClansState, action: PayloadAction<FetchClansPayload>) => {
				const { clans, fromCache } = action.payload;
				state.loadingStatus = 'loaded';

				if (fromCache) return;

				clansAdapter.setAll(state, clans);
				state.cache = createCacheMetadata();
			})
			.addCase(fetchClans.rejected, (state: ClansState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});

		builder
			.addCase(createClan.pending, (state: ClansState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(createClan.fulfilled, (state: ClansState, action: PayloadAction<IClan>) => {
				clansAdapter.addOne(state, action.payload);
				state.loadingStatus = 'loaded';
			})
			.addCase(createClan.rejected, (state: ClansState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder.addCase(deleteClan.pending, (state: ClansState) => {
			state.loadingStatus = 'loading';
		});
		builder.addCase(deleteClan.fulfilled, (state: ClansState, action: PayloadAction<string | null>) => {
			if (action.payload) {
				clansAdapter.removeOne(state, action.payload);
				state.loadingStatus = 'loaded';
			}
		});
		builder.addCase(deleteClan.rejected, (state: ClansState, action) => {
			state.loadingStatus = 'error';
			state.error = action.error.message;
		});
		builder.addCase(updateClan.fulfilled, (state: ClansState, action) => {
			const { clan_id, request } = action.meta.arg;
			if (request.frame !== undefined) {
				clansAdapter.updateOne(state, {
					id: clan_id,
					changes: { frame: request.frame }
				});
			}
			if (request.direct_voice_access !== undefined) {
				clansAdapter.updateOne(state, {
					id: clan_id,
					changes: { direct_voice_access: request.direct_voice_access }
				});
			}
		});
		builder.addCase(transferClan.fulfilled, (state: ClansState, action) => {
			if (!action.payload) return;
			const { clanId, new_clan_owner } = action.payload;
			clansAdapter.updateOne(state, {
				id: clanId,
				changes: { creator_id: new_clan_owner }
			});
		});
		builder.addCase(updateHasUnreadBasedOnChannels.fulfilled, (state: ClansState, action) => {
			const { clanId, hasUnread } = action.payload;
			if (!isRealClanId(clanId)) return;
			const currentUnreadState = state.clanUnreadStates.entities[clanId];
			if (!currentUnreadState) {
				clanUnreadAdapter.addOne(state.clanUnreadStates, {
					clan_id: clanId,
					has_unread: hasUnread,
					badge: 0
				});
			} else if (currentUnreadState.has_unread !== hasUnread) {
				clanUnreadAdapter.updateOne(state.clanUnreadStates, {
					id: clanId,
					changes: {
						has_unread: hasUnread
					}
				});
			}
		});
		builder.addCase(
			listChannelBadgeCount.fulfilled,
			(state: ClansState, action: PayloadAction<{ channeldesc: ApiChannelDescription[]; clanId: string }>) => {
				if (action.payload?.channeldesc) {
					state.checkJoinList[action.payload?.clanId] = true;
				}
				state.loadingStatus = 'loaded';
			}
		);
		builder.addCase(listClanBadgeCount.fulfilled, (state: ClansState, action: PayloadAction<ClanUnreadState[] | null>) => {
			if (action.payload) {
				const normalizedPayload: ClanUnreadState[] = action.payload.map((item) => ({
					...item,
					badge: item.badge <= 0 ? 0 : item.badge
				}));

				clanUnreadAdapter.setAll(state.clanUnreadStates, normalizedPayload);
				state.loadingStatus = 'loaded';
			}
		});
		builder
			.addMatcher(
				(action) => action.type === 'comunity/updateCommunity/fulfilled' || action.type === 'comunity/updateCommunityStatus/fulfilled',
				(state: ClansState, action: PayloadAction<{ clan_id?: string; enabled?: boolean }>) => {
					const { clan_id, enabled } = action.payload ?? {};
					if (!clan_id || typeof enabled !== 'boolean') return;
					clansAdapter.updateOne(state, {
						id: clan_id,
						changes: { is_community: enabled }
					});
				}
			)
			.addMatcher(
				(action) => action.type === 'comunity/updateCommunityShortUrl/fulfilled',
				(state: ClansState, action: PayloadAction<{ clan_id?: string }>) => {
					const { clan_id } = action.payload ?? {};
					if (!clan_id) return;
					clansAdapter.updateOne(state, {
						id: clan_id,
						changes: { is_community: true }
					});
				}
			)
			.addMatcher(
				(action) => action.type === 'comunity/getCommunityInfo/fulfilled',
				(state: ClansState, action: PayloadAction<{ clan_id?: string; isCommunityEnabled?: boolean }>) => {
					const { clan_id, isCommunityEnabled } = action.payload ?? {};
					if (!clan_id || typeof isCommunityEnabled !== 'boolean') return;
					clansAdapter.updateOne(state, {
						id: clan_id,
						changes: { is_community: isCommunityEnabled }
					});
				}
			);
	}
});

/*
 * Export reducer for store configuration.
 */
export const clansReducer = clansSlice.reducer;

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
 *   dispatch(clansActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */
export const clansActions = {
	...clansSlice.actions,
	fetchClans,
	applyClanUpdatedEvent,
	createClan,
	updateClan,
	listJoinPending,
	reviewJoinPending,
	removeClanUsers,
	changeCurrentClan,
	updateUser,
	updateUsername,
	deleteClan,
	joinClan,
	transferClan,
	buyClanProPlan,
	updateHasUnreadBasedOnChannels,
	listClanBadgeCount,
	syncClanBadgeFromServer,
	listChannelBadgeCount,
	applyCouponPro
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
 * const entities = useSelector(selectAllClans);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#useselector
 */
const { selectAll, selectEntities, selectById, selectIds } = clansAdapter.getSelectors();
const { selectAll: selectAllBadgeClan, selectById: selectClanUnreadById } = clanUnreadAdapter.getSelectors();

export const getClansState = (rootState: { [CLANS_FEATURE_KEY]: ClansState }): ClansState => rootState[CLANS_FEATURE_KEY];
export const selectAllClans = createSelector(getClansState, selectAll);
export const selectClanNumber = createSelector(getClansState, (state) => state?.ids?.length || 0);
export const selectCurrentClanId = createSelector(getClansState, (state) => state.currentClanId);
export const selectClansLoadingStatus = createSelector(getClansState, (state) => state.loadingStatus);

export const selectClanView = createSelector(selectCurrentClanId, (currentClanId) => isRealClanId(currentClanId));

export const selectClansEntities = createSelector(getClansState, selectEntities);
export const selectClansIds = createSelector(getClansState, selectIds);

export const selectClanById = (id: string) => createSelector(selectClansEntities, (clansEntities) => clansEntities[id]);

export const selectCurrentClan = createSelector(selectClansEntities, selectCurrentClanId, (clansEntities, clanId) =>
	clanId ? clansEntities[clanId] : null
);

export const selectCurrentClanBanner = createSelector(selectCurrentClan, (clan) => clan?.banner);
export const selectCurrentClanLogo = createSelector(selectCurrentClan, (clan) => clan?.logo);
export const selectCurrentClanName = createSelector(selectCurrentClan, (clan) => clan?.clan_name);
export const selectCurrentClanProPlan = createSelector(selectCurrentClan, (clan) => Boolean(clan?.pro_plan));
export const selectCurrentClanCreatorId = createSelector(selectCurrentClan, (clan) => clan?.creator_id);
export const selectCurrentClanIsOnboarding = createSelector(selectCurrentClan, (clan) => clan?.is_onboarding);
export const selectCurrentClanWelcomeChannelId = createSelector(selectCurrentClan, (clan) => clan?.welcome_channel_id);
export const selectCurrentClanIsCommunity = createSelector(selectCurrentClan, (clan) => clan?.is_community);
export const selectCurrentClanPreventAnonymous = createSelector(selectCurrentClan, (clan) => clan?.prevent_anonymous ?? false);
export const selectCurrentClanJoinMode = createSelector(selectCurrentClan, (clan) => clan?.join_mode ?? CLAN_JOIN_MODE_INSTANT);
export const selectCurrentClanDirectVoiceAccess = createSelector(selectCurrentClan, (clan) => clan?.direct_voice_access ?? true);

export const selectBadgeCountAllClan = createSelector(getClansState, (state) => {
	return selectAllBadgeClan(state.clanUnreadStates).reduce((total, count) => total + (isRealClanId(count.clan_id) ? (count.badge ?? 0) : 0), 0);
});

export const selectInvitePeopleStatus = createSelector(getClansState, (state) => state.invitePeople);
export const selectWelcomeChannelByClanId = createSelector([getClansState, (state, clanId: string) => clanId], (state, clanId) => {
	return selectById(state, clanId)?.welcome_channel_id || null;
});

export const selectClanUnreadStates = createSelector(getClansState, (state) => state?.clanUnreadStates || {});
export const selectBadgeClanById = createSelector(
	[selectClanUnreadStates, (_, clan_id: string) => clan_id],
	(clan, clan_id) => selectClanUnreadById(clan, clan_id)?.badge || 0
);

export const selectClanHasUnreadMessage = createSelector(
	[selectClanUnreadStates, (_, clan_id: string) => clan_id],
	(clan, clan_id) => selectClanUnreadById(clan, clan_id)?.has_unread || false
);

export const selectClanExists = createSelector(
	[selectClansEntities, (_state: RootState, clanId: string) => clanId],
	(clansEntities, clanId) => !!clansEntities[clanId]
);

export const selectCountClanJoined = createSelector(getClansState, (state) => state?.ids?.length || 0);
export const seletClanNameById = createSelector([getClansState, (state, clanId: string) => clanId], (state, clanId) => {
	return selectById(state, clanId)?.clan_name || null;
});
