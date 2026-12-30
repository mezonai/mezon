/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AudioTrack } from '@mezon/store';
import { cleanup, renderHook } from '@testing-library/react';
import { useAudioMediaSession } from './useAudioMediaSession';

class FakeAudio extends EventTarget {
	duration = 230;
	playbackRate = 1;
	currentTime = 40;
	pause = jest.fn();
}

let mockAudio: FakeAudio;
let mockPipOpen = false;
const mockPlay = jest.fn();
const mockSeek = jest.fn();

jest.mock('./audioPlayer', () => ({
	getAudioElement: () => mockAudio,
	getAudioPosition: () => mockAudio.currentTime,
	playAudioTrack: (track: AudioTrack) => mockPlay(track.id),
	seekAudioTrack: (id: string, seconds: number) => mockSeek(id, seconds)
}));
jest.mock('../StreamPlayer/streamPip', () => ({ isStreamPipOpen: () => mockPipOpen }));

type Handler = ((details: { seekTime?: number; seekOffset?: number }) => void) | null;

const handlers: Record<string, Handler> = {};
const positions: unknown[] = [];
const session = {
	metadata: null as { title?: string; artist?: string; artwork?: unknown } | null,
	playbackState: 'none',
	setActionHandler: (action: string, handler: Handler) => {
		handlers[action] = handler;
	},
	setPositionState: (state?: unknown) => positions.push(state)
};

const track: AudioTrack = { id: 't1', url: 'u', messageId: 'm1', kind: 'music', cover: 'cover.jpg' };
const panel = { track, title: 'song.mp3', artist: '# music-room', duration: 230, playing: true, shown: true };
const use = (props = panel) => renderHook((next: typeof panel) => useAudioMediaSession(next), { initialProps: props });

describe('useAudioMediaSession', () => {
	beforeEach(() => {
		mockAudio = new FakeAudio();
		mockPipOpen = false;
		mockPlay.mockClear();
		mockSeek.mockClear();
		positions.length = 0;
		Object.keys(handlers).forEach((action) => delete handlers[action]);
		Object.assign(session, { metadata: null, playbackState: 'none' });
		Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
		(globalThis as { MediaMetadata?: unknown }).MediaMetadata = class {
			constructor(init: object) {
				Object.assign(this, init);
			}
		};
	});

	afterEach(cleanup);

	it('shows the name, the channel, the cover and the position', () => {
		const { rerender } = use();
		expect(session.metadata).toEqual({ title: 'song.mp3', artist: '# music-room', artwork: [{ src: 'cover.jpg' }] });
		expect(session.playbackState).toBe('playing');
		expect(positions.at(-1)).toEqual({ duration: 230, playbackRate: 1, position: 40 });
		mockAudio.currentTime = 90;
		mockAudio.dispatchEvent(new Event('seeked'));
		expect(positions.at(-1)).toEqual({ duration: 230, playbackRate: 1, position: 90 });
		rerender({ ...panel, playing: false });
		expect(session.playbackState).toBe('paused');
	});

	it('uses the known length of a recording that reports none, and waits when there is none', () => {
		mockAudio.duration = Infinity;
		use({ ...panel, duration: 12 });
		expect(positions.at(-1)).toMatchObject({ duration: 12, position: 12 });
		positions.length = 0;
		use({ ...panel, duration: 0 });
		expect(positions).toEqual([]);
	});

	it('controls the player from the panel', () => {
		use();
		handlers.play?.({});
		expect(mockPlay).toHaveBeenCalledWith('t1');
		handlers.pause?.({});
		expect(mockAudio.pause).toHaveBeenCalledTimes(1);
		handlers.seekto?.({ seekTime: 120 });
		handlers.seekbackward?.({});
		handlers.seekforward?.({ seekOffset: 30 });
		expect(mockSeek.mock.calls).toEqual([
			['t1', 120],
			['t1', 30],
			['t1', 70]
		]);
	});

	it('takes the buttons back when it plays again after another part of the app used them', () => {
		const { rerender } = use();
		rerender({ ...panel, playing: false });
		handlers.play = null;
		rerender(panel);
		expect(handlers.play).toBeTruthy();
	});

	it('leaves the panel when it is no longer shown', () => {
		const { rerender } = use();
		rerender({ ...panel, playing: false, shown: false });
		expect(session.metadata).toBeNull();
		expect(session.playbackState).toBe('none');
		expect(positions.at(-1)).toBeUndefined();
		expect(Object.values(handlers).every((handler) => handler === null)).toBe(true);
	});

	it('does not touch the buttons of the picture-in-picture window of a stream', () => {
		mockPipOpen = true;
		const pipPlay = jest.fn();
		handlers.play = pipPlay as Handler;
		const { unmount } = use();
		expect(handlers.play).toBe(pipPlay);
		unmount();
		expect(handlers.play).toBe(pipPlay);
	});

	it('takes the buttons when the window of the stream closes while the file plays', () => {
		mockPipOpen = true;
		const { unmount } = use();
		expect(handlers.play).toBeUndefined();
		mockPipOpen = false;
		document.body.dispatchEvent(new Event('leavepictureinpicture', { bubbles: true }));
		handlers.pause?.({});
		handlers.seekto?.({ seekTime: 12 });
		expect(mockAudio.pause).toHaveBeenCalledTimes(1);
		expect(mockSeek).toHaveBeenLastCalledWith('t1', 12);
		unmount();
		document.body.dispatchEvent(new Event('leavepictureinpicture', { bubbles: true }));
		expect(handlers.play).toBeNull();
	});
});
