import { RECENT_EMOJI_CATEGORY } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import {
	EMOJI_RECENT_FEATURE_KEY,
	EMOJI_RECENT_PERSISTED_KEYS,
	emojiRecentActions,
	emojiRecentReducer,
	initialEmojiRecentState,
	reconcileRehydratedEmojiRecent,
	selectAllEmojiRecent
} from './emojiRecent.slice';
import { EMOJI_SUGGESTION_FEATURE_KEY, emojiSuggestionSlice } from './emojiSuggestion.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/transport', () => jest.requireActual('../../../../transport/src/lib/sessionRecovery'), { virtual: true });
jest.mock('@mezon/utils', () => jest.requireActual('../../../../utils/src/lib/constant'));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn()
}));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: { sendTransaction: jest.fn() }
}));

const jwtWithUid = (uid: string) => `h.${Buffer.from(JSON.stringify({ uid })).toString('base64url')}.s`;

const createSuggestionState = () => ({
	...emojiSuggestionSlice.getInitialState(),
	ids: ['1', '2', '3'],
	entities: {
		'1': { id: '1', shortname: ':wave:', src: 'https://cdn/1.png' },
		'2': { id: '2', shortname: ':heart:', src: 'https://cdn/2.png' },
		'3': { id: '3', shortname: ':fire:', src: 'https://cdn/3.png' }
	}
});

describe('emojiRecent.slice', () => {
	it('adds recent emojis per user at index 0, deduplicates, ignores invalid ids, and caps at 20', () => {
		let state = initialEmojiRecentState;

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '', user_id: 'user-a' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '   ', user_id: 'user-a' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '0', user_id: 'user-a' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '1', user_id: '' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '1', user_id: '0' }));
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({}));
		expect(state.byUserId).toEqual({});

		for (let i = 1; i <= 21; i += 1) {
			state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: `emoji-${i}`, user_id: 'user-a' }));
		}

		expect(state.byUserId['user-a']).toHaveLength(20);
		expect(state.byUserId['user-a'][0]).toBe('emoji-21');
		expect(state.byUserId['user-a'][19]).toBe('emoji-2');

		const beforeNoop = state;
		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: 'emoji-21', user_id: 'user-a' }));
		expect(state).toBe(beforeNoop);

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: ' emoji-5 ', user_id: ' user-a ' }));
		expect(state.byUserId['user-a']).toHaveLength(20);
		expect(state.byUserId['user-a'][0]).toBe('emoji-5');
		expect(state.byUserId['user-a'].filter((id) => id === 'emoji-5')).toHaveLength(1);

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: 'emoji-99', user_id: 'user-b' }));
		expect(state.byUserId['user-b']).toEqual(['emoji-99']);
		expect(state.byUserId['user-a'][0]).toBe('emoji-5');
	});

	it('resolves active user recent emojis against emojiSuggestion, skips unknown ids, and isolates users across sign-out/sign-in', () => {
		let recentState = initialEmojiRecentState;
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '1', user_id: 'user-a' }));
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: 'missing', user_id: 'user-a' }));
		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '2', user_id: 'user-a' }));
		const suggestionState = createSuggestionState();

		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				auth: { isLogin: true, session: { token: jwtWithUid('user-a'), refresh_token: '', created: true, api_url: '' } }
			})
		).toEqual([
			{ id: '2', shortname: ':heart:', src: 'https://cdn/2.png', category: RECENT_EMOJI_CATEGORY },
			{ id: '1', shortname: ':wave:', src: 'https://cdn/1.png', category: RECENT_EMOJI_CATEGORY }
		]);

		// Signed out: returns empty even when stale account.userProfile remains in memory.
		recentState = emojiRecentReducer(recentState, { type: 'auth/setLogout' });
		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				auth: { isLogin: false, session: null },
				account: { userProfile: { user: { id: 'user-a' } } }
			})
		).toEqual([]);

		// User B signs in while stale user-a profile is still present: JWT uid wins immediately.
		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				auth: { isLogin: true, session: { token: jwtWithUid('user-b'), refresh_token: '', created: true, api_url: '' } },
				account: { userProfile: { user: { id: 'user-a' } } }
			})
		).toEqual([]);

		recentState = emojiRecentReducer(recentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '3', user_id: 'user-b' }));
		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				auth: { isLogin: true, session: { token: jwtWithUid('user-b'), refresh_token: '', created: true, api_url: '' } }
			})
		).toEqual([{ id: '3', shortname: ':fire:', src: 'https://cdn/3.png', category: RECENT_EMOJI_CATEGORY }]);

		// User B signs out, User A signs back in: User A gets their own recents back.
		recentState = emojiRecentReducer(recentState, { type: 'auth/setLogout' });
		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				auth: { isLogin: true, session: { token: jwtWithUid('user-a'), refresh_token: '', created: true, api_url: '' } }
			})
		).toEqual([
			{ id: '2', shortname: ':heart:', src: 'https://cdn/2.png', category: RECENT_EMOJI_CATEGORY },
			{ id: '1', shortname: ':wave:', src: 'https://cdn/1.png', category: RECENT_EMOJI_CATEGORY }
		]);

		// Falls back to account.userProfile when auth is absent or lacks JWT/user_id.
		expect(
			selectAllEmojiRecent({
				[EMOJI_RECENT_FEATURE_KEY]: recentState,
				[EMOJI_SUGGESTION_FEATURE_KEY]: suggestionState,
				account: { userProfile: { user: { id: 'user-b' } } }
			})
		).toEqual([{ id: '3', shortname: ':fire:', src: 'https://cdn/3.png', category: RECENT_EMOJI_CATEGORY }]);
	});

	it('clears transient fields on auth/setLogout and auth/resetSession while preserving byUserId', () => {
		let state = emojiRecentReducer(initialEmojiRecentState, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '7', user_id: 'user-a' }));
		state = emojiRecentReducer(state, emojiRecentActions.addPendingUnlock({ emojiId: '99' }));
		state = { ...state, loadingStatus: 'loading' };

		state = emojiRecentReducer(state, { type: 'auth/setLogout' });
		expect(state.loadingStatus).toBe('not loaded');
		expect(state.pendingUnlockMap).toBeUndefined();
		expect(state.byUserId).toEqual({ 'user-a': ['7'] });

		state = emojiRecentReducer(state, emojiRecentActions.addFirstEmojiRecent({ emoji_id: '8', user_id: 'user-b' }));
		state = emojiRecentReducer(state, emojiRecentActions.addPendingUnlock({ emojiId: '100' }));
		state = { ...state, loadingStatus: 'loading' };

		state = emojiRecentReducer(state, { type: 'auth/resetSession' });
		expect(state.loadingStatus).toBe('not loaded');
		expect(state.pendingUnlockMap).toBeUndefined();
		expect(state.byUserId).toEqual({ 'user-a': ['7'], 'user-b': ['8'] });
	});

	it('persists per-user recents across logout and rehydration via redux-persist while excluding transient fields', async () => {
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
			whitelist: EMOJI_RECENT_PERSISTED_KEYS,
			stateReconciler: reconcileRehydratedEmojiRecent,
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
			first.store.dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_id: '10', user_id: 'user-a' }));
			first.store.dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_id: '20', user_id: 'user-a' }));
			first.store.dispatch(emojiRecentActions.addFirstEmojiRecent({ emoji_id: '30', user_id: 'user-b' }));
			first.store.dispatch({ type: 'auth/setLogout' });
			await first.persistor.flush();

			const raw = data.get('persist:emojiRecent');
			expect(raw).toBeDefined();
			const persisted = JSON.parse(raw ?? '{}');
			expect(persisted.loadingStatus).toBeUndefined();
			expect(persisted.pendingUnlockMap).toBeUndefined();
			expect(JSON.parse(persisted.byUserId)).toEqual({
				'user-a': ['20', '10'],
				'user-b': ['30']
			});
		} finally {
			first.persistor.pause();
		}

		const second = await createPersistedStore();
		try {
			const rehydrated = second.store.getState()[EMOJI_RECENT_FEATURE_KEY];
			expect(rehydrated.byUserId).toEqual({
				'user-a': ['20', '10'],
				'user-b': ['30']
			});
			expect(rehydrated.pendingUnlockMap).toBeUndefined();
		} finally {
			second.persistor.pause();
		}
	});

	it('sanitizes legacy or corrupt persisted payloads and merges early in-memory reactions on rehydrate', () => {
		const legacy = reconcileRehydratedEmojiRecent(
			{ ids: ['1'], entities: { '1': { id: '1', emoji_id: '1' } } } as never,
			initialEmojiRecentState,
			initialEmojiRecentState
		);
		expect(legacy.byUserId).toEqual({});

		const corrupt = reconcileRehydratedEmojiRecent({ byUserId: ['bad'] } as never, initialEmojiRecentState, initialEmojiRecentState);
		expect(corrupt.byUserId).toEqual({});

		const overflow = Array.from({ length: 25 }, (_, i) => `${i + 1}`);
		const sanitized = reconcileRehydratedEmojiRecent(
			{
				byUserId: {
					'': ['1'],
					'0': ['2'],
					' user-a ': ['', ' 0 ', '1', '2', '1', ...overflow],
					'user-b': ['']
				}
			},
			initialEmojiRecentState,
			{
				loadingStatus: 'not loaded',
				byUserId: { 'user-a': ['99', '2'] }
			}
		);

		expect(Object.keys(sanitized.byUserId)).toEqual(['user-a']);
		expect(sanitized.byUserId['user-a']).toHaveLength(20);
		expect(sanitized.byUserId['user-a'].slice(0, 4)).toEqual(['99', '2', '1', '3']);
	});
});
