/* eslint-disable react-hooks/exhaustive-deps */
import { captureSentryError } from '@mezon/logger';
import type { ActivitiesEntity, AttachmentEntity, RootState, ThreadsEntity } from '@mezon/store';
import {
	DMCallActions,
	EStateFriend,
	accountActions,
	acitvitiesActions,
	attachmentActions,
	audioCallActions,
	authActions,
	badgeService,
	buildOwnProfileAccountPatch,
	buildPeerClanProfileUpdate,
	canvasAPIActions,
	categoriesActions,
	cdnSignatureActions,
	channelMembers,
	channelMembersActions,
	channelMetaActions,
	channelSettingActions,
	channelsActions,
	channelsSlice,
	clanBadgesActions,
	clansActions,
	clansSlice,
	collectShownDecorationUserIds,
	decorationsActions,
	defaultNotificationCategoryActions,
	directActions,
	directMetaActions,
	directSlice,
	e2eeActions,
	emojiRecentActions,
	emojiSuggestionActions,
	eventManagementActions,
	friendsActions,
	galleryActions,
	getStore,
	getStoreAsync,
	giveCoffeeActions,
	inviteActions,
	listChannelsByUserActions,
	liveStreamActions,
	mapMessageChannelToEntityAction,
	mapReactionToEntity,
	messagesActions,
	notificationActions,
	notificationSettingActions,
	overriddenPoliciesActions,
	permissionRoleChannelActions,
	pinMessageActions,
	policiesActions,
	referencesActions,
	resetRefreshState,
	rolesClanActions,
	selectAllAccount,
	selectAllChannels,
	selectBadgeClanById,
	selectCategoryById,
	selectChannelById,
	selectChannelByIdAndClanId,
	selectChannelMetaById,
	selectChannelMetaEntities,
	selectChannelThreads,
	selectChannelsByClanId,
	selectClanBadges,
	selectClanMemberByClanId,
	selectClanView,
	selectClansEntities,
	selectClansLoadingStatus,
	selectClickedOnTopicStatus,
	selectCurrentChannel,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectCurrentStreamInfo,
	selectCurrentTopicId,
	selectCurrentUserId,
	selectDMVoiceEntities,
	selectDataReferences,
	selectDirectById,
	selectDmGroupCurrentId,
	selectDmMetaEntities,
	selectEntitesUserClans,
	selectEntitiesChannelsByUser,
	selectEstablishedCall,
	selectFriendById,
	selectIsInCall,
	selectIsLiveActive,
	selectIsProUser,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectLastMessageByChannelId,
	selectLastSentMessageStateByChannelId,
	selectLatestMessageId,
	selectLiveChannelId,
	selectLiveInfo,
	selectLoadingStatus,
	selectMessageByMessageId,
	selectNumberMemberVoiceChannel,
	selectThreadCurrentChannel,
	selectUserCallId,
	selectVoiceInfo,
	selectVoiceJoined,
	socketState,
	statusActions,
	stickerSettingActions,
	threadsActions,
	toastActions,
	topicsActions,
	typingUsersService,
	updateChannelActions,
	updateClanBadgeRender,
	useAppDispatch,
	userChannelsActions,
	usersClanActions,
	usersStreamActions,
	videoStreamActions,
	voiceActions,
	walletActions,
	webhookActions
} from '@mezon/store';
import type { PatchedMezonClient, SfuBreakoutRoomEventPayload } from '@mezon/transport';
import {
	CHECK_HEALTHY_EVENT,
	REALTIME_SERVER_CHANGED_EVENT,
	RECONNECT_NETWORK_PROBE_TIMEOUT_MS,
	disableSlowReports,
	isRealtimeServerPinned,
	probeNetworkReachability,
	publishSessionUpdate,
	shouldReportSlowNode,
	useMezon
} from '@mezon/transport';
import type { IMessageSendPayload, INotification, IUserProfileActivity } from '@mezon/utils';
import {
	ADD_ROLE_CHANNEL_STATUS,
	AMOUNT_TOKEN,
	CLAN_PRO_PLAN_ITEM_TYPE,
	ChannelStatusEnum,
	EEventAction,
	EEventStatus,
	EMuteState,
	EOverriddenPermission,
	ERepeatType,
	ETypeLinkMedia,
	EUserStatus,
	IMessageTypeCallLog,
	ITEM_TYPE,
	NotificationCategory,
	NotificationCode,
	TOKEN_TO_AMOUNT,
	ThreadStatus,
	TypeMessage,
	USER_PRO_PLAN_ITEM_TYPE,
	addBigInt,
	checkIsThread,
	isBackgroundModeActive,
	isDMStreamMode,
	isDmOrGroupChannelType,
	isRealClanId,
	isUiActive,
	normalizeClanId,
	subBigInt
} from '@mezon/utils';
import type { Update } from '@reduxjs/toolkit';
import EventEmitter from 'events';

import type {
	AddClanUserEvent,
	AddFriend,
	ApiChannelMessageHeader,
	ApiClanEmoji,
	ApiCreateEventRequest,
	ApiGiveCoffeeEvent,
	ApiMessageMention,
	ApiMessageReaction,
	ApiNotification,
	ApiNotificationUserChannel,
	ApiPermissionUpdate,
	ApiTokenSentEvent,
	ApiUpdateCategoryDescRequest,
	ApiWebhook,
	BannedUserEvent,
	BlockFriend,
	CategoryEvent,
	ChannelArchiveEvent,
	ChannelCanvas,
	ChannelCreatedEvent,
	ChannelDeletedEvent,
	ChannelMessage,
	ChannelUpdatedEvent,
	ClanBadgesUpdatedEvent,
	ClanDeletedEvent,
	ClanProfileUpdatedEvent,
	ClanUpdatedEvent,
	CustomStatusEvent,
	DeleteAccountEvent,
	EventEmoji,
	FriendStateUpdated,
	LastPinMessageEvent,
	LastSeenMessageEvent,
	ListActivity,
	MarkAsRead,
	MessageButtonClicked,
	MessageTypingEvent,
	PermissionChangedEvent,
	PermissionSet,
	RemoveFriend,
	RoleEvent,
	SdTopicEvent,
	StatusPresenceEvent,
	StickerCreateEvent,
	StickerDeleteEvent,
	StickerUpdateEvent,
	StreamingJoinedEvent,
	StreamingLeavedEvent,
	TransferOwnershipEvent,
	UnblockFriend,
	UnmuteEvent,
	UnpinMessageEvent,
	UserChannelAddedEvent,
	UserChannelRemovedEvent,
	UserClanRemovedEvent,
	UserDecorationUpdatedEvent,
	UserProfileUpdatedEvent,
	UserStatusEvent,
	VoiceEndedEvent,
	VoiceJoinReviewedEvent,
	VoiceJoinWaitingEvent,
	VoiceJoinedEvent,
	VoiceLeavedEvent,
	WebrtcSignalingFwd
} from 'mezon-js';
import { ChannelStreamMode, ChannelType, Client, WebrtcSignalingType, safeJSONParse } from 'mezon-js';
import type { ScreenShareEvent } from 'node_modules/mezon-js-protobuf/dist/rtapi/realtime';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Observable, Subject } from 'rxjs';
import { exhaustMap, filter, takeWhile, tap } from 'rxjs/operators';
import { useAuth } from '../../auth/hooks/useAuth';
import { useCustomNavigate } from '../hooks/useCustomNavigate';
import { isKnownPeerSession, readSignalSessionId, rememberPeerSession } from '../hooks/useWebRTCCall';
import { isTopicConversationVisible } from '../utils/isTopicConversationVisible';
import { showBrowserNotification } from '../utils/showBrowserNotification';
import {
	beginReconnectWave,
	getReconnectWaveAttempts,
	markNetworkProbeCompleted,
	refundReconnectAttempt,
	resetReconnectWave,
	shouldProbeNetworkBeforeConnect,
	waitForNetworkProbeSlot
} from '../utils/socketReconnectBudget';
import { createClanEventsRefresher } from './clanEventsRefresh';
import { prepareReconnectAttempt } from './reconnectAttempt';
import { watchReconnectNotice } from './reconnectNotice';
import { playVoiceJoinRequestSound, shouldRingForVoiceJoinRequest } from './voiceJoinRequestSound';

const MobileEventEmitter = new EventEmitter();

const RECONNECT_CONNECT_WATCHDOG_MS = Client.DefaultConnectTimeoutMs + 8000;

const RECONNECT_RETRY_BASE_MS = 500;
const RECONNECT_RETRY_JITTER_MS = 400;

// A node at the user's connection limit completes the handshake and drops the socket a few ms later.
const RECONNECT_SETTLE_MS = 1500;

const VOICE_JOIN_SOUND_SILENT_FROM_MEMBERS = 20;

function randomReconnectSpacingMs(): number {
	return RECONNECT_RETRY_BASE_MS + Math.floor(Math.random() * RECONNECT_RETRY_JITTER_MS);
}

function reconnectJitterTicker$(): Observable<number> {
	return new Observable<number>((subscriber) => {
		let cancelled = false;
		let timeoutId: ReturnType<typeof setTimeout> | null = null;

		const queueNext = () => {
			if (cancelled) {
				return;
			}
			timeoutId = setTimeout(() => {
				timeoutId = null;
				if (cancelled) {
					return;
				}
				subscriber.next(0);
				queueNext();
			}, randomReconnectSpacingMs());
		};

		queueNext();
		return () => {
			cancelled = true;
			if (timeoutId !== null) {
				clearTimeout(timeoutId);
			}
		};
	});
}

type ReconnectWaveTickResult = boolean | 'ATTEMPTS_EXHAUSTED' | 'RECONNECTING' | 'NETWORK_DOWN' | 'WAVE_COOLDOWN' | 'SKIP';

async function isRepeatedCallOffer(event: WebrtcSignalingFwd, state: RootState) {
	const isInCall = selectIsInCall(state);
	const establishedPeerId = selectEstablishedCall(state)?.peerId;
	const callerEntity = selectDMVoiceEntities(state)[event.caller_id];
	const isFromCurrentCallPeer =
		isInCall && (establishedPeerId ? event.caller_id === establishedPeerId : event.caller_id === selectUserCallId(state) || !!callerEntity);
	if (isFromCurrentCallPeer) {
		return false;
	}
	const sessionId = await readSignalSessionId(event.json_data);
	const isRingingOfferUpdate = !isInCall && callerEntity?.signalingData?.data_type === WebrtcSignalingType.WEBRTC_SDP_OFFER;
	if (!isRingingOfferUpdate && isKnownPeerSession(event.caller_id, sessionId)) {
		return true;
	}
	rememberPeerSession(event.caller_id, sessionId);
	return false;
}

type ChatContextProviderProps = {
	children: React.ReactNode;
	isMobile?: boolean;
};

export type ChatContextValue = {
	handleReconnect: (socketType: string) => void;
	onchannelmessage: (message: ChannelMessage) => void;
};

const ChatContext = React.createContext<ChatContextValue>({} as ChatContextValue);

const ChatContextProvider: React.FC<ChatContextProviderProps> = ({ children, isMobile = false }) => {
	const { t } = useTranslation('token');
	const { t: tChannelMenu } = useTranslation('channelMenu');
	const { t: tCommon } = useTranslation('common');
	const { clientRef, sessionRef, mmnRef, askHealthyEndpoint, connectSocket, reconnectSocket } = useMezon();
	const { userId } = useAuth();
	const dispatch = useAppDispatch();
	const reconnectRecoveryPendingRef = useRef(false);
	const clanEventsRefresher = useMemo(
		() =>
			createClanEventsRefresher({
				refresh: (clanId) => dispatch(eventManagementActions.fetchEventManagement({ clanId, noCache: true }))
			}),
		[dispatch]
	);

	useEffect(() => () => clanEventsRefresher.cancelAll(), [clanEventsRefresher]);

	const navigate = useCustomNavigate();
	const onvoiceended = useCallback(
		(voice: VoiceEndedEvent) => {
			if (voice) {
				dispatch(voiceActions.voiceEnded({ channelId: voice?.voice_channel_id, clanId: voice?.clan_id }));
			}
		},
		[dispatch]
	);

	const onvoicejoined = useCallback(
		(voice: VoiceJoinedEvent) => {
			if (voice) {
				const store = getStore();
				const state = store.getState();
				const voiceChannel = selectChannelById(state, voice.voice_channel_id);
				const voiceOfMe = selectVoiceInfo(state);
				const currentUserId = selectCurrentUserId(state);
				const hasJoinSoundEffect = voiceOfMe?.channelId === voice.voice_channel_id || currentUserId === voice.user_id;
				const isRoomBelowJoinSoundLimit =
					selectNumberMemberVoiceChannel(state, voice.voice_channel_id, voice.clan_id) + 1 < VOICE_JOIN_SOUND_SILENT_FROM_MEMBERS;

				if (voiceChannel?.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE && hasJoinSoundEffect && isRoomBelowJoinSoundLimit) {
					const joinSoundElement = document.createElement('audio');
					joinSoundElement.src = '/assets/audio/joincallsound.mp3';
					joinSoundElement.preload = 'auto';
					joinSoundElement.style.display = 'none';

					const cleanup = () => {
						joinSoundElement.removeEventListener('ended', cleanup);
						joinSoundElement.removeEventListener('error', cleanup);
						if (document.body.contains(joinSoundElement)) {
							document.body.removeChild(joinSoundElement);
						}
						joinSoundElement.src = '';
					};

					joinSoundElement.addEventListener('ended', cleanup);
					joinSoundElement.addEventListener('error', cleanup);
					document.body.appendChild(joinSoundElement);

					joinSoundElement.play().catch((error) => {
						console.error('Failed to play join sound:', error);
						cleanup();
					});
				}

				dispatch(
					voiceActions.add({
						channel_id: voice.voice_channel_id,
						clan_id: voice.clan_id,
						user_id: voice.user_id,
						user_name: voice.participant,
						user_avatar: voice.last_screenshot
					})
				);
			}
		},
		[dispatch]
	);

	const onvoiceleaved = useCallback(
		(voice: VoiceLeavedEvent) => {
			dispatch(voiceActions.remove(voice));
		},
		[dispatch]
	);

	const onstreamingchanneljoined = useCallback(
		(user: StreamingJoinedEvent) => {
			if (!user?.user_id) return;
			dispatch(
				usersStreamActions.add({
					...user,
					user_avatar: user.streaming_channel_label || '',
					user_name: user.participant || ''
				})
			);
		},
		[dispatch]
	);

	const onstreamingchannelleaved = useCallback(
		(user: StreamingLeavedEvent) => {
			dispatch(usersStreamActions.leave({ userId: user.streaming_user_id, channelId: user.streaming_channel_id, clanId: user.clan_id }));
		},
		[dispatch]
	);

	const onactivityupdated = useCallback(
		(activities: ListActivity) => {
			const mappedActivities: ActivitiesEntity[] = activities.acts.map((activity) => ({
				...activity,
				id: activity.user_id || ''
			}));
			dispatch(acitvitiesActions.updateListActivity(mappedActivities));
		},
		[dispatch]
	);

	const handleBuzz = useCallback((message: ChannelMessage, isMe: boolean) => {
		const audio = new Audio('/assets/audio/buzz.mp3');

		const cleanup = () => {
			audio.removeEventListener('ended', cleanup);
			audio.removeEventListener('error', cleanup);
			audio.src = '';
		};

		audio.addEventListener('ended', cleanup);
		audio.addEventListener('error', cleanup);

		audio.play().catch((error) => {
			console.error('Failed to play buzz sound:', error);
			cleanup();
		});

		// The badge stays until the channel is opened, so skip it only for our own buzz and for a buzz the user is looking at right now.
		if (isMe) return;

		const { channel_id: channelId, sender_id: senderId, mode, topic_id: topicId } = message;
		const state = getStore().getState() as unknown as RootState;
		const isClanView = selectClanView(state);
		const isFocused = !isBackgroundModeActive();
		const buzzState = { isReset: true, senderId, timestamp: Math.round(Date.now() / 1000) };

		if (mode === ChannelStreamMode.STREAM_MODE_THREAD || mode === ChannelStreamMode.STREAM_MODE_CHANNEL) {
			const currentChannelId = selectCurrentChannelId(state);
			const isThreadBoxOpen =
				!!currentChannelId &&
				selectIsShowCreateThread(state, currentChannelId) &&
				selectThreadCurrentChannel(state)?.channel_id === channelId;
			const isOnScreen =
				topicId && topicId !== '0'
					? selectIsShowCreateTopic(state) && selectCurrentTopicId(state) === topicId
					: currentChannelId === channelId || isThreadBoxOpen;
			if (isFocused && isClanView && isOnScreen) return;

			dispatch(
				channelsActions.setBuzzState({
					clanId: message.clan_id || (selectCurrentClanId(state) as string),
					channelId,
					buzzState
				})
			);
		} else if (mode === ChannelStreamMode.STREAM_MODE_DM || mode === ChannelStreamMode.STREAM_MODE_GROUP) {
			const isFriendPageView = window.location.pathname.includes('/chat/direct/friends');
			if (isFocused && !isClanView && !isFriendPageView && selectDmGroupCurrentId(state) === channelId) return;

			dispatch(directActions.setBuzzStateDirect({ channelId, buzzState }));
		}
	}, []);

	const onchannelmessage = useCallback(
		async (message: ChannelMessage) => {
			const store = getStore();
			const currentDirectId = selectDmGroupCurrentId(store.getState());

			if (!message.id || message.id === '0') {
				const lastMessage = selectLastMessageByChannelId(store.getState(), message.channel_id);
				if (lastMessage?.id) {
					message.id = (BigInt(lastMessage.id) + BigInt(1)).toString();
					message.message_id = message.id;
				}
			}

			if (message.code === TypeMessage.MessageBuzz) {
				handleBuzz(message, message.sender_id === userId);
			}

			if (message.topic_id && message.topic_id !== '0') {
				const lastMsg: ApiChannelMessageHeader = {
					content: message.content,
					sender_id: message.sender_id,
					timestamp_seconds: message.create_time_seconds
				};
				dispatch(topicsActions.setTopicLastSent({ clanId: message.clan_id || '0', topicId: message.topic_id || '0', lastSentMess: lastMsg }));
			}

			try {
				const senderId = message.sender_id;
				const timestamp = Date.now() / 1000;
				const mess = await dispatch(mapMessageChannelToEntityAction({ message, lock: true })).unwrap();
				if (message.topic_id && message.topic_id !== '0') {
					mess.channel_id = mess.topic_id ?? '';
				}
				mess.isMe = senderId === userId;

				if ((message.content as IMessageSendPayload).callLog?.callLogType === IMessageTypeCallLog.STARTCALL && mess.isMe) {
					dispatch(DMCallActions.setCallMessageId(message?.message_id));
				}
				mess.isCurrentChannel = message.channel_id === currentDirectId;

				if (currentDirectId === undefined) {
					const currentChannelId = selectCurrentChannelId(store.getState() as unknown as RootState);
					const idToCompare = currentChannelId;
					mess.isCurrentChannel = message.channel_id === idToCompare;
				}

				const attachmentList: AttachmentEntity[] =
					message.attachments && message.attachments.length > 0
						? message.attachments.map((attachment) => {
								const dateTime = new Date();
								return {
									...attachment,
									id: attachment.url as string,
									message_id: message?.message_id,
									create_time: dateTime.toISOString(),
									uploader: message?.sender_id
								};
							})
						: [];

				if (attachmentList?.length && message?.code === TypeMessage.Chat) {
					dispatch(attachmentActions.addAttachments({ listAttachments: attachmentList, channelId: message.channel_id }));

					if (store.getState().gallery?.galleryByChannel?.[message.channel_id]) {
						const createTimeSeconds = message.create_time_seconds ?? Math.floor(Date.now() / 1000);
						const galleryAttachments = attachmentList
							.filter(
								(attachment) =>
									attachment.filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) ||
									attachment.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX)
							)
							.map((attachment) => ({
								...attachment,
								channelId: message.channel_id,
								clanId: message.clan_id,
								isVideo: attachment.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX),
								create_time_seconds: createTimeSeconds,
								create_time: new Date(createTimeSeconds * 1000).toISOString()
							}));

						if (galleryAttachments.length) {
							dispatch(galleryActions.addGalleryAttachments({ channelId: message.channel_id, attachments: galleryAttachments }));
						}
					}
				} else if (message?.code === TypeMessage.ChatRemove && message?.attachments) {
					dispatch(attachmentActions.removeAttachments({ messageId: message?.message_id as string, channelId: message.channel_id }));
					if (store.getState().gallery?.galleryByChannel?.[message.channel_id]) {
						dispatch(
							galleryActions.removeGalleryAttachments({ channelId: message.channel_id, messageId: message?.message_id as string })
						);
					}
				}

				if (
					message.code === TypeMessage.ChatUpdate ||
					message.code === TypeMessage.ChatRemove ||
					message.code === TypeMessage.UpdateEphemeralMsg ||
					message.code === TypeMessage.DeleteEphemeralMsg
				) {
					dispatch(messagesActions.newMessage(mess));

					if (message.code === TypeMessage.ChatRemove && message.topic_id && message.topic_id !== '0' && message?.message_id) {
						dispatch(
							topicsActions.updateTopicRplCount({
								topicId: message?.topic_id,
								channelId: message?.channel_id,
								increment: false,
								messageId: message?.topic_id
							})
						);
					}
				} else {
					dispatch(messagesActions.addNewMessage(mess));

					if (message.topic_id && message.topic_id !== '0' && message?.message_id) {
						dispatch(
							topicsActions.updateTopicRplCount({
								topicId: message?.topic_id,
								channelId: message?.channel_id,
								increment: true,
								timestamp: message.create_time_seconds,
								messageId: message?.topic_id
							})
						);
					}
				}

				if (mess.mode === ChannelStreamMode.STREAM_MODE_DM || mess.mode === ChannelStreamMode.STREAM_MODE_GROUP) {
					const isContentMutation = message.code === TypeMessage.ChatUpdate || message.code === TypeMessage.ChatRemove;
					if (!isContentMutation) {
						await dispatch(directActions.addDirectByMessageWS(mess)).unwrap();
						dispatch(channelMetaActions.updateDmLastSentMessage({ channelId: message.channel_id, message: mess }));
					}

					const isClanView = selectClanView(store.getState());

					let isNotCurrentDirect = false;

					const isSameDirect = !!currentDirectId && currentDirectId === message?.channel_id;

					const path = window.location.pathname;
					const isFriendPageView = path.includes('/chat/direct/friends');
					const isFocus = !isBackgroundModeActive();

					isNotCurrentDirect = isFriendPageView || isClanView || !currentDirectId || !isSameDirect || !isFocus;

					if (isNotCurrentDirect) {
						if (message.sender_id !== userId && message.code !== TypeMessage.ChatUpdate && message.code !== TypeMessage.ChatRemove) {
							badgeService.incrementDm(message.channel_id, 1, false);
						}
					}

					if (mess.isMe && !isContentMutation) {
						const directReceiver = selectDirectById(store.getState(), mess?.channel_id);
						if (
							directReceiver &&
							(directReceiver.type === ChannelType.CHANNEL_TYPE_DM || directReceiver.type === ChannelType.CHANNEL_TYPE_GROUP)
						) {
							dispatch(
								channelMetaActions.setChannelLastSentTimestamp({
									channelId: message.channel_id,
									timestamp,
									senderId: message.sender_id,
									clanId: '0'
								})
							);
						}
					}
				} else {
					if (mess.isMe) {
						badgeService.resetChannel({
							clanId: message.clan_id || '0',
							channelId: message.channel_id,
							timestamp,
							messageId: message.id
						});
					} else {
						if (isRealClanId(message.clan_id)) {
							dispatch(clansActions.setHasUnreadMessage({ clanId: message.clan_id, hasUnread: true }));
						}

						const isFocused = !isBackgroundModeActive();
						const isNewMessage = message.code !== TypeMessage.ChatUpdate && message.code !== TypeMessage.ChatRemove;
						if (isNewMessage) {
							const state = store.getState() as RootState;
							const isTopicMessage = Boolean(message.topic_id && message.topic_id !== '0');
							const isMessageVisible = isTopicMessage
								? isTopicConversationVisible({
										channelId: message.channel_id,
										topicId: message.topic_id,
										currentChannelId: selectCurrentChannelId(state),
										currentTopicId: selectCurrentTopicId(state),
										isTopicOpen: selectIsShowCreateTopic(state),
										isClanView: selectClanView(state),
										isFocused
									})
								: mess.isCurrentChannel && isFocused;
							const topicId = isTopicMessage ? (message.topic_id ?? message.channel_id) : '';

							const checkChannelId = isTopicMessage ? topicId : message.channel_id;
							const channelMeta = state?.channelmeta?.entities?.[checkChannelId];
							const msgTime = message.create_time_seconds ?? 0;
							const isAlreadySeen = channelMeta?.lastSeenTimestamp && msgTime > 0 && msgTime <= channelMeta.lastSeenTimestamp;

							if (!isMessageVisible && !isAlreadySeen) {
								badgeService.incrementChannelIfMentioned(message, userId as string);
							}

							if (isTopicMessage && !isAlreadySeen && isRealClanId(message.clan_id)) {
								const currentUserId = userId || selectCurrentUserId(state);
								const isFromMe = Boolean(currentUserId && message.sender_id === currentUserId);
								const isViewingTopic =
									isFocused && selectClanView(state) && selectIsShowCreateTopic(state) && selectCurrentTopicId(state) === topicId;
								const isAlreadyUnread = state.topicdiscussions?.unreadTopics?.[topicId] === message.clan_id;
								if (!isFromMe && !isViewingTopic && !isAlreadyUnread) {
									dispatch(topicsActions.markTopicUnread({ topicId, clanId: message.clan_id }));
								}
							}
						}
					}
					if (message.code !== TypeMessage.ChatUpdate && message.code !== TypeMessage.ChatRemove) {
						dispatch(
							channelMetaActions.setChannelLastSentTimestamp({
								channelId: message.channel_id,
								timestamp,
								senderId: message.sender_id,
								clanId: message.clan_id || '0'
							})
						);
					}
					dispatch(listChannelsByUserActions.updateLastSentTime({ channelId: message.channel_id }));
					dispatch(threadsActions.updateLastSentInThread({ channelId: message.channel_id, lastSentTime: timestamp }));
				}
				if (message?.code === TypeMessage.ChatRemove) {
					const replyData = selectDataReferences(store.getState(), message.channel_id);
					if (replyData && replyData.message_ref_id === message.id) {
						dispatch(referencesActions.resetAfterReply(message.channel_id));
					}
					if (message.message_id) {
						dispatch(
							pinMessageActions.removePinMessage({
								pinId: message.message_id,
								channelId: message.channel_id
							})
						);
					}
				}
				if (message?.code === TypeMessage.ChatRemove && message.sender_id !== userId) {
					badgeService.handleMessageDeleted(message, userId as string);
					dispatch(
						notificationActions.remove({
							id: message.id || message.message_id || '',
							category: NotificationCategory.MENTIONS
						})
					);
				}

				const currentUserId = userId || selectCurrentUserId(store.getState());
				const isNewMessage = message.code !== TypeMessage.ChatUpdate && message.code !== TypeMessage.ChatRemove;
				if (isNewMessage && currentUserId && message.sender_id !== currentUserId) {
					let references = message.references;
					if (typeof references === 'string') {
						references = safeJSONParse(references);
					}

					const isReplyToMe =
						Array.isArray(references) &&
						references.some((ref) => {
							if (ref?.message_sender_id) {
								return ref.message_sender_id === currentUserId;
							}
							if (ref?.message_ref_id) {
								const originalMsg = selectMessageByMessageId(store.getState(), message.channel_id, ref.message_ref_id);
								return originalMsg?.sender_id === currentUserId;
							}
							return false;
						});

					if (isReplyToMe) {
						const parsedContent = typeof message.content === 'string' ? safeJSONParse(message.content) : message.content;
						const rawText = parsedContent?.t ?? (typeof message.content === 'string' ? message.content : '');
						const parsedAttachments = message.attachments || parsedContent?.attachments;

						let mentions: ApiMessageMention[] = [];
						if (Array.isArray(message.mentions)) {
							mentions = message.mentions;
						} else if (typeof message.mentions === 'string') {
							mentions = safeJSONParse(message.mentions) || [];
						}

						const mention_ids: string[] = [];
						const position_s: number[] = [];
						const position_e: number[] = [];
						const is_mention_role: boolean[] = [];
						mentions.forEach((m) => {
							const id = m.user_id || m.role_id;
							if (id) {
								mention_ids.push(id);
								is_mention_role.push(!!m.role_id);
								position_s.push(m.s ?? 0);
								position_e.push(m.e ?? 0);
							}
						});

						const notificationId = message.id || message.message_id || Date.now().toString();
						const clanId = isDMStreamMode(mess.mode) ? '0' : normalizeClanId(message.clan_id);
						const channelId = message.channel_id;

						const replyNotification: INotification = {
							id: notificationId,
							clan_id: clanId,
							channel_id: channelId,
							code: NotificationCode.USER_REPLIED,
							category: NotificationCategory.MENTIONS,
							create_time_seconds: message.create_time_seconds || Math.floor(Date.now() / 1000),
							sender_id: message.sender_id,
							subject: `${message.display_name || message.username || 'Ai đó'} đã trả lời bạn`,
							topic_id: message.topic_id || '0',
							channel: {
								channel_id: channelId,
								channel_label: message.channel_label,
								clan_id: clanId
							},
							content: {
								content: rawText,
								message_id: notificationId,
								channel_id: channelId,
								clan_id: clanId,
								sender_id: message.sender_id,
								username: message.username || '',
								display_name: message.display_name || message.username || '',
								avatar: message.avatar || message.clan_avatar || '',
								create_time_seconds: message.create_time_seconds || Math.floor(Date.now() / 1000),
								attachments: parsedAttachments,
								attachment_link: parsedAttachments?.[0]?.url || '',
								attachment_type: parsedAttachments?.[0]?.filetype || '',
								attachment_size: parsedAttachments?.[0]?.size || 0,
								has_more_attachment: (parsedAttachments?.length || 0) > 1,
								mention_ids,
								position_s,
								position_e,
								is_mention_role
							}
						};

						dispatch(
							notificationActions.add({
								data: replyNotification,
								category: NotificationCategory.MENTIONS
							})
						);
					}
				}
			} catch (error) {
				captureSentryError(message, 'onchannelmessage');
			}
		},
		[userId]
	);

	const statusPresenceQueue = useRef<StatusPresenceEvent[]>([]);
	const statusPresenceTimerRef = useRef<NodeJS.Timeout | null>(null);

	const onstatuspresence = useCallback(
		(statusPresence: StatusPresenceEvent) => {
			statusPresenceQueue.current.push(statusPresence);
			if (!statusPresenceTimerRef.current) {
				statusPresenceTimerRef.current = setTimeout(() => {
					const userStatusMap = new Map<string, { online: boolean; is_mobile: boolean; status?: string; user_status?: string }>();

					statusPresenceQueue.current.forEach((event) => {
						event?.joins?.forEach((join) => {
							userStatusMap.set(join.user_id, {
								online: true,
								is_mobile: join.is_mobile
							});
						});
						event?.leaves?.forEach((leave) => {
							userStatusMap.set(leave.user_id, {
								online: false,
								is_mobile: false
							});
						});
					});

					const combinedStatus: Update<IUserProfileActivity, string>[] = Array.from(userStatusMap.entries()).map(([userId, status]) => ({
						id: userId,
						changes: {
							online: status.online,
							is_mobile: status.is_mobile,
							id: userId
						}
					}));

					if (combinedStatus.length) {
						dispatch(statusActions.updateMany(combinedStatus));
					}
					statusPresenceQueue.current = [];
					statusPresenceTimerRef.current = null;
				}, 5000);
			}
		},
		[dispatch]
	);

	useEffect(() => {
		return () => {
			if (statusPresenceTimerRef.current) {
				clearTimeout(statusPresenceTimerRef.current);
				statusPresenceTimerRef.current = null;
			}
		};
	}, []);

	const oncanvasevent = useCallback(
		(canvasEvent: ChannelCanvas) => {
			if (canvasEvent.status === EEventAction.CREATED) {
				dispatch(
					canvasAPIActions.upsertOne({
						channel_id: canvasEvent.channel_id || '0',
						canvas: { ...canvasEvent, creator_id: canvasEvent.editor_id }
					})
				);
			} else {
				dispatch(canvasAPIActions.removeOneCanvas({ channelId: canvasEvent.channel_id || '0', canvasId: canvasEvent.id || '' }));
			}
		},
		[dispatch]
	);

	const onnotification = useCallback(
		async (notification: ApiNotification) => {
			if (notification.topic_id !== '0') {
				dispatch(topicsActions.setChannelTopic({ channelId: notification.channel_id || '0', topicId: notification.topic_id || '0' }));
			}
			const path = window.location.pathname;
			const isFriendPageView = path.includes('/chat/direct/friends');
			const isDirectViewPage = path.includes('/chat/direct/message/');

			const store = await getStoreAsync();
			const state = store.getState() as unknown as RootState;
			const currentChannel = selectCurrentChannel(state);
			const isFocus = !isBackgroundModeActive();
			const isTopicNotification = Boolean(notification.topic_id && notification.topic_id !== '0');
			const isDmNotification =
				isDmOrGroupChannelType(notification?.channel_type) ||
				isDmOrGroupChannelType(notification?.channel?.type) ||
				!isRealClanId(notification?.clan_id);
			const shouldNotify = isTopicNotification
				? !isTopicConversationVisible({
						channelId: notification.channel_id,
						topicId: notification.topic_id,
						currentChannelId: currentChannel?.channel_id,
						currentTopicId: selectCurrentTopicId(state),
						isTopicOpen: selectIsShowCreateTopic(state),
						isClanView: selectClanView(state) && !isDirectViewPage && !isFriendPageView,
						isFocused: isFocus
					})
				: (currentChannel?.channel_id !== notification?.channel_id && !isDmNotification) || isDirectViewPage || isFriendPageView || !isFocus;

			if (shouldNotify) {
				const parsedNotificationContent = safeJSONParse(notification.content?.content);
				const parsedAttachments = parsedNotificationContent?.attachments;

				dispatch(
					notificationActions.add({
						data: {
							...notification,
							id: notification?.id || '',
							content: {
								...notification.content,
								content: parsedNotificationContent?.t,
								attachment_link: parsedAttachments?.[0]?.url || notification.content?.attachment_link || '',
								attachment_type: parsedAttachments?.[0]?.filetype || notification.content?.attachment_type || '',
								attachment_size: parsedAttachments?.[0]?.size || 0,
								attachments: parsedAttachments,
								has_more_attachment: (parsedAttachments?.length || 0) > 1
							}
						},
						category: notification.category as NotificationCategory
					})
				);

				if (
					notification.channel_type !== ChannelType.CHANNEL_TYPE_APP &&
					notification.channel_type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE &&
					(notification.code === NotificationCode.USER_MENTIONED || notification.code === NotificationCode.USER_REPLIED)
				) {
					if (notification?.channel?.type === ChannelType.CHANNEL_TYPE_THREAD) {
						await dispatch(
							channelsActions.addThreadSocket({
								clanId: notification?.clan_id || '0',
								channelId: notification?.channel_id ?? '',
								channel: {
									...notification?.channel,
									id: notification?.channel?.channel_id || notification?.channel_id
								}
							})
						);
					}

					const topicId = isTopicNotification ? (notification.topic_id ?? notification?.channel_id ?? '') : '';
					const checkChannelId = isTopicNotification ? topicId : (notification?.channel_id ?? '');
					const channelMeta = (store.getState() as RootState)?.channelmeta?.entities?.[checkChannelId];
					const msgTime = notification.content?.create_time_seconds ?? 0;
					const isAlreadySeen = channelMeta?.lastSeenTimestamp && msgTime > 0 && msgTime <= channelMeta.lastSeenTimestamp;
					if (!isAlreadySeen) {
						const clanId = isDmNotification ? '0' : normalizeClanId(notification?.clan_id);
						const messageId = notification?.content?.message_id;
						if (isTopicNotification) {
							badgeService.incrementChannelFromNotificationForTopic(clanId, notification?.channel_id ?? '', topicId, messageId);
						} else {
							badgeService.incrementChannelFromNotification(clanId, notification?.channel_id ?? '', messageId);
						}
					}
				}
			}

			if (notification.code === NotificationCode.FRIEND_REQUEST || notification.code === NotificationCode.FRIEND_ACCEPT) {
				dispatch(toastActions.addToast({ message: notification.subject, type: 'info', id: 'ACTION_FRIEND' }));
			}
		},
		[userId]
	);

	const syncPinFromLastPinEvent = useCallback(
		(pin: LastPinMessageEvent) => {
			if (!pin?.channel_id || pin.operation !== 1) return;

			const isDM = isDMStreamMode(pin.mode) || !isRealClanId(pin.clan_id);

			if (isDM) {
				dispatch(directActions.setShowPinBadgeOfDM({ dmId: pin.channel_id, isShow: true }));
			} else {
				dispatch(channelsActions.setShowPinBadgeOfChannel({ clanId: pin.clan_id, channelId: pin.channel_id, isShow: true }));
			}

			dispatch(
				pinMessageActions.addPinMessage({
					channelId: pin.channel_id,
					pinMessage: {
						id: pin.message_id,
						attachment: new TextEncoder().encode(pin.message_attachment),
						avatar: pin.message_sender_avatar,
						channel_id: pin.channel_id,
						content: pin.message_content,
						create_time_seconds:
							'timestamp_seconds' in pin && typeof pin.timestamp_seconds === 'number' && pin.timestamp_seconds > 0
								? pin.timestamp_seconds
								: pin.message_created_time
									? Math.floor(new Date(pin.message_created_time).getTime() / 1000)
									: Math.floor(Date.now() / 1000),
						message_id: pin.message_id,
						username: pin.message_sender_username,
						sender_id: pin.message_sender_id
					}
				})
			);
		},
		[dispatch]
	);

	const onpinmessage = useCallback(
		(pin: LastPinMessageEvent) => {
			syncPinFromLastPinEvent(pin);
		},
		[syncPinFromLastPinEvent]
	);

	const onUnpinMessageEvent = useCallback((unpin_message_event: UnpinMessageEvent) => {
		if (!unpin_message_event?.channel_id) return;
		dispatch(
			pinMessageActions.removePinMessage({
				channelId: unpin_message_event.channel_id,
				pinId: unpin_message_event.message_id
			})
		);
	}, []);

	const oneventnotiuserchannel = useCallback(
		(notiUserChannel: ApiNotificationUserChannel) => {
			dispatch(notificationSettingActions.upsertNotiSetting(notiUserChannel));
		},
		[dispatch]
	);

	const onlastseenupdated = useCallback(async (lastSeenMess: LastSeenMessageEvent) => {
		const MAX_RETRIES = 3;
		const RETRY_DELAY_MS = 2000;

		const handleLastSeenUpdated = async (event: LastSeenMessageEvent, retryCount = 0) => {
			const { clan_id, channel_id, message_id } = event;
			let badge_count = event.badge_count;

			const store = getStore();
			const state = store.getState() as RootState;
			const channelsLoadingStatus = selectLoadingStatus(state);
			const clansLoadingStatus = selectClansLoadingStatus(state);

			if (channelsLoadingStatus === 'loading' || clansLoadingStatus === 'loading') {
				if (retryCount < MAX_RETRIES) {
					setTimeout(() => handleLastSeenUpdated(event, retryCount + 1), RETRY_DELAY_MS);
				}
				return;
			}

			const isDM = isDMStreamMode(event.mode) || !isRealClanId(clan_id);
			if (!isDM) {
				const channel = selectChannelMetaById(state, channel_id);
				badge_count = channel?.count_mess_unread || 0;
				const needsServerSync =
					selectBadgeClanById(state, clan_id) > (channel?.count_mess_unread || 0) && !badgeService.wasResetRecently(channel_id, 5000);
				badgeService.resetChannel({
					clanId: clan_id,
					channelId: channel_id,
					badgeCount: badge_count,
					messageId: message_id
				});
				if (needsServerSync) {
					badgeService.syncClanFromServer(clan_id);
				}
			} else {
				badgeService.resetDm(channel_id, undefined, message_id);
			}
		};

		await handleLastSeenUpdated(lastSeenMess);
	}, []);

	const onuserchannelremoved = useCallback(
		async (user: UserChannelRemovedEvent) => {
			const store = await getStoreAsync();
			const liveChannelId = selectLiveChannelId(store.getState());
			if (liveChannelId && user.channel_id === liveChannelId && userId && user.user_ids?.includes(userId)) {
				dispatch(liveStreamActions.requestStop('accessLost'));
			}
			const channelId = selectCurrentChannelId(store.getState() as unknown as RootState);
			const directId = selectDmGroupCurrentId(store.getState());
			const clanId = selectCurrentClanId(store.getState());
			const currentState = store.getState() as unknown as RootState;
			const currentChannel = selectCurrentChannel(currentState);

			for (let index = 0; index < user?.user_ids.length; index++) {
				const userID = user.user_ids[index];
				if (userID === userId) {
					const directEntities = selectDmMetaEntities(store.getState());
					const channelMetaEntities = selectChannelMetaEntities(store.getState());
					const badgeCount =
						user.badge_counts[index] ||
						directEntities?.[user.channel_id]?.count_mess_unread ||
						channelMetaEntities?.[user.channel_id]?.count_mess_unread ||
						0;

					const isDmOrGroupRemoved = isDmOrGroupChannelType(user.channel_type) || !isRealClanId(user.clan_id);
					if (badgeCount > 0) {
						badgeService.decrementChannel(isDmOrGroupRemoved ? '0' : user.clan_id, user.channel_id, badgeCount);
					}

					if (channelId === user.channel_id) {
						if (user.channel_type === ChannelType.CHANNEL_TYPE_THREAD) {
							const parentChannelId = currentChannel?.parent_id;
							if (parentChannelId) {
								navigate(`/chat/clans/${clanId}/channels/${parentChannelId}`, true);
								return;
							}
						}

						const clanChannels = selectChannelsByClanId(store.getState() as unknown as RootState, clanId as string);
						const fallbackChannelId = clanChannels.find(
							(ch) => !checkIsThread(ch) && ch.id !== user.channel_id && ch.type === ChannelType.CHANNEL_TYPE_CHANNEL
						)?.id;

						if (fallbackChannelId) {
							navigate(`/chat/clans/${clanId}/channels/${fallbackChannelId}`, true);
						} else {
							navigate(`/chat/clans/${clanId}/member-safety`, true);
						}
					}
					if (directId === user.channel_id) {
						if (!channelId) {
							navigate(`/chat/direct/friends`, true);
						}
						dispatch(directActions.setDmGroupCurrentId(null));
					}
					const threadToRemove =
						user.channel_type === ChannelType.CHANNEL_TYPE_THREAD ? selectChannelById(currentState, user.channel_id) : null;

					dispatch(directSlice.actions.removeByDirectID(user.channel_id));
					if (!isDmOrGroupRemoved) {
						dispatch(channelsSlice.actions.removeByChannelID({ channelId: user.channel_id, clanId: user.clan_id || (clanId as string) }));
					}
					// A file forwarded out of this channel must stop loading for this user now, not when the signature expires.
					dispatch(cdnSignatureActions.removeByChannelId(user.channel_id));

					if (user.channel_type === ChannelType.CHANNEL_TYPE_THREAD) {
						if (threadToRemove && threadToRemove.channel_private === ChannelStatusEnum.isPrivate) {
							dispatch(threadsActions.remove(user.channel_id));
							const allChannels = selectAllChannels(currentState);
							const parentChannels = allChannels.filter((ch) => !checkIsThread(ch));
							const removeActions = parentChannels.map((parentChannel) =>
								threadsActions.removeThreadFromCache({
									channelId: parentChannel.channel_id || parentChannel.id,
									threadId: user.channel_id
								})
							);
							removeActions.forEach((action) => dispatch(action));
						}
					}
					dispatch(listChannelsByUserActions.remove(userID));
					dispatch(directMetaActions.remove(user.channel_id));
					dispatch(
						channelsActions.removePreviousChannel({
							clanId: isDmOrGroupRemoved ? '0' : user.clan_id,
							channelId: user.channel_id
						})
					);

					dispatch(listChannelsByUserActions.remove(user.channel_id));
					dispatch(
						userChannelsActions.removeOneCtrlK({
							channelId: user.channel_id
						})
					);

					const isVoiceJoined = selectVoiceInfo(store.getState());
					if (isVoiceJoined?.channelId === user.channel_id) {
						//Leave Room If It's been deleted
						dispatch(voiceActions.resetVoiceControl());
					}
				} else {
					if (user.channel_type === ChannelType.CHANNEL_TYPE_GROUP) {
						dispatch(directActions.removeGroupMember({ userId: userID, currentUserId: userId as string, channelId: user.channel_id }));
					}
				}
				dispatch(channelMembers.actions.remove({ userId: userID, channelId: user.channel_id }));
				dispatch(
					userChannelsActions.removeUserChannel({
						channelId: user.channel_id,
						userRemoves: [userID]
					})
				);
			}
			dispatch(userChannelsActions.markAccessChanged(user.channel_id));
		},
		[userId, isMobile]
	);
	const onuserclanremoved = useCallback(
		async (user: UserClanRemovedEvent) => {
			if (!user?.user_ids) return;
			const store = await getStoreAsync();
			if (
				selectIsLiveActive(store.getState()) &&
				user.clan_id === selectLiveInfo(store.getState()).clanId &&
				Boolean(userId) &&
				user.user_ids.includes(userId as string)
			) {
				dispatch(liveStreamActions.requestStop('accessLost'));
			}
			const channels = selectChannelsByClanId(store.getState() as unknown as RootState, user.clan_id as string);
			const clanId = selectCurrentClanId(store.getState());
			const currentVoice = selectVoiceInfo(store.getState());
			const currentStream = selectCurrentStreamInfo(store.getState());
			user?.user_ids.forEach((id: string) => {
				dispatch(voiceActions.removeFromClanInvoice({ id, clanId: user.clan_id }));
				if (id === userId) {
					dispatch(emojiSuggestionActions.invalidateCache());
					dispatch(stickerSettingActions.invalidateCache());

					if (clanId === user.clan_id) {
						navigate(`/chat/direct/friends`);
					}
					if (user.clan_id === currentVoice?.clanId) {
						dispatch(voiceActions.resetVoiceControl());
						if (document.pictureInPictureElement) {
							document.exitPictureInPicture();
						}
					}
					if (user.clan_id === currentStream?.clanId) {
						dispatch(videoStreamActions.resetPlayback());
					}
					dispatch(clansSlice.actions.removeByClanID(user.clan_id));
					channels.forEach((channel) => dispatch(cdnSignatureActions.removeByChannelId(channel.id)));
					dispatch(listChannelsByUserActions.remove(id));
					dispatch(topicsActions.removeClanTopics(user?.clan_id));
					dispatch(channelsActions.removeByClanId(user.clan_id));
					dispatch(messagesActions.clearChannelMessages({ clanId: user.clan_id, channelIds: channels.map((channel) => channel.id) }));
					dispatch(galleryActions.clearGalleryChannel({ channelIds: channels.map((channel) => channel.id) }));
					const isVoiceJoined = selectVoiceInfo(store.getState());
					if (isVoiceJoined?.channelId === user.clan_id) {
						//Leave Room If It's been deleted
						dispatch(voiceActions.resetVoiceControl());
					}
				}
				dispatch(
					channelMembersActions.removeUserByUserIdAndClan({
						userId: id,
						channelIds: channels.map((item) => item.id),
						clanId: user.clan_id
					})
				);
				dispatch(usersClanActions.remove({ userId: id, clanId: user.clan_id }));
				dispatch(rolesClanActions.updateRemoveUserRole({ userId: id, clanId: user.clan_id }));
			});
			if (user.clan_id) {
				dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: user.clan_id, userIds: user.user_ids }));
			}
		},
		[userId, isMobile]
	);

	const onuserchanneladded = useCallback(
		async (userAdds: UserChannelAddedEvent) => {
			if (!userAdds?.channel_desc) return;
			const { channel_desc, users, clan_id, create_time_second, caller } = userAdds;

			const store = await getStoreAsync();
			const clanId = selectCurrentClanId(store.getState());
			const currentClanId = selectCurrentClanId(store.getState());

			const userIds = users.map((u) => u.user_id);
			const user = users?.find((user) => user.user_id === userId);
			if (user) {
				clanEventsRefresher.schedule(channel_desc.clan_id || clan_id || '');
				if (
					channel_desc.type === ChannelType.CHANNEL_TYPE_CHANNEL ||
					channel_desc.type === ChannelType.CHANNEL_TYPE_THREAD ||
					channel_desc.type === ChannelType.CHANNEL_TYPE_APP ||
					channel_desc.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE
				) {
					const channel = { ...channel_desc, id: channel_desc.channel_id as string };
					dispatch(channelsActions.add({ clanId: channel_desc.clan_id as string, channel: { ...channel, active: 1 } }));
					dispatch(listChannelsByUserActions.add(channel));

					dispatch(
						channelSettingActions.addChannelFromSocket({
							id: channel_desc.channel_id,
							channel_id: channel_desc.channel_id,
							channel_label: channel_desc.channel_label,
							parent_id: channel_desc.parent_id,
							clan_id: channel_desc.clan_id,
							channel_private: channel_desc.channel_private,
							channel_type: channel_desc.type,
							creator_id: caller?.user_id || ''
						})
					);

					if (channel_desc.type === ChannelType.CHANNEL_TYPE_THREAD) {
						dispatch(
							channelMetaActions.updateBulkChannelMetadata({
								data: [
									{
										id: channel.id,
										lastSentTimestamp: channel.last_sent_message?.timestamp_seconds || Date.now() / 1000,
										clanId: channel.clan_id ?? '',
										isMute: false,
										senderId: '',
										lastSeenTimestamp: Date.now() / 1000 - 1000
									}
								],
								clanId: channel.clan_id ?? ''
							})
						);
						if (channel_desc.channel_private === ChannelStatusEnum.isPrivate) {
							const thread: ThreadsEntity = {
								id: channel.id,
								channel_id: channel_desc.channel_id,
								active: ThreadStatus.joined,
								channel_label: channel_desc.channel_label,
								clan_id: channel_desc.clan_id || (clanId as string),
								parent_id: channel_desc.parent_id,
								channel_private: channel_desc.channel_private,
								creator_id: caller?.user_id || '',
								last_sent_message: {
									timestamp_seconds: userAdds.create_time_second || Date.now() / 1000
								},
								type: channel_desc.type
							};
							dispatch(
								threadsActions.addThreadToCached({
									channelId: channel.parent_id || '',
									thread
								})
							);
						}
					}

					if (channel_desc.parent_id) {
						dispatch(
							threadsActions.updateActiveCodeThread({
								channelId: channel_desc.channel_id || '0',
								activeCode: ThreadStatus.joined
							})
						);
					}
				}
			}

			if (isDmOrGroupChannelType(channel_desc.type)) {
				dispatch(
					directActions.addGroupUserWS({
						channel_desc: { ...channel_desc, create_time_seconds: create_time_second },
						users,
						myId: userId || ''
					})
				);
				dispatch(
					channelMembersActions.addNewMember({
						channel_id: channel_desc.channel_id as string,
						user_ids: userIds,
						addedByUserId: caller?.user_id
					})
				);
				if (user) {
					dispatch(
						channelsActions.joinChat({
							clanId: '0',
							channelId: channel_desc.channel_id as string,
							channelType: channel_desc.type,
							isPublic: false
						})
					);
				}
			}

			if (!isDmOrGroupChannelType(channel_desc.type) && isRealClanId(clan_id) && currentClanId === clan_id) {
				// Only members the roster lacks: an entry replaces the roster's whole user, and the event carries just the id
				// when the server has no cached profile, which blanked the member's name everywhere until the next fetch.
				const roster = selectEntitesUserClans(store.getState() as unknown as RootState);
				const members = users
					.filter((user) => user?.user_id && !roster[user.user_id] && (user.username || user.display_name))
					.map((user) => ({
						id: user.user_id,
						user: {
							id: user.user_id,
							avatar_url: user.avatar,
							display_name: user.display_name,
							metadata: user.custom_status,
							username: user.username,
							create_time: new Date(user.create_time_second * 1000).toISOString(),
							online: user.online
						}
					}));

				dispatch(usersClanActions.upsertMany({ users: members, clanId: clan_id }));

				dispatch(
					channelMembersActions.addNewMember({
						channel_id: channel_desc.channel_id as string,
						user_ids: userIds,
						addedByUserId: caller?.user_id
					})
				);
			}
			if (userAdds.status !== ADD_ROLE_CHANNEL_STATUS) {
				dispatch(userChannelsActions.addUserChannel({ channelId: channel_desc.channel_id as string, userAdds: userIds }));
			}
			dispatch(userChannelsActions.markAccessChanged(channel_desc.channel_id as string));
		},
		[userId, dispatch, clanEventsRefresher]
	);

	const onuserclanadded = useCallback(
		async (userJoinClan: AddClanUserEvent) => {
			const store = await getStoreAsync();

			if (userJoinClan?.user?.user_id === userId && !selectClansEntities(store.getState() as unknown as RootState)[userJoinClan.clan_id]) {
				dispatch(clansActions.fetchClans({ noCache: true }));
			}

			const clanMemberStore = selectClanMemberByClanId(store.getState() as unknown as RootState, userJoinClan.clan_id);

			if (userJoinClan?.user && clanMemberStore) {
				const accountCreateTime = new Date(userJoinClan?.user?.create_time_second * 1000).toISOString();
				const joinTime = Date.now() / 1000;
				dispatch(
					usersClanActions.add({
						user: {
							...userJoinClan,
							id: userJoinClan.user.user_id,
							user: {
								...userJoinClan.user,
								avatar_url: userJoinClan.user.avatar,
								id: userJoinClan.user.user_id,
								display_name: userJoinClan.user.display_name,
								metadata: userJoinClan.user.custom_status,
								username: userJoinClan.user.username,
								create_time: accountCreateTime,
								create_time_seconds: userJoinClan?.user?.create_time_second,
								join_time_seconds: joinTime
							}
						},
						clanId: userJoinClan.clan_id
					} as any)
				);
				const joinedUserId = userJoinClan.user.user_id;
				const joinedUserIsPro = Boolean(
					(userJoinClan.user as { pro_plan?: boolean }).pro_plan || selectIsProUser(store.getState() as unknown as RootState, joinedUserId)
				);
				if (joinedUserId && joinedUserIsPro) {
					dispatch(decorationsActions.fetchUserDecorations([joinedUserId]));
				}
			}
		},
		[userId]
	);

	const onremovefriend = useCallback(
		(removeFriend: RemoveFriend) => {
			dispatch(friendsActions.remove(removeFriend.user_id));
		},
		[dispatch]
	);

	const onstickercreated = useCallback(
		(stickerCreated: StickerCreateEvent) => {
			dispatch(
				stickerSettingActions.add({
					category: stickerCreated.category,
					clan_id: stickerCreated.clan_id,
					creator_id: stickerCreated.creator_id,
					id: stickerCreated.sticker_id,
					shortname: stickerCreated.shortname,
					source: stickerCreated.source,
					logo: stickerCreated.logo,
					clan_name: stickerCreated.clan_name
				})
			);
		},
		[dispatch, userId]
	);

	const oneventemoji = useCallback(
		async (eventEmoji: EventEmoji) => {
			if (eventEmoji.action === EEventAction.CREATED) {
				const newEmoji: ApiClanEmoji = {
					category: eventEmoji.clan_name,
					clan_id: eventEmoji.clan_id,
					creator_id: eventEmoji.user_id,
					id: eventEmoji.id,
					shortname: eventEmoji.short_name,
					src: eventEmoji.user_id === userId || !eventEmoji.is_for_sale ? eventEmoji.source : undefined,
					logo: eventEmoji.logo,
					clan_name: eventEmoji.clan_name
				};

				dispatch(emojiSuggestionActions.add(newEmoji));
			} else if (eventEmoji.action === EEventAction.UPDATE) {
				dispatch(
					emojiSuggestionActions.update({
						id: eventEmoji.id,
						changes: {
							shortname: eventEmoji.short_name
						}
					})
				);
			} else if (eventEmoji.action === EEventAction.DELETE) {
				dispatch(emojiSuggestionActions.remove(eventEmoji.id));
			}
		},
		[dispatch, userId]
	);

	const onstickerdeleted = useCallback(
		(stickerDeleted: StickerDeleteEvent) => {
			dispatch(stickerSettingActions.remove(stickerDeleted.sticker_id));
		},
		[userId, dispatch]
	);

	const onstickerupdated = useCallback(
		(stickerUpdated: StickerUpdateEvent) => {
			dispatch(
				stickerSettingActions.update({
					id: stickerUpdated.sticker_id,
					changes: {
						shortname: stickerUpdated.shortname
					}
				})
			);
		},
		[userId, dispatch]
	);

	const onclanprofileupdated = useCallback(
		(ClanProfileUpdates: ClanProfileUpdatedEvent) => {
			dispatch(
				usersClanActions.updateUserChannel({
					userId: ClanProfileUpdates.user_id,
					clanId: ClanProfileUpdates.clan_id,
					clanNick: ClanProfileUpdates.clan_nick,
					clanAvt: ClanProfileUpdates.clan_avatar
				})
			);
			dispatch(
				messagesActions.updateUserMessage({
					userId: ClanProfileUpdates.user_id,
					clanId: ClanProfileUpdates.clan_id,
					clanNick: ClanProfileUpdates.clan_nick,
					clanAvt: ClanProfileUpdates.clan_avatar
				})
			);
			dispatch(
				usersClanActions.updateUserClan({
					userId: ClanProfileUpdates.user_id,
					clanNick: ClanProfileUpdates.clan_nick,
					clanAvt: ClanProfileUpdates.clan_avatar,
					clanId: ClanProfileUpdates.clan_id
				})
			);
		},
		[dispatch]
	);

	const oncustomstatus = useCallback(
		(statusEvent: CustomStatusEvent) => {
			if (!statusEvent || !statusEvent.user_id) {
				return;
			}

			dispatch(
				channelMembersActions.setCustomStatusUser({
					userId: statusEvent.user_id,
					status: statusEvent.status,
					time_reset: statusEvent.time_reset,
					no_clear: statusEvent.no_clear
				})
			);

			dispatch(
				statusActions.updateMany([
					{
						id: statusEvent.user_id,
						changes: {
							user_status: statusEvent.status
						}
					}
				])
			);

			dispatch(
				usersClanActions.updateUserStatus({
					userId: statusEvent.user_id,
					user_status: statusEvent.status
				})
			);

			if (statusEvent.user_id === userId) {
				dispatch(accountActions.setCustomStatus(statusEvent.status));
			}
		},
		[dispatch, userId]
	);

	const ontokensent = useCallback(
		(tokenEvent: ApiTokenSentEvent) => {
			dispatch(giveCoffeeActions.handleSocketToken({ currentUserId: userId as string, tokenEvent }));
			const isReceiverGiveCoffee = tokenEvent.receiver_id === userId;
			const isSenderGiveCoffee = tokenEvent.sender_id === userId;

			if (tokenEvent.extra_attribute) {
				try {
					const parsedExtraAttribute: unknown = JSON.parse(tokenEvent.extra_attribute);
					if (parsedExtraAttribute && typeof parsedExtraAttribute === 'object') {
						const extraAttribute = parsedExtraAttribute as { item_id?: string; item_type?: number | string; source?: string };
						const itemId = extraAttribute.item_id;
						const itemType = Number(extraAttribute.item_type);

						if (itemId && itemType === USER_PRO_PLAN_ITEM_TYPE && isSenderGiveCoffee && itemId === userId) {
							dispatch(accountActions.setUserProPlan(true));
						} else if (itemId && itemType === CLAN_PRO_PLAN_ITEM_TYPE && isSenderGiveCoffee) {
							dispatch(clansActions.setClanProPlan({ clanId: itemId, proPlan: true }));
							dispatch(clanBadgesActions.fetchClanBadges([itemId]));
						} else if (itemId && extraAttribute.source && itemType === ITEM_TYPE.EMOJI) {
							dispatch(
								emojiSuggestionActions.update({
									id: itemId,
									changes: {
										src: extraAttribute.source
									}
								})
							);
							dispatch(emojiRecentActions.removePendingUnlock({ emojiId: itemId }));
						} else if (itemId && extraAttribute.source && itemType === ITEM_TYPE.STICKER) {
							dispatch(
								stickerSettingActions.update({
									id: itemId,
									changes: {
										source: extraAttribute.source
									}
								})
							);
							dispatch(emojiRecentActions.removePendingUnlock({ emojiId: itemId }));
						}
					}
				} catch (error) {
					console.error('Error parsing extra attribute', error);
				}
			}
			if (tokenEvent.amount) {
				const updateAmount = mmnRef.current?.scaleAmountToDecimals(tokenEvent.amount) || '0';
				dispatch(
					walletActions.updateWalletByAction((currentValue) => {
						if (isReceiverGiveCoffee) {
							return addBigInt(currentValue, updateAmount);
						} else if (isSenderGiveCoffee) {
							return subBigInt(currentValue, updateAmount);
						}
						return currentValue;
					})
				);
			}
			if (isReceiverGiveCoffee) {
				const joinSoundElement = document.createElement('audio');
				joinSoundElement.src = '/assets/audio/bankSound.mp3';
				joinSoundElement.preload = 'auto';
				joinSoundElement.style.display = 'none';
				const cleanupBank = () => {
					joinSoundElement.removeEventListener('ended', cleanupBank);
					joinSoundElement.removeEventListener('error', cleanupBank);
					if (document.body.contains(joinSoundElement)) {
						document.body.removeChild(joinSoundElement);
					}
					joinSoundElement.src = '';
				};
				joinSoundElement.addEventListener('ended', cleanupBank);
				joinSoundElement.addEventListener('error', cleanupBank);
				document.body.appendChild(joinSoundElement);
				joinSoundElement.play().catch((err) => {
					console.warn('Failed to play bank sound:', err?.message || err);
					cleanupBank();
				});
			}
		},
		[dispatch, userId]
	);

	const onmessagebuttonclicked = useCallback((event: MessageButtonClicked) => {}, []); // eslint-disable-line @typescript-eslint/no-empty-function

	const onerror = useCallback(
		(event: unknown) => {
			dispatch(toastActions.addToast({ message: 'Socket connection failed', type: 'error', id: 'SOCKET_CONNECTION_ERROR' }));
		},
		[dispatch]
	);

	const onmessagetyping = useCallback(
		(e: MessageTypingEvent) => {
			const state = getStore().getState();
			const currentUserId = selectCurrentUserId(state);
			if (e.sender_id === currentUserId) return;

			const isTopicTyping = Boolean(e?.topic_id && e?.topic_id !== '0');
			const channelId = isTopicTyping ? e.topic_id! : e.channel_id;
			const currentClanId = selectCurrentClanId(state);
			const isDM = !isRealClanId(currentClanId);

			if (!isDM) {
				const currentChannelId = selectCurrentChannelId(state as unknown as RootState);
				const currentTopicId = selectCurrentTopicId(state as unknown as RootState);
				const isShowCreateTopic = selectIsShowCreateTopic(state as unknown as RootState);
				const isFocusTopicBox = selectClickedOnTopicStatus(state as unknown as RootState);

				if (isTopicTyping) {
					if (!isShowCreateTopic || !currentTopicId || channelId !== currentTopicId) return;
					if (e.channel_id !== currentChannelId) return;
				} else {
					if (isFocusTopicBox && currentTopicId) return;
					if (channelId !== currentChannelId) return;
				}
			}

			typingUsersService.addTypingUser(channelId, e.sender_id, e.sender_display_name || e.sender_username);
		},
		[isMobile]
	);

	const onmessagereaction = useCallback(
		async (e: ApiMessageReaction) => {
			if (e.sender_id === userId) {
				dispatch(emojiRecentActions.setLastEmojiRecent({ emoji_recents_id: e.emoji_recent_id, emoji_id: e.emoji_id }));
				dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_recents_id: e.emoji_recent_id, emoji_id: e.emoji_id }));
			}
			const reactionEntity = mapReactionToEntity(e);
			const store = await getStoreAsync();
			const isShowCreateTopic = selectIsShowCreateTopic(store.getState());
			const currenTopicId = selectCurrentTopicId(store.getState());
			if (reactionEntity.topic_id && reactionEntity.topic_id !== '0' && isShowCreateTopic && currenTopicId) {
				reactionEntity.channel_id = reactionEntity.topic_id ?? '';
			}

			dispatch(messagesActions.updateMessageReactions(reactionEntity));
		},
		[userId]
	);

	const onchannelcreated = useCallback(async (channelCreated: ChannelCreatedEvent) => {
		if (channelCreated.parent_id && channelCreated.parent_id !== '0' && channelCreated.channel_private !== ChannelStatusEnum.isPrivate) {
			const newThread: ThreadsEntity = {
				...channelCreated,
				id: channelCreated.channel_id,
				type: channelCreated.channel_type,
				last_sent_message: {
					sender_id: channelCreated.creator_id,
					timestamp_seconds: Date.now() / 1000
				},
				active: channelCreated.creator_id === userId ? ThreadStatus.joined : ThreadStatus.other
			};
			dispatch(
				threadsActions.addThreadToCached({
					channelId: channelCreated.parent_id,
					thread: newThread
				})
			);
		}

		if (channelCreated.creator_id === userId) {
			if (channelCreated.parent_id) {
				if (channelCreated.channel_private === ChannelStatusEnum.isPrivate) {
					const privateThread: ThreadsEntity = {
						...channelCreated,
						id: channelCreated.channel_id,
						type: channelCreated.channel_type,
						last_sent_message: {
							sender_id: channelCreated.creator_id,
							timestamp_seconds: Date.now() / 1000
						},
						active: ThreadStatus.joined
					};
					dispatch(
						threadsActions.addThreadToCached({
							channelId: channelCreated.parent_id,
							thread: privateThread
						})
					);
				}
			}
		}
		if (
			channelCreated &&
			!isDmOrGroupChannelType(channelCreated.channel_type) &&
			isRealClanId(channelCreated.clan_id) &&
			channelCreated.channel_private === 0 &&
			(channelCreated.parent_id === '' || channelCreated.parent_id === '0')
		) {
			const store = await getStoreAsync();
			const category = channelCreated.category_id ? selectCategoryById(store.getState(), channelCreated.category_id) : null;
			const channelWithCategoryName = {
				...channelCreated,
				category_name: category?.category_name || ''
			};
			dispatch(channelsActions.createChannelSocket(channelWithCategoryName));
			dispatch(
				listChannelsByUserActions.addOneChannel({ id: channelCreated.channel_id, type: channelCreated.channel_type, ...channelCreated })
			);
			const now = Math.floor(Date.now() / 1000);
			const extendChannelCreated = {
				...channelCreated,
				last_seen_message: { timestamp_seconds: 0 },
				last_sent_message: { timestamp_seconds: now }
			};

			dispatch(
				channelMetaActions.updateBulkChannelMetadata({
					data: [
						{
							id: extendChannelCreated.channel_id,
							lastSeenTimestamp: extendChannelCreated.last_seen_message.timestamp_seconds,
							lastSentTimestamp: extendChannelCreated.last_sent_message.timestamp_seconds,
							clanId: extendChannelCreated.clan_id ?? '',
							isMute: false,
							senderId: ''
						}
					],
					clanId: extendChannelCreated.clan_id ?? ''
				})
			);
		} else if (channelCreated.creator_id === userId) {
			if (!isDmOrGroupChannelType(channelCreated.channel_type)) {
				dispatch(
					listChannelsByUserActions.addOneChannel({
						id: channelCreated.channel_id,
						type: channelCreated.channel_type,
						...channelCreated
					})
				);
			}
		}

		if (!isDmOrGroupChannelType(channelCreated.channel_type)) {
			dispatch(
				channelSettingActions.addChannelFromSocket({
					id: channelCreated.channel_id,
					channel_id: channelCreated.channel_id,
					channel_label: channelCreated.channel_label,
					parent_id: channelCreated.parent_id,
					category_id: channelCreated.category_id,
					clan_id: channelCreated.clan_id,
					channel_private: channelCreated.channel_private,
					channel_type: channelCreated.channel_type,
					creator_id: channelCreated.creator_id,
					app_id: channelCreated.app_id
				})
			);
		}

		if (channelCreated.channel_type === ChannelType.CHANNEL_TYPE_DM) {
			dispatch(
				directActions.upsertOne({
					id: channelCreated.channel_id,
					channel_label: channelCreated.channel_label,
					type: channelCreated.channel_type,
					active: 1
				})
			);
			if (channelCreated.creator_id !== userId) {
				dispatch(directActions.followReopenedDirectMessage({ channelId: channelCreated.channel_id }));
			}
		}
	}, []);
	const oncategoryevent = useCallback(async (categoryEvent: CategoryEvent) => {
		if (categoryEvent.status === EEventAction.CREATED) {
			dispatch(
				categoriesActions.insertOne({
					clanId: categoryEvent.clan_id as string,
					category: {
						id: categoryEvent.id,
						category_id: categoryEvent.id,
						category_name: categoryEvent.category_name,
						clan_id: categoryEvent.clan_id,
						creator_id: categoryEvent.creator_id
					}
				})
			);
		} else if (categoryEvent.status === EEventAction.DELETE) {
			const store = await getStoreAsync();
			const currentChannelId = selectCurrentChannelId(store.getState() as unknown as RootState);
			const clanId = selectCurrentClanId(store.getState());

			if (categoryEvent) {
				const currentChannel = currentChannelId ? selectChannelById(store.getState(), currentChannelId) : null;
				const isUserInCategoryChannel = currentChannel && currentChannel.category_id === categoryEvent.id;
				const allChannels = selectAllChannels(store.getState());

				const channelsInCategory = allChannels.filter((ch) => ch.category_id === categoryEvent.id);

				if (isUserInCategoryChannel) {
					if (!clanId) {
						navigate(`/chat/direct/friends`);
						return;
					}

					const fallbackChannelId = allChannels.find(
						(ch) => ch.category_id !== categoryEvent.id && !checkIsThread(ch) && ch.type === ChannelType.CHANNEL_TYPE_CHANNEL
					)?.id;

					if (fallbackChannelId) {
						navigate(`/chat/clans/${clanId}/channels/${fallbackChannelId}`);
					} else {
						navigate(`/chat/clans/${clanId}/member-safety`);
					}
				}

				if (channelsInCategory.length > 0) {
					dispatch(
						channelsActions.bulkDeleteChannelSocket({
							channels: channelsInCategory,
							clanId: clanId as string
						})
					);
				}

				dispatch(categoriesActions.deleteOne({ clanId: categoryEvent.clan_id, categoryId: categoryEvent.id }));
			}
		} else {
			const request: ApiUpdateCategoryDescRequest = {
				category_id: categoryEvent.id || '',
				category_name: categoryEvent.category_name,
				clan_id: categoryEvent.clan_id
			};
			dispatch(
				categoriesActions.updateOne({
					clanId: categoryEvent.clan_id,
					category: {
						id: categoryEvent.id as string,
						...request
					}
				})
			);
		}
	}, []);

	const onclandeleted = useCallback(
		(clanDelete: ClanDeletedEvent) => {
			if (!isRealClanId(clanDelete?.clan_id)) return;
			dispatch(inviteActions.removeByClanId(clanDelete.clan_id));
			const store = getStore();
			const currentClanId = selectCurrentClanId(store.getState());
			dispatch(listChannelsByUserActions.removeByClanId({ clanId: clanDelete.clan_id }));
			dispatch(stickerSettingActions.removeStickersByClanId(clanDelete.clan_id));
			dispatch(emojiSuggestionActions.invalidateCache());
			dispatch(stickerSettingActions.invalidateCache());
			const channelIds = selectChannelsByClanId(store.getState() as unknown as RootState, clanDelete.clan_id).map((channel) => channel.id);
			dispatch(channelsActions.removeByClanId(clanDelete.clan_id));
			dispatch(messagesActions.clearChannelMessages({ clanId: clanDelete.clan_id, channelIds }));
			dispatch(galleryActions.clearGalleryChannel({ channelIds }));
			dispatch(topicsActions.removeClanTopics(clanDelete?.clan_id));
			dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: clanDelete.clan_id, badges: [] }));
			if (clanDelete.deletor !== userId && currentClanId === clanDelete.clan_id) {
				navigate(`/chat/direct/friends`);
				dispatch(clansSlice.actions.removeByClanID(clanDelete.clan_id));
			}
		},
		[userId, isMobile]
	);

	const onchanneldeleted = useCallback(
		async (channelDeleted: ChannelDeletedEvent) => {
			const store = await getStoreAsync();
			const currentChannelId = selectCurrentChannelId(store.getState() as unknown as RootState);
			const clanId = selectCurrentClanId(store.getState());

			dispatch(voiceActions.removeInVoiceInChannel(channelDeleted?.channel_id));
			dispatch(
				threadsActions.setIsShowCreateThread({
					channelId: channelDeleted.channel_id as string,
					isShowCreateThread: false
				})
			);
			dispatch(
				channelsActions.removeChannelApp({
					clanId: channelDeleted.clan_id,
					channelId: channelDeleted.channel_id
				})
			);

			if (channelDeleted?.parent_id) {
				dispatch(
					threadsActions.setIsShowCreateThread({
						channelId: channelDeleted.parent_id as string,
						isShowCreateThread: false
					})
				);
			}

			const isVoiceJoined = selectVoiceInfo(store.getState());
			if (channelDeleted?.channel_id === isVoiceJoined?.channelId) {
				dispatch(voiceActions.resetVoiceControl());
			}
			const liveChannelId = selectLiveChannelId(store.getState());
			if (liveChannelId && channelDeleted?.channel_id === liveChannelId) {
				dispatch(liveStreamActions.requestStop('accessLost'));
			}

			if (channelDeleted.channel_id !== '0') {
				dispatch(channelSettingActions.removeChannelFromSocket(channelDeleted.channel_id));
			}
			dispatch(messagesActions.clearChannelMessages({ channelIds: [channelDeleted.channel_id] }));
			dispatch(galleryActions.clearGalleryChannel({ channelIds: [channelDeleted.channel_id] }));

			if (channelDeleted?.deletor === userId) {
				dispatch(channelsActions.deleteChannelSocket(channelDeleted));
				dispatch(listChannelsByUserActions.remove(channelDeleted.channel_id));
				dispatch(updateClanBadgeRender({ channelId: channelDeleted.channel_id, clanId: channelDeleted.clan_id }));
				dispatch(threadsActions.remove(channelDeleted.channel_id));
				dispatch(channelsActions.removeChannelApp({ channelId: channelDeleted.channel_id, clanId: channelDeleted.clan_id }));

				return;
			}
			if (channelDeleted) {
				const currentChannel = currentChannelId ? selectChannelById(store.getState(), currentChannelId) : null;
				const isUserInDeletedChannel = channelDeleted.channel_id === currentChannelId;
				const isUserInChildThread = currentChannel && checkIsThread(currentChannel) && currentChannel.parent_id === channelDeleted.channel_id;

				if (isUserInDeletedChannel || isUserInChildThread) {
					if (!isRealClanId(clanId)) {
						navigate(`/chat/direct/friends`);
						return;
					}

					const allChannels = selectAllChannels(store.getState());
					const fallbackChannelId = allChannels.find((ch) => ch.id !== channelDeleted.channel_id && !checkIsThread(ch))?.id;

					if (fallbackChannelId) {
						navigate(`/chat/clans/${clanId}/channels/${fallbackChannelId}`);
					} else {
						navigate(`/chat/clans/${clanId}/member-safety`);
					}
				}
				dispatch(channelsActions.deleteChannelSocket(channelDeleted));
				dispatch(listChannelsByUserActions.remove(channelDeleted.channel_id));
				dispatch(updateClanBadgeRender({ channelId: channelDeleted.channel_id, clanId: channelDeleted.clan_id }));
				dispatch(channelsActions.removeChannelApp({ channelId: channelDeleted.channel_id, clanId: channelDeleted.clan_id }));
				dispatch(channelMetaActions.deleteChannelMeta({ channelId: channelDeleted.channel_id }));

				dispatch(
					threadsActions.removeThreadFromCache({
						channelId: channelDeleted?.parent_id || '',
						threadId: channelDeleted.channel_id
					})
				);
			}
		},
		[userId, isMobile]
	);

	const onuserprofileupdate = useCallback(
		(userUpdated: UserProfileUpdatedEvent) => {
			if (userUpdated.user_id === userId) {
				const rootState = getStore().getState() as unknown as RootState;
				const currentEncryptKey = selectAllAccount(rootState)?.encrypt_private_key;
				const accountPatch = buildOwnProfileAccountPatch(userUpdated, currentEncryptKey);
				if (accountPatch) {
					dispatch(accountActions.setUpdateAccount(accountPatch));
				}
			} else {
				if (userUpdated.channel_id) {
					dispatch(
						directActions.updateMemberDMGroup({
							dmId: userUpdated.channel_id,
							user_id: userUpdated.user_id,
							avatar: userUpdated.avatar,
							display_name: userUpdated.display_name,
							about_me: userUpdated.about_me
						})
					);
				}
				dispatch(usersClanActions.updateUserProfileAcrossClans(buildPeerClanProfileUpdate(userUpdated)));
				dispatch(
					directActions.updateMemberDMGroup({
						dmId: userUpdated.channel_id,
						user_id: userUpdated.user_id,
						avatar: userUpdated.avatar,
						display_name: userUpdated.display_name,
						about_me: userUpdated.about_me
					})
				);
			}
		},
		[dispatch, userId]
	);

	const onuserdecorationupdated = useCallback(
		(event: UserDecorationUpdatedEvent) => {
			if (!event?.user_id || typeof event.frame !== 'number') {
				return;
			}
			dispatch(
				decorationsActions.receiveDecorationUpdated({
					userId: event.user_id,
					frame: event.frame,
					pro_plan: event.pro_plan,
					show_pro_badge: event.show_pro_badge,
					clan_badge: event.clan_badge,
					profile_clan_badges: event.profile_clan_badges
				})
			);
			if (event.clan_badge?.clan_id && event.clan_badge.clan_id !== '0' && event.clan_badge.badge_id && event.clan_badge.badge_id !== '0') {
				dispatch(clanBadgesActions.fetchClanBadges([event.clan_badge.clan_id]));
			}
		},
		[dispatch]
	);

	const onclanbadgesupdated = useCallback(
		(event: ClanBadgesUpdatedEvent) => {
			if (!event?.clan_id || event.clan_id === '0') {
				return;
			}
			dispatch(
				clanBadgesActions.receiveClanBadgesUpdated({
					clanId: event.clan_id,
					badges: event.badges ?? []
				})
			);
		},
		[dispatch]
	);

	const ondeleteaccount = useCallback(
		(deleteAccountEvent: DeleteAccountEvent) => {
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
		},
		[dispatch, userId]
	);

	const onchannelupdated = useCallback(
		async (channelUpdated: ChannelUpdatedEvent) => {
			channelUpdated.channel_private = channelUpdated.channel_private ? 1 : 0;
			if (!channelUpdated) return;
			const { active: _active, ...channelPayload } = channelUpdated;
			const store = await getStoreAsync();
			const currentChannelId = selectCurrentChannelId(store.getState() as unknown as RootState);
			const channelExist = selectChannelByIdAndClanId(
				store.getState() as unknown as RootState,
				channelUpdated.clan_id as string,
				channelUpdated.channel_id
			);

			if (isDmOrGroupChannelType(channelUpdated.channel_type) || !isRealClanId(channelUpdated.clan_id)) {
				if (channelUpdated?.e2ee && channelUpdated.creator_id !== userId) {
					dispatch(e2eeActions.setOpenModalE2ee(true));
				}
				if (channelUpdated.channel_label === '') {
					return dispatch(directActions.updateE2EE({ ...channelUpdated, clan_id: '0', currentUserId: userId }));
				}
				return dispatch(directActions.updateOne({ ...channelUpdated, clan_id: '0', currentUserId: userId }));
			}

			if (!isDmOrGroupChannelType(channelUpdated.channel_type)) {
				dispatch(
					channelSettingActions.updateChannelFromSocket({
						id: channelUpdated.channel_id,
						channel_id: channelUpdated.channel_id,
						channel_label: channelUpdated.channel_label,
						parent_id: channelUpdated.parent_id,
						category_id: channelUpdated.category_id,
						clan_id: channelUpdated.clan_id,
						channel_private: channelUpdated.channel_private,
						channel_type: channelUpdated.channel_type,
						creator_id: channelUpdated.creator_id,
						app_id: channelUpdated.app_id
					})
				);
			}
			if (channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_THREAD && channelUpdated.parent_id) {
				dispatch(
					threadsActions.updateThreadFromSocket({
						threadId: channelUpdated.channel_id,
						parentId: channelUpdated.parent_id,
						changes: {
							channel_label: channelUpdated.channel_label
						}
					})
				);
			}
			let lostAccess = false;
			if (channelUpdated.channel_private && channelExist && channelExist.channel_private !== channelUpdated.channel_private) {
				const result = await dispatch(
					updateChannelActions.switchPublicToPrivate({
						channel: channelUpdated,
						userId: userId as string
					})
				).unwrap();
				lostAccess = result;

				if (result && currentChannelId === channelUpdated.channel_id) {
					navigate(`/chat/clans/${channelUpdated.clan_id}/member-safety`);
				}
			}

			if (!channelUpdated.channel_private && channelExist && channelExist.channel_private !== channelUpdated.channel_private) {
				dispatch(
					updateChannelActions.switchPrivateToPublic({
						channel: channelUpdated
					})
				);
			}

			if (
				!channelUpdated.channel_private &&
				!channelExist &&
				(channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_CHANNEL ||
					channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_MEZON_VOICE)
			) {
				dispatch(
					updateChannelActions.addChannelNotExist({
						channel: channelUpdated
					})
				);
			}

			if (!channelUpdated.channel_private && !channelExist && channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_THREAD) {
				dispatch(
					updateChannelActions.addThreadNotExist({
						thread: channelUpdated
					})
				);
			}

			if (channelUpdated.channel_private !== undefined && channelUpdated.channel_private !== 0) {
				const channel = { ...channelPayload, type: channelUpdated.channel_type, id: channelUpdated.channel_id as string, clan_name: '' };
				const cleanData: Record<string, string | number | boolean | string[]> = {};

				Object.keys(channelPayload).forEach((key) => {
					const value = channelPayload[key as keyof typeof channelPayload];
					if (value !== undefined && value !== '') {
						cleanData[key as keyof typeof cleanData] = value;
					}
				});

				dispatch(
					channelsActions.update({
						clanId: channelUpdated.clan_id,
						update: {
							id: channelUpdated.channel_id,
							changes: { ...cleanData }
						}
					})
				);
				// A private channel reaches the whole clan: only refresh an entry this user already has.
				const listedForUser = !!selectEntitiesChannelsByUser(store.getState() as unknown as RootState)[channelUpdated.channel_id];
				if (!lostAccess && listedForUser) {
					dispatch(listChannelsByUserActions.upsertOne({ ...channel }));
				}
			} else {
				dispatch(channelsActions.updateChannelSocket(channelPayload as ChannelUpdatedEvent));
				dispatch(listChannelsByUserActions.upsertOne({ id: channelUpdated.channel_id, ...channelPayload }));
			}
			if (channelUpdated.app_id) {
				dispatch(
					channelsActions.updateAppChannel({
						clanId: channelUpdated.clan_id,
						channelId: channelUpdated.channel_id,
						changes: { ...channelPayload }
					})
				);
			}
			if (
				channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_THREAD &&
				channelUpdated.status === ThreadStatus.joined &&
				channelUpdated.creator_id !== userId
			) {
				dispatch(
					channelsActions.update({
						clanId: channelUpdated.clan_id,
						update: { id: channelUpdated.channel_id, changes: { ...channelPayload } }
					})
				);
				dispatch(listChannelsByUserActions.upsertOne({ id: channelUpdated.channel_id, ...channelPayload }));
			}
			if (channelUpdated.channel_type === ChannelType.CHANNEL_TYPE_THREAD) {
				const cleanDataThread: Record<string, string | number | boolean | string[]> = {};

				Object.keys(channelPayload).forEach((key) => {
					const value = channelPayload[key as keyof typeof channelPayload];
					if (value !== undefined && value !== '') {
						cleanDataThread[key as keyof typeof cleanDataThread] = value;
					}
				});
				dispatch(
					channelsActions.update({
						clanId: channelUpdated.clan_id as string,
						update: {
							id: channelUpdated.channel_id,
							changes: { ...cleanDataThread, id: channelUpdated.channel_id }
						}
					})
				);
			}
		},
		[dispatch, userId, isMobile]
	);

	const onchannelarchive = useCallback(
		(channelArchive: ChannelArchiveEvent) => {
			const clanId = channelArchive.clan_id;
			if (isDmOrGroupChannelType(channelArchive.channel_type) || !isRealClanId(clanId)) {
				return;
			}

			const parentId = channelArchive.parent_id ?? '0';
			const channelId = channelArchive.channel_id;
			const isThread = parentId !== '0';
			const currentChannelId = selectCurrentChannelId(getStore().getState() as unknown as RootState);
			const isArchiveAction = Number(channelArchive.active) === ThreadStatus.archived;

			dispatch(
				channelsActions.applyChannelArchiveState({
					clanId,
					channelId,
					parentId,
					isArchive: isArchiveAction
				})
			);

			if (isArchiveAction && currentChannelId === channelId) {
				const redirectChannelId = isThread ? parentId : '';

				if (redirectChannelId) {
					navigate(`/chat/clans/${clanId}/channels/${redirectChannelId}`);
				} else {
					navigate(`/chat/direct/friends`);
				}

				if (userId && channelArchive.creator_id !== userId) {
					dispatch(
						toastActions.addToast({
							message: tChannelMenu(isThread ? 'toastArchivedThreadByAdministrator' : 'toastArchivedByAdministrator'),
							type: 'success',
							autoClose: 3000
						})
					);
				}
			}
		},
		[dispatch, userId, tChannelMenu, navigate]
	);

	const onpermissionset = useCallback(
		(setPermission: PermissionSet) => {
			if (userId !== setPermission.caller) {
				const permissionRoleChannels: ApiPermissionUpdate[] = setPermission.permission_updates
					.filter((permission: ApiPermissionUpdate) => permission.type !== 0)
					.map((permission: ApiPermissionUpdate) => ({
						permission_id: permission.permission_id,
						active: permission.type === 1 ? true : permission.type === 2 ? false : undefined
					}));

				dispatch(
					permissionRoleChannelActions.updatePermission({
						roleId: setPermission.role_id,
						channelId: setPermission.channel_id,
						permissionRole: permissionRoleChannels
					})
				);
			}
		},
		[dispatch, userId]
	);

	const onpermissionchanged = useCallback(
		async (userPermission: PermissionChangedEvent) => {
			const store = await getStoreAsync();
			const currentChannelId = selectCurrentChannelId(store.getState() as unknown as RootState);

			if (userId === userPermission.user_id && currentChannelId === userPermission.channel_id) {
				const permissions = [
					...(userPermission.add_permissions?.map((perm) => ({
						id: perm.permission_id as string,
						slug: perm.slug as EOverriddenPermission,
						active: 1
					})) || []),
					...(userPermission.remove_permissions?.map((perm) => ({
						id: perm.permission_id as string,
						slug: perm.slug as EOverriddenPermission,
						active: 0
					})) || []),
					...(userPermission.default_permissions?.map((perm) => ({
						id: perm.permission_id as string,
						slug: perm.slug as EOverriddenPermission,
						active: perm.slug === EOverriddenPermission.sendMessage ? 1 : 0
					})) || [])
				];
				dispatch(
					overriddenPoliciesActions.updateChannelPermissions({
						channelId: userPermission.channel_id,
						permissions
					})
				);
			}
		},
		[userId]
	);
	const onunmuteevent = useCallback(async (unmuteEvent: UnmuteEvent) => {
		dispatch(
			notificationSettingActions.updateNotiState({
				active: EMuteState.UN_MUTE,
				channelId: unmuteEvent.channel_id
			})
		);
		if (unmuteEvent.category_id && unmuteEvent.category_id !== '0') {
			dispatch(
				defaultNotificationCategoryActions.unmuteCate({
					clanId: unmuteEvent.clan_id,
					categoryId: unmuteEvent.category_id
				})
			);
		}
		if (unmuteEvent.channel_id && unmuteEvent.channel_id !== '0') {
			dispatch(
				defaultNotificationCategoryActions.unmuteCate({
					clanId: unmuteEvent.clan_id,
					categoryId: unmuteEvent.category_id
				})
			);
		}
	}, []);
	const oneventcreated = useCallback(
		async (eventCreatedEvent: ApiCreateEventRequest) => {
			const isActionCreating = eventCreatedEvent.action === EEventAction.CREATED;
			const isActionUpdating = eventCreatedEvent.action === EEventAction.UPDATE;
			const isActionDeleting = eventCreatedEvent.action === EEventAction.DELETE;
			const isActionUpdateUser = eventCreatedEvent.action === EEventAction.INTERESTED || eventCreatedEvent.action === EEventAction.UNINTERESTED;

			const isEventNotRepeat = eventCreatedEvent.repeat_type === ERepeatType.DOES_NOT_REPEAT;

			const isEventUpcoming = eventCreatedEvent.event_status === EEventStatus.UPCOMING;
			const isEventOngoing = eventCreatedEvent.event_status === EEventStatus.ONGOING;
			const isEventCompleted = eventCreatedEvent.event_status === EEventStatus.COMPLETED;

			const shouldRemoveEvent = isEventNotRepeat && isEventCompleted;
			const onlyHidingEvent = !isEventNotRepeat && isEventCompleted;
			const onlyUpdateStatus = isEventUpcoming || isEventOngoing;

			try {
				if (isActionCreating) {
					dispatch(eventManagementActions.addOneEvent(eventCreatedEvent));
					return;
				}

				if (onlyUpdateStatus) {
					dispatch(eventManagementActions.updateEventStatus(eventCreatedEvent));
					return;
				}

				if (onlyHidingEvent) {
					dispatch(eventManagementActions.updateEventStatus(eventCreatedEvent));
					dispatch(eventManagementActions.updateNewStartTime(eventCreatedEvent));
					return;
				}

				if (isActionUpdating) {
					const store = await getStoreAsync();
					const state = store.getState() as unknown as RootState;
					const newChannelId = eventCreatedEvent.channel_id;
					const notUpdateChannelId = !newChannelId || newChannelId === '0';

					const clanChannels = selectChannelsByClanId(state, eventCreatedEvent.clan_id || '');
					const userChannelIds = clanChannels.map((channel) => channel?.id || channel?.channel_id);
					const userHasChannel = userChannelIds.includes(newChannelId);

					if (notUpdateChannelId || userHasChannel) {
						dispatch(eventManagementActions.upsertEvent(eventCreatedEvent));
						return;
					} else {
						dispatch(eventManagementActions.removeOneEvent(eventCreatedEvent));
						return;
					}
				}

				if (shouldRemoveEvent || isActionDeleting) {
					dispatch(eventManagementActions.removeOneEvent(eventCreatedEvent));
					return;
				}

				if (isActionUpdateUser) {
					dispatch(eventManagementActions.updateUserEvent(eventCreatedEvent));
				}
			} catch (error) {
				console.error('Error handling eventCreatedEvent:', error);
			}
		},
		[dispatch]
	);

	const oncoffeegiven = useCallback(
		async (coffeeEvent: ApiGiveCoffeeEvent) => {
			const store = await getStoreAsync();
			const isReceiverGiveCoffee = coffeeEvent.receiver_id === userId;

			if (isReceiverGiveCoffee) {
				const senderToken = coffeeEvent.sender_id;
				if (!senderToken) {
					return;
				}
				const allMembersClan = selectEntitesUserClans(store.getState() as unknown as RootState);

				const member = allMembersClan[senderToken];
				if (!member) return;
				const prioritizedName = member.clan_nick || member.user?.display_name || member.user?.username;
				const prioritizedAvatar = member.clan_avatar || member.user?.avatar_url;

				const title = t('tokensSent');
				const body = `+${(AMOUNT_TOKEN.TEN_TOKENS * TOKEN_TO_AMOUNT.ONE_THOUNSAND).toLocaleString('vi-VN')}vnđ from ${prioritizedName}`;

				const shown = await showBrowserNotification(title, {
					body,
					icon: prioritizedAvatar ?? ''
				});
				if (!shown) {
					dispatch(toastActions.addToast({ message: `${title}: ${body}`, type: 'info' }));
				}
			}
		},
		[dispatch, t, userId]
	);

	const onroleevent = useCallback(
		async (roleEvent: RoleEvent) => {
			if (userId === roleEvent.user_id) return;

			const { role, status, user_add_ids = [], user_remove_ids = [] } = roleEvent;

			if (user_add_ids.length) {
				dispatch(
					usersClanActions.updateManyRoleIds({
						clanId: role.clan_id as string,
						updates: user_add_ids.map((id) => ({ userId: id, roleId: role.id as string }))
					})
				);
			}

			if (user_remove_ids.length) {
				dispatch(
					usersClanActions.removeManyRoleIds({
						clanId: role.clan_id as string,
						updates: user_remove_ids.map((id) => ({ userId: id, roleId: role.id as string }))
					})
				);
			}

			if (status === EEventAction.CREATED && role) {
				dispatch(
					rolesClanActions.add({
						role: {
							id: role.id as string,
							clan_id: role.clan_id,
							title: role.title,
							color: role.color,
							role_icon: role.role_icon,
							slug: role.slug,
							description: role.description,
							creator_id: role.creator_id,
							active: role.active,
							display_online: role.display_online,
							allow_mention: role.allow_mention,
							role_channel_active: role.role_channel_active,
							channel_ids: role.channel_ids,
							max_level_permission: role.max_level_permission
						},
						clanId: role.clan_id as string
					})
				);

				if (user_add_ids.includes(userId as string)) {
					dispatch(
						policiesActions.addOne({
							id: role.id as string,
							title: role.title
						})
					);
				}
				return;
			}
			dispatch(
				rolesClanActions.addUsersToRoleUserList({
					clanId: role.clan_id as string,
					roleId: role.id as string,
					userIds: user_add_ids
				})
			);
			dispatch(
				rolesClanActions.removeUsersFromRoleUserList({
					clanId: role.clan_id as string,
					roleId: role.id as string,
					userIds: user_remove_ids
				})
			);
			if (status === EEventAction.UPDATE) {
				const isUserAffected = user_add_ids.includes(userId as string) || user_remove_ids.includes(userId as string);

				if (isUserAffected) {
					const isUserResult = await dispatch(
						rolesClanActions.updatePermissionUserByRoleId({
							roleId: role.id as string,
							userId: userId as string
						})
					).unwrap();

					if (isUserResult && user_add_ids.includes(userId as string)) {
						const store = await getStoreAsync();
						const currentClanId = selectCurrentClanId(store.getState() as unknown as RootState);
						if (currentClanId === role.clan_id) {
							dispatch(policiesActions.addPermissionCurrentClan(role));
						}
					}
				}

				const roleToUpdate = { ...role };
				delete roleToUpdate.role_user_list;

				dispatch(rolesClanActions.update({ role: roleToUpdate, clanId: role.clan_id as string }));
				return;
			}

			if (status === EEventAction.DELETE) {
				dispatch(rolesClanActions.remove({ roleId: role.id as string, clanId: role.clan_id as string }));
			}
		},
		[userId]
	);

	const onwebrtcsignalingfwd = useCallback(async (event: WebrtcSignalingFwd) => {
		const WEBRTC_CLEAR_CALL = 50;
		if (event.data_type >= 9 && event.data_type !== WEBRTC_CLEAR_CALL) {
			return;
		}

		const store = await getStoreAsync();
		const signalingType = event?.data_type;
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_ANSWER) {
			void readSignalSessionId(event.json_data).then((sessionId) => rememberPeerSession(event.caller_id, sessionId));
		}
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_OFFER && (await isRepeatedCallOffer(event, store.getState() as unknown as RootState))) {
			return;
		}
		const state = store.getState() as unknown as RootState;
		const userCallId = selectUserCallId(state);
		const isInCall = selectIsInCall(state);
		const establishedCall = selectEstablishedCall(state);
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_JOINED_OTHER_CALL && isInCall) return;
		if (signalingType === WEBRTC_CLEAR_CALL) {
			if (isInCall) return;
			const ringingCall = selectDMVoiceEntities(state)[event.caller_id];
			const offer = ringingCall?.signalingData;
			if (offer?.data_type !== WebrtcSignalingType.WEBRTC_SDP_OFFER || offer.channel_id !== event.channel_id) return;
			const syncData = safeJSONParse(event.json_data || '{}');
			if (syncData?.callSessionId) {
				const sessionId = await readSignalSessionId(offer.json_data);
				const latest = store.getState() as unknown as RootState;
				if (sessionId !== syncData.callSessionId || selectIsInCall(latest) || selectDMVoiceEntities(latest)[event.caller_id] !== ringingCall)
					return;
			}
		}
		if (establishedCall) {
			const isQuitFromEstablishedPeer =
				signalingType === WebrtcSignalingType.WEBRTC_SDP_QUIT &&
				event.caller_id === establishedCall.peerId &&
				(!event.channel_id || event.channel_id === '0' || !establishedCall.channelId || event.channel_id === establishedCall.channelId);
			const isCallEndingSignal = [
				WebrtcSignalingType.WEBRTC_SDP_QUIT,
				WebrtcSignalingType.WEBRTC_SDP_TIMEOUT,
				WebrtcSignalingType.WEBRTC_SDP_JOINED_OTHER_CALL,
				WEBRTC_CLEAR_CALL
			].includes(signalingType);
			if (isCallEndingSignal && !isQuitFromEstablishedPeer) {
				return;
			}
		}
		if (!isInCall && [WebrtcSignalingType.WEBRTC_SDP_ANSWER, WebrtcSignalingType.WEBRTC_ICE_CANDIDATE].includes(signalingType)) {
			return;
		}

		if (userCallId && userCallId !== event?.caller_id && sessionRef.current) {
			if (signalingType === WebrtcSignalingType.WEBRTC_SDP_OFFER) {
				clientRef.current?.forwardWebrtcSignaling(
					sessionRef.current,
					event?.caller_id,
					WebrtcSignalingType.WEBRTC_SDP_JOINED_OTHER_CALL,
					'',
					event?.channel_id,
					userId || ''
				);
			}
			return;
		}
		if (
			signalingType === WebrtcSignalingType.WEBRTC_SDP_QUIT ||
			signalingType === WebrtcSignalingType.WEBRTC_SDP_TIMEOUT ||
			event.data_type === WEBRTC_CLEAR_CALL
		) {
			dispatch(DMCallActions.removeAll());
			dispatch(audioCallActions.reset());
			dispatch(DMCallActions.cancelCall({}));
			dispatch(audioCallActions.startDmCall(null));
			dispatch(audioCallActions.setUserCallId(''));
			dispatch(audioCallActions.setIsJoinedCall(false));
			dispatch(DMCallActions.setOtherCall({}));
			if (event.data_type === WEBRTC_CLEAR_CALL) {
				dispatch(DMCallActions.setIsForceQuitCallNative(true));
			}
		}
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_INIT) {
			dispatch(audioCallActions.setIsJoinedCall(true));
		}
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_JOINED_OTHER_CALL) {
			dispatch(audioCallActions.setIsBusyTone(true));
		}
		if (signalingType === WebrtcSignalingType.WEBRTC_SDP_STATUS_REMOTE_MEDIA) {
			const dataJSON = safeJSONParse((event?.json_data as string) || '{}');
			if (dataJSON?.micEnabled !== undefined) {
				dispatch(audioCallActions.setIsRemoteAudio(dataJSON?.micEnabled));
			}
			if (dataJSON?.cameraEnabled !== undefined) {
				dispatch(audioCallActions.setIsRemoteVideo(dataJSON?.cameraEnabled));
			}
			return;
		}

		if (signalingType <= 8 || event.data_type === WEBRTC_CLEAR_CALL) {
			dispatch(
				DMCallActions.addOrUpdate({
					isInCall,
					calleeId: event?.receiver_id,
					signalingData: event,
					id: event?.caller_id,
					callerId: event?.caller_id
				})
			);
		}
	}, []);

	const onuserstatusevent = useCallback(
		async (userStatusEvent: UserStatusEvent) => {
			if (userStatusEvent.user_id !== userId) {
				dispatch(friendsActions.updateUserStatus({ userId: userStatusEvent.user_id, user_status: userStatusEvent.custom_status }));
			} else {
				dispatch(accountActions.updateUserStatus(userStatusEvent.custom_status));
			}

			dispatch(statusActions.updateStatus(userStatusEvent));

			dispatch(
				friendsActions.updateOnlineFriend({
					id: userStatusEvent.user_id,
					online: !(userStatusEvent?.custom_status === EUserStatus.INVISIBLE)
				})
			);
		},
		[userId]
	);

	const oneventwebhook = useCallback(async (webhook_event: ApiWebhook) => {
		if (webhook_event.status === EEventAction.DELETE) {
			dispatch(webhookActions.removeOneWebhook({ clanId: webhook_event.clan_id || '0', webhookId: webhook_event.id || '' }));
		} else {
			dispatch(webhookActions.upsertWebhook(webhook_event));
		}
	}, []);

	const ontransferownership = useCallback(
		(event: TransferOwnershipEvent) => {
			if (!event?.clan_id || !event.curr_owner) return;
			dispatch(clansActions.updateClanOwner({ clanId: event.clan_id, newOwnerId: event.curr_owner }));
		},
		[dispatch]
	);

	const onclanupdated = useCallback(
		(clanUpdatedEvent: ClanUpdatedEvent) => {
			if (clanUpdatedEvent?.clan_id && typeof clanUpdatedEvent.pro_plan === 'boolean') {
				const state = getStore().getState() as unknown as RootState;
				const existingClan = selectClansEntities(state)?.[clanUpdatedEvent.clan_id];
				const existingBadges = selectClanBadges(state, clanUpdatedEvent.clan_id);
				const prevProPlan =
					existingClan?.pro_plan !== undefined ? Boolean(existingClan.pro_plan) : Boolean(existingBadges && existingBadges.length > 0);
				if (prevProPlan !== clanUpdatedEvent.pro_plan) {
					dispatch(clanBadgesActions.handleClanProChanged({ clanId: clanUpdatedEvent.clan_id, proPlan: clanUpdatedEvent.pro_plan }));
					if (clanUpdatedEvent.pro_plan) {
						dispatch(clanBadgesActions.fetchClanBadges([clanUpdatedEvent.clan_id]));
					}
				}
			}
			dispatch(clansActions.applyClanUpdatedEvent(clanUpdatedEvent));
		},
		[dispatch]
	);

	const onsdtopicevent = useCallback(async (sdTopicEvent: SdTopicEvent) => {
		if (!sdTopicEvent) return;

		dispatch(
			messagesActions.updateToBeTopicMessage({
				channelId: sdTopicEvent?.channel_id as string,
				messageId: sdTopicEvent?.message_id as string,
				topicId: sdTopicEvent?.id as string,
				creatorId: sdTopicEvent?.user_id as string
			})
		);
		dispatch(
			topicsActions.createTopicMeta({
				lsnt: `${sdTopicEvent.last_sent_message?.timestamp_seconds || Date.now() / 1000}`,
				message_id: sdTopicEvent?.message_id as string,
				rpl: 0,
				tp_id: sdTopicEvent.id
			})
		);
		dispatch(
			topicsActions.addTopic({
				clanId: sdTopicEvent.clan_id,
				topic: {
					id: sdTopicEvent.id,
					clan_id: sdTopicEvent.clan_id,
					channel_id: sdTopicEvent.channel_id,
					message_id: sdTopicEvent.message_id,
					last_sent_message: sdTopicEvent.last_sent_message,
					message: sdTopicEvent.message
				}
			})
		);
	}, []);

	const onblockfriend = useCallback(
		(blockFriend: BlockFriend) => {
			if (!blockFriend?.user_id || !userId) {
				return;
			}
			const myId = userId as string;
			const targetUserId = blockFriend.user_id;

			if (targetUserId === myId) {
				return;
			}

			const existing = selectFriendById(getStore().getState() as RootState, targetUserId);
			const iBlockedThem = existing?.state === EStateFriend.BLOCK && existing.source_id === myId;
			if (!iBlockedThem) {
				void dispatch(friendsActions.fetchListFriends({ noCache: true }));
			}
		},
		[dispatch, userId]
	);

	const onunblockfriend = useCallback(
		(unblockFriend: UnblockFriend) => {
			if (!unblockFriend?.user_id || !userId) {
				return;
			}
			const myId = String(userId);
			const eventUserId = String(unblockFriend.user_id);

			if (!eventUserId) {
				return;
			}

			if (eventUserId === myId) {
				void dispatch(friendsActions.fetchListFriends({ noCache: true }));
				return;
			}

			dispatch(
				friendsActions.restoreFriendAfterUnblock({
					myId,
					friendUserId: eventUserId,
					username: unblockFriend.username,
					avatar: unblockFriend.avatar,
					display_name: unblockFriend.display_name,
					user_status: unblockFriend.user_status
				})
			);
		},
		[dispatch, userId]
	);

	const onMarkAsRead = useCallback(async (markAsReadEvent: MarkAsRead) => {
		const store = getStore();
		const channels = selectChannelThreads(store.getState() as RootState);

		if (markAsReadEvent.category_id === '0') {
			const clanChannels = selectChannelsByClanId(store.getState() as RootState, markAsReadEvent.clan_id);
			const channelIds = clanChannels.map((item) => item.id);
			const channelUpdates = channelIds.map((channelId) => {
				let messageId = selectLatestMessageId(store.getState(), channelId);
				if (!messageId) {
					const lastSentMsg = selectLastSentMessageStateByChannelId(store.getState(), channelId);
					messageId = lastSentMsg?.id || '';
				}
				return { channelId, messageId: messageId || undefined };
			});
			badgeService.markAsReadClan(markAsReadEvent.clan_id ?? '', channelIds, channelUpdates);
			return;
		}

		if (markAsReadEvent.channel_id === '0') {
			const channelsInCategory = channels.filter((channel) => channel.category_id === markAsReadEvent.category_id);
			const allChannelsAndThreads = channelsInCategory.flatMap((channel) => [channel, ...(channel.threads || [])]);
			const channelIds = allChannelsAndThreads.map((item) => item.id);
			const channelUpdates = channelIds.map((channelId) => ({
				channelId,
				messageId: selectLatestMessageId(store.getState(), channelId) || undefined
			}));
			badgeService.markAsReadCategory(markAsReadEvent.clan_id as string, markAsReadEvent.category_id, channelIds, channelUpdates);
			return;
		}
		const relatedChannels = channels.filter(
			(channel) => channel.parent_id === markAsReadEvent.channel_id || channel.channel_id === markAsReadEvent.channel_id
		);
		const channelMeta = selectChannelMetaEntities(store.getState());
		const channelIds = relatedChannels.map((channel) => channel.id);
		const channelUpdates = channelIds.map((channelId) => ({
			channelId,
			messageId: selectLatestMessageId(store.getState(), channelId) || undefined
		}));

		badgeService.markAsReadChannel(
			markAsReadEvent.clan_id as string,
			markAsReadEvent.channel_id,
			[...channelIds],
			channelUpdates,
			relatedChannels.map((channel) => ({
				channelId: channel.id,
				count: (channelMeta?.[channel.id]?.count_mess_unread ?? 0) * -1
			}))
		);
	}, []);

	const onaddfriend = useCallback((user: AddFriend) => {
		dispatch(friendsActions.upsertFriendRequest({ user, myId: userId || '' }));
	}, []);

	const onfriendstateupdated = useCallback(
		(user: FriendStateUpdated) => {
			dispatch(friendsActions.applyFriendStateUpdated({ user, myId: userId || '' }));
		},
		[userId]
	);

	const onbanneduser = useCallback((user: BannedUserEvent) => {
		if (user.action === 1) {
			dispatch(
				usersClanActions.addBannedUser({
					clanId: user.clan_id,
					banner_id: user.banner_id,
					channelId: user.channel_id,
					userIds: user?.user_ids,
					ban_time: user?.ban_time
				})
			);
		} else {
			dispatch(usersClanActions.removeBannedUser({ clanId: user.clan_id, channelId: user.channel_id, userIds: user?.user_ids }));
		}
	}, []);

	const runPostReconnectActions = useCallback(() => {
		if (!reconnectRecoveryPendingRef.current) {
			return;
		}
		reconnectRecoveryPendingRef.current = false;
		resetReconnectWave();
		dispatch(toastActions.removeToast('SOCKET_RECONNECTING'));
		dispatch(toastActions.removeToast('SOCKET_RECONNECTING_ERROR'));
		dispatch(toastActions.removeToast('SOCKET_CONNECTION_ERROR'));
		dispatch(decorationsActions.markAllStale());
		const rootState = getStore().getState() as unknown as RootState;
		const currentClanId = rootState.clans?.currentClanId;
		if (currentClanId && currentClanId !== '0') {
			dispatch(decorationsActions.fetchClanUserDecorations(currentClanId));
			dispatch(clanBadgesActions.fetchClanBadges([currentClanId]));
		}
		const shownDecorationIds = collectShownDecorationUserIds(rootState);
		if (shownDecorationIds.length > 0) {
			dispatch(decorationsActions.fetchUnknownUserDecorations(shownDecorationIds));
		}
		if (typeof window !== 'undefined') {
			window.dispatchEvent(new CustomEvent('mezon:socket-reconnect', { detail: { success: true } }));
		}
	}, [dispatch]);

	const onServerDisconnectStreakLogout = useCallback(
		async (_evt: Event, streak: number) => {
			captureSentryError(new Error(`serverDisconnectStreak=${String(streak)}`), 'SERVER_DISCONNECT_STREAK_LOGOUT');
			// A node the user pinned by hand closing the socket is not evidence the session is gone.
			// `ondisconnect` already started a reconnect wave; logging them out would be the wrong answer.
			if (isRealtimeServerPinned()) {
				return;
			}
			// A node refusing us three times says nothing about the session. Ask the gateway
			// (ignoring the usual throttle): if it still answers us, the session is alive and the
			// node is the problem — keep the user in the app and let the wave, or Settings → Server,
			// deal with it. Only an outright rejection means the session is really gone.
			if ((await askHealthyEndpoint({ force: true })) !== 'rejected') {
				return;
			}
			resetRefreshState();
			dispatch(authActions.setLogout());
			dispatch(walletActions.setLogout());
			publishSessionUpdate(null, 'logout');
		},
		[dispatch, askHealthyEndpoint]
	);

	const onscreenshare = useCallback(
		(event: ScreenShareEvent) => {
			dispatch(voiceActions.updateShareStatus(event));
		},
		[dispatch]
	);

	const onsfubreakoutroomevent = useCallback(
		(event: SfuBreakoutRoomEventPayload) => {
			dispatch(voiceActions.receiveBreakoutRoomEvent({ event, selfUserId: userId }));
		},
		[dispatch, userId]
	);

	const onvoicejoinwaiting = useCallback(
		(event: VoiceJoinWaitingEvent) => {
			if (event) {
				dispatch(voiceActions.receiveVoiceJoinWaitingEvent(event));
				const state = getStore().getState() as unknown as RootState;
				if (shouldRingForVoiceJoinRequest(event, selectVoiceJoined(state), selectVoiceInfo(state)?.channelId)) {
					playVoiceJoinRequestSound();
				}
			}
		},
		[dispatch]
	);

	const onvoicejoinreviewed = useCallback(
		(event: VoiceJoinReviewedEvent) => {
			if (event) {
				dispatch(voiceActions.receiveVoiceJoinReviewedEvent({ event, selfUserId: userId }));
			}
		},
		[dispatch, userId]
	);

	const setCallbackEventFn = React.useCallback(
		(socket: Client) => {
			socket.onconnect = (_evt: Event) => {
				socketState.status = 'connected';
			};

			socket.onreconnect = (_evt: Event) => {
				setCallbackEventFn(socket as Client);
				socketState.status = 'connected';
			};

			socket.onvoicejoined = onvoicejoined;

			socket.onvoiceended = onvoiceended;

			socket.onvoiceleaved = onvoiceleaved;

			socket.onstreamingchanneljoined = onstreamingchanneljoined;

			socket.onactivityupdated = onactivityupdated;

			socket.onstreamingchannelleaved = onstreamingchannelleaved;

			socket.onchannelmessage = onchannelmessage;

			socket.ondisconnect = ondisconnect;
			socket.onerror = onerror;

			socket.onmessagetyping = onmessagetyping;

			socket.onmessagereaction = onmessagereaction;

			socket.onnotification = onnotification;

			socket.onpinmessage = onpinmessage;

			socket.oneventnotiuserchannel = oneventnotiuserchannel;

			socket.onlastseenupdated = onlastseenupdated;

			socket.onuserchannelremoved = onuserchannelremoved;

			socket.onuserclanremoved = onuserclanremoved;

			socket.onclandeleted = onclandeleted;

			socket.onuserchanneladded = onuserchanneladded;

			socket.onstickercreated = onstickercreated;

			socket.oneventemoji = oneventemoji;

			socket.onstickerdeleted = onstickerdeleted;

			socket.onstickerupdated = onstickerupdated;

			socket.onuserclanadded = onuserclanadded;

			socket.onremovefriend = onremovefriend;

			socket.onclanprofileupdated = onclanprofileupdated;

			socket.oncustomstatus = oncustomstatus;

			socket.onstatuspresence = onstatuspresence;

			socket.oncanvasevent = oncanvasevent;

			socket.onchannelcreated = onchannelcreated;

			socket.oncategoryevent = oncategoryevent;

			socket.onchanneldeleted = onchanneldeleted;

			socket.onchannelupdated = onchannelupdated;
			socket.onchannelarchive = onchannelarchive;

			socket.onuserprofileupdate = onuserprofileupdate;

			socket.onuserdecorationupdated = onuserdecorationupdated;

			socket.onclanbadgesupdated = onclanbadgesupdated;

			socket.ondeleteaccount = ondeleteaccount;

			socket.onpermissionset = onpermissionset;

			socket.onpermissionchanged = onpermissionchanged;

			socket.onunmuteevent = onunmuteevent;

			socket.oneventcreated = oneventcreated;

			socket.onheartbeattimeout = onHeartbeatTimeout;

			socket.onserverdisconnectstreaklogout = onServerDisconnectStreakLogout;

			socket.oncoffeegiven = oncoffeegiven;

			socket.onroleevent = onroleevent;

			socket.onuserstatusevent = onuserstatusevent;

			socket.oneventwebhook = oneventwebhook;

			socket.ontokensent = ontokensent;

			socket.onmessagebuttonclicked = onmessagebuttonclicked;

			socket.onwebrtcsignalingfwd = onwebrtcsignalingfwd;

			socket.onclanupdated = onclanupdated;

			socket.ontransferownership = ontransferownership;

			socket.onsdtopicevent = onsdtopicevent;

			socket.onunpinmessageevent = onUnpinMessageEvent;

			socket.onblockfriend = onblockfriend;

			socket.onunblockfriend = onunblockfriend;

			socket.onmarkasread = onMarkAsRead;

			socket.onaddfriend = onaddfriend;

			socket.onfriendstateupdated = onfriendstateupdated;

			socket.onbanneduser = onbanneduser;

			socket.onscreenshare = onscreenshare;

			(socket as PatchedMezonClient).onsfubreakoutroomevent = onsfubreakoutroomevent;
			socket.onvoicejoinwaiting = onvoicejoinwaiting;
			socket.onvoicejoinreviewed = onvoicejoinreviewed;
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[
			onchannelcreated,
			oncategoryevent,
			onchanneldeleted,
			onchannelmessage,
			onchannelupdated,
			onuserprofileupdate,
			onuserdecorationupdated,
			onclanbadgesupdated,
			ondeleteaccount,
			onpermissionset,
			onpermissionchanged,
			onunmuteevent,
			onerror,
			onmessagereaction,
			onmessagetyping,
			onnotification,
			onpinmessage,
			oneventnotiuserchannel,
			onlastseenupdated,
			onuserchannelremoved,
			onuserclanremoved,
			onclandeleted,
			onuserchanneladded,
			onuserclanadded,
			onremovefriend,
			onstickercreated,
			oneventemoji,
			onstickerdeleted,
			onstickerupdated,
			onclanprofileupdated,
			oncustomstatus,
			onstatuspresence,
			oncanvasevent,
			onvoiceended,
			onvoicejoined,
			onvoiceleaved,
			onstreamingchanneljoined,
			onstreamingchannelleaved,
			oneventcreated,
			oncoffeegiven,
			onroleevent,
			onuserstatusevent,
			oneventwebhook,
			ontokensent,
			onmessagebuttonclicked,
			onwebrtcsignalingfwd,
			onclanupdated,
			ontransferownership,
			onsdtopicevent,
			onUnpinMessageEvent,
			onblockfriend,
			onunblockfriend,
			onMarkAsRead,
			onaddfriend,
			onfriendstateupdated,
			onbanneduser,
			runPostReconnectActions,
			onServerDisconnectStreakLogout,
			onscreenshare,
			onsfubreakoutroomevent,
			onvoicejoinwaiting,
			onvoicejoinreviewed
		]
	);

	const reconnect$ = useMemo(() => new Subject<string>(), []);

	const executeReconnect = useCallback(
		async (_socketType: string, client: Client): Promise<ReconnectWaveTickResult> => {
			const sr = sessionRef.current;
			if (!sr?.token?.trim() && !sr?.session_id?.trim()) {
				socketState.status = 'disconnected';
				return false;
			}

			socketState.status = 'connecting';

			let watchdogId: number | undefined;
			if (typeof window !== 'undefined') {
				watchdogId = window.setTimeout(() => {
					if (socketState.status === 'connecting') {
						socketState.status = 'disconnected';
					}
				}, RECONNECT_CONNECT_WATCHDOG_MS);
			}

			try {
				const result = await reconnectSocket();

				if (result.status === 'RECONNECTING') {
					refundReconnectAttempt();
					return 'RECONNECTING';
				}
				if (result.status === 'MISSING_SESSION') {
					socketState.status = 'disconnected';
					throw new Error('Socket reconnection failed: missing client or session');
				}

				// Taken as a reconnect, a socket the node drops at once ends the wave, and the drop starts a
				// fresh one at full budget: the tab redials about once a second for as long as the node keeps
				// refusing. Held as a failed attempt, it gets the wave's backoff instead.
				await new Promise((resolve) => setTimeout(resolve, RECONNECT_SETTLE_MS));
				if (!client.isOpen()) {
					throw new Error('Socket closed right after reconnecting');
				}

				return true;
			} catch (error) {
				socketState.status = 'disconnected';
				throw error;
			} finally {
				if (watchdogId !== undefined) {
					clearTimeout(watchdogId);
				}
			}
		},
		[sessionRef, dispatch, reconnectSocket]
	);

	useEffect(() => {
		const subscription = reconnect$
			.pipe(
				exhaustMap((socketType) => {
					beginReconnectWave();
					return reconnectJitterTicker$().pipe(
						filter(() => isUiActive()),
						exhaustMap(async (): Promise<ReconnectWaveTickResult> => {
							if (shouldProbeNetworkBeforeConnect()) {
								await waitForNetworkProbeSlot();
								const reachable = await probeNetworkReachability({
									timeoutMs: RECONNECT_NETWORK_PROBE_TIMEOUT_MS
								});
								markNetworkProbeCompleted();
								if (!reachable) {
									return 'NETWORK_DOWN';
								}
							}

							if (!clientRef.current) {
								return 'SKIP';
							}

							const attempt = await prepareReconnectAttempt({
								askHealthyEndpoint,
								onSessionRejected: () => {
									reconnectRecoveryPendingRef.current = false;
									socketState.status = 'disconnected';
									resetRefreshState();
									dispatch(authActions.setLogout());
									dispatch(walletActions.setLogout());
									publishSessionUpdate(null, 'logout');
								},
								onWaveExhausted: () => {
									socketState.status = 'disconnected';
								}
							});
							if (attempt !== 'READY') {
								return attempt;
							}

							try {
								return await executeReconnect(socketType, clientRef.current);
							} catch (error) {
								captureSentryError(error, 'SOCKET_RECONNECT');
								const delay = 1000 * 2 ** getReconnectWaveAttempts();
								await new Promise((resolve) => setTimeout(resolve, delay));
								return false;
							}
						}),
						tap((result) => {
							if (result === true) {
								runPostReconnectActions();
							}
						}),
						takeWhile((result) => result !== true && result !== 'ATTEMPTS_EXHAUSTED', true)
					);
				})
			)
			.subscribe();

		return () => {
			subscription.unsubscribe();
		};
	}, [reconnect$, executeReconnect, clientRef, dispatch, runPostReconnectActions, askHealthyEndpoint]);

	useEffect(
		() =>
			watchReconnectNotice({
				subscribe: (listener) => socketState.subscribe(listener),
				isConnected: () => socketState.isConnected,
				isRecovering: () => reconnectRecoveryPendingRef.current,
				show: () =>
					dispatch(
						toastActions.addToast({
							id: 'SOCKET_RECONNECTING',
							message: tCommon('socketReconnecting'),
							type: 'warning',
							autoClose: false
						})
					),
				hide: () => dispatch(toastActions.removeToast('SOCKET_RECONNECTING'))
			}),
		[dispatch, tCommon]
	);

	useEffect(() => {
		const onWaveReset = () => {
			dispatch(toastActions.removeToast('SOCKET_RECONNECT_BUDGET'));
		};
		window.addEventListener('mezon:reconnect-wave-reset', onWaveReset);
		return () => {
			window.removeEventListener('mezon:reconnect-wave-reset', onWaveReset);
		};
	}, [dispatch]);

	const handleReconnect = useCallback(
		(socketType: string) => {
			reconnectRecoveryPendingRef.current = true;
			reconnect$.next(socketType);
		},
		[reconnect$]
	);

	const ondisconnect = useCallback(() => {
		console.error('SOCKET DISCONNECTED');
		socketState.status = 'disconnected';
		handleReconnect('Socket disconnected, attempting to reconnect...');
	}, [handleReconnect]);

	const onHeartbeatTimeout = useCallback(() => {
		console.error('HEARTBEATTIMEOUT');
		socketState.status = 'disconnected';
	}, [handleReconnect]);

	// Bootstrap can hand us a dead socket (a pinned node that is down, or a gateway that only knows
	// the node that just refused us). Nothing else starts a wave in that case, so the app would sit
	// silently offline until the window regained focus.
	useEffect(() => {
		if (socketState.status === 'connected' || !sessionRef.current) {
			return;
		}
		handleReconnect('Socket was not connected at startup, attempting to reconnect...');
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// mezon-js says our requests have gone slow. That can be the node or it can be the user's link,
	// so this only reaches the gateway once we have been on the node long enough to blame it — and
	// if the gateway keeps naming the same node, we stop asking about slowness until we reconnect.
	useEffect(() => {
		const onSlowNode = async () => {
			if (socketState.status !== 'connected' || isRealtimeServerPinned() || !shouldReportSlowNode()) {
				return;
			}
			const verdict = await askHealthyEndpoint();
			if (verdict === 'changed') {
				window.dispatchEvent(new CustomEvent(REALTIME_SERVER_CHANGED_EVENT));
			} else if (verdict === 'same' || verdict === 'renewed') {
				disableSlowReports();
			}
		};
		window.addEventListener(CHECK_HEALTHY_EVENT, onSlowNode);
		return () => {
			window.removeEventListener(CHECK_HEALTHY_EVENT, onSlowNode);
		};
	}, [askHealthyEndpoint]);

	// The Server page lives in a modal portal outside this provider, so it asks for the move by event.
	// A wave may be cooling down after the node the user is leaving went bad, and `exhaustMap` would make
	// them wait it out, so the move gets one immediate connect and only falls back to the wave if it fails.
	useEffect(() => {
		const onRealtimeServerChanged = () => {
			clientRef.current?.disconnect(false);
			socketState.status = 'connecting';
			resetReconnectWave();
			reconnectRecoveryPendingRef.current = true;
			setTimeout(() => {
				connectSocket({ createStatus: true, force: true })
					.then((session) => {
						if (!session) {
							// No client or no session to connect with — do not claim we are online.
							socketState.status = 'disconnected';
							return;
						}
						socketState.status = 'connected';
						runPostReconnectActions();
					})
					.catch(() => {
						socketState.status = 'disconnected';
						handleReconnect('Realtime server changed, reconnecting...');
					});
			}, 0);
		};
		window.addEventListener(REALTIME_SERVER_CHANGED_EVENT, onRealtimeServerChanged);
		return () => {
			window.removeEventListener(REALTIME_SERVER_CHANGED_EVENT, onRealtimeServerChanged);
		};
	}, [clientRef, connectSocket, handleReconnect, runPostReconnectActions]);

	useEffect(() => {
		const socket = clientRef.current;
		if (!socket) return;
		setCallbackEventFn(socket);

		return () => {
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onchannelmessage = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onnotification = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onreconnect = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onpinmessage = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oneventnotiuserchannel = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onlastseenupdated = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oncustomstatus = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onstatuspresence = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oncanvasevent = () => {};
			socket.ondisconnect = () => {
				socketState.status = 'disconnected';
			};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onheartbeattimeout = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onserverdisconnectstreaklogout = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onuserchannelremoved = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onuserclanremoved = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onclandeleted = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.ontransferownership = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onuserchanneladded = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onuserclanadded = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onremovefriend = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onstickercreated = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oneventemoji = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onstickerdeleted = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onstickerupdated = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onclanprofileupdated = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oncoffeegiven = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onroleevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onuserstatusevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.oneventwebhook = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.ontokensent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onjoinchannelappevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onsdtopicevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onunpinmessageevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onblockfriend = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onunblockfriend = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onbanneduser = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onreconnect = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onchannelarchive = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onscreenshare = () => {};
			socket.onuserdecorationupdated = () => undefined;
			socket.onclanbadgesupdated = () => undefined;
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			(socket as PatchedMezonClient).onsfubreakoutroomevent = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onvoicejoinwaiting = () => {};
			// eslint-disable-next-line @typescript-eslint/no-empty-function
			socket.onvoicejoinreviewed = () => {};
		};
	}, [
		onchannelmessage,
		ondisconnect,
		onHeartbeatTimeout,
		onServerDisconnectStreakLogout,
		onmessagetyping,
		onmessagereaction,
		onnotification,
		onpinmessage,
		oneventnotiuserchannel,
		onlastseenupdated,
		onuserchannelremoved,
		onuserclanremoved,
		onclandeleted,
		ontransferownership,
		onuserchanneladded,
		onuserclanadded,
		onremovefriend,
		onstickerupdated,
		onstickerdeleted,
		onstickercreated,
		oneventemoji,
		onclanprofileupdated,
		oncustomstatus,
		onstatuspresence,
		oncanvasevent,
		clientRef,
		onvoiceended,
		onvoicejoined,
		onvoiceleaved,
		onstreamingchanneljoined,
		onstreamingchannelleaved,
		onerror,
		onchannelcreated,
		oncategoryevent,
		onchanneldeleted,
		onchannelupdated,
		onchannelarchive,
		onuserprofileupdate,
		onuserdecorationupdated,
		onclanbadgesupdated,
		ondeleteaccount,
		onpermissionset,
		onpermissionchanged,
		onunmuteevent,
		oneventcreated,
		setCallbackEventFn,
		oncoffeegiven,
		onroleevent,
		onuserstatusevent,
		oneventwebhook,
		ontokensent,
		onsdtopicevent,
		onUnpinMessageEvent,
		onblockfriend,
		onunblockfriend,
		onscreenshare,
		onsfubreakoutroomevent,
		onvoicejoinwaiting,
		onvoicejoinreviewed
	]);

	const value = React.useMemo<ChatContextValue>(
		() => ({
			setCallbackEventFn,
			handleReconnect,
			onchannelmessage
		}),
		[setCallbackEventFn]
	);

	return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
};

const ChatContextConsumer = ChatContext.Consumer;

ChatContextProvider.displayName = 'ChatContextProvider';

export { ChatContext, ChatContextConsumer, ChatContextProvider, MobileEventEmitter };
