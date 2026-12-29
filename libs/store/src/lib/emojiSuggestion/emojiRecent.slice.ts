import { captureSentryError } from '@mezon/logger';
import type { IEmojiRecent } from '@mezon/utils';
import { RECENT_EMOJI_CATEGORY } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiClanEmoji } from 'mezon-js';
import type { AddTxResponse } from 'mmn-client-js';
import { ETransferType } from 'mmn-client-js';
import { walletActions } from '../wallet/wallet.slice';
import { selectAllEmojiSuggestion } from './emojiSuggestion.slice';

export const EMOJI_RECENT_FEATURE_KEY = 'emojiRecent';
const DEFAULT_EMOJI_PRICE = 500;
const MAX_RECENT_EMOJIS = 20;

export interface EmojiRecentEntity extends IEmojiRecent {
	id: string;
}

export interface EmojiRecentState extends EntityState<EmojiRecentEntity, string> {
	loadingStatus: 'not loaded' | 'loading' | 'loaded' | 'error';
	// Track emojis that are pending unlock (used to show loading overlays)
	pendingUnlockMap?: Record<string, boolean>;
}

export const emojiRecentAdapter = createEntityAdapter({
	selectId: (emo: EmojiRecentEntity) => emo.emoji_id || ''
});

const buyItemForSale = createAsyncThunk(
	'emoji/buyItemForSale',
	async (
		{ id, type, creatorId, senderId, username }: { id?: string; type?: number; creatorId?: string; senderId?: string; username?: string },
		thunkAPI
	) => {
		try {
			const response = await thunkAPI
				.dispatch(
					walletActions.sendTransaction({
						sender: senderId,
						recipient: creatorId,
						amount: DEFAULT_EMOJI_PRICE,
						textData: 'unlock item',
						extraInfo: {
							type: ETransferType.UnlockItem,
							UserReceiverId: creatorId || '',
							UserSenderId: senderId ?? '',
							UserSenderUsername: username || '',
							ItemType: type?.toString() ?? '',
							ItemId: id || ''
						}
					})
				)
				.then((action) => action?.payload as AddTxResponse);
			if (response.ok) {
				thunkAPI.dispatch(emojiRecentActions.addPendingUnlock({ emojiId: id ?? '' }));
			} else {
				return thunkAPI.rejectWithValue('');
			}
		} catch (error) {
			captureSentryError(error, 'emoji/buyItemForSale');
			return thunkAPI.rejectWithValue(error);
		}
	}
);
export const initialEmojiRecentState: EmojiRecentState = emojiRecentAdapter.getInitialState({
	loadingStatus: 'not loaded'
});

export const emojiRecentSlice = createSlice({
	name: EMOJI_RECENT_FEATURE_KEY,
	initialState: initialEmojiRecentState,
	reducers: {
		addPendingUnlock: (state, action: PayloadAction<{ emojiId: string }>) => {
			if (!state.pendingUnlockMap) state.pendingUnlockMap = {};
			state.pendingUnlockMap[action.payload.emojiId] = true;
		},
		removePendingUnlock: (state, action: PayloadAction<{ emojiId: string }>) => {
			if (!state.pendingUnlockMap) return;
			delete state.pendingUnlockMap[action.payload.emojiId];
		},
		addFirstEmojiRecent: (state, action: PayloadAction<{ emoji_id?: string }>) => {
			const emojiId = action.payload?.emoji_id?.trim();
			if (!emojiId || emojiId === '0') {
				return;
			}

			const existingIndex = state.ids.indexOf(emojiId);
			if (existingIndex !== -1) {
				state.ids.splice(existingIndex, 1);
			}

			state.ids.unshift(emojiId);
			state.entities[emojiId] = { id: emojiId, emoji_id: emojiId };

			if (state.ids.length > MAX_RECENT_EMOJIS) {
				const removedId = state.ids.pop();
				if (removedId !== undefined) {
					delete state.entities[removedId];
				}
			}
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(buyItemForSale.pending, (state: EmojiRecentState) => {
				state.loadingStatus = 'loading';
			})
			.addCase('auth/setLogout', () => initialEmojiRecentState)
			.addCase('auth/resetSession', () => initialEmojiRecentState);
	}
});

export const emojiRecentReducer = emojiRecentSlice.reducer;

export const emojiRecentActions = {
	...emojiRecentSlice.actions,
	buyItemForSale
};

export const getEmojiRecentState = (rootState: { [EMOJI_RECENT_FEATURE_KEY]: EmojiRecentState }): EmojiRecentState =>
	rootState[EMOJI_RECENT_FEATURE_KEY];

export const selectAllEmojiRecent = createSelector([selectAllEmojiSuggestion, getEmojiRecentState], (allEmojiSuggestion, allEmojiRecentId) => {
	if (allEmojiSuggestion?.length === 0 || allEmojiRecentId?.ids?.length === 0) return [];

	const emojiRecents = allEmojiRecentId?.ids
		?.map((id) => {
			const emoji = allEmojiSuggestion.find((item) => item.id === id);
			const recentEmoji = allEmojiRecentId.entities[id];

			if (!emoji || !recentEmoji) return null;

			return {
				id: emoji.id ?? '',
				shortname: emoji.shortname ?? '',
				src: emoji.src ?? '',
				category: RECENT_EMOJI_CATEGORY
			} as ApiClanEmoji;
		})
		.filter((emoji): emoji is ApiClanEmoji => emoji !== null);

	return emojiRecents;
});

export const selectPendingUnlockMap = createSelector(getEmojiRecentState, (state) => state.pendingUnlockMap || {});
