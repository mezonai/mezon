import { captureSentryError } from '@mezon/logger';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import { t } from 'i18next';
import type { ApiQuickReactionSetting } from 'mezon-js';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx } from '../helpers';

export const QUICK_REACTION_FEATURE_KEY = 'quickReaction';

export interface QuickReactionState {
	enabled: boolean;
	emoji: { id: string; shortname: string } | null;
}

export interface QuickReactionRootState {
	[QUICK_REACTION_FEATURE_KEY]: QuickReactionState;
}

const defaultQuickReactionState: QuickReactionState = { enabled: true, emoji: null };

const getInitialQuickReactionState = (): QuickReactionState => {
	try {
		if (typeof localStorage === 'undefined') return defaultQuickReactionState;
		const legacyAppState = JSON.parse(localStorage.getItem('persist:apps') || '{}');
		const enabled = JSON.parse(legacyAppState?.isQuickReactionEnabled ?? 'true');
		const emoji = JSON.parse(legacyAppState?.quickReactionEmoji ?? 'null');
		return {
			enabled: typeof enabled === 'boolean' ? enabled : true,
			emoji: emoji?.id ? { id: String(emoji.id), shortname: String(emoji.shortname || '') } : null
		};
	} catch {
		return defaultQuickReactionState;
	}
};

export const initialQuickReactionState: QuickReactionState = getInitialQuickReactionState();

export const getQuickReactionState = (rootState: QuickReactionRootState): QuickReactionState =>
	rootState[QUICK_REACTION_FEATURE_KEY] ?? defaultQuickReactionState;

let saveSeq = 0;
let savesPending = 0;
let saveQueue: Promise<unknown> = Promise.resolve();
let revertTo: QuickReactionState | null = null;

const toQuickReactionState = (setting?: ApiQuickReactionSetting): QuickReactionState | undefined => {
	if (typeof setting?.enabled !== 'boolean') return undefined;
	const emojiId = setting.emoji_id;
	return {
		enabled: setting.enabled,
		emoji: emojiId && emojiId !== '0' ? { id: emojiId, shortname: setting.emoji_shortname || '' } : null
	};
};

export const quickReactionSlice = createSlice({
	name: QUICK_REACTION_FEATURE_KEY,
	initialState: initialQuickReactionState,
	reducers: {
		setQuickReaction: (_state, action: PayloadAction<QuickReactionState>) => action.payload
	}
});

export const fetchQuickReactionSetting = createAsyncThunk<void, void, ThunkConfigWithError>('quickReaction/fetch', async (_, thunkAPI) => {
	const fetchSeq = saveSeq;
	try {
		const { client, session } = await ensureSession(getMezonCtx(thunkAPI));
		const setting = toQuickReactionState(await client.getQuickReactionSetting(session));
		if (!setting || fetchSeq !== saveSeq || savesPending) return;
		thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(setting));
	} catch (error) {
		captureSentryError(error, 'quickReaction/fetch');
		return thunkAPI.rejectWithValue(null, { error: { toast: false } });
	}
});

export const receiveQuickReactionSetting = createAsyncThunk('quickReaction/receive', async (event: ApiQuickReactionSetting, thunkAPI) => {
	const setting = toQuickReactionState(event);
	if (!setting || savesPending) return;
	thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(setting));
});

export const updateQuickReactionSetting = createAsyncThunk<void, QuickReactionState, ThunkConfigWithError>(
	'quickReaction/update',
	async (setting, thunkAPI) => {
		if (!savesPending) {
			revertTo = getQuickReactionState(thunkAPI.getState() as QuickReactionRootState);
		}
		const seq = ++saveSeq;
		savesPending++;
		thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(setting));
		const save = saveQueue
			.catch(() => undefined)
			.then(async () => {
				const { client, session } = await ensureSession(getMezonCtx(thunkAPI));
				return client.updateQuickReactionSetting(session, {
					enabled: setting.enabled,
					...(setting.emoji ? { emoji_id: setting.emoji.id, emoji_shortname: setting.emoji.shortname } : {})
				});
			});
		saveQueue = save;
		try {
			const saved = toQuickReactionState(await save) ?? setting;
			revertTo = saved;
			if (seq === saveSeq) {
				thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(saved));
			}
		} catch (error) {
			captureSentryError(error, 'quickReaction/update');
			if (seq === saveSeq && revertTo) {
				thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(revertTo));
			}
			return thunkAPI.rejectWithValue(null, { error: { toast: t('common:quickReaction.toast.failed') } });
		} finally {
			savesPending--;
		}
	}
);

export const quickReactionReducer = quickReactionSlice.reducer;

export const quickReactionActions = {
	...quickReactionSlice.actions,
	fetchQuickReactionSetting,
	receiveQuickReactionSetting,
	updateQuickReactionSetting
};

export const selectQuickReactionEmoji = createSelector(getQuickReactionState, (state) => state.emoji);

export const selectIsQuickReactionEnabled = createSelector(getQuickReactionState, (state) => state.enabled);
