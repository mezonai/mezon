/** @jest-environment jsdom */
import { TextEncoder } from 'node:util';
import { IMAGE_COMPRESS_MAX_WIDTH, compressImageForUpload, isAnimatedPng } from './file';

function pngChunk(type: string, data: Uint8Array): Uint8Array {
	const out = new Uint8Array(12 + data.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, data.length, false);
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8);
	return out;
}

function buildPng(chunks: Uint8Array[]): File {
	const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const total = sig.length + chunks.reduce((sum, c) => sum + c.length, 0);
	const out = new Uint8Array(total);
	out.set(sig, 0);
	let offset = sig.length;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	const file = new File([out], 'shot.png', { type: 'image/png' });
	if (typeof file.arrayBuffer !== 'function') {
		Object.defineProperty(file, 'arrayBuffer', { value: async () => out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) });
		Object.defineProperty(file, 'slice', {
			value: (start = 0, end = out.byteLength) => {
				const sub = out.subarray(start, end);
				return {
					size: sub.byteLength,
					arrayBuffer: async () => sub.buffer.slice(sub.byteOffset, sub.byteOffset + sub.byteLength)
				};
			}
		});
	}
	return file;
}

describe('image upload compression guards', () => {
	const originalCreateElement = document.createElement.bind(document);
	let lastCanvas: { width: number; height: number } | undefined;

	beforeEach(() => {
		lastCanvas = undefined;
		jest.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
			if (tagName.toLowerCase() === 'canvas') {
				const canvas = {
					width: 0,
					height: 0,
					getContext: () => ({ drawImage: jest.fn() }),
					toBlob: (cb: (b: Blob | null) => void) => {
						lastCanvas = { width: canvas.width, height: canvas.height };
						cb(new Blob([new Uint8Array(16)], { type: 'image/webp' }));
					}
				};
				return canvas as unknown as HTMLCanvasElement;
			}
			return originalCreateElement(tagName);
		});
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('detects acTL before IDAT and ignores acTL bytes inside IDAT', async () => {
		const ihdr = pngChunk('IHDR', new Uint8Array(13));
		const actl = pngChunk('acTL', new Uint8Array(8));
		const idatWithActlBytes = pngChunk('IDAT', new TextEncoder().encode('acTL-payload-bytes'));
		const iend = pngChunk('IEND', new Uint8Array(0));

		const apng = buildPng([ihdr, actl, idatWithActlBytes, iend]);
		const staticPng = buildPng([ihdr, idatWithActlBytes, iend]);

		await expect(isAnimatedPng(apng)).resolves.toBe(true);
		await expect(isAnimatedPng(staticPng)).resolves.toBe(false);
		await expect(compressImageForUpload({ width: 1200, height: 800 } as HTMLImageElement, apng)).resolves.toBeUndefined();
	});

	it('limits compression by width so tall screenshots keep readable width while wide images scale to max width', async () => {
		const bigStatic = new File([new Uint8Array(300 * 1024)], 'tall.png', { type: 'image/png' });

		const tall = await compressImageForUpload({ width: 1080, height: 12000 } as HTMLImageElement, bigStatic);
		expect(tall).toMatchObject({ width: 1080, height: 12000 });
		expect(lastCanvas).toEqual({ width: 1080, height: 12000 });

		const wide = await compressImageForUpload({ width: 4000, height: 2000 } as HTMLImageElement, bigStatic);
		expect(wide).toMatchObject({ width: IMAGE_COMPRESS_MAX_WIDTH, height: 1280 });
		expect(lastCanvas).toEqual({ width: IMAGE_COMPRESS_MAX_WIDTH, height: 1280 });
	});
});
