import { captureSentryError } from '@mezon/logger';
import type {
	ApiChannelMessageHeaderWithChannel,
	ChannelDraftMessages,
	EmojiDataOptionals,
	IBankTransferOnMessage,
	IMessageSendPayload,
	IMessageWithUser,
	LoadingStatus,
	PendingUpload,
	PreSendMediaAttachment,
	PreparedMultipartPlan
} from '@mezon/utils';
import {
	CREATING_THREAD,
	CREATING_TOPIC,
	Direction_Mode,
	EBacktickType,
	EMessageCode,
	EOgpType,
	LIMIT_MESSAGE,
	MessageCrypt,
	PRESIGN_PENDING_MAX_AGE_SEC,
	PublicKeyMaterial,
	TypeMessage,
	createLocalPreviewUrl,
	deletePendingUpload,
	detectBankTransferInPayload,
	findPreviewLinkIndex,
	generatePathAttachments,
	getMessageCreateTimeSeconds,
	getPendingUpload,
	getPendingUploads,
	getPreSendSourceFile,
	getPresignIngestKeys,
	getPresignUploadKey,
	getPublicKeys,
	getStoredIngestKeys,
	getWebUploadedAttachments,
	hasImageQrFlag,
	holdPendingUploadLock,
	isDMStreamMode,
	isRealClanId,
	isSocketNotOpenError,
	isSocketTimeoutError,
	isTikTokLink,
	isYouTubeLink,
	mergePresignFinishContent,
	presignedUrlExpiry,
	revokePreSendAttachmentUrls,
	savePendingUpload,
	scanImageQr,
	toPublicMessageAttachments,
	updatePendingUpload,
	waitForImageQr,
	withBankTransfer,
	withCreateTimeSecondsInUpdateContent,
	withImageQrFlag,
	withoutBankTransfer
} from '@mezon/utils';
import type { EntityState, GetThunkAPI, PayloadAction, Update } from '@reduxjs/toolkit';
import {
	createAsyncThunk,
	createEntityAdapter,
	createSelector,
	createSelectorCreator,
	createSlice,
	original,
	weakMapMemoize
} from '@reduxjs/toolkit';
import { Snowflake } from '@theinternetfolks/snowflake';
import { t } from 'i18next';
import type { ApiChannelMessageHeader, ApiMessageAttachment, ApiMessageMention, ApiMessageRef, ChannelMessage, MessageButtonClicked } from 'mezon-js';
import { ChannelStreamMode, safeJSONParse } from 'mezon-js';
import { toast } from 'react-toastify';
import { accountActions, selectAllAccount } from '../account/account.slice';
import { getUserAvatarOverride, getUserClanAvatarOverride } from '../avatarOverride/avatarOverride';
import { getCurrentChannelBadgeCount } from '../badge/badgeHelpers';
import { badgeService } from '../badge/badgeService';
import type { CacheMetadata } from '../cache-metadata';
import { createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
import { ensureCdnSignature } from '../cdnSignature/cdnSignature.slice';
import { channelMetaActions, selectDmLastSentMessage, selectLastSentMessageId } from '../channels/channelmeta.slice';
import { channelsActions, selectChannelById, selectLoadingStatus, selectShowScrollDownButton } from '../channels/channels.slice';
import { selectUserClanProfileByClanID } from '../clanProfile/clanProfile.slice';
import { clansActions, selectClanExists, selectClanHasUnreadMessage, selectClansLoadingStatus } from '../clans/clans.slice';
import { selectDirectById, selectDirectMessageEntities } from '../direct/direct.slice';
import { checkE2EE, e2eeActions, selectE2eeByUserIds, selectE2eeMessageEntities } from '../e2ee/e2ee.slice';
import type { MezonValueContext } from '../helpers';
import { ensureSession, ensureSocket, getMezonCtx, isMezonClientSocketOpen, withRetry } from '../helpers';
import { overriddenPoliciesActions } from '../policies/overriddenPolicies.slice';
import type { ReactionEntity } from '../reactionMessage/reactionMessage.slice';
import type { AppDispatch, RootState } from '../store';
import { toastActions } from '../toasts/toasts.slice';
import type { OgpPreviewTarget } from './ogpPreview';
import { fetchOgpPreview } from './ogpPreview';
import type { OgpEntity } from './references.slice';
import { referencesActions, selectOgpData, selectOgpPreview } from './references.slice';

type ChannelMessageWithClientMeta = ChannelMessage & { client_send_time?: number; temp_id?: string };
const sendTimeoutMap = new Map<string, ReturnType<typeof setTimeout>>();
// Scope acknowledgement waits to a store and conversation. Uploads are excluded:
// only an active send can produce an echo that races its optimistic replacement.
const pendingMessageAcks = new WeakMap<() => unknown, Map<string, Set<Promise<void>>>>();

const beginMessageAckWait = (getState: () => unknown, channelId: string) => {
	let conversations = pendingMessageAcks.get(getState);
	if (!conversations) {
		conversations = new Map();
		pendingMessageAcks.set(getState, conversations);
	}
	const pending = conversations.get(channelId) ?? new Set<Promise<void>>();
	conversations.set(channelId, pending);
	let finish!: () => void;
	const acknowledgement = new Promise<void>((resolve) => {
		finish = resolve;
	});
	pending.add(acknowledgement);
	return () => {
		pending.delete(acknowledgement);
		if (!pending.size) conversations.delete(channelId);
		finish();
	};
};
const NX_CHAT_APP_ANNONYMOUS_USER_ID = process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID || 'anonymous';

const fetchLateOgpPreview = (
	target: OgpPreviewTarget,
	signingChannelId: string,
	dispatch: (action: unknown) => unknown,
	getState: () => unknown
): Promise<OgpEntity | null> =>
	fetchOgpPreview(target, {
		unknownClanName: t('linkMessageInvite:unknownClan'),
		formatMemberCount: (count) => t('linkMessageInvite:memberCount', { count }),
		signingChannelId,
		getHmacSignature: (chId, failedSignature) => ensureCdnSignature(dispatch, getState, chId, { failedSignature })
	});

export const MESSAGES_FEATURE_KEY = 'messages';

/*
 * Update these interfaces according to your requirements.
 */

/** Retry schedule for the presign_finish patch; the last entry means "no more waiting". */
const PRESIGN_PATCH_BACKOFF_MS = [1000, 3000, 0];
const PRESIGN_PUT_URL_TTL_MS = 15 * 60 * 1000;
const PRESIGN_PROGRESS_PATCH_INTERVAL_MS = 3000;
const SOCKET_MESSAGE_MAX_BYTES = 4 * 1024;

const toList = <T>(value: T): T => (value && !Array.isArray(value) ? ([] as T) : value);

export const mapMessageChannelToEntity = (channelMess: ChannelMessage, lastSeenId?: string): IMessageWithUser => {
	const isAnonymous = channelMess?.sender_id === NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const createTimeSeconds = channelMess.create_time_seconds || Date.now() / 1000;
	return {
		...channelMess,
		reactions: toList(channelMess.reactions),
		mentions: toList(channelMess.mentions),
		attachments: toList(channelMess.attachments),
		references: toList(channelMess.references),
		isFirst: channelMess.code === EMessageCode.FIRST_MESSAGE,
		creationTime: new Date(createTimeSeconds * 1000),
		id: channelMess.id || channelMess.message_id || '0',
		date: new Date().toLocaleString(),
		isAnonymous,
		user: {
			name: channelMess.username || '',
			username: channelMess.username || '',
			id: channelMess.sender_id || ''
		},
		lastSeen: lastSeenId === (channelMess.id || channelMess.message_id),
		create_time_seconds: createTimeSeconds,
		update_time_seconds:
			channelMess.update_time_seconds ||
			(channelMess.update_time_seconds ? new Date(channelMess.update_time_seconds * 1000).getTime() : undefined)
	};
};

export interface MessagesEntity extends IMessageWithUser {
	id: string; // Primary ID
	temp_id?: string;
	channel_id: string;
	isStartedMessageGroup?: boolean;
	isStartedMessageOfTheDay?: boolean;
	hide_editted?: boolean;
	code: number;
	originalSendPayload?: Partial<SendMessagePayload>;
}

export const hasMessageBeenEdited = (message: MessagesEntity): boolean => {
	if (message.hide_editted === true) return false;
	if (message.hide_editted === false) return true;
	const updateTimeSeconds = Number(message.update_time_seconds);
	if (!Number.isFinite(updateTimeSeconds) || updateTimeSeconds <= 0) return false;
	const createTimeSeconds = getMessageCreateTimeSeconds(message);
	return createTimeSeconds === undefined || updateTimeSeconds > createTimeSeconds;
};

export interface UserTypingState {
	id: string;
	typingName: string;
	timeAt: number;
}

export type ChannelTypingState = {
	users: UserTypingState[];
};

export type FetchMessageParam = {
	lastLoadMessageId?: string;
	hasMore?: boolean;
};

export interface MessagesState {
	loadingStatus: LoadingStatus;
	loadingRequestsByChannel: Record<string, number>;
	error?: string | null;
	queueSending: Record<string, string>;
	unreadMessagesEntries?: Record<string, string>;
	typingUsers?: Record<string, ChannelTypingState>;
	openOptionMessageState: boolean;
	firstMessageId: Record<string, string | null>;
	lastMessageByChannel: Record<string, ApiChannelMessageHeaderWithChannel>;
	dataReactionGetFromLoadMessage: EmojiDataOptionals[];
	isFocused: boolean;
	idMessageToJump?: {
		id: string;
		navigate?: boolean;
	} | null;
	channelDraftMessage: Record<string, ChannelDraftMessages>;
	/** messageId -> ms of the last presign refetch, so N rendered copies cost one request. */
	presignRefreshAt: Record<string, number>;
	/** presign key -> share of the file the file ingest holds, while this client uploads it. */
	attachmentUploadProgress: Record<string, number>;
	presignUploadStatus?: Record<string, PresignUploadState>;
	isJumpingToPresent: Record<string, boolean>;
	channelMessages: Record<
		string,
		EntityState<MessagesEntity, string> & {
			id: string;
			cache?: CacheMetadata;
		}
	>;
	channelViewPortMessageIds: Record<string, string[]>;
	isViewingOlderMessagesByChannelId: Record<string, boolean>;
	directMessageUnread: Record<string, ChannelMessage[]>;
	isLoadingJumpMessage?: boolean;
	queuedLastSeenMessages: UpdateMessageArgs[];
}
export type FetchMessagesMeta = {
	arg: {
		channelId: string;
		topicId?: string;
		direction?: Direction_Mode;
		messageId?: string;
	};
};
export type DirectTimeStampArg = {
	directId: string;
	lastSeenTimestamp: number;
	lastSentTimestamp: number;
};

type FetchMessagesPayloadAction = {
	messages: MessagesEntity[];
	isFetchingLatestMessages?: boolean;
	isClearMessage?: boolean;
	viewingOlder?: boolean;
	foundE2ee?: boolean;
	fromCache?: boolean;
	toPresent?: boolean;
	notModified?: boolean;
};

export interface MessagesRootState {
	[MESSAGES_FEATURE_KEY]: MessagesState;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function getMessagesRootState(thunkAPI: GetThunkAPI<unknown>): MessagesRootState {
	return thunkAPI.getState() as MessagesRootState;
}

async function resolveSenderPublicKeys(
	senderIds: Array<string | undefined>,
	currentUserId: string | undefined,
	thunkAPI: GetThunkAPI<unknown>
): Promise<Map<string, PublicKeyMaterial>> {
	const uniqueRemoteIds = Array.from(new Set(senderIds.filter((id): id is string => Boolean(id) && id !== currentUserId)));
	const resolved = new Map<string, PublicKeyMaterial>();
	if (uniqueRemoteIds.length === 0) {
		return resolved;
	}

	const getEntities = () =>
		typeof selectE2eeMessageEntities === 'function' ? (selectE2eeMessageEntities(thunkAPI.getState() as RootState) ?? {}) : {};

	let entities = getEntities();
	const missingIds = uniqueRemoteIds.filter((id) => !entities[id]?.PK);

	if (missingIds.length > 0 && typeof e2eeActions?.getPubKeys === 'function') {
		const batchAction = await thunkAPI.dispatch(e2eeActions.getPubKeys({ userIds: missingIds }));
		if (e2eeActions.getPubKeys.rejected?.match(batchAction) && missingIds.length > 1) {
			await Promise.allSettled(missingIds.map((userId) => thunkAPI.dispatch(e2eeActions.getPubKeys({ userIds: [userId] }))));
		}
		entities = getEntities();
	}

	for (const senderId of uniqueRemoteIds) {
		const pk = entities[senderId]?.PK;
		if (!pk) continue;
		try {
			resolved.set(senderId, await PublicKeyMaterial.fromJsonable(pk));
		} catch {
			continue;
		}
	}

	return resolved;
}

export const mapMessageChannelToEntityAction = createAsyncThunk(
	'messages/mapMessageChannelToEntity',
	async (
		{ message, lock = false, isSystem = false }: { message: ChannelMessage; lock?: boolean; isSystem?: boolean },
		thunkAPI: GetThunkAPI<unknown>
	): Promise<IMessageWithUser> => {
		const checkEnableE2EE = checkE2EE(message.clan_id as string, message.channel_id, thunkAPI, message.mode);
		const currentUser = selectAllAccount(thunkAPI.getState() as RootState);
		const mapMessage = mapMessageChannelToEntity(message);

		if (checkEnableE2EE && mapMessage.content?.t) {
			const currentUserId = currentUser?.user?.id as string;
			const senderKeys = await resolveSenderPublicKeys([message.sender_id], currentUserId, thunkAPI);
			const senderPublicKey = message.sender_id ? senderKeys.get(message.sender_id) : undefined;
			const data = {
				...mapMessage,
				content: {
					...(mapMessage.content as object),
					t: await MessageCrypt.mapE2EEcontent(mapMessage.content.t, currentUserId, lock, senderPublicKey, message.sender_id),
					e2ee: 1
				}
			} as IMessageWithUser;

			return data;
		}
		return mapMessage;
	}
);

export const TYPING_TIMEOUT = 3000;

function isNumericServerMessageId(id: string | undefined): id is string {
	return Boolean(id && id !== '0' && /^\d+$/.test(id));
}

function getLatestCachedServerMessageId(
	channelData: (EntityState<MessagesEntity, string> & { cache?: CacheMetadata }) | undefined
): string | undefined {
	if (!channelData?.cache || !channelData.ids?.length) {
		return undefined;
	}
	let latest: string | undefined;
	let latestBigInt = BigInt(0);
	for (let i = 0; i < channelData.ids.length; i++) {
		const id = channelData.ids[i];
		const entity = channelData.entities[id];
		if (!entity || entity.isSending || entity.isError || entity.code === TypeMessage.Ephemeral) {
			continue;
		}
		if (!isNumericServerMessageId(entity.id)) {
			continue;
		}
		try {
			const parsed = BigInt(entity.id);
			if (parsed > latestBigInt) {
				latestBigInt = parsed;
				latest = entity.id;
			}
		} catch {
			// Ignore non-integer IDs.
		}
	}
	return latest;
}

export const fetchMessagesCached = async (
	getState: () => RootState,
	ensuredMezon: MezonValueContext,
	clanId: string,
	channelId: string,
	messageId?: string,
	direction?: number,
	topicId?: string,
	noCache = false,
	dispatch?: AppDispatch,
	lastSeenMessageId?: string
) => {
	const state = getState();

	const isRealClan = isRealClanId(clanId);
	let foundClan: boolean = !isRealClan || selectClanExists(state, clanId);
	if (!foundClan) {
		if (dispatch && isRealClan) {
			const res = await dispatch(clansActions.fetchClans({ noCache: true })).unwrap();
			foundClan = res?.clans?.some((item) => item.id === clanId) ?? false;
			if (!foundClan) {
				return {
					messages: [],
					fromCache: true
				};
			}
		}
	}
	const channelData = state[MESSAGES_FEATURE_KEY].channelMessages[topicId || channelId];
	const apiKey = createApiKey('fetchMessages', clanId, messageId || '0', channelId, direction || 1, topicId || '');
	const shouldForceCall = shouldForceApiCall(apiKey, channelData?.cache, noCache);

	if (!shouldForceCall && channelData?.ids?.length > 0) {
		const cachedMessages = channelData.ids.map((id) => channelData.entities[id]).filter(Boolean);
		return {
			messages: cachedMessages,
			fromCache: true
		};
	}

	const response = await withRetry(
		(session) =>
			lastSeenMessageId
				? ensuredMezon.client.listChannelMessages(
						session,
						isRealClan ? clanId : '0',
						channelId,
						messageId,
						direction,
						LIMIT_MESSAGE,
						topicId,
						lastSeenMessageId
					)
				: ensuredMezon.client.listChannelMessages(
						session,
						isRealClan ? clanId : '0',
						channelId,
						messageId,
						direction,
						LIMIT_MESSAGE,
						topicId
					),
		{
			scope: 'channel-messages',
			mezon: ensuredMezon
		}
	);

	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false
	};
};

type fetchMessageChannelPayload = {
	clanId: string;
	channelId: string;
	noCache?: boolean;
	messageId?: string;
	direction?: number;
	isFetchingLatestMessages?: boolean;
	isClearMessage?: boolean;
	directTimeStamp?: DirectTimeStampArg;
	viewingOlder?: boolean;
	toPresent?: boolean;
	topicId?: string;
	foundE2ee?: boolean;
};

const MESSAGE_LIST_SLICE = 100;

function isOlderMessageId(a?: string, b?: string) {
	if (!a || !b) return false;
	try {
		return BigInt(a) < BigInt(b);
	} catch {
		return a.length === b.length ? a < b : a.length < b.length;
	}
}

// Sending, failed and ephemeral rows carry a client id that the server cannot page from.
function isServerMessage(message?: MessagesEntity) {
	return !message?.isSending && !message?.isError && message?.code !== TypeMessage.Ephemeral;
}

function lastServerMessageId(ids: string[], entities?: Record<string, MessagesEntity | undefined>) {
	for (let i = ids.length - 1; i >= 0; i--) {
		if (isServerMessage(entities?.[ids[i]])) return ids[i];
	}
	return undefined;
}

const MESSAGE_ID_SEQUENCE_SHIFT = BigInt(22);
// mezon-api initializes topic counters with constant.BASE_SEED_GID in createSdTopic.
const TOPIC_MESSAGE_SEQUENCE_BASE = 438845456274;

function messageIdSequenceGap(newerId?: string, olderId?: string) {
	if (!newerId || !olderId) return 0;
	try {
		return Number((BigInt(newerId) >> MESSAGE_ID_SEQUENCE_SHIFT) - (BigInt(olderId) >> MESSAGE_ID_SEQUENCE_SHIFT));
	} catch {
		return 0;
	}
}

function getViewportSlice(sourceIds: string[], offsetId: string | undefined, direction: Direction_Mode) {
	const { length } = sourceIds;
	const index = offsetId ? sourceIds.findIndex((id, i) => id === offsetId) : -1;
	const isBackwards = direction === Direction_Mode.BEFORE_TIMESTAMP;
	const isAround = direction === Direction_Mode.AROUND_TIMESTAMP;
	const indexForDirection = isBackwards ? index : index + 1 || length;
	const sliceSize = isAround ? Math.round(MESSAGE_LIST_SLICE / 2) : MESSAGE_LIST_SLICE;
	const from = indexForDirection - sliceSize;
	const to = indexForDirection + sliceSize - 1;
	const newViewportIds = sourceIds.slice(Math.max(0, from), to + 1);

	let areSomeLocal;
	let areAllLocal;
	switch (direction) {
		case Direction_Mode.BEFORE_TIMESTAMP:
			areSomeLocal = indexForDirection >= 0;
			areAllLocal = from >= 0;
			break;
		case Direction_Mode.AFTER_TIMESTAMP:
			areSomeLocal = indexForDirection < length;
			areAllLocal = to <= length - 1;
			break;
		case Direction_Mode.AROUND_TIMESTAMP:
		default:
			areSomeLocal = newViewportIds.length > 0;
			areAllLocal = newViewportIds.length === MESSAGE_LIST_SLICE;
			break;
	}

	return { newViewportIds, areSomeLocal, areAllLocal };
}

const shouldReturnCachedMessages = (
	isFetchingLatestMessages: boolean | undefined,
	oldMessages: MessagesEntity[],
	lastSentMessage: ApiChannelMessageHeader | undefined,
	fromCache: boolean
): boolean => {
	if (!fromCache) {
		return false;
	}

	// if (isFetchingLatestMessages && oldMessages.at(-1)?.id !== lastSentMessage?.id) {
	// 	return false;
	// }

	if (fromCache) {
		return true;
	}

	return false;
};

export const fetchMessages = createAsyncThunk(
	'messages/fetchMessages',
	async (
		{
			clanId,
			channelId,
			noCache,
			messageId,
			direction,
			isFetchingLatestMessages,
			isClearMessage,
			directTimeStamp,
			viewingOlder,
			topicId,
			foundE2ee,
			toPresent
		}: fetchMessageChannelPayload,
		thunkAPI
	) => {
		try {
			const state = thunkAPI.getState() as RootState;

			let chlId = channelId;
			if (topicId) {
				chlId = topicId || '';
			}

			if (isFetchingLatestMessages) {
				thunkAPI.dispatch(messagesActions.setIdMessageToJump(null));
			}

			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			let currentUser = selectAllAccount(state);
			if (!currentUser) {
				currentUser = await thunkAPI.dispatch(accountActions.getUserProfile()).unwrap();
			}
			const lastMessageId = selectLastMessageIdByChannelId(state, chlId);
			const requestMessageId = toPresent ? '0' : messageId || '0';
			const canUseLastSeen =
				requestMessageId === '0' && !toPresent && !isClearMessage && !foundE2ee && !state.messages.isViewingOlderMessagesByChannelId[chlId];
			const lastSeenMessageId = canUseLastSeen ? getLatestCachedServerMessageId(state.messages.channelMessages[chlId]) : undefined;

			let response = await fetchMessagesCached(
				thunkAPI.getState as () => RootState,
				mezon,
				clanId,
				channelId,
				requestMessageId,
				direction,
				topicId,
				noCache,
				thunkAPI.dispatch as AppDispatch,
				lastSeenMessageId
			);

			if (lastSeenMessageId && !response.fromCache && (!response.messages || response.messages.length === 0)) {
				return {
					messages: [],
					isFetchingLatestMessages,
					isClearMessage: false,
					viewingOlder,
					foundE2ee,
					fromCache: false,
					notModified: true
				};
			}

			let fetchedLatestPage = !messageId;
			// An AFTER page includes its cursor, so nothing newer means the remembered last message is gone.
			const nothingNewer =
				direction === Direction_Mode.AFTER_TIMESTAMP && !response.messages?.some((message) => isOlderMessageId(messageId, message.id));
			// Fallback
			if (!topicId && messageId && (!response.messages || response.messages.length === 0 || nothingNewer)) {
				console.error('FALLBACK GET MESSAGES', { clanId, channelId, messageId });
				response = await fetchMessagesCached(
					thunkAPI.getState as () => RootState,
					mezon,
					clanId,
					channelId,
					undefined,
					undefined,
					topicId,
					true,
					thunkAPI.dispatch as AppDispatch
				);
				fetchedLatestPage = true;
			}

			const fromCache = response.fromCache || false;

			if (!response.messages) {
				return {
					messages: []
				};
			}
			const isClanChannel = isRealClanId(clanId);
			const liveHeader = state.messages.lastMessageByChannel[chlId] as ApiChannelMessageHeader | undefined;
			const liveLastMessage = liveHeader?.id ? liveHeader : undefined;
			// Clan channel meta is a channel-list snapshot that neither new nor deleted messages update, and a topic
			// has none, so it only fills a missing header.
			const lastSentState = !isClanChannel
				? selectDmLastSentMessage(state, channelId)
				: topicId
					? undefined
					: selectLastSentMessageId(state, channelId);

			let lastSentMessage = isClanChannel
				? liveLastMessage || lastSentState
				: isOlderMessageId(lastSentState?.id, liveHeader?.id)
					? liveHeader
					: lastSentState || liveHeader;

			if (!fromCache) {
				// The fallback page is the latest one, so its newest row also heals a tail the server no longer has.
				const newestInBatch = fetchedLatestPage || nothingNewer ? response.messages?.[0] : undefined;
				lastSentMessage =
					(response.last_sent_message as ApiChannelMessageHeader) ||
					(newestInBatch
						? ({
								id: newestInBatch.id,
								sender_id: newestInBatch.sender_id,
								timestamp_seconds: newestInBatch.create_time_seconds,
								content: newestInBatch.content
							} as ApiChannelMessageHeader)
						: lastSentMessage);
			}
			// An API snapshot can predate a socket message received during this request.
			const currentLastMessage = getMessagesState(getMessagesRootState(thunkAPI)).lastMessageByChannel[chlId];
			const lastMessageChanged = currentLastMessage?.id !== state.messages.lastMessageByChannel[chlId]?.id;
			if (lastMessageChanged && isOlderMessageId(lastSentMessage?.id, currentLastMessage?.id)) {
				lastSentMessage = currentLastMessage;
			}
			if (lastSentMessage && lastSentMessage.id && (lastSentMessage?.timestamp_seconds || 0)) {
				thunkAPI.dispatch(
					messagesActions.setLastMessage({
						...lastSentMessage,
						channel_id: chlId
					})
				);
			}

			const oldMessages = channelMessagesAdapter.getSelectors().selectAll(state.messages.channelMessages[chlId] || { ids: [], entities: {} });

			const lastLoadMessage = !fromCache ? response.messages?.at(-1) || oldMessages[0] : oldMessages[0];
			const hasMore = lastLoadMessage?.code !== EMessageCode.FIRST_MESSAGE;

			if (topicId) {
				const storeOldestId = oldMessages[0]?.id;
				const batchOldestId = response.messages?.at(-1)?.id;
				const batchLength = response.messages?.length || 0;
				const fullPageLength = LIMIT_MESSAGE - 1;
				const scannedToWindowEdge = messageIdSequenceGap(storeOldestId, batchOldestId) >= fullPageLength;
				// The server scans a sequence window, not LIMIT_MESSAGE existing rows.
				// On a fresh open, a window reaching the topic's initial seed covers all history.
				const latestId = response.last_sent_message?.id || response.messages[0]?.id;
				const messagesSinceTopicStart = messageIdSequenceGap(latestId, '0') - TOPIC_MESSAGE_SEQUENCE_BASE;
				const latestWindowReachesStart =
					requestMessageId === '0' && !!latestId && messagesSinceTopicStart >= 0 && messagesSinceTopicStart <= LIMIT_MESSAGE;
				const reachedTop =
					!fromCache &&
					(latestWindowReachesStart ||
						(direction === Direction_Mode.BEFORE_TIMESTAMP &&
							!!storeOldestId &&
							(!isOlderMessageId(batchOldestId, storeOldestId) || (batchLength < fullPageLength && !scannedToWindowEdge))));
				const oldestId = reachedTop && isOlderMessageId(batchOldestId, storeOldestId) ? batchOldestId : storeOldestId || batchOldestId;
				if (reachedTop && oldestId) {
					thunkAPI.dispatch(
						messagesActions.setFirstMessageId({
							channelId: chlId,
							firstMessageId: oldestId
						})
					);
				}
			} else {
				thunkAPI.dispatch(
					messagesActions.setFirstMessageId({
						channelId: chlId,
						firstMessageId: !hasMore ? lastLoadMessage?.id : null
					})
				);
			}

			if (shouldReturnCachedMessages(isFetchingLatestMessages, oldMessages, lastSentMessage, !!fromCache)) {
				return {
					messages: [],
					isClearMessage,
					fromCache: true
				};
			}

			let messages = response.messages.map((item: ChannelMessage) => {
				return mapMessageChannelToEntity(item, response.last_seen_message?.id);
			});

			if (!isRealClanId(clanId)) {
				const e2eeSenderIds = messages.filter((item) => Boolean(item.content?.e2ee && item.content?.t)).map((item) => item.sender_id);
				if (e2eeSenderIds.length > 0) {
					const currentUserId = currentUser?.user?.id as string;
					const senderPublicKeys = await resolveSenderPublicKeys(e2eeSenderIds, currentUserId, thunkAPI);
					messages = await MessageCrypt.decryptMessages(messages, currentUserId, senderPublicKeys);
				}
			}

			if (!state.messages.channelMessages?.[channelId]?.cache && response.last_seen_message?.id) {
				thunkAPI.dispatch(
					messagesActions.setChannelLastMessage({
						channelId: chlId,
						messageId: response.last_seen_message?.id
					})
				);
			}

			// The AFTER window spans 50 sequence numbers; past a longer run of deleted rows the latest page does not
			// connect to the cursor, so show it on its own instead of splicing it onto the current window.
			const fallbackSkipsGap =
				fetchedLatestPage &&
				!!messageId &&
				direction === Direction_Mode.AFTER_TIMESTAMP &&
				!response.messages.some((message) => message.id === messageId);

			// More messages arrived than one page holds: start over from the latest page instead of leaving a gap.
			const latestPageSkipsCache =
				!messageId &&
				!toPresent &&
				!!lastMessageId &&
				!state.messages.isViewingOlderMessagesByChannelId[chlId] &&
				messages.length > 0 &&
				messages.every((message) => isOlderMessageId(lastMessageId, message.id));

			return {
				messages,
				isFetchingLatestMessages,
				isClearMessage,
				viewingOlder,
				foundE2ee,
				toPresent: toPresent || latestPageSkipsCache || fallbackSkipsGap
			};
		} catch (error) {
			captureSentryError(error, 'messages/fetchMessages');
			return thunkAPI.rejectWithValue(error);
		}
	},
	{
		condition: ({ channelId, topicId }) => {
			if (!channelId && !topicId) {
				return false;
			}

			return true;
		}
	}
);

type LoadMoreMessArgs = {
	clanId: string;
	channelId: string;
	direction?: Direction_Mode;
	fromMobile?: boolean;
	topicId?: string;
};

export const loadMoreMessage = createAsyncThunk(
	'messages/loadMoreMessage',
	async ({ clanId, channelId, direction = Direction_Mode.BEFORE_TIMESTAMP, fromMobile = false, topicId }: LoadMoreMessArgs, thunkAPI) => {
		try {
			let chlId = channelId;
			if (topicId) {
				chlId = topicId || '';
			}

			const state = getMessagesState(getMessagesRootState(thunkAPI));
			// ignore when:
			// - jumping to present
			// - loading
			// - already have message to jump to
			// Potential bug: if the idMessageToJump is not removed, the user will not be able to load more messages
			if (state.loadingRequestsByChannel[chlId] > 0 || state.idMessageToJump?.id) {
				return;
			}

			if (direction === Direction_Mode.BEFORE_TIMESTAMP) {
				const lastScrollMessageId = state.channelViewPortMessageIds[chlId]?.find((id) =>
					isServerMessage(state.channelMessages[chlId]?.entities[id])
				);

				if (topicId) {
					return await thunkAPI.dispatch(
						fetchMessages({
							clanId,
							channelId,
							direction,
							topicId,
							messageId: lastScrollMessageId,
							noCache: true
						})
					);
				}

				return await thunkAPI.dispatch(
					fetchMessages({
						clanId,
						channelId,
						messageId: lastScrollMessageId,
						direction,
						noCache: true
					})
				);
			} else {
				const lastChannelMessageId = selectLatestMessageId(getMessagesRootState(thunkAPI), chlId);
				const viewportIds = state.channelViewPortMessageIds[chlId] || [];
				const firstScrollMessageId = lastServerMessageId(viewportIds, state.channelMessages[chlId]?.entities);
				if (!lastChannelMessageId || !firstScrollMessageId || viewportIds.includes(lastChannelMessageId)) {
					return;
				}

				if (topicId) {
					return await thunkAPI.dispatch(
						fetchMessages({
							clanId,
							channelId,
							direction,
							messageId: firstScrollMessageId,
							topicId,
							noCache: true
						})
					);
				}

				return await thunkAPI.dispatch(
					fetchMessages({
						clanId,
						channelId,
						noCache: true,
						messageId: firstScrollMessageId,
						direction
					})
				);
			}
		} catch (e) {
			captureSentryError(e, 'messages/loadMoreMessage');
			return thunkAPI.rejectWithValue(e);
		}
	}
);

type JumpToMessageArgs = {
	clanId: string;
	channelId: string;
	messageId: string;
	noCache?: boolean;
	isFetchingLatestMessages?: boolean;
	mode?: number;
	navigate?: (path: string) => void;
	topicId?: string;
};
/**
 * Jump to message by message id
 * logic:
 * 1. check if the message is in the local store
 * 2. if not, fetch the message around the message id
 * 3. set the reference message id to jump to
 * 4. jump to the message by the reference message id
 * 5. once the message is being displayed, remove the reference message id
 */
export const jumpToMessage = createAsyncThunk(
	'messages/jumpToMessage',
	async (
		{ clanId, messageId, channelId, noCache = true, isFetchingLatestMessages = false, navigate, mode, topicId }: JumpToMessageArgs,
		thunkAPI
	) => {
		let timeoutId: NodeJS.Timeout | undefined;
		try {
			thunkAPI.dispatch(messagesActions.setLoadingJumpMessage(true));
			thunkAPI.dispatch(messagesActions.setIdMessageToJump({ id: 'temp', navigate: false }));
			timeoutId = setTimeout(() => {
				thunkAPI.dispatch(messagesActions.setIdMessageToJump(null));
				thunkAPI.dispatch(messagesActions.setLoadingJumpMessage(false));
			}, 15000);
			const channelMessages = selectViewportIdsByChannelId(getMessagesRootState(thunkAPI), topicId || channelId);
			const indexMessage = channelMessages.indexOf(messageId);
			let found = true;
			if (indexMessage === -1) {
				thunkAPI.dispatch(
					channelsActions.setScrollDownVisibility({
						channelId,
						isVisible: true
					})
				);
				const response = await thunkAPI
					.dispatch(
						fetchMessages({
							clanId,
							channelId,
							noCache: true,
							messageId,
							direction: Direction_Mode.AROUND_TIMESTAMP,
							isFetchingLatestMessages,
							viewingOlder: true,
							isClearMessage: true,
							topicId
						})
					)
					.unwrap();

				const chlId = topicId || channelId;
				const stateAfterFetch = getMessagesState(getMessagesRootState(thunkAPI));
				found =
					response?.messages?.some((item) => item.id === messageId) || Boolean(stateAfterFetch.channelMessages[chlId]?.entities[messageId]);

				if (!found) {
					thunkAPI.dispatch(messagesActions.setIdMessageToJump(null));
				}
			}

			const state = thunkAPI.getState() as RootState;
			const currentClanId = state.clans?.currentClanId;
			const isDirectMessage = !clanId && !isRealClanId(currentClanId);

			const isClanChanged = currentClanId !== clanId;
			const isChannelChanged = clanId && state.channels.byClans[clanId]?.currentChannelId !== channelId;
			const shouldNavigate = !isDirectMessage && (isClanChanged || (clanId && isChannelChanged));

			if (shouldNavigate) {
				let channelPath = `/chat/clans/${clanId}/channels/${channelId}`;
				// Only a DM or group lacks a real clan id; inbox items label voice, stream, forum and app channels STREAM_MODE_DM.
				if (!isRealClanId(clanId)) {
					channelPath = `/chat/direct/message/${channelId}/${mode}`;
				}
				found &&
					thunkAPI.dispatch(
						messagesActions.setIdMessageToJump({
							id: messageId,
							navigate: true
						})
					);
				navigate && navigate(channelPath);
			} else {
				found &&
					thunkAPI.dispatch(
						messagesActions.setIdMessageToJump({
							id: messageId,
							navigate: false
						})
					);
			}
			return found;
		} catch (e) {
			captureSentryError(e, 'messages/jumpToMessage');
			thunkAPI.dispatch(messagesActions.setIdMessageToJump(null));
			if (timeoutId) clearTimeout(timeoutId);
			return thunkAPI.rejectWithValue(e);
		} finally {
			thunkAPI.dispatch(messagesActions.setLoadingJumpMessage(false));
			if (timeoutId) clearTimeout(timeoutId);
		}
	}
);

type UpdateMessageArgs = {
	clanId: string;
	channelId: string;
	messageId: string;
	mode: number;
	badge_count: number;
	message_time?: number;
	updateLast?: boolean;
	isTopic?: boolean;
	parentChannelId?: string;
	isMarkUnread?: boolean;
	unreadCount?: number;
	lastSentTimestamp?: number;
};

const lastSeenSocketWriteChainByKey = new Map<string, Promise<void>>();
const lastSeenSocketWriteGenByKey = new Map<string, number>();

function dedupeLastSeenQueuePayloads(items: readonly UpdateMessageArgs[]): UpdateMessageArgs[] {
	const lastByKey = new Map<string, UpdateMessageArgs>();
	for (const item of items) {
		lastByKey.set(item.channelId, item);
	}
	return [...lastByKey.values()];
}

function enqueueSerializedLastSeenSocketRpc(channelId: string, run: () => Promise<void>): Promise<void> {
	const key = channelId;
	const generation = (lastSeenSocketWriteGenByKey.get(key) ?? 0) + 1;
	lastSeenSocketWriteGenByKey.set(key, generation);

	const prev = lastSeenSocketWriteChainByKey.get(key) ?? Promise.resolve();

	const merged = prev
		.catch(() => undefined)
		.then(async () => {
			if (lastSeenSocketWriteGenByKey.get(key) !== generation) {
				return;
			}
			await run();
		});

	lastSeenSocketWriteChainByKey.set(key, merged);
	void merged.finally(() => {
		if (lastSeenSocketWriteChainByKey.get(key) === merged) {
			lastSeenSocketWriteChainByKey.delete(key);
			lastSeenSocketWriteGenByKey.delete(key);
		}
	});
	return merged;
}

const lastSeenSocketRpcFingerprintByChannelId = new Map<string, string>();

async function performDedupedSerializedLastSeenSocketRpc(params: {
	mezon: MezonValueContext;
	clanId: string;
	channelId: string;
	mode: number;
	messageId: string;
	messageTimeSeconds: number;
	badgeCount: number;
}): Promise<void> {
	const { mezon, clanId, channelId, mode, messageId, messageTimeSeconds, badgeCount } = params;
	const fingerprint = `${clanId}|${mode}|${badgeCount}|${messageTimeSeconds}|${messageId}`;

	await enqueueSerializedLastSeenSocketRpc(channelId, async () => {
		if (lastSeenSocketRpcFingerprintByChannelId.get(channelId) === fingerprint) {
			return;
		}
		const client = mezon.clientRef.current;
		if (!client) return;
		await client.writeLastSeenMessage(mezon.session, clanId, channelId, mode, messageId, messageTimeSeconds, badgeCount);
		if (lastSeenSocketRpcFingerprintByChannelId.size >= 500) {
			lastSeenSocketRpcFingerprintByChannelId.clear();
		}
		lastSeenSocketRpcFingerprintByChannelId.set(channelId, fingerprint);
	});
}

async function executeUpdateLastSeenMessageBody(args: UpdateMessageArgs, thunkAPI: GetThunkAPI<unknown>): Promise<void> {
	const {
		clanId,
		channelId,
		messageId,
		mode,
		badge_count,
		message_time,
		updateLast = false,
		isTopic = false,
		parentChannelId,
		isMarkUnread = false,
		unreadCount,
		lastSentTimestamp
	} = args;
	const now = Math.floor(Date.now() / 1000);
	const effectiveTime = message_time !== undefined ? message_time : now;
	const state = thunkAPI.getState() as RootState;
	const isDM = isDMStreamMode(mode) || !isRealClanId(clanId);

	if (!isDM) {
		const lookupChannelId = isTopic && parentChannelId ? parentChannelId : channelId;
		const channel = selectChannelById(state, lookupChannelId);
		if (!channel) {
			return;
		}
	} else {
		const dmEntities = selectDirectMessageEntities(state);
		if (!dmEntities[channelId]) {
			return;
		}
	}

	const channelsLoadingStatus = selectLoadingStatus(state);
	const clansLoadingStatus = selectClansLoadingStatus(state);
	if (!isDM && (channelsLoadingStatus === 'loading' || clansLoadingStatus === 'loading')) {
		thunkAPI.dispatch(
			messagesActions.queueLastSeenMessage({
				clanId,
				channelId,
				messageId,
				mode,
				badge_count,
				message_time,
				isTopic,
				parentChannelId,
				isMarkUnread,
				unreadCount,
				lastSentTimestamp
			})
		);
		return;
	}

	let badgeCount = badge_count;

	if (!isDM && !isMarkUnread) {
		const currentChannelBadge = getCurrentChannelBadgeCount({ getState: () => thunkAPI.getState() as RootState }, clanId, channelId);
		badgeCount = currentChannelBadge;
	}

	const applyLocalLastSeenState = (preserveBadge = false) => {
		if (!isDM) {
			badgeService.resetChannel({
				clanId,
				channelId,
				badgeCount: preserveBadge ? 0 : badgeCount,
				timestamp: effectiveTime,
				messageId,
				isTopic,
				lastSentTimestamp,
				preserveBadge
			});
		} else {
			badgeService.resetDm(channelId, effectiveTime, messageId, unreadCount, lastSentTimestamp, isMarkUnread);
		}

		if (!isDM && isRealClanId(clanId)) {
			if (isMarkUnread) {
				thunkAPI.dispatch(clansActions.setHasUnreadMessage({ clanId, hasUnread: true }));
			} else {
				const latestState = thunkAPI.getState() as RootState;
				const hasUnread = selectClanHasUnreadMessage(latestState, clanId);
				if (hasUnread) {
					requestIdleCallback(() => {
						thunkAPI.dispatch(clansActions.updateHasUnreadBasedOnChannels({ clanId }));
					});
				}
			}
		}
	};

	applyLocalLastSeenState();

	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!isMezonClientSocketOpen(mezon)) {
			thunkAPI.dispatch(
				messagesActions.queueLastSeenMessage({
					clanId,
					channelId,
					messageId,
					mode,
					badge_count: badgeCount,
					message_time,
					isTopic,
					parentChannelId,
					isMarkUnread,
					unreadCount,
					lastSentTimestamp
				})
			);
			return;
		}
		const queuedMessages = (thunkAPI.getState() as RootState).messages?.queuedLastSeenMessages ?? [];
		const lastQueuedForChannel = dedupeLastSeenQueuePayloads(queuedMessages).find((q) => q.channelId === channelId);
		const queuedAlsoTargetsThisSeen =
			lastQueuedForChannel !== undefined &&
			lastQueuedForChannel.messageId === messageId &&
			Boolean(lastQueuedForChannel.isMarkUnread) === Boolean(isMarkUnread) &&
			(lastQueuedForChannel.message_time === undefined
				? message_time === undefined
				: Math.floor(lastQueuedForChannel.message_time) === Math.floor(effectiveTime));

		if (queuedMessages.length > 0) {
			await thunkAPI.dispatch(processQueuedLastSeenMessages()).unwrap();
		}

		if (!queuedAlsoTargetsThisSeen) {
			if (lastQueuedForChannel) {
				applyLocalLastSeenState(true);
			}
			await performDedupedSerializedLastSeenSocketRpc({
				mezon,
				clanId: isDM ? '0' : clanId,
				channelId,
				mode,
				messageId,
				messageTimeSeconds: effectiveTime,
				badgeCount
			});
		}
	} catch (e) {
		console.error(e, 'updateLastSeenMessage writeSocket');
		if ((e as { error?: { message?: string } })?.error?.message === 'permission denied') {
			return;
		}
		thunkAPI.dispatch(
			messagesActions.queueLastSeenMessage({
				clanId,
				channelId,
				messageId,
				mode,
				badge_count: badgeCount,
				message_time,
				isTopic,
				parentChannelId,
				isMarkUnread,
				unreadCount,
				lastSentTimestamp
			})
		);
	}
}

export const updateLastSeenMessage = createAsyncThunk(
	'messages/updateLastSeenMessage',
	async (args: UpdateMessageArgs, thunkAPI) => {
		await executeUpdateLastSeenMessageBody(args, thunkAPI);
	},
	{
		condition: ({ channelId, messageId, isMarkUnread }, { getState }) => {
			if (isMarkUnread) {
				return true;
			}
			const state = getState() as MessagesRootState;
			const message = selectMessageEntityById(state, channelId, messageId);
			if (!message) {
				return false;
			}
			if (message.isSending) {
				return false;
			}
			return true;
		}
	}
);

export const processQueuedLastSeenMessages = createAsyncThunk('messages/processQueuedLastSeenMessages', async (_, thunkAPI) => {
	const state = thunkAPI.getState() as RootState;
	const queuedMessages = state.messages.queuedLastSeenMessages;

	if (queuedMessages.length === 0) {
		return;
	}

	thunkAPI.dispatch(messagesActions.clearQueuedLastSeenMessages());

	const uniqueQueued = dedupeLastSeenQueuePayloads(queuedMessages);
	for (const queuedMessage of uniqueQueued) {
		const channelEntity = state.channelmeta?.entities?.[queuedMessage.channelId];
		const actualBadgeCount = queuedMessage.isMarkUnread
			? queuedMessage.badge_count
			: channelEntity?.count_mess_unread || queuedMessage.badge_count;
		await executeUpdateLastSeenMessageBody({ ...queuedMessage, badge_count: actualBadgeCount }, thunkAPI);
	}
});

type SendMessagePayload = {
	clanId: string;
	channelId: string;
	content: IMessageSendPayload;
	mentions?: Array<ApiMessageMention>;
	attachments?: Array<ApiMessageAttachment & { uploadPath?: string; uploadName?: string }>;
	references?: Array<ApiMessageRef>;
	anonymous?: boolean;
	mentionEveryone?: boolean;
	mode: number;
	senderId: string;
	isPublic: boolean;
	avatar?: string;
	username?: string;
	code?: number;
	clientSendTime?: number;
	tempId?: string;
	topicId?: string;
	isFirstTopicMessage?: boolean;
};

export const sendMessageViaApi = createAsyncThunk('messages/sendMessageViaApi', async (payload: SendMessagePayload, thunkAPI) => {
	const { mentions, attachments, references, anonymous, mentionEveryone, channelId, mode, isPublic, clanId, senderId, avatar, username, code } =
		payload;

	const content = payload.content;
	const clientSendTime = Date.now();
	const tempId = `${payload.channelId}-${clientSendTime}`;

	const id = Snowflake.generate();
	const MAX_RETRIES = 3;
	const RETRY_DELAY_MS = 500;

	async function doSend(uploadedFiles: ApiMessageAttachment[], retryCount = 0): Promise<{ channel_id?: string }> {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const session = mezon.sessionRef.current;
			const client = mezon.clientRef.current;

			if (!client || !session || !channelId) {
				throw new Error('Client is not initialized');
			}

			return await client.sendChannelMessage(
				session,
				clanId,
				channelId,
				mode,
				isPublic,
				typeof content === 'object' ? JSON.stringify(content) : content,
				mentions,
				uploadedFiles,
				references,
				anonymous,
				mentionEveryone,
				avatar,
				code
			);
		} catch (error) {
			if (retryCount < MAX_RETRIES - 1) {
				thunkAPI.dispatch(messagesActions.markAsError({ messageId: id, channelId }));
				await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
				return doSend(uploadedFiles, retryCount + 1);
			}

			thunkAPI.dispatch(messagesActions.remove({ channelId, messageId: id }));
			throw error;
		}
	}

	async function fakeItUntilYouMakeIt() {
		const rootState = thunkAPI.getState() as RootState;
		const currentUser = selectAllAccount(rootState);
		const isRealClan = !isDMStreamMode(mode) && isRealClanId(clanId);

		const overrideAvatar = getUserAvatarOverride(senderId);
		const overrideClanAvatar = isRealClan ? getUserClanAvatarOverride(senderId, clanId) : undefined;

		let clanAvatar = avatar;
		if (isRealClan && currentUser?.user?.id) {
			const userClanProfile = selectUserClanProfileByClanID(clanId, currentUser.user.id)(rootState);
			clanAvatar = overrideClanAvatar || userClanProfile?.avatar || avatar;
		}

		const finalAvatar = overrideAvatar || avatar;

		const fakeMessage: ChannelMessageWithClientMeta = {
			id,
			code: code || 0,
			channel_id: channelId,
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-expect-error
			content,
			attachments,
			create_time_seconds: clientSendTime / 1000,
			create_time: new Date(clientSendTime).toISOString(),
			client_send_time: clientSendTime,
			temp_id: tempId,
			sender_id: anonymous ? NX_CHAT_APP_ANNONYMOUS_USER_ID : senderId,
			username: anonymous ? '' : username || '',
			avatar: anonymous ? '' : finalAvatar,
			clan_avatar: isRealClan && !anonymous ? clanAvatar : undefined,
			clan_id: isRealClan ? clanId : undefined,
			isSending: true,
			references: references?.filter((item) => item) || [],
			isMe: true,
			hide_editted: true,
			isAnonymous: anonymous,
			isError: false,
			isErrorRetry: false
		};

		const fakeMess = await thunkAPI
			.dispatch(
				messagesActions.mapMessageChannelToEntityAction({
					message: fakeMessage
				})
			)
			.unwrap();

		const state = getMessagesState(getMessagesRootState(thunkAPI));
		const isViewingOlderMessages = state.isViewingOlderMessagesByChannelId[channelId];

		if (!isViewingOlderMessages) {
			thunkAPI.dispatch(messagesActions.addNewMessage(fakeMess));
		}

		// eslint-disable-next-line no-useless-catch
		try {
			thunkAPI.dispatch(messagesActions.setIdMessageToJump(null));
			thunkAPI.dispatch(messagesActions.markAsSent({ id, mess: fakeMess }));

			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const session = mezon.sessionRef.current;
			const client = mezon.clientRef.current;

			if (!client || !session || !channelId) {
				throw new Error('Client is not initialized');
			}

			if (attachments && attachments.length > 0) {
				thunkAPI.dispatch(handleUploadFileToMinIO(attachments));
				thunkAPI.dispatch(
					messagesActions.updateSendingMessageAttachments({
						channelId,
						messageId: id,
						attachments: toPublicMessageAttachments(attachments)
					})
				);
			}

			const messageResult = await doSend(attachments || []);

			if (!isViewingOlderMessages && messageResult?.channel_id) {
				const timestamp = Date.now() / 1000;
				thunkAPI.dispatch(
					channelMetaActions.setChannelLastSeenTimestamp({
						channelId,
						timestamp,
						messageId: messageResult.channel_id,
						clanId
					})
				);
			}

			return messageResult;
		} catch (error) {
			throw error;
		}
	}

	try {
		return await fakeItUntilYouMakeIt();
	} catch (error) {
		console.error(error);
		throw error;
	}
});

export type EditMessageViaApiPayload = {
	channelId: string;
	clanId: string;
	mode: number;
	isPublic: boolean;
	messageId: string;
	content: IMessageSendPayload;
	mentions?: ApiMessageMention[];
	attachments?: ApiMessageAttachment[];
	hideEditted?: boolean;
	topicId?: string;
	isTopic?: boolean;
	createTimeSeconds?: number;
};

export const editMessageViaApi = createAsyncThunk('messages/editMessageViaApi', async (payload: EditMessageViaApiPayload, thunkAPI) => {
	const { channelId, clanId, mode, isPublic, messageId, content, mentions, attachments, hideEditted, topicId, isTopic, createTimeSeconds } =
		payload;

	// eslint-disable-next-line no-useless-catch
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const session = mezon.sessionRef.current;
		const client = mezon.clientRef.current;

		if (!client || !session || !channelId) {
			throw new Error('Client is not initialized');
		}

		const trimContent: IMessageSendPayload = {
			...content,
			t: content.t?.trim()
		};
		const state = thunkAPI.getState() as RootState;
		const existingMessage = selectMessageByMessageId(state, channelId, messageId);
		const isAttachmentFieldUpdate = attachments !== undefined;
		const hasExistingAttachments = (existingMessage?.attachments?.length ?? 0) > 0 || createTimeSeconds !== undefined;
		const messageCreateTimeSeconds = getMessageCreateTimeSeconds(existingMessage ?? {}) ?? createTimeSeconds;

		let contentForUpdate = trimContent;
		if (hasExistingAttachments && !isAttachmentFieldUpdate) {
			contentForUpdate = withCreateTimeSecondsInUpdateContent(trimContent, messageCreateTimeSeconds);
		}

		const stringifiedContent = JSON.stringify(contentForUpdate);
		const finalTopicId = topicId || '0';
		const updateAttachments = isAttachmentFieldUpdate ? attachments : undefined;

		const res = await client.updateChannelMessage(
			session,
			clanId || '0',
			channelId || '0',
			mode,
			isPublic,
			messageId || '0',
			stringifiedContent,
			mentions,
			updateAttachments,
			messageCreateTimeSeconds,
			hideEditted,
			finalTopicId,
			!!isTopic
		);

		return res;
	} catch (error) {
		throw error;
	}
});

type UploadableAttachment = ApiMessageAttachment & { uploadPath?: string; uploadName?: string; multipart?: PreparedMultipartPlan };

const getUploadableKeys = (attachments: UploadableAttachment[]): string[] =>
	attachments.flatMap((attachment) => {
		if (!attachment.uploadPath) return [];
		const key = getPresignUploadKey(attachment.uploadName);
		return key ? [key] : [];
	});

const filterUnfinishedAttachments = <T extends UploadableAttachment>(
	attachments: T[],
	uploadedKeys: ReadonlySet<string>,
	inFlightKeys?: ReadonlySet<string>
): T[] =>
	attachments.filter((attachment) => {
		const key = getPresignUploadKey(attachment.uploadName);
		return !(key && (uploadedKeys.has(key) || inFlightKeys?.has(key)));
	});

type UploadAttachmentsCallbacks = {
	onAttachmentUploaded?: (key: string) => void | Promise<void>;
	onAttachmentFailed?: (key: string, error: unknown) => void | Promise<void>;
	shouldClearProgress?: (key: string) => boolean;
};

const uploadAttachmentsToMinIO = async (
	attachments: UploadableAttachment[],
	thunkAPI: GetThunkAPI<unknown>,
	callbacks?: UploadAttachmentsCallbacks
): Promise<string[]> => {
	const keys = new Set<string>();
	try {
		const hasMultipart = attachments.some((attachment) => Boolean(attachment.multipart));
		let finishMultipart:
			| ((request: { filename: string; upload_id: string; parts: { part_number: number; e_tag: string }[] }) => Promise<unknown>)
			| undefined;
		if (hasMultipart) {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const client = mezon.clientRef.current;
			const session = mezon.sessionRef.current;
			if (!client || !session) throw new Error('Client is not initialized');
			finishMultipart = (request) => client.multipartUploadAttachmentFileFinish(session, request);
		}
		const uploadedFiles = (
			await getWebUploadedAttachments({
				attachments,
				finishMultipart,
				onAttachmentUploaded: async (key) => {
					keys.add(key);
					thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key, progress: 1 }));
					await callbacks?.onAttachmentUploaded?.(key);
				},
				onAttachmentFailed: async (key, error) => {
					keys.delete(key);
					thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key }));
					await callbacks?.onAttachmentFailed?.(key, error);
				},
				onProgress: (key, progress) => {
					keys.add(key);
					thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key, progress }));
				}
			})
		).filter((attachment) => Boolean(attachment));
		return uploadedFiles as string[];
	} finally {
		keys.forEach((key) => {
			if (!callbacks?.shouldClearProgress || callbacks.shouldClearProgress(key)) {
				thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key }));
			}
		});
	}
};

export const handleUploadFileToMinIO = createAsyncThunk('chat/handleUploadFileToMinIO', async (attachments: UploadableAttachment[], thunkAPI) =>
	uploadAttachmentsToMinIO(attachments, thunkAPI)
);

const PENDING_UPLOAD_HEARTBEAT_MS = 30000;

const runResumedAttachmentUploads = async (
	thunkAPI: GetThunkAPI<unknown>,
	{
		upload,
		attachments,
		uploadedKeys
	}: {
		upload: PendingUpload;
		attachments: UploadableAttachment[];
		uploadedKeys: Set<string>;
	}
): Promise<string[] | undefined> => {
	const remaining = filterUnfinishedAttachments(attachments, uploadedKeys);
	if (remaining.length === 0) {
		const presignFinish = [...uploadedKeys];
		void updatePendingUpload(upload.messageId, { presignFinish }).catch(() => undefined);
		return presignFinish;
	}
	const inFlightKeys = new Set<string>(getUploadableKeys(remaining));
	const failedKeys = new Set<string>();
	const batchRemainingKeys = new Set<string>(inFlightKeys);
	const batchFailedKeys = new Set<string>();
	let batchSettled = false;
	let patchChain: Promise<unknown> = Promise.resolve();
	let patchRunning = false;
	let pendingPatch = false;
	let patchTimer: ReturnType<typeof setTimeout> | undefined;
	let lastPatchAt = 0;
	let resolveAllSettled: (() => void) | undefined;
	const allSettled = new Promise<void>((resolve) => {
		resolveAllSettled = resolve;
	});
	const clearPatchTimer = () => {
		if (!patchTimer) return;
		clearTimeout(patchTimer);
		patchTimer = undefined;
	};
	const cancelPendingPatch = () => {
		clearPatchTimer();
		pendingPatch = false;
	};
	const maybeResolveAllSettled = () => {
		if (inFlightKeys.size === 0) {
			cancelPendingPatch();
			resolveAllSettled?.();
		}
	};
	const runNextPatch = () => {
		if (patchRunning || !pendingPatch || inFlightKeys.size === 0) return;
		if (lastPatchAt > 0) {
			const waitMs = lastPatchAt + PRESIGN_PROGRESS_PATCH_INTERVAL_MS - Date.now();
			if (waitMs > 0) {
				if (!patchTimer) {
					patchTimer = setTimeout(() => {
						patchTimer = undefined;
						runNextPatch();
					}, waitMs);
				}
				return;
			}
		}
		clearPatchTimer();
		pendingPatch = false;
		patchRunning = true;
		lastPatchAt = Date.now();
		const presignFinish = uploadedKeys.size > 0 ? [...uploadedKeys] : undefined;
		const presignFailed = [...failedKeys];
		const next = patchChain.then(
			() => thunkAPI.dispatch(patchPendingUpload({ upload, presignFinish, presignFailed, deletePending: false })).unwrap(),
			() => thunkAPI.dispatch(patchPendingUpload({ upload, presignFinish, presignFailed, deletePending: false })).unwrap()
		);
		const finish = () => {
			patchRunning = false;
			runNextPatch();
		};
		patchChain = next.then(finish, finish);
	};
	const schedulePatch = () => {
		if (inFlightKeys.size === 0) return;
		pendingPatch = true;
		runNextPatch();
	};
	const heartbeat = setInterval(() => void updatePendingUpload(upload.messageId).catch(() => undefined), PENDING_UPLOAD_HEARTBEAT_MS);
	try {
		const newlyUploaded = await uploadAttachmentsToMinIO(remaining, thunkAPI, {
			onAttachmentUploaded: async (key) => {
				batchRemainingKeys.delete(key);
				inFlightKeys.delete(key);
				failedKeys.delete(key);
				uploadedKeys.add(key);
				await updatePendingUpload(upload.messageId, { uploadedKeys: [...uploadedKeys] }).catch(() => undefined);
				maybeResolveAllSettled();
			},
			onAttachmentFailed: async (key) => {
				batchRemainingKeys.delete(key);
				batchFailedKeys.add(key);
				inFlightKeys.delete(key);
				failedKeys.add(key);
				if (inFlightKeys.size > 0) {
					schedulePatch();
				} else if (batchSettled) {
					cancelPendingPatch();
					resolveAllSettled?.();
				}
			},
			shouldClearProgress: (key) => !inFlightKeys.has(key) && !uploadedKeys.has(key)
		});
		batchSettled = true;
		for (const key of newlyUploaded) {
			if (key) {
				batchRemainingKeys.delete(key);
				inFlightKeys.delete(key);
				failedKeys.delete(key);
				uploadedKeys.add(key);
			}
		}
		for (const key of batchRemainingKeys) {
			inFlightKeys.delete(key);
			failedKeys.delete(key);
			uploadedKeys.add(key);
		}
		batchRemainingKeys.clear();
		if (failedKeys.size > 0) {
			return undefined;
		}
		const presignFinish = [...uploadedKeys];
		void updatePendingUpload(upload.messageId, { presignFinish }).catch(() => undefined);
		return presignFinish;
	} catch {
		batchSettled = true;
		if (batchFailedKeys.size === 0) {
			for (const key of batchRemainingKeys) {
				inFlightKeys.delete(key);
				failedKeys.add(key);
				thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key }));
			}
			batchRemainingKeys.clear();
			maybeResolveAllSettled();
		} else if (inFlightKeys.size > 0) {
			await allSettled;
			cancelPendingPatch();
			await patchChain;
		}
		return undefined;
	} finally {
		cancelPendingPatch();
		clearInterval(heartbeat);
	}
};

/**
 * The message as it stands now, so the presign patch keeps an edit made while the upload ran.
 * The server counts one listChannelMessages as 16 sends, so fetching it for every attachment
 * send runs into 429 at the default limit: read the store copy whenever the message is loaded.
 * Not for E2EE, whose store copy holds the decrypted text the patch would publish.
 */
const getPendingUploadMessage = async (
	upload: PendingUpload,
	thunkAPI: GetThunkAPI<unknown>
): Promise<Pick<ChannelMessage, 'content' | 'mentions'> | undefined> => {
	const mezon = await ensureSocket(getMezonCtx(thunkAPI));
	if (!checkE2EE(upload.clanId, upload.channelId, thunkAPI, upload.mode)) {
		const loaded = selectMessageByMessageId(thunkAPI.getState() as RootState, upload.channelId, upload.messageId);
		if (loaded) return loaded;
	}
	const response = await mezon.client.listChannelMessages(
		mezon.session,
		upload.clanId,
		upload.channelId,
		upload.messageId,
		Direction_Mode.AFTER_TIMESTAMP,
		1
	);
	return response?.messages?.find((message) => (message.id || message.message_id) === upload.messageId);
};

const patchPendingUpload = createAsyncThunk(
	'messages/patchPendingUpload',
	async (
		{
			upload,
			presignFinish,
			presignFailed: explicitFailed,
			imageQr = false,
			bankTransfer,
			deletePending = true
		}: {
			upload: PendingUpload;
			presignFinish?: string[];
			presignFailed?: string[];
			imageQr?: boolean;
			bankTransfer?: IBankTransferOnMessage;
			deletePending?: boolean;
		},
		thunkAPI
	): Promise<IMessageSendPayload | undefined> => {
		// Every key the upload did not finish is failed, so none is left "uploading" for its 24 hours as an ingest video.
		const presignFailed =
			explicitFailed ??
			upload.attachments.flatMap((attachment) => {
				const key = getPresignUploadKey(attachment.uploadName);
				return key && !presignFinish?.includes(key) ? [key] : [];
			});
		const presign = {
			...(presignFinish && { presign_finish: presignFinish }),
			...(presignFailed.length > 0 && { presign_failed: presignFailed })
		};
		let patched: IMessageSendPayload | undefined;
		for (let attempt = 0; attempt < PRESIGN_PATCH_BACKOFF_MS.length; attempt++) {
			try {
				const current = await getPendingUploadMessage(upload, thunkAPI);
				const currentContent = typeof current?.content === 'string' ? safeJSONParse(current.content) : current?.content;
				const base = (currentContent && typeof currentContent === 'object' ? currentContent : upload.content) as IMessageSendPayload & {
					presign_failed?: string[];
				};
				const { presign_failed: _prevFailed, ...baseContent } = base;
				const content: IMessageSendPayload = { ...baseContent, ...presign };
				let sent: IMessageSendPayload = imageQr ? withImageQrFlag(content) : content;
				if (bankTransfer && !sent.e2ee) {
					sent = withBankTransfer(sent, bankTransfer);
				}
				await thunkAPI
					.dispatch(
						editMessageViaApi({
							content: sent,
							channelId: upload.channelId,
							clanId: upload.clanId,
							isPublic: upload.isPublic,
							messageId: upload.messageId,
							mentions: current ? current.mentions : upload.mentions,
							mode: upload.mode,
							hideEditted: true,
							createTimeSeconds: upload.createTimeSeconds
						})
					)
					.unwrap();
				patched = sent;
				break;
			} catch (e) {
				console.error(`presign patch failed (attempt ${attempt + 1}/${PRESIGN_PATCH_BACKOFF_MS.length})`, e);
				const wait = PRESIGN_PATCH_BACKOFF_MS[attempt];
				if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
			}
		}
		if (deletePending) {
			await deletePendingUpload(upload.messageId).catch(() => undefined);
		}
		if (patched || deletePending) {
			presignFinish?.forEach((key) => thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key })));
			presignFailed.forEach((key) => thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key })));
		}
		return patched;
	}
);

export type PresignUploadStatus = 'failed' | 'retrying';

export type PresignUploadState = { status: PresignUploadStatus; expiresAt?: number };

type PendingStatePatch = {
	deletePending: boolean;
	immediate: boolean;
	promise: Promise<IMessageSendPayload | undefined>;
	resolve: (patched: IMessageSendPayload | undefined) => void;
};

type PresignUploadSession = {
	upload: PendingUpload;
	attachments: UploadableAttachment[];
	publicAttachments: ApiMessageAttachment[];
	storeChannelId: string;
	presignIngest: string[];
	hasImageQr: () => boolean;
	getBankTransfer: () => IBankTransferOnMessage | undefined;
	onFinalPatched?: (patched: IMessageSendPayload, imageBkInPatch?: IBankTransferOnMessage) => Promise<void>;
	uploadedKeys: Set<string>;
	inFlightKeys: Set<string>;
	failedKeys: Set<string>;
	presignFinish?: string[];
	retrying: boolean;
	retryGeneration: number;
	finalized: boolean;
	lastError?: unknown;
	heartbeat?: ReturnType<typeof setInterval>;
	releaseLock?: () => void;
	patchChain: Promise<unknown>;
	patchRunning: boolean;
	pendingStatePatch?: PendingStatePatch;
	patchTimer?: ReturnType<typeof setTimeout>;
	lastPatchAt: number;
};

const presignUploadRetries = new Map<string, PresignUploadSession>();

const getPresignUploadRetryKey = (channelId: string, messageId: string) => `${channelId}:${messageId}`;

const enqueueSessionPatch = <T>(session: PresignUploadSession, run: () => Promise<T>): Promise<T> => {
	const next = session.patchChain.then(run, run);
	session.patchChain = next.catch(() => undefined);
	return next;
};

const clearSessionPatchTimer = (session: PresignUploadSession) => {
	if (!session.patchTimer) return;
	clearTimeout(session.patchTimer);
	session.patchTimer = undefined;
};

const cancelPendingStatePatch = (session: PresignUploadSession) => {
	clearSessionPatchTimer(session);
	const pending = session.pendingStatePatch;
	if (!pending) return;
	session.pendingStatePatch = undefined;
	pending.resolve(undefined);
};

const runNextSessionStatePatch = (thunkAPI: GetThunkAPI<unknown>, session: PresignUploadSession) => {
	if (session.patchRunning || session.finalized) return;
	const pending = session.pendingStatePatch;
	if (!pending) return;

	if (!pending.immediate && session.lastPatchAt > 0) {
		const waitMs = session.lastPatchAt + PRESIGN_PROGRESS_PATCH_INTERVAL_MS - Date.now();
		if (waitMs > 0) {
			if (!session.patchTimer) {
				session.patchTimer = setTimeout(() => {
					session.patchTimer = undefined;
					runNextSessionStatePatch(thunkAPI, session);
				}, waitMs);
			}
			return;
		}
	}

	clearSessionPatchTimer(session);
	session.pendingStatePatch = undefined;
	session.patchRunning = true;
	session.lastPatchAt = Date.now();

	const deletePending = pending.deletePending && session.inFlightKeys.size === 0 && !session.retrying;
	const presignFinish = session.uploadedKeys.size > 0 ? [...session.uploadedKeys] : undefined;
	const presignFailed = [...session.failedKeys];

	const done = (patched: IMessageSendPayload | undefined) => {
		session.patchRunning = false;
		pending.resolve(patched);
		runNextSessionStatePatch(thunkAPI, session);
	};

	void enqueueSessionPatch(session, () =>
		thunkAPI.dispatch(patchPendingUpload({ upload: session.upload, presignFinish, presignFailed, deletePending })).unwrap()
	).then(done, () => done(undefined));
};

const scheduleSessionStatePatch = (
	thunkAPI: GetThunkAPI<unknown>,
	session: PresignUploadSession,
	{ deletePending = false, immediate = false }: { deletePending?: boolean; immediate?: boolean } = {}
): Promise<IMessageSendPayload | undefined> => {
	if (session.finalized) return Promise.resolve(undefined);

	let pending = session.pendingStatePatch;
	if (!pending) {
		let resolve!: (patched: IMessageSendPayload | undefined) => void;
		const promise = new Promise<IMessageSendPayload | undefined>((res) => {
			resolve = res;
		});
		pending = { deletePending, immediate, promise, resolve };
		session.pendingStatePatch = pending;
	} else {
		pending.deletePending = pending.deletePending || deletePending;
		pending.immediate = pending.immediate || immediate;
	}

	if (pending.immediate) {
		clearSessionPatchTimer(session);
	}
	runNextSessionStatePatch(thunkAPI, session);
	return pending.promise;
};

const ensureSessionHeartbeat = (session: PresignUploadSession) => {
	if (session.heartbeat) return;
	session.heartbeat = setInterval(() => void updatePendingUpload(session.upload.messageId).catch(() => undefined), PENDING_UPLOAD_HEARTBEAT_MS);
};

const stopSessionHeartbeat = (session: PresignUploadSession) => {
	if (!session.heartbeat) return;
	clearInterval(session.heartbeat);
	session.heartbeat = undefined;
};

const releaseSessionLock = (session: PresignUploadSession) => {
	const release = session.releaseLock;
	session.releaseLock = undefined;
	release?.();
};

const getAttachmentPresignExpiresAt = (attachment: UploadableAttachment): number | undefined => {
	const urls = attachment.multipart?.urls?.length ? attachment.multipart.urls : attachment.uploadPath ? [attachment.uploadPath] : [];
	let earliest: number | undefined;
	for (const url of urls) {
		const expiry = presignedUrlExpiry(url);
		if (expiry !== undefined) {
			earliest = earliest === undefined ? expiry : Math.min(earliest, expiry);
		}
	}
	return earliest;
};

const getSessionRetryExpiresAt = (session: PresignUploadSession): number | undefined => {
	if (session.presignFinish) return undefined;
	const fallback = session.upload.createTimeSeconds * 1000 + PRESIGN_PUT_URL_TTL_MS;
	const retryable = filterUnfinishedAttachments(session.attachments, session.uploadedKeys, session.inFlightKeys);
	const candidates = retryable.length > 0 ? retryable : filterUnfinishedAttachments(session.attachments, session.uploadedKeys);
	let latest: number | undefined;
	for (const attachment of candidates) {
		if (!attachment.uploadPath && !attachment.multipart?.urls?.length) continue;
		const expiry = getAttachmentPresignExpiresAt(attachment) ?? fallback;
		latest = latest === undefined ? expiry : Math.max(latest, expiry);
	}
	return latest ?? fallback;
};

const markPresignUploadFailed = (thunkAPI: GetThunkAPI<unknown>, session: PresignUploadSession) => {
	const channelId = session.storeChannelId;
	const { messageId } = session.upload;
	const expiresAt = getSessionRetryExpiresAt(session);
	if (expiresAt !== undefined && Date.now() >= expiresAt) {
		thunkAPI.dispatch(messagesActions.setPresignUploadStatus({ channelId, messageId }));
		return;
	}
	presignUploadRetries.set(getPresignUploadRetryKey(channelId, messageId), session);
	thunkAPI.dispatch(messagesActions.setPresignUploadStatus({ channelId, messageId, status: 'failed', expiresAt }));
};

const runFinalSessionPatch = async (thunkAPI: GetThunkAPI<unknown>, session: PresignUploadSession): Promise<IMessageSendPayload | undefined> => {
	cancelPendingStatePatch(session);
	const imageQrInPatch = session.hasImageQr();
	const imageBkInPatch = imageQrInPatch ? session.getBankTransfer() : undefined;
	try {
		const patched = await enqueueSessionPatch(session, () =>
			thunkAPI
				.dispatch(
					patchPendingUpload({
						upload: session.upload,
						presignFinish: session.presignFinish,
						presignFailed: [],
						imageQr: imageQrInPatch,
						bankTransfer: imageBkInPatch,
						deletePending: true
					})
				)
				.unwrap()
		);
		if (!patched) {
			session.finalized = false;
			markPresignUploadFailed(thunkAPI, session);
			return undefined;
		}
		thunkAPI.dispatch(messagesActions.setPresignUploadStatus({ channelId: session.storeChannelId, messageId: session.upload.messageId }));
		await session.onFinalPatched?.(patched, imageBkInPatch);
		return patched;
	} catch {
		session.finalized = false;
		markPresignUploadFailed(thunkAPI, session);
		return undefined;
	} finally {
		new Set([...session.presignIngest, ...session.uploadedKeys]).forEach((key) =>
			thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key }))
		);
		releaseSessionLock(session);
	}
};

const finalizeSessionAllUploaded = async (
	thunkAPI: GetThunkAPI<unknown>,
	session: PresignUploadSession,
	{ waitBeforePatch = true, awaitPatch = true }: { waitBeforePatch?: boolean; awaitPatch?: boolean } = {}
): Promise<IMessageSendPayload | undefined> => {
	if (session.finalized) return undefined;
	session.finalized = true;
	cancelPendingStatePatch(session);
	stopSessionHeartbeat(session);
	if (!session.presignFinish) {
		session.presignFinish = [...session.uploadedKeys];
		void updatePendingUpload(session.upload.messageId, { presignFinish: session.presignFinish }).catch(() => undefined);
	}
	if (waitBeforePatch) {
		session.presignIngest.forEach((key) => thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key, progress: 1 })));
		thunkAPI.dispatch(
			messagesActions.updateSendingMessageAttachments({
				channelId: session.storeChannelId,
				messageId: session.upload.messageId,
				attachments: session.publicAttachments
			})
		);
		await new Promise((resolve) => setTimeout(resolve, 1000));
	}
	const patchPromise = runFinalSessionPatch(thunkAPI, session);
	if (awaitPatch) {
		return patchPromise;
	}
	void patchPromise;
	return undefined;
};

const runSessionUploadBatch = async (
	thunkAPI: GetThunkAPI<unknown>,
	session: PresignUploadSession,
	batchAttachments: UploadableAttachment[]
): Promise<{ error?: unknown }> => {
	const batchKeys = getUploadableKeys(batchAttachments);
	const batchRemainingKeys = new Set<string>(batchKeys);
	const batchFailedKeys = new Set<string>();
	for (const key of batchKeys) {
		session.failedKeys.delete(key);
		session.inFlightKeys.add(key);
	}
	ensureSessionHeartbeat(session);
	let batchSettled = false;

	const handleLateSettlement = async (isFailed: boolean) => {
		if (session.inFlightKeys.size === 0) {
			stopSessionHeartbeat(session);
			if (session.retrying) return;
			if (session.failedKeys.size === 0) {
				await finalizeSessionAllUploaded(thunkAPI, session);
				return;
			}
			const generation = session.retryGeneration;
			void deletePendingUpload(session.upload.messageId).catch(() => undefined);
			void scheduleSessionStatePatch(thunkAPI, session, { deletePending: true, immediate: true }).finally(() => {
				if (session.retrying || session.finalized || session.retryGeneration !== generation) return;
				releaseSessionLock(session);
				markPresignUploadFailed(thunkAPI, session);
			});
			return;
		}
		void scheduleSessionStatePatch(thunkAPI, session, { deletePending: false, immediate: false });
		if (isFailed && !session.retrying && session.failedKeys.size > 0) {
			markPresignUploadFailed(thunkAPI, session);
		}
	};

	try {
		const newlyUploaded = await uploadAttachmentsToMinIO(batchAttachments, thunkAPI, {
			onAttachmentUploaded: async (key) => {
				batchRemainingKeys.delete(key);
				session.inFlightKeys.delete(key);
				session.failedKeys.delete(key);
				session.uploadedKeys.add(key);
				await updatePendingUpload(session.upload.messageId, { uploadedKeys: [...session.uploadedKeys] }).catch(() => undefined);
				if (batchSettled) {
					await handleLateSettlement(false);
				}
			},
			onAttachmentFailed: async (key, error) => {
				batchRemainingKeys.delete(key);
				batchFailedKeys.add(key);
				session.inFlightKeys.delete(key);
				session.failedKeys.add(key);
				session.lastError = error;
				if (batchSettled) {
					await handleLateSettlement(true);
				}
			},
			shouldClearProgress: (key) => !session.inFlightKeys.has(key) && !session.uploadedKeys.has(key)
		});
		batchSettled = true;
		for (const key of newlyUploaded) {
			if (key) {
				batchRemainingKeys.delete(key);
				session.inFlightKeys.delete(key);
				session.failedKeys.delete(key);
				session.uploadedKeys.add(key);
			}
		}
		for (const key of batchRemainingKeys) {
			session.inFlightKeys.delete(key);
			session.failedKeys.delete(key);
			session.uploadedKeys.add(key);
		}
		batchRemainingKeys.clear();
		if (session.inFlightKeys.size === 0) {
			stopSessionHeartbeat(session);
		}
		return session.failedKeys.size > 0 ? { error: session.lastError ?? new Error('Upload failed') } : {};
	} catch (error) {
		batchSettled = true;
		session.lastError = error;
		if (batchFailedKeys.size === 0) {
			for (const key of batchRemainingKeys) {
				session.inFlightKeys.delete(key);
				session.failedKeys.add(key);
				thunkAPI.dispatch(messagesActions.setAttachmentUploadProgress({ key }));
			}
			batchRemainingKeys.clear();
		}
		if (session.inFlightKeys.size === 0) {
			stopSessionHeartbeat(session);
		}
		return { error };
	}
};

export const retryPresignUpload = createAsyncThunk(
	'messages/retryPresignUpload',
	async ({ channelId, messageId }: { channelId: string; messageId: string }, thunkAPI): Promise<IMessageSendPayload> => {
		const retryKey = getPresignUploadRetryKey(channelId, messageId);
		const session = presignUploadRetries.get(retryKey);
		if (!session) {
			throw new Error('Upload retry is not available for this message');
		}
		presignUploadRetries.delete(retryKey);
		thunkAPI.dispatch(messagesActions.setPresignUploadStatus({ channelId, messageId, status: 'retrying' }));
		session.retryGeneration += 1;
		session.retrying = true;
		cancelPendingStatePatch(session);
		let result: { error?: unknown } | undefined;
		try {
			if (!session.releaseLock) {
				session.releaseLock = await holdPendingUploadLock(messageId);
			}
			if (session.presignFinish) {
				const patched = await finalizeSessionAllUploaded(thunkAPI, session, { waitBeforePatch: false, awaitPatch: true });
				if (!patched) {
					throw new Error('Presign patch failed');
				}
				return patched;
			}
			const toRetry = filterUnfinishedAttachments(session.attachments, session.uploadedKeys, session.inFlightKeys);
			if (toRetry.length > 0) {
				result = await runSessionUploadBatch(thunkAPI, session, toRetry);
			}
		} finally {
			session.retrying = false;
		}
		if (result?.error || session.failedKeys.size > 0) {
			const hasInFlight = session.inFlightKeys.size > 0;
			if (!hasInFlight) {
				await deletePendingUpload(messageId).catch(() => undefined);
			}
			try {
				await scheduleSessionStatePatch(thunkAPI, session, { deletePending: !hasInFlight, immediate: true });
			} finally {
				if (!hasInFlight) {
					releaseSessionLock(session);
				}
				markPresignUploadFailed(thunkAPI, session);
			}
			throw result?.error ?? session.lastError ?? new Error('Upload failed');
		}
		if (session.inFlightKeys.size === 0) {
			const patched = await finalizeSessionAllUploaded(thunkAPI, session, { waitBeforePatch: true, awaitPatch: true });
			if (!patched) {
				throw new Error('Presign patch failed');
			}
			return patched;
		}
		const presignFinish = [...session.uploadedKeys];
		thunkAPI.dispatch(messagesActions.setPresignUploadStatus({ channelId, messageId }));
		const patched = await scheduleSessionStatePatch(thunkAPI, session, { deletePending: false, immediate: true });
		return patched ?? { ...session.upload.content, presign_finish: presignFinish };
	}
);

const resumedUploads = new Set<string>();

export const resumePendingUploads = createAsyncThunk('messages/resumePendingUploads', async (_: void, thunkAPI) => {
	const userId = selectAllAccount(thunkAPI.getState() as RootState)?.user?.id;
	if (!userId) return;
	const uploads = await getPendingUploads().catch(() => [] as PendingUpload[]);
	await Promise.all(
		uploads.map(async ({ messageId, userId: ownerId, aliveAt }) => {
			if (ownerId !== userId) {
				if (Date.now() - aliveAt >= PRESIGN_PENDING_MAX_AGE_SEC * 1000) await deletePendingUpload(messageId).catch(() => undefined);
				return;
			}
			if (resumedUploads.has(messageId)) return;
			resumedUploads.add(messageId);
			const release = await holdPendingUploadLock(messageId);
			if (!release) return;
			try {
				const pending = await getPendingUpload(messageId).catch(() => undefined);
				if (!pending) return;
				const { files, ...upload } = pending;
				let presignFinish = upload.presignFinish;
				const stored = presignFinish
					? []
					: Array.from(new Set([...(upload.uploadedKeys ?? []), ...(await getStoredIngestKeys(upload.attachments))]));
				const remaining = upload.attachments
					.map((attachment, index) => ({ ...attachment, _sourceFile: files?.[index] as File | undefined }))
					.filter((attachment) => {
						const key = getPresignUploadKey(attachment.uploadName);
						return Boolean(attachment.uploadPath) && !(key && stored.includes(key));
					});
				const uploadedKeys = new Set<string>(stored);
				const resumable =
					Date.now() - upload.aliveAt < PRESIGN_PENDING_MAX_AGE_SEC * 1000 && remaining.every((attachment) => attachment._sourceFile);
				if (!presignFinish && remaining.length > 0 && resumable) {
					presignFinish = await runResumedAttachmentUploads(thunkAPI, { upload, attachments: remaining, uploadedKeys });
					if (presignFinish) await new Promise((resolve) => setTimeout(resolve, 1000));
				}
				if (!presignFinish && uploadedKeys.size > 0) presignFinish = [...uploadedKeys];
				if (!presignFinish) await deletePendingUpload(messageId).catch(() => undefined);
				await thunkAPI.dispatch(patchPendingUpload({ upload, presignFinish }));
			} finally {
				release();
			}
		})
	);
});

export const addRealMessage = createAsyncThunk('chat/addRealMessage', async (payload: MessagesEntity, thunkAPI) => {
	const state = thunkAPI.getState() as RootState;
	const isBottom = !selectShowScrollDownButton(state, payload.channel_id);
	thunkAPI.dispatch(messagesActions.addOneMessage(payload));
	thunkAPI.dispatch(
		messagesActions.addMessageToViewport({
			channelId: payload.channel_id,
			messageId: payload.id,
			keep50items: isBottom
		})
	);
	return true;
});

const getSendErrorMessages = (error: unknown): string[] => {
	const outer = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {};
	const inner = typeof outer.error === 'object' && outer.error !== null ? (outer.error as Record<string, unknown>) : {};
	return [error, outer.message, outer.error, inner.message].filter((value): value is string => typeof value === 'string');
};

const isChannelNotJoinedError = (error: unknown): boolean =>
	getSendErrorMessages(error).some((message) => /must join channel before sending/i.test(message));

const isMessagePermissionDenied = (error: unknown): boolean => {
	if (isChannelNotJoinedError(error)) return false;
	return getSendErrorMessages(error).some((message) =>
		/permission denied|no permission|permission.*(?:send|message)|(?:not allowed|not permitted|cannot).*send|no[-_ ]send/i.test(message)
	);
};

export const sendMessage = createAsyncThunk('messages/sendMessage', async (payload: SendMessagePayload, thunkAPI) => {
	const {
		mentions,
		attachments: sourceAttachments,
		references,
		anonymous,
		mentionEveryone,
		channelId,
		mode,
		isPublic,
		clanId,
		senderId,
		avatar,
		username,
		topicId
	} = payload;
	let code = payload.code;
	const storeChannelId = topicId || channelId;
	let attachments = sourceAttachments;
	let attachmentsMessage: ApiMessageAttachment[] =
		attachments?.map((attach) => ({
			filename: attach.filename,
			filetype: attach.filetype,
			size: attach.size,
			duration: attach.duration,
			url: attach.url,
			thumbnail: attach.thumbnail,
			height: attach.height,
			width: attach.width
		})) ?? [];

	const sendingAttachmentsMessage: ApiMessageAttachment[] = attachments?.length
		? attachmentsMessage.map((attachment, index) => {
				const local_source = createLocalPreviewUrl(sourceAttachments?.[index] ?? attachment);
				return local_source ? { ...attachment, local_source } : attachment;
			})
		: attachmentsMessage;

	const checkEnableE2EE = checkE2EE(clanId, channelId, thunkAPI, mode);
	let content = payload.content;
	if (checkEnableE2EE || content?.e2ee) {
		if (content?.bk) content = withoutBankTransfer(content);
	} else if (content && !content.bk) {
		const detectedBk = detectBankTransferInPayload(content, mentions);
		if (detectedBk) content = withBankTransfer(content, detectedBk);
	}
	const imageQrScan = scanImageQr(sourceAttachments);
	const syncLateImageQr = async (messageId: string, sentContent: IMessageSendPayload) => {
		try {
			if (!(await imageQrScan.result)) return undefined;
		} catch {
			return undefined;
		}
		const lateBk = !checkEnableE2EE && !sentContent.e2ee ? imageQrScan.getBankTransfer?.() : undefined;
		if (!lateBk && hasImageQrFlag(sentContent)) return undefined;
		const latest = selectMessageEntityById(thunkAPI.getState() as RootState, storeChannelId, messageId);
		const latestText = (latest?.content as IMessageSendPayload | undefined)?.t ?? '';
		if (latest && latestText.trim() !== (payload.content.t ?? '').trim()) return undefined;
		const flaggedContent: IMessageSendPayload = withImageQrFlag(sentContent);
		const updatedContent = lateBk ? withBankTransfer(flaggedContent, lateBk) : flaggedContent;
		try {
			await thunkAPI
				.dispatch(
					editMessageViaApi({
						content: updatedContent,
						channelId,
						clanId,
						isPublic,
						messageId,
						mentions,
						mode,
						hideEditted: true,
						topicId,
						isTopic: Boolean(topicId)
					})
				)
				.unwrap();
			return updatedContent;
		} catch {
			return undefined;
		}
	};
	const clientSendTime = Date.now();
	const tempId = `${storeChannelId}-${Snowflake.generate()}`;
	const originalSendPayload: SendMessagePayload = {
		...payload,
		clientSendTime,
		tempId
	};

	if (checkEnableE2EE) {
		if (content?.cal !== undefined) {
			const { cal: _strippedCal, ...restContent } = content;
			content = restContent;
		}
		if (TypeMessage.CalendarEvent !== undefined && code === TypeMessage.CalendarEvent) {
			code = TypeMessage.Chat;
		}
	}
	let sentOverHttp = false;

	async function doSend() {
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));

		const session = mezon.sessionRef.current;
		const client = mezon.clientRef.current;

		if (!client || !session || !channelId) {
			throw new Error('Client is not initialized');
		}

		const state = thunkAPI.getState() as RootState;
		if (checkEnableE2EE) {
			const targetDM = selectDirectById(state, channelId);
			const allParticipants = Array.from(new Set((targetDM?.user_ids ?? []).filter((id): id is string => Boolean(id))));
			if (allParticipants.length === 0) {
				throw new Error('Unable to resolve E2EE recipients for this conversation.');
			}
			const recipientUserIds = allParticipants.filter((id) => id !== senderId);
			let keys = recipientUserIds.length > 0 ? selectE2eeByUserIds(state, recipientUserIds) : [];
			const missingUserIds = recipientUserIds.filter((_, index) => !keys[index]?.PK);
			if (missingUserIds.length > 0 && typeof e2eeActions?.getPubKeys === 'function') {
				await thunkAPI.dispatch(e2eeActions.getPubKeys({ userIds: missingUserIds }));
				keys = selectE2eeByUserIds(thunkAPI.getState() as RootState, recipientUserIds);
			}

			const missingKeys = keys.filter((entity) => !entity?.PK);
			if (missingKeys.length > 0) {
				throw new Error(
					"Some participants haven't set up encryption yet. Please wait for them to complete setup before sending encrypted messages."
				);
			}

			const pubKeys = await getPublicKeys(keys.filter((item) => item?.PK).map((item) => item.PK));
			const otherUserPublicKeys: PublicKeyMaterial[] = pubKeys;
			if (content?.t && !content.e2ee) {
				const encryptedMessage = await MessageCrypt.encryptMessage(content.t, otherUserPublicKeys, senderId);
				content = { ...content, t: encryptedMessage, e2ee: 1 };
			}
		}

		const frameBytes = Buffer.byteLength(JSON.stringify({ ...payload, content, attachments: attachmentsMessage }), 'utf8');

		const sendOverHttp = () => {
			sentOverHttp = true;
			return client.sendChannelMessageApi(
				session,
				clanId,
				channelId,
				mode,
				isPublic,
				content,
				anonymous && !topicId ? undefined : mentions,
				attachmentsMessage,
				references,
				anonymous,
				mentionEveryone,
				'',
				code,
				topicId
			);
		};

		let res;

		if (frameBytes > SOCKET_MESSAGE_MAX_BYTES) {
			res = await sendOverHttp();
		} else {
			try {
				res = await client.writeChatMessage(
					mezon.session,
					clanId,
					channelId,
					mode,
					isPublic,
					content,
					anonymous && !topicId ? undefined : mentions,
					attachmentsMessage,
					references,
					anonymous,
					mentionEveryone,
					'',
					code,
					topicId
				);
			} catch (err) {
				if (!isSocketNotOpenError(err) && !isChannelNotJoinedError(err)) throw err;
				res = await sendOverHttp();
			}
		}
		thunkAPI.dispatch(referencesActions.clearOgpData());

		return res;
	}

	async function sendWithRetry(retryCount: number): ReturnType<typeof doSend> {
		try {
			const res = await doSend();
			return res;
		} catch (error) {
			if (isMessagePermissionDenied(error)) throw error;
			if (sentOverHttp) throw error;
			if (isSocketTimeoutError(error)) {
				const timeoutError = new Error('SOCKET_TIMEOUT');
				timeoutError.name = 'SocketTimeoutError';
				throw timeoutError;
			}
			if (retryCount > 0) {
				const r = await sendWithRetry(retryCount - 1);
				return r;
			} else {
				throw error;
			}
		}
	}

	const id = Snowflake.generate();
	async function fakeItUntilYouMakeIt() {
		const rootState = thunkAPI.getState() as RootState;
		const currentUser = selectAllAccount(rootState);
		const isRealClan = !isDMStreamMode(mode) && isRealClanId(clanId);

		const overrideAvatar = getUserAvatarOverride(senderId);
		const overrideClanAvatar = isRealClan ? getUserClanAvatarOverride(senderId, clanId) : undefined;

		let clanAvatar = avatar;
		if (isRealClan && currentUser?.user?.id) {
			const userClanProfile = selectUserClanProfileByClanID(clanId, currentUser.user.id)(rootState);
			clanAvatar = overrideClanAvatar || userClanProfile?.avatar || avatar;
		}

		const finalAvatar = overrideAvatar || avatar;

		const ogpData = selectOgpData(rootState);
		const ogpPreview = selectOgpPreview(rootState);
		const ogpChannelIds = [storeChannelId];
		if (topicId && payload.isFirstTopicMessage) ogpChannelIds.push(CREATING_TOPIC);
		if (!topicId && mode === ChannelStreamMode.STREAM_MODE_THREAD) ogpChannelIds.push(CREATING_THREAD);

		const matchingLinkIndex = (target: OgpPreviewTarget | null) => {
			if (!target || !ogpChannelIds.includes(target.channel_id) || content.mk?.some((item) => item.type === EBacktickType.OGP_PREVIEW)) {
				return undefined;
			}
			if (isYouTubeLink(target.url) || isTikTokLink(target.url)) return undefined;
			return findPreviewLinkIndex(content, target.url);
		};
		const linkIndex = matchingLinkIndex(ogpData);
		const lateLinkIndex = linkIndex === undefined && !anonymous && !checkEnableE2EE ? matchingLinkIndex(ogpPreview) : undefined;
		const lateOgpTarget = lateLinkIndex !== undefined ? ogpPreview : null;

		if (ogpData && linkIndex !== undefined) {
			const mk = [...(content.mk ?? [])];

			mk.push({
				description: ogpData.description?.slice(0, 200) || '',
				image: ogpData.image || '',
				title: ogpData.type !== EOgpType.image ? ogpData.title || '' : '',
				s: content.t?.length || 0,
				e: (content.t?.length || 0) + 1,
				type: EBacktickType.OGP_PREVIEW,
				index: linkIndex,
				clanId: ogpData.clan_id,
				url: ogpData.url,
				member_count: ogpData.member_count,
				banner: ogpData.banner,
				is_community: ogpData.is_community
			});
			content = {
				...content,
				mk
			};
		}
		const lateOgpText = content.t ?? '';
		const fakeMessage: ChannelMessageWithClientMeta = {
			id,
			code: code || 0, // Add new message
			channel_id: storeChannelId,
			topic_id: topicId,
			// eslint-disable-next-line @typescript-eslint/ban-ts-comment
			// @ts-expect-error
			content,
			attachments: sendingAttachmentsMessage,
			create_time_seconds: clientSendTime / 1000,
			create_time: new Date(clientSendTime).toISOString(),
			client_send_time: clientSendTime,
			temp_id: tempId,
			sender_id: anonymous ? NX_CHAT_APP_ANNONYMOUS_USER_ID : senderId,
			username: anonymous ? '' : username || '',
			avatar: anonymous ? '' : finalAvatar,
			clan_avatar: isRealClan && !anonymous ? clanAvatar : undefined,
			clan_id: isRealClan ? clanId : undefined,
			isSending: true,
			references: references?.filter((item) => item) || [],
			isMe: true,
			hide_editted: true,
			isAnonymous: anonymous,
			mentions
		};
		let fakeMess = mapMessageChannelToEntity(fakeMessage);
		const state = getMessagesState(getMessagesRootState(thunkAPI));
		const isViewingOlderMessages = state.isViewingOlderMessagesByChannelId[storeChannelId];

		const attachLateOgpEmbed = async (messageId: string, preview: OgpEntity | null, contentAfterPriorUpdate?: IMessageSendPayload) => {
			if (
				lateLinkIndex === undefined ||
				!preview ||
				(!preview.title?.trim() && !preview.description?.trim() && !preview.image?.trim() && !preview.banner?.trim())
			) {
				return;
			}

			const isUnchanged = (message: Partial<MessagesEntity> | undefined): message is MessagesEntity => {
				const messageContent = message?.content as IMessageSendPayload | undefined;
				return Boolean(
					message &&
						message.id === messageId &&
						message.channel_id === storeChannelId &&
						!hasMessageBeenEdited(message as MessagesEntity) &&
						messageContent &&
						messageContent?.t === lateOgpText &&
						findPreviewLinkIndex(messageContent, preview.url) === lateLinkIndex &&
						!messageContent.mk?.some((item) => item.type === EBacktickType.OGP_PREVIEW)
				);
			};

			try {
				const latest = selectMessageEntityById(thunkAPI.getState() as RootState, storeChannelId, messageId);
				if (!isUnchanged(latest)) return;

				const latestContent = latest.content as IMessageSendPayload;
				// The socket event may still be pending locally; retain markers from the completed patch.
				const baseContent = contentAfterPriorUpdate
					? {
							...contentAfterPriorUpdate,
							...(mergePresignFinishContent(contentAfterPriorUpdate, latestContent) as IMessageSendPayload),
							...(contentAfterPriorUpdate.bk && { bk: contentAfterPriorUpdate.bk })
						}
					: latestContent;
				const updatedContent: IMessageSendPayload = {
					...baseContent,
					mk: [
						...(baseContent.mk ?? []),
						{
							description: preview.description?.slice(0, 200) || '',
							image: preview.image || '',
							title: preview.type !== EOgpType.image ? preview.title || '' : '',
							s: lateOgpText.length,
							e: lateOgpText.length + 1,
							type: EBacktickType.OGP_PREVIEW,
							index: lateLinkIndex,
							clanId: preview.clan_id,
							url: preview.url,
							member_count: preview.member_count,
							banner: preview.banner,
							is_community: preview.is_community
						}
					]
				};
				const createTimeSeconds = getMessageCreateTimeSeconds(latest);
				await thunkAPI
					.dispatch(
						editMessageViaApi({
							channelId,
							clanId,
							mode,
							isPublic,
							messageId,
							content: updatedContent,
							mentions,
							hideEditted: true,
							topicId,
							isTopic: Boolean(topicId),
							createTimeSeconds
						})
					)
					.unwrap();

				const current = selectMessageEntityById(thunkAPI.getState() as RootState, storeChannelId, messageId);
				if (isUnchanged(current)) {
					thunkAPI.dispatch(messagesActions.updateMessageContent({ channelId: storeChannelId, messageId, content: updatedContent }));
				}
			} catch (error) {
				console.error('Late OGP message update failed:', error);
			}
		};

		if (!isViewingOlderMessages) {
			thunkAPI.dispatch(addRealMessage(fakeMess));
			thunkAPI.dispatch(messagesActions.addQueueSending(fakeMess.id));
		}
		if (topicId && payload.isFirstTopicMessage) {
			// A newly created topic has no older replies to load, even while this send is pending.
			const topicMessages = getMessagesState(getMessagesRootState(thunkAPI)).channelMessages[storeChannelId];
			thunkAPI.dispatch(
				messagesActions.setFirstMessageId({ channelId: storeChannelId, firstMessageId: (topicMessages?.ids[0] as string) || fakeMess.id })
			);
		}

		let finishMessageAck: (() => void) | undefined;
		try {
			thunkAPI.dispatch(messagesActions.markAsSent({ id, mess: fakeMess }));

			// Thread sends keep their upload-first contract so failed PUTs remain retryable
			// instead of leaving an acknowledged message pointing at a missing file.
			const postsFirst = !anonymous && !topicId && mode !== ChannelStreamMode.STREAM_MODE_THREAD;
			if (attachments?.length) {
				const mezon = await ensureSession(getMezonCtx(thunkAPI));
				const client = mezon.clientRef.current;
				const session = mezon.sessionRef.current;
				if (!client || !session) throw new Error('Client is not initialized');
				attachments = await generatePathAttachments(client, session, attachments, channelId, postsFirst);
				attachmentsMessage = attachments.map(({ filename, filetype, size, duration, url, thumbnail, height, width }) => ({
					filename,
					filetype,
					size,
					duration,
					url,
					thumbnail,
					height,
					width
				}));
				thunkAPI.dispatch(
					messagesActions.updateSendingMessageAttachments({
						channelId: storeChannelId,
						messageId: id,
						attachments: attachmentsMessage
					})
				);
				const preparedMessage = selectMessageEntityById(thunkAPI.getState() as RootState, storeChannelId, id);
				fakeMess = { ...fakeMess, attachments: preparedMessage?.attachments ?? attachmentsMessage };
			}
			const needUpload = attachments?.some((attachment) => attachment.uploadPath);
			const usePresignFirst = Boolean(needUpload) && postsFirst;
			if (usePresignFirst) {
				content = { ...content, presign_finish: [] };
				fakeMess = { ...fakeMess, content: content as MessagesEntity['content'] };
				const presignPatchContent = {
					...content,
					presign_finish: (attachments ?? []).map((attachment) => getPresignUploadKey(attachment.uploadName) ?? ''),
					presign_ingest: getPresignIngestKeys(attachments)
				};
				const e2eeTextBytes = checkEnableE2EE && content.t ? Buffer.byteLength(content.t, 'utf8') + 1024 : 0;
				const presignPatchBytes =
					Buffer.byteLength(JSON.stringify({ content: presignPatchContent, mentions, channelId, clanId, messageId: id }), 'utf8') +
					e2eeTextBytes +
					128;
				if (presignPatchBytes > SOCKET_MESSAGE_MAX_BYTES) {
					toast.error(t('message:tooLongMessage'));
					const invalidError = new Error('Message presign patch exceeds socket limit');
					invalidError.name = 'MessageInvalid';
					throw invalidError;
				}
			}
			const presignIngest = getPresignIngestKeys(attachments);
			if (presignIngest.length) {
				content = { ...content, presign_ingest: presignIngest };
				fakeMess = { ...fakeMess, content: content as MessagesEntity['content'] };
			}

			if (needUpload && !usePresignFirst && attachments) {
				await thunkAPI.dispatch(handleUploadFileToMinIO(attachments)).unwrap();
				if (anonymous && (await waitForImageQr(imageQrScan))) {
					content = withImageQrFlag(content);
					const anonBk = !checkEnableE2EE && !content.e2ee ? imageQrScan.getBankTransfer?.() : undefined;
					if (anonBk) {
						content = withBankTransfer(content, anonBk);
					}
					fakeMess = { ...fakeMess, content: content as MessagesEntity['content'] };
				}
			}

			const SEND_TIMEOUT_MS = 30_000;
			let timeoutId: ReturnType<typeof setTimeout> | undefined;
			finishMessageAck = beginMessageAckWait(thunkAPI.getState, storeChannelId);

			const messageResult = (await Promise.race([
				sendWithRetry(1),
				new Promise((_, reject) => {
					timeoutId = setTimeout(() => {
						const timeoutError = new Error('SEND_TIMEOUT');
						timeoutError.name = 'SendTimeoutError';
						reject(timeoutError);
					}, SEND_TIMEOUT_MS);
					if (timeoutId) {
						sendTimeoutMap.set(tempId, timeoutId);
					}
				})
			])) as { message_id?: string };
			if (timeoutId) {
				clearTimeout(timeoutId);
				sendTimeoutMap.delete(tempId);
			}

			if (!isViewingOlderMessages && messageResult?.message_id) {
				const timestamp = Date.now() / 1000;
				thunkAPI.dispatch(
					channelMetaActions.setChannelLastSeenTimestamp({
						channelId: storeChannelId,
						timestamp,
						messageId: messageResult.message_id,
						clanId
					})
				);
				thunkAPI.dispatch(
					messagesActions.confirmSentMessage({
						channelId: storeChannelId,
						fakeId: id,
						message: { ...fakeMess, id: messageResult.message_id, message_id: messageResult.message_id, isSending: false }
					})
				);
			}

			const lateOgpPreviewPromise =
				messageResult?.message_id && lateOgpTarget
					? fetchLateOgpPreview(lateOgpTarget, channelId, thunkAPI.dispatch, thunkAPI.getState).catch((error) => {
							console.error('Late OGP preview fetch failed:', error);
							return null;
						})
					: undefined;

			// Release incoming echoes only after the optimistic row has its server ID.
			finishMessageAck();
			finishMessageAck = undefined;

			const lateImageQrPromise =
				!usePresignFirst && !anonymous && attachments?.length && messageResult?.message_id
					? syncLateImageQr(messageResult.message_id, content).catch(() => undefined)
					: Promise.resolve(undefined);
			if (!usePresignFirst && lateOgpPreviewPromise && messageResult?.message_id) {
				const messageId = messageResult.message_id;
				void Promise.all([lateOgpPreviewPromise, lateImageQrPromise])
					.then(([preview, imageQrContent]) => attachLateOgpEmbed(messageId, preview, imageQrContent ?? content))
					.catch((error) => console.error('Late OGP message update failed:', error));
			}

			if (attachments && attachments.length > 0 && messageResult?.message_id && usePresignFirst) {
				const pendingUpload: PendingUpload = {
					messageId: messageResult.message_id,
					userId: senderId,
					clanId,
					channelId,
					mode,
					isPublic,
					content,
					mentions,
					attachments: toPublicMessageAttachments(attachments),
					createTimeSeconds: clientSendTime / 1000,
					aliveAt: Date.now()
				};
				void savePendingUpload(
					pendingUpload,
					attachments.map((attachment) => getPreSendSourceFile(attachment))
				).catch(() => undefined);
				const releaseUpload = await holdPendingUploadLock(pendingUpload.messageId);
				const session: PresignUploadSession = {
					upload: pendingUpload,
					attachments,
					publicAttachments: attachmentsMessage,
					storeChannelId,
					presignIngest,
					hasImageQr: () => imageQrScan.hasFound(),
					getBankTransfer: () => (!checkEnableE2EE ? imageQrScan.getBankTransfer?.() : undefined),
					onFinalPatched: async (patched, imageBkInPatch) => {
						const contentAfterImageQr = imageBkInPatch ? patched : ((await syncLateImageQr(pendingUpload.messageId, patched)) ?? patched);
						if (lateOgpPreviewPromise) {
							const preview = await lateOgpPreviewPromise;
							await attachLateOgpEmbed(pendingUpload.messageId, preview, contentAfterImageQr);
						}
					},
					uploadedKeys: new Set<string>(),
					inFlightKeys: new Set<string>(),
					failedKeys: new Set<string>(),
					retrying: false,
					retryGeneration: 0,
					finalized: false,
					releaseLock: releaseUpload,
					patchChain: Promise.resolve(),
					patchRunning: false,
					lastPatchAt: 0
				};
				const result = await runSessionUploadBatch(thunkAPI, session, attachments);
				if (!result.error && session.inFlightKeys.size === 0 && session.failedKeys.size === 0) {
					// This patch is what stops every receiver showing "uploading". It used
					// to be dispatched once and never checked: one failed request and the
					// row stayed stuck for everyone until a reload.
					await finalizeSessionAllUploaded(thunkAPI, session, { waitBeforePatch: true, awaitPatch: false });
				} else {
					console.error('error: ', result.error);
					const hasInFlight = session.inFlightKeys.size > 0;
					if (hasInFlight) {
						markPresignUploadFailed(thunkAPI, session);
						void scheduleSessionStatePatch(thunkAPI, session, { deletePending: false, immediate: true });
					} else {
						const generation = session.retryGeneration;
						void deletePendingUpload(pendingUpload.messageId).catch(() => undefined);
						void scheduleSessionStatePatch(thunkAPI, session, { deletePending: true, immediate: true }).finally(() => {
							if (session.retrying || session.finalized || session.retryGeneration !== generation) return;
							releaseSessionLock(session);
							markPresignUploadFailed(thunkAPI, session);
						});
					}
				}
			}
			return true;
		} catch (error) {
			imageQrScan.cancel();
			const payload = originalSendPayload;
			thunkAPI.dispatch(messagesActions.deleteQueueSending(fakeMess.id));
			if (sendTimeoutMap.has(tempId)) {
				clearTimeout(sendTimeoutMap.get(tempId));
				sendTimeoutMap.delete(tempId);
			}
			if (error instanceof Error && (error.name === 'SendTimeoutError' || error.name === 'MessageInvalid')) {
				thunkAPI.dispatch(
					messagesActions.remove({
						messageId: fakeMessage.id,
						channelId: fakeMessage.channel_id
					})
				);
				return false;
			}

			if (isMessagePermissionDenied(error)) {
				thunkAPI.dispatch(messagesActions.remove({ messageId: id, channelId: storeChannelId }));
				thunkAPI.dispatch(
					toastActions.addToast({
						id: 'message-send-permission-denied',
						message: t('common:noPermissionToSendMessage'),
						type: 'error',
						position: 'top-right',
						autoClose: 3000
					})
				);
				if (clanId && storeChannelId) {
					thunkAPI.dispatch(
						overriddenPoliciesActions.fetchMaxChannelPermission({
							clanId,
							channelId: storeChannelId,
							noCache: true
						})
					);
				}
			} else {
				thunkAPI.dispatch(
					messagesActions.markAsError({
						messageId: id,
						channelId: storeChannelId,
						originalSendPayload: payload
					})
				);
			}
			captureSentryError(error, 'messages/sendMessage');
			throw error;
		} finally {
			finishMessageAck?.();
			if (isViewingOlderMessages) {
				// No optimistic row owns these URLs, so its attachment reducer cannot release them.
				sendingAttachmentsMessage.forEach((attachment) => revokePreSendAttachmentUrls(attachment));
			}
		}
	}

	return fakeItUntilYouMakeIt();
});

// Add ephemeral message sending functionality
type SendEphemeralMessagePayload = {
	receiverId: string;
	clanId: string;
	channelId: string;
	content: IMessageSendPayload;
	mentions?: Array<ApiMessageMention>;
	attachments?: Array<ApiMessageAttachment>;
	references?: Array<ApiMessageRef>;
	mode: number;
	senderId: string;
	isPublic: boolean;
	avatar?: string;
	username?: string;
};

export const resendMessage = createAsyncThunk(
	'messages/resendMessage',
	async (
		{
			messageId,
			channelId
		}: {
			messageId: string;
			channelId: string;
		},
		thunkAPI
	) => {
		const state = thunkAPI.getState() as RootState;
		const message = selectMessageEntityById(state, channelId, messageId);

		if (!message) {
			throw new Error('Message not found');
		}

		if (!message.isError) {
			throw new Error('Message is not in error state');
		}

		if (!message.originalSendPayload) {
			throw new Error('Original send payload not found');
		}

		const payload = message.originalSendPayload;
		thunkAPI.dispatch(messagesActions.remove({ channelId, messageId }));
		await thunkAPI.dispatch(sendMessage(payload as SendMessagePayload)).unwrap();
	}
);

export const sendEphemeralMessage = createAsyncThunk('messages/sendEphemeralMessage', async (payload: SendEphemeralMessagePayload, thunkAPI) => {
	const { receiverId, clanId, channelId, content, mentions, attachments, references, mode, senderId, isPublic, avatar, username } = payload;

	try {
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));
		const session = mezon.sessionRef.current;
		const client = mezon.clientRef.current;

		if (!client || !session || !channelId) {
			throw new Error('Client is not initialized');
		}

		if (attachments && attachments.length > 0) {
			thunkAPI.dispatch(handleUploadFileToMinIO(attachments));

			// Not point-free: forEach would hand the index in as `keep`.
			attachments.forEach((attachment) => revokePreSendAttachmentUrls(attachment));
		}

		let avatarToUse = avatar;
		if (avatarToUse?.endsWith('croppedWEBP')) {
			avatarToUse = undefined;
		}

		let outgoingContent = content;
		if (outgoingContent && !outgoingContent.e2ee && !outgoingContent.bk) {
			const detectedBk = detectBankTransferInPayload(outgoingContent, mentions);
			if (detectedBk) outgoingContent = withBankTransfer(outgoingContent, detectedBk);
		}

		await client.writeEphemeralMessage(
			session,
			[receiverId],
			clanId,
			channelId,
			mode,
			isPublic,
			outgoingContent,
			mentions,
			attachments,
			references,
			false,
			false,
			avatarToUse || undefined,
			TypeMessage.Ephemeral
		);

		return {
			message_id: Snowflake.generate(),
			create_time_seconds: Date.now() / 1000,
			create_time: new Date().toISOString()
		};
	} catch (error) {
		console.error('Failed to send ephemeral message:', error);
		throw error;
	}
});

export const addNewMessage = createAsyncThunk('messages/addNewMessage', async (message: MessagesEntity, thunkAPI) => {
	if (!message?.channel_id) return;

	const channelId = message.channel_id;
	let state = thunkAPI.getState() as RootState;
	const channelData = state.messages.channelMessages?.[channelId];

	if (!channelData?.cache && !channelData?.ids?.length) {
		thunkAPI.dispatch(messagesActions.setLastMessage(message));
		return;
	}

	const pending = pendingMessageAcks.get(thunkAPI.getState)?.get(channelId);
	if (message.isMe && !message.isSending && pending?.size) {
		// Keep every event, including other devices' messages, but reconcile any
		// in-flight sends before exposing a possible second copy to the viewport.
		await Promise.all([...pending]);
		state = thunkAPI.getState() as RootState;
	}

	const isViewingOlderMessages = getMessagesState(getMessagesRootState(thunkAPI))?.isViewingOlderMessagesByChannelId?.[channelId];

	if (isViewingOlderMessages) {
		thunkAPI.dispatch(messagesActions.setLastMessage(message));
		return;
	}

	const isBottom = !selectShowScrollDownButton(state, channelId);

	const scrollPosition = state.channels?.scrollPosition?.[channelId];
	const viewportIds = selectViewportIdsByChannelId(state, channelId);

	let shouldSetViewingOlder = false;
	let needsRebalance = false;

	if (scrollPosition?.messageId && viewportIds?.length > 0) {
		const scrollMessageIndex = viewportIds.indexOf(scrollPosition.messageId);

		if (scrollMessageIndex === -1) {
			const allMessageIds = state.messages.channelMessages[channelId]?.ids as string[];
			const messageExistsInChannel = allMessageIds?.includes(scrollPosition.messageId);

			if (!messageExistsInChannel) {
				thunkAPI.dispatch(channelsActions.clearScrollPosition({ clanId: '', channelId }));
			} else {
				shouldSetViewingOlder = true;
			}
		} else {
			const distanceFromBottom = viewportIds.length - scrollMessageIndex - 1;
			const distanceFromTop = scrollMessageIndex;

			if (distanceFromBottom >= 25 || distanceFromTop >= 25) {
				needsRebalance = true;
				shouldSetViewingOlder = true;
			}
		}
	}

	if (shouldSetViewingOlder && !needsRebalance) {
		thunkAPI.dispatch(messagesActions.setViewingOlder({ channelId, status: true }));
		thunkAPI.dispatch(messagesActions.setLastMessage(message));
		return;
	}

	thunkAPI.dispatch(messagesActions.newMessage(message));

	if (needsRebalance && scrollPosition?.messageId) {
		const updatedState = thunkAPI.getState() as RootState;
		const allMessageIds = updatedState.messages.channelMessages[channelId]?.ids as string[];

		if (allMessageIds?.length > 0) {
			const fullMessageIndex = allMessageIds.indexOf(scrollPosition.messageId);
			if (fullMessageIndex !== -1) {
				const halfSlice = 50;
				const from = Math.max(0, fullMessageIndex - halfSlice);
				const to = Math.min(allMessageIds.length - 1, fullMessageIndex + halfSlice);
				const newViewportIds = allMessageIds.slice(from, to + 1);
				thunkAPI.dispatch(
					messagesActions.setViewportIds({
						channelId,
						viewportIds: newViewportIds
					})
				);
			}
		}
	} else {
		thunkAPI.dispatch(
			messagesActions.addMessageToViewport({
				channelId,
				messageId: message.id,
				keep50items: isBottom
			})
		);
	}
});

type UpdateTypingArgs = {
	channelId: string;
	userId: string;
	isTyping: boolean;
	typingName: string;
};

const typingTimeouts: { [key: string]: NodeJS.Timeout } = {};

export const updateTypingUsers = createAsyncThunk(
	'messages/updateTypingUsers',
	async ({ channelId, userId, isTyping, typingName }: UpdateTypingArgs, thunkAPI) => {
		// set user typing to true
		thunkAPI.dispatch(messagesActions.setUserTyping({ channelId, userId, isTyping, typingName }));

		const typingKey = channelId + userId;

		if (typingTimeouts[typingKey]) {
			clearTimeout(typingTimeouts[typingKey]);
		}

		typingTimeouts[typingKey] = setTimeout(() => {
			thunkAPI.dispatch(messagesActions.recheckTypingUsers({ channelId, userId }));
			delete typingTimeouts[typingKey];
		}, TYPING_TIMEOUT + 100);
	}
);

export type SendMessageArgs = {
	clanId: string;
	channelId: string;
	mode: number;
	isPublic: boolean;
	username: string;
	topicId?: string;
};

export const sendTypingUser = createAsyncThunk(
	'messages/sendTypingUser',
	async ({ clanId, channelId, mode, isPublic, username, topicId = '' }: SendMessageArgs, thunkAPI) => {
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));
		const ack = mezon.clientRef.current?.writeMessageTyping(mezon.session, clanId, channelId, mode, isPublic, username, topicId || undefined);
		return ack;
	}
);

export const clickButtonMessage = createAsyncThunk(
	'messages/clickButtonMessage',
	async ({ message_id, channel_id, button_id, sender_id, user_id, extra_data }: MessageButtonClicked, thunkAPI) => {
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));
		try {
			mezon.client.messageButtonClick(mezon.session, message_id, channel_id, button_id, sender_id, user_id, extra_data);
		} catch (e) {
			console.error(e);
		}
	}
);

export type SetChannelLastMessageArgs = {
	channelId: string;
	messageId: string;
};

export type SetUserTypingArgs = {
	userId: string;
	typingName: string;
	channelId: string;
	isTyping: boolean;
};

const channelMessagesAdapter = createEntityAdapter({
	selectId: (message: MessagesEntity) => message.id,
	sortComparer: orderMessageByIDAscending //orderMessageByTimeMsAscending
});

export const initialMessagesState: MessagesState = {
	loadingStatus: 'not loaded',
	loadingRequestsByChannel: {},
	error: null,
	queueSending: {},
	unreadMessagesEntries: {},
	typingUsers: {},
	openOptionMessageState: false,
	firstMessageId: {},
	lastMessageByChannel: {},
	dataReactionGetFromLoadMessage: [],
	channelMessages: {},
	channelDraftMessage: {},
	presignRefreshAt: {},
	attachmentUploadProgress: {},
	presignUploadStatus: {},
	isFocused: false,
	isViewingOlderMessagesByChannelId: {},
	isJumpingToPresent: {},
	idMessageToJump: null,
	directMessageUnread: {},
	channelViewPortMessageIds: {},
	isLoadingJumpMessage: false,
	queuedLastSeenMessages: []
};

export type SetCursorChannelArgs = {
	channelId: string;
	param: FetchMessageParam;
};
export type MarkAsSentArgs = {
	id: string;
	mess: IMessageWithUser;
};

export const messagesSlice = createSlice({
	name: MESSAGES_FEATURE_KEY,
	initialState: initialMessagesState,
	reducers: {
		setFirstMessageId: (
			state,
			action: PayloadAction<{
				channelId: string;
				firstMessageId: string | null;
			}>
		) => {
			state.firstMessageId[action.payload.channelId] = action.payload.firstMessageId;
		},
		setIdMessageToJump(state, action) {
			state.idMessageToJump = action.payload;
		},

		updateMessageReactions: (state, action: PayloadAction<ReactionEntity>) => {
			const { channel_id, message_id, emoji_id, sender_id, action: remove, sender_name, sender_avatar } = action.payload;

			if (!state.channelMessages[channel_id]?.entities[message_id]) return;
			const message = state.channelMessages[channel_id].entities[message_id];
			if (!message.reactions) {
				message.reactions = [];
			}
			const existingReactionIndex = Array.isArray(message.reactions)
				? message.reactions.findIndex((r) => r.emoji_id === emoji_id && r.sender_id === sender_id)
				: -1;
			if (existingReactionIndex !== -1) {
				const existing = message.reactions[existingReactionIndex];
				if (!remove) {
					existing.count++;
					if (sender_name) existing.sender_name = sender_name;
					if (sender_avatar !== undefined) existing.sender_avatar = sender_avatar;
				} else {
					existing.count = 0;
				}
			} else {
				message.reactions.push(action.payload);
			}
		},
		addOneMessage: (state, action: PayloadAction<MessagesEntity>) => {
			const message = action.payload;
			const channel = state.channelMessages[message.channel_id] ?? channelMessagesAdapter.getInitialState({ id: message.channel_id });
			state.channelMessages[message.channel_id] = channelMessagesAdapter.addOne(channel, message);
		},
		confirmSentMessage: (state, action: PayloadAction<{ channelId: string; fakeId: string; message: MessagesEntity }>) => {
			const { channelId, fakeId, message } = action.payload;
			const channel = state.channelMessages[channelId];
			if (channel) {
				channelMessagesAdapter.removeOne(channel, fakeId);
				const messageSocket = channel.entities[message.id];
				channelMessagesAdapter.upsertOne(channel, {
					...message,
					avatar: messageSocket?.avatar || message?.avatar,
					username: messageSocket?.username || message?.username
				});
				const viewport = state.channelViewPortMessageIds[channelId] ?? [];
				state.channelViewPortMessageIds[channelId] = [...new Set(viewport.map((id) => (id === fakeId ? message.id : id)))];
				if (state.firstMessageId[channelId] === fakeId) {
					state.firstMessageId[channelId] = message.id;
				}
			}
			delete state.queueSending[fakeId];
		},

		addQueueSending: (state, action: PayloadAction<string>) => {
			state.queueSending[action.payload] = action.payload;
		},
		deleteQueueSending: (state, action: PayloadAction<string>) => {
			delete state.queueSending[action.payload];
		},
		newMessage: (state, action: PayloadAction<MessagesEntity>) => {
			const { code, channel_id: channelId, id: messageId, content, topic_id } = action.payload;

			if (!channelId || !messageId) return state;

			if (!state.channelMessages[channelId]) {
				state.channelMessages[channelId] = channelMessagesAdapter.getInitialState({
					id: channelId
				});
			}
			const messageChannelId = topic_id !== '0' && topic_id && !content?.tp ? topic_id : channelId;

			switch (code) {
				case TypeMessage.Welcome:
				case TypeMessage.UpcomingEvent:
				case TypeMessage.CreateThread:
				case TypeMessage.DeleteThread:
				case TypeMessage.CreatePin:
				case TypeMessage.MessageBuzz:
				case TypeMessage.AuditLog:
				case TypeMessage.SendToken:
				case TypeMessage.Ephemeral:
				case TypeMessage.ShareContact:
				case TypeMessage.Location:
				case TypeMessage.Poll:
				case TypeMessage.CalendarEvent:
				case TypeMessage.Chat: {
					// A same-user event can come from another device. Accept it and let
					// confirmSentMessage reconcile our own send using the acknowledged ID.
					if (topic_id !== '0' && topic_id) {
						handleAddOneMessage({
							state,
							channelId: topic_id,
							adapterPayload: action.payload
						});
						state.lastMessageByChannel[channelId] = action.payload;
					} else {
						handleAddOneMessage({
							state,
							channelId,
							adapterPayload: action.payload
						});
						// update last message
						const lastMessage: ApiChannelMessageHeaderWithChannel = {
							...action.payload,
							timestamp_seconds: action.payload.create_time_seconds
						};

						state.lastMessageByChannel[channelId] = lastMessage;

						// remove sending message when receive new message by the same user
						// potential bug: if the user send the same message multiple times
						// or the sending message is the same as the received message from the server
					}

					break;
				}
				case TypeMessage.ChatUpdate:
				case TypeMessage.UpdateEphemeralMsg: {
					const resolvedChannelId = resolveMessageStoreChannelId(state, messageId, messageChannelId, channelId, topic_id);
					if (!state.channelMessages[resolvedChannelId]) {
						state.channelMessages[resolvedChannelId] = channelMessagesAdapter.getInitialState({
							id: resolvedChannelId
						});
					}
					const targetEntity = state.channelMessages[resolvedChannelId];
					const existingMessage = targetEntity?.entities?.[messageId];
					if (!existingMessage) break;

					const updateTimeSeconds = action.payload.update_time_seconds;
					const mergedContent = mergePresignFinishContent(existingMessage.content, action.payload.content);
					const changes: Partial<MessagesEntity> = {
						content: mergedContent as MessagesEntity['content'],
						mentions: action.payload.mentions,
						update_time_seconds: updateTimeSeconds,
						update_time: action.payload.update_time || (updateTimeSeconds ? new Date(updateTimeSeconds * 1000).toISOString() : undefined)
					};
					if (action.payload.hide_editted !== undefined) {
						changes.hide_editted = action.payload.hide_editted;
					}
					if (action.payload.attachments?.length) {
						const previous = [...((existingMessage.attachments ?? []) as PreSendMediaAttachment[])];
						changes.attachments = action.payload.attachments.map((attachment) => {
							const index = previous.findIndex((item) => item.url === attachment.url && item.filename === attachment.filename);
							if (index === -1) return attachment;
							const [match] = previous.splice(index, 1);
							return match.local_source ? { ...attachment, local_source: match.local_source } : attachment;
						});
					}
					channelMessagesAdapter.updateOne(targetEntity, {
						id: action.payload.id,
						changes
					});
					const originalTarget = original(targetEntity) ?? targetEntity;
					const replyUpdates: Update<MessagesEntity, string>[] = [];
					let serializedContent: string | undefined;
					for (const id of originalTarget.ids) {
						const message = originalTarget.entities[id];
						if (message?.references?.[0]?.message_ref_id !== action.payload.id) continue;
						serializedContent ??= JSON.stringify(action.payload.content);
						replyUpdates.push({
							id: id as string,
							changes: {
								references: [
									{
										...message.references[0],
										content: serializedContent
									}
								]
							}
						});
					}
					if (replyUpdates.length > 0) {
						channelMessagesAdapter.updateMany(targetEntity, replyUpdates);
					}
					break;
				}

				case TypeMessage.DeleteEphemeralMsg:
				case TypeMessage.ChatRemove: {
					const resolvedChannelId = resolveMessageStoreChannelId(state, messageId, messageChannelId, channelId, topic_id);
					updateReferenceMessage({
						state,
						channelId: resolvedChannelId,
						deletedMessageId: messageId
					});
					handleRemoveOneMessage({ state, channelId: resolvedChannelId, messageId });
					break;
				}
				default:
					break;
			}
		},
		setManyLastMessages: (state, action: PayloadAction<ApiChannelMessageHeaderWithChannel[]>) => {
			action.payload.forEach((message) => {
				const knownId = state.lastMessageByChannel[message.channel_id]?.id;
				if (knownId && (!message.id || isOlderMessageId(message.id, knownId))) return;
				state.lastMessageByChannel[message.channel_id] = message;
			});
		},
		setLastMessage: (state, action: PayloadAction<ApiChannelMessageHeaderWithChannel>) => {
			state.lastMessageByChannel[action.payload.channel_id] = action.payload;
		},
		setViewingOlder: (state, action: PayloadAction<{ channelId: string; status: boolean }>) => {
			const { channelId, status } = action.payload;
			state.isViewingOlderMessagesByChannelId[channelId] = status;
		},

		markAsSent: (state, action: PayloadAction<MarkAsSentArgs>) => {
			const channelId = action.payload.mess.channel_id;
			if (channelId) {
				state.unreadMessagesEntries = {
					...state.unreadMessagesEntries,
					[channelId]: ''
				};
			}
		},
		updateSendingMessageAttachments: (
			state,
			action: PayloadAction<{ channelId: string; messageId: string; attachments: ApiMessageAttachment[] }>
		) => {
			const { channelId, messageId, attachments } = action.payload;
			const channelEntity = state.channelMessages[channelId];
			const existingMessage = channelEntity?.entities[messageId];
			if (!existingMessage) {
				return;
			}

			// This runs on the upload-first path (anonymous sends), where the
			// public metadata that lands here has a CDN url and no local copy.
			// Handing the row that alone sends the sender to the image proxy for
			// an object uploaded seconds ago — the request that pins a failure in
			// the proxy's cache, and the one thing this whole path exists to
			// avoid. The picture stays; only the wire payload is public.
			const previous = (existingMessage.attachments ?? []) as PreSendMediaAttachment[];
			const spare = [...previous];
			const carried = new Set<string>();
			const withLocalSource = attachments.map((attachment) => {
				const at = spare.findIndex((p) => p.local_source && p.filename === attachment.filename);
				if (at === -1) {
					return attachment;
				}
				const [match] = spare.splice(at, 1);
				carried.add(match.local_source as string);
				return { ...attachment, local_source: match.local_source };
			});

			previous.forEach((attachment) => revokePreSendAttachmentUrls(attachment, carried));
			channelMessagesAdapter.updateOne(channelEntity, {
				id: messageId,
				changes: { attachments: withLocalSource }
			});
		},
		updateMessageContent: (state, action: PayloadAction<{ channelId: string; messageId: string; content: IMessageSendPayload }>) => {
			const message = state.channelMessages[action.payload.channelId]?.entities[action.payload.messageId];
			if (message) message.content = action.payload.content as MessagesEntity['content'];
		},
		applyPresignRefresh: (
			state,
			action: PayloadAction<{ channelId: string; messageId: string; presignFinish: string[]; presignFailed?: string[] }>
		) => {
			const { channelId, messageId, presignFinish, presignFailed = [] } = action.payload;
			const channelEntity = state.channelMessages[channelId];
			const existing = channelEntity?.entities[messageId];
			if (!existing) {
				return;
			}
			// Merge ONLY the keys. What the row holds is not always what the server
			// holds: in an E2EE channel the stored content carries the DECRYPTED
			// text, and the attachments can point at local preview urls, so writing
			// the server copy over either would undo work this client already did —
			// for the sake of a field the client only needs to read.
			// Keep whatever shape the row already stores (object here, but a string
			// elsewhere would otherwise be replaced by an object holding nothing but
			// the keys — i.e. the message text would vanish).
			const stored = existing.content;
			const base = typeof stored === 'string' ? safeJSONParse(stored) : stored;
			// Union, not replace: the list only ever grows, and the caller may be
			// contributing a single key it just proved readable rather than the whole
			// server-side list.
			const storedKeys = (field: 'presign_finish' | 'presign_failed') => {
				const keys = (base as Record<string, unknown> | null)?.[field];
				return Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [];
			};
			const finishKeys = storedKeys('presign_finish');
			const failedKeys = storedKeys('presign_failed');
			if (
				Array.isArray((base as Record<string, unknown> | null)?.presign_finish) &&
				presignFinish.every((key) => finishKeys.includes(key)) &&
				presignFailed.every((key) => failedKeys.includes(key))
			) {
				return;
			}
			const merged = {
				...(base && typeof base === 'object' ? base : {}),
				presign_finish: [...new Set([...finishKeys, ...presignFinish])],
				...(presignFailed.length ? { presign_failed: [...new Set([...failedKeys, ...presignFailed])] } : {})
			};
			channelMessagesAdapter.updateOne(channelEntity, {
				id: messageId,
				changes: { content: typeof stored === 'string' ? JSON.stringify(merged) : merged } as Partial<MessagesEntity>
			});
		},
		markPresignRefresh: (state, action: PayloadAction<{ messageId: string; at: number }>) => {
			const { messageId, at } = action.payload;
			if (!state.presignRefreshAt) {
				state.presignRefreshAt = {};
			}
			const ids = Object.keys(state.presignRefreshAt);
			if (ids.length > 200) {
				ids.forEach((id) => {
					if (at - state.presignRefreshAt[id] > PRESIGN_PENDING_MAX_AGE_SEC * 1000) delete state.presignRefreshAt[id];
				});
			}
			state.presignRefreshAt[messageId] = at;
		},
		setAttachmentUploadProgress: (state, action: PayloadAction<{ key: string; progress?: number }>) => {
			const { key, progress } = action.payload;
			if (!state.attachmentUploadProgress) {
				state.attachmentUploadProgress = {};
			}
			if (progress === undefined) {
				delete state.attachmentUploadProgress[key];
			} else {
				state.attachmentUploadProgress[key] = progress;
			}
		},
		setPresignUploadStatus: (
			state,
			action: PayloadAction<{ channelId: string; messageId: string; status?: PresignUploadStatus; expiresAt?: number }>
		) => {
			const { channelId, messageId, status, expiresAt } = action.payload;
			const key = getPresignUploadRetryKey(channelId, messageId);
			if (!state.presignUploadStatus) {
				state.presignUploadStatus = {};
			}
			if (status) {
				state.presignUploadStatus[key] = { status, expiresAt };
			} else {
				delete state.presignUploadStatus[key];
			}
		},
		markAsError: (
			state,
			action: PayloadAction<{
				messageId: string;
				channelId: string;
				originalSendPayload?: Partial<SendMessagePayload>;
			}>
		) => {
			const channelId = action.payload.channelId;
			if (!state.channelMessages?.[channelId]) {
				state.channelMessages[channelId] = channelMessagesAdapter.getInitialState({
					id: channelId
				});
			}
			channelMessagesAdapter.updateOne(state.channelMessages[channelId], {
				id: action.payload.messageId,
				changes: {
					isError: true,
					isSending: false,
					originalSendPayload: action.payload.originalSendPayload
				}
			});
		},
		clearChannelMessages: (state, action: PayloadAction<{ channelIds?: string[]; clanId?: string }>) => {
			const { channelIds = [], clanId } = action.payload;
			const targets = new Set(channelIds);
			if (clanId) {
				const channelMessages = original(state.channelMessages) ?? state.channelMessages;
				for (const channelId in channelMessages) {
					const channel = channelMessages[channelId];
					if (channel?.entities[channel.ids[0]]?.clan_id === clanId) targets.add(channelId);
				}
			}
			for (const channelId of targets) {
				delete state.channelMessages[channelId];
				delete state.channelViewPortMessageIds[channelId];
				delete state.firstMessageId[channelId];
				delete state.isViewingOlderMessagesByChannelId[channelId];
			}
		},
		remove: (
			state,
			action: PayloadAction<{
				channelId: string;
				messageId: string;
			}>
		) => {
			const { channelId, messageId } = action.payload;
			handleRemoveOneMessage({ state, channelId, messageId });
		},
		removeAll: () => initialMessagesState,
		setChannelLastMessage: (state, action: PayloadAction<SetChannelLastMessageArgs>) => {
			state.unreadMessagesEntries = {
				...state.unreadMessagesEntries,
				[action.payload.channelId]: action.payload.messageId
			};
		},
		UpdateChannelLastMessage: (state, action: PayloadAction<{ channelId: string; messageId: string }>) => {
			const { channelId, messageId } = action.payload;

			if (messageId) {
				state.unreadMessagesEntries = {
					...state.unreadMessagesEntries,
					[channelId]: messageId
				};
			}
		},
		setUserTyping: (state, action: PayloadAction<SetUserTypingArgs>) => {
			const { channelId, userId, typingName } = action.payload || {};
			const found = state.typingUsers?.[channelId]?.users?.find((user) => user.id === userId);
			if (found) {
				found.timeAt = Date.now();
				return;
			}

			const user = {
				id: userId,
				timeAt: Date.now(),
				typingName
			};

			if (!state.typingUsers) {
				state.typingUsers = {};
			}

			if (!state.typingUsers?.[channelId]) {
				state.typingUsers[channelId] = {
					users: []
				};
			}
			state.typingUsers[channelId].users.push(user);
		},
		recheckTypingUsers: (state, action) => {
			const { channelId, userId } = action.payload || {};
			if (!channelId) return;
			const typingUsers = state?.typingUsers?.[channelId];
			if (typingUsers?.users?.some((item) => item.id === userId)) {
				const now = Date.now();
				typingUsers.users = typingUsers.users.filter((item) => now - item.timeAt < TYPING_TIMEOUT);
			}
		},
		setOpenOptionMessageState(state, action) {
			state.openOptionMessageState = action.payload;
		},
		setIsFocused(state, action) {
			state.isFocused = action.payload;
		},
		setChannelDraftMessage(
			state,
			action: PayloadAction<{
				channelId: string;
				channelDraftMessage: ChannelDraftMessages;
			}>
		) {
			state.channelDraftMessage[action.payload.channelId] = action.payload.channelDraftMessage;
		},
		deleteChannelDraftMessage(state, action: PayloadAction<{ channelId: string }>) {
			delete state.channelDraftMessage[action.payload.channelId];
		},
		setIsJumpingToPresent(state, action: PayloadAction<{ channelId: string; status: boolean }>) {
			state.isJumpingToPresent[action.payload.channelId] = action.payload.status;
		},
		updateToBeTopicMessage(
			state,
			action: PayloadAction<{
				channelId: string;
				messageId: string;
				topicId: string;
				creatorId: string;
			}>
		) {
			const { channelId, messageId, topicId, creatorId } = action.payload;
			const message = state.channelMessages[channelId]?.entities?.[messageId];
			if (!message) return;
			message.code = 9;
			message.content = { ...(message.content as IMessageSendPayload | undefined), tp: topicId, cid: creatorId } as MessagesEntity['content'];
		},
		updateUserMessage: (
			state,
			action: PayloadAction<{
				userId: string;
				clanId: string;
				clanNick: string;
				clanAvt: string;
			}>
		) => {
			const { userId, clanId, clanNick, clanAvt } = action.payload;
			const channelMessages = original(state.channelMessages) ?? state.channelMessages;
			for (const channelId in channelMessages) {
				const entities = channelMessages[channelId]?.entities;
				if (!entities) continue;
				for (const messageId in entities) {
					const message = entities[messageId];
					if (message?.sender_id !== userId || message.clan_id !== clanId) continue;
					const draft = state.channelMessages[channelId].entities[messageId];
					draft.clan_avatar = clanAvt;
					draft.clan_nick = clanNick;
				}
			}
		},
		setLoadingJumpMessage: (state, action) => {
			state.isLoadingJumpMessage = action.payload;
		},
		addMessageToViewport: (
			state,
			{
				payload
			}: PayloadAction<{
				channelId: string;
				messageId: string;
				keep50items: boolean;
			}>
		) => {
			const { channelId, messageId, keep50items } = payload;
			const currentViewport = state.channelViewPortMessageIds[channelId] || [];
			// ACK and socket echo can arrive in either order; each server ID gets one row.
			if (currentViewport.includes(messageId)) return;

			const updatedViewport =
				currentViewport.length >= 50 ? [...currentViewport.slice(keep50items ? -49 : 1), messageId] : [...currentViewport, messageId];

			state.channelViewPortMessageIds[channelId] = updatedViewport;

			const firstId = state.firstMessageId[channelId];
			if (firstId && !updatedViewport.includes(firstId)) {
				state.firstMessageId[channelId] = null;
			}
		},
		jumToPresent: (state, action) => {
			const { channelId } = action.payload;
			const messageIds = state.channelMessages[channelId]?.ids as string[];
			if (messageIds?.length) {
				state.channelViewPortMessageIds[channelId] = messageIds.slice(-50);
			}
		},
		setViewportIds: (
			state,
			action: PayloadAction<{
				channelId: string;
				viewportIds: string[];
			}>
		) => {
			const { channelId, viewportIds } = action.payload;
			state.channelViewPortMessageIds[channelId] = viewportIds;
		},
		resetLoading: (state) => {
			state.loadingStatus = 'loaded';
		},
		invalidateCache: (state, action: PayloadAction<string>) => {
			const channelId = action.payload;
			if (state.channelMessages[channelId]?.cache) {
				state.channelMessages[channelId].cache = undefined;
			}
		},
		invalidateAllCache: (state) => {
			Object.keys(state.channelMessages).forEach((channelId) => {
				if (state.channelMessages[channelId]?.cache) {
					state.channelMessages[channelId].cache = undefined;
				}
			});
		},

		queueLastSeenMessage: (state, action: PayloadAction<UpdateMessageArgs>) => {
			state.queuedLastSeenMessages.push(action.payload);
		},

		clearQueuedLastSeenMessages: (state) => {
			state.queuedLastSeenMessages = [];
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchMessages.pending, (state: MessagesState, action) => {
				state.loadingStatus = 'loading';
				const scopeId = action.meta.arg.topicId || action.meta.arg.channelId;
				state.loadingRequestsByChannel[scopeId] = (state.loadingRequestsByChannel[scopeId] || 0) + 1;
			})
			.addCase(
				fetchMessages.fulfilled,
				(state: MessagesState, action: PayloadAction<FetchMessagesPayloadAction, string, FetchMessagesMeta>) => {
					const scopeId = action.meta.arg.topicId || action.meta.arg.channelId;
					state.loadingRequestsByChannel[scopeId] = Math.max(0, (state.loadingRequestsByChannel[scopeId] || 0) - 1);
					const channelId = action?.payload.messages.at(0)?.channel_id || action.meta.arg.channelId;
					const isClearMessage = action.payload.isClearMessage || false;
					const toPresent = action.payload.toPresent || false;
					const fromCache = action.payload.fromCache || false;
					const foundE2ee = action.payload.foundE2ee || false;
					const lastSentMessageId = state.lastMessageByChannel[channelId]?.id;
					state.loadingStatus = 'loaded';
					let direction = action.meta.arg.direction;

					if (!action?.payload?.messages?.length) {
						if (action?.payload?.notModified && state.channelMessages[scopeId]) {
							state.channelMessages[scopeId].cache = createCacheMetadata();
						}
						return;
					}

					const isNew =
						channelId &&
						action.payload.messages.some(({ id, avatar }) => {
							const existingMessage = state.channelMessages?.[channelId]?.entities?.[id];
							return !existingMessage || existingMessage.avatar !== avatar;
						});

					if (!fromCache && channelId) {
						if (!state.channelMessages[channelId]) {
							state.channelMessages[channelId] = channelMessagesAdapter.getInitialState({
								id: channelId
							});
						}
						state.channelMessages[channelId].cache = createCacheMetadata();
					}

					if (!direction && (!isNew || !channelId) && (!isClearMessage || (isClearMessage && fromCache)) && !foundE2ee) {
						return;
					}

					direction = direction || Direction_Mode.BEFORE_TIMESTAMP;

					const pendingMessages = Object.values(state.channelMessages[channelId]?.entities ?? {}).filter(
						(message) => message.isSending || message.isError
					);
					if (toPresent) {
						handleRemoveManyMessages(state, channelId);
					}
					const offsetId = action.meta.arg.messageId as string;

					handleSetManyMessages({
						state,
						channelId,
						adapterPayload: [...action.payload.messages, ...pendingMessages],
						addMany: !!offsetId && !state.channelMessages[channelId]?.ids?.includes(offsetId)
					});

					let messageIds = state.channelMessages[channelId]?.ids as string[];
					if (offsetId) {
						// The cache may also contain a distant latest page or an acknowledged
						// send. Only extend the current window with the page the API returned.
						const connectedIds = new Set(action.payload.messages.map((message) => message.id));
						const oldViewport = state.channelViewPortMessageIds[channelId] || [];
						if (direction !== Direction_Mode.AROUND_TIMESTAMP && oldViewport.includes(offsetId)) {
							oldViewport.forEach((id) => connectedIds.add(id));
						}
						if (lastSentMessageId && connectedIds.has(lastSentMessageId)) {
							pendingMessages.forEach((message) => connectedIds.add(message.id));
						}
						const entities = state.channelMessages[channelId].entities;
						messageIds = [...connectedIds]
							.filter((id) => !!entities[id])
							.sort((a, b) => orderMessageByIDAscending(entities[a], entities[b]));
					}

					if (messageIds?.length <= 50) {
						state.channelViewPortMessageIds[channelId] = messageIds;
						const showFab = !!lastSentMessageId && !messageIds.includes(lastSentMessageId as string);
						state.isViewingOlderMessagesByChannelId[channelId] = showFab;
						return;
					} else {
						const oldViewport = state.channelViewPortMessageIds[channelId] || [];
						let newViewportIds: string[] = [];
						if (!offsetId) {
							if (state.isViewingOlderMessagesByChannelId[channelId] && oldViewport.length) {
								return;
							} else if (oldViewport.length) {
								const apiMessageIds = [...action.payload.messages].map((msg) => msg.id);
								const newMessageIds = apiMessageIds.filter((id) => !oldViewport.includes(id));
								const combinedViewport = [...oldViewport, ...newMessageIds];
								const entities = state.channelMessages[channelId].entities;
								const timestamps = new Map<string, number>();
								for (let i = 0; i < combinedViewport.length; i++) {
									const id = combinedViewport[i];
									const ts = entities[id]?.create_time_seconds;
									timestamps.set(id, ts ? +ts : 0);
								}
								newViewportIds = combinedViewport.sort(
									(a, b) =>
										(timestamps.get(a) || 0) - (timestamps.get(b) || 0) ||
										(isOlderMessageId(a, b) ? -1 : isOlderMessageId(b, a) ? 1 : 0)
								);
							} else {
								newViewportIds = messageIds;
							}
						} else {
							const viewport = getViewportSlice(messageIds, offsetId, direction);
							newViewportIds = viewport.newViewportIds;
						}

						state.channelViewPortMessageIds[channelId] = newViewportIds;
						const showFab = !!lastSentMessageId && !newViewportIds.includes(lastSentMessageId as string);
						state.isViewingOlderMessagesByChannelId[channelId] = showFab;
					}
				}
			)
			.addCase(fetchMessages.rejected, (state: MessagesState, action) => {
				const scopeId = action.meta.arg.topicId || action.meta.arg.channelId;
				state.loadingRequestsByChannel[scopeId] = Math.max(0, (state.loadingRequestsByChannel[scopeId] || 0) - 1);
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
	}
});

/*
 * Export reducer for store configuration.
 */
export const messagesReducer = messagesSlice.reducer;

/*
 * Export action creators to be dispatched. For use with the `useDispatch` hook.
 *
 * e.g.
 * ```
 * import React, { useEffect } from 'react';
 * import { useDispatch } from 'react-redux';
import { channel } from 'process';
 *
 * // ...
 *
 * const dispatch = useDispatch();
 * useEffect(() => {
 *   dispatch(messagesActions.add({ id: 1 }))
 * }, [dispatch]);
 * ```
 *
 * See: https://react-redux.js.org/next/api/hooks#usedispatch
 */

/** Smallest gap between two refetches of the same message. */
const PRESIGN_REFRESH_MIN_GAP_MS = 10000;
/** Second line of defence next to the store-state gate below. */
const presignRefreshLocal = new Map<string, number>();

/**
 * Re-read one message from the server.
 *
 * A message with attachments is posted before its uploads finish, and the
 * receiver only stops showing "uploading" when the follow-up presign_finish
 * update arrives over the socket. If that single event is lost — a socket blip,
 * a failed patch on the sender — the row stays stuck until a manual reload.
 * Ask for the message again so it can heal itself.
 */
export const refreshPresignMessage = createAsyncThunk(
	'messages/refreshPresignMessage',
	async ({ clanId, channelId, messageId, topicId }: { clanId: string; channelId: string; messageId: string; topicId?: string }, thunkAPI) => {
		const now = Date.now();
		const localLast = presignRefreshLocal.get(messageId);
		if (localLast && now - localLast < PRESIGN_REFRESH_MIN_GAP_MS) {
			return;
		}
		// The gate lives in store state on purpose: a module-scope Map is not shared
		// when the slice module gets instantiated more than once, and every rendered
		// copy of the row would then fire its own request.
		const last = getMessagesState(thunkAPI.getState() as RootState).presignRefreshAt?.[messageId];
		if (last && now - last < PRESIGN_REFRESH_MIN_GAP_MS) {
			return;
		}
		if (presignRefreshLocal.size >= 500) {
			presignRefreshLocal.clear();
		}
		presignRefreshLocal.set(messageId, now);
		thunkAPI.dispatch(messagesActions.markPresignRefresh({ messageId, at: now }));

		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.listChannelMessages(mezon.session, clanId, channelId, messageId, 1, 1, topicId);
		const fresh = response?.messages?.find((message) => (message.id || message.message_id) === messageId);
		if (!fresh) {
			return;
		}
		// Take the keys verbatim rather than the parsed/normalised form: they end up
		// back in `content`, which a later edit re-sends to the server.
		const freshContent = typeof fresh.content === 'string' ? safeJSONParse(fresh.content) : fresh.content;
		const { presign_finish: presignFinish, presign_failed: presignFailed } = (freshContent ?? {}) as {
			presign_finish?: unknown;
			presign_failed?: unknown;
		};
		if (!Array.isArray(presignFinish)) {
			return;
		}
		thunkAPI.dispatch(
			messagesActions.applyPresignRefresh({
				channelId: topicId || channelId,
				messageId,
				presignFinish: presignFinish.filter((key): key is string => typeof key === 'string'),
				presignFailed: Array.isArray(presignFailed) ? presignFailed.filter((key): key is string => typeof key === 'string') : []
			})
		);
	}
);

export const messagesActions = {
	...messagesSlice.actions,
	addNewMessage,
	sendMessage,
	sendMessageViaApi,
	editMessageViaApi,
	resumePendingUploads,
	retryPresignUpload,
	resendMessage,
	sendEphemeralMessage,
	fetchMessages,
	updateLastSeenMessage,
	processQueuedLastSeenMessages,
	updateTypingUsers,
	sendTypingUser,
	loadMoreMessage,
	jumpToMessage,
	clickButtonMessage,
	mapMessageChannelToEntityAction,
	refreshPresignMessage
};

export const getMessagesState = (rootState: { [MESSAGES_FEATURE_KEY]: MessagesState }): MessagesState => rootState[MESSAGES_FEATURE_KEY];

export const getChannelIdAsSecondParam = (_: unknown, channelId: string) => channelId;

export function orderMessageByDate(a: MessagesEntity, b: MessagesEntity) {
	if (a.create_time_seconds && b.create_time_seconds) {
		return +b.create_time_seconds - +a.create_time_seconds;
	}
	return 0;
}

export function orderMessageByTimeMsAscending(a: MessagesEntity, b: MessagesEntity) {
	if (a.isFirst && !b.isFirst) {
		return -1;
	}
	if (!a.isFirst && b.isFirst) {
		return 1;
	}

	if (a.create_time_seconds && b.create_time_seconds) {
		return +a.create_time_seconds - +b.create_time_seconds;
	}
	return 0;
}

export function orderMessageByIDAscending(a: MessagesEntity, b: MessagesEntity) {
	if (a.isFirst && !b.isFirst) {
		return -1;
	}
	if (!a.isFirst && b.isFirst) {
		return 1;
	}

	const aPending = !!(a.isSending || a.isError);
	if (aPending !== !!(b.isSending || b.isError)) {
		return aPending ? 1 : -1;
	}

	if (!aPending && (a.code === TypeMessage.Ephemeral || b.code === TypeMessage.Ephemeral) && a.create_time_seconds && b.create_time_seconds) {
		const timeDiff = Math.floor(+a.create_time_seconds) - Math.floor(+b.create_time_seconds);
		if (timeDiff) return timeDiff;
	}

	const aid = BigInt(a.id);
	const bid = BigInt(b.id);

	return Number(aid - bid);
}

export const selectOpenOptionMessageState = createSelector(getMessagesState, (state: MessagesState) => state.openOptionMessageState);

export const selectAttachmentUploadProgress = (state: RootState, key?: string): number | undefined =>
	key === undefined ? undefined : getMessagesState(state).attachmentUploadProgress?.[key];

export const selectPresignUploadStatus = (state: RootState, channelId?: string, messageId?: string): PresignUploadState | undefined =>
	channelId === undefined || messageId === undefined
		? undefined
		: getMessagesState(state).presignUploadStatus?.[getPresignUploadRetryKey(channelId, messageId)];

export const selectUnreadMessageEntries = createSelector(getMessagesState, (state) => state.unreadMessagesEntries);

export const selectUnreadMessageIdByChannelId = createSelector(
	[selectUnreadMessageEntries, (state, channelId) => channelId],
	(lastMessagesEntries, channelId) => {
		return lastMessagesEntries?.[channelId];
	}
);

export const selectTypingUsers = createSelector(getMessagesState, (state) => state.typingUsers);

export const selectTypingUsersById = createSelector(
	[selectTypingUsers, (_, channelId: string) => channelId, (_, __, userId: string) => userId],
	(typingUsers, channelId, userId) => {
		const channelTypingUsers = typingUsers?.[channelId]?.users || [];

		return channelTypingUsers.filter((user) => user.id !== userId);
	}
);

export const selectIsUserTypingInChannel = createSelector(
	[selectTypingUsers, (_, channelId) => channelId, (_, __, userId) => userId],
	(listTyping, channelId, userId) => {
		const typingUsers = listTyping?.[channelId]?.users;
		if (!typingUsers || !channelId || !userId) return false;
		if (Array.isArray(userId)) {
			return typingUsers.some((user) => userId.includes(user.id));
		}
		return typingUsers.some((user) => user.id === userId);
	}
);

export const selectHasMoreMessageByChannelId = createSelector([getMessagesState, getChannelIdAsSecondParam], (state, channelId) => {
	const firstMessageId = state.firstMessageId[channelId];
	if (!firstMessageId) return true;

	const viewportIds = state.channelViewPortMessageIds[channelId] || [];
	const isFirstMessageInViewport = viewportIds.includes(firstMessageId);

	return !isFirstMessageInViewport;
});

export const selectHasMoreBottomByChannelId = createSelector([getMessagesState, getChannelIdAsSecondParam], (state, channelId) => {
	const lastMessage = state.lastMessageByChannel[channelId];

	if (!lastMessage || !lastMessage.id || !state.channelViewPortMessageIds[channelId]) return false;

	const isLastMessageInChannel =
		state.channelViewPortMessageIds[channelId]?.length === 0 || state.channelViewPortMessageIds[channelId]?.includes(lastMessage?.id);

	return !isLastMessageInChannel;
});

// V2

const emptyObject = {};
const emptyArray: string[] = [];

export const createCachedSelector: ReturnType<typeof createSelectorCreator<typeof weakMapMemoize, typeof weakMapMemoize>> = createSelectorCreator({
	memoize: weakMapMemoize,
	argsMemoize: weakMapMemoize
});

export const selectLastLoadedMessageIdByChannelId = (channelId: string) =>
	createSelector(getMessagesState, (state) => {
		return state.channelViewPortMessageIds[channelId]?.at(-1);
	});

export const selectMessageEntitiesByChannelId = createCachedSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState.channelMessages[channelId]?.entities || emptyObject;
});

export const selectMessageIdsByChannelId = createCachedSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState?.channelMessages[channelId]?.ids || emptyArray;
});

export const selectViewportIdsByChannelId = createCachedSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState?.channelViewPortMessageIds[channelId] || emptyArray;
});

export const selectMessagesByChannel = createSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState?.channelMessages?.[channelId];
});

const areStringArraysEqual = (a: string[], b: string[]) => a === b || (a.length === b.length && a.every((item, index) => item === b[index]));

export const selectMessageViewportIdsByChannelId = createSelector(
	[selectMessagesByChannel, selectViewportIdsByChannelId],
	(channelMessages, viewportIds) => {
		if (!viewportIds?.length) {
			const messageIds = (channelMessages?.ids as string[] | undefined) || emptyArray;
			if (messageIds.length <= MESSAGE_LIST_SLICE) {
				return messageIds;
			}
			return messageIds.slice(-MESSAGE_LIST_SLICE);
		}
		const entities = channelMessages?.entities;
		if (!entities) return emptyArray;

		let isCleanOrdered = true;
		let prevEntity: MessagesEntity | undefined;
		for (let i = 0; i < viewportIds.length; i++) {
			const entity = entities[viewportIds[i]];
			if (!entity || (prevEntity && orderMessageByIDAscending(prevEntity, entity) >= 0)) {
				isCleanOrdered = false;
				break;
			}
			prevEntity = entity;
		}
		if (isCleanOrdered) {
			return viewportIds;
		}

		const seen = new Set<string>();
		const present: string[] = [];
		let needsSort = false;
		let lastEntity: MessagesEntity | undefined;
		for (let i = 0; i < viewportIds.length; i++) {
			const id = viewportIds[i];
			const entity = entities[id];
			if (!entity || seen.has(id)) continue;
			seen.add(id);
			if (lastEntity && orderMessageByIDAscending(lastEntity, entity) > 0) {
				needsSort = true;
			}
			lastEntity = entity;
			present.push(id);
		}
		if (needsSort) {
			present.sort((a, b) => orderMessageByIDAscending(entities[a], entities[b]));
		}
		return present;
	},
	{
		memoizeOptions: {
			resultEqualityCheck: areStringArraysEqual
		}
	}
);

export const selectChannelMessageCache = createSelector([selectMessagesByChannel], (channelMessages) => {
	return channelMessages?.cache;
});

export const selectMessageByMessageId = createSelector(
	[selectMessagesByChannel, (_, __, messageId: string) => messageId],
	(channelMessages, messageId) => {
		return channelMessages?.entities?.[messageId];
	}
);

export const selectLastSentMessageStateByChannelId = createSelector(
	[getMessagesState, (state, channelId: string) => channelId],
	(state, channelId) => {
		return state?.lastMessageByChannel?.[channelId] ?? null;
	}
);

export const selectLastMessageViewportByChannelId = createSelector(
	[selectMessagesByChannel, selectViewportIdsByChannelId],
	(channelMessages, ids) => {
		if (!channelMessages || !ids?.length) return null;
		const { entities } = channelMessages;
		// A failed send keeps its client id; the newest server row is the one to mark as seen.
		for (let i = ids.length - 1; i >= 0; i--) {
			const message = entities[ids[i]];
			if (!message?.isError) return message;
		}
		return null;
	}
);

export const selectLastMessageByChannelId = createSelector([selectMessagesByChannel], (channelMessages) => {
	if (!channelMessages?.ids?.length) return null;
	const { ids, entities } = channelMessages;
	return entities[ids[ids.length - 1]];
});

export const selectMessageEntityById = createCachedSelector(
	[getMessagesState, getChannelIdAsSecondParam, (_, __, messageId) => messageId],
	(messagesState, channelId, messageId) => {
		return messagesState.channelMessages[channelId]?.entities?.[messageId] || emptyObject;
	}
);

export const selectLassSendMessageEntityBySenderId = createCachedSelector(
	[selectMessageEntitiesByChannelId, selectMessageIdsByChannelId, (_, __, senderId) => senderId],
	(entities, ids, senderId) => {
		const matchedId = [...ids].reverse().find((id) => entities?.[id]?.sender_id === senderId && entities?.[id]?.code !== TypeMessage.SendToken);
		return matchedId ? entities[matchedId] : null;
	}
);

export const selectChannelDraftMessage = createCachedSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState.channelDraftMessage[channelId];
});

// select selectLatestMessage's id
export const selectLatestMessageId = createCachedSelector([getMessagesState, getChannelIdAsSecondParam], (messagesState, channelId) => {
	return messagesState.lastMessageByChannel[channelId]?.id || '';
});

export const selectLastMessageIdByChannelId = createSelector(selectMessageIdsByChannelId, (ids) => {
	return ids?.at(-1);
});

export const selectMessageIsLoading = createSelector(getMessagesState, (state) => state.loadingStatus === 'loading');
export const selectMessageIsLoadingByChannelId = createSelector(
	[getMessagesState, getChannelIdAsSecondParam],
	(state, channelId) => (state.loadingRequestsByChannel[channelId] || 0) > 0
);

export const selectIsMessageIdExist = createSelector(
	[getMessagesState, getChannelIdAsSecondParam, (_, __, messageId) => messageId],
	(state, channelId, messageId) => {
		return Boolean(state.channelMessages[channelId]?.entities[messageId]);
	}
);

export const selectIdMessageToJump = createSelector(getMessagesState, (state: MessagesState) => state.idMessageToJump);

export const selectIsLoadingJumpMessage = (state: MessagesState) => state.isLoadingJumpMessage;

const handleRemoveManyMessages = (state: MessagesState, channelId?: string) => {
	if (!channelId) return state;
	if (!state.channelMessages[channelId]) return state;
	state.channelMessages[channelId] = channelMessagesAdapter.removeAll(state.channelMessages[channelId]);
	return state;
};

const handleSetManyMessages = ({
	state,
	channelId,
	adapterPayload,
	addMany = false
}: {
	state: MessagesState;
	channelId?: string;
	adapterPayload: MessagesEntity[];
	addMany?: boolean;
}) => {
	if (!channelId) return state;
	if (!state.channelMessages[channelId])
		state.channelMessages[channelId] = channelMessagesAdapter.getInitialState({
			id: channelId
		});
	if (addMany) {
		state.channelMessages[channelId] = channelMessagesAdapter.setAll(state.channelMessages[channelId], adapterPayload);
	} else {
		if (!adapterPayload.length) return;
		state.channelMessages[channelId] = channelMessagesAdapter.setMany(state.channelMessages[channelId], adapterPayload);
	}
};

const handleRemoveOneMessage = ({ state, channelId, messageId }: { state: MessagesState; channelId: string; messageId: string }) => {
	const channelEntity = state.channelMessages[channelId];
	if (!channelEntity) return;
	const index = channelEntity.ids.indexOf(messageId);

	const isViewingOlderMessages = state.isViewingOlderMessagesByChannelId[channelId];

	if (index === -1) return channelEntity;

	const { isStartedMessageGroup, isStartedMessageOfTheDay } = channelEntity.entities[messageId];
	const nextMessageId = channelEntity.ids[index + 1];

	if (nextMessageId && isStartedMessageGroup) {
		channelEntity.entities[nextMessageId].isStartedMessageGroup = isStartedMessageGroup;
		channelEntity.entities[nextMessageId].isStartedMessageOfTheDay = isStartedMessageOfTheDay;
	}

	// check if the message is the  channel last message
	// if it is, remove the last message
	if (state.lastMessageByChannel[channelId]?.id === messageId) {
		const isTailShown = !isViewingOlderMessages || state.channelViewPortMessageIds[channelId]?.includes(messageId);
		const prevMessageId = isTailShown ? channelEntity.ids[index - 1] : undefined;

		if (prevMessageId) {
			state.lastMessageByChannel[channelId] = channelEntity.entities[prevMessageId];
		} else if (isTailShown) {
			delete state.lastMessageByChannel[channelId];
		}
	}

	// handle remove setScrollPosition

	if (Array.isArray(state.channelViewPortMessageIds[channelId])) {
		state.channelViewPortMessageIds[channelId] = state.channelViewPortMessageIds[channelId].filter((item) => item !== messageId);
	}

	const removedMessage = channelEntity.entities[messageId];
	// Not point-free: forEach would hand the index in as `keep`.
	removedMessage?.attachments?.forEach((attachment) => revokePreSendAttachmentUrls(attachment));

	return channelMessagesAdapter.removeOne(channelEntity, messageId);
};

const updateReferenceMessage = ({ state, channelId, deletedMessageId }: { state: MessagesState; channelId: string; deletedMessageId: string }) => {
	if (!deletedMessageId) return;

	const channelEntity = state.channelMessages[channelId];
	if (!channelEntity?.entities) return;

	const { entities, ids } = channelEntity;
	const listReferencesUpdate: Update<MessagesEntity, string>[] = [];

	for (const id of ids) {
		const message = entities[id];
		if (!message?.references?.[0]?.message_ref_id) continue;

		if (message.references[0].message_ref_id === deletedMessageId) {
			listReferencesUpdate.push({
				id: id as string,
				changes: {
					references: [
						{
							...(message.references[0] as ApiMessageRef),
							content: '{"t":"Original message was deleted"}',
							message_ref_id: undefined
						}
					]
				}
			});
		}
	}

	if (listReferencesUpdate.length) {
		channelMessagesAdapter.updateMany(channelEntity, listReferencesUpdate);
	}
};

const handleAddOneMessage = ({ state, channelId, adapterPayload }: { state: MessagesState; channelId: string; adapterPayload: MessagesEntity }) => {
	const channel = state.channelMessages[channelId];
	if (!channel) return;
	const existing = channel.entities[adapterPayload.id];
	if (existing && adapterPayload.create_time_seconds && existing.create_time_seconds !== adapterPayload.create_time_seconds) {
		state.channelMessages[channelId] = channelMessagesAdapter.updateOne(channel, {
			id: adapterPayload.id,
			changes: { create_time_seconds: adapterPayload.create_time_seconds, creationTime: adapterPayload.creationTime }
		});
		return;
	}
	state.channelMessages[channelId] = channelMessagesAdapter.addOne(channel, adapterPayload);
};

const resolveMessageStoreChannelId = (
	state: MessagesState,
	messageId: string,
	preferredChannelId: string,
	eventChannelId: string,
	eventTopicId?: string
): string => {
	if (state.channelMessages[preferredChannelId]?.entities?.[messageId]) {
		return preferredChannelId;
	}

	const isValidId = (id?: string): id is string => Boolean(id && id !== '0');
	const eventIds = [eventChannelId, eventTopicId].filter(isValidId);
	if (!eventIds.length) {
		return preferredChannelId;
	}

	for (const [channelId, channelData] of Object.entries(state.channelMessages)) {
		const stored = channelData?.entities?.[messageId];
		if (stored && [channelId, stored.channel_id, stored.topic_id].filter(isValidId).some((id) => eventIds.includes(id))) {
			return channelId;
		}
	}

	return preferredChannelId;
};
