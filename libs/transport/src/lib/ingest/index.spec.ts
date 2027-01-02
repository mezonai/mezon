import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { uploadFileToPath } from '../minio';
import {
	FILE_INGEST_CHUNK_SIZE,
	FILE_INGEST_TIMEOUT_MS,
	getFileIngestUrl,
	isFileIngestCandidate,
	isFileIngestStored,
	moovAfterMdat,
	nextFileIngestChunk,
	uploadToFileIngest
} from './index';

jest.mock('../minio', () => ({ uploadFileToPath: jest.fn() }));

const MiB = 1024 * 1024;
const QUERY =
	'X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=testkey%2F20261031%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261031T120000Z&X-Amz-Expires=900&X-Amz-SignedHeaders=host&X-Amz-Signature=0123abcd';
const KEY_PATH = '/dev-mezon/0000000000031031/1846031000000002001_clip.mp4';
const PRESIGNED = `https://cdn-api-dev.nccsoft.vn${KEY_PATH}?${QUERY}`;
const INGEST = `https://streaming.nccsoft.vn${KEY_PATH}?${QUERY}`;
const SIGNED_AT = Date.UTC(2026, 9, 31, 12, 0, 0);
const VIDEO = { type: 'video', name: 'clip.mp4', size: 20 * MiB };

type Box = [type: string, length: number, header?: 'large' | 'zero' | number];

function mp4(...boxes: Box[]): Blob {
	return new Blob(
		boxes.map(([type, length, header]) => {
			const bytes = new Uint8Array(length);
			const view = new DataView(bytes.buffer);
			if (header === 'large') {
				view.setUint32(0, 1);
				if (length >= 16) view.setBigUint64(8, BigInt(length));
			} else {
				view.setUint32(0, header === 'zero' ? 0 : (header ?? length));
			}
			for (let i = 0; i < 4; i += 1) bytes[4 + i] = type.charCodeAt(i);
			return bytes;
		})
	);
}

type Range = [number, number];
type Step = Response | 'drop';
type Request = { method: string; url: string; range?: string; at: number; init?: RequestInit };

const status = (size: number, received: Range[], stored = false) =>
	new Response(JSON.stringify({ size, received, stored, hls: 'playable' }), { status: 200 });
const answer = (code: number) => new Response(JSON.stringify({ error: 'test' }), { status: code });

let fetchMock: jest.SpiedFunction<typeof fetch>;

function serve(...steps: Step[]): Request[] {
	const log: Request[] = [];
	fetchMock.mockImplementation(async (input, init) => {
		log.push({
			method: init?.method ?? 'GET',
			url: String(input),
			range: (init?.headers as Record<string, string> | undefined)?.['Content-Range'],
			at: Date.now(),
			init
		});
		const step = steps.shift();
		if (!step) throw new Error(`unexpected request ${init?.method ?? 'GET'} ${String(input)}`);
		if (step === 'drop') throw new TypeError('Failed to fetch');
		return step;
	});
	return log;
}

async function run<T>(promise: Promise<T>): Promise<T> {
	const settled = promise.then(
		(value) => ({ value }),
		(error: unknown) => ({ error })
	);
	await jest.runAllTimersAsync();
	const result = (await settled) as { value?: T; error?: unknown };
	if ('error' in result) throw result.error;
	return result.value as T;
}

const ranges = (log: Request[]) => log.map(({ method, range }) => (method === 'PUT' ? range : method));

beforeEach(() => {
	process.env.NX_CHAT_APP_FILE_INGEST = 'cdn-api-dev.nccsoft.vn=https://streaming.nccsoft.vn';
	jest.useFakeTimers({ now: SIGNED_AT + 60_000 });
	fetchMock = jest.spyOn(globalThis, 'fetch');
	jest.mocked(uploadFileToPath).mockReset();
});

afterEach(() => {
	delete process.env.NX_CHAT_APP_FILE_INGEST;
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe('which uploads go through the ingest', () => {
	it('is off while the environment lists no ingest host', () => {
		for (const config of [
			undefined,
			'',
			' , ',
			'cdn-api-dev.nccsoft.vn',
			'=https://streaming.nccsoft.vn',
			'cdn-api-dev.nccsoft.vn=streaming.nccsoft.vn'
		]) {
			if (config === undefined) delete process.env.NX_CHAT_APP_FILE_INGEST;
			else process.env.NX_CHAT_APP_FILE_INGEST = config;
			expect(isFileIngestCandidate(VIDEO)).toBe(false);
			expect(getFileIngestUrl(PRESIGNED, VIDEO)).toBeUndefined();
		}
	});

	it('takes videos by type or extension, from 1 byte to 1 GiB', () => {
		for (const file of [
			{ type: 'video', name: 'clip.mp4', size: 1 },
			{ type: 'video/quicktime', name: 'IMG_0001.MOV', size: 1024 * MiB },
			{ type: 'doc', name: 'IMG_0001.MOV', size: 5 },
			{ type: '', name: 'movie.mkv', size: 5 }
		]) {
			expect(isFileIngestCandidate(file)).toBe(true);
		}
		for (const file of [
			{ type: 'video', name: 'clip.mp4', size: 0 },
			{ type: 'video', name: 'clip.mp4', size: 1024 * MiB + 1 },
			{ type: 'image', name: 'photo.png', size: 5 },
			{ type: 'doc', name: 'notes.pdf', size: 5 },
			{ type: 'doc', name: 'mp4', size: 5 },
			{ type: 'audio', name: 'song.mp3', size: 5 }
		]) {
			expect(isFileIngestCandidate(file)).toBe(false);
		}
	});

	it('swaps only the scheme and host of a presigned URL on a listed host, keeping its path and query byte for byte', () => {
		process.env.NX_CHAT_APP_FILE_INGEST = ' other.example=https://ingest.example/ , CDN-API-DEV.nccsoft.vn = https://streaming.nccsoft.vn/ ';
		expect(getFileIngestUrl(PRESIGNED, VIDEO)).toBe(INGEST);
		const odd = 'https://cdn-api-dev.nccsoft.vn/dev-mezon/0000000000031031/1_a%20b%2Bc.mp4?X-Amz-Date=20261031T120000Z&x=%2F%3D';
		expect(getFileIngestUrl(odd, VIDEO)).toBe(
			'https://streaming.nccsoft.vn/dev-mezon/0000000000031031/1_a%20b%2Bc.mp4?X-Amz-Date=20261031T120000Z&x=%2F%3D'
		);
		expect(getFileIngestUrl('https://other.example/b/k.mp4?q=1', VIDEO)).toBe('https://ingest.example/b/k.mp4?q=1');
	});

	it('keeps the direct PUT for other hosts, such as R2', () => {
		expect(getFileIngestUrl(`https://bucket.r2.cloudflarestorage.com${KEY_PATH}?${QUERY}`, VIDEO)).toBeUndefined();
		expect(getFileIngestUrl(`https://cdn-api-dev.nccsoft.vn.evil.example${KEY_PATH}`, VIDEO)).toBeUndefined();
		expect(getFileIngestUrl('https://cdn-api-dev.nccsoft.vn', VIDEO)).toBeUndefined();
		expect(getFileIngestUrl(undefined, VIDEO)).toBeUndefined();
		expect(getFileIngestUrl(PRESIGNED, { type: 'image', name: 'photo.png', size: 5 })).toBeUndefined();
	});
});

describe('moovAfterMdat', () => {
	it('finds moov after mdat, as phones record', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['wide', 8], ['mdat', 1000], ['moov', 100]))).resolves.toBe(1032);
	});

	it('is -1 when moov comes first', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['moov', 100], ['mdat', 1000]))).resolves.toBe(-1);
	});

	it('reads a 64-bit size', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 1000, 'large'], ['moov', 100]))).resolves.toBe(1024);
	});

	it('reads size 0 as a box that runs to the end of the file', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 1000], ['moov', 100, 'zero']))).resolves.toBe(1024);
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 1000, 'zero'], ['moov', 100]))).resolves.toBe(-1);
	});

	it('gives up on a box smaller than its header', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 1000, 4], ['moov', 100]))).resolves.toBe(-1);
		const tinyLarge = new Uint8Array(await mp4(['free', 16, 'large']).arrayBuffer());
		new DataView(tinyLarge.buffer).setBigUint64(8, BigInt(4));
		await expect(moovAfterMdat(new Blob([mp4(['mdat', 100]), tinyLarge, mp4(['moov', 100])]))).resolves.toBe(-1);
	});

	it('is -1 for a truncated file, whatever its last header', async () => {
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 8, 1000]))).resolves.toBe(-1);
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 8, 'large']))).resolves.toBe(-1);
		await expect(moovAfterMdat(mp4(['ftyp', 24], ['mdat', 100], ['moov', 4, 8]))).resolves.toBe(-1);
		await expect(moovAfterMdat(new Blob([new Uint8Array(7)]))).resolves.toBe(-1);
	});

	it('is -1 for other containers', async () => {
		await expect(moovAfterMdat(new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 2, 3, 4])]))).resolves.toBe(-1);
		await expect(moovAfterMdat(new Blob(['RIFF....AVI LIST'.repeat(4)]))).resolves.toBe(-1);
	});
});

describe('the chunk order', () => {
	it('starts at byte 0 and goes up in 8 MiB chunks', () => {
		const size = 20 * MiB;
		expect(nextFileIngestChunk(size, [], -1)).toEqual([0, 8 * MiB - 1]);
		expect(nextFileIngestChunk(size, [[0, 8 * MiB - 1]], -1)).toEqual([8 * MiB, 16 * MiB - 1]);
		expect(nextFileIngestChunk(size, [[0, 16 * MiB - 1]], -1)).toEqual([16 * MiB, size - 1]);
		expect(nextFileIngestChunk(size, [[0, size - 1]], -1)).toBeUndefined();
	});

	it('sends the tail from moov first, then from byte 0 up to moov', () => {
		const size = 20 * MiB;
		const moov = 15 * MiB;
		expect(nextFileIngestChunk(size, [], moov)).toEqual([moov, size - 1]);
		expect(nextFileIngestChunk(size, [[moov, size - 1]], moov)).toEqual([0, 8 * MiB - 1]);
		expect(
			nextFileIngestChunk(
				size,
				[
					[0, 8 * MiB - 1],
					[moov, size - 1]
				],
				moov
			)
		).toEqual([8 * MiB, moov - 1]);
		expect(nextFileIngestChunk(size, [[0, size - 1]], moov)).toBeUndefined();
	});

	it('sends only what the ingest misses, in the same order', () => {
		const size = 20 * MiB;
		const received: Range[] = [
			[0, 3 * MiB - 1],
			[5 * MiB, 6 * MiB - 1],
			[18 * MiB, 19 * MiB - 1]
		];
		expect(nextFileIngestChunk(size, received, -1)).toEqual([3 * MiB, 5 * MiB - 1]);
		expect(nextFileIngestChunk(size, received, 17 * MiB)).toEqual([17 * MiB, 18 * MiB - 1]);
		const afterTail: Range[] = [
			[0, 3 * MiB - 1],
			[5 * MiB, 6 * MiB - 1],
			[17 * MiB, 19 * MiB - 1]
		];
		expect(nextFileIngestChunk(size, afterTail, 17 * MiB)).toEqual([19 * MiB, size - 1]);
		expect(nextFileIngestChunk(size, [...afterTail.slice(0, 2), [17 * MiB, size - 1]], 17 * MiB)).toEqual([3 * MiB, 5 * MiB - 1]);
	});
});

describe('isFileIngestStored', () => {
	it('GETs the status once, without credentials or the cache, and is true only once the original is stored', async () => {
		const log = serve(status(MiB, [[0, MiB - 1]], true));
		await expect(isFileIngestStored(INGEST)).resolves.toBe(true);
		expect(log).toEqual([expect.objectContaining({ method: 'GET', url: INGEST, init: { credentials: 'omit', cache: 'no-store' } })]);
	});

	it.each<[string, Step]>([
		['the ingest still finishing', status(MiB, [[0, MiB - 1]])],
		['an upload the ingest lost', answer(404)],
		['an ingest error', answer(500)],
		['a dropped connection', 'drop'],
		['a body that is not JSON', new Response('not json', { status: 200 })]
	])('is false for %s', async (_name, step) => {
		serve(step);
		await expect(isFileIngestStored(INGEST)).resolves.toBe(false);
	});
});

describe('uploadToFileIngest', () => {
	const flat = (size: number) => new Blob([new Uint8Array(size)]);

	it('PUTs one chunk at a time to the ingest URL, the tail from moov first, without credentials', async () => {
		const file = mp4(['ftyp', 24], ['mdat', 12 * MiB], ['moov', MiB]);
		const size = file.size;
		const moov = 24 + 12 * MiB;
		const log = serve(
			status(size, [[moov, size - 1]]),
			status(size, [
				[0, 8 * MiB - 1],
				[moov, size - 1]
			]),
			status(size, [[0, size - 1]], true)
		);

		await run(uploadToFileIngest(file, PRESIGNED, INGEST));

		expect(ranges(log)).toEqual([`bytes ${moov}-${size - 1}/${size}`, `bytes 0-${8 * MiB - 1}/${size}`, `bytes ${8 * MiB}-${moov - 1}/${size}`]);
		for (const { url, init } of log) {
			expect(url).toBe(INGEST);
			expect(init?.credentials).toBe('omit');
			expect(Object.keys(init?.headers ?? {})).toEqual(['Content-Range']);
			expect((init?.body as Blob).type).toBe('');
		}
		expect((log[0].init?.body as Blob).size).toBe(MiB);
		expect((log[1].init?.body as Blob).size).toBe(FILE_INGEST_CHUNK_SIZE);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('starts at byte 0 for a file whose moov does not follow mdat', async () => {
		const file = mp4(['ftyp', 24], ['moov', MiB], ['mdat', 9 * MiB]);
		const size = file.size;
		const log = serve(status(size, [[0, 8 * MiB - 1]]), status(size, [[0, size - 1]], true));

		await run(uploadToFileIngest(file, PRESIGNED, INGEST));

		expect(ranges(log)).toEqual([`bytes 0-${8 * MiB - 1}/${size}`, `bytes ${8 * MiB}-${size - 1}/${size}`]);
	});

	it('polls the status every 2 s with plain GET until the original is stored, reporting strictly higher whole percents', async () => {
		const size = 10 * MiB;
		const progress: number[] = [];
		const log = serve(
			status(size, [[0, 8 * MiB - 1]]),
			status(size, [[0, size - 1]]),
			status(size, [[0, size - 1]]),
			status(size, [[0, size - 1]]),
			status(size, [[0, size - 1]], true)
		);

		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST, (fraction) => progress.push(fraction)));

		expect(ranges(log)).toEqual([`bytes 0-${8 * MiB - 1}/${size}`, `bytes ${8 * MiB}-${size - 1}/${size}`, 'GET', 'GET', 'GET']);
		expect(log[2].at - log[1].at).toBe(2000);
		expect(log[3].at - log[2].at).toBe(2000);
		expect(log[4].at - log[3].at).toBe(2000);
		expect(log[2].url).toBe(INGEST);
		expect(log[3].url).toBe(INGEST);
		expect(log[4].url).toBe(INGEST);
		expect(log[2].init?.credentials).toBe('omit');
		expect(log[2].init?.body).toBeUndefined();
		expect(progress).toEqual([0.8, 1]);
	});

	it('reports the file sent once the ingest holds every byte, before the original is stored', async () => {
		const size = 10 * MiB;
		const events: string[] = [];
		const log = serve(status(size, [[0, 8 * MiB - 1]]), status(size, [[0, size - 1]]), status(size, [[0, size - 1]], true));

		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST, undefined, () => events.push(`sent after ${log.length} requests`)));

		expect(ranges(log)).toEqual([`bytes 0-${8 * MiB - 1}/${size}`, `bytes ${8 * MiB}-${size - 1}/${size}`, 'GET']);
		expect(events[0]).toBe('sent after 2 requests');
	});

	it('resolves at once when the last chunk already finds the original stored', async () => {
		const size = MiB;
		const log = serve(status(size, [[0, size - 1]], true));
		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST));
		expect(ranges(log)).toEqual([`bytes 0-${size - 1}/${size}`]);
	});

	it.each([900, 3600])('uploads 1 GiB at 10 Mbps with a %i-second presign while chunks keep advancing', async (expires) => {
		const size = 1024 * MiB;
		const bytes = new Blob([new Uint8Array(FILE_INGEST_CHUNK_SIZE)]);
		const file = { size, slice: (start: number, end: number) => bytes.slice(0, end - start) } as Blob;
		const url = PRESIGNED.replace('X-Amz-Expires=900', `X-Amz-Expires=${expires}`);
		const started = Date.now();
		const progress = jest.fn();
		fetchMock.mockImplementation((_url, init) => {
			const range = (init?.headers as Record<string, string>)['Content-Range'];
			const last = Number(/bytes \d+-(\d+)\//.exec(range)?.[1]);
			const delay = Math.ceil(((init?.body as Blob).size * 8 * 1000) / 10_000_000);
			return new Promise((resolve) => setTimeout(() => resolve(status(size, [[0, last]], last === size - 1)), delay));
		});

		await run(uploadToFileIngest(file, url, INGEST, progress));

		expect(Date.now() - started).toBeGreaterThan(200_000);
		expect(Date.now() - started).toBeLessThan(FILE_INGEST_TIMEOUT_MS);
		expect(fetchMock).toHaveBeenCalledTimes(size / FILE_INGEST_CHUNK_SIZE);
		expect(progress).toHaveBeenLastCalledWith(1);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('keeps a direct fallback alive while its upload progress advances past ten minutes and URL expiry', async () => {
		jest.setSystemTime(SIGNED_AT + 895_000);
		const progress = jest.fn();
		serve(answer(403));
		jest.mocked(uploadFileToPath).mockImplementation(async (_url, _file, _size, onProgress, signal) => {
			for (const fraction of [0.25, 0.5, 0.75, 1]) {
				await new Promise((resolve) => setTimeout(resolve, FILE_INGEST_TIMEOUT_MS / 2));
				onProgress?.(fraction);
				expect(signal?.aborted).toBe(false);
			}
			return new Response(null, { status: 200 });
		});

		await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST, progress));

		expect(progress.mock.calls).toEqual([[0.25], [0.5], [0.75], [1]]);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('tracks browser fallback progress even without a caller progress callback', async () => {
		const originalXHR = globalThis.XMLHttpRequest;
		globalThis.XMLHttpRequest = jest.fn() as unknown as typeof XMLHttpRequest;
		serve(answer(403));
		jest.mocked(uploadFileToPath).mockImplementation(async (_url, _file, _size, onProgress) => {
			for (const fraction of [0.25, 0.5, 0.75, 1]) {
				await new Promise((resolve) => setTimeout(resolve, FILE_INGEST_TIMEOUT_MS / 2));
				onProgress?.(fraction);
			}
			return new Response(null, { status: 200 });
		});

		try {
			await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST));
			expect(jest.mocked(uploadFileToPath).mock.calls[0][3]).toEqual(expect.any(Function));
			expect(jest.getTimerCount()).toBe(0);
		} finally {
			if (originalXHR === undefined) delete (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest;
			else globalThis.XMLHttpRequest = originalXHR;
		}
	});

	it('times out a direct fallback after its last new byte despite duplicate progress events', async () => {
		const started = Date.now();
		serve(answer(403));
		jest.mocked(uploadFileToPath).mockImplementation(async (_url, _file, _size, onProgress) => {
			await new Promise((resolve) => setTimeout(resolve, FILE_INGEST_TIMEOUT_MS / 2));
			onProgress?.(0.25);
			await new Promise((resolve) => setTimeout(resolve, FILE_INGEST_TIMEOUT_MS / 2));
			onProgress?.(0.25);
			return new Promise<never>(() => undefined);
		});

		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST, jest.fn()))).rejects.toThrow('timed out');

		expect(Date.now() - started).toBe(FILE_INGEST_TIMEOUT_MS * 1.5);
		expect(jest.mocked(uploadFileToPath).mock.calls[0][4]?.aborted).toBe(true);
		expect(jest.getTimerCount()).toBe(0);
	});

	it.each([503, 413])('PUTs the whole file straight to the presigned URL when the first chunk gets %i', async (code) => {
		const file = flat(20 * MiB);
		jest.mocked(uploadFileToPath).mockResolvedValue(new Response(null, { status: 200 }));
		const log = serve(answer(code));

		await run(uploadToFileIngest(file, PRESIGNED, INGEST));

		expect(log).toHaveLength(1);
		expect(uploadFileToPath).toHaveBeenCalledWith(PRESIGNED, file, file.size, undefined, expect.any(AbortSignal));
	});

	it('fails when the direct PUT after a full ingest fails too', async () => {
		jest.mocked(uploadFileToPath).mockResolvedValue(false);
		serve(answer(503));
		await expect(run(uploadToFileIngest(flat(MiB), PRESIGNED, INGEST))).rejects.toThrow('direct upload failed');
	});

	it('uses the direct PUT on 403, since a new presigned URL would name another key', async () => {
		const file = flat(MiB);
		jest.mocked(uploadFileToPath).mockResolvedValue(new Response(null, { status: 200 }));
		serve(answer(403));
		await run(uploadToFileIngest(file, PRESIGNED, INGEST));
		expect(uploadFileToPath).toHaveBeenCalledWith(PRESIGNED, file, file.size, undefined, expect.any(AbortSignal));
	});

	it("reports the direct PUT's progress after a 403", async () => {
		const file = flat(MiB);
		const progress: number[] = [];
		jest.mocked(uploadFileToPath).mockImplementation(async (_url, _file, _size, onProgress) => {
			onProgress?.(0.25);
			onProgress?.(1);
			return new Response(null, { status: 200 });
		});
		serve(answer(403));

		await run(uploadToFileIngest(file, PRESIGNED, INGEST, (fraction) => progress.push(fraction)));

		expect(progress).toEqual([0.25, 1]);
	});

	it('counts up from 0 again after the ingest refuses a file it already holds', async () => {
		const size = MiB;
		const progress: number[] = [];
		jest.mocked(uploadFileToPath).mockImplementation(async (_url, _file, _size, onProgress) => {
			onProgress?.(0.5);
			return new Response(null, { status: 200 });
		});
		serve(status(size, [[0, size - 1]]), answer(404), answer(403));

		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST, (fraction) => progress.push(fraction)));

		expect(progress).toEqual([1, 0, 0.5]);
	});

	it('reports a 409 as a failure', async () => {
		const size = 20 * MiB;
		const log = serve(status(size, [[0, 8 * MiB - 1]]), answer(409));
		await expect(run(uploadToFileIngest(flat(size), PRESIGNED, INGEST))).rejects.toThrow('409');
		// Chunk 1 runs serially, then the remaining 2 chunks launch in parallel before 409 aborts the batch.
		expect(log).toHaveLength(3);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it.each([400, 405, 411, 413, 417, 431])('reports a %i on a started upload as a failure', async (code) => {
		const size = 20 * MiB;
		serve(status(size, [[0, 8 * MiB - 1]]), answer(code));
		await expect(run(uploadToFileIngest(flat(size), PRESIGNED, INGEST))).rejects.toThrow(String(code));
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it.each<[string, Step]>([
		['500', answer(500)],
		['503 on a started upload', answer(503)],
		['408', answer(408)],
		['a dropped connection', 'drop']
	])('waits after %s, then sends only what the status says is missing', async (_name, failure) => {
		const size = 20 * MiB;
		const log = serve(
			status(size, [[0, 8 * MiB - 1]]),
			failure,
			answer(503),
			status(size, [[0, 12 * MiB - 1]]),
			status(size, [[0, size - 1]], true)
		);

		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST));

		expect(ranges(log)).toEqual([
			`bytes 0-${8 * MiB - 1}/${size}`,
			`bytes ${8 * MiB}-${16 * MiB - 1}/${size}`,
			`bytes ${16 * MiB}-${size - 1}/${size}`,
			'GET',
			`bytes ${12 * MiB}-${size - 1}/${size}`
		]);
		expect(log[3].at - log[2].at).toBe(1000);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('backs off longer after each failure and gives up after ten', async () => {
		const size = MiB;
		const log = serve('drop', ...Array.from({ length: 10 }, (): Step => answer(503)));
		await expect(run(uploadToFileIngest(flat(size), PRESIGNED, INGEST))).rejects.toThrow('unreachable');
		const waits = log.slice(1).map((request, index) => request.at - log[index].at);
		expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000, 30000]);
	});

	it('starts again from byte 0 when the ingest lost a started upload and the URL is still valid', async () => {
		const file = mp4(['ftyp', 24], ['mdat', 12 * MiB], ['moov', MiB]);
		const size = file.size;
		const moov = 24 + 12 * MiB;
		const log = serve(
			status(size, [[moov, size - 1]]),
			'drop',
			answer(503),
			answer(404),
			status(size, [[moov, size - 1]]),
			status(size, [
				[0, 8 * MiB - 1],
				[moov, size - 1]
			]),
			status(size, [[0, size - 1]], true)
		);

		await run(uploadToFileIngest(file, PRESIGNED, INGEST));

		expect(ranges(log)).toEqual([
			`bytes ${moov}-${size - 1}/${size}`,
			`bytes 0-${8 * MiB - 1}/${size}`,
			`bytes ${8 * MiB}-${moov - 1}/${size}`,
			'GET',
			`bytes ${moov}-${size - 1}/${size}`,
			`bytes 0-${8 * MiB - 1}/${size}`,
			`bytes ${8 * MiB}-${moov - 1}/${size}`
		]);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('takes a 503 on the first chunk of the restarted upload as a new upload', async () => {
		const size = 20 * MiB;
		jest.mocked(uploadFileToPath).mockResolvedValue(new Response(null, { status: 200 }));
		const log = serve(status(size, [[0, 8 * MiB - 1]]), answer(500), answer(503), answer(404), answer(503));
		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST));
		expect(ranges(log)).toEqual([
			`bytes 0-${8 * MiB - 1}/${size}`,
			`bytes ${8 * MiB}-${16 * MiB - 1}/${size}`,
			`bytes ${16 * MiB}-${size - 1}/${size}`,
			'GET',
			`bytes 0-${8 * MiB - 1}/${size}`
		]);
		expect(uploadFileToPath).toHaveBeenCalledTimes(1);
	});

	it('checks for a started upload when the URL expires during file inspection', async () => {
		jest.setSystemTime(SIGNED_AT + 895_000);
		const log = serve(answer(404));
		const upload = uploadToFileIngest(flat(16), PRESIGNED, INGEST);
		jest.setSystemTime(SIGNED_AT + 900_000);
		await expect(run(upload)).rejects.toThrow('expired');
		expect(ranges(log)).toEqual(['GET']);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('times out when continuous 200 stored:false responses make no progress', async () => {
		const size = 16;
		const started = Date.now();
		fetchMock.mockImplementation(async () => status(size, [[0, size - 1]]));
		await expect(run(uploadToFileIngest(flat(size), PRESIGNED, INGEST))).rejects.toThrow('timed out');
		expect(Date.now() - started).toBe(FILE_INGEST_TIMEOUT_MS);
		expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(1 + FILE_INGEST_TIMEOUT_MS / 2000);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('enforces the stall timeout even without expiry parameters', async () => {
		fetchMock.mockImplementation(async () => status(16, [[0, 15]]));
		await expect(run(uploadToFileIngest(flat(16), 'https://storage/file', INGEST))).rejects.toThrow('timed out');
	});

	it('times out chunk retries when 200 responses stop acknowledging new bytes', async () => {
		const size = FILE_INGEST_CHUNK_SIZE + 16;
		const started = Date.now();
		fetchMock.mockImplementationOnce(async () => status(size, [[0, FILE_INGEST_CHUNK_SIZE - 1]]));
		fetchMock.mockImplementation(
			() => new Promise((resolve) => setTimeout(() => resolve(status(size, [[0, FILE_INGEST_CHUNK_SIZE - 1]])), 2000))
		);

		await expect(run(uploadToFileIngest(flat(size), PRESIGNED, INGEST))).rejects.toThrow('timed out');

		expect(Date.now() - started).toBe(FILE_INGEST_TIMEOUT_MS);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('keeps polling a started upload after presign expiry until it is stored', async () => {
		jest.setSystemTime(SIGNED_AT + 895_000);
		serve(status(16, [[0, 15]]), status(16, [[0, 15]]), status(16, [[0, 15]]), status(16, [[0, 15]], true));
		await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST));
		expect(Date.now()).toBe(SIGNED_AT + 901_000);
		expect(fetchMock).toHaveBeenCalledTimes(4);
	});

	it('resumes only the missing bytes after reload with an expired URL', async () => {
		jest.setSystemTime(SIGNED_AT + 901_000);
		const progress = jest.fn();
		const log = serve(
			status(16, [
				[0, 3],
				[8, 15]
			]),
			status(16, [[0, 15]]),
			status(16, [[0, 15]], true)
		);
		await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST, progress));
		expect(ranges(log)).toEqual(['GET', 'bytes 4-7/16', 'GET']);
		expect(progress).toHaveBeenNthCalledWith(1, 0.75);
		expect(progress).toHaveBeenLastCalledWith(1);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('retries the status probe and finishes without a PUT when the expired upload is already stored', async () => {
		jest.setSystemTime(SIGNED_AT + 901_000);
		const progress = jest.fn();
		const sent = jest.fn();
		const log = serve(answer(503), status(16, [], true));
		await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST, progress, sent));
		expect(ranges(log)).toEqual(['GET', 'GET']);
		expect(log[1].at - log[0].at).toBe(1000);
		expect(progress).toHaveBeenCalledWith(1);
		expect(sent).toHaveBeenCalledTimes(1);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('does not resume a job whose reported size differs from the local file', async () => {
		jest.setSystemTime(SIGNED_AT + 901_000);
		const log = serve(status(32, [[0, 31]], true));
		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST))).rejects.toThrow(/size/i);
		expect(ranges(log)).toEqual(['GET']);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('does not start a chunk or direct fallback when the expired URL has no upload', async () => {
		jest.setSystemTime(SIGNED_AT + 900_000);
		const log = serve(answer(404));
		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST))).rejects.toThrow('expired');
		expect(ranges(log)).toEqual(['GET']);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('recovers a lost first PUT response after presign expiry when the ingest holds the upload', async () => {
		jest.setSystemTime(SIGNED_AT + 899_500);
		const log = serve('drop', status(16, [[0, 15]], true));
		await run(uploadToFileIngest(flat(16), PRESIGNED, INGEST));
		expect(ranges(log)).toEqual(['bytes 0-15/16', 'GET']);
		expect(Date.now()).toBe(SIGNED_AT + 900_500);
	});

	it.each(['poll', 'retry'])('does not restart an expired upload after a %s returns 404', async (phase) => {
		jest.setSystemTime(SIGNED_AT + (phase === 'poll' ? 900_000 : 899_500));
		const log = serve(phase === 'poll' ? status(16, [[0, 15]]) : 'drop', answer(404));
		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST))).rejects.toThrow('expired');
		expect(ranges(log)).toEqual([phase === 'poll' ? 'GET' : 'bytes 0-15/16', 'GET']);
		expect(uploadFileToPath).not.toHaveBeenCalled();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('polls plain ingest URL without a wait query parameter and aborts on external signal', async () => {
		const size = MiB;
		const log = serve(status(size, [[0, size - 1]]), status(size, [[0, size - 1]], true));
		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST));
		expect(log[1].url).toBe(INGEST);
		expect(log[1].url).not.toContain('wait=');

		const controller = new AbortController();
		controller.abort();
		await expect(uploadToFileIngest(flat(size), PRESIGNED, INGEST, undefined, undefined, controller.signal)).rejects.toThrow('aborted');
	});

	it('throttles XHR chunk progress to strictly higher whole percents and avoids dips when chunks finish', async () => {
		const size = 3 * FILE_INGEST_CHUNK_SIZE;
		const originalXhr = globalThis.XMLHttpRequest;
		const xhrs: Array<{
			range: string;
			chunkSize: number;
			status: number;
			responseText: string;
			upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
			onload: (() => void) | null;
			open: () => void;
			setRequestHeader: (k: string, v: string) => void;
			send: (body: Blob) => void;
			abort: () => void;
		}> = [];

		class FakeXhr {
			range = '';
			chunkSize = 0;
			status = 0;
			responseText = '';
			upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
			onload: (() => void) | null = null;
			onerror: (() => void) | null = null;
			onabort: (() => void) | null = null;
			ontimeout: (() => void) | null = null;
			open() {
				this.status = 0;
			}
			setRequestHeader(key: string, value: string) {
				if (key.toLowerCase() === 'content-range') this.range = value;
			}
			send(body: Blob) {
				this.chunkSize = body.size;
				xhrs.push(this);
			}
			abort() {
				this.onabort?.();
			}
		}

		globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest;
		try {
			const progress: number[] = [];
			const uploadPromise = uploadToFileIngest(flat(size), PRESIGNED, INGEST, (fraction) => progress.push(fraction));

			const waitForXhrs = async (count: number) => {
				for (let i = 0; i < 30 && xhrs.length < count; i++) {
					await Promise.resolve();
				}
			};

			await waitForXhrs(1);
			expect(xhrs).toHaveLength(1);
			// Emit many granular events within the same whole percentages
			for (let step = 1; step <= 20; step++) {
				xhrs[0].upload.onprogress?.({
					lengthComputable: true,
					loaded: Math.floor((xhrs[0].chunkSize * step) / 20),
					total: xhrs[0].chunkSize
				});
			}
			xhrs[0].status = 200;
			xhrs[0].responseText = JSON.stringify({ size, received: [[0, FILE_INGEST_CHUNK_SIZE - 1]], stored: false, hls: '' });
			xhrs[0].onload?.();

			await waitForXhrs(3);
			expect(xhrs).toHaveLength(3);
			// Chunk 2 finishes before its progress/JSON settles while chunk 3 emits granular progress
			const chunk1 = xhrs[1];
			const chunk2 = xhrs[2];
			chunk1.upload.onprogress?.({ lengthComputable: true, loaded: chunk1.chunkSize, total: chunk1.chunkSize });
			chunk2.upload.onprogress?.({ lengthComputable: true, loaded: Math.floor(chunk2.chunkSize * 0.5), total: chunk2.chunkSize });
			chunk1.status = 200;
			chunk1.responseText = JSON.stringify({
				size,
				received: [[0, 2 * FILE_INGEST_CHUNK_SIZE - 1]],
				stored: false,
				hls: ''
			});
			chunk1.onload?.();
			// Emit another update from chunk 2 immediately before chunk 1's response.json() settles
			chunk2.upload.onprogress?.({ lengthComputable: true, loaded: Math.floor(chunk2.chunkSize * 0.6), total: chunk2.chunkSize });

			await Promise.resolve();
			await Promise.resolve();
			chunk2.upload.onprogress?.({ lengthComputable: true, loaded: chunk2.chunkSize, total: chunk2.chunkSize });
			chunk2.status = 200;
			chunk2.responseText = JSON.stringify({ size, received: [[0, size - 1]], stored: true, hls: '' });
			chunk2.onload?.();

			await run(uploadPromise);

			expect(progress.length).toBeGreaterThan(0);
			expect(progress.length).toBeLessThanOrEqual(101);
			for (let i = 1; i < progress.length; i++) {
				expect(Math.floor(progress[i] * 100)).toBeGreaterThan(Math.floor(progress[i - 1] * 100));
				expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
			}
			expect(progress[progress.length - 1]).toBe(1);
		} finally {
			globalThis.XMLHttpRequest = originalXhr;
		}
	});

	it('does not start a direct fallback after the presigned URL expires', async () => {
		jest.setSystemTime(SIGNED_AT + 899_500);
		fetchMock.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(answer(403)), 1000)));
		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST))).rejects.toThrow('expired');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(uploadFileToPath).not.toHaveBeenCalled();
		expect(jest.getTimerCount()).toBe(0);
	});

	it.each(['request', 'body', 'fallback', 'resume probe'])('bounds a stalled %s and aborts its request', async (kind) => {
		const started = SIGNED_AT + (kind === 'resume probe' ? 901_000 : 895_000);
		jest.setSystemTime(started);
		if (kind === 'fallback') {
			serve(answer(503));
			jest.mocked(uploadFileToPath).mockImplementation(() => new Promise<never>(() => undefined));
		} else if (kind === 'body') {
			fetchMock.mockResolvedValue({ status: 200, json: () => new Promise(() => undefined) } as unknown as Response);
		} else {
			fetchMock.mockImplementation(() => new Promise(() => undefined));
		}
		await expect(run(uploadToFileIngest(flat(16), PRESIGNED, INGEST))).rejects.toThrow('timed out');
		expect(Date.now()).toBe(started + FILE_INGEST_TIMEOUT_MS);
		const signal = kind === 'fallback' ? jest.mocked(uploadFileToPath).mock.calls[0][4] : fetchMock.mock.calls[0][1]?.signal;
		expect(signal?.aborted).toBe(true);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('uploads again when the ingest loses the file while storing it', async () => {
		const size = MiB;
		const log = serve(status(size, [[0, size - 1]]), answer(404), status(size, [[0, size - 1]], true));
		await run(uploadToFileIngest(flat(size), PRESIGNED, INGEST));
		expect(ranges(log)).toEqual([`bytes 0-${size - 1}/${size}`, 'GET', `bytes 0-${size - 1}/${size}`]);
	});
});
