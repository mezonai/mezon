import { isFileIngestStored, uploadFileToPath, uploadMultipart, uploadToFileIngest } from '@mezon/transport';
import type { ApiSession, Client } from 'mezon-js';
import {
	clearFinishedPresignKeysForTest,
	generatePathAttachments,
	getPresignIngestKeys,
	getStoredIngestKeys,
	isPresignKeyUploaded,
	putAttachmentFile
} from './presignUpload';

jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../transport/src/lib/ingest'),
		getCdnFileUrl: jest.requireActual('../../../../transport/src/lib/minio').getCdnFileUrl,
		uploadFileToPath: jest.fn(async () => new Response(null, { status: 200 })),
		uploadMultipart: jest.fn(async () => [{ part_number: 1, e_tag: 'etag' }]),
		uploadToFileIngest: jest.fn(async () => undefined),
		isFileIngestStored: jest.fn(async () => false)
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ NotificationType: {} }));

const MiB = 1024 * 1024;
const QUERY = 'X-Amz-Date=20261031T120000Z&X-Amz-Expires=900&X-Amz-SignedHeaders=host&X-Amz-Signature=0123abcd';
const presigned = (name: string, host = 'cdn-api-dev.nccsoft.vn') => `https://${host}/dev-mezon/0000000000031031/${name}?${QUERY}`;
const prepared = (filename: string, filetype: string, size: number, ingest = false) => {
	const uploadName = `0000000000031031/1846031000000002001_${filename}`;
	return {
		filename,
		filetype,
		size,
		url: `https://cdn-dev.nccsoft.vn/${uploadName}`,
		uploadName,
		uploadPath: presigned(filename),
		ingestUrl: ingest ? `https://streaming.nccsoft.vn/dev-mezon/0000000000031031/${filename}?${QUERY}` : undefined
	};
};

const prepare = async (attachments: { filename: string; filetype: string; size: number }[], ingest?: boolean, host?: string, type_cdn = 1) => {
	const client = {
		uploadAttachmentFile: jest.fn(async (_session: ApiSession, request: { filename: string }) => ({
			filename: `0000000000031031/1846031000000002001_${request.filename}`,
			url: presigned(request.filename, host),
			type_cdn
		}))
	};
	const result = await generatePathAttachments(
		client as unknown as Client,
		{} as ApiSession,
		attachments.map((attachment) => ({ ...attachment, url: 'blob:https://mezon.ai/1' })),
		'channel',
		ingest
	);
	const requests = client.uploadAttachmentFile.mock.calls.map(([, request]) => request as { transcode_hls?: boolean });
	return { result, requests };
};

beforeEach(() => {
	process.env.NX_CHAT_APP_FILE_INGEST = 'cdn-api-dev.nccsoft.vn=https://streaming.nccsoft.vn';
	process.env.NX_MEZON_CDN_URL = 'https://cdn-dev.nccsoft.vn';
	jest.clearAllMocks();
});

afterEach(() => {
	delete process.env.NX_CHAT_APP_FILE_INGEST;
	delete process.env.NX_MEZON_CDN_URL;
	delete process.env.NX_US_CDN_URL;
});

describe('generatePathAttachments', () => {
	const clip = { filename: 'clip.mp4', filetype: 'video/mp4', size: 20 * MiB };

	it('prepares a video for the ingest, without a transcode, when the send asks for the ingest', async () => {
		const { result, requests } = await prepare([clip], true);
		expect(requests[0].transcode_hls).toBe(false);
		expect(result[0].ingestUrl).toBe(`https://streaming.nccsoft.vn/dev-mezon/0000000000031031/clip.mp4?${QUERY}`);
	});

	it('asks for the transcode as before, with no ingest, when the send does not ask for the ingest', async () => {
		const { result, requests } = await prepare([clip]);
		expect(requests[0].transcode_hls).toBe(true);
		expect(result[0].ingestUrl).toBeUndefined();
	});

	it('asks for the transcode as before when the feature is off or the video is too large for the ingest', async () => {
		process.env.NX_CHAT_APP_FILE_INGEST = '';
		expect((await prepare([clip], true)).requests[0].transcode_hls).toBe(true);
		process.env.NX_CHAT_APP_FILE_INGEST = 'cdn-api-dev.nccsoft.vn=https://streaming.nccsoft.vn';
		expect((await prepare([{ ...clip, size: 1024 * MiB + 1 }], true)).requests[0].transcode_hls).toBe(true);
	});

	const withPoster = {
		...clip,
		thumbnail: 'blob:https://mezon.ai/poster',
		_thumbnailBlob: new Blob([new Uint8Array(4)], { type: 'image/jpeg' })
	};

	it('sends the uploaded poster url, and never the local blob poster when its upload fails', async () => {
		const uploaded = (await prepare([withPoster])).result[0].thumbnail;
		expect(uploaded).toMatch(/^https:\/\/cdn-dev\.nccsoft\.vn\/0000000000031031\/1846031000000002001_\d+_thumbnail\.jpg$/);

		jest.mocked(uploadFileToPath).mockResolvedValueOnce(false);
		expect((await prepare([withPoster])).result[0].thumbnail).toBeUndefined();
	});

	it('puts the video and its poster on the US CDN for type 3 and refuses the send when that CDN is unconfigured', async () => {
		process.env.NX_US_CDN_URL = 'https://us-cdn.example';
		const { result } = await prepare([withPoster], true, 'account.r2.cloudflarestorage.com', 3);
		expect(result[0].url).toBe('https://us-cdn.example/0000000000031031/1846031000000002001_clip.mp4');
		expect(result[0].thumbnail).toMatch(/^https:\/\/us-cdn\.example\/0000000000031031\/1846031000000002001_\d+_thumbnail\.jpg$/);

		const logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		process.env.NX_US_CDN_URL = '';
		await expect(prepare([clip], true, undefined, 3)).rejects.toThrow('CDN URL is not configured');
		logged.mockRestore();
	});

	it('still prepares the video, without a poster, when the poster presign is refused', async () => {
		const client = {
			uploadAttachmentFile: jest.fn(async (_session: ApiSession, request: { filename: string }) => {
				if (request.filename.includes('_thumbnail')) throw new Error('presign refused');
				return { filename: `0000000000031031/1846031000000002001_${request.filename}`, url: presigned(request.filename), type_cdn: 1 };
			})
		};

		const [video] = await generatePathAttachments(
			client as unknown as Client,
			{} as ApiSession,
			[{ ...withPoster, url: 'blob:https://mezon.ai/1' }],
			'channel'
		);

		expect(video.uploadPath).toBe(presigned('clip.mp4'));
		expect(video.thumbnail).toBeUndefined();
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});
	it('keeps TypeScript files as doc even with Windows mpeg-tts MIME and routes m2ts/mts videos to ingest', async () => {
		const { result, requests } = await prepare(
			[
				{ filename: 'example.ts', filetype: 'video/vnd.dlna.mpeg-tts', size: 1024 },
				{ filename: 'clip.m2ts', filetype: 'video/vnd.dlna.mpeg-tts', size: 20 * MiB },
				{ filename: 'clip.mts', filetype: '', size: 20 * MiB }
			],
			true
		);

		expect(result[0].filetype).toBe('doc');
		expect(result[0].ingestUrl).toBeUndefined();
		expect(requests[0].transcode_hls).toBe(false);

		expect(result[1].filetype).toBe('video');
		expect(result[1].ingestUrl).toBe(`https://streaming.nccsoft.vn/dev-mezon/0000000000031031/clip.m2ts?${QUERY}`);
		expect(requests[1].transcode_hls).toBe(false);

		expect(result[2].filetype).toBe('video');
		expect(result[2].ingestUrl).toBe(`https://streaming.nccsoft.vn/dev-mezon/0000000000031031/clip.mts?${QUERY}`);
		expect(requests[2].transcode_hls).toBe(false);
	});
});

describe('the presign_ingest marker', () => {
	it('names the videos prepared for the ingest, with the key form of presign_finish', async () => {
		const { result } = await prepare(
			[
				{ filename: 'clip.mp4', filetype: 'video/mp4', size: 20 * MiB },
				{ filename: 'IMG_0001.MOV', filetype: 'application/octet-stream', size: 5 },
				{ filename: 'photo.png', filetype: 'image/png', size: 5 },
				{ filename: 'huge.mp4', filetype: 'video/mp4', size: 1024 * MiB + 1 },
				{ filename: 'empty.mp4', filetype: 'video/mp4', size: 0 }
			],
			true
		);
		expect(getPresignIngestKeys(result)).toEqual(['1846031000000002001_clip', '1846031000000002001_IMG_0001']);
	});

	it('is empty when the send does not ask for the ingest, for another host, and while the feature is off', async () => {
		const clip = { filename: 'clip.mp4', filetype: 'video/mp4', size: 20 * MiB };
		expect(getPresignIngestKeys((await prepare([clip])).result)).toEqual([]);
		expect(getPresignIngestKeys((await prepare([clip], true, 'bucket.r2.cloudflarestorage.com')).result)).toEqual([]);
		process.env.NX_CHAT_APP_FILE_INGEST = '';
		expect(getPresignIngestKeys((await prepare([clip], true)).result)).toEqual([]);
		expect(getPresignIngestKeys(undefined)).toEqual([]);
	});
});

describe('getStoredIngestKeys', () => {
	it('asks the ingest only about ingest uploads, and keeps the keys of those it stored', async () => {
		const stored = prepared('clip.mp4', 'video', 4, true);
		const finishing = prepared('IMG_0001.mov', 'video', 4, true);
		jest.mocked(isFileIngestStored).mockImplementation(async (url) => url === stored.ingestUrl);

		await expect(getStoredIngestKeys([stored, prepared('photo.png', 'image', 4), finishing])).resolves.toEqual(['1846031000000002001_clip']);
		expect(jest.mocked(isFileIngestStored).mock.calls).toEqual([[stored.ingestUrl], [finishing.ingestUrl]]);
		await expect(getStoredIngestKeys(undefined)).resolves.toEqual([]);
	});
});

describe('putAttachmentFile', () => {
	const file = new Blob([new Uint8Array(4)]);

	beforeEach(() => {
		clearFinishedPresignKeysForTest();
	});

	it('sends a video prepared for the ingest through it, reporting its progress under its key and when it is sent', async () => {
		const attachment = prepared('clip.mp4', 'video', 4, true);
		const onProgress = jest.fn();
		const onSent = jest.fn();
		jest.mocked(uploadToFileIngest).mockImplementation(async (_file, _presigned, _ingest, report, sent) => {
			report?.(0.5);
			report?.(1);
			sent?.();
		});

		await expect(putAttachmentFile(attachment, file, attachment.uploadPath, onProgress, onSent)).resolves.toBe(true);

		expect(uploadToFileIngest).toHaveBeenCalledWith(file, attachment.uploadPath, attachment.ingestUrl, expect.any(Function), onSent, undefined);
		expect(onProgress.mock.calls).toEqual([
			['1846031000000002001_clip', 0.5],
			['1846031000000002001_clip', 1]
		]);
		expect(onSent).toHaveBeenCalledTimes(1);
		expect(uploadFileToPath).not.toHaveBeenCalled();
	});

	it('PUTs straight to the presigned URL whatever was not prepared for the ingest, videos included', async () => {
		const photo = prepared('photo.png', 'image', 4);
		await expect(putAttachmentFile(photo, file, photo.uploadPath)).resolves.toBe(true);
		expect(uploadFileToPath).toHaveBeenLastCalledWith(photo.uploadPath, file, 4, undefined, undefined);

		const video = prepared('clip.mp4', 'video', 4);
		await putAttachmentFile(video, file, video.uploadPath);
		expect(uploadFileToPath).toHaveBeenLastCalledWith(video.uploadPath, file, 4, undefined, undefined);
		expect(uploadToFileIngest).not.toHaveBeenCalled();
	});

	it('reports a failed direct PUT as false and lets an ingest failure through', async () => {
		const photo = prepared('photo.png', 'image', 4);
		jest.mocked(uploadFileToPath).mockResolvedValueOnce(false);
		await expect(putAttachmentFile(photo, file, photo.uploadPath)).resolves.toBe(false);

		const video = prepared('clip.mp4', 'video', 4, true);
		jest.mocked(uploadToFileIngest).mockRejectedValueOnce(new Error('The file ingest answered 409'));
		await expect(putAttachmentFile(video, file, video.uploadPath)).rejects.toThrow('409');
	});

	it('remembers completed multipart keys and skips re-uploading parts on retry', async () => {
		clearFinishedPresignKeysForTest();
		jest.mocked(uploadMultipart).mockClear();
		const finishMultipart = jest.fn(async () => undefined);
		const multipartAttachment = {
			...prepared('archive.zip', 'application/zip', 10 * MiB),
			uploadPath: undefined,
			multipart: {
				uploadId: 'up-1',
				urls: ['https://storage.example/part/1'],
				partSize: 10 * MiB,
				filename: '0000000000031031/1846031000000002001_archive.zip',
				mimeType: 'application/zip'
			}
		};

		await expect(putAttachmentFile(multipartAttachment, file, '', undefined, undefined, finishMultipart)).resolves.toBe(true);
		expect(uploadMultipart).toHaveBeenCalledTimes(1);
		expect(finishMultipart).toHaveBeenCalledTimes(1);
		expect(isPresignKeyUploaded('1846031000000002001_archive')).toBe(true);

		const onProgress = jest.fn();
		const onSent = jest.fn();
		await expect(putAttachmentFile(multipartAttachment, file, '', onProgress, onSent, finishMultipart)).resolves.toBe(true);
		expect(uploadMultipart).toHaveBeenCalledTimes(1);
		expect(finishMultipart).toHaveBeenCalledTimes(1);
		expect(onProgress).toHaveBeenCalledWith('1846031000000002001_archive', 1);
		expect(onSent).toHaveBeenCalledTimes(1);
		clearFinishedPresignKeysForTest();
	});
});

describe('generatePathAttachments batch sha256 dedup', () => {
	const originalCrypto = globalThis.crypto;

	afterEach(() => {
		Object.defineProperty(globalThis, 'crypto', { value: originalCrypto, configurable: true });
	});

	it('sends sha256 for non-HLS items, skips hashing for HLS items, and gates deduped on sent sha256', async () => {
		const digestBytes = new Uint8Array(32).fill(0xab);
		const expectedHash = 'ab'.repeat(32);
		const digest = jest.fn(async () => digestBytes.buffer);
		Object.defineProperty(globalThis, 'crypto', { value: { subtle: { digest } }, configurable: true });

		const makeSource = (size: number) => ({ size, arrayBuffer: jest.fn(async () => new ArrayBuffer(size)) }) as unknown as Blob;
		const hlsSource = makeSource(1024);

		const client = {
			uploadBatchAttachmentFile: jest.fn(async () => ({
				uploaded_files: [
					{ filename: '0001/hit.png', url: '', type_cdn: 1 },
					{ filename: '0001/miss.png', url: presigned('miss.png'), type_cdn: 1 },
					{ filename: '0001/unhashed-empty.png', url: '', type_cdn: 1 },
					{ filename: '0001/hls.mp4', url: presigned('hls.mp4'), type_cdn: 1 }
				]
			})),
			uploadAttachmentFile: jest.fn()
		};

		const result = await generatePathAttachments(
			client as unknown as Client,
			{} as ApiSession,
			[
				{ filename: 'hit.png', filetype: 'image/png', size: 100, url: 'blob:1', _sourceFile: makeSource(100) },
				{ filename: 'miss.png', filetype: 'image/png', size: 100, url: 'blob:2', _sourceFile: makeSource(100) },
				{ filename: 'unhashed.png', filetype: 'image/png', size: 100, url: 'blob:3' },
				{ filename: 'hls.mp4', filetype: 'video/mp4', size: 1024, url: 'blob:4', _sourceFile: hlsSource }
			] as Parameters<typeof generatePathAttachments>[2],
			'channel'
		);

		expect(client.uploadBatchAttachmentFile).toHaveBeenCalledTimes(1);
		const req = client.uploadBatchAttachmentFile.mock.calls[0][1] as {
			upload_files: Array<{ sha256?: string; transcode_hls?: boolean }>;
		};
		expect(req.upload_files[0].sha256).toBe(expectedHash);
		expect(req.upload_files[1].sha256).toBe(expectedHash);
		expect(req.upload_files[2].sha256).toBeUndefined();
		expect(req.upload_files[3].transcode_hls).toBe(true);
		expect(req.upload_files[3].sha256).toBeUndefined();
		expect(hlsSource.arrayBuffer).not.toHaveBeenCalled();

		expect(result[0].deduped).toBe(true);
		expect(result[0].uploadPath).toBeUndefined();
		expect(result[1].deduped).toBe(false);
		expect(result[1].uploadPath).toBe(presigned('miss.png'));
		expect(result[2].deduped).toBe(false);
		expect(result[3].deduped).toBe(false);
	});
});
