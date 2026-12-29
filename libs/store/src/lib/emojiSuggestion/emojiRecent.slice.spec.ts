import { RECENT_EMOJI_CATEGORY } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import { EMOJI_RECENT_FEATURE_KEY, emojiRecentActions, emojiRecentReducer, initialEmojiRecentState, selectAllEmojiRecent } from './emojiRecent.slice';
import { EMOJI_SUGGESTION_FEATURE_KEY, emojiSuggestionSlice } from './emojiSuggestion.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => jest.requireActual('../../../../utils/src/lib/constant'));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn()
}));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: { sendTransaction: jest.fn() }
}));

describe('emojiRecent.slice', () => {
	it('adds recent emojis at index 0, deduplicates, ignores empty or "0" ids, and caps at 20', () => {
		let state = initialEmojiRecentState;

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '   ' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '0' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({}));
		expect(state.ids).toEqual([]);

		for (let i = 1; i <= 21; i += 1) {
			state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: `emoji-${i}` }));
		}

		expect(state.ids).toHaveLength(20);
		expect(state.ids[0]).toBe('emoji-21');
		expect(state.ids[19]).toBe('emoji-2');
		expect(state.entities['emoji-1']).toBeUndefined();

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: ' emoji-5 ' }));
		expect(state.ids).toHaveLength(20);
		expect(state.ids[0]).toBe('emoji-5');
		expect(state.ids.filter((id) => id === 'emoji-5')).toHaveLength(1);
		expect(state.entities['emoji-5']).toEqual({ id: 'emoji-5', emoji_id: 'emoji-5' });
	});

	it('resolves recent emojis against emojiSuggestion in order and skips unknown ids', () => {
		let recentState = initialEmojiRecentState;
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '1' }));
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: 'missing' }));
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '2' }));

		const suggestionState = {
			...emojiSuggestionSlice.getInitialState(),
			ids: ['1', '2'],
			entities: {
				'1': { id: '1', shortname: ':wave:', src: 'https://cdn/1.png' },
				'2': { id: '2', shortname: ':heart:', src: 'https://cdn/2.png' }
			}
		};

		const result = selectAllEmojiRecent({
			[EMOJI_RECENT_FEATURE_KEY]: recentState,
			[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState
		} as never);

		expect(result).toEqual([
			{ id: '2', shortname: ':heart:', src: 'https://cdn/2.png', category: RECENT_EMOJI_CATEGORY },
			{ id: '1', shortname: ':wave:', src: 'https://cdn/1.png', category: RECENT_EMOJI_CATEGORY }
		]);
	});

	it('resets local state on auth/setLogout and auth/resetSession', () => {
		let state = emojiRecentReducer(initialEmojiRecentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '7' }));
		expect(state.ids).toEqual(['7']);

		state = emojiRecentReducer(state, { type: 'auth/setLogout' });
		expect(state).toEqual(initialEmojiRecentState);

		state = emojiRecentReducer(initialEmojiRecentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '8' }));
		state = emojiRecentReducer(state, { type: 'auth/resetSession' });
		expect(state).toEqual(initialEmojiRecentState);
	});

	it('persists and rehydrates recent emojis via redux-persist while excluding transient fields', async () => {
		const data = new Map<string, string>();
		const storage = {
			getItem: jest.fn(async (key: string) => data.get(key) ?? null),
			setItem: jest.fn(async (key: string, value: string) => {
				data.set(key, value);
			}),
			removeItem: jest.fn(async (key: string) => {
				data.delete(key);
			})
		};

		const persistConfig = {
			key: 'emojiRecent',
			storage,
			blacklist: ['loadingStatus', 'pendingUnlockMap'],
			timeout: 0
		};

		const createPersistedStore = async () => {
			const store = configureStore({
				reducer: {
					[EMOJI_RECENT_FEATURE_KEY]: persistReducer(persistConfig, emojiRecentReducer)
				},
				middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
			});
			const persistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
				const p = persistStore(store, undefined, () => resolve(p));
			});
			return { store, persistor };
		};

		const first = await createPersistedStore();
		try {
			first.store.dispatch(emojiRecentActions.addPendingUnlock({ emojiId: '99' }));
			first.store.dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_id: '10' }));
			first.store.dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_id: '20' }));
			await first.persistor.flush();

			const raw = data.get('persist:emojiRecent');
			expect(raw).toBeDefined();
			const persisted = JSON.parse(raw ?? '{}');
			expect(persisted.loadingStatus).toBeUndefined();
			expect(persisted.pendingUnlockMap).toBeUndefined();
			expect(JSON.parse(persisted.ids)).toEqual(['20', '10']);
		} finally {
			first.persistor.pause();
		}

		const second = await createPersistedStore();
		try {
			const rehydrated = second.store.getState()[EMOJI_RECENT_FEATURE_KEY];
			expect(rehydrated.ids).toEqual(['20', '10']);
			expect(rehydrated.entities['20']).toEqual({ id: '20', emoji_id: '20' });
			expect(rehydrated.entities['10']).toEqual({ id: '10', emoji_id: '10' });
			expect(rehydrated.pendingUnlockMap).toBeUndefined();
		} finally {
			second.persistor.pause();
		}
	});
});
