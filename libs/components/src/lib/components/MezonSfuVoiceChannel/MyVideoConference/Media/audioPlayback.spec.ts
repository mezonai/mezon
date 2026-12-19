import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createElement, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { SfuAudioTrack } from './SfuAudioTrack';
import { SfuRoomAudioRenderer } from './SfuRoomAudioRenderer';
import { attachAudioPlayback, isIosWebKit, unlockAudioPlayback } from './audioPlayback';

jest.mock('react-dom', () => {
	const actual = jest.requireActual<Record<string, unknown>>('react-dom');
	return {
		...actual,
		createPortal: jest.fn((children: unknown) => children)
	};
});

jest.mock(
	'@mezon/store',
	() => ({
		selectVoiceUserVolumes: () => ({}),
		useAppSelector: (selector: () => unknown) => selector()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		setPreferredOutputDeviceId: jest.fn(),
		sinkIdForHtmlMediaElement: (deviceId: string) => (deviceId === 'default' ? '' : deviceId)
	}),
	{ virtual: true }
);

type TestRenderer = { unmount: () => void; update: (element: ReactElement) => void };
const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options: { createNodeMock: () => unknown }) => TestRenderer;
}>('react-test-renderer');

const originalMediaStream = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

class FakeMediaStream {
	tracks: MediaStreamTrack[];
	constructor(tracks: MediaStreamTrack[] = []) {
		this.tracks = tracks;
	}
}

const createTrack = (id = 'remote-audio-1') =>
	Object.assign(new EventTarget(), {
		id,
		kind: 'audio',
		readyState: 'live'
	}) as unknown as MediaStreamTrack;

const createNotAllowedError = () => {
	const error = new Error('Playback not allowed');
	error.name = 'NotAllowedError';
	return error;
};

let cleanups: Array<() => void> = [];
let renderer: TestRenderer | undefined;

beforeEach(() => {
	jest.useFakeTimers();
	cleanups = [];
	Object.defineProperty(globalThis, 'MediaStream', { configurable: true, writable: true, value: FakeMediaStream });
	Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: new EventTarget() });
});

afterEach(() => {
	act(() => renderer?.unmount());
	renderer = undefined;
	for (const cleanup of cleanups) cleanup();
	cleanups = [];
	jest.useRealTimers();
	if (originalMediaStream) Object.defineProperty(globalThis, 'MediaStream', originalMediaStream);
	else Reflect.deleteProperty(globalThis, 'MediaStream');
	if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
	else Reflect.deleteProperty(globalThis, 'document');
	if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
	else Reflect.deleteProperty(globalThis, 'navigator');
});

describe('isIosWebKit', () => {
	const setNavigator = (value: Partial<Navigator> | undefined) => {
		Object.defineProperty(globalThis, 'navigator', {
			configurable: true,
			writable: true,
			value
		});
	};

	it('detects iPad, iPhone, and iPadOS desktop-mode Safari while excluding macOS and Chrome', () => {
		setNavigator({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)', platform: 'iPad', maxTouchPoints: 5 });
		expect(isIosWebKit()).toBe(true);

		setNavigator({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 });
		expect(isIosWebKit()).toBe(true);

		setNavigator({
			userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
			platform: 'MacIntel',
			maxTouchPoints: 5
		});
		expect(isIosWebKit()).toBe(true);

		setNavigator({
			userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
			platform: 'MacIntel',
			maxTouchPoints: 0
		});
		expect(isIosWebKit()).toBe(false);

		setNavigator({
			userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
			platform: 'Linux x86_64',
			maxTouchPoints: 0
		});
		expect(isIosWebKit()).toBe(false);
	});
});

describe('attachAudioPlayback', () => {
	const createElement = (playImpl: () => Promise<void>) =>
		Object.assign(new EventTarget(), {
			muted: false,
			volume: 1,
			paused: true,
			srcObject: null as MediaStream | null,
			play: jest.fn(playImpl),
			pause: jest.fn()
		}) as unknown as HTMLAudioElement & { play: ReturnType<typeof jest.fn>; pause: ReturnType<typeof jest.fn> };

	const flushMicrotasks = async () => {
		await Promise.resolve();
		await Promise.resolve();
	};

	it('notifies onBlockedChange on NotAllowedError without triggering onFailure and unlocks on touchend, click, and unlockAudioPlayback', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack();
		const onFailure = jest.fn();
		const onBlockedChange = jest.fn();
		let allowPlay = false;

		const element = createElement(() => {
			if (!allowPlay) return Promise.reject(createNotAllowedError());
			(element as { paused: boolean }).paused = false;
			return Promise.resolve();
		});

		const cleanup = attachAudioPlayback(element, track, onFailure, onBlockedChange);
		cleanups.push(cleanup);
		await flushMicrotasks();

		expect(onBlockedChange).toHaveBeenCalledTimes(1);
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		jest.advanceTimersByTime(20_000);
		expect(onFailure).not.toHaveBeenCalled();

		allowPlay = true;
		document.dispatchEvent(new Event('touchend'));
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(2);
		expect(onBlockedChange).toHaveBeenCalledWith(track, false);

		allowPlay = false;
		(element as { paused: boolean }).paused = true;
		element.dispatchEvent(new Event('pause'));
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		allowPlay = true;
		document.dispatchEvent(new Event('click'));
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(4);
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		allowPlay = false;
		(element as { paused: boolean }).paused = true;
		element.dispatchEvent(new Event('pause'));
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		allowPlay = true;
		unlockAudioPlayback();
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(6);
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		warnSpy.mockRestore();
	});

	it('clears blocked state on cleanup so removed tracks do not leave the unlock banner active', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack();
		const onBlockedChange = jest.fn();
		const element = createElement(() => Promise.reject(createNotAllowedError()));

		const cleanup = attachAudioPlayback(element, track, undefined, onBlockedChange);
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		cleanup();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);
		warnSpy.mockRestore();
	});

	it('ignores pointerdown, keeps blocked state when gesture play rejects, and lets a gesture override a stale pending play', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack();
		const onBlockedChange = jest.fn();
		const pendingResolvers: Array<{ resolve: () => void; reject: (reason?: unknown) => void }> = [];
		const element = createElement(
			() =>
				new Promise<void>((resolve, reject) => {
					pendingResolvers.push({ resolve, reject });
				})
		);

		const cleanup = attachAudioPlayback(element, track, undefined, onBlockedChange);
		cleanups.push(cleanup);
		expect(element.play).toHaveBeenCalledTimes(1);

		// Initial play rejects with NotAllowedError -> blocked becomes true.
		pendingResolvers[0].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenCalledTimes(1);
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		// pointerdown must not consume unlock or emit false while blocked.
		document.dispatchEvent(new Event('pointerdown'));
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(1);
		expect(onBlockedChange).toHaveBeenCalledTimes(1);

		// A touchend whose play() is still pending deduplicates immediate click / unlockAudioPlayback from the same tap.
		document.dispatchEvent(new Event('touchend'));
		expect(element.play).toHaveBeenCalledTimes(2);
		document.dispatchEvent(new Event('click'));
		unlockAudioPlayback();
		expect(element.play).toHaveBeenCalledTimes(2);
		expect(onBlockedChange).toHaveBeenCalledTimes(1);
		pendingResolvers[1].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenCalledTimes(1);

		// Once that failed gesture play settles, a subsequent tap can retry and succeed.
		document.dispatchEvent(new Event('touchend'));
		expect(element.play).toHaveBeenCalledTimes(3);
		pendingResolvers[2].resolve();
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		// Pending non-gesture play from unmute must be overridden by click, and its late rejection must be ignored.
		(element as { paused: boolean }).paused = true;
		track.dispatchEvent(new Event('unmute'));
		expect(element.play).toHaveBeenCalledTimes(4);

		document.dispatchEvent(new Event('click'));
		expect(element.play).toHaveBeenCalledTimes(5);

		pendingResolvers[4].resolve();
		await flushMicrotasks();
		const callCountAfterResolve = onBlockedChange.mock.calls.length;

		pendingResolvers[3].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenCalledTimes(callCountAfterResolve);
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		warnSpy.mockRestore();
	});

	it('skips pause retry while document is hidden and resumes automatically when returning to visible', async () => {
		const track = createTrack();
		const onBlockedChange = jest.fn();
		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'visible' });
		const element = createElement(() => {
			(element as { paused: boolean }).paused = false;
			return Promise.resolve();
		});

		const cleanup = attachAudioPlayback(element, track, undefined, onBlockedChange);
		cleanups.push(cleanup);
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(1);

		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'hidden' });
		(element as { paused: boolean }).paused = true;
		element.dispatchEvent(new Event('pause'));
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(1);
		expect(onBlockedChange).not.toHaveBeenCalled();

		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'visible' });
		document.dispatchEvent(new Event('visibilitychange'));
		await flushMicrotasks();
		expect(element.play).toHaveBeenCalledTimes(2);
		expect(onBlockedChange).not.toHaveBeenCalled();
	});

	it('attempts non-gesture recovery on visibilitychange even when blocked and lets a tap override it', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack();
		const onBlockedChange = jest.fn();
		const pendingResolvers: Array<{ resolve: () => void; reject: (reason?: unknown) => void }> = [];
		const element = createElement(
			() =>
				new Promise<void>((resolve, reject) => {
					pendingResolvers.push({ resolve, reject });
				})
		);

		const cleanup = attachAudioPlayback(element, track, undefined, onBlockedChange);
		cleanups.push(cleanup);
		pendingResolvers[0].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'visible' });
		document.dispatchEvent(new Event('visibilitychange'));
		expect(element.play).toHaveBeenCalledTimes(2);

		// A user tap while visibilitychange play is still pending must not be deduplicated.
		document.dispatchEvent(new Event('touchend'));
		expect(element.play).toHaveBeenCalledTimes(3);

		pendingResolvers[2].resolve();
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		// When visibilitychange recovery itself resolves cleanly, blocked clears.
		(element as { paused: boolean }).paused = true;
		element.dispatchEvent(new Event('pause'));
		pendingResolvers[3].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, true);

		document.dispatchEvent(new Event('visibilitychange'));
		expect(element.play).toHaveBeenCalledTimes(5);
		pendingResolvers[4].resolve();
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(track, false);

		warnSpy.mockRestore();
	});

	it('treats plain { name: "NotAllowedError" } rejection objects as blocked without calling onFailure', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack();
		const onFailure = jest.fn();
		const onBlockedChange = jest.fn();
		const element = createElement(() => Promise.reject({ name: 'NotAllowedError' }));

		const cleanup = attachAudioPlayback(element, track, onFailure, onBlockedChange);
		cleanups.push(cleanup);
		await flushMicrotasks();

		expect(onBlockedChange).toHaveBeenCalledWith(track, true);
		jest.advanceTimersByTime(20_000);
		expect(onFailure).not.toHaveBeenCalled();

		warnSpy.mockRestore();
	});
});

describe('SfuAudioTrack playback attachment', () => {
	it('attaches playback synchronously without waiting for microtasks when setSinkId is unsupported and enables autoPlay', () => {
		const audio = Object.assign(new EventTarget(), {
			muted: false,
			volume: 1,
			paused: false,
			srcObject: null as MediaStream | null,
			play: jest.fn(() => Promise.resolve()),
			pause: jest.fn()
		});
		const track = createTrack();

		act(() => {
			renderer = create(createElement(SfuAudioTrack, { track, muted: false, volume: 1, sinkId: 'default' }), {
				createNodeMock: () => audio
			});
		});

		expect(audio.play).toHaveBeenCalledTimes(1);
		expect(audio.srcObject).toBeInstanceOf(FakeMediaStream);
	});
});

describe('SfuRoomAudioRenderer portaling', () => {
	it('portals audio container into document.body when available and renders inline otherwise', () => {
		const fakeBody = { nodeType: 1 } as unknown as HTMLElement;
		const portalMock = createPortal as unknown as ReturnType<typeof jest.fn>;
		portalMock.mockClear();
		const track = createTrack();
		const createMockAudio = () =>
			Object.assign(new EventTarget(), {
				muted: false,
				volume: 1,
				paused: false,
				srcObject: null as MediaStream | null,
				play: jest.fn(() => Promise.resolve()),
				pause: jest.fn()
			});
		const props = {
			participants: [{ id: 'p-1', peerId: '1', userId: 'u-1', audio: track }],
			mutedParticipantIds: new Set<string>()
		};

		Object.defineProperty(document, 'body', { configurable: true, writable: true, value: undefined });
		act(() => {
			renderer = create(createElement(SfuRoomAudioRenderer, props), { createNodeMock: createMockAudio });
		});
		expect(portalMock).not.toHaveBeenCalled();
		act(() => renderer?.unmount());
		renderer = undefined;

		Object.defineProperty(document, 'body', { configurable: true, writable: true, value: fakeBody });
		act(() => {
			renderer = create(createElement(SfuRoomAudioRenderer, props), { createNodeMock: createMockAudio });
		});
		expect(portalMock).toHaveBeenCalledTimes(1);
		expect(portalMock.mock.calls[0]?.[1]).toBe(fakeBody);
	});
});
