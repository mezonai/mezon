import { hasQrCode } from './imageQrDetector';

export const IMAGE_QR_MAX_DECODE_EDGE = 1600;

type ImageQrContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createImageQrContext(width: number, height: number): ImageQrContext | null {
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas.getContext('2d', { willReadFrequently: true });
}

export function bitmapHasQrCode(bitmap: ImageBitmap): boolean {
	const scale = Math.min(1, IMAGE_QR_MAX_DECODE_EDGE / Math.max(bitmap.width, bitmap.height));
	const width = Math.max(1, Math.round(bitmap.width * scale));
	const height = Math.max(1, Math.round(bitmap.height * scale));
	const context = createImageQrContext(width, height);
	if (!context) return false;
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = 'high';
	context.fillStyle = '#ffffff';
	context.fillRect(0, 0, width, height);
	context.drawImage(bitmap, 0, 0, width, height);
	const rgba = context.getImageData(0, 0, width, height).data;
	const luma = new Uint8Array(width * height);
	for (let index = 0, offset = 0; index < luma.length; index++, offset += 4) {
		luma[index] = (rgba[offset] * 77 + rgba[offset + 1] * 150 + rgba[offset + 2] * 29) >> 8;
	}
	return hasQrCode(luma, width, height);
}
