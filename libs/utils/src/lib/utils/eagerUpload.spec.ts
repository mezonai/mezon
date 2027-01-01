import type { ApiMessageAttachment, ApiSession, Client } from 'mezon-js';
import type { PreSendMediaAttachment } from '../types';
import {
	cancelChannelEagerPreUploads,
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

		const entry = consumeEagerPreUpload('d-dedup', '1001');
		await expect(entry?.uploadPromise).resolves.toBe(true);
		expect(putSpy).not.toHaveBeenCalled();
	});

	it('cancels individual and per-channel eager uploads and rejects mismatched channel or ingest mode', () => {
		jest.spyOn(presignUpload, 'generatePathAttachments').mockImplementation(() => new Promise(() => undefined));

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

		cancelChannelEagerPreUploads('1001');
		expect(consumeEagerPreUpload('d2', '1001')).toBeUndefined();

		expect(consumeEagerPreUpload('d3', 'wrong-channel')).toBeUndefined();
		expect(consumeEagerPreUpload('d4', '1002', false)).toBeUndefined();
	});
});
