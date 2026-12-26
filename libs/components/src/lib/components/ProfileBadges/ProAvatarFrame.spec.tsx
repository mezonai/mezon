import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { AvatarFrameArea, ProAvatarFrame } from './ProAvatarFrame';

type ElementInstance = {
	type: string;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findByType: (type: string) => ElementInstance;
		findAllByType: (type: string) => ElementInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

type MatchMediaFn = (query: string) => { matches: boolean };

const { act, create } = jest.requireActual<{
	act: (cb: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock(
	'@mezon/utils',
	() => {
		const frames = jest.requireActual<Record<string, unknown>>('../../../../../utils/src/lib/utils/avatarFrames');
		return {
			...frames
		};
	},
	{ virtual: true }
);

const STATIC_SRC = 'https://cdn.komu.vn/avatar-decorator/basic/fest_1.png';
const ANIMATED_SRC = 'https://cdn.komu.vn/avatar-decorator/basic/fest_1.webp';

let hadWindow = false;
let originalWindow: (Window & typeof globalThis) | undefined;
let originalMatchMedia: MatchMediaFn | undefined;

const setMatchMedia = (matches: boolean) => {
	const mockMatchMedia: MatchMediaFn = () => ({ matches });
	if (typeof globalThis.window === 'undefined') {
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			writable: true,
			value: { matchMedia: mockMatchMedia }
		});
	} else {
		Object.defineProperty(globalThis.window, 'matchMedia', {
			configurable: true,
			writable: true,
			value: mockMatchMedia
		});
	}
};

const pointer = (renderer: TestRenderer, eventName: 'onPointerEnter' | 'onPointerOver' | 'onPointerLeave', pointerType = 'mouse') => {
	const wrapper = renderer.root.findAllByType('div')[0];
	const handler = wrapper.props[eventName] as ((event: { pointerType: string }) => void) | undefined;
	act(() => {
		handler?.({ pointerType });
	});
};

const waitIntent = () => {
	act(() => {
		jest.advanceTimersByTime(150);
	});
};

const frameImgs = (renderer: TestRenderer) => renderer.root.findAllByType('img');

const loadAnimated = (renderer: TestRenderer) => {
	const animated = frameImgs(renderer).find((img) => img.props.src === ANIMATED_SRC);
	act(() => {
		(animated?.props.onLoad as (() => void) | undefined)?.();
	});
};

const visibleSrcs = (renderer: TestRenderer) =>
	frameImgs(renderer)
		.filter((img) => (img.props.style as { visibility?: string } | undefined)?.visibility !== 'hidden')
		.map((img) => img.props.src);

describe('ProAvatarFrame', () => {
	beforeEach(() => {
		hadWindow = typeof globalThis.window !== 'undefined';
		originalWindow = hadWindow ? globalThis.window : undefined;
		originalMatchMedia = hadWindow ? (globalThis.window.matchMedia as MatchMediaFn | undefined) : undefined;
		setMatchMedia(false);
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
		if (!hadWindow) {
			Reflect.deleteProperty(globalThis, 'window');
		} else if (originalWindow) {
			Object.defineProperty(originalWindow, 'matchMedia', {
				configurable: true,
				writable: true,
				value: originalMatchMedia
			});
		}
	});

	it('shows the static frame at rest and the animated frame only after a mouse hover lasts and the webp loads', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		expect(visibleSrcs(renderer)).toEqual([STATIC_SRC]);

		pointer(renderer, 'onPointerEnter');
		expect(frameImgs(renderer)).toHaveLength(1);

		waitIntent();
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC, ANIMATED_SRC]);
		expect(visibleSrcs(renderer)).toEqual([STATIC_SRC, ANIMATED_SRC]);

		loadAnimated(renderer);
		expect(visibleSrcs(renderer)).toEqual([ANIMATED_SRC]);

		pointer(renderer, 'onPointerLeave');
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
		expect(visibleSrcs(renderer)).toEqual([STATIC_SRC]);
		renderer.unmount();
	});

	it('does not start the animated frame when the pointer leaves before the hover intent delay', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		pointer(renderer, 'onPointerEnter');
		act(() => {
			jest.advanceTimersByTime(100);
		});
		pointer(renderer, 'onPointerLeave');
		waitIntent();
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
		renderer.unmount();
	});

	it('ignores touch and pen pointers', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		pointer(renderer, 'onPointerEnter', 'touch');
		waitIntent();
		pointer(renderer, 'onPointerEnter', 'pen');
		waitIntent();
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
		renderer.unmount();
	});

	it('keeps the static frame on hover when prefers-reduced-motion is reduce', () => {
		setMatchMedia(true);
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		pointer(renderer, 'onPointerEnter');
		waitIntent();
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
		renderer.unmount();
	});

	it('keeps the static frame visible and hides the broken image when the animated webp fails to load', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		pointer(renderer, 'onPointerEnter');
		waitIntent();
		const style: { display?: string } = {};
		const animated = frameImgs(renderer).find((img) => img.props.src === ANIMATED_SRC);
		act(() => {
			(animated?.props.onError as ((event: unknown) => void) | undefined)?.({ currentTarget: { style } });
		});
		expect(style.display).toBe('none');
		expect(visibleSrcs(renderer)).toContain(STATIC_SRC);
		renderer.unmount();
	});

	it('keeps one animated webp frame with no hover handlers when animated is true', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1" animated>
				<span>avatar</span>
			</ProAvatarFrame>
		);
		expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([ANIMATED_SRC]);
		expect(renderer.root.findByType('div').props.onPointerEnter).toBeUndefined();
		renderer.unmount();
	});

	it('renders only the children for a non-Pro user', () => {
		const renderer = create(
			<ProAvatarFrame isPro={false} userId="free-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		expect(frameImgs(renderer)).toHaveLength(0);
		renderer.unmount();
	});

	describe('inside AvatarFrameArea', () => {
		const card = (speaking: boolean) => (
			<AvatarFrameArea speaking={speaking} className="card">
				<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
					<span>avatar</span>
				</ProAvatarFrame>
			</AvatarFrameArea>
		);
		const say = (renderer: TestRenderer, speaking: boolean) => act(() => renderer.update(card(speaking)));

		it('plays while the user speaks or the mouse is on the card, and stops as soon as both end', () => {
			const renderer = create(card(false));
			expect(visibleSrcs(renderer)).toEqual([STATIC_SRC]);

			say(renderer, true);
			expect(visibleSrcs(renderer)).toEqual([STATIC_SRC, ANIMATED_SRC]);
			loadAnimated(renderer);
			expect(visibleSrcs(renderer)).toEqual([ANIMATED_SRC]);

			pointer(renderer, 'onPointerOver');
			waitIntent();
			say(renderer, false);
			expect(visibleSrcs(renderer)).toEqual([ANIMATED_SRC]);

			pointer(renderer, 'onPointerLeave');
			expect(visibleSrcs(renderer)).toEqual([STATIC_SRC]);

			say(renderer, true);
			expect(visibleSrcs(renderer)).toEqual([STATIC_SRC, ANIMATED_SRC]);
			loadAnimated(renderer);
			say(renderer, false);
			expect(visibleSrcs(renderer)).toEqual([STATIC_SRC]);
			renderer.unmount();
		});

		it('keeps playing when speech ends right after the mouse reaches the card', () => {
			const renderer = create(card(true));
			loadAnimated(renderer);
			pointer(renderer, 'onPointerOver');
			say(renderer, false);
			expect(visibleSrcs(renderer)).toEqual([ANIMATED_SRC]);
			renderer.unmount();
		});

		it('does not fetch the animation when the mouse only passes over the card', () => {
			const renderer = create(card(false));
			pointer(renderer, 'onPointerOver');
			act(() => void jest.advanceTimersByTime(149));
			pointer(renderer, 'onPointerOver');
			pointer(renderer, 'onPointerLeave');
			waitIntent();
			expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
			renderer.unmount();
		});

		it('starts one hover delay even when the mouse crosses the children of the card', () => {
			const renderer = create(card(false));
			pointer(renderer, 'onPointerOver');
			act(() => void jest.advanceTimersByTime(100));
			pointer(renderer, 'onPointerOver');
			act(() => void jest.advanceTimersByTime(50));
			expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC, ANIMATED_SRC]);
			renderer.unmount();
		});

		it('keeps the static frame while speaking when prefers-reduced-motion is reduce', () => {
			setMatchMedia(true);
			const renderer = create(card(true));
			expect(frameImgs(renderer).map((img) => img.props.src)).toEqual([STATIC_SRC]);
			renderer.unmount();
		});
	});
});
