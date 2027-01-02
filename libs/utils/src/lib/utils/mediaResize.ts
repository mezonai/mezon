import type { ApiMessageAttachment } from 'mezon-js';
import type { PreSendMediaAttachment } from '../types';
import { ETypeLinkMedia } from '../types';
import type { ResizedMedia } from './mediaResize.worker';
import type { MediaSize } from './mediaResizeLimits';
import { MEDIA_RESIZE_THRESHOLD, hasImageQualityChoice } from './mediaResizeLimits';

const RESIZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/bmp']);
const PNG_HEADER_SCAN_BYTES = 1024 * 1024;

async function isAnimatedPng(file: File): Promise<boolean> {
	if (file.type !== 'image/png') return false;
	const header = await file.slice(0, PNG_HEADER_SCAN_BYTES).text();
	const animationControl = header.indexOf('acTL');
	const imageData = header.indexOf('IDAT');
	return animationControl !== -1 && (imageData === -1 || animationControl < imageData);
}

const isResizableImage = async (file: File) =>
	file.size >= MEDIA_RESIZE_THRESHOLD && RESIZABLE_IMAGE_TYPES.has(file.type) && !(await isAnimatedPng(file));

const isResizableVideo = (file: File) =>
	file.size >= MEDIA_RESIZE_THRESHOLD && file.type.startsWith('video/') && !file.type.endsWith(ETypeLinkMedia.VIDEO_TS_FILE);

export const canChooseImageQuality = async (file: File, size: MediaSize): Promise<boolean> =>
	hasImageQualityChoice(size) && (await isResizableImage(file));

export async function canChooseVideoQuality(file: File): Promise<boolean> {
	if (!isResizableVideo(file)) return false;
	try {
		const { runInMediaResizeWorker } = await import('./mediaResizeWorkerClient');
		return (await runInMediaResizeWorker({ action: 'hasVideoQualityChoice', file })) === true;
	} catch {
		return false;
	}
}

let videoQueue: Promise<unknown> = Promise.resolve();

function resizeVideoInTurn(file: File, highQuality: boolean, onProgress: (progress: number) => void) {
	const resizing = videoQueue.then(async () => {
		const { runInMediaResizeWorker } = await import('./mediaResizeWorkerClient');
		return runInMediaResizeWorker({ action: 'resizeVideo', file, highQuality }, onProgress);
	});
	videoQueue = resizing.catch(() => undefined);
	return resizing;
}

async function resizeImage(file: File, highQuality: boolean) {
	const { runInMediaResizeWorker } = await import('./mediaResizeWorkerClient');
	return runInMediaResizeWorker({ action: 'resizeImage', file, highQuality });
}

async function resizeMediaAttachment(attachment: PreSendMediaAttachment, onProgress: (progress: number) => void): Promise<PreSendMediaAttachment> {
	const file = attachment._sourceFile;
	if (!file) return attachment;
	try {
		const isImage = await isResizableImage(file);
		if (!isImage && !isResizableVideo(file)) return attachment;
		const highQuality = Boolean(attachment._highQuality);
		const resized = (await (isImage ? resizeImage(file, highQuality) : resizeVideoInTurn(file, highQuality, onProgress))) as
			| ResizedMedia
			| undefined;
		if (!resized) return attachment;
		const { blob, width, height } = resized;
		const filename = `${(attachment.filename || file.name).replace(/\.[^.]*$/, '')}.${isImage ? 'jpg' : 'mp4'}`;
		return {
			...attachment,
			filename,
			filetype: blob.type,
			size: blob.size,
			width,
			height,
			_sourceFile: new File([blob], filename, { type: blob.type }),
			_draftUploadId: undefined
		};
	} catch {
		return attachment;
	}
}

export async function resizeMediaAttachments(
	attachments: ApiMessageAttachment[],
	onProgress?: (url: string, progress?: number) => void
): Promise<ApiMessageAttachment[]> {
	const resized: ApiMessageAttachment[] = [];
	for (const attachment of attachments) {
		const report = (progress?: number) => onProgress?.(attachment.url ?? '', progress);
		resized.push(await resizeMediaAttachment(attachment, report));
		report();
	}
	return resized.some((attachment, index) => attachment !== attachments[index]) ? resized : attachments;
}
