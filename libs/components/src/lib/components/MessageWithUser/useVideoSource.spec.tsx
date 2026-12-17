import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { useRef } from 'react';
import { useIngestPlaylistReady, useVideoSource } from './useVideoSource';

type TestInstance = { props: { onError: () => void; 'data-failed'?: boolean; 'data-ready'?: boolean } };
type ReactTestRenderer = { root: { findByType: (type: string) => TestInstance }; update: (element: ReactElement) => void; unmount: () => void };
// The workspace has this renderer but not its optional type package.
const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement, options?: { createNodeMock: (node: { type: unknown }) => unknown }) => ReactTestRenderer;
}>('react-test-renderer');

let mockIsSafari = false;
const mockIsRotatedHlsVideo = jest.fn<(playlist: string, signal?: AbortSignal) => Promise<boolean>>();
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/utils/videoSource'),
		get IS_SAFARI() {
			return mockIsSafari;
		},
		isRotatedHlsVideo: (playlist: string, signal?: AbortSignal) => mockIsRotatedHlsVideo(playlist, signal)
	}),
	{ virtual: true }
);

type HlsErrorListener = (event: string, data: { fatal: boolean }) => void;

const mockHlsInstances: MockHls[] = [];
let mockHlsSupported = true;

class MockHls {
	static Events = { ERROR: 'hlsError' };
	static isSupported = () => mockHlsSupported;
	source?: string;
	media?: unknown;
	destroyed = false;
	private errorListener?: HlsErrorListener;

	constructor(readonly config: Record<string, unknown>) {
		mockHlsInstances.push(this);
	}

	on(_event: string, listener: HlsErrorListener) {
		this.errorListener = listener;
	}

	loadSource(url: string) {
		this.source = url;
	}

	attachMedia(media: unknown) {
		this.media = media;
	}

	destroy() {
		this.destroyed = true;
	}

	fail(fatal: boolean) {
		this.errorListener?.('hlsError', { fatal });
	}
}

jest.mock('hls.js', () => ({ __esModule: true, default: MockHls }));

const VIDEO = 'https://cdn.mezon.ai/1cf93b197d401000/2080000000000000001_movie.mkv';
const SIGNED = `${VIDEO}?1791900000-c2lnbmF0dXJl`;
const PLAYLIST = 'https://cdn.mezon.ai/hls/1cf93b197d401000/2080000000000000001_movie.mkv/master.m3u8?1791900000-c2lnbmF0dXJl';
const CLIP = 'https://cdn.mezon.ai/1cf93b197d401000/2080000000000000003_clip.mp4?1791900000-c2lnbmF0dXJl';
const CLIP_PLAYLIST = 'https://cdn.mezon.ai/hls/1cf93b197d401000/2080000000000000003_clip.mp4/master.m3u8?1791900000-c2lnbmF0dXJl';
const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3137344,RESOLUTION=1280x720\nstream_0/playlist.m3u8\n';
const DEV_CLIP = 'https://cdn-dev.nccsoft.vn/0000000000031031/1846031000000002001_clip.mp4?1791900000-c2lnbmF0dXJl';
const DEV_INDEX = 'https://cdn-dev.nccsoft.vn/hls/0000000000031031/1846031000000002001_clip.mp4/index.m3u8';
const DEV_MASTER = 'https://cdn-dev.nccsoft.vn/hls/0000000000031031/1846031000000002001_clip.mp4/master.m3u8?1791900000-c2lnbmF0dXJl';
const EVENT_PLAYLIST = '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-START:TIME-OFFSET=0\n#EXT-X-MAP:URI="init.mp4"\n';

class FakeVideo {
	private source = '';
	private listeners: Record<string, (() => void)[]> = {};
	nativeHls = '';
	paused = true;
	videoWidth = 0;
	currentTime = 0;
	duration = NaN;
	addEventListener(type: string, listener: () => void) {
		(this.listeners[type] ??= []).push(listener);
	}
	removeEventListener(type: string, listener: () => void) {
		this.listeners[type] = (this.listeners[type] ?? []).filter((l) => l !== listener);
	}
	emit(type: string) {
		(this.listeners[type] ?? []).forEach((listener) => listener());
	}
	get src() {
		return this.source;
	}
	// Like the media element's load algorithm: a new source cancels a pending play.
	set src(value: string) {
		this.source = value;
		this.paused = true;
		this.currentTime = 0;
		this.duration = NaN;
	}
	play = jest.fn(() => {
		this.paused = false;
		return Promise.resolve();
	});
	canPlayType(type: string) {
		return type === 'application/vnd.apple.mpegurl' ? this.nativeHls : '';
	}
}

function Player({ url, enabled = true, preview = false, ingest = false }: { url?: string; enabled?: boolean; preview?: boolean; ingest?: boolean }) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const { failed, handleError } = useVideoSource(videoRef, url, enabled, { preview, ingest });
	return enabled ? <video ref={videoRef} data-failed={failed} onError={handleError} /> : null;
}

let video: FakeVideo;
let fetchMock: jest.SpiedFunction<typeof fetch>;
let renderer: ReactTestRenderer;

function render(element: ReactElement) {
	act(() => {
		renderer = create(element, { createNodeMock: (node) => (node.type === 'video' ? video : null) });
	});
}

async function settle() {
	await act(async () => {
		for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

function mediaError() {
	act(() => renderer.root.findByType('video').props.onError());
}

function isFailed() {
	return renderer.root.findByType('video').props['data-failed'];
}

function serveStream(exists: boolean) {
	fetchMock.mockImplementation(async () =>
		exists ? new Response(MASTER, { status: 200 }) : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 })
	);
}

beforeEach(() => {
	video = new FakeVideo();
	mockHlsInstances.length = 0;
	mockHlsSupported = true;
	mockIsSafari = false;
	mockIsRotatedHlsVideo.mockReset();
	mockIsRotatedHlsVideo.mockResolvedValue(false);
	fetchMock = jest.spyOn(globalThis, 'fetch');
});

afterEach(() => {
	act(() => renderer?.unmount());
	delete process.env.NX_MEZON_CDN_URL;
	jest.useRealTimers();
	jest.restoreAllMocks();
});

function serveIngest(playlists: Record<string, boolean>) {
	fetchMock.mockImplementation(async (input) => {
		const found = Object.entries(playlists).find(([playlist]) => String(input).startsWith(`${playlist}?`));
		return found?.[1]
			? new Response(found[0].includes('index.m3u8') ? EVENT_PLAYLIST : MASTER, { status: 200 })
			: new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
	});
}

const probed = () => fetchMock.mock.calls.map(([input]) => String(input).split('?')[0]);

it('plays a file outside the transcoding hosts as it is, without probing', async () => {
	render(<Player url="https://cdn.komu.vn/1cf93b197d401000/clip.mp4" />);
	await settle();

	expect(video.src).toBe('https://cdn.komu.vn/1cf93b197d401000/clip.mp4');
	expect(fetchMock).not.toHaveBeenCalled();
	expect(video.play).not.toHaveBeenCalled();
});

it('starts a file outside the transcoding hosts when the viewer pressed play before it loaded', async () => {
	video.paused = false;
	render(<Player url="https://cdn.komu.vn/1cf93b197d401000/clip.mp4" />);
	await settle();

	expect(video.src).toBe('https://cdn.komu.vn/1cf93b197d401000/clip.mp4');
	expect(video.play).toHaveBeenCalledTimes(1);
	expect(video.paused).toBe(false);
});

it('plays the stream of an mp4 the media server converted, like any other video', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={CLIP} />);
	await settle();

	expect(video.src).toBe(CLIP_PLAYLIST);
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(mockHlsInstances).toHaveLength(0);
});

it('plays the original of an mp4 the media server has not converted yet', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={CLIP} />);
	await settle();

	expect(video.src).toBe(CLIP);
	expect(isFailed()).toBe(false);
});

it('moves an original that plays without a picture to its stream once the stream exists', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={CLIP} />);
	await settle();
	expect(video.src).toBe(CLIP);

	serveStream(true);
	video.paused = false;
	act(() => video.emit('loadedmetadata'));
	await settle();

	expect(video.src).toBe(CLIP_PLAYLIST);
	expect(video.play).toHaveBeenCalledTimes(1);
	expect(isFailed()).toBe(false);
});

it('keeps an original without a picture when it has no stream, like a clip with only sound', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={CLIP} />);
	await settle();
	act(() => video.emit('loadedmetadata'));
	await settle();

	expect(video.src).toBe(CLIP);
	expect(fetchMock).toHaveBeenCalledTimes(3);
	expect(isFailed()).toBe(false);
});

it('leaves an original that shows a picture alone', async () => {
	serveStream(false);

	render(<Player url={CLIP} />);
	await settle();
	video.videoWidth = 1920;
	act(() => video.emit('loadedmetadata'));
	await settle();

	expect(video.src).toBe(CLIP);
	expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('plays the converted stream natively where the browser can', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();

	expect(video.src).toBe(PLAYLIST);
	expect(mockHlsInstances).toHaveLength(0);
});

it('plays the converted stream through hls.js where the browser cannot', async () => {
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();

	expect(video.src).toBe('');
	expect(mockHlsInstances).toHaveLength(1);
	expect(mockHlsInstances[0].source).toBe(PLAYLIST);
	expect(mockHlsInstances[0].media).toBe(video);
	expect(mockHlsInstances[0].config).toEqual({ capLevelToPlayerSize: true });
});

it('tries the stream once when an unconverted original fails, then gives up', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={SIGNED} />);
	await settle();
	expect(video.src).toBe(SIGNED);

	mediaError();
	await settle();
	expect(video.src).toBe(PLAYLIST);
	expect(isFailed()).toBe(false);

	mediaError();
	await settle();
	expect(isFailed()).toBe(true);
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('falls back to the original when the converted stream fails', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();
	mediaError();
	await settle();
	expect(video.src).toBe(SIGNED);

	mediaError();
	await settle();
	expect(isFailed()).toBe(true);
});

it('keeps playing on the other source when the viewer had pressed play', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={SIGNED} />);
	await settle();
	video.paused = false;
	mediaError();
	await settle();

	expect(video.src).toBe(PLAYLIST);
	expect(video.play).toHaveBeenCalledTimes(1);
});

it('leaves a paused video paused on the other source', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();
	mediaError();
	await settle();

	expect(video.src).toBe(SIGNED);
	expect(video.play).not.toHaveBeenCalled();
});

it('fails at once for a file that cannot have been converted', async () => {
	render(<Player url="https://cdn.komu.vn/1cf93b197d401000/clip.mp4" />);
	await settle();

	mediaError();
	expect(isFailed()).toBe(true);
});

it('leaves recoverable hls.js errors to hls.js and falls back to the original on a fatal one', async () => {
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();
	const [hls] = mockHlsInstances;

	mediaError();
	act(() => hls.fail(false));
	await settle();
	expect(hls.destroyed).toBe(false);
	expect(video.src).toBe('');

	act(() => hls.fail(true));
	await settle();
	expect(hls.destroyed).toBe(true);
	expect(video.src).toBe(SIGNED);
	expect(isFailed()).toBe(false);
});

it('plays the original when the browser has no Media Source Extensions', async () => {
	mockHlsSupported = false;
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();

	expect(mockHlsInstances).toHaveLength(0);
	expect(video.src).toBe(SIGNED);
});

it('buffers a single segment of the smallest rendition for a preview', async () => {
	serveStream(true);

	render(<Player url={SIGNED} preview />);
	await settle();

	expect(mockHlsInstances[0].config).toEqual({ capLevelToPlayerSize: true, startLevel: 0, maxBufferLength: 1, maxMaxBufferLength: 1 });
});

it('drops the probe and releases hls.js once the video goes away', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);
	render(<Player url={SIGNED} />);
	act(() => renderer.update(<Player url={SIGNED} enabled={false} />));
	await settle();
	expect(video.src).toBe('');
	expect((fetchMock.mock.calls[0][1] as RequestInit).signal?.aborted).toBe(true);

	video.nativeHls = '';
	render(<Player url={SIGNED} />);
	await settle();
	const [hls] = mockHlsInstances;
	act(() => renderer.unmount());
	expect(hls.destroyed).toBe(true);
});

it('keeps the loaded source when only the CDN signature is renewed', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();
	act(() => renderer.update(<Player url={`${VIDEO}?1791999999-ZnJlc2g`} />));
	await settle();

	expect(video.src).toBe(PLAYLIST);
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('signs the next source with the renewed signature', async () => {
	video.nativeHls = 'maybe';
	serveStream(true);

	render(<Player url={SIGNED} />);
	await settle();
	act(() => renderer.update(<Player url={`${VIDEO}?1791999999-ZnJlc2g`} />));
	mediaError();
	await settle();

	expect(video.src).toBe(`${VIDEO}?1791999999-ZnJlc2g`);
});

it('stays failed through a renewed signature and starts over for another file', async () => {
	video.nativeHls = 'maybe';
	serveStream(false);

	render(<Player url={SIGNED} />);
	await settle();
	mediaError();
	await settle();
	mediaError();
	act(() => renderer.update(<Player url={`${VIDEO}?1791999999-ZnJlc2g`} />));
	expect(isFailed()).toBe(true);

	serveStream(true);
	const other = 'https://cdn.mezon.ai/1cf93b197d401000/2080000000000000002_other.mkv';
	act(() => renderer.update(<Player url={other} />));
	expect(isFailed()).toBe(false);
	await settle();
	expect(video.src).toBe('https://cdn.mezon.ai/hls/1cf93b197d401000/2080000000000000002_other.mkv/master.m3u8');
});

describe('a video sent through the file ingest', () => {
	const DEV_MASTER_PATH = DEV_MASTER.split('?')[0];

	beforeEach(() => {
		process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
	});

	it('plays its EVENT playlist from the start through hls.js, probed as index.m3u8 with the shared probe value', async () => {
		jest.spyOn(Date, 'now').mockReturnValue(1793000000123);
		serveIngest({ [DEV_INDEX]: true });

		render(<Player url={DEV_CLIP} ingest />);
		await settle();

		expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([`${DEV_INDEX}?probe=597666666`]);
		expect(mockHlsInstances).toHaveLength(1);
		expect(mockHlsInstances[0].source).toBe(DEV_INDEX);
		expect(mockHlsInstances[0].media).toBe(video);
		expect(mockHlsInstances[0].config).toEqual({ capLevelToPlayerSize: true, startPosition: 0 });
	});

	it('plays it natively in Safari', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true });

		render(<Player url={DEV_CLIP} ingest />);
		await settle();

		expect(video.src).toBe(DEV_INDEX);
		expect(mockHlsInstances).toHaveLength(0);
	});

	it('plays it through hls.js where another browser also plays HLS itself, as Chrome 156 does, since that player stops at the end of the first playlist', async () => {
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true });

		render(<Player url={DEV_CLIP} ingest />);
		await settle();

		expect(video.src).toBe('');
		expect(mockHlsInstances).toHaveLength(1);
		expect(mockHlsInstances[0].source).toBe(DEV_INDEX);
		expect(mockHlsInstances[0].config).toEqual({ capLevelToPlayerSize: true, startPosition: 0 });
	});

	it('keeps the native player for a video without the marker in such a browser', async () => {
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_MASTER_PATH]: true });

		render(<Player url={DEV_CLIP} />);
		await settle();

		expect(video.src).toBe(DEV_MASTER);
		expect(mockHlsInstances).toHaveLength(0);
	});

	it('plays the original when its playlist answers 404', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: false, [DEV_MASTER_PATH]: true });

		render(<Player url={DEV_CLIP} ingest />);
		await settle();

		expect(video.src).toBe(DEV_CLIP);
		expect(probed()).toEqual([DEV_INDEX, DEV_CLIP.split('?')[0]]);
	});

	it('keeps its playlist while it plays and falls back to the original once, never to master.m3u8', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true, [DEV_MASTER_PATH]: true });
		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		expect(video.src).toBe(DEV_INDEX);

		mediaError();
		await settle();
		expect(video.src).toBe(DEV_CLIP);
		expect(isFailed()).toBe(false);

		mediaError();
		await settle();
		expect(isFailed()).toBe(true);
		expect(probed()).toEqual([DEV_INDEX]);
	});

	it('tries its playlist, not master.m3u8, when the original fails or shows no picture', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: false, [DEV_MASTER_PATH]: true });
		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		mediaError();
		await settle();
		expect(video.src).toBe(DEV_INDEX);

		act(() => renderer.unmount());
		video = new FakeVideo();
		video.nativeHls = 'maybe';
		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		serveIngest({ [DEV_INDEX]: true });
		act(() => video.emit('loadedmetadata'));
		await settle();
		expect(video.src).toBe(DEV_INDEX);
		expect(probed()).not.toContain(DEV_MASTER_PATH);
	});

	it('plays the original of a turned video in Safari, and stays on it when it fails', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		mockIsRotatedHlsVideo.mockResolvedValue(true);
		serveIngest({ [DEV_INDEX]: true, [DEV_MASTER_PATH]: true });

		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		expect(mockIsRotatedHlsVideo).toHaveBeenCalledWith(DEV_INDEX, expect.any(AbortSignal));
		expect(video.src).toBe(DEV_CLIP);

		act(() => video.emit('loadedmetadata'));
		mediaError();
		await settle();
		expect(isFailed()).toBe(true);
		expect(probed()).toEqual([DEV_INDEX]);
	});

	it('plays the stream of an upright video in Safari, and never reads the turn outside Safari', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true });
		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		expect(video.src).toBe(DEV_INDEX);
		expect(mockIsRotatedHlsVideo).toHaveBeenCalledTimes(1);

		act(() => renderer.unmount());
		mockIsSafari = false;
		mockIsRotatedHlsVideo.mockResolvedValue(true);
		video = new FakeVideo();
		video.nativeHls = 'maybe';
		render(<Player url={DEV_CLIP} ingest />);
		await settle();
		expect(mockHlsInstances).toHaveLength(1);
		expect(mockHlsInstances[0].source).toBe(DEV_INDEX);
		expect(mockIsRotatedHlsVideo).toHaveBeenCalledTimes(1);
	});

	it('plays the original of a turned video without the marker in Safari, as its master.m3u8 leads to the same stream', async () => {
		mockIsSafari = true;
		video.nativeHls = 'maybe';
		mockIsRotatedHlsVideo.mockResolvedValue(true);
		serveIngest({ [DEV_MASTER_PATH]: true });

		render(<Player url={DEV_CLIP} />);
		await settle();

		expect(mockIsRotatedHlsVideo).toHaveBeenCalledWith(DEV_MASTER, expect.any(AbortSignal));
		expect(video.src).toBe(DEV_CLIP);
	});

	it('keeps the old rule for a video without the marker, on the dev CDN too: master.m3u8, then the original', async () => {
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true, [DEV_MASTER_PATH]: true });
		render(<Player url={DEV_CLIP} />);
		await settle();
		expect(video.src).toBe(DEV_MASTER);
		expect(probed()).toEqual([DEV_MASTER_PATH]);

		act(() => renderer.unmount());
		video = new FakeVideo();
		video.nativeHls = 'maybe';
		serveIngest({ [DEV_INDEX]: true });
		render(<Player url={DEV_CLIP} />);
		await settle();
		expect(video.src).toBe(DEV_CLIP);
	});

	describe('in Safari, whose player keeps a playlist it started on as live without a duration after #EXT-X-ENDLIST arrives', () => {
		const START = 1793000000000;
		const n = Math.floor(START / 3000);
		const advance = (ms: number) =>
			act(async () => {
				await jest.advanceTimersByTimeAsync(ms);
			});
		let ended: boolean;

		beforeEach(() => {
			jest.useFakeTimers({ now: START, doNotFake: ['nextTick', 'queueMicrotask'] });
			mockIsSafari = true;
			video.nativeHls = 'maybe';
			ended = false;
			fetchMock.mockImplementation(async () => new Response(ended ? `${EVENT_PLAYLIST}#EXT-X-ENDLIST\n` : EVENT_PLAYLIST, { status: 200 }));
		});

		it('reads it every 3 s with the shared probe value and, once it has ended, loads the copy read at the same position, still playing', async () => {
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			expect(video.src).toBe(DEV_INDEX);
			video.paused = false;
			video.duration = Infinity;
			video.currentTime = 12.5;

			await advance(3000);
			expect(video.src).toBe(DEV_INDEX);
			ended = true;
			await advance(3000);

			expect(video.src).toBe(`${DEV_INDEX}?probe=${n + 2}`);
			expect(video.currentTime).toBe(0);
			expect(video.play).not.toHaveBeenCalled();
			video.duration = 60;
			act(() => video.emit('loadedmetadata'));
			expect(video.currentTime).toBe(12.5);
			video.currentTime = 15;
			act(() => video.emit('loadedmetadata'));
			expect(video.currentTime).toBe(15);
			expect(video.play).toHaveBeenCalledTimes(1);
			await advance(30000);
			expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
				`${DEV_INDEX}?probe=${n}`,
				`${DEV_INDEX}?probe=${n + 1}`,
				`${DEV_INDEX}?probe=${n + 2}`
			]);
		});

		it('leaves a paused video paused', async () => {
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			video.duration = Infinity;
			video.currentTime = 30;
			ended = true;
			await advance(3000);

			expect(video.src).toBe(`${DEV_INDEX}?probe=${n + 1}`);
			expect(video.currentTime).toBe(0);
			video.duration = 60;
			act(() => video.emit('loadedmetadata'));
			expect(video.currentTime).toBe(30);
			expect(video.play).not.toHaveBeenCalled();
		});

		it.each(['unmount', 'deactivate', 'fallback'])('cancels the pending seek on %s', async (reason) => {
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			video.duration = Infinity;
			video.currentTime = 30;
			video.paused = false;
			ended = true;
			await advance(3000);
			if (reason === 'unmount') act(() => renderer.unmount());
			else if (reason === 'deactivate') act(() => renderer.update(<Player url={DEV_CLIP} ingest enabled={false} />));
			else mediaError();
			video.duration = 60;
			act(() => video.emit('loadedmetadata'));
			expect(video.currentTime).toBe(0);
			expect(video.play).not.toHaveBeenCalled();
		});

		it('clamps the restored position to the final duration', async () => {
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			video.duration = Infinity;
			video.currentTime = 30;
			ended = true;
			await advance(3000);
			video.duration = 29.8;
			act(() => video.emit('loadedmetadata'));
			expect(video.currentTime).toBe(29.8);
		});

		it('asks nothing more once the player knows the duration, or after falling back to the original', async () => {
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			video.duration = 20.1;
			await advance(30000);
			expect(fetchMock).toHaveBeenCalledTimes(1);

			act(() => renderer.unmount());
			video = new FakeVideo();
			video.nativeHls = 'maybe';
			render(<Player url={DEV_CLIP} ingest />);
			await advance(0);
			video.duration = Infinity;
			mediaError();
			await advance(30000);
			expect(video.src).toBe(DEV_CLIP);
			expect(fetchMock).toHaveBeenCalledTimes(2);
		});
	});
});

describe('useIngestPlaylistReady', () => {
	const START = 1793000000000;
	const n = Math.floor(START / 3000);

	function Probe({ url, enabled }: { url?: string; enabled: boolean }) {
		return <span data-ready={useIngestPlaylistReady(url, enabled)} />;
	}
	const isReady = () => renderer.root.findByType('span').props['data-ready'];
	const advance = (ms: number) =>
		act(async () => {
			await jest.advanceTimersByTimeAsync(ms);
		});

	beforeEach(() => {
		process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
		jest.useFakeTimers({ now: START, doNotFake: ['nextTick', 'queueMicrotask'] });
	});

	it('asks every 3 s, with n = Unix ms / 3000, until the playlist exists, then stops', async () => {
		let stored = false;
		fetchMock.mockImplementation(async () =>
			stored ? new Response(EVENT_PLAYLIST, { status: 200 }) : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 })
		);

		render(<Probe url={DEV_CLIP} enabled />);
		await advance(0);
		expect(isReady()).toBe(false);
		await advance(2999);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		await advance(1);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		stored = true;
		await advance(3000);
		expect(isReady()).toBe(true);
		await advance(30000);

		expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
			`${DEV_INDEX}?probe=${n}`,
			`${DEV_INDEX}?probe=${n + 1}`,
			`${DEV_INDEX}?probe=${n + 2}`
		]);
	});

	it('asks nothing while disabled, stops when disabled, and does not ask again once ready', async () => {
		fetchMock.mockImplementation(async () => new Response('', { status: 404 }));
		render(<Probe url={DEV_CLIP} enabled={false} />);
		await advance(9000);
		expect(fetchMock).not.toHaveBeenCalled();

		act(() => renderer.update(<Probe url={DEV_CLIP} enabled />));
		await advance(0);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		act(() => renderer.update(<Probe url={DEV_CLIP} enabled={false} />));
		await advance(9000);
		expect(fetchMock).toHaveBeenCalledTimes(1);

		fetchMock.mockImplementation(async () => new Response(EVENT_PLAYLIST, { status: 200 }));
		act(() => renderer.update(<Probe url={DEV_CLIP} enabled />));
		await advance(0);
		expect(isReady()).toBe(true);
		act(() => renderer.update(<Probe url={`${DEV_CLIP.split('?')[0]}?1791999999-ZnJlc2g`} enabled={false} />));
		act(() => renderer.update(<Probe url={`${DEV_CLIP.split('?')[0]}?1791999999-ZnJlc2g`} enabled />));
		await advance(9000);
		expect(isReady()).toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('in Safari, stops asking without becoming ready for a turned video, which waits for its original', async () => {
		mockIsSafari = true;
		mockIsRotatedHlsVideo.mockResolvedValue(true);
		fetchMock.mockImplementation(async () => new Response(EVENT_PLAYLIST, { status: 200 }));

		render(<Probe url={DEV_CLIP} enabled />);
		await advance(30000);
		expect(isReady()).toBe(false);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(mockIsRotatedHlsVideo).toHaveBeenCalledWith(DEV_INDEX, expect.any(AbortSignal));

		mockIsRotatedHlsVideo.mockResolvedValue(false);
		act(() => renderer.update(<Probe url={DEV_CLIP} enabled={false} />));
		act(() => renderer.update(<Probe url={DEV_CLIP} enabled />));
		await advance(0);
		expect(isReady()).toBe(true);
	});

	it('never asks for a file outside the hosts with HLS', async () => {
		render(<Probe url="https://cdn.komu.vn/1cf93b197d401000/clip.mp4" enabled />);
		await advance(9000);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(isReady()).toBe(false);
	});
});

describe('a fragmented mp4 with an mfra index and no HLS stream', () => {
	function u32(value: number): Uint8Array {
		const out = new Uint8Array(4);
		new DataView(out.buffer).setUint32(0, value, false);
		return out;
	}

	function mp4Box(type: string, ...parts: Uint8Array[]): Uint8Array {
		const bytes = new Uint8Array(8 + parts.reduce((size, part) => size + part.length, 0));
		new DataView(bytes.buffer).setUint32(0, bytes.length);
		bytes.set(
			Array.from(type, (char) => char.charCodeAt(0)),
			4
		);
		let at = 8;
		for (const part of parts) {
			bytes.set(part, at);
			at += part.length;
		}
		return bytes;
	}

	function fullBox(type: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array {
		return mp4Box(type, u32((((version & 0xff) << 24) | (flags & 0xffffff)) >>> 0), ...parts);
	}

	function buildIndexedFmp4(): Uint8Array {
		const encode = (text: string) => new TextEncoder().encode(text);
		const ftyp = mp4Box('ftyp', encode('isom'), u32(512), encode('iso6'));
		const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(6000), new Uint8Array(80));
		const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(0), new Uint8Array(60));
		const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(1000), u32(0), u32(0));
		const hdlr = fullBox('hdlr', 0, 0, u32(0), encode('vide'), new Uint8Array(13));
		const trak = mp4Box('trak', tkhd, mp4Box('mdia', mdhd, hdlr, mp4Box('minf', mp4Box('stbl'))));
		const mvex = mp4Box('mvex', fullBox('trex', 0, 0, u32(1), u32(1), u32(3000), u32(0), u32(0)));
		const moov = mp4Box('moov', mvhd, trak, mvex);
		const initEnd = ftyp.length + moov.length;
		const frag1 = new Uint8Array([...mp4Box('moof', fullBox('mfhd', 0, 0, u32(1))), ...mp4Box('mdat', new Uint8Array(9000))]);
		const frag2 = new Uint8Array([...mp4Box('moof', fullBox('mfhd', 0, 0, u32(2))), ...mp4Box('mdat', new Uint8Array(9000))]);
		const tfra = fullBox(
			'tfra',
			0,
			0,
			u32(1),
			u32(0),
			u32(2),
			u32(0),
			u32(initEnd),
			new Uint8Array([1, 1, 1]),
			u32(3000),
			u32(initEnd + frag1.length),
			new Uint8Array([1, 1, 1])
		);
		const mfra = mp4Box('mfra', tfra, fullBox('mfro', 0, 0, u32(8 + tfra.length + 16)));
		return new Uint8Array([...ftyp, ...moov, ...frag1, ...frag2, ...mfra]);
	}

	const recording = buildIndexedFmp4();

	function serveFmp4(hlsExists = false) {
		fetchMock.mockImplementation(async (input, init) => {
			const target = String(input);
			if (target.includes('/hls/')) {
				return hlsExists ? new Response(MASTER, { status: 200 }) : new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
			}
			const range = new Headers(init?.headers).get('range') ?? '';
			const [, startStr, endStr] = /^bytes=(\d+)-(\d+)$/.exec(range)!;
			const start = Number(startStr);
			const end = Math.min(Number(endStr), recording.length - 1);
			return new Response(recording.subarray(start, end + 1), {
				status: 206,
				headers: { 'Content-Range': `bytes ${start}-${end}/${recording.length}` }
			});
		});
	}

	it('plays the byte-range blob playlist through hls.js even when native HLS is reported, without probing HLS on loadedmetadata', async () => {
		const createUrlSpy = jest.spyOn(URL, 'createObjectURL');
		video.nativeHls = 'maybe';
		video.paused = false;
		serveFmp4(false);

		render(<Player url={CLIP} />);
		await settle();

		expect(video.src).toBe('');
		expect(mockHlsInstances).toHaveLength(1);
		expect(mockHlsInstances[0].source).toMatch(/^blob:/);
		expect(mockHlsInstances[0].media).toBe(video);
		expect(video.play).toHaveBeenCalledTimes(1);
		expect(createUrlSpy).toHaveBeenCalledTimes(1);
		const playlistBlob = createUrlSpy.mock.calls[0][0] as Blob;
		expect(playlistBlob.type).toBe('application/vnd.apple.mpegurl');
		await expect(playlistBlob.text()).resolves.toContain(`#EXT-X-MAP:URI="${CLIP}"`);

		const callsBeforeMetadata = fetchMock.mock.calls.length;
		act(() => video.emit('loadedmetadata'));
		await settle();
		expect(fetchMock).toHaveBeenCalledTimes(callsBeforeMetadata);
	});

	it('falls back to the signed original once on a fatal hls.js error, then fails if the original also errors', async () => {
		const revokeSpy = jest.spyOn(URL, 'revokeObjectURL');
		video.nativeHls = 'maybe';
		serveFmp4(false);

		render(<Player url={CLIP} />);
		await settle();
		const [hls] = mockHlsInstances;
		const blobSource = hls.source!;

		const renewed = `${CLIP.split('?')[0]}?1791999999-ZnJlc2g`;
		act(() => renderer.update(<Player url={renewed} />));
		act(() => hls.fail(false));
		await settle();
		expect(hls.destroyed).toBe(false);
		expect(video.src).toBe('');

		act(() => hls.fail(true));
		await settle();
		expect(hls.destroyed).toBe(true);
		expect(revokeSpy).toHaveBeenCalledWith(blobSource);
		expect(video.src).toBe(renewed);
		expect(isFailed()).toBe(false);

		mediaError();
		await settle();
		expect(isFailed()).toBe(true);
	});

	it('plays the original natively when hls.js is not supported', async () => {
		mockHlsSupported = false;
		serveFmp4(false);

		render(<Player url={CLIP} />);
		await settle();

		expect(mockHlsInstances).toHaveLength(0);
		expect(video.src).toBe(CLIP);
		expect(isFailed()).toBe(false);
	});

	it('does not probe for fragmented mp4 when an HLS stream exists', async () => {
		video.nativeHls = 'maybe';
		serveFmp4(true);

		render(<Player url={CLIP} />);
		await settle();
		expect(video.src).toBe(CLIP_PLAYLIST);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('plays a file ingest upload left without a playlist through its mfra index', async () => {
		process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
		serveFmp4(false);

		render(<Player url={DEV_CLIP} ingest />);
		await settle();

		expect(String(fetchMock.mock.calls[0][0]).split('?')[0]).toBe(DEV_INDEX);
		expect(video.src).toBe('');
		expect(mockHlsInstances).toHaveLength(1);
		expect(mockHlsInstances[0].source).toMatch(/^blob:/);
	});

	it('revokes the blob playlist URL and destroys hls.js on unmount', async () => {
		const revokeSpy = jest.spyOn(URL, 'revokeObjectURL');
		serveFmp4(false);

		render(<Player url={CLIP} />);
		await settle();
		const [hls] = mockHlsInstances;
		const blobSource = hls.source!;

		act(() => renderer.unmount());
		expect(hls.destroyed).toBe(true);
		expect(revokeSpy).toHaveBeenCalledWith(blobSource);
	});
});
