import { captureSentryError } from '@mezon/logger';
import { DEFAULT_THEME, THEME_NAMES, type ThemeName } from '@mezon/themes';
import type { LoadingStatus } from '@mezon/utils';
import { isRealClanId } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import { ChannelType } from 'mezon-js';
import { badgeService } from '../badge/badgeService';
import { clearApiCallTracker } from '../cache-metadata';
import { channelMembersActions } from '../channelmembers/channel.members';
import { selectClanMembersReconnectTargetPages, usersClanActions } from '../clanMembers/clan.members';
import { clansActions } from '../clans/clans.slice';
import { directActions } from '../direct/direct.slice';
import { sleep } from '../helpers';
import { createCachedSelector, messagesActions } from '../messages/messages.slice';
import { overriddenPoliciesActions } from '../policies/overriddenPolicies.slice';
import type { RootState } from '../store';
import { usersStreamActions } from '../stream/usersStream.slice';
import { voiceActions } from '../voice/voice.slice';

export const APP_FEATURE_KEY = 'app';

const getInitialTheme = (): ThemeName => {
	try {
		if (typeof localStorage === 'undefined') return DEFAULT_THEME;
		const currentTheme = localStorage.getItem('current-theme');
		if (currentTheme && THEME_NAMES.includes(currentTheme as ThemeName)) return currentTheme as ThemeName;

		if (!currentTheme) {
			const appState = JSON.parse(localStorage.getItem('persist:apps') || '{}');
			const serializedTheme = appState?.themeApp ?? appState?.theme;
			let legacyTheme = serializedTheme;
			if (typeof serializedTheme === 'string') {
				try {
					legacyTheme = JSON.parse(serializedTheme);
				} catch {
					legacyTheme = serializedTheme;
				}
			}
			if (typeof legacyTheme === 'string' && THEME_NAMES.includes(legacyTheme as ThemeName)) {
				localStorage.setItem('current-theme', legacyTheme);
				return legacyTheme as ThemeName;
			}
		}
	} catch {
		// Ignore invalid persisted state and use the default theme.
	}

	return DEFAULT_THEME;
};

const REFRESH_APP_CONFIG = {
	maxAttempts: 5,
	windowMs: 60000,
	cooldownMs: 30000
};

const JOIN_CLAN_SETTLE_MS = 2000;

let refreshAttempts: number[] = [];
let cooldownUntil: number | null = null;
let refreshInFlight = false;
let refreshCoalesceRequested = false;
let refreshGeneration = 0;

const canRefreshApp = (): { allowed: boolean; reason?: string } => {
	const now = Date.now();

	if (cooldownUntil && now < cooldownUntil) {
		return { allowed: false, reason: `Cooldown active. Wait ${Math.ceil((cooldownUntil - now) / 1000)}s` };
	}

	if (cooldownUntil && now >= cooldownUntil) {
		cooldownUntil = null;
		refreshAttempts = [];
	}

	refreshAttempts = refreshAttempts.filter((time) => now - time < REFRESH_APP_CONFIG.windowMs);

	if (refreshAttempts.length >= REFRESH_APP_CONFIG.maxAttempts) {
		cooldownUntil = now + REFRESH_APP_CONFIG.cooldownMs;
		return {
			allowed: false,
			reason: `Max ${REFRESH_APP_CONFIG.maxAttempts} attempts reached. Cooldown ${REFRESH_APP_CONFIG.cooldownMs / 1000}s`
		};
	}

	return { allowed: true };
};

const trackRefreshAttempt = () => {
	refreshAttempts.push(Date.now());
};

const isStaleRefresh = (gen: number) => gen !== refreshGeneration;

let refreshAfterCooldownTimer: ReturnType<typeof setTimeout> | null = null;

const yieldToMain = (): Promise<void> =>
	new Promise((resolve) => {
		if (typeof MessageChannel === 'undefined') {
			resolve();
			return;
		}
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(undefined);
	});

export interface showSettingFooterProps {
	status: boolean;
	initTab: string;
	profileInitTab: string;
	clanId: string;
	isUserProfile?: boolean;
}

export type VoiceCallPipAutoOpen = 'never' | 'always';

export type VoiceCallEffect = 'showRaisedHands' | 'raiseHandSound' | 'showEmojiReactions' | 'reactionSound';

export type VoiceCallEffects = Record<VoiceCallEffect, boolean>;

export const DEFAULT_VOICE_CALL_EFFECTS: VoiceCallEffects = {
	showRaisedHands: true,
	raiseHandSound: true,
	showEmojiReactions: true,
	reactionSound: true
};

export interface AppState {
	themeApp: ThemeName;
	currentLanguage: 'en' | 'vi';
	loadingStatus: LoadingStatus;
	error?: string | null;
	isShowMemberList: boolean;
	isShowChatStream: boolean;
	isShowChatVoice: boolean;
	chatStreamWidth: number;
	isShowCanvas: boolean;
	isShowMemberListDM: boolean;
	isUseProfileDM: boolean;
	initialPath?: string;
	initialParams?: Record<string, string>;
	closeMenu: boolean;
	statusMenu: boolean;
	hiddenBottomTabMobile: boolean;
	hasInternetMobile: boolean;
	loadingMainMobile: boolean;
	isFromFcmMobile: boolean;
	isShowSettingFooter: showSettingFooterProps;
	isShowPopupQuickMess: boolean;
	categoryChannelOffsets: { [key: number]: number };
	isShowWelcomeMobile: boolean;
	isShowUpdateUsername: boolean;
	isTimelineViewMode: boolean;
	autoStart: boolean;
	hardwareAcceleration: boolean;
	isMediaChannelViewMode: boolean;
	autoHidden: boolean;
	isQuickReply: boolean;
	quickReactionEmoji: { id: string; shortname: string } | null;
	isQuickReactionEnabled: boolean;
	voiceUserVolumes: Record<string, number>;
	voiceCallPipAutoOpen: VoiceCallPipAutoOpen;
	voiceCallEffects: VoiceCallEffects;
	isQuickEventDefault: boolean;
}

const getInitialLanguage = (): 'en' | 'vi' => {
	if (typeof window !== 'undefined') {
		try {
			const storedLang = localStorage.getItem('i18nextLng');
			if (storedLang === 'vi' || storedLang === 'en') {
				return storedLang;
			}
		} catch {
			void 0;
		}
		const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (timezone === 'Asia/Ho_Chi_Minh' || timezone === 'Asia/Saigon') {
			return 'vi';
		}

		const browserLang = navigator.language.toLowerCase();
		if (browserLang.startsWith('vi')) {
			return 'vi';
		}
	}
	return 'en';
};

export const initialAppState: AppState = {
	loadingStatus: 'not loaded',
	themeApp: getInitialTheme(),
	currentLanguage: getInitialLanguage(),
	isShowMemberList: true,
	isShowChatStream: false,
	isShowChatVoice: false,
	chatStreamWidth: 0,
	isShowCanvas: true,
	isShowMemberListDM: true,
	isUseProfileDM: true,
	initialPath: '/',
	initialParams: {},
	closeMenu: false,
	statusMenu: true,
	hiddenBottomTabMobile: false,
	hasInternetMobile: true,
	loadingMainMobile: false,
	isFromFcmMobile: false,
	isShowSettingFooter: { status: false, initTab: 'Account', isUserProfile: true, profileInitTab: 'USER_SETTING', clanId: '' },
	isShowPopupQuickMess: false,
	categoryChannelOffsets: {},
	isShowWelcomeMobile: true,
	isShowUpdateUsername: false,
	isTimelineViewMode: false,
	isMediaChannelViewMode: false,
	autoStart: false,
	hardwareAcceleration: true,
	autoHidden: false,
	isQuickReply: false,
	quickReactionEmoji: null,
	isQuickReactionEnabled: true,
	voiceUserVolumes: {},
	voiceCallPipAutoOpen: 'never',
	voiceCallEffects: DEFAULT_VOICE_CALL_EFFECTS,
	isQuickEventDefault: false
};

export const refreshApp = createAsyncThunk('app/refreshApp', async (_, thunkAPI) => {
	if (refreshInFlight) {
		refreshCoalesceRequested = true;
		refreshGeneration += 1;
		console.warn('[refreshApp] coalesced');
		return { skipped: true, reason: 'coalesced' as const };
	}

	const { allowed, reason } = canRefreshApp();

	if (!allowed) {
		console.warn('[refreshApp] Rate limited:', reason);
		// The joins are what put a reconnected socket back on the clan and DM streams; skipped, it stays open
		// and gets no messages until a reload. The server takes a repeated join as a no-op, so they go out
		// now, and the rest of the refresh runs once the cooldown is over.
		const state = thunkAPI.getState() as RootState;
		const clanId = state?.clans?.currentClanId;
		thunkAPI.dispatch(directActions.joinDirectMessageSpace({ restart: true }));
		if (isRealClanId(clanId)) {
			thunkAPI.dispatch(clansActions.joinClan({ clanId, noCache: true }));
		}
		if (!refreshAfterCooldownTimer && cooldownUntil) {
			refreshAfterCooldownTimer = setTimeout(
				() => {
					refreshAfterCooldownTimer = null;
					if ((thunkAPI.getState() as RootState)?.auth?.isLogin) {
						thunkAPI.dispatch(refreshApp());
					}
				},
				Math.max(0, cooldownUntil - Date.now()) + 100
			);
		}
		return thunkAPI.rejectWithValue({ rateLimited: true, reason });
	}

	trackRefreshAttempt();
	refreshInFlight = true;
	const currentGeneration = ++refreshGeneration;

	try {
		const state = thunkAPI.getState() as RootState;

		if (!state) {
			throw Error('refresh app error: state does not init');
		}

		clearApiCallTracker();
		const isClanView = isRealClanId(state?.clans?.currentClanId);
		const currentChannelId = state.channels?.byClans[state.clans?.currentClanId as string]?.currentChannelId;
		const currentDirectId = state.direct?.currentDirectMessageId;
		const currentClanId = state.clans?.currentClanId;
		const savedMemberPages = isClanView && currentClanId ? selectClanMembersReconnectTargetPages(state, currentClanId) : 1;
		thunkAPI.dispatch(usersClanActions.markAllCachedClansStaleForReconnect());
		const path = window.location.pathname;

		let channelId = null;
		let clanId = null;
		if (currentChannelId && path.includes(`/${currentChannelId}`)) {
			clanId = currentClanId;
			channelId = currentChannelId;
		} else if (currentDirectId && path.includes(`/${currentDirectId}`)) {
			clanId = '0';
			channelId = currentDirectId;
		}
		thunkAPI.dispatch(clansActions.clearJoinList());

		const joinPromises: Promise<unknown>[] = [thunkAPI.dispatch(directActions.joinDirectMessageSpace({ restart: true }))];
		if (isClanView && currentClanId) {
			joinPromises.push(thunkAPI.dispatch(clansActions.joinClan({ clanId: currentClanId, noCache: true })));
		}
		await Promise.allSettled(joinPromises);
		if (isStaleRefresh(currentGeneration)) {
			console.warn('[refreshApp] aborted stale generation');
			return { skipped: true, reason: 'stale' as const };
		}

		await sleep(JOIN_CLAN_SETTLE_MS);
		if (isStaleRefresh(currentGeneration)) {
			console.warn('[refreshApp] aborted stale generation');
			return { skipped: true, reason: 'stale' as const };
		}

		if (channelId) {
			thunkAPI.dispatch(
				messagesActions.fetchMessages({
					clanId: clanId || '',
					channelId,
					isFetchingLatestMessages: true,
					isClearMessage: true,
					noCache: true
				})
			);

			if (isRealClanId(clanId)) {
				thunkAPI.dispatch(overriddenPoliciesActions.fetchMaxChannelPermission({ clanId, channelId, noCache: true }));
				const currentChannel = state.channels?.byClans?.[clanId]?.entities?.entities?.[channelId];
				if (!currentChannel?.channel_private) {
					thunkAPI.dispatch(channelMembersActions.checkBanInChannel({ clanId, channelId, noCache: true }));
				}
			}
		}

		await yieldToMain();
		if (isStaleRefresh(currentGeneration)) {
			console.warn('[refreshApp] aborted stale generation');
			return { skipped: true, reason: 'stale' as const };
		}

		const fetchClansPromise = thunkAPI.dispatch(clansActions.fetchClans({}));

		if (isClanView && currentClanId) {
			await yieldToMain();
			if (isStaleRefresh(currentGeneration)) {
				console.warn('[refreshApp] aborted stale generation');
				return { skipped: true, reason: 'stale' as const };
			}

			const postJoinState = thunkAPI.getState() as RootState;
			const clanAfterJoin = postJoinState.usersClan?.byClans?.[currentClanId];
			const needsReconcile =
				savedMemberPages > 1 || !clanAfterJoin || clanAfterJoin.staleForReconnect || (clanAfterJoin.page ?? 1) < savedMemberPages;
			if (needsReconcile) {
				thunkAPI.dispatch(usersClanActions.reconcileClanMembersAfterReconnect({ clanId: currentClanId, targetPages: savedMemberPages }));
			}

			await yieldToMain();
			if (isStaleRefresh(currentGeneration)) {
				console.warn('[refreshApp] aborted stale generation');
				return { skipped: true, reason: 'stale' as const };
			}

			thunkAPI.dispatch(
				voiceActions.fetchVoiceChannelMembers({
					clanId: currentClanId ?? '',
					channelId: '',
					channelType: ChannelType.CHANNEL_TYPE_MEZON_VOICE
				})
			);
			thunkAPI.dispatch(
				usersStreamActions.fetchStreamChannelMembers({
					clanId: currentClanId ?? '',
					channelId: '0',
					channelType: ChannelType.CHANNEL_TYPE_STREAMING,
					noCache: true
				})
			);
		}

		await yieldToMain();
		if (isStaleRefresh(currentGeneration)) {
			console.warn('[refreshApp] aborted stale generation');
			return { skipped: true, reason: 'stale' as const };
		}

		await Promise.allSettled([fetchClansPromise]);
		if (isStaleRefresh(currentGeneration)) {
			console.warn('[refreshApp] aborted stale generation');
			return { skipped: true, reason: 'stale' as const };
		}

		badgeService.onReconnect();
		if (isRealClanId(currentClanId)) {
			badgeService.syncClanBadge(currentClanId);
		}

		return { skipped: false as const };
	} catch (error) {
		captureSentryError(error, 'app/refreshApp');
		return thunkAPI.rejectWithValue(error);
	} finally {
		refreshInFlight = false;
		if (refreshCoalesceRequested) {
			refreshCoalesceRequested = false;
			thunkAPI.dispatch(refreshApp());
		}
	}
});

export const appSlice = createSlice({
	name: APP_FEATURE_KEY,
	initialState: initialAppState,
	reducers: {
		setTheme: (state, action) => {
			state.themeApp = action.payload;
		},
		setVoiceCallPipAutoOpen: (state, action: PayloadAction<VoiceCallPipAutoOpen>) => {
			state.voiceCallPipAutoOpen = action.payload;
		},
		setIsQuickEventDefault: (state, action: PayloadAction<boolean>) => {
			state.isQuickEventDefault = action.payload;
		},
		toggleVoiceCallEffect: (state, action: PayloadAction<VoiceCallEffect>) => {
			const effects = { ...DEFAULT_VOICE_CALL_EFFECTS, ...state.voiceCallEffects };
			effects[action.payload] = !effects[action.payload];
			state.voiceCallEffects = effects;
		},
		setLanguage: (state, action) => {
			state.currentLanguage = action.payload;
		},
		setIsShowMemberList: (state, action) => {
			state.isShowMemberList = action.payload;
		},
		toggleIsShowMemberList: (state) => {
			state.isShowMemberList = !state.isShowMemberList;
		},
		setIsShowChatStream: (state, action) => {
			state.isShowChatStream = action.payload;
		},
		setIsShowChatVoice: (state, action) => {
			state.isShowChatVoice = action.payload;
		},
		setChatStreamWidth: (state, action) => {
			state.chatStreamWidth = action.payload;
		},
		setIsShowCanvas: (state, action) => {
			state.isShowCanvas = action.payload;
		},
		setInitialPath: (state, action) => {
			state.initialPath = action.payload;
		},
		setInitialParams: (state, action) => {
			state.initialParams = action.payload;
		},
		setCloseMenu: (state, action) => {
			state.closeMenu = action.payload;
		},
		setIsShowMemberListDM: (state, action) => {
			state.isShowMemberListDM = action.payload;
		},
		setIsUseProfileDM: (state, action) => {
			state.isUseProfileDM = action.payload;
		},
		setStatusMenu: (state, action) => {
			state.statusMenu = action.payload;
		},

		setHiddenBottomTabMobile: (state, action) => {
			state.hiddenBottomTabMobile = action.payload;
		},
		setHasInternetMobile: (state, action) => {
			state.hasInternetMobile = action.payload;
		},
		setLoadingMainMobile: (state, action) => {
			state.loadingMainMobile = action.payload;
		},
		setIsFromFCMMobile: (state, action) => {
			state.isFromFcmMobile = action.payload;
		},
		setIsShowSettingFooterStatus: (state, action) => {
			state.isShowSettingFooter = {
				...state.isShowSettingFooter,
				...(action.payload ? {} : { initTab: 'Account', isUserProfile: true }),
				status: action.payload
			};
		},
		setIsShowSettingFooterInitTab: (state, action) => {
			state.isShowSettingFooter = {
				...state.isShowSettingFooter,
				initTab: action.payload
			};
		},

		setIsShowSettingProfileInitTab: (state, action) => {
			state.isShowSettingFooter = {
				...state.isShowSettingFooter,
				profileInitTab: action.payload
			};
		},

		setClanIdSettingProfile: (state, action) => {
			state.isShowSettingFooter = {
				...state.isShowSettingFooter,
				clanId: action.payload
			};
		},

		setIsUserProfile: (state, action) => {
			state.isShowSettingFooter = {
				...state.isShowSettingFooter,
				isUserProfile: action.payload
			};
		},
		setIsShowPopupQuickMess: (state, action) => {
			state.isShowPopupQuickMess = action.payload;
		},
		setIsShowWelcomeMobile: (state, action) => {
			state.isShowWelcomeMobile = action.payload;
		},

		setIsShowUpdateUsername: (state, action) => {
			state.isShowUpdateUsername = action.payload;
		},
		setTimelineViewMode: (state, action: PayloadAction<boolean>) => {
			state.isTimelineViewMode = action.payload;
		},
		toggleHardwareAcceleration: (state) => {
			state.hardwareAcceleration = !state.hardwareAcceleration;
		},
		setMediaChannelViewMode: (state, action: PayloadAction<boolean>) => {
			state.isMediaChannelViewMode = action.payload;
			if (action.payload) {
				state.isTimelineViewMode = false;
			}
		},
		toggleAutoStart: (state) => {
			state.autoStart = state.autoStart === undefined ? false : !state.autoStart;
		},
		toggleAutoHidden: (state) => {
			state.autoHidden = state.autoHidden === undefined ? true : !state.autoHidden;
		},
		toggleIsQuickReply: (state) => {
			state.isQuickReply = !state.isQuickReply;
		},
		setQuickReactionEmoji: (state, action: PayloadAction<{ id: string; shortname: string }>) => {
			state.quickReactionEmoji = action.payload;
		},
		toggleIsQuickReactionEnabled: (state) => {
			state.isQuickReactionEnabled = !(state.isQuickReactionEnabled ?? true);
		},
		setVoiceUserVolume: (state, action: PayloadAction<{ userId: string; percent: number }>) => {
			const { userId } = action.payload;
			if (!userId) return;
			const percent = Math.round(Math.min(150, Math.max(0, action.payload.percent)));
			if (!state.voiceUserVolumes) {
				state.voiceUserVolumes = {};
			}
			if (percent === 100) {
				delete state.voiceUserVolumes[userId];
			} else {
				state.voiceUserVolumes[userId] = percent;
			}
		}
	}
});

/*
 * Export reducer for store configuration.
 */
export const appReducer = appSlice.reducer;

export const appActions = { ...appSlice.actions, refreshApp };

export const getAppState = (rootState: { [APP_FEATURE_KEY]: AppState }): AppState => rootState[APP_FEATURE_KEY];

export const selectAllApp = createSelector(getAppState, (state: AppState) => state);

export const selectTheme = createSelector(getAppState, (state: AppState) => state.themeApp);

export const selectCurrentLanguage = createSelector(getAppState, (state: AppState) => state.currentLanguage || 'en');

export const selectVoiceCallPipAutoOpen = createSelector(getAppState, (state: AppState) => state.voiceCallPipAutoOpen ?? 'never');

export const selectIsQuickEventDefault = createSelector(getAppState, (state: AppState) => state.isQuickEventDefault ?? false);

export const selectVoiceCallEffects = createSelector(
	(rootState: { [APP_FEATURE_KEY]: AppState }) => getAppState(rootState).voiceCallEffects,
	(effects): VoiceCallEffects => ({ ...DEFAULT_VOICE_CALL_EFFECTS, ...effects })
);

export const selectIsShowMemberList = createSelector(getAppState, (state: AppState) => state.isShowMemberList);

export const selectIsShowChatStream = createSelector(getAppState, (state: AppState) => state.isShowChatStream);
export const selectIsShowChatVoice = createSelector(getAppState, (state: AppState) => state.isShowChatVoice);

export const selectChatStreamWidth = createSelector(getAppState, (state: AppState) => state.chatStreamWidth);

export const selectIsShowCanvas = createSelector(getAppState, (state: AppState) => state.isShowCanvas);

export const selectInitialPath = createCachedSelector(getAppState, (state: AppState) => state.initialPath);

export const selectCloseMenu = createSelector(getAppState, (state: AppState) => state.closeMenu);

export const selectIsShowMemberListDM = createSelector(getAppState, (state: AppState) => state.isShowMemberListDM);

export const selectIsUseProfileDM = createSelector(getAppState, (state: AppState) => state.isUseProfileDM);

export const selectStatusMenu = createSelector(getAppState, (state: AppState) => state.statusMenu);

export const selectHiddenBottomTabMobile = createSelector(getAppState, (state: AppState) => state.hiddenBottomTabMobile);

export const selectHasInternetMobile = createSelector(getAppState, (state: AppState) => state.hasInternetMobile);

export const selectLoadingMainMobile = createSelector(getAppState, (state: AppState) => state.loadingMainMobile);

export const selectIsFromFCMMobile = createSelector(getAppState, (state: AppState) => state.isFromFcmMobile);

export const selectIsShowSettingFooter = createSelector(getAppState, (state: AppState) => state.isShowSettingFooter);

export const selectIsShowPopupQuickMess = createSelector(getAppState, (state: AppState) => state.isShowPopupQuickMess);

export const selectIsShowWelcomeMobile = createSelector(getAppState, (state: AppState) => state.isShowWelcomeMobile);

export const selectIsShowUpdateUsername = createSelector(getAppState, (state: AppState) => state.isShowUpdateUsername);

export const selectTimelineViewMode = createSelector(getAppState, (state: AppState) => state.isTimelineViewMode);

export const selectAutoStart = createSelector(getAppState, (state: AppState) => state.autoStart);

export const selectHardwareAcceleration = createSelector(getAppState, (state: AppState) => state.hardwareAcceleration);
export const selectMediaChannelViewMode = createSelector(getAppState, (state: AppState) => state.isMediaChannelViewMode);

export const selectAutoHidden = createSelector(getAppState, (state: AppState) => state.autoHidden);
export const selectIsQuickReply = createSelector(getAppState, (state: AppState) => state.isQuickReply);
export const selectQuickReactionEmoji = createSelector(getAppState, (state: AppState) => state.quickReactionEmoji);
export const selectIsQuickReactionEnabled = createSelector(getAppState, (state: AppState) => state.isQuickReactionEnabled ?? true);

const EMPTY: Record<string, number> = Object.freeze({});

export const selectVoiceUserVolumes = createSelector(getAppState, (state: AppState) => state.voiceUserVolumes ?? EMPTY);

export const selectVoiceUserVolume = createSelector(
	[selectVoiceUserVolumes, (_: { [APP_FEATURE_KEY]: AppState }, userId: string) => userId],
	(volumes, userId) => volumes[userId] ?? 100
);
