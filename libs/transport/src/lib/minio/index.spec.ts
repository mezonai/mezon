import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiSession, Client } from 'mezon-js';
import { handleUploadEmoticon, handleUploadFile, handleUploadPublicFile, uploadFileToPath, uploadMultipart, type CustomFile } from './index';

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
	process.env.NX_US_SEAWEEDFS_CDN_URL = 'https://us-seaweedfs.example';
	process.env.NX_PROFILE_IMG_URL = 'https://profile.mezon.ai';
	process.env.NX_US_PROFILE_IMG_URL = 'https://profile.bwl.vn';
	process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL = 'https://profile-us.bwl.vn';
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

	it('returns the US R2 profile URL for type 3 and rejects when unconfigured', async () => {
		const url = 'https://account.us.r2.cloudflarestorage.com/oauth/avatar.png?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'avatar.png', type_cdn: 3 })) } as unknown as Client;
		const file = makeFile(100, 'avatar.png', 'image/png');
		const result = await handleUploadPublicFile(client, session, file.name, file);
		expect(result.url).toBe('https://profile.bwl.vn/avatar.png');

		process.env.NX_US_PROFILE_IMG_URL = '';
		await expect(handleUploadPublicFile(client, session, file.name, file)).rejects.toThrow('Profile CDN URL is not configured');
	});

	it('uses the US R2 profile URL when uploadOauthFile returns *.us.r2.cloudflarestorage.com even with type_cdn 1', async () => {
		delete process.env.NX_US_PROFILE_IMG_URL;
		const url = 'https://account.us.r2.cloudflarestorage.com/oauth/avatar.png?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'avatar.png', type_cdn: 1 })) } as unknown as Client;
		const file = makeFile(100, 'avatar.png', 'image/png');

		expect((await handleUploadPublicFile(client, session, file.name, file)).url).toBe('https://profile.bwl.vn/avatar.png');
		expect((await handleUploadPublicFile(client, session, file.name, file, { preserveContentType: true })).url).toBe(
			'https://profile.bwl.vn/avatar.png'
		);
	});

	it('returns the US SeaweedFS profile URL for type 4 and rejects when unconfigured', async () => {
		const url = 'https://cdn-us-api.bwl.vn/oauth/avatar.png?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'avatar.png', type_cdn: 4 })) } as unknown as Client;
		const file = makeFile(100, 'avatar.png', 'image/png');
		const result = await handleUploadPublicFile(client, session, file.name, file);
		expect(result.url).toBe('https://profile-us.bwl.vn/avatar.png');

		process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL = '';
		await expect(handleUploadPublicFile(client, session, file.name, file)).rejects.toThrow('Profile CDN URL is not configured');
	});

	it('uses the US SeaweedFS profile URL when uploadOauthFile returns cdn-us-api.bwl.vn even with type_cdn 1', async () => {
		delete process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL;
		const url = 'https://cdn-us-api.bwl.vn/oauth/avatar.png?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'avatar.png', type_cdn: 1 })) } as unknown as Client;
		const file = makeFile(100, 'avatar.png', 'image/png');

		expect((await handleUploadPublicFile(client, session, file.name, file)).url).toBe('https://profile-us.bwl.vn/avatar.png');
		expect((await handleUploadPublicFile(client, session, file.name, file, { preserveContentType: true })).url).toBe(
			'https://profile-us.bwl.vn/avatar.png'
		);
	});

	it('returns the standard profile URL for VN uploads without preserveContentType', async () => {
		const url = 'https://cdn-api.mezon.ai/oauth/avatar.png?signature=abc';
		const client = { uploadOauthFile: jest.fn(async () => ({ url, filename: 'avatar.png', type_cdn: 1 })) } as unknown as Client;
		const file = makeFile(100, 'avatar.png', 'image/png');
		expect((await handleUploadPublicFile(client, session, file.name, file)).url).toBe('https://profile.mezon.ai/avatar.png');
	});
});

describe('handleUploadFile', () => {
	it.each([50 * MiB + 1, 60 * MiB])('sends a video of %i bytes in one PUT without starting a multipart upload', async (size) => {
		const client = makeClient();

		const result = await upload(client, 'clip.mp4', makeFile(size, 'clip.mp4', 'video/mp4'));

		expect(client.multipartUploadAttachmentFile).not.toHaveBeenCalled();
		expect(client.uploadAttachmentFile).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect((fetchMock.mock.calls[0][1]?.body as Blob).size).toBe(size);
		expect(result.size).toBe(size);
	});

	it('fails when the PUT of a large video is refused', async () => {
		fetchMock.mockImplementation(async () => new Response(null, { status: 403 }));
		const client = makeClient();

		await expect(upload(client, 'clip.mp4', makeFile(60 * MiB, 'clip.mp4', 'video/mp4'))).rejects.toThrow('Failed to upload file to MinIO.');
		expect(client.multipartUploadAttachmentFile).not.toHaveBeenCalled();
	});

	it.each([
		[1, 'https://cdn.example'],
		[2, 'https://r2.example'],
		[3, 'https://us.example'],
		[4, 'https://us-seaweedfs.example']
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
		[3, 'https://us.example/stored'],
		[4, 'https://us-seaweedfs.example/stored']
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

	it('rejects a US SeaweedFS upload instead of publishing it on another CDN when unconfigured', async () => {
		process.env.NX_US_SEAWEEDFS_CDN_URL = '';
		const client = makeClient();
		client.uploadAttachmentFile.mockResolvedValue({ filename: 'stored', url: 'https://storage.example/stored', type_cdn: 4 });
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

	it.each([50 * MiB, 50 * MiB + 1])('uses the correct upload path at the 50 MiB boundary (%i bytes)', async (size) => {
		const client = makeClient();
		const result = await upload(client, 'archive.zip', makeFile(size, 'archive.zip', 'application/zip'));
		expect(client.multipartUploadAttachmentFile).toHaveBeenCalledTimes(size > 50 * MiB ? 1 : 0);
		expect(client.uploadAttachmentFile).toHaveBeenCalledTimes(size > 50 * MiB ? 0 : 1);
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
});

class FakeXMLHttpRequest {
	static instances: FakeXMLHttpRequest[] = [];
	static onSend?: (xhr: FakeXMLHttpRequest) => void;

	method = '';
	url = '';
	body: unknown;
	status = 0;
	upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
	onload: (() => void) | null = null;
	onerror: (() => void) | null = null;
	onabort: (() => void) | null = null;
	ontimeout: (() => void) | null = null;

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
});

describe('uploadMultipart', () => {
	it('uploads parts concurrently up to the concurrency limit, sorts ETags, and reports monotonic progress', async () => {
		const partSize = 4;
		const urls = Array.from({ length: 6 }, (_, i) => `https://storage.example/part/${i + 1}`);
		const file = new Blob([new Uint8Array(22)]);
		let inFlight = 0;
		let maxInFlight = 0;
		const progress: number[] = [];

		fetchMock.mockImplementation(async (input) => {
			const url = String(input);
			const partNum = Number(url.split('/').pop());
			inFlight += 1;
			maxInFlight = Math.max(maxInFlight, inFlight);
			await new Promise((resolve) => setTimeout(resolve, (7 - partNum) * 5));
			inFlight -= 1;
			return new Response(null, { status: 200, headers: { ETag: `"etag-${partNum}"` } });
		});

		const result = await uploadMultipart({
			file,
			urls,
			partSize,
			mimeType: 'application/octet-stream',
			concurrency: 3,
			retryBaseDelayMs: 0,
			onProgress: (fraction) => progress.push(fraction)
		});

		expect(maxInFlight).toBeGreaterThan(1);
		expect(maxInFlight).toBeLessThanOrEqual(3);
		expect(result).toEqual(urls.map((_, i) => ({ part_number: i + 1, e_tag: `etag-${i + 1}` })));
		expect(progress.length).toBe(6);
		for (let i = 1; i < progress.length; i++) {
			expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
		}
		expect(progress[progress.length - 1]).toBe(1);
	});

	it('retries transient 503 failures per part and succeeds', async () => {
		const urls = ['https://storage.example/part/1', 'https://storage.example/part/2'];
		const file = new Blob([new Uint8Array(8)]);
		const attempts = new Map<string, number>();

		fetchMock.mockImplementation(async (input) => {
			const url = String(input);
			const count = (attempts.get(url) ?? 0) + 1;
			attempts.set(url, count);
			if (url.endsWith('/2') && count === 1) {
				return new Response(null, { status: 503 });
			}
			return new Response(null, { status: 200, headers: { ETag: `"etag-${url.slice(-1)}"` } });
		});

		const result = await uploadMultipart({
			file,
			urls,
			partSize: 4,
			mimeType: 'application/zip',
			retryBaseDelayMs: 0
		});

		expect(attempts.get('https://storage.example/part/2')).toBe(2);
		expect(result).toEqual([
			{ part_number: 1, e_tag: 'etag-1' },
			{ part_number: 2, e_tag: 'etag-2' }
		]);
	});

	it('does not retry non-retryable 403 part errors', async () => {
		const urls = ['https://storage.example/part/1'];
		const file = new Blob([new Uint8Array(4)]);
		let calls = 0;

		fetchMock.mockImplementation(async () => {
			calls += 1;
			return new Response(null, { status: 403 });
		});

		await expect(
			uploadMultipart({
				file,
				urls,
				partSize: 4,
				mimeType: 'application/zip',
				retryBaseDelayMs: 0
			})
		).rejects.toThrow('File part upload failed (403)');
		expect(calls).toBe(1);
	});
});
