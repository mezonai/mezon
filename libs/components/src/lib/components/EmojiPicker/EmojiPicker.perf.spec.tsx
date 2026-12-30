import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GIFS_STICKERS_EMOJIS_FEATURE_KEY, gifsStickerEmojiActions, gifsStickerEmojiReducer } from '@mezon/store';
import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Provider } from 'react-redux';
import { GifStickerEmojiPopup } from '../GifsStickersEmojis/GifsStickersEmojis';
import StickerSquare from '../GifsStickersEmojis/StickerSquare';
import { InputSearch } from '../GifsStickersEmojis/inputSearch';
import EmojiCustomPanel from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
	findAllByType: (type: string) => TestInstance[];
	findByType: (type: string) => TestInstance;
};
type TestRenderer = {
	root: TestInstance;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: React.ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockEmojiList = [
	{ id: 'e1', shortname: ':smile:', category: 'custom', src: '' },
	{ id: 'e2', shortname: ':wave:', category: 'custom', src: '' },
	{ id: 'e3', shortname: ':fire:', category: 'custom', src: '' },
	{ id: 'e4', shortname: ':rocket:', category: 'custom', src: '' },
	{ id: 'e5', shortname: ':star:', category: 'custom', src: '' }
];

const mockStickerList = [
	{ id: 's1', shortname: ':cat_hi:', clan_id: 'clan-1', clan_name: 'custom', category: 'custom', source: 'https://cdn/s1.png', logo: '' },
	{ id: 's2', shortname: ':dog_ok:', clan_id: 'clan-1', clan_name: 'custom', category: 'custom', source: 'https://cdn/s2.png', logo: '' }
];

const emptyDataRef = { message_ref_id: '' };
const emptyUnlockMap = {};
const emptyCategories = ['custom'];

jest.mock(
	'@mezon/store',
	() => {
		const reactRedux = jest.requireActual<typeof import('react-redux')>('react-redux');
		const slice = jest.requireActual<typeof import('../../../../../store/src/lib/giftStickerEmojiPanel/gifsStickerEmoji.slice')>(
			'../../../../../store/src/lib/giftStickerEmojiPanel/gifsStickerEmoji.slice'
		);
		return {
			...slice,
			emojiRecentActions: { buyItemForSale: jest.fn() },
			emojiSuggestionActions: { setSuggestionEmojiObjPicked: jest.fn() },
			referencesActions: { setIdReferenceMessageReaction: jest.fn(), setDataReferences: jest.fn() },
			selectAddEmojiState: () => false,
			selectAllStickerSuggestion: () => mockStickerList,
			selectClanView: () => true,
			selectClickedOnThreadBoxStatus: () => false,
			selectClickedOnTopicStatus: () => false,
			selectCurrentChannelClanId: () => 'clan-1',
			selectCurrentChannelId: () => 'ch-1',
			selectCurrentChannelParentId: () => '0',
			selectCurrentChannelPrivate: () => 0,
			selectCurrentChannelType: () => 1,
			selectCurrentClanName: () => 'Clan 1',
			selectCurrentTopicId: () => '',
			selectDataReferences: () => emptyDataRef,
			selectIdMessageRefReaction: () => '',
			selectMessageByMessageId: () => undefined,
			selectModeResponsive: () => 1,
			selectPendingUnlockMap: () => emptyUnlockMap,
			selectThreadCurrentChannel: () => undefined,
			MediaType: { STICKER: 0 },
			useAppDispatch: () => reactRedux.useDispatch(),
			useAppSelector: reactRedux.useSelector
		};
	},
	{ virtual: true }
);

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { keyDown: 'keydown', keyUp: 'keyup' } }), { virtual: true });

jest.mock(
	'@mezon/core',
	() => {
		const actualHook = jest.requireActual<typeof import('../../../../../core/src/lib/chat/hooks/useGifsStickersEmojis')>(
			'../../../../../core/src/lib/chat/hooks/useGifsStickersEmojis'
		);
		return {
			...actualHook,
			useAppParams: () => ({ directId: undefined }),
			useAuth: () => ({ userProfile: { user: { id: 'u1', username: 'alice' } } }),
			useChatReaction: () => ({ reactionMessageDispatch: jest.fn() }),
			useChatSending: () => ({ sendMessage: jest.fn() }),
			useCurrentInbox: () => ({ channel_id: 'ch-1' }),
			useEmojiSuggestionContext: () => ({
				categoryEmoji: [{ clan_name: 'custom', clan_logo: '' }],
				categoriesEmoji: ['custom'],
				emojis: mockEmojiList,
				setAddEmojiActionChatbox: jest.fn(),
				shiftPressedState: false,
				setSuggestionEmojiObjPicked: jest.fn(),
				setShiftPressed: jest.fn()
			}),
			useEscapeKeyClose: jest.fn(),
			useGifs: () => ({
				trendingClickingStatus: false,
				setClickedTrendingGif: jest.fn(),
				fetchGifsDataSearch: jest.fn(),
				categoriesStatus: true,
				setShowCategories: jest.fn(),
				buttonArrowBackStatus: false,
				setButtonArrowBack: jest.fn()
			}),
			usePermissionChecker: () => [false]
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzLock: {}, mzShop: {} },
		MzIcons20: { mzArrowLeft: {}, mzChevronRight: {}, mzSearch: {}, mzSpinner: {}, mzUnlock: {} },
		MzIcons24: {
			mzBicycle: {},
			mzClock: {},
			mzEmoji: {},
			mzFlag: {},
			mzFood: {},
			mzGamepad: {},
			mzHeart: {},
			mzLamp: {},
			mzLeaf: {},
			mzShop: {},
			mzStar: {}
		},
		MzIcons32: { mzPlusCircle: {} },
		MzIcons48: { mzLock: {} },
		SpinningIcon: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EEmojiCategory: { CUSTOM: 'custom' },
		EMimeTypes: { sticker: 'sticker' },
		EPermission: { manageClan: 'MANAGE_CLAN' },
		EmojiPlaces: {
			EMOJI_REACTION: 'EMOJI_REACTION',
			EMOJI_REACTION_BOTTOM: 'EMOJI_REACTION_BOTTOM',
			EMOJI_EDITOR_BUZZ: 'EMOJI_EDITOR_BUZZ'
		},
		FOR_SALE_CATE: 'for_sale',
		ITEM_TYPE: { EMOJI: 'emoji', STICKER: 'sticker' },
		MAX_LENGTH_MESSAGE_BUZZ: 100,
		ModeResponsive: { MODE_CLAN: 1 },
		PREDEFINED_EMOJI_CATEGORIES: [],
		RECENT_EMOJI_CATEGORY: 'Recent',
		SubPanelName: { NONE: 'NONE', GIFS: 'GIFS', STICKERS: 'STICKERS', EMOJI: 'EMOJI', SOUNDS: 'SOUNDS' },
		blankReferenceObj: {},
		createImgproxyUrl: (url: string) => url,
		getIdSaleItemFromSource: (src: string) => src,
		getSrcEmoji: (id: string) => `https://cdn/emoji/${id}.png`,
		getSrcSticker: (id: string) => `https://cdn/sticker/${id}.png`,
		isPublicChannel: () => true
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }));
jest.mock('use-debounce', () => ({ useDebouncedCallback: (fn: (...args: unknown[]) => unknown) => fn }));
jest.mock('../GifsStickersEmojis/ModalBuyItem', () => ({ __esModule: true, default: () => null }));
jest.mock('../GifsStickersEmojis/SoundSquare', () => ({ __esModule: true, default: () => null }));
jest.mock('../GifsStickersEmojis/gifs/TenorGifCategories', () => ({ __esModule: true, default: () => null }));
jest.mock(
	'mezon-js',
	() => ({
		ChannelStreamMode: {
			STREAM_MODE_CHANNEL: 2,
			STREAM_MODE_DM: 3,
			STREAM_MODE_GROUP: 4,
			STREAM_MODE_THREAD: 6
		},
		ChannelType: {
			CHANNEL_TYPE_CHANNEL: 1,
			CHANNEL_TYPE_DM: 3,
			CHANNEL_TYPE_GROUP: 4,
			CHANNEL_TYPE_THREAD: 6,
			CHANNEL_TYPE_APP: 7,
			CHANNEL_TYPE_STREAMING: 5
		}
	}),
	{ virtual: true }
);

const { useGifsStickersEmoji } = jest.requireMock<{ useGifsStickersEmoji: () => { subPanelActive: string } }>('@mezon/core');

const origWindow = (globalThis as { window?: unknown }).window;

describe('EmojiPicker & StickerSquare hover storm (NEON-F2-01)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
			(globalThis as { window: unknown }).window = {
				addEventListener: jest.fn(),
				removeEventListener: jest.fn()
			};
		}
	});

	afterAll(() => {
		if (origWindow === undefined) {
			delete (globalThis as { window?: unknown }).window;
		} else {
			(globalThis as { window?: unknown }).window = origWindow;
		}
	});

	it('updates InputSearch placeholder and EmojiHover on emoji hover without re-rendering external layout/composer consumers, and lazy-loads tile images', () => {
		const store = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			},
			preloadedState: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: {
					loadingStatus: 'loaded' as const,
					error: null,
					subPanelActive: 'EMOJI' as never,
					valueInputToCheckHandleSearchState: '',
					placeHolder: null
				}
			}
		});

		let layoutRenders = 0;
		function LayoutShell() {
			layoutRenders += 1;
			const { subPanelActive } = useGifsStickersEmoji();
			return <div data-panel={subPanelActive} />;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<LayoutShell />
					<InputSearch />
					<EmojiCustomPanel isClanView={true} onClose={jest.fn()} />
				</Provider>
			);
		});

		expect(layoutRenders).toBe(1);

		const emojiButtons = renderer.root.findAllByType('button').filter((btn) => typeof btn.props.onMouseEnter === 'function');
		expect(emojiButtons).toHaveLength(mockEmojiList.length);

		const emojiImgs = renderer.root.findAllByType('img').filter((img) => typeof img.props.alt === 'string' && img.props.alt.startsWith(':'));
		expect(emojiImgs.length).toBeGreaterThanOrEqual(mockEmojiList.length);

		for (const btn of emojiButtons) {
			act(() => {
				(btn.props.onMouseEnter as () => void)();
			});
		}

		expect(layoutRenders).toBe(1);
		for (const img of emojiImgs) {
			expect(img.props.loading).toBe('lazy');
		}
		const searchInput = renderer.root.findByType('input');
		expect(searchInput.props.placeholder).toBe(':star:');
		const previewTexts = renderer.root.findAllByType('span').map((node) => node.children.join(''));
		expect(previewTexts).toContain(':star:');

		renderer.unmount();
	});

	it('updates InputSearch placeholder on sticker hover without re-rendering external consumers, and lazy-loads sticker images', () => {
		const store = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			},
			preloadedState: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: {
					loadingStatus: 'loaded' as const,
					error: null,
					subPanelActive: 'STICKERS' as never,
					valueInputToCheckHandleSearchState: '',
					placeHolder: null
				}
			}
		});

		let composerRenders = 0;
		function ComposerShell() {
			composerRenders += 1;
			const { subPanelActive } = useGifsStickersEmoji();
			return <div data-panel={subPanelActive} />;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<ComposerShell />
					<InputSearch />
					<StickerSquare channel={undefined} mode={2} onClose={jest.fn()} />
				</Provider>
			);
		});

		expect(composerRenders).toBe(1);

		const stickerImgs = renderer.root.findAllByType('img').filter((img) => img.props.alt === 'sticker');
		expect(stickerImgs).toHaveLength(mockStickerList.length);

		const stickerTiles = renderer.root.findAllByType('div').filter((div) => typeof div.props.onMouseEnter === 'function');
		expect(stickerTiles).toHaveLength(mockStickerList.length);

		for (const tile of stickerTiles) {
			act(() => {
				(tile.props.onMouseEnter as () => void)();
			});
		}

		expect(composerRenders).toBe(1);
		for (const img of stickerImgs) {
			expect(img.props.loading).toBe('lazy');
		}
		const searchInput = renderer.root.findByType('input');
		expect(searchInput.props.placeholder).toBe(':dog_ok:');

		renderer.unmount();
	});

	it('resets hover placeholder on tab switch, popup close/reopen, and fresh store mount after unmount', () => {
		const store1 = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			},
			preloadedState: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: {
					loadingStatus: 'loaded' as const,
					error: null,
					subPanelActive: 'EMOJI' as never,
					valueInputToCheckHandleSearchState: '',
					placeHolder: null
				}
			}
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Provider store={store1}>
					<InputSearch />
					<EmojiCustomPanel isClanView={true} onClose={jest.fn()} />
				</Provider>
			);
		});

		const starButton = renderer.root.findAllByType('button').find((btn) => typeof btn.props.onMouseEnter === 'function');
		expect(starButton).toBeDefined();
		// Hover the last emoji (:star:) so placeholder is non-default.
		const emojiButtons = renderer.root.findAllByType('button').filter((btn) => typeof btn.props.onMouseEnter === 'function');
		act(() => {
			(emojiButtons[emojiButtons.length - 1].props.onMouseEnter as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':star:');

		// Switching tabs clears the stale emoji hover placeholder.
		act(() => {
			store1.dispatch(gifsStickerEmojiActions.setSubPanelActive('GIFS' as never));
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe('findThePerfectGif');

		// Switch back to EMOJI, hover again, then close (NONE) and reopen (EMOJI).
		act(() => {
			store1.dispatch(gifsStickerEmojiActions.setSubPanelActive('EMOJI' as never));
		});
		act(() => {
			(emojiButtons[emojiButtons.length - 1].props.onMouseEnter as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':star:');

		act(() => {
			store1.dispatch(gifsStickerEmojiActions.setSubPanelActive('NONE' as never));
		});
		act(() => {
			store1.dispatch(gifsStickerEmojiActions.setSubPanelActive('EMOJI' as never));
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe('findThePerfectReaction');

		// Hover again and unmount without dispatching NONE; a fresh store mount must not see the old placeholder.
		act(() => {
			(emojiButtons[emojiButtons.length - 1].props.onMouseEnter as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':star:');

		act(() => {
			renderer.unmount();
		});

		const store2 = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			},
			preloadedState: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: {
					loadingStatus: 'loaded' as const,
					error: null,
					subPanelActive: 'EMOJI' as never,
					valueInputToCheckHandleSearchState: '',
					placeHolder: null
				}
			}
		});

		let renderer2!: TestRenderer;
		act(() => {
			renderer2 = create(
				<Provider store={store2}>
					<InputSearch />
				</Provider>
			);
		});
		expect(renderer2.root.findByType('input').props.placeholder).toBe('findThePerfectReaction');
		act(() => {
			renderer2.unmount();
		});
	});

	it('preserves hover placeholder when clicking the already-active tab button and resets it on real tab transitions', () => {
		const store = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			},
			preloadedState: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: {
					loadingStatus: 'loaded' as const,
					error: null,
					subPanelActive: 'STICKERS' as never,
					valueInputToCheckHandleSearchState: '',
					placeHolder: null
				}
			}
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<GifStickerEmojiPopup />
				</Provider>
			);
		});

		const findTabButton = (label: string) => renderer.root.findAllByType('button').find((btn) => btn.children.join('') === label) as TestInstance;

		// Hover a sticker tile -> placeholder shows ':cat_hi:'.
		const stickerTiles = renderer.root.findAllByType('div').filter((div) => typeof div.props.onMouseEnter === 'function');
		expect(stickerTiles.length).toBeGreaterThan(0);
		act(() => {
			(stickerTiles[0].props.onMouseEnter as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':cat_hi:');

		// Clicking the already-active 'stickers' tab button must keep ':cat_hi:'.
		act(() => {
			(findTabButton('stickers').props.onClick as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':cat_hi:');

		// Switching to the 'emojis' tab clears the sticker hover placeholder.
		act(() => {
			(findTabButton('emojis').props.onClick as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe('findThePerfectReaction');

		// Hover ':star:' emoji -> clicking the already-active 'emojis' tab keeps ':star:'.
		const emojiButtons = renderer.root.findAllByType('button').filter((btn) => typeof btn.props.onMouseEnter === 'function');
		expect(emojiButtons.length).toBeGreaterThan(0);
		act(() => {
			(emojiButtons[emojiButtons.length - 1].props.onMouseEnter as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':star:');

		act(() => {
			(findTabButton('emojis').props.onClick as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe(':star:');

		// Switching to 'gifs' clears the emoji hover placeholder.
		act(() => {
			(findTabButton('gifs').props.onClick as () => void)();
		});
		expect(renderer.root.findByType('input').props.placeholder).toBe('findThePerfectGif');

		act(() => {
			renderer.unmount();
		});
	});
});
