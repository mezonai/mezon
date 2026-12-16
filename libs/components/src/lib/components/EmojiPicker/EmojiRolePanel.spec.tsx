import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { EmojiRolePanel } from './EmojiRolePanel';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAllByType: (type: string) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (el: ReactElement) => unknown }) => TestRenderer;
}>('react-test-renderer');

const mockEmojiContext = jest.fn(() => ({
	categoryEmoji: [],
	categoriesEmoji: ['Favorites', 'Recent', 'Smileys', 'Nature'],
	emojis: []
}));

jest.mock(
	'@mezon/core',
	() => ({
		useEmojiSuggestionContext: () => mockEmojiContext(),
		useEscapeKeyClose: jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons20: { mzChevronRight: 'chevron' },
		MzIcons24: {
			mzStar: 'star',
			mzClock: 'clock',
			mzEmoji: 'emoji',
			mzLeaf: 'leaf',
			mzFood: 'food',
			mzGamepad: 'gamepad',
			mzBicycle: 'bicycle',
			mzLamp: 'lamp',
			mzHeart: 'heart',
			mzFlag: 'flag'
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		PREDEFINED_EMOJI_CATEGORIES: ['Smileys', 'Nature'],
		RECENT_EMOJI_CATEGORY: 'Recent',
		createImgproxyUrl: (url: string) => url,
		getSrcEmoji: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

describe('EmojiRolePanel scroll throttling', () => {
	const originalWindow = globalThis.window;
	let rafQueue: Array<{ id: number; callback: () => void }>;
	let nextRafId: number;
	let rafSpy: jest.Mock<(cb: () => void) => number>;
	let cancelRafSpy: jest.Mock<(id: number) => void>;

	beforeEach(() => {
		mockEmojiContext.mockClear();
		rafQueue = [];
		nextRafId = 1;
		rafSpy = jest.fn((cb: () => void) => {
			const id = nextRafId++;
			rafQueue.push({ id, callback: cb });
			return id;
		});
		cancelRafSpy = jest.fn((id: number) => {
			rafQueue = rafQueue.filter((item) => item.id !== id);
		});

		Object.defineProperty(globalThis, 'window', {
			value: {
				requestAnimationFrame: rafSpy,
				cancelAnimationFrame: cancelRafSpy
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			value: originalWindow,
			configurable: true,
			writable: true
		});
	});

	const flushRaf = () => {
		const pending = [...rafQueue];
		rafQueue = [];
		pending.forEach((item) => item.callback());
	};

	it('throttles scroll measurements to one per animation frame, avoids redundant state updates, and cancels pending rAF on unmount', () => {
		const listeners: Record<string, Array<() => void>> = {};
		const containerRectSpy = jest.fn(() => ({ top: 100, bottom: 400 }));
		const addEventListenerSpy = jest.fn((event: string, cb: () => void) => {
			listeners[event] = listeners[event] || [];
			listeners[event].push(cb);
		});
		const removeEventListenerSpy = jest.fn((event: string, cb: () => void) => {
			listeners[event] = (listeners[event] || []).filter((fn) => fn !== cb);
		});

		const categoryTops: Record<string, { top: number; bottom: number }> = {
			Favorites: { top: 100, bottom: 200 },
			Recent: { top: 200, bottom: 300 },
			Smileys: { top: 300, bottom: 450 },
			Nature: { top: 450, bottom: 600 }
		};
		const categoryRectSpy = jest.fn((name: string) => categoryTops[name]);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<EmojiRolePanel onEmojiSelect={jest.fn()} onClose={jest.fn()} />, {
				createNodeMock: (el: ReactElement<{ className?: string; children?: ReactElement<{ categoryName?: string }> }>) => {
					if (typeof el.props?.className === 'string' && el.props.className.includes('max-h-[352px]')) {
						return {
							addEventListener: addEventListenerSpy,
							removeEventListener: removeEventListenerSpy,
							getBoundingClientRect: containerRectSpy
						};
					}
					if (el.props?.className === 'w-full' && el.props?.children?.props?.categoryName) {
						const categoryName = el.props.children.props.categoryName;
						return {
							getBoundingClientRect: () => categoryRectSpy(categoryName)
						};
					}
					return {};
				}
			});
		});

		expect(addEventListenerSpy).toHaveBeenCalledWith('scroll', expect.any(Function));
		expect(mockEmojiContext).toHaveBeenCalledTimes(1);

		const scrollHandler = listeners['scroll'][0];
		for (let i = 0; i < 10; i++) {
			scrollHandler();
		}

		expect(rafSpy).toHaveBeenCalledTimes(1);
		expect(containerRectSpy).toHaveBeenCalledTimes(0);
		expect(categoryRectSpy).toHaveBeenCalledTimes(0);

		act(() => {
			flushRaf();
		});

		expect(containerRectSpy).toHaveBeenCalledTimes(1);
		expect(categoryRectSpy).toHaveBeenCalledTimes(4);
		const rendersAfterCategoryChange = mockEmojiContext.mock.calls.length;
		expect(rendersAfterCategoryChange).toBeGreaterThan(1);
		const categoryButtons = renderer.root.findAllByType('button').slice(0, 4);
		expect(String(categoryButtons[0].props.className)).toContain('bg-item-theme');

		for (let i = 0; i < 5; i++) {
			scrollHandler();
		}
		expect(rafSpy).toHaveBeenCalledTimes(2);

		act(() => {
			flushRaf();
		});

		expect(containerRectSpy).toHaveBeenCalledTimes(2);
		expect(mockEmojiContext).toHaveBeenCalledTimes(rendersAfterCategoryChange);

		scrollHandler();
		expect(rafSpy).toHaveBeenCalledTimes(3);
		const pendingId = rafQueue[0].id;

		act(() => {
			renderer.unmount();
		});

		expect(cancelRafSpy).toHaveBeenCalledWith(pendingId);
		expect(removeEventListenerSpy).toHaveBeenCalledWith('scroll', scrollHandler);
	});
});
