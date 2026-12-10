import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ProAvatarFrame } from './ProAvatarFrame';

type ElementInstance = {
	type: string;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findByType: (type: string) => ElementInstance;
		findAllByType: (type: string) => ElementInstance[];
	};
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

const pointer = (renderer: TestRenderer, eventName: 'onPointerEnter' | 'onPointerLeave', pointerType = 'mouse') => {
	const wrapper = renderer.root.findByType('div');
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

	it('keeps the static frame visible when the animated webp never loads', () => {
		const renderer = create(
			<ProAvatarFrame isPro userId="pro-user" frameId="fest_1">
				<span>avatar</span>
			</ProAvatarFrame>
		);
		pointer(renderer, 'onPointerEnter');
		waitIntent();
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
});
