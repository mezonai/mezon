import type { ApiMessageAttachment } from 'mezon-js';
import { getWebUploadedAttachments } from './index';
import { putAttachmentFile } from './presignUpload';

jest.mock('@mezon/transport', () => ({ CustomFile: class {} }), { virtual: true });
jest.mock('mezon-js', () => ({ NotificationType: {}, ChannelStreamMode: {}, ChannelType: {} }));
jest.mock('./windowEnvironment', () => ({}));
jest.mock('./windowSize', () => ({}));
jest.mock('../e2ee/e2ee', () => ({}));
jest.mock('../helper/mediaDimensions', () => ({}));
jest.mock('../hooks/useBackgroundMode', () => ({}));
jest.mock('./presignUpload', () => ({ ...jest.requireActual('./presignUpload'), putAttachmentFile: jest.fn() }));

const attachment = (filename: string, filetype: string) =>
	({
		filename,
		filetype,
		url: `blob:https://mezon.ai/${filename}`,
		uploadName: `0000000000031031/1846031000000002001_${filename}`,
		uploadPath: `https://cdn-api-dev.nccsoft.vn/dev-mezon/0000000000031031/${filename}?X-Amz-Signature=0123abcd`,
		_sourceFile: new Blob([new Uint8Array(4)])
	}) as unknown as ApiMessageAttachment;

it('frees the upload worker once an ingest video is sent, so later uploads do not wait for it to be stored', async () => {
	let store = () => undefined as void;
	const stored = new Promise<void>((resolve) => (store = resolve));
	const started: string[] = [];
	jest.mocked(putAttachmentFile).mockImplementation(async (prepared, _file, _presignedUrl, _onProgress, onSent) => {
		started.push(prepared.filename as string);
		if (prepared.filetype === 'image') return true;
		onSent?.();
		await stored;
		return true;
	});

	const videos = ['1.mp4', '2.mp4', '3.mp4', '4.mp4'].map((name) => attachment(name, 'video'));
	const upload = getWebUploadedAttachments({ attachments: [...videos, attachment('photo.png', 'image')] });
	await new Promise(setImmediate);

	expect(started).toEqual(['1.mp4', '2.mp4', '3.mp4', '4.mp4', 'photo.png']);
	store();
	await expect(upload).resolves.toEqual([
		'1846031000000002001_1',
		'1846031000000002001_2',
		'1846031000000002001_3',
		'1846031000000002001_4',
		'1846031000000002001_photo'
	]);
});

it('rejects immediately when an attachment fails, calls onAttachmentFailed, and lets siblings finish', async () => {
	const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
	let finishFirst = () => undefined as void;
	const firstDone = new Promise<void>((resolve) => (finishFirst = resolve));
	const uploadedKeys: string[] = [];
	const failedKeys: string[] = [];

	jest.mocked(putAttachmentFile).mockImplementation(async (prepared) => {
		if (prepared.filename === 'first.zip') {
			await firstDone;
			return true;
		}
		throw new Error('second failed');
	});

	const upload = getWebUploadedAttachments({
		attachments: [attachment('first.zip', 'application/zip'), attachment('second.zip', 'application/zip')],
		onAttachmentUploaded: (key) => {
			uploadedKeys.push(key);
		},
		onAttachmentFailed: (key) => {
			failedKeys.push(key);
		}
	});

	await expect(upload).rejects.toThrow('second failed');
	expect(failedKeys).toEqual(['1846031000000002001_second']);
	expect(uploadedKeys).toEqual([]);

	finishFirst();
	await new Promise(setImmediate);
	expect(uploadedKeys).toEqual(['1846031000000002001_first']);
	errorSpy.mockRestore();
});

it('invokes onAttachmentFailed for a slow sibling that also fails after an earlier rejection', async () => {
	const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
	let failFirst = (_error: Error) => undefined as void;
	const firstDone = new Promise<boolean>((_resolve, reject) => {
		failFirst = reject;
	});
	const failedKeys: string[] = [];

	jest.mocked(putAttachmentFile).mockImplementation(async (prepared) => {
		if (prepared.filename === 'first.zip') {
			return firstDone;
		}
		throw new Error('second failed');
	});

	const upload = getWebUploadedAttachments({
		attachments: [attachment('first.zip', 'application/zip'), attachment('second.zip', 'application/zip')],
		onAttachmentFailed: (key) => {
			failedKeys.push(key);
		}
	});

	await expect(upload).rejects.toThrow('second failed');
	expect(failedKeys).toEqual(['1846031000000002001_second']);

	failFirst(new Error('first failed'));
	await new Promise(setImmediate);
	expect(failedKeys).toEqual(['1846031000000002001_second', '1846031000000002001_first']);
	errorSpy.mockRestore();
});
