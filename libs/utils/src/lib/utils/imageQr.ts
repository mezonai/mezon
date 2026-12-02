import type { ApiMessageAttachment } from 'mezon-js';
import { getPreSendSourceFile } from './file';
import { IMAGE_QR_MAX_DECODE_EDGE, bitmapHasQrCode } from './imageQrBitmap';

export const IMAGE_QR_CONTENT_VALUE = 'true';
export const IMAGE_QR_WAIT_MS = 2000;

const IMAGE_QR_MAX_FILE_BYTES = 25 * 1024 * 1024;

let imageQrWorkerFailed = false;

type ImageSize = { width: number; height: number };

export type ImageQrScan = { result: Promise<boolean>; cancel: () => void; hasFound: () => boolean };

export function withImageQrFlag<T extends object>(content: T): T & { is_qr: string } {
	return { ...content, is_qr: IMAGE_QR_CONTENT_VALUE };
}

export function hasImageQrFlag(content: unknown): boolean {
	let value = content;
	if (typeof value === 'string') {
		try {
			value = JSON.parse(value);
		} catch {
			return false;
		}
	}
	const flag = value && typeof value === 'object' ? (value as { is_qr?: unknown }).is_qr : undefined;
	return flag === IMAGE_QR_CONTENT_VALUE || flag === true;
}

function isImageQrCandidate(mime: string, filename = ''): boolean {
	const type = mime.toLowerCase();
	return type.startsWith('image/') && type !== 'image/gif' && !filename.toLowerCase().endsWith('.gif');
}

function canScanImageQr(): boolean {
	return typeof createImageBitmap !== 'undefined' && (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined');
}

async function imageQrSource(attachment: ApiMessageAttachment): Promise<Blob | undefined> {
	const file = getPreSendSourceFile(attachment);
	if (file) {
		return isImageQrCandidate(file.type || attachment.filetype || '', file.name) && file.size <= IMAGE_QR_MAX_FILE_BYTES ? file : undefined;
	}
	const url = attachment.url;
	if (!url?.startsWith('blob:') || !isImageQrCandidate(attachment.filetype || '', attachment.filename)) return undefined;
	if ((attachment.size ?? 0) > IMAGE_QR_MAX_FILE_BYTES) return undefined;
	const blob = await (await fetch(url)).blob();
	return blob.size <= IMAGE_QR_MAX_FILE_BYTES ? blob : undefined;
}

function imageSize(blob: Blob): Promise<ImageSize | undefined> {
	if (typeof Image === 'undefined') return Promise.resolve(undefined);
	return new Promise((resolve) => {
		const url = URL.createObjectURL(blob);
		const image = new Image();
		const finish = (size?: ImageSize) => {
			URL.revokeObjectURL(url);
			resolve(size);
		};
		image.onload = () =>
			finish(image.naturalWidth && image.naturalHeight ? { width: image.naturalWidth, height: image.naturalHeight } : undefined);
		image.onerror = () => finish(undefined);
		image.src = url;
	});
}

async function decodeImageQrBitmap(blob: Blob): Promise<ImageBitmap> {
	const size = await imageSize(blob);
	const scale = size ? Math.min(1, IMAGE_QR_MAX_DECODE_EDGE / Math.max(size.width, size.height)) : 1;
	if (!size || scale === 1) return createImageBitmap(blob);
	try {
		return await createImageBitmap(blob, {
			resizeWidth: Math.max(1, Math.round(size.width * scale)),
			resizeHeight: Math.max(1, Math.round(size.height * scale)),
			resizeQuality: 'high',
			imageOrientation: 'from-image'
		});
	} catch {
		return createImageBitmap(blob);
	}
}

function canUseImageQrWorker(): boolean {
	return !imageQrWorkerFailed && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

async function bitmapHasQrCodeInWorker(bitmap: ImageBitmap): Promise<boolean> {
	const { scanBitmapInImageQrWorker } = await import('./imageQrWorkerClient');
	return scanBitmapInImageQrWorker(bitmap);
}

function yieldToMainThread(): Promise<void> {
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(null);
	});
}

async function blobHasQrCodeOnMainThread(blob: Blob, signal: AbortSignal): Promise<boolean> {
	const bitmap = await decodeImageQrBitmap(blob);
	try {
		if (signal.aborted) return false;
		return bitmapHasQrCode(bitmap);
	} finally {
		bitmap.close();
	}
}

async function blobHasQrCode(blob: Blob, signal: AbortSignal): Promise<boolean> {
	if (canUseImageQrWorker()) {
		const bitmap = await decodeImageQrBitmap(blob);
		if (signal.aborted) {
			bitmap.close();
			return false;
		}
		const found = await bitmapHasQrCodeInWorker(bitmap).catch(() => undefined);
		bitmap.close();
		if (found !== undefined) return found;
		imageQrWorkerFailed = true;
	}
	return blobHasQrCodeOnMainThread(blob, signal);
}

async function attachmentsHaveQrCode(attachments: ApiMessageAttachment[], signal: AbortSignal): Promise<boolean> {
	for (const attachment of attachments) {
		if (signal.aborted) return false;
		const blob = await imageQrSource(attachment).catch(() => undefined);
		if (blob && !signal.aborted && (await blobHasQrCode(blob, signal).catch(() => false))) return true;
		await yieldToMainThread();
	}
	return false;
}

export function scanImageQr(attachments?: ApiMessageAttachment[]): ImageQrScan {
	if (!attachments?.length || !canScanImageQr()) return { result: Promise.resolve(false), cancel: () => undefined, hasFound: () => false };
	const controller = new AbortController();
	let found = false;
	const result = attachmentsHaveQrCode(attachments, controller.signal)
		.catch(() => false)
		.then((value) => {
			found = value;
			return value;
		});
	return { result, cancel: () => controller.abort(), hasFound: () => found };
}

export function waitForImageQr(scan: ImageQrScan | undefined, timeoutMs = IMAGE_QR_WAIT_MS): Promise<boolean> {
	if (!scan) return Promise.resolve(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<boolean>((resolve) => {
		timer = setTimeout(() => {
			scan.cancel();
			resolve(false);
		}, timeoutMs);
	});
	return Promise.race([scan.result, timeout]).finally(() => clearTimeout(timer));
}
