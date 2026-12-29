import { captureSentryError } from '@mezon/logger';
import { getSessionUserId } from '@mezon/transport';
import { RECENT_EMOJI_CATEGORY } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiClanEmoji } from 'mezon-js';
import type { AddTxResponse } from 'mmn-client-js';
import { ETransferType } from 'mmn-client-js';
import type { AccountState } from '../account/account.slice';
import type { AuthState } from '../auth/auth.slice';
import { walletActions } from '../wallet/wallet.slice';
import { selectAllEmojiSuggestion, type EMOJI_SUGGESTION_FEATURE_KEY, type EmojiSuggestionState } from './emojiSuggestion.slice';

export const EMOJI_RECENT_FEATURE_KEY = 'emojiRecent';
const DEFAULT_EMOJI_PRICE = 500;
const MAX_RECENT_EMOJIS = 20;
const EMPTY_RECENT_IDS: string[] = [];
const EMPTY_RECENT_EMOJIS: ApiClanEmoji[] = [];

export interface EmojiRecentState {
	loadingStatus: 'not loaded' | 'loading' | 'loaded' | 'error';
	// Track emojis that are pending unlock (used to show loading overlays)
	pendingUnlockMap?: Record<string, boolean>;
	byUserId: Record<string, string[]>;
}

export const EMOJI_RECENT_PERSISTED_KEYS: Array<keyof Pick<EmojiRecentState, 'byUserId'>> = ['byUserId'];

function normalizeId(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const trimmed = raw.trim();
	return trimmed && trimmed !== '0' ? trimmed : '';
}

function sanitizeRecentIds(rawIds: unknown): string[] {
	if (!Array.isArray(rawIds)) return [];
	const seen = new Set<string>();
	const clean: string[] = [];
	for (const rawId of rawIds) {
		const id = normalizeId(rawId);
		if (!id || seen.has(id)) continue;
		seen.add(id);
		clean.push(id);
		if (clean.length === MAX_RECENT_EMOJIS) break;
	}
	return clean;
}

function mergeRecentIds(inMemory: readonly string[], loaded: readonly string[]): string[] {
	const seen = new Set<string>();
	const merged: string[] = [];
	for (const list of [inMemory, loaded]) {
		for (const rawId of list) {
			const id = normalizeId(rawId);
			if (!id || seen.has(id)) continue;
			seen.add(id);
			merged.push(id);
			if (merged.length === MAX_RECENT_EMOJIS) return merged;
		}
	}
	return merged;
}

function sanitizeByUserId(raw: unknown): Record<string, string[]> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const clean: Record<string, string[]> = {};
	for (const [rawUserId, rawIds] of Object.entries(raw as Record<string, unknown>)) {
		const userId = normalizeId(rawUserId);
		if (!userId) continue;
		const ids = sanitizeRecentIds(rawIds);
		if (ids.length === 0) continue;
		clean[userId] = clean[userId] ? mergeRecentIds(clean[userId], ids) : ids;
	}
	return clean;
}

export const reconcileRehydratedEmojiRecent = (
	inbound: Partial<EmojiRecentState> | undefined,
	_original: EmojiRecentState,
	reduced: EmojiRecentState
): EmojiRecentState => {
	const restoredByUserId = sanitizeByUserId(inbound?.byUserId);
	const currentByUserId = sanitizeByUserId(reduced?.byUserId);
	const mergedByUserId: Record<string, string[]> = { ...restoredByUserId };

	for (const [userId, currentIds] of Object.entries(currentByUserId)) {
		const merged = mergeRecentIds(currentIds, restoredByUserId[userId] ?? []);
		if (merged.length > 0) {
			mergedByUserId[userId] = merged;
		}
	}

	return {
		...reduced,
		byUserId: mergedByUserId
	};
};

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
export const initialEmojiRecentState: EmojiRecentState = {
	loadingStatus: 'not loaded',
	byUserId: {}
};

const resetTransientState = (state: EmojiRecentState) => {
	state.loadingStatus = 'not loaded';
	state.pendingUnlockMap = undefined;
};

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
		addFirstEmojiRecent: (state, action: PayloadAction<{ emoji_id?: string; user_id?: string }>) => {
			const emojiId = normalizeId(action.payload?.emoji_id);
			const userId = normalizeId(action.payload?.user_id);
			if (!emojiId || !userId) {
				return;
			}

			if (!state.byUserId) {
				state.byUserId = {};
			}

			const current = state.byUserId[userId] ?? [];
			if (current[0] === emojiId) {
				return;
			}

			const next = current.filter((id) => id !== emojiId);
			next.unshift(emojiId);
			if (next.length > MAX_RECENT_EMOJIS) {
				next.length = MAX_RECENT_EMOJIS;
			}
			state.byUserId[userId] = next;
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(buyItemForSale.pending, (state: EmojiRecentState) => {
				state.loadingStatus = 'loading';
			})
			.addCase('auth/setLogout', resetTransientState)
			.addCase('auth/resetSession', resetTransientState);
	}
});

export const emojiRecentReducer = emojiRecentSlice.reducer;

export const emojiRecentActions = {
	...emojiRecentSlice.actions,
	buyItemForSale
};

type EmojiRecentRootState = {
	[EMOJI_RECENT_FEATURE_KEY]: EmojiRecentState;
	[EMOJI_SUGGESTION_FEATURE_KEY]: EmojiSuggestionState;
	auth?: Pick<AuthState, 'isLogin' | 'session'>;
	account?: Pick<AccountState, 'userProfile'>;
};

export const getEmojiRecentState = (rootState: { [EMOJI_RECENT_FEATURE_KEY]: EmojiRecentState }): EmojiRecentState =>
	rootState[EMOJI_RECENT_FEATURE_KEY];

const selectActiveRecentUserId = (rootState: Pick<EmojiRecentRootState, 'auth' | 'account'>): string => {
	const auth = rootState.auth;
	if (auth) {
		if (auth.isLogin === false || !auth.session) {
			return '';
		}
		const sessionUserId = normalizeId(auth.session.user_id) || normalizeId(getSessionUserId(auth.session));
		if (sessionUserId) {
			return sessionUserId;
		}
	}
	return normalizeId(rootState.account?.userProfile?.user?.id);
};

const selectActiveRecentEmojiIds = createSelector([getEmojiRecentState, selectActiveRecentUserId], (emojiRecentState, userId): string[] => {
	if (!userId) return EMPTY_RECENT_IDS;
	return emojiRecentState?.byUserId?.[userId] ?? EMPTY_RECENT_IDS;
});

export const selectAllEmojiRecent = createSelector(
	[selectAllEmojiSuggestion, selectActiveRecentEmojiIds],
	(allEmojiSuggestion, recentIds): ApiClanEmoji[] => {
		if (!allEmojiSuggestion?.length || !recentIds.length) return EMPTY_RECENT_EMOJIS;

		const suggestionById = new Map<string, (typeof allEmojiSuggestion)[number]>();
		for (const item of allEmojiSuggestion) {
			if (item.id && !suggestionById.has(item.id)) {
				suggestionById.set(item.id, item);
			}
		}

		const emojiRecents: ApiClanEmoji[] = [];
		for (const id of recentIds) {
			const emoji = suggestionById.get(id);
			if (!emoji) continue;
			emojiRecents.push({
				id: emoji.id ?? '',
				shortname: emoji.shortname ?? '',
				src: emoji.src ?? '',
				category: RECENT_EMOJI_CATEGORY
			} as ApiClanEmoji);
		}

		return emojiRecents;
	}
);

export const selectPendingUnlockMap = createSelector(getEmojiRecentState, (state) => state.pendingUnlockMap || {});
