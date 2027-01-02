import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { createTransform, persistReducer, persistStore } from 'redux-persist';
import storage from 'redux-persist/lib/storage';
import { ACCOUNT_FEATURE_KEY, accountReducer } from './account/account.slice';
import { appReducer } from './app/app.slice';
import { authLogoutCleanupListenerMiddleware, authReducer, setupSessionSyncListener } from './auth/auth.slice';
import { createAuthPersistStorage, setAuthPersistPaused } from './auth/authPersistStorage';
import { setupAuthStorageSync } from './auth/authStorageSync';
import { categoriesReducer } from './categories/categories.slice';
import { channelMembersReducer } from './channelmembers/channel.members';
import type { ChannelsState } from './channels/channels.slice';
import { channelsReducer } from './channels/channels.slice';
import { RECENT_CHANNELS_FEATURE_KEY, recentChannelsReducer } from './channels/recentChannels.slice';
import { CLAN_BADGES_FEATURE_KEY, clanBadgesReducer } from './clanBadges/clanBadges.slice';
import { usersClanReducer } from './clanMembers/clan.members';
import { userClanProfileReducer } from './clanProfile/clanProfile.slice';
import { clansReducer } from './clans/clans.slice';
import { COMPOSE_FEATURE_KEY, composeReducer } from './compose/compose.slice';
import { directReducer } from './direct/direct.slice';
import { emojiSuggestionReducer, selectEmojiSrcById } from './emojiSuggestion/emojiSuggestion.slice';
import { friendsReducer } from './friends/friend.slice';
import { initFriendRelationCrossTabSync } from './friends/friendCrossTabSync';
import { gifsReducer } from './giftStickerEmojiPanel/gifs.slice';
import { inviteReducer } from './invite/invite.slice';
import { messagesReducer } from './messages/messages.slice';
import { referencesReducer } from './messages/references.slice';
import { notificationReducer } from './notification/notify.slice';
import { POLICIES_FEATURE_KEY, policiesReducer } from './policies/policies.slice';
import { reactionReducer } from './reactionMessage/reactionMessage.slice';

import type { MezonContextValue } from '@mezon/transport';
import { setEmojiSourceResolver } from '@mezon/utils';
import { ACTIVITIES_API_FEATURE_KEY, activitiesAPIReducer } from './activities/activitiesAPI.slice';
import { SETTING_USER_FEATURE_KEY, reconcileRehydratedSettings, settingUserReducer } from './app/setting.slice';
import { adminApplicationReducer } from './application/applications.slice';
import { attachmentReducer } from './attachment/attachments.slice';
import { AUDIO_PLAYER_FEATURE_KEY, audioPlayerReducer } from './audioPlayer/audioPlayer.slice';
import { auditLogReducer } from './auditLog/auditLog.slice';
import { auditLogFilterReducer } from './auditLog/auditLogFilter.slice';
import { canvasAPIReducer } from './canvas/canvasAPI.slice';
import { CDN_SIGNATURE_FEATURE_KEY, cdnSignatureReducer } from './cdnSignature/cdnSignature.slice';
import { userChannelsReducer } from './channelmembers/AllUsersChannelByAddChannel.slice';
import { channelMediaReducer } from './channels/channelMedia.slice';
import { listchannelsByUserReducer } from './channels/channelUser.slice';
import { CHANNEL_APP, channelAppReducer } from './channels/channelapp.slice';
import { channelMetaReducer } from './channels/channelmeta.slice';
import { integrationClanWebhookReducer } from './clanWebhook/clanWebhook.slice';
import { settingChannelReducer } from './clans/clanSettingChannel.slice';
import { COMUNITY_FEATURE_KEY, comunityReducer } from './comunity/comunity.slice';
import { dashboardReducer } from './dashboard/dashboard.slice';
import {
	DECORATIONS_FEATURE_KEY,
	DECORATIONS_PERSISTED_KEYS,
	decorationsPersistTransform,
	decorationsReducer,
	reconcileRehydratedDecorations
} from './decorations/decorations.slice';
import { DEVICES_FEATURE_KEY, devicesReducer } from './devices/devices.slice';
import { USER_STATUS_FEATURE_KEY, statusReducer } from './direct/status.slice';
import { audioCallReducer } from './dmcall/audioCall.slice';
import { DMCallReducer } from './dmcall/dmcall.slice';
import { dragAndDropReducer } from './dragAndDrop/dragAndDrop.slice';
import { E2EE_FEATURE_KEY, e2eeReducer } from './e2ee/e2ee.slice';
import { EMOJI_RECENT_PERSISTED_KEYS, emojiRecentReducer, reconcileRehydratedEmojiRecent } from './emojiSuggestion/emojiRecent.slice';
import { errorListenerMiddleware } from './errors/errors.listener';
import { ERRORS_FEATURE_KEY, errorsReducer } from './errors/errors.slice';
import { eventManagementReducer } from './eventManagement/eventManagement.slice';
import { fcmReducer } from './fcm/fcm.slice';
import { popupForwardReducer } from './forwardMessage/forwardMessage.slice';
import { galleryReducer } from './gallery/gallery.slice';
import { gifsStickerEmojiReducer } from './giftStickerEmojiPanel/gifsStickerEmoji.slice';
import { giveCoffeeReducer } from './giveCoffee/giveCoffee.slice';
import { EMBED_MESSAGE, embedReducer } from './messages/embedMessage.slice';
import { MESSAGE_TRANSLATION_FEATURE_KEY, messageTranslationReducer } from './messages/messageTranslation.slice';
import { channelCategorySettingReducer, defaultNotificationCategoryReducer } from './notificationSetting/notificationSettingCategory.slice';
import { notificationSettingReducer } from './notificationSetting/notificationSettingChannel.slice';
import { defaultNotificationClanReducer } from './notificationSetting/notificationSettingClan.slice';
import { ONBOARDING_FEATURE_KEY, onboardingReducer } from './onboarding/onboarding.slice';
import { permissionRoleChannelReducer } from './permissionChannel/permissionRoleChannel.slice';
import { PERSONAL_REMINDERS_FEATURE_KEY, personalRemindersReducer } from './personalReminders/personalReminders.slice';
import { pinMessageReducer } from './pinMessages/pinMessage.slice';
import { PLAN_LIMIT_FEATURE_KEY, planLimitReducer } from './planLimit/planLimit.slice';
import { OVERRIDDEN_POLICIES_FEATURE_KEY, overriddenPoliciesReducer } from './policies/overriddenPolicies.slice';
import { POLLS_FEATURE_KEY, pollsReducer } from './polls/polls.slice';
import { QUICK_MENU_FEATURE_KEY, quickMenuReducer } from './quickMenu/quickMenu.slice';
import { QUICK_REACTION_FEATURE_KEY, quickReactionReducer } from './quickReaction/quickReaction.slice';
import { REPORT_MESSAGE_FEATURE_KEY, reportMessageReducer } from './reportMessage/reportMessage.slice';
import { IsShowReducer, RolesClanReducer, roleIdReducer } from './roleclan/roleclan.slice';
import { SEARCH_MESSAGES_FEATURE_KEY, searchMessageReducer } from './searchmessages/searchmessage.slice';
import { settingStickerReducer } from './settingSticker/settingSticker.slice';
import { groupCallReducer } from './slices/groupCall.slice';
import { LIVE_STREAM_FEATURE_KEY, liveStreamReducer } from './stream/liveStream.slice';
import { usersStreamReducer } from './stream/usersStream.slice';
import { videoStreamReducer } from './stream/videoStream.slice';
import { systemMessageReducer } from './systemMessages/systemMessage.slice';
import { threadsReducer } from './threads/threads.slice';
import { toastListenerMiddleware } from './toasts/toasts.listener';
import { TOASTS_FEATURE_KEY, toastsReducer } from './toasts/toasts.slice';
import { topicsReducer } from './topicDiscussion/topicDiscussions.slice';
import { voiceReducer } from './voice/voice.slice';
import { TRANSACTION_HISTORY_FEATURE_KEY, transactionHistoryReducer } from './wallet/transactionHistory.slice';
import { WALLET_FEATURE_KEY, walletReducer, walletVaultListenerMiddleware } from './wallet/wallet.slice';
import { captureAndScrubLegacyWalletStorage } from './wallet/walletVault';
import { integrationWebhookReducer } from './webhook/webhook.slice';
const persistedDecorationsReducer = persistReducer(
	{
		key: DECORATIONS_FEATURE_KEY,
		storage,
		whitelist: DECORATIONS_PERSISTED_KEYS,
		transforms: [decorationsPersistTransform],
		stateReconciler: reconcileRehydratedDecorations
	},
	decorationsReducer
);

const persistedPollsReducer = persistReducer(
	{
		key: 'polls',
		storage
	},
	pollsReducer
);

const persistedReducer = persistReducer(
	{
		key: 'auth',
		storage: createAuthPersistStorage(storage)
	},
	authReducer
);

const persistedClansReducer = persistReducer(
	{
		key: 'clans',
		storage,
		blacklist: ['invitePeople', 'checkJoinList']
	},
	clansReducer
);

const persistedAppReducer = persistReducer(
	{
		key: 'apps',
		storage,
		blacklist: [
			'loadingMainMobile',
			'isFromFcmMobile',
			'hasInternetMobile',
			'isShowChatStream',
			'isShowCanvas',
			'isShowSettingFooter',
			'isShowWelcomeMobile',
			'history',
			'isOpenRecommand',
			'quickReactionEmoji',
			'isQuickReactionEnabled'
		]
	},
	appReducer
);

const persistedQuickReactionReducer = persistReducer(
	{
		key: QUICK_REACTION_FEATURE_KEY,
		storage
	},
	quickReactionReducer
);

const persistedEmojiSuggestionReducer = persistReducer(
	{
		key: 'suggestionemoji',
		storage
	},
	emojiSuggestionReducer
);

const persistedEmojiRecentReducer = persistReducer(
	{
		key: 'emojiRecent',
		storage,
		whitelist: EMOJI_RECENT_PERSISTED_KEYS,
		stateReconciler: reconcileRehydratedEmojiRecent
	},
	emojiRecentReducer
);

const persistedCatReducer = persistReducer(
	{
		key: 'categories',
		storage
	},
	categoriesReducer
);
const channelsTransform = createTransform(
	(inboundState: ChannelsState) => inboundState,

	(outboundState: ChannelsState) => ({
		...outboundState,
		byClans: Object.fromEntries(
			Object.entries(outboundState.byClans).map(([clanId, clan]) => [
				clanId,
				{
					...clan,
					fetchChannelSuccess: false
				}
			])
		)
	})
);
const persistedChannelReducer = persistReducer(
	{
		key: 'channels',
		storage,
		blacklist: ['request', 'previousChannels', 'showScrollDownButton', 'scrollPosition'],
		transforms: [channelsTransform]
	},
	channelsReducer
);

const persistedRecentChannelsReducer = persistReducer(
	{
		key: RECENT_CHANNELS_FEATURE_KEY,
		storage
	},
	recentChannelsReducer
);

const persistedThreadReducer = persistReducer(
	{
		key: 'threads',
		storage,
		blacklist: ['isShowCreateThread', 'isThreadModalVisible', 'isFocusThreadBox']
	},
	threadsReducer
);

const persistedListchannelsByUserReducer = persistReducer(
	{
		key: 'listchannelbyusers',
		storage,
		blacklist: ['channelDetails']
	},
	listchannelsByUserReducer
);

const persistedRolesClanReducer = persistReducer(
	{
		key: 'rolesclan',
		storage
	},
	RolesClanReducer
);

const persistedEventMngtReducer = persistReducer(
	{
		key: 'eventmanagement',
		storage,
		blacklist: ['ongoingEvent', 'showModalEvent', 'showModalDetailEvent']
	},
	eventManagementReducer
);

const persistedPinMsgReducer = persistReducer(
	{
		key: 'pinmessages',
		storage,
		blacklist: ['isPinModalVisible']
	},
	pinMessageReducer
);

const persistedDefaultNotiCatReducer = persistReducer(
	{
		key: 'defaultnotificationcategory',
		storage
	},
	defaultNotificationCategoryReducer
);

const persistedsettingClanStickerReducer = persistReducer(
	{
		key: 'settingSticker',
		storage,
		blacklist: ['hasGrandchildModal']
	},
	settingStickerReducer
);

const persistedOnboardingReducer = persistReducer(
	{
		key: ONBOARDING_FEATURE_KEY,
		storage,
		whitelist: ['keepAnswers', 'answerByClanId']
	},
	onboardingReducer
);
const persistedComunityReducer = persistReducer(
	{
		key: COMUNITY_FEATURE_KEY,
		storage
	},
	comunityReducer
);

const persistedAudioPlayerReducer = persistReducer(
	{
		key: AUDIO_PLAYER_FEATURE_KEY,
		storage,
		whitelist: ['volume']
	},
	audioPlayerReducer
);

const persistedChannelAppReducer = persistReducer(
	{
		key: CHANNEL_APP,
		storage,
		whitelist: ['position', 'size', 'prePosition', 'preSize']
	},
	channelAppReducer
);

const persistedCompose = persistReducer(
	{
		key: COMPOSE_FEATURE_KEY,
		storage
	},
	composeReducer
);

const persistedWalletStore = persistReducer(
	{
		key: WALLET_FEATURE_KEY,
		storage,
		whitelist: ['wallet', 'isEnabled']
	},
	walletReducer
);

const persistedActivitiesReducer = persistReducer(
	{
		key: ACTIVITIES_API_FEATURE_KEY,
		storage,
		whitelist: ['isActivityTrackingEnabled']
	},
	activitiesAPIReducer
);

const persistedChannelMetaReducer = persistReducer(
	{
		key: 'channelmeta',
		storage,
		blacklist: ['entities', 'ids', 'manuallyUnreadChannelIds', 'manualUnreadMarkerIds']
	},
	channelMetaReducer
);

const persistedFcmReducer = persistReducer(
	{
		key: 'fcm',
		storage
	},
	fcmReducer
);

const persistedAccountReducer = persistReducer(
	{
		key: ACCOUNT_FEATURE_KEY,
		storage,
		blacklist: ['isProfileLoadedFromServer']
	},
	accountReducer
);

const persistedSettingUserReducer = persistReducer(
	{
		key: SETTING_USER_FEATURE_KEY,
		storage,
		stateReconciler: reconcileRehydratedSettings
	},
	settingUserReducer
);

const reducer = {
	app: persistedAppReducer,
	dashboard: dashboardReducer,
	[DECORATIONS_FEATURE_KEY]: persistedDecorationsReducer,
	[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer,
	account: persistedAccountReducer,
	auth: persistedReducer,
	attachments: attachmentReducer,
	gallery: galleryReducer,
	channelMedia: channelMediaReducer,
	clans: persistedClansReducer,
	channels: persistedChannelReducer,
	[RECENT_CHANNELS_FEATURE_KEY]: persistedRecentChannelsReducer,
	channelmeta: persistedChannelMetaReducer,
	settingSticker: persistedsettingClanStickerReducer,
	allUsersByAddChannel: userChannelsReducer,
	listchannelbyusers: persistedListchannelsByUserReducer,
	listpermissionroleschannel: permissionRoleChannelReducer,
	channelMembers: channelMembersReducer,
	threads: persistedThreadReducer,
	topicdiscussions: topicsReducer,
	[SEARCH_MESSAGES_FEATURE_KEY]: searchMessageReducer,
	messages: messagesReducer,
	categories: persistedCatReducer,
	rolesclan: persistedRolesClanReducer,
	eventmanagement: persistedEventMngtReducer,
	usersClan: usersClanReducer,
	[POLICIES_FEATURE_KEY]: policiesReducer,
	userClanProfile: userClanProfileReducer,
	friends: friendsReducer,
	direct: directReducer,
	roleId: roleIdReducer,
	[OVERRIDDEN_POLICIES_FEATURE_KEY]: overriddenPoliciesReducer,
	notificationsetting: notificationSettingReducer,
	pinmessages: persistedPinMsgReducer,
	defaultnotificationclan: defaultNotificationClanReducer,
	defaultnotificationcategory: persistedDefaultNotiCatReducer,
	notichannelcategorysetting: channelCategorySettingReducer,
	invite: inviteReducer,
	isshow: IsShowReducer,
	forwardmessage: popupForwardReducer,
	notification: notificationReducer,
	voice: voiceReducer,
	usersstream: usersStreamReducer,
	videostream: videoStreamReducer,
	[LIVE_STREAM_FEATURE_KEY]: liveStreamReducer,
	channelApp: persistedChannelAppReducer,
	canvasapi: canvasAPIReducer,
	activitiesapi: persistedActivitiesReducer,
	auditlog: auditLogReducer,
	audiocall: audioCallReducer,
	fcm: persistedFcmReducer,
	auditlogfilter: auditLogFilterReducer,
	references: referencesReducer,
	reaction: reactionReducer,
	suggestionEmoji: persistedEmojiSuggestionReducer,
	emojiRecent: persistedEmojiRecentReducer,
	gifs: gifsReducer,
	gifsStickersEmojis: gifsStickerEmojiReducer,
	dragAndDrop: dragAndDropReducer,
	[ERRORS_FEATURE_KEY]: errorsReducer,
	[TOASTS_FEATURE_KEY]: toastsReducer,
	integrationWebhook: integrationWebhookReducer,
	integrationClanWebhook: integrationClanWebhookReducer,
	adminApplication: adminApplicationReducer,
	systemMessages: systemMessageReducer,
	giveCoffee: giveCoffeeReducer,
	[REPORT_MESSAGE_FEATURE_KEY]: reportMessageReducer,
	settingClanChannel: settingChannelReducer,
	[ONBOARDING_FEATURE_KEY]: persistedOnboardingReducer,
	dmcall: DMCallReducer,
	[E2EE_FEATURE_KEY]: e2eeReducer,
	[EMBED_MESSAGE]: embedReducer,
	[MESSAGE_TRANSLATION_FEATURE_KEY]: messageTranslationReducer,
	[COMPOSE_FEATURE_KEY]: persistedCompose,
	groupCall: groupCallReducer,
	[QUICK_MENU_FEATURE_KEY]: quickMenuReducer,
	[QUICK_REACTION_FEATURE_KEY]: persistedQuickReactionReducer,
	[COMUNITY_FEATURE_KEY]: persistedComunityReducer,
	[TRANSACTION_HISTORY_FEATURE_KEY]: transactionHistoryReducer,
	[WALLET_FEATURE_KEY]: persistedWalletStore,
	[USER_STATUS_FEATURE_KEY]: statusReducer,
	[DEVICES_FEATURE_KEY]: devicesReducer,
	[POLLS_FEATURE_KEY]: persistedPollsReducer,
	[AUDIO_PLAYER_FEATURE_KEY]: persistedAudioPlayerReducer,
	[CDN_SIGNATURE_FEATURE_KEY]: cdnSignatureReducer,
	[SETTING_USER_FEATURE_KEY]: persistedSettingUserReducer,
	[PERSONAL_REMINDERS_FEATURE_KEY]: personalRemindersReducer,
	[PLAN_LIMIT_FEATURE_KEY]: planLimitReducer
};

let storeInstance = configureStore({
	reducer
});

let storeCreated = false;

// Event-based "store ready" promise replaces 100ms polling in getStoreAsync — single shared awaiter, no background timers.
let _resolveStoreReady: ((store: typeof storeInstance) => void) | null = null;
const _storeReadyPromise: Promise<typeof storeInstance> = new Promise((resolve) => {
	_resolveStoreReady = resolve;
});

// Singleton guards — prevent duplicate listener registration on HMR / repeated initStore calls.
let _storageListenerActive = false;
let _sessionSyncCleanup: (() => void) | null = null;
let _friendSyncCleanup: (() => void) | null = null;

export type RootState = ReturnType<typeof storeInstance.getState>;

export type PreloadedRootState = RootState | undefined;

const isDev = process.env.NX_ENV === 'development';

const thunkNameLogger = () => (next: any) => (action: any) => {
	const isThunk = typeof action.type === 'string' && action.type.includes('/');
	if (isThunk) {
		const [slice, actionName, status] = action.type.split('/');
		if (status === 'pending') {
			console.warn(`🚀 : ${slice}/${actionName}`);
		}
	}

	return next(action);
};

export const initStore = (mezon: MezonContextValue, preloadedState?: PreloadedRootState) => {
	const store = configureStore({
		reducer,
		devTools: false,
		preloadedState,
		middleware: (getDefaultMiddleware) => {
			const base = getDefaultMiddleware({
				thunk: {
					extraArgument: { mezon }
				},
				immutableCheck: false,
				serializableCheck: false
			});

			const withListeners = base.prepend(
				errorListenerMiddleware.middleware,
				toastListenerMiddleware.middleware,
				walletVaultListenerMiddleware.middleware,
				authLogoutCleanupListenerMiddleware.middleware
			);

			if (isDev) {
				return withListeners.prepend(thunkNameLogger);
			}

			return withListeners;
		}
	});
	storeInstance = store;
	storeCreated = true;
	_resolveStoreReady?.(store);
	setEmojiSourceResolver((emojiId) => selectEmojiSrcById(store.getState(), emojiId));

	import('./badge/badgeService').then(({ badgeService }) => {
		badgeService.init(store.dispatch, store.getState);
	});

	captureAndScrubLegacyWalletStorage();
	setAuthPersistPaused(false);

	const persistor = persistStore(store);

	if (typeof window !== 'undefined' && !_storageListenerActive) {
		setupAuthStorageSync(() => storeInstance.getState().auth?.session);
		_storageListenerActive = true;
	}

	_sessionSyncCleanup?.();
	_sessionSyncCleanup = setupSessionSyncListener(store);

	if (!_friendSyncCleanup) {
		_friendSyncCleanup = initFriendRelationCrossTabSync(store.dispatch);
	}

	return { store, persistor };
};

export type Store = typeof storeInstance;

export type AppThunkDispatch = ThunkDispatch<RootState, unknown, UnknownAction>;

export type AppDispatch = typeof storeInstance.dispatch & AppThunkDispatch;

export const getStore = () => {
	return storeInstance;
};

export const getStoreAsync = async (timeoutMs = 5000): Promise<Store> => {
	if (storeCreated) {
		return storeInstance;
	}
	return new Promise<Store>((resolve, reject) => {
		const deadline = setTimeout(() => {
			reject(new Error('[getStoreAsync] Store initialization timed out'));
		}, timeoutMs);
		_storeReadyPromise.then((store) => {
			clearTimeout(deadline);
			resolve(store as Store);
		});
	});
};

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
