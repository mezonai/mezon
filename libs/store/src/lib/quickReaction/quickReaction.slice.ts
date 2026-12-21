import { captureSentryError } from '@mezon/logger';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import { t } from 'i18next';
import type { ApiQuickReactionSetting } from 'mezon-js';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx } from '../helpers';
import { toastActions } from '../toasts';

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

let epoch = 0;
let serverVersion = 0;
let serverState: QuickReactionState | null = null;
let loadPromise: Promise<void> | null = null;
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

const setServerState = (setting: QuickReactionState) => {
	serverState = setting;
	serverVersion++;
};

export const invalidateQuickReactionSetting = () => {
	loadPromise = null;
};

export const quickReactionSlice = createSlice({
	name: QUICK_REACTION_FEATURE_KEY,
	initialState: initialQuickReactionState,
	reducers: {
		setQuickReaction: (_state, action: PayloadAction<QuickReactionState>) => action.payload
	}
});

export const fetchQuickReactionSetting = createAsyncThunk<void, void, ThunkConfigWithError>(
	'quickReaction/fetch',
	async (_, thunkAPI) => {
		const startEpoch = epoch;
		const startVersion = serverVersion;
		const load = (async () => {
			const { client, session } = await ensureSession(getMezonCtx(thunkAPI));
			const response = await client.getQuickReactionSetting(session);
			if (startEpoch !== epoch || startVersion !== serverVersion) return;
			const setting = toQuickReactionState(response);
			if (setting) {
				setServerState(setting);
				if (!savesPending) thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(setting));
				return;
			}
			const local = getQuickReactionState(thunkAPI.getState() as QuickReactionRootState);
			if (!savesPending && (!local.enabled || local.emoji)) {
				thunkAPI.dispatch(updateQuickReactionSetting(local));
			}
		})();
		loadPromise = load;
		try {
			await load;
		} catch (error) {
			if (loadPromise === load) loadPromise = null;
			captureSentryError(error, 'quickReaction/fetch');
			return thunkAPI.rejectWithValue(null, { error: { toast: false } });
		}
	},
	{ condition: () => !loadPromise }
);

export const receiveQuickReactionSetting = createAsyncThunk('quickReaction/receive', async (event: ApiQuickReactionSetting, thunkAPI) => {
	const setting = toQuickReactionState(event);
	if (!setting) return;
	setServerState(setting);
	if (!savesPending) thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(setting));
});

export const resetQuickReactionSetting = createAsyncThunk('quickReaction/reset', async (_, thunkAPI) => {
	epoch++;
	serverState = null;
	loadPromise = null;
	savesPending = 0;
	saveQueue = Promise.resolve();
	revertTo = null;
	thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(getInitialQuickReactionState()));
});

export const updateQuickReactionSetting = createAsyncThunk<void, Partial<QuickReactionState>, ThunkConfigWithError>(
	'quickReaction/update',
	async (patch, thunkAPI) => {
		const startEpoch = epoch;
		const sessionReady = ensureSession(getMezonCtx(thunkAPI));
		const current = getQuickReactionState(thunkAPI.getState() as QuickReactionRootState);
		if (!savesPending) revertTo = current;
		savesPending++;
		thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction({ ...current, ...patch }));
		const save = saveQueue
			.catch(() => undefined)
			.then(async () => {
				const { client, session } = await sessionReady;
				await loadPromise?.catch(() => undefined);
				if (startEpoch !== epoch) return undefined;
				const setting = { ...(serverState ?? getQuickReactionState(thunkAPI.getState() as QuickReactionRootState)), ...patch };
				return client.updateQuickReactionSetting(session, {
					enabled: setting.enabled,
					...(setting.emoji ? { emoji_id: setting.emoji.id, emoji_shortname: setting.emoji.shortname } : {})
				});
			});
		saveQueue = save;
		try {
			const response = await save;
			if (startEpoch !== epoch) return;
			const saved = toQuickReactionState(response);
			if (saved) setServerState(saved);
			revertTo = saved ?? revertTo;
			if (savesPending === 1 && saved) {
				thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(saved));
			}
		} catch (error) {
			if (startEpoch !== epoch) return;
			captureSentryError(error, 'quickReaction/update');
			const revert = serverState ?? revertTo;
			if (savesPending === 1 && revert) {
				thunkAPI.dispatch(quickReactionSlice.actions.setQuickReaction(revert));
			}
			thunkAPI.dispatch(toastActions.addToast({ message: t('common:quickReaction.toast.failed'), type: 'error' }));
			return thunkAPI.rejectWithValue(null, { error: { toast: false } });
		} finally {
			if (startEpoch === epoch) savesPending--;
		}
	}
);

export const quickReactionReducer = quickReactionSlice.reducer;

export const quickReactionActions = {
	...quickReactionSlice.actions,
	fetchQuickReactionSetting,
	receiveQuickReactionSetting,
	resetQuickReactionSetting,
	updateQuickReactionSetting
};

export const selectQuickReactionEmoji = createSelector(getQuickReactionState, (state) => state.emoji);

export const selectIsQuickReactionEnabled = createSelector(getQuickReactionState, (state) => state.enabled);
