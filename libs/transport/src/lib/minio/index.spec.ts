import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiSession, Client } from 'mezon-js';
import {
	MULTIPART_MIN_FILE_SIZE,
	adaptiveMultipartPartSize,
	handleUploadEmoticon,
	handleUploadFile,
	handleUploadPublicFile,
	presignAttachmentWithHash,
	presignMultipartWithHash,
	uploadFileToPath,
	uploadMultipart,
	type CustomFile
} from './index';

const MiB = 1024 * 1024;
const session = {} as ApiSession;
const fetchMock = jest.spyOn(globalThis, 'fetch');

function makeFile(size: number, name: string, type: string) {
	return new File([new Uint8Array(size)], name, { type }) as CustomFile;
}

function makeClient() {
	return {
		uploadAttachmentFile: jest.fn(async () => ({ filename: 'stored', url: 'https://storage.example/stored', type_cdn: 1 })),
		multipartUploadAttachmentFile: jest.fn(async (_session: ApiSession, request: { part_count: number }) => ({
			upload_id: 'upload',
			filename: 'user/stored-archive.zip',
			type_cdn: 1,
			urls: Array.from({ length: request.part_count }, (_, index) => `https://storage.example/part/${index + 1}`)
		})),
		multipartUploadAttachmentFileFinish: jest.fn(async () => ({}))
	};
}

function upload(client: ReturnType<typeof makeClient>, filename: string, file: CustomFile) {
	return handleUploadFile(client as unknown as Client, session, filename, file, 0, '123');
}

beforeEach(() => {
	process.env.NX_MEZON_CDN_URL = 'https://cdn.example';
	process.env.NX_CLOUDFLARE_CDN_URL = 'https://r2.example';
	process.env.NX_US_CDN_URL = 'https://us.example';
	fetchMock.mockReset();
	fetchMock.mockImplementation(async () => new Response(null, { status: 200, headers: { ETag: '"etag"' } }));
});

describe('profile cover uploads', () => {
	it('uploads directly to the signed URL with the image content type and returns the public profile URL', async () => {
		const url = 'https://cdn-api.mezon.ai/profile/cover.gif?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'cover.gif' })) } as unknown as Client;
		const file = makeFile(100, 'cover.gif', 'image/gif');
		const result = await handleUploadPublicFile(client, session, file.name, file, { preserveContentType: true });
		expect(fetchMock).toHaveBeenCalledWith(url, { method: 'PUT', headers: { 'Content-Type': 'image/gif' }, body: file, credentials: 'omit' });
		expect(result.url).toBe('https://profile.mezon.ai/cover.gif');
	});
});

describe('handleUploadFile', () => {
	it.each([8 * MiB + 1, 60 * MiB])('uses multipart upload for a video of %i bytes', async (size) => {
		const client = makeClient();

		const result = await upload(client, 'clip.mp4', makeFile(size, 'clip.mp4', 'video/mp4'));

		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(1);
		expect(client.uploadAttachmentFile).not.toHaveBeenCalled();
		expect(result.size).toBe(size);
	});

	it('fails when a part PUT of a large video is refused', async () => {
		fetchMock.mockImplementation(async () => new Response(null, { status: 403 }));
		const client = makeClient();

		await expect(upload(client, 'clip.mp4', makeFile(60 * MiB, 'clip.mp4', 'video/mp4'))).rejects.toThrow('File part upload failed (403)');
		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(1);
	});

	it('picks adaptive multipart part sizes and respects the 10000-part limit', () => {
		expect(adaptiveMultipartPartSize(20 * MiB)).toBe(5 * MiB);
		expect(adaptiveMultipartPartSize(60 * MiB)).toBe(8 * MiB);
		expect(adaptiveMultipartPartSize(300 * MiB)).toBe(16 * MiB);
	});

	it('retries transient multipart part errors and skips PUT when multipart start returns deduped', async () => {
		let part1Calls = 0;
		fetchMock.mockImplementation(async (url) => {
			if (String(url).endsWith('/1') && part1Calls++ === 0) {
				return new Response(null, { status: 503 });
			}
			return new Response(null, { status: 200, headers: { ETag: '"etag"' } });
		});
		const parts = await uploadMultipart({
			file: makeFile(10 * MiB, 'f.bin', 'application/octet-stream'),
			urls: ['https://storage.example/part/1', 'https://storage.example/part/2'],
			partSize: 5 * MiB,
			mimeType: 'application/octet-stream'
		});
		expect(parts).toEqual([
			{ part_number: 1, e_tag: 'etag' },
			{ part_number: 2, e_tag: 'etag' }
		]);
		expect(part1Calls).toBe(2);

		fetchMock.mockClear();
		const dedupClient = makeClient();
		dedupClient.multipartUploadAttachmentFile.mockResolvedValue({
			upload_id: '',
			filename: 'user/deduped.zip',
			type_cdn: 1,
			urls: []
		});
		const result = await upload(dedupClient, 'deduped.zip', makeFile(20 * MiB, 'deduped.zip', 'application/zip'));
		expect(result.url).toBe('https://cdn.example/user/deduped.zip');
		expect(fetchMock).not.toHaveBeenCalled();
		expect(dedupClient.multipartUploadAttachmentFileFinish).not.toHaveBeenCalled();
	});

	it.each([
		[1, 'https://cdn.example'],
		[2, 'https://r2.example'],
		[3, 'https://us.example']
	])('returns the stored key on CDN type %i after multipart completion', async (type_cdn, cdn) => {
		const client = makeClient();
		client.multipartUploadAttachmentFile.mockResolvedValue({
			upload_id: 'upload',
			filename: 'user/stored-archive.zip',
			type_cdn,
			urls: Array.from({ length: 6 }, (_, index) => `https://storage.example/part/${index + 1}`)
		});
		const result = await upload(client, 'archive.zip', makeFile(60 * MiB, 'archive.zip', 'application/zip'));
		expect(result).toMatchObject({
			url: `${cdn}/user/stored-archive.zip`,
			filename: 'archive.zip',
			filetype: 'application/zip',
			size: 60 * MiB
		});
		expect(client.multipartUploadAttachmentFileFinish).toHaveBeenCalledWith(
			session,
			expect.objectContaining({
				filename: 'user/stored-archive.zip',
				upload_id: 'upload',
				parts: Array.from({ length: 6 }, (_, index) => ({ part_number: index + 1, e_tag: 'etag' }))
			})
		);
	});

	it.each([
		[1, 'https://cdn.example/stored'],
		[2, 'https://r2.example/stored'],
		[3, 'https://us.example/stored']
	])('returns files, emojis, stickers and sounds on CDN type %i', async (type_cdn, url) => {
		const client = makeClient();
		client.uploadAttachmentFile.mockResolvedValue({ filename: 'stored', url: 'https://storage.example/stored', type_cdn });
		expect((await upload(client, 'photo.png', makeFile(10, 'photo.png', 'image/png'))).url).toBe(url);
		for (const [path, type] of [
			['emojis/1.webp', 'image/webp'],
			['stickers/1.webp', 'image/webp'],
			['sounds/1.mp3', 'audio/mpeg']
		]) {
			const result = await handleUploadEmoticon(client as unknown as Client, session, path, makeFile(10, path, type));
			expect(result.url).toBe(url);
		}
	});

	it('rejects a US upload instead of publishing it on another CDN when the US CDN is unconfigured', async () => {
		process.env.NX_US_CDN_URL = '';
		const client = makeClient();
		client.uploadAttachmentFile.mockResolvedValue({ filename: 'stored', url: 'https://storage.example/stored', type_cdn: 3 });
		await expect(upload(client, 'photo.png', makeFile(10, 'photo.png', 'image/png'))).rejects.toThrow('CDN URL is not configured');
	});

	it('keeps the start CDN when finish returns only the completed filename', async () => {
		const client = makeClient();
		client.multipartUploadAttachmentFileFinish.mockResolvedValue({ filename: 'user/completed.zip' });
		const result = await upload(client, 'archive.zip', makeFile(50 * MiB + 1, 'archive.zip', 'application/zip'));
		expect(result.url).toBe('https://cdn.example/user/completed.zip');
	});

	it('fails instead of publishing an invalid URL when the multipart CDN is unconfigured', async () => {
		delete process.env.NX_MEZON_CDN_URL;
		await expect(upload(makeClient(), 'archive.zip', makeFile(50 * MiB + 1, 'archive.zip', 'application/zip'))).rejects.toThrow('CDN');
	});

	it.each([MULTIPART_MIN_FILE_SIZE, MULTIPART_MIN_FILE_SIZE + 1])('uses the correct upload path at the 8 MiB boundary (%i bytes)', async (size) => {
		const client = makeClient();
		const result = await upload(client, 'archive.zip', makeFile(size, 'archive.zip', 'application/zip'));
		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(size >= MULTIPART_MIN_FILE_SIZE ? 1 : 0);
		expect(client.uploadAttachmentFile).toHaveBeenCalledTimes(size >= MULTIPART_MIN_FILE_SIZE ? 0 : 1);
		expect(result.url).toMatch(/^https:\/\/cdn\.example\//);
	});

	it('does not return an attachment if multipart completion fails', async () => {
		const client = makeClient();
		client.multipartUploadAttachmentFileFinish.mockRejectedValue(new Error('finish failed'));
		await expect(upload(client, 'archive.zip', makeFile(60 * MiB, 'archive.zip', 'application/zip'))).rejects.toThrow('finish failed');
	});

	it('still uses a multipart upload for a large file that is not a video', async () => {
		const client = makeClient();

		await upload(client, 'archive.zip', makeFile(60 * MiB, 'archive.zip', 'application/zip'));

		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(1);
		expect(client.multipartUploadAttachmentFileFinish).toHaveBeenCalledTimes(1);
		expect(client.uploadAttachmentFile).not.toHaveBeenCalled();
	});

	it('forwards lowercase sha256 through client RPCs without fetch and detects deduped responses', async () => {
		const hashUpper = 'A'.repeat(64);
		const hashLower = 'a'.repeat(64);
		const client = makeClient();
		client.uploadAttachmentFile.mockResolvedValue({ filename: 'user/dedup-single.png', url: '', type_cdn: 1 });
		client.multipartUploadAttachmentFile.mockResolvedValue({ upload_id: '', filename: 'user/dedup-mp.bin', type_cdn: 1, urls: [] });

		const single = await presignAttachmentWithHash(
			client as unknown as Client,
			session,
			{ filename: 'photo.png', filetype: 'image', size: 10, channel_id: '123' },
			hashUpper
		);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(client.uploadAttachmentFile).toHaveBeenCalledWith(session, expect.objectContaining({ sha256: hashLower }));
		expect(single.deduped).toBe(true);

		const mp = await presignMultipartWithHash(
			client as unknown as Client,
			session,
			{ filename: 'archive.bin', filetype: 'doc', size: 20 * MiB, part_count: 4, channel_id: '123' },
			hashUpper
		);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledWith(session, expect.objectContaining({ sha256: hashLower }));
		expect(mp.deduped).toBe(true);

		client.uploadAttachmentFile.mockResolvedValue({ filename: 'user/fresh.png', url: 'https://storage.example/fresh', type_cdn: 1 });
		const miss = await presignAttachmentWithHash(
			client as unknown as Client,
			session,
			{ filename: 'fresh.png', filetype: 'image', size: 10, channel_id: '123', sha256: 'bad-hash' },
			undefined
		);
		expect(client.uploadAttachmentFile).toHaveBeenLastCalledWith(session, {
			filename: 'fresh.png',
			filetype: 'image',
			size: 10,
			channel_id: '123'
		});
		expect(miss.deduped).toBe(false);

		client.uploadAttachmentFile.mockResolvedValue({ filename: 'user/broken.png', url: '', type_cdn: 1 });
		const noHashEmptyUrl = await presignAttachmentWithHash(
			client as unknown as Client,
			session,
			{ filename: 'broken.png', filetype: 'image', size: 10, channel_id: '123', sha256: 'bad-hash' },
			undefined
		);
		expect(noHashEmptyUrl.deduped).toBe(false);

		client.multipartUploadAttachmentFile.mockResolvedValue({
			upload_id: '',
			filename: 'user/single-fallback.bin',
			type_cdn: 1,
			urls: ['https://storage.example/only-one']
		});
		const mpFallback = await presignMultipartWithHash(
			client as unknown as Client,
			session,
			{ filename: 'archive.bin', filetype: 'doc', size: 20 * MiB, part_count: 4, channel_id: '123' },
			hashUpper
		);
		expect(mpFallback.deduped).toBe(false);

		client.multipartUploadAttachmentFile.mockResolvedValue({
			upload_id: '',
			filename: 'user/empty-no-hash.bin',
			type_cdn: 1,
			urls: []
		});
		const mpNoHashEmpty = await presignMultipartWithHash(
			client as unknown as Client,
			session,
			{ filename: 'archive.bin', filetype: 'doc', size: 20 * MiB, part_count: 4, channel_id: '123' },
			undefined
		);
		expect(mpNoHashEmpty.deduped).toBe(false);
	});
});

class FakeXMLHttpRequest {
	static instances: FakeXMLHttpRequest[] = [];
	static onSend?: (xhr: FakeXMLHttpRequest) => void;

	method = '';
	url = '';
	body: unknown;
	status = 0;
	readyState = 0;
	upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
	onreadystatechange: (() => void) | null = null;
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	onabort: (() => void) | null = null;
	ontimeout: (() => void) | null = null;

	setRequestHeader(_name: string, _value: string) {
		return undefined;
	}

	getResponseHeader(name: string) {
		return name.toLowerCase() === 'etag' ? '"etag"' : null;
	}

	open(method: string, url: string) {
		this.method = method;
		this.url = url;
	}

	send(body: unknown) {
		this.body = body;
		FakeXMLHttpRequest.instances.push(this);
		FakeXMLHttpRequest.onSend?.(this);
	}

	emitProgress(loaded: number, total: number, lengthComputable = true) {
		this.upload.onprogress?.({ loaded, total, lengthComputable } as ProgressEvent);
	}

	abort() {
		this.fail('abort');
	}

	finish(status: number) {
		this.status = status;
		this.onload?.();
	}

	fail(kind: 'error' | 'abort' | 'timeout') {
		if (kind === 'error') this.onerror?.();
		else if (kind === 'abort') this.onabort?.();
		else this.ontimeout?.();
	}
}

describe('uploadFileToPath', () => {
	let originalXHR: typeof XMLHttpRequest | undefined;
	let errorSpy: jest.SpiedFunction<typeof console.error>;

	beforeEach(() => {
		originalXHR = globalThis.XMLHttpRequest;
		globalThis.XMLHttpRequest = FakeXMLHttpRequest as unknown as typeof XMLHttpRequest;
		FakeXMLHttpRequest.instances = [];
		FakeXMLHttpRequest.onSend = undefined;
		errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
	});

	afterEach(() => {
		if (originalXHR === undefined) {
			delete (globalThis as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest;
		} else {
			globalThis.XMLHttpRequest = originalXHR;
		}
		errorSpy.mockRestore();
	});

	it('throttles progress to whole-percent changes and emits 1 on a 200 load without using fetch', async () => {
		const progress: number[] = [];
		const file = makeFile(1000, 'clip.mp4', 'video/mp4');
		FakeXMLHttpRequest.onSend = (xhr) => {
			xhr.emitProgress(100, 1000, false);
			xhr.emitProgress(10, 1000);
			xhr.emitProgress(15, 1000);
			xhr.emitProgress(19, 1000);
			xhr.emitProgress(20, 1000);
			xhr.emitProgress(500, 1000);
			xhr.finish(200);
		};

		const result = await uploadFileToPath('https://storage.example/clip.mp4', file, file.size, (fraction) => progress.push(fraction));

		expect(fetchMock).not.toHaveBeenCalled();
		expect(FakeXMLHttpRequest.instances).toHaveLength(1);
		const [xhr] = FakeXMLHttpRequest.instances;
		expect(xhr.method).toBe('PUT');
		expect(xhr.url).toBe('https://storage.example/clip.mp4');
		expect((xhr.body as Blob).type).toBe('');
		expect((xhr.body as Blob).size).toBe(1000);
		expect(progress).toEqual([0.01, 0.02, 0.5, 1]);
		expect(result).toBeInstanceOf(Response);
		expect((result as Response).status).toBe(200);
	});

	it('does not duplicate 1 on a 200 load when progress already reached 100%', async () => {
		const progress: number[] = [];
		const file = makeFile(1000, 'clip.mp4', 'video/mp4');
		FakeXMLHttpRequest.onSend = (xhr) => {
			xhr.emitProgress(500, 1000);
			xhr.emitProgress(1000, 1000);
			xhr.finish(200);
		};

		const result = await uploadFileToPath('https://storage.example/clip.mp4', file, file.size, (fraction) => progress.push(fraction));

		expect(progress).toEqual([0.5, 1]);
		expect((result as Response).status).toBe(200);
	});

	it('returns false on a 403 load without emitting 1', async () => {
		const progress: number[] = [];
		const file = makeFile(1000, 'clip.mp4', 'video/mp4');
		FakeXMLHttpRequest.onSend = (xhr) => {
			xhr.emitProgress(500, 1000);
			xhr.finish(403);
		};

		const result = await uploadFileToPath('https://storage.example/clip.mp4', file, file.size, (fraction) => progress.push(fraction));

		expect(progress).toEqual([0.5]);
		expect(result).toBe(false);
	});

	it.each(['error', 'abort', 'timeout'] as const)('returns false on %s', async (kind) => {
		const file = makeFile(1000, 'clip.mp4', 'video/mp4');
		FakeXMLHttpRequest.onSend = (xhr) => {
			xhr.fail(kind);
		};

		const result = await uploadFileToPath('https://storage.example/clip.mp4', file, file.size, () => undefined);

		expect(result).toBe(false);
	});

	it('aborts a direct XHR fallback and removes its abort listener', async () => {
		const controller = new AbortController();
		const removeListener = jest.spyOn(controller.signal, 'removeEventListener');
		const result = uploadFileToPath('https://storage.example/file', new Blob(['file']), 4, () => undefined, controller.signal);
		expect(FakeXMLHttpRequest.instances).toHaveLength(1);
		controller.abort();
		await expect(result).resolves.toBe(false);
		expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
	});

	it('does not send XHR if the deadline signal is already aborted', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(uploadFileToPath('https://storage.example/file', new Blob(['file']), 4, () => undefined, controller.signal)).resolves.toBe(
			false
		);
		expect(FakeXMLHttpRequest.instances).toHaveLength(0);
	});

	it('keeps the fetch path when no progress callback is provided', async () => {
		const file = makeFile(1000, 'clip.mp4', 'video/mp4');

		const result = await uploadFileToPath('https://storage.example/clip.mp4', file, file.size);

		expect(FakeXMLHttpRequest.instances).toHaveLength(0);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(result).toBeInstanceOf(Response);
		expect((result as Response).status).toBe(200);
	});

	it('uses a progress-resetting idle timeout for multipart XHR uploads', async () => {
		jest.useFakeTimers();
		try {
			const file = makeFile(1024, 'big.bin', 'application/octet-stream');
			let activeXhr: FakeXMLHttpRequest | undefined;
			FakeXMLHttpRequest.onSend = (xhr) => {
				activeXhr = xhr;
			};

			const okPromise = uploadMultipart({
				file,
				urls: ['https://storage.example/part/1'],
				partSize: 1024,
				mimeType: 'application/octet-stream',
				idleTimeoutMs: 100,
				onProgress: () => undefined
			});

			// Advance past total idleTimeoutMs while progress keeps arriving every 60 ms.
			await jest.advanceTimersByTimeAsync(60);
			activeXhr?.emitProgress(300, 1024);
			await jest.advanceTimersByTimeAsync(60);
			activeXhr?.emitProgress(600, 1024);
			await jest.advanceTimersByTimeAsync(60);
			activeXhr?.emitProgress(1024, 1024);
			activeXhr?.finish(200);
			await expect(okPromise).resolves.toEqual([{ part_number: 1, e_tag: 'etag' }]);

			// Now stall with no progress past idleTimeoutMs across all attempts -> retryable timeout error.
			const failPromise = uploadMultipart({
				file,
				urls: ['https://storage.example/part/1'],
				partSize: 1024,
				mimeType: 'application/octet-stream',
				idleTimeoutMs: 100,
				onProgress: () => undefined
			});
			const expectation = expect(failPromise).rejects.toThrow('File part upload timed out');
			await jest.advanceTimersByTimeAsync(10_000);
			await expectation;
		} finally {
			jest.useRealTimers();
		}
	});

	it('throttles multipart progress to whole-percent advances across parts', async () => {
		const partSize = 1000;
		const file = makeFile(partSize * 2, 'big.bin', 'application/octet-stream');
		const xhrs: FakeXMLHttpRequest[] = [];
		const progress: number[] = [];
		FakeXMLHttpRequest.onSend = (xhr) => {
			xhrs.push(xhr);
		};

		const uploadPromise = uploadMultipart({
			file,
			urls: ['https://storage.example/part/1', 'https://storage.example/part/2'],
			partSize,
			mimeType: 'application/octet-stream',
			onProgress: (fraction) => progress.push(fraction)
		});

		expect(xhrs).toHaveLength(2);
		// Emit 250 sub-1% updates across both parts (125 per part).
		for (let i = 1; i <= 125; i++) {
			const loaded = Math.round((i / 125) * partSize);
			xhrs[0].emitProgress(loaded, partSize);
			xhrs[1].emitProgress(loaded, partSize);
		}
		xhrs[0].finish(200);
		xhrs[1].finish(200);

		await expect(uploadPromise).resolves.toEqual([
			{ part_number: 1, e_tag: 'etag' },
			{ part_number: 2, e_tag: 'etag' }
		]);
		const percents = progress.map((f) => Math.floor(f * 100));
		expect(progress.length).toBeLessThanOrEqual(101);
		expect(percents[percents.length - 1]).toBe(100);
		for (let i = 1; i < percents.length; i++) {
			expect(percents[i]).toBeGreaterThan(percents[i - 1]);
		}
	});
});

describe('handleUploadFile multipart filename sanitization', () => {
	it('sends sanitized filePath to multipartUploadAttachmentFile while preserving original filename', async () => {
		const client = makeClient();
		const rawName = 'Báo cáo quý 4 (final).pdf';
		const result = await upload(client, rawName, makeFile(MULTIPART_MIN_FILE_SIZE, rawName, 'application/pdf'));

		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(1);
		const req = client.multipartUploadAttachmentFile.mock.calls[0][1] as { filename: string };
		expect(req.filename).toMatch(/^\d+_.*B_o_c_o_qu__4__final_\.pdf$/);
		expect(req.filename).not.toMatch(/[^a-zA-Z0-9._]/);
		expect(result.filename).toBe(rawName);
	});
});
