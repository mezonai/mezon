import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { attachRemoteCallMediaPlayback, mergeRemoteCallTrack } from './remoteCallMedia';

const originalMediaStream = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

class FakeMediaStream {
	private tracks: MediaStreamTrack[];
	constructor(tracks: MediaStreamTrack[] = []) {
		this.tracks = [...tracks];
	}
	getTracks() {
		return [...this.tracks];
	}
	addTrack(track: MediaStreamTrack) {
		if (!this.tracks.includes(track)) this.tracks.push(track);
	}
	removeTrack(track: MediaStreamTrack) {
		this.tracks = this.tracks.filter((item) => item !== track);
	}
}

const createTrack = (id: string, kind: 'audio' | 'video' = 'audio', readyState: MediaStreamTrackState = 'live') =>
	Object.assign(new EventTarget(), {
		id,
		kind,
		readyState
	}) as unknown as MediaStreamTrack;

const createNotAllowedError = () => {
	const error = new Error('Playback not allowed');
	error.name = 'NotAllowedError';
	return error;
};

let cleanups: Array<() => void> = [];

beforeEach(() => {
	cleanups = [];
	Object.defineProperty(globalThis, 'MediaStream', { configurable: true, writable: true, value: FakeMediaStream });
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: Object.assign(new EventTarget(), { visibilityState: 'visible' })
	});
});

afterEach(() => {
	for (const cleanup of cleanups) cleanup();
	cleanups = [];
	if (originalMediaStream) Object.defineProperty(globalThis, 'MediaStream', originalMediaStream);
	else Reflect.deleteProperty(globalThis, 'MediaStream');
	if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
	else Reflect.deleteProperty(globalThis, 'document');
});

describe('mergeRemoteCallTrack', () => {
	it('preserves existing live audio tracks when a video track arrives on a separate MediaStream and prunes ended tracks', () => {
		const liveAudio = createTrack('audio-1', 'audio', 'live');
		const endedVideo = createTrack('video-old', 'video', 'ended');
		const existingStream = new FakeMediaStream([liveAudio, endedVideo]) as unknown as MediaStream;
		const incomingVideo = createTrack('video-2', 'video', 'live');
		const separateVideoStream = new FakeMediaStream([incomingVideo]) as unknown as MediaStream;

		const merged = mergeRemoteCallTrack(existingStream as unknown as MediaProvider, incomingVideo, separateVideoStream);

		expect(merged).toBe(existingStream);
		expect(merged.getTracks()).toEqual([liveAudio, incomingVideo]);
	});

	it('creates a stream when eventStream is absent and reuses eventStream when existing srcObject is unset', () => {
		const audioTrack = createTrack('audio-1', 'audio');
		const created = mergeRemoteCallTrack(null, audioTrack, undefined);
		expect(created).toBeInstanceOf(FakeMediaStream);
		expect(created.getTracks()).toEqual([audioTrack]);

		const videoTrack = createTrack('video-1', 'video');
		const provided = new FakeMediaStream() as unknown as MediaStream;
		const reused = mergeRemoteCallTrack(undefined, videoTrack, provided);
		expect(reused).toBe(provided);
		expect(reused.getTracks()).toEqual([videoTrack]);
	});
});

describe('attachRemoteCallMediaPlayback', () => {
	const flushMicrotasks = async () => {
		await Promise.resolve();
		await Promise.resolve();
	};

	const createMedia = (playImpl: () => Promise<void>) => {
		const stream = new FakeMediaStream() as unknown as MediaStream;
		return Object.assign(new EventTarget(), {
			paused: true,
			srcObject: stream,
			play: jest.fn(playImpl)
		}) as unknown as HTMLMediaElement & { play: ReturnType<typeof jest.fn> };
	};

	it('deduplicates touchend + click from one tap, reports blocked state, and unlocks via unlock() or visibilitychange', async () => {
		const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const track = createTrack('audio-1', 'audio');
		const onBlockedChange = jest.fn();
		const pending: Array<{ resolve: () => void; reject: (err?: unknown) => void }> = [];

		const media = createMedia(
			() =>
				new Promise<void>((resolve, reject) => {
					pending.push({ resolve, reject });
				})
		);

		const controller = attachRemoteCallMediaPlayback(media, { track, onBlockedChange });
		cleanups.push(controller.cleanup);
		expect(media.play).toHaveBeenCalledTimes(1);

		pending[0].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenCalledTimes(1);
		expect(onBlockedChange).toHaveBeenLastCalledWith(true);

		// Hidden pause does not call play() while backgrounded.
		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'hidden' });
		media.dispatchEvent(new Event('pause'));
		expect(media.play).toHaveBeenCalledTimes(1);

		// Tap fires touchend then synthetic click: second call is deduplicated while first gesture is in-flight.
		Object.defineProperty(document, 'visibilityState', { configurable: true, writable: true, value: 'visible' });
		document.dispatchEvent(new Event('touchend'));
		document.dispatchEvent(new Event('click'));
		expect(media.play).toHaveBeenCalledTimes(2);

		pending[1].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenCalledTimes(1);

		// unlock() retries and clears blocked when play succeeds.
		controller.unlock();
		expect(media.play).toHaveBeenCalledTimes(3);
		pending[2].resolve();
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(false);

		// Returning to visible auto-recovers even if blocked was set.
		media.dispatchEvent(new Event('pause'));
		pending[3].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(true);

		document.dispatchEvent(new Event('visibilitychange'));
		expect(media.play).toHaveBeenCalledTimes(5);
		pending[4].resolve();
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(false);

		// Cleanup clears blocked state when unmounting while blocked.
		media.dispatchEvent(new Event('pause'));
		pending[5].reject(createNotAllowedError());
		await flushMicrotasks();
		expect(onBlockedChange).toHaveBeenLastCalledWith(true);
		controller.cleanup();
		expect(onBlockedChange).toHaveBeenLastCalledWith(false);

		warnSpy.mockRestore();
	});
});
