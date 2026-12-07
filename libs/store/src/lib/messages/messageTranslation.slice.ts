import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { translateText } from './translateApi';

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
	error?: string;
	visible: boolean;
	showingOriginal: boolean;
	requestId?: string;
	cache: Record<string, string>;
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
	messageId: string;
	text: string;
	targetLang: string;
	force?: boolean;
}

interface TranslateMessageResult {
	messageId: string;
	sourceText: string;
	targetLang: string;
	translatedText: string;
	fromCache: boolean;
}

type RootStateWithTranslation = {
	[MESSAGE_TRANSLATION_FEATURE_KEY]?: MessageTranslationState;
};

const touchTrackedMessage = (state: MessageTranslationState, messageId: string) => {
	const existingIndex = state.order.indexOf(messageId);
	if (existingIndex !== -1) {
		state.order.splice(existingIndex, 1);
	}
	state.order.push(messageId);

	while (state.order.length > MAX_TRACKED_TRANSLATIONS) {
		const evictedId = state.order.shift();
		if (evictedId) {
			delete state.entities[evictedId];
		}
	}
};

export const translateMessage = createAsyncThunk<
	TranslateMessageResult,
	TranslateMessagePayload,
	{ state: RootStateWithTranslation; rejectValue: string }
>('messageTranslation/translateMessage', async ({ messageId, text, targetLang, force }, thunkAPI) => {
	const state = thunkAPI.getState();
	const entry = state[MESSAGE_TRANSLATION_FEATURE_KEY]?.entities[messageId];

	if (!force && entry && entry.sourceText === text && Object.prototype.hasOwnProperty.call(entry.cache, targetLang)) {
		return {
			messageId,
			sourceText: text,
			targetLang,
			translatedText: entry.cache[targetLang],
			fromCache: true
		};
	}

	try {
		const response = await translateText({
			text,
			targetLang,
			signal: thunkAPI.signal
		});
		return {
			messageId,
			sourceText: text,
			targetLang,
			translatedText: response.translated_text,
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
		setMessageTranslationShowOriginal: (state, action: PayloadAction<{ messageId: string; showingOriginal: boolean }>) => {
			const { messageId, showingOriginal } = action.payload;
			const entry = state.entities[messageId];
			if (!entry || !entry.visible) {
				return;
			}
			entry.showingOriginal = showingOriginal;
			touchTrackedMessage(state, messageId);
		},
		hideMessageTranslation: (state, action: PayloadAction<string>) => {
			const entry = state.entities[action.payload];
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
		clearMessageTranslation: (state, action: PayloadAction<string>) => {
			delete state.entities[action.payload];
			const idx = state.order.indexOf(action.payload);
			if (idx !== -1) {
				state.order.splice(idx, 1);
			}
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(translateMessage.pending, (state, action) => {
				const { messageId, text, targetLang, force } = action.meta.arg;
				const existing = state.entities[messageId];
				const isSameSource = existing?.sourceText === text;
				const cache = isSameSource ? existing.cache : {};
				const hasCached = !force && Object.prototype.hasOwnProperty.call(cache, targetLang);

				state.entities[messageId] = {
					sourceText: text,
					targetLang,
					status: hasCached ? 'succeeded' : 'loading',
					translatedText: hasCached ? cache[targetLang] : undefined,
					error: undefined,
					visible: true,
					showingOriginal: false,
					requestId: action.meta.requestId,
					cache
				};
				touchTrackedMessage(state, messageId);
			})
			.addCase(translateMessage.fulfilled, (state, action) => {
				const { messageId, sourceText, targetLang, translatedText } = action.payload;
				const entry = state.entities[messageId];
				if (!entry || entry.requestId !== action.meta.requestId || entry.sourceText !== sourceText) {
					return;
				}
				entry.status = 'succeeded';
				entry.targetLang = targetLang;
				entry.translatedText = translatedText;
				entry.error = undefined;
				entry.cache[targetLang] = translatedText;
				entry.requestId = undefined;
			})
			.addCase(translateMessage.rejected, (state, action) => {
				const { messageId, text } = action.meta.arg;
				const entry = state.entities[messageId];
				if (!entry || entry.requestId !== action.meta.requestId || entry.sourceText !== text) {
					return;
				}
				entry.status = 'failed';
				entry.error = action.payload || action.error.message || 'Translation failed.';
				entry.requestId = undefined;
			});
	}
});

export const messageTranslationReducer = messageTranslationSlice.reducer;

export const messageTranslationActions = {
	...messageTranslationSlice.actions,
	translateMessage
};

export const getMessageTranslationState = (rootState: RootStateWithTranslation): MessageTranslationState | undefined =>
	rootState[MESSAGE_TRANSLATION_FEATURE_KEY];

export const selectMessageTranslationById = (rootState: RootStateWithTranslation, messageId?: string): MessageTranslationEntry | undefined => {
	if (!messageId) {
		return undefined;
	}
	return rootState[MESSAGE_TRANSLATION_FEATURE_KEY]?.entities[messageId];
};

export const selectActiveMessageTranslation = (
	rootState: RootStateWithTranslation,
	messageId?: string,
	originalText?: string
): string | undefined => {
	if (!messageId || !originalText?.trim()) {
		return undefined;
	}
	const entry = rootState[MESSAGE_TRANSLATION_FEATURE_KEY]?.entities[messageId];
	if (!entry || !entry.visible || entry.showingOriginal || entry.status !== 'succeeded' || entry.sourceText !== originalText) {
		return undefined;
	}
	return entry.translatedText || undefined;
};
