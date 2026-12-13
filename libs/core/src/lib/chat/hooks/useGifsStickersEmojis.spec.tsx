import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, create } from 'react-test-renderer';
import { GIFS_STICKERS_EMOJIS_FEATURE_KEY, gifsStickerEmojiReducer } from '../../../../../store/src/lib/giftStickerEmojiPanel/gifsStickerEmoji.slice';
import { useGifsStickersEmoji, useGifsStickersEmojiPlaceholder } from './useGifsStickersEmojis';

jest.mock(
	'@mezon/store',
	() => {
		const reactRedux = jest.requireActual('react-redux');
		const slice = jest.requireActual('../../../../../store/src/lib/giftStickerEmojiPanel/gifsStickerEmoji.slice');
		return {
			...slice,
			useAppDispatch: () => reactRedux.useDispatch(),
			useAppSelector: reactRedux.useSelector
		};
	},
	{ virtual: true }
);

jest.mock('@mezon/utils', () => ({
	SubPanelName: {
		NONE: 'NONE',
		GIFS: 'GIFS',
		STICKERS: 'STICKERS',
		EMOJI: 'EMOJI',
		SOUNDS: 'SOUNDS'
	}
}));

describe('useGifsStickersEmoji hover isolation (NEON-F2-01)', () => {
	it('does not dispatch Redux actions or re-render subPanelActive/search subscribers when hover placeholder changes', () => {
		const store = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			}
		});

		const dispatchedActions: string[] = [];
		const origDispatch = store.dispatch;
		store.dispatch = ((action: { type: string }) => {
			dispatchedActions.push(action.type);
			return origDispatch(action as never);
		}) as typeof store.dispatch;

		let layoutRenderCount = 0;
		let latestHookApi!: ReturnType<typeof useGifsStickersEmoji>;

		function LayoutConsumer() {
			layoutRenderCount += 1;
			const { subPanelActive } = useGifsStickersEmoji();
			return <div data-panel={subPanelActive} />;
		}

		function HoverTrigger() {
			latestHookApi = useGifsStickersEmoji();
			return null;
		}

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<LayoutConsumer />
					<HoverTrigger />
				</Provider>
			);
		});

		expect(layoutRenderCount).toBe(1);
		dispatchedActions.length = 0;

		act(() => {
			latestHookApi.setPlaceHolderInput(':smile:');
			latestHookApi.setPlaceHolderInput(':wave:');
			latestHookApi.setPlaceHolderInput(':fire:');
		});

		expect(dispatchedActions).toEqual([]);
		expect(layoutRenderCount).toBe(1);

		// SubPanelName updates still flow through Redux normally.
		act(() => {
			latestHookApi.setSubPanelActive('EMOJI' as never);
		});
		expect(dispatchedActions).toEqual(['gifsStickersEmojis/setSubPanelActive']);
		expect(layoutRenderCount).toBe(2);

		renderer.unmount();
	});

	it('clears the hover placeholder when closing the panel or unmounting the last subscriber', () => {
		const store1 = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			}
		});

		let latestApi!: ReturnType<typeof useGifsStickersEmoji>;
		let latestPlaceholder: string | null = null;

		function Subscriber() {
			latestPlaceholder = useGifsStickersEmojiPlaceholder();
			latestApi = useGifsStickersEmoji();
			return <div data-placeholder={latestPlaceholder ?? ''} />;
		}

		let renderer1!: ReturnType<typeof create>;
		act(() => {
			renderer1 = create(
				<Provider store={store1}>
					<Subscriber />
				</Provider>
			);
		});

		act(() => {
			latestApi.setPlaceHolderInput(':star:');
		});
		expect(latestPlaceholder).toBe(':star:');

		// Reactivating the already-active tab must preserve the hovered placeholder.
		act(() => {
			latestApi.setSubPanelActive('EMOJI' as never);
		});
		act(() => {
			latestApi.setPlaceHolderInput(':star:');
		});
		act(() => {
			latestApi.setSubPanelActive('EMOJI' as never);
		});
		expect(latestPlaceholder).toBe(':star:');

		// Switching to a different tab clears it.
		act(() => {
			latestApi.setSubPanelActive('GIFS' as never);
		});
		expect(latestPlaceholder).toBeNull();

		act(() => {
			latestApi.setPlaceHolderInput(':star:');
		});
		expect(latestPlaceholder).toBe(':star:');

		act(() => {
			latestApi.setSubPanelActive('NONE' as never);
		});
		expect(latestPlaceholder).toBeNull();

		act(() => {
			latestApi.setPlaceHolderInput(':fire:');
		});
		expect(latestPlaceholder).toBe(':fire:');

		act(() => {
			renderer1.unmount();
		});

		const store2 = configureStore({
			reducer: {
				[GIFS_STICKERS_EMOJIS_FEATURE_KEY]: gifsStickerEmojiReducer
			}
		});

		let secondPlaceholder: string | null = 'unset';
		function FreshSubscriber() {
			secondPlaceholder = useGifsStickersEmojiPlaceholder();
			return <div data-placeholder={secondPlaceholder ?? ''} />;
		}

		let renderer2!: ReturnType<typeof create>;
		act(() => {
			renderer2 = create(
				<Provider store={store2}>
					<FreshSubscriber />
				</Provider>
			);
		});
		expect(secondPlaceholder).toBeNull();

		act(() => {
			renderer2.unmount();
		});
	});
});
