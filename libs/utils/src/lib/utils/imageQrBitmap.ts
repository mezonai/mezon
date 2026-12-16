import type { IBankTransferOnMessage } from '../types';
import { parseVietQr } from './bankTransfer';
import { hasQrCode, scanQrCode } from './imageQrDetector';

export const IMAGE_QR_MAX_DECODE_EDGE = 1600;

export type ImageQrBitmapResult = {
	found: boolean;
	bk?: IBankTransferOnMessage;
};

type ImageQrContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

type NativeBarcodeDetector = {
	detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type NativeBarcodeDetectorConstructor = new (options?: { formats?: string[] }) => NativeBarcodeDetector;

function createImageQrContext(width: number, height: number): ImageQrContext | null {
	if (typeof OffscreenCanvas !== 'undefined') {
		return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	return canvas.getContext('2d', { willReadFrequently: true });
}

function extractBitmapLuma(bitmap: ImageBitmap): { luma: Uint8Array; width: number; height: number } | undefined {
	const scale = Math.min(1, IMAGE_QR_MAX_DECODE_EDGE / Math.max(bitmap.width, bitmap.height));
	const width = Math.max(1, Math.round(bitmap.width * scale));
	const height = Math.max(1, Math.round(bitmap.height * scale));
	const context = createImageQrContext(width, height);
	if (!context) return undefined;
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
	return { luma, width, height };
}

export function bitmapHasQrCode(bitmap: ImageBitmap): boolean {
	const extracted = extractBitmapLuma(bitmap);
	if (!extracted) return false;
	return hasQrCode(extracted.luma, extracted.width, extracted.height);
}

async function detectVietQrWithNativeBarcodeDetector(bitmap: ImageBitmap): Promise<IBankTransferOnMessage | undefined> {
	const Detector = (globalThis as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }).BarcodeDetector;
	if (!Detector) return undefined;
	try {
		const detector = new Detector({ formats: ['qr_code'] });
		const barcodes = await detector.detect(bitmap);
		for (const item of barcodes) {
			if (item.rawValue) {
				const parsed = parseVietQr(item.rawValue);
				if (parsed) return parsed;
			}
		}
	} catch {
		return undefined;
	}
	return undefined;
}

export async function scanBitmapForQrAndBank(bitmap: ImageBitmap): Promise<ImageQrBitmapResult> {
	const extracted = extractBitmapLuma(bitmap);
	if (!extracted) return { found: false };
	const qr = scanQrCode(extracted.luma, extracted.width, extracted.height);
	if (!qr.found) return { found: false };
	if (qr.payload) {
		const bk = parseVietQr(qr.payload);
		return bk ? { found: true, bk } : { found: true };
	}
	const nativeBk = await detectVietQrWithNativeBarcodeDetector(bitmap);
	return nativeBk ? { found: true, bk: nativeBk } : { found: true };
}
