import { isValidCdnChannelId } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { CDN_SIGNATURE_FEATURE_KEY, CdnSignatureState } from '../cdnSignature/cdnSignature.slice';
import { ensureCdnSignature } from '../cdnSignature/cdnSignature.slice';
import type { TranslateRichContent } from './translateApi';
import { hasE2EEContent, hasSpoilerMarkup, maskRichTextForTranslation, restoreRichTextFromTranslation, translateText } from './translateApi';

// Mirrors TypeMessage.ChatRemove (2) and TypeMessage.DeleteEphemeralMsg (15) in @mezon/utils
// without importing the @mezon/utils barrel into this standalone slice.
const CHAT_REMOVE_MESSAGE_CODE = 2;
const DELETE_EPHEMERAL_MESSAGE_CODE = 15;

export const MESSAGE_TRANSLATION_FEATURE_KEY = 'messageTranslation';
export const MAX_TRACKED_TRANSLATIONS = 200;

export interface TranslateTargetLanguage {
	code: string;
	label: string;
}

export const TRANSLATE_TARGET_LANGUAGES: readonly TranslateTargetLanguage[] = [
	{ code: 'en', label: 'English' },
	{ code: 'vi', label: 'Tiếng Việt' },
	{ code: 'ja', label: '日本語' },
	{ code: 'ko', label: '한국어' },
	{ code: 'zh', label: '中文 (简体)' },
	{ code: 'zh-tw', label: '中文 (繁體)' },
	{ code: 'fr', label: 'Français' },
	{ code: 'de', label: 'Deutsch' },
	{ code: 'es', label: 'Español' },
	{ code: 'pt', label: 'Português' },
	{ code: 'it', label: 'Italiano' },
	{ code: 'ru', label: 'Русский' },
	{ code: 'Ukrainian', label: 'Українська' },
	{ code: 'Polish', label: 'Polski' },
	{ code: 'Dutch', label: 'Nederlands' },
	{ code: 'Swedish', label: 'Svenska' },
	{ code: 'Belarusian', label: 'Беларуская' },
	{ code: 'Tatar', label: 'Татарча' },
	{ code: 'th', label: 'ไทย' },
	{ code: 'id', label: 'Bahasa Indonesia' },
	{ code: 'ms', label: 'Bahasa Melayu' },
	{ code: 'hi', label: 'हिन्दी' },
	{ code: 'ar', label: 'العربية' }
] as const;

const APP_LOCALE_TO_TRANSLATE_LANG: Record<string, string> = {
	en: 'en',
	vi: 'vi',
	ru: 'ru',
	es: 'es',
	de: 'de',
	it: 'it',
	pt: 'pt',
	fr: 'fr',
	jpn: 'ja',
	ja: 'ja',
	kr: 'ko',
	ko: 'ko',
	ukr: 'Ukrainian',
	uk: 'Ukrainian',
	swe: 'Swedish',
	sv: 'Swedish',
	blr: 'Belarusian',
	be: 'Belarusian',
	pl: 'Polish',
	nl: 'Dutch',
	tt: 'Tatar',
	zh: 'zh',
	'zh-cn': 'zh',
	'zh-hans': 'zh',
	'zh-tw': 'zh-tw',
	'zh-hant': 'zh-tw',
	th: 'th',
	id: 'id',
	ms: 'ms',
	hi: 'hi',
	ar: 'ar'
};

export const mapAppLocaleToTranslateLang = (appLocale?: string): string => {
	if (!appLocale || !appLocale.trim()) {
		return 'en';
	}
	const normalized = appLocale.trim().toLowerCase().replace(/_/g, '-');
	if (APP_LOCALE_TO_TRANSLATE_LANG[normalized]) {
		return APP_LOCALE_TO_TRANSLATE_LANG[normalized];
	}
	const base = normalized.split('-')[0];
	if (APP_LOCALE_TO_TRANSLATE_LANG[base]) {
		return APP_LOCALE_TO_TRANSLATE_LANG[base];
	}
	return 'en';
};

export type MessageTranslationStatus = 'idle' | 'loading' | 'succeeded' | 'failed';

export interface MessageTranslationEntry {
	sourceText: string;
	targetLang: string;
	status: MessageTranslationStatus;
	translatedText?: string;
	translatedContent?: TranslateRichContent;
	error?: string;
	visible: boolean;
	showingOriginal: boolean;
	requestId?: string;
	cache: Record<string, string>;
	contentCache: Record<string, TranslateRichContent | undefined>;
}

export interface MessageTranslationState {
	entities: Record<string, MessageTranslationEntry>;
	order: string[];
}

export const initialMessageTranslationState: MessageTranslationState = {
	entities: {},
	order: []
};

export interface TranslateMessagePayload {
	channelId?: string;
	messageId: string;
	text: string;
	targetLang: string;
	richContent?: TranslateRichContent;
	force?: boolean;
}

export type MessageTranslationTarget =
	| string
	| {
			channelId?: string;
			messageId: string;
	  };

export const makeMessageTranslationKey = (channelId: string | undefined, messageId: string): string =>
	channelId ? `${channelId}:${messageId}` : messageId;

const resolveTargetKey = (target: MessageTranslationTarget): string =>
	typeof target === 'string' ? target : makeMessageTranslationKey(target.channelId, target.messageId);

interface TranslateMessageResult {
	key: string;
	channelId?: string;
	messageId: string;
	sourceText: string;
	targetLang: string;
	translatedText: string;
	translatedContent?: TranslateRichContent;
	fromCache: boolean;
}

type RootStateWithTranslation = {
	[MESSAGE_TRANSLATION_FEATURE_KEY]?: MessageTranslationState;
	[CDN_SIGNATURE_FEATURE_KEY]?: CdnSignatureState;
	direct?: {
		currentDirectMessageId?: string | null;
		entities?: Record<string, { id?: string; e2ee?: number } | undefined>;
	};
	clans?: {
		currentClanId?: string | null;
	};
	channels?: {
		byClans?: Record<string, { currentChannelId?: string | null } | undefined>;
	};
	topicdiscussions?: {
		currentTopicId?: string | null;
	};
};

const resolveActiveChannelFallback = (state: RootStateWithTranslation): string | undefined => {
	const currentClanId = state.clans?.currentClanId;
	if (currentClanId && currentClanId !== '0' && !currentClanId.startsWith('-')) {
		const currentChannelId = state.channels?.byClans?.[currentClanId]?.currentChannelId;
		if (isValidCdnChannelId(currentChannelId)) {
			return currentChannelId;
		}
	}
	const currentDmId = state.direct?.currentDirectMessageId;
	if (isValidCdnChannelId(currentDmId)) {
		return currentDmId;
	}
	const dmEntityId = currentDmId ? state.direct?.entities?.[currentDmId]?.id : undefined;
	if (isValidCdnChannelId(dmEntityId)) {
		return dmEntityId;
	}
	return undefined;
};

const touchTrackedMessage = (state: MessageTranslationState, key: string) => {
	const existingIndex = state.order.indexOf(key);
	if (existingIndex !== -1) {
		state.order.splice(existingIndex, 1);
	}
	state.order.push(key);

	while (state.order.length > MAX_TRACKED_TRANSLATIONS) {
		const evictedKey = state.order.shift();
		if (evictedKey) {
			delete state.entities[evictedKey];
		}
	}
};

const deleteTrackedMessage = (state: MessageTranslationState, key: string) => {
	delete state.entities[key];
	const idx = state.order.indexOf(key);
	if (idx !== -1) {
		state.order.splice(idx, 1);
	}
};

export const translateMessage = createAsyncThunk<
	TranslateMessageResult,
	TranslateMessagePayload,
	{ state: RootStateWithTranslation; rejectValue: string }
>('messageTranslation/translateMessage', async ({ channelId, messageId, text, targetLang, richContent, force }, thunkAPI) => {
	const state = thunkAPI.getState();
	const isDmE2EE = Boolean(channelId && state.direct?.entities?.[channelId]?.e2ee);
	if (hasE2EEContent(richContent) || isDmE2EE) {
		return thunkAPI.rejectWithValue('Encrypted messages cannot be translated.');
	}
	if (hasSpoilerMarkup(richContent)) {
		return thunkAPI.rejectWithValue('Messages with spoilers cannot be translated.');
	}

	const key = makeMessageTranslationKey(channelId, messageId);
	const entry = state[MESSAGE_TRANSLATION_FEATURE_KEY]?.entities[key];

	if (!force && entry && entry.sourceText === text && Object.prototype.hasOwnProperty.call(entry.cache, targetLang)) {
		return {
			key,
			channelId,
			messageId,
			sourceText: text,
			targetLang,
			translatedText: entry.cache[targetLang],
			translatedContent: entry.contentCache?.[targetLang],
			fromCache: true
		};
	}

	const masked = maskRichTextForTranslation(text, richContent);
	if (!masked.hasTranslatableText) {
		return thunkAPI.rejectWithValue('Message has no translatable text.');
	}

	const activeChannelFallback = resolveActiveChannelFallback(state);
	const isTopicChannel = Boolean(channelId && state.topicdiscussions?.currentTopicId === channelId);
	const signingChannelId = !isTopicChannel && isValidCdnChannelId(channelId) ? channelId : activeChannelFallback;

	try {
		const response = await translateText({
			text: masked.maskedText,
			targetLang,
			channelId: signingChannelId,
			getHmacSignature: (failedSignature) => ensureCdnSignature(thunkAPI.dispatch, thunkAPI.getState, signingChannelId, { failedSignature }),
			signal: thunkAPI.signal
		});
		const restored = restoreRichTextFromTranslation(response.translated_text, masked);
		return {
			key,
			channelId,
			messageId,
			sourceText: text,
			targetLang,
			translatedText: restored.text,
			translatedContent: restored.content,
			fromCache: false
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Translation failed.';
		return thunkAPI.rejectWithValue(message);
	}
});

export const messageTranslationSlice = createSlice({
	name: MESSAGE_TRANSLATION_FEATURE_KEY,
	initialState: initialMessageTranslationState,
	reducers: {
		setMessageTranslationShowOriginal: (state, action: PayloadAction<{ channelId?: string; messageId: string; showingOriginal: boolean }>) => {
			const { channelId, messageId, showingOriginal } = action.payload;
			const key = makeMessageTranslationKey(channelId, messageId);
			const entry = state.entities[key];
			if (!entry || !entry.visible) {
				return;
			}
			entry.showingOriginal = showingOriginal;
			touchTrackedMessage(state, key);
		},
		hideMessageTranslation: (state, action: PayloadAction<MessageTranslationTarget>) => {
			const key = resolveTargetKey(action.payload);
			const entry = state.entities[key];
			if (!entry) {
				return;
			}
			entry.visible = false;
			entry.showingOriginal = false;
			entry.requestId = undefined;
			if (entry.status === 'loading') {
				entry.status = 'idle';
			}
		},
		clearMessageTranslation: (state, action: PayloadAction<MessageTranslationTarget>) => {
			deleteTrackedMessage(state, resolveTargetKey(action.payload));
		},
		resetMessageTranslations: () => initialMessageTranslationState
	},
	extraReducers: (builder) => {
		builder
			.addCase(translateMessage.pending, (state, action) => {
				const { channelId, messageId, text, targetLang, force } = action.meta.arg;
				const key = makeMessageTranslationKey(channelId, messageId);
				const existing = state.entities[key];
				const isSameSource = existing?.sourceText === text;
				const cache = isSameSource ? existing.cache : {};
				const contentCache = isSameSource ? existing.contentCache : {};
				const hasCached = !force && Object.prototype.hasOwnProperty.call(cache, targetLang);

				state.entities[key] = {
					sourceText: text,
					targetLang,
					status: hasCached ? 'succeeded' : 'loading',
					translatedText: hasCached ? cache[targetLang] : undefined,
					translatedContent: hasCached ? contentCache[targetLang] : undefined,
					error: undefined,
					visible: true,
					showingOriginal: false,
					requestId: action.meta.requestId,
					cache,
					contentCache
				};
				touchTrackedMessage(state, key);
			})
			.addCase(translateMessage.fulfilled, (state, action) => {
				const { key, sourceText, targetLang, translatedText, translatedContent } = action.payload;
				const entry = state.entities[key];
				if (!entry || entry.requestId !== action.meta.requestId || entry.sourceText !== sourceText) {
					return;
				}
				entry.status = 'succeeded';
				entry.targetLang = targetLang;
				entry.translatedText = translatedText;
				entry.translatedContent = translatedContent;
				entry.error = undefined;
				entry.cache[targetLang] = translatedText;
				entry.contentCache[targetLang] = translatedContent;
				entry.requestId = undefined;
			})
			.addCase(translateMessage.rejected, (state, action) => {
				const { channelId, messageId, text } = action.meta.arg;
				const key = makeMessageTranslationKey(channelId, messageId);
				const entry = state.entities[key];
				if (!entry || entry.requestId !== action.meta.requestId || entry.sourceText !== text) {
					return;
				}
				entry.status = 'failed';
				entry.error = action.payload || action.error.message || 'Translation failed.';
				entry.requestId = undefined;
			})
			.addMatcher(
				(action) => action.type === 'auth/setLogout' || action.type === 'auth/resetSession' || action.type === 'messages/removeAll',
				() => initialMessageTranslationState
			)
			.addMatcher(
				(action): action is PayloadAction<{ channelId?: string; messageId?: string }> => action.type === 'messages/remove',
				(state, action) => {
					const { channelId, messageId } = action.payload ?? {};
					if (!messageId) {
						return;
					}
					deleteTrackedMessage(state, makeMessageTranslationKey(channelId, messageId));
				}
			)
			.addMatcher(
				(action): action is PayloadAction<{ code?: number; channel_id?: string; topic_id?: string; id?: string }> =>
					action.type === 'messages/newMessage',
				(state, action) => {
					const { code, channel_id: channelId, topic_id: topicId, id: messageId } = action.payload ?? {};
					if (!messageId || (code !== CHAT_REMOVE_MESSAGE_CODE && code !== DELETE_EPHEMERAL_MESSAGE_CODE)) {
						return;
					}
					if (channelId) {
						deleteTrackedMessage(state, makeMessageTranslationKey(channelId, messageId));
					}
					if (topicId && topicId !== '0') {
						deleteTrackedMessage(state, makeMessageTranslationKey(topicId, messageId));
					}
				}
			);
	}
});

export const messageTranslationReducer = messageTranslationSlice.reducer;

export const messageTranslationActions = {
	...messageTranslationSlice.actions,
	translateMessage
};

export const getMessageTranslationState = (rootState: RootStateWithTranslation): MessageTranslationState | undefined =>
	rootState[MESSAGE_TRANSLATION_FEATURE_KEY];

export const selectMessageTranslationById = (
	rootState: RootStateWithTranslation,
	messageId?: string,
	channelId?: string
): MessageTranslationEntry | undefined => {
	if (!messageId) {
		return undefined;
	}
	return rootState[MESSAGE_TRANSLATION_FEATURE_KEY]?.entities[makeMessageTranslationKey(channelId, messageId)];
};
