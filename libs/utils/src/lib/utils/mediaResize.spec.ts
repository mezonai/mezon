import { canChooseImageQuality, canChooseVideoQuality, resizeMediaAttachments } from './mediaResize';
import { runInMediaResizeWorker } from './mediaResizeWorkerClient';

jest.mock('../types', () => ({ ETypeLinkMedia: { VIDEO_TS_FILE: 'vnd.dlna.mpeg-tts' } }));
jest.mock('./mediaResizeWorkerClient', () => ({ runInMediaResizeWorker: jest.fn() }));

const fileOf = (name: string, type: string, size = 20 * 1024 * 1024, content = 'x') =>
	Object.defineProperty(new File([content], name, { type }), 'size', { value: size });
const attachmentOf = (file: File, extra = {}) => ({
	filename: file.name,
	filetype: file.type,
	size: file.size,
	width: 4000,
	height: 3000,
	url: 'blob:source',
	thumbnail: 'blob:poster',
	_sourceFile: file,
	...extra
});

beforeEach(() => jest.mocked(runInMediaResizeWorker).mockReset());

it.each([
	['photo.PNG', 'image/png', 'resizeImage', 'photo.jpg', 'image/jpeg'],
	['my.trip.mov', 'video/quicktime', 'resizeVideo', 'my.trip.mp4', 'video/mp4']
])('sends the resized bytes of %s with matching details', async (name, type, action, filename, filetype) => {
	const file = fileOf(name, type);
	const blob = new Blob(['resized'], { type: filetype });
	jest.mocked(runInMediaResizeWorker).mockResolvedValue({ blob, width: 1280, height: 960 });
	const [resized] = (await resizeMediaAttachments([attachmentOf(file, { _draftUploadId: 'original' })])) as ReturnType<typeof attachmentOf>[];
	expect(jest.mocked(runInMediaResizeWorker).mock.calls.map(([request]) => request)).toEqual([{ action, file, highQuality: false }]);
	expect(resized).toHaveProperty('_draftUploadId', undefined);
	expect(resized).toMatchObject({ filename, filetype, size: blob.size, width: 1280, height: 960, url: 'blob:source', thumbnail: 'blob:poster' });
	expect(resized._sourceFile).toMatchObject({ name: filename, type: filetype, size: blob.size });
	await expect(resized._sourceFile.text()).resolves.toBe('resized');
});

it('asks for high quality only for the attachment that was marked', async () => {
	const photo = fileOf('photo.jpg', 'image/jpeg');
	const clip = fileOf('clip.mp4', 'video/mp4');
	await resizeMediaAttachments([attachmentOf(photo), attachmentOf(clip, { _highQuality: true })]);
	expect(jest.mocked(runInMediaResizeWorker).mock.calls.map(([request]) => request)).toEqual([
		{ action: 'resizeImage', file: photo, highQuality: false },
		{ action: 'resizeVideo', file: clip, highQuality: true }
	]);
});

it('reports how far a video is and clears it once the video is done', async () => {
	jest.mocked(runInMediaResizeWorker).mockImplementation(async (_request, onProgress) => {
		onProgress?.(0.25);
		onProgress?.(0.5);
		return undefined;
	});
	const reports: unknown[] = [];
	await resizeMediaAttachments([attachmentOf(fileOf('clip.mp4', 'video/mp4'), { url: 'blob:clip' })], (...report) => reports.push(report));
	expect(reports).toEqual([
		['blob:clip', 0.25],
		['blob:clip', 0.5],
		['blob:clip', undefined]
	]);
});

it.each([
	['a small photo', fileOf('small.jpg', 'image/jpeg', 10 * 1024 * 1024 - 1)],
	['a small video', fileOf('small.mp4', 'video/mp4', 10 * 1024 * 1024 - 1)],
	['a gif', fileOf('loop.gif', 'image/gif')],
	['a webp', fileOf('loop.webp', 'image/webp')],
	['an animated png', fileOf('loop.png', 'image/png', undefined, 'PNG IHDR acTL fcTL IDAT')],
	['an svg', fileOf('logo.svg', 'image/svg+xml')],
	['a TypeScript file', fileOf('index.ts', 'video/vnd.dlna.mpeg-tts')],
	['an archive', fileOf('backup.zip', 'application/zip')]
])('sends %s untouched', async (_name, file) => {
	const attachments = [attachmentOf(file)];
	await expect(resizeMediaAttachments(attachments)).resolves.toBe(attachments);
	expect(runInMediaResizeWorker).not.toHaveBeenCalled();
});

it('falls back to the original when resizing fails or is not worth it', async () => {
	const attachments = [
		attachmentOf(fileOf('clip.mp4', 'video/mp4')),
		attachmentOf(fileOf('photo.jpg', 'image/jpeg')),
		{ url: 'https://cdn.example/a.png' }
	];
	jest.mocked(runInMediaResizeWorker).mockRejectedValueOnce(new Error('no encoder')).mockResolvedValueOnce(undefined);
	await expect(resizeMediaAttachments(attachments)).resolves.toBe(attachments);
});

it('offers the quality choice only for media that would be resized', async () => {
	const size = { width: 4000, height: 3000 };
	await expect(canChooseImageQuality(fileOf('photo.jpg', 'image/jpeg'), size)).resolves.toBe(true);
	await expect(canChooseImageQuality(fileOf('small.jpg', 'image/jpeg', 1024), size)).resolves.toBe(false);
	await expect(canChooseImageQuality(fileOf('loop.png', 'image/png', undefined, 'acTL IDAT'), size)).resolves.toBe(false);
	await expect(canChooseImageQuality(fileOf('loop.gif', 'image/gif'), size)).resolves.toBe(false);

	await expect(canChooseVideoQuality(fileOf('small.mp4', 'video/mp4', 1024))).resolves.toBe(false);
	expect(runInMediaResizeWorker).not.toHaveBeenCalled();
	jest.mocked(runInMediaResizeWorker).mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('unreadable'));
	await expect(canChooseVideoQuality(fileOf('clip.mp4', 'video/mp4'))).resolves.toBe(true);
	await expect(canChooseVideoQuality(fileOf('broken.mp4', 'video/mp4'))).resolves.toBe(false);
});

it('converts one video at a time without holding up photos, even after a failure', async () => {
	const finish: ((error: Error) => void)[] = [];
	const started: string[] = [];
	jest.mocked(runInMediaResizeWorker).mockImplementation((request) => {
		started.push(request.file.name);
		return request.action === 'resizeVideo' ? new Promise((_, reject) => finish.push(reject)) : Promise.resolve(undefined);
	});
	const first = resizeMediaAttachments([attachmentOf(fileOf('first.mp4', 'video/mp4'))]);
	const second = resizeMediaAttachments([attachmentOf(fileOf('second.mp4', 'video/mp4'))]);
	await resizeMediaAttachments([attachmentOf(fileOf('photo.jpg', 'image/jpeg'))]);
	expect([...started].sort()).toEqual(['first.mp4', 'photo.jpg']);
	finish[0](new Error('stalled'));
	await first;
	await new Promise(setImmediate);
	expect(started).toContain('second.mp4');
	finish[1](new Error('stalled'));
	await second;
});
