import { captureVideoPosterFromUrl } from '../helper/videoPoster';
import { readAudioDuration } from './audio';
import {
	IMAGE_COMPRESS_MAX_WIDTH,
	compressImageForUpload,
	createLocalPreviewUrl,
	forgetLocalPreview,
	isAnimatedPng,
	processFile,
	revokePreSendAttachmentUrls
} from './file';

jest.mock('../constant', () => ({ MAX_FILE_ATTACHMENTS: 10 }));
jest.mock('../helper/videoPoster', () => ({ captureVideoPosterFromUrl: jest.fn() }));
jest.mock('./audio', () => ({ readAudioDuration: jest.fn() }));

it('creates a video poster URL independent of composer cleanup without retaining the video file', () => {
	const poster = new Blob(['poster'], { type: 'image/png' });
	const video = new Blob(['video'], { type: 'video/mp4' });
	const createUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:message-poster');
	const revokeUrl = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
	const attachment = {
		filename: 'video.mp4',
		filetype: 'video',
		url: 'blob:composer-video',
		thumbnail: 'blob:composer-poster',
		_sourceFile: video as File,
		_thumbnailBlob: poster
	};
	try {
		expect(createLocalPreviewUrl(attachment)).toBe('blob:message-poster');
		expect(createUrl).toHaveBeenCalledWith(poster);
		revokePreSendAttachmentUrls(attachment);
		expect(revokeUrl).not.toHaveBeenCalledWith('blob:message-poster');
		expect(revokeUrl).toHaveBeenCalledWith('blob:composer-poster');
	} finally {
		forgetLocalPreview('blob:message-poster');
		createUrl.mockRestore();
		revokeUrl.mockRestore();
	}
});

it('does not create an image preview from the video itself when no poster was captured', () => {
	const createUrl = jest.spyOn(URL, 'createObjectURL');
	try {
		expect(createLocalPreviewUrl({ filetype: 'video/mp4' })).toBeUndefined();
		expect(createUrl).not.toHaveBeenCalled();
	} finally {
		createUrl.mockRestore();
	}
});

it('treats files with Windows mpeg-tts MIME as non-media without video poster capture', async () => {
	const createUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:ts-file');
	const tsFile = new File(['export const x = 1;'], 'example.ts', { type: 'video/vnd.dlna.mpeg-tts' });
	try {
		const attachment = await processFile<{ filename?: string; filetype?: string; url?: string }>(tsFile);
		expect(attachment.filename).toBe('example.ts');
		expect(attachment.filetype).toBe('video/vnd.dlna.mpeg-tts');
		expect(attachment.url).toBe('blob:ts-file');
		expect(captureVideoPosterFromUrl).not.toHaveBeenCalled();
	} finally {
		createUrl.mockRestore();
	}
});

it('reads the length of a picked audio file from its local copy', async () => {
	const createUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:song');
	const song = new File(['id3'], 'City lights.mp3', { type: 'audio/mpeg' });
	jest.mocked(readAudioDuration).mockResolvedValueOnce(230);
	try {
		await expect(processFile(song)).resolves.toEqual({
			filename: 'City lights.mp3',
			filetype: 'audio/mpeg',
			size: song.size,
			url: 'blob:song',
			duration: 230,
			_sourceFile: song,
			_draftUploadId: expect.stringMatching(/^draft_/)
		});
		expect(readAudioDuration).toHaveBeenCalledWith('blob:song');
	} finally {
		createUrl.mockRestore();
	}
});

it('sends an Ogg file that Firefox types as application/ogg as audio', async () => {
	const createUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:ogg');
	const ogg = new File(['OggS'], 'note.ogg', { type: 'application/ogg' });
	jest.mocked(readAudioDuration).mockResolvedValueOnce(42);
	try {
		await expect(processFile(ogg)).resolves.toMatchObject({ filename: 'note.ogg', filetype: 'audio/ogg', duration: 42, _sourceFile: ogg });
	} finally {
		createUrl.mockRestore();
	}
});

it('sends an audio file without a length when the browser cannot read one', async () => {
	const createUrl = jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:odd');
	const odd = new File(['?'], 'odd.amr', { type: 'audio/amr' });
	jest.mocked(readAudioDuration).mockResolvedValueOnce(undefined);
	try {
		const attachment = await processFile<{ duration?: number; _sourceFile?: File }>(odd);
		expect(attachment).not.toHaveProperty('duration');
		expect(attachment._sourceFile).toBe(odd);
	} finally {
		createUrl.mockRestore();
	}
});

describe('image processing failures', () => {
	const originalReader = globalThis.FileReader;
	const originalImage = globalThis.Image;
	let reader: {
		onload?: (event: { target: { result: string | null } }) => void;
		onerror?: () => void;
		onabort?: () => void;
		readAsDataURL: jest.Mock;
	};
	let img: { src: string; width: number; height: number; onload?: () => Promise<void>; onerror?: () => void };
	const file = new File(['image'], 'image.gif', { type: 'image/gif' });

	beforeEach(() => {
		reader = { readAsDataURL: jest.fn() };
		img = { src: '', width: 320, height: 240 };
		globalThis.FileReader = jest.fn(() => reader) as unknown as typeof FileReader;
		globalThis.Image = jest.fn(() => img) as unknown as typeof Image;
		jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image');
		jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
	});

	afterEach(() => {
		globalThis.FileReader = originalReader;
		globalThis.Image = originalImage;
		jest.restoreAllMocks();
	});

	it.each(['error', 'abort', 'empty', 'decode'])('settles with the original file on %s instead of hanging', async (failure) => {
		const result = processFile(file);
		if (failure === 'error') reader.onerror?.();
		else if (failure === 'abort') reader.onabort?.();
		else if (failure === 'empty') reader.onload?.({ target: { result: null } });
		else {
			reader.onload?.({ target: { result: 'data:image/gif;base64,abc' } });
			img.onerror?.();
		}
		await expect(result).resolves.toMatchObject({ filename: 'image.gif', url: 'blob:image', _sourceFile: file });
		expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
		expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	});

	it('preserves image metadata without revoking its data URL or upload URL', async () => {
		const result = processFile(file);
		reader.onload?.({ target: { result: 'data:image/gif;base64,abc' } });
		await img.onload?.();
		await expect(result).resolves.toMatchObject({ width: 320, height: 240, url: 'blob:image', _sourceFile: file });
		expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	});
});

it('revokes each temporary URL while leaving URLs carried to another row intact', () => {
	const revoke = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
	try {
		revokePreSendAttachmentUrls({ url: 'blob:file', thumbnail: 'blob:thumb', local_source: 'blob:preview' });
		expect(revoke.mock.calls).toEqual([['blob:file'], ['blob:thumb'], ['blob:preview']]);
		revoke.mockClear();
		revokePreSendAttachmentUrls(
			{ url: 'https://cdn/file', thumbnail: 'data:image/png;base64,abc', local_source: 'blob:keep' },
			new Set(['blob:keep'])
		);
		expect(revoke).not.toHaveBeenCalled();
	} finally {
		revoke.mockRestore();
	}
});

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
	return new File([out], 'shot.png', { type: 'image/png' });
}

describe('image upload compression guards', () => {
	const originalDocument = globalThis.document;
	let lastCanvas: { width: number; height: number } | undefined;

	beforeEach(() => {
		lastCanvas = undefined;
		globalThis.document = {
			createElement: jest.fn((tagName: string) => {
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
				return undefined;
			})
		} as unknown as Document;
	});

	afterEach(() => {
		if (originalDocument === undefined) {
			delete (globalThis as { document?: Document }).document;
		} else {
			globalThis.document = originalDocument;
		}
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
