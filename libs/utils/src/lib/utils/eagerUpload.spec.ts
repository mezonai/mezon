import type { ApiMessageAttachment, ApiSession, Client } from 'mezon-js';
import type { PreSendMediaAttachment } from '../types';
import {
	EAGER_UPLOAD_CONCURRENCY,
	cancelAllEagerPreUploads,
	cancelEagerPreUpload,
	clearEagerPreUploadsForTest,
	consumeEagerPreUpload,
	startEagerPreUploads
} from './eagerUpload';
import * as presignUpload from './presignUpload';

jest.mock(
	'@mezon/transport',
	() => ({
		presignedUrlExpiry: jest.fn(() => Date.now() + 15 * 60 * 1000)
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ NotificationType: {} }));

const makeAttachment = (draftId: string): PreSendMediaAttachment => ({
	filename: 'photo.png',
	filetype: 'image/png',
	size: 4,
	url: 'blob:https://mezon.ai/photo',
	_draftUploadId: draftId,
	_sourceFile: new File([new Uint8Array(4)], 'photo.png', { type: 'image/png' })
});

describe('eagerUpload', () => {
	const client = {} as Client;
	const session = {} as ApiSession;

	beforeEach(() => {
		clearEagerPreUploadsForTest();
		jest.clearAllMocks();
	});

	it('starts, completes, and consumes an eager pre-upload once', async () => {
		const prepared = {
			filename: 'photo.png',
			filetype: 'image',
			size: 4,
			url: 'https://cdn.example/1_photo.png',
			uploadName: 'ch/1_photo.png',
			uploadPath: 'https://minio.example/ch/1_photo.png'
		};
		const genSpy = jest.spyOn(presignUpload, 'generatePathAttachments').mockResolvedValue([prepared]);
		const putSpy = jest.spyOn(presignUpload, 'putAttachmentFile').mockResolvedValue(true);

		startEagerPreUploads({
			client,
			session,
			channelId: '1001',
			attachments: [makeAttachment('d1') as unknown as ApiMessageAttachment]
		});
		await Promise.resolve();

		const entry = consumeEagerPreUpload('d1', '1001');
		expect(entry).toBeDefined();
		await expect(entry?.uploadPromise).resolves.toBe(true);
		expect(genSpy).toHaveBeenCalledTimes(1);
		expect(putSpy).toHaveBeenCalledTimes(1);
		expect(consumeEagerPreUpload('d1', '1001')).toBeUndefined();
	});

	it('skips deduped uploads without calling putAttachmentFile', async () => {
		jest.spyOn(presignUpload, 'generatePathAttachments').mockResolvedValue([
			{
				filename: 'photo.png',
				filetype: 'image',
				size: 4,
				url: 'https://cdn.example/1_photo.png',
				uploadName: 'ch/1_photo.png',
				deduped: true
			}
		]);
		const putSpy = jest.spyOn(presignUpload, 'putAttachmentFile').mockResolvedValue(true);

		startEagerPreUploads({
			client,
			session,
			channelId: '1001',
			attachments: [makeAttachment('d-dedup') as unknown as ApiMessageAttachment]
		});
		await Promise.resolve();

		const entry = consumeEagerPreUpload('d-dedup', '1001');
		await expect(entry?.uploadPromise).resolves.toBe(true);
		expect(putSpy).not.toHaveBeenCalled();
	});

	it('cancels individual and all eager uploads (including consumed running ones) and rejects mismatched channel or ingest mode', () => {
		const signals = new Map<string, AbortSignal | undefined>();
		jest.spyOn(presignUpload, 'generatePathAttachments').mockImplementation(async (_c, _s, atts) => {
			const id = (atts[0] as PreSendMediaAttachment)._draftUploadId!;
			return [
				{
					filename: `${id}.png`,
					filetype: 'image',
					size: 4,
					url: `https://cdn.example/${id}.png`,
					uploadName: `ch/${id}.png`,
					uploadPath: `https://minio.example/ch/${id}.png`
				}
			];
		});
		jest.spyOn(presignUpload, 'putAttachmentFile').mockImplementation(async (att, _f, _u, _p, _s, _fm, signal) => {
			const id = att.uploadName!.split('/').pop()!.split('.')[0];
			signals.set(id, signal);
			return new Promise(() => undefined);
		});

		startEagerPreUploads({
			client,
			session,
			channelId: '1001',
			attachments: [makeAttachment('d1'), makeAttachment('d2')] as unknown as ApiMessageAttachment[]
		});
		startEagerPreUploads({
			client,
			session,
			channelId: '1002',
			ingest: true,
			attachments: [makeAttachment('d3'), makeAttachment('d4')] as unknown as ApiMessageAttachment[]
		});
		startEagerPreUploads({
			client,
			session,
			channelId: 'CREATING_TOPIC',
			attachments: [makeAttachment('d-sentinel')] as unknown as ApiMessageAttachment[]
		});
		expect(consumeEagerPreUpload('d-sentinel', 'CREATING_TOPIC')).toBeUndefined();

		cancelEagerPreUpload('d1');
		expect(consumeEagerPreUpload('d1', '1001')).toBeUndefined();

		expect(consumeEagerPreUpload('d3', 'wrong-channel')).toBeUndefined();
		expect(consumeEagerPreUpload('d4', '1002', false)).toBeUndefined();

		const running = consumeEagerPreUpload('d2', '1001');
		cancelAllEagerPreUploads();
		expect(running?.controller.signal.aborted ?? true).toBe(true);
		expect(consumeEagerPreUpload('d2', '1001')).toBeUndefined();
	});

	it('aborts running (even consumed) and queued eager uploads on cancelAllEagerPreUploads', async () => {
		const startedIds: string[] = [];
		const signals = new Map<string, AbortSignal | undefined>();
		const finishPuts: Array<() => void> = [];
		jest.spyOn(presignUpload, 'generatePathAttachments').mockImplementation(async (_c, _s, atts) => {
			const id = (atts[0] as PreSendMediaAttachment)._draftUploadId!;
			startedIds.push(id);
			return [
				{
					filename: `${id}.mp4`,
					filetype: 'video',
					size: 100,
					url: `https://cdn.example/${id}.mp4`,
					uploadName: `ch/${id}.mp4`,
					uploadPath: `https://minio.example/ch/${id}.mp4`
				}
			];
		});
		jest.spyOn(presignUpload, 'putAttachmentFile').mockImplementation(async (att, _f, _u, _p, _s, _fm, signal) => {
			const id = att.uploadName!.split('/').pop()!.split('.')[0];
			signals.set(id, signal);
			return new Promise<boolean>((resolve) => {
				finishPuts.push(() => resolve(false));
			});
		});

		startEagerPreUploads({
			client,
			session,
			channelId: '1001',
			attachments: ['s1', 's2', 's3'].map(makeAttachment) as unknown as ApiMessageAttachment[]
		});
		await new Promise(setImmediate);
		expect(startedIds).toEqual(['s1', 's2']);

		// Consume s1 so it is removed from eagerUploads map while still running.
		const s1 = consumeEagerPreUpload('s1', '1001');
		expect(s1).toBeDefined();

		cancelAllEagerPreUploads();
		expect(signals.get('s1')?.aborted).toBe(true);
		expect(signals.get('s2')?.aborted).toBe(true);
		expect(consumeEagerPreUpload('s3', '1001')).toBeUndefined();

		while (finishPuts.length > 0) {
			finishPuts.shift()?.();
			await new Promise(setImmediate);
		}
		expect(startedIds).toEqual(['s1', 's2']);
	});

	it('queues eager uploads through EAGER_UPLOAD_CONCURRENCY, drops unstarted entries on consume, and replays/forwards progress', async () => {
		let active = 0;
		let maxActive = 0;
		const finishPuts: Array<() => void> = [];
		const progressCallbacks = new Map<string, (key: string, fraction: number) => void>();

		jest.spyOn(presignUpload, 'generatePathAttachments').mockImplementation(async (_c, _s, atts) => {
			const id = (atts[0] as PreSendMediaAttachment)._draftUploadId!;
			active += 1;
			maxActive = Math.max(maxActive, active);
			return [
				{
					filename: `${id}.mp4`,
					filetype: 'video',
					size: 100,
					url: `https://cdn.example/${id}.mp4`,
					uploadName: `ch/${id}.mp4`,
					uploadPath: `https://minio.example/ch/${id}.mp4`
				}
			];
		});
		jest.spyOn(presignUpload, 'putAttachmentFile').mockImplementation(
			async (att, _file, _url, onProgress) =>
				new Promise<boolean>((resolve) => {
					const key = att.uploadName!.split('/').pop()!.split('.')[0];
					if (onProgress) progressCallbacks.set(key, onProgress);
					finishPuts.push(() => {
						active -= 1;
						resolve(true);
					});
				})
		);

		startEagerPreUploads({
			client,
			session,
			channelId: '1001',
			attachments: ['q1', 'q2', 'q3', 'q4', 'q5'].map(makeAttachment) as unknown as ApiMessageAttachment[]
		});

		await new Promise(setImmediate);
		expect(maxActive).toBe(EAGER_UPLOAD_CONCURRENCY);
		expect(active).toBe(EAGER_UPLOAD_CONCURRENCY);

		// Progress emitted before subscribing is replayed, and live updates are forwarded.
		const received: Array<[string, number]> = [];
		const q1 = consumeEagerPreUpload('q1', '1001');
		expect(q1).toBeDefined();
		progressCallbacks.get('q1')?.('q1', 0.25);
		const unsub = q1!.subscribeProgress((k, f) => received.push([k, f]));
		expect(received).toEqual([['q1', 0.25]]);
		progressCallbacks.get('q1')?.('q1', 0.75);
		expect(received).toEqual([
			['q1', 0.25],
			['q1', 0.75]
		]);
		unsub();
		progressCallbacks.get('q1')?.('q1', 0.9);
		expect(received).toHaveLength(2);

		// Unstarted queued item is cancelled and returned as undefined so send does not block behind earlier files.
		expect(consumeEagerPreUpload('q5', '1001')).toBeUndefined();
		cancelEagerPreUpload('q4');

		// Completing active items drains only q3 (not cancelled q4/q5).
		while (finishPuts.length > 0) {
			finishPuts.shift()?.();
			await new Promise(setImmediate);
		}
		expect(maxActive).toBe(EAGER_UPLOAD_CONCURRENCY);
		expect(progressCallbacks.has('q3')).toBe(true);
		expect(progressCallbacks.has('q4')).toBe(false);
		expect(progressCallbacks.has('q5')).toBe(false);
	});
});
