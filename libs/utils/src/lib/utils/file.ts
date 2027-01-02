import type { Dispatch } from '@reduxjs/toolkit';
import type { ApiMessageAttachment } from 'mezon-js';
import { IMAGE_MAX_FILE_SIZE, MAX_FILE_ATTACHMENTS, MAX_FILE_SIZE, UploadLimitReason, fileTypeImage } from '../constant';
import { captureVideoPosterFromUrl } from '../helper/videoPoster';
import type {
	IMentionOnMessage,
	IRolesClan,
	IStartEndIndex,
	MentionDataProps,
	MentionItem,
	MentionReactInputProps,
	PreSendMediaAttachment,
	RequestInput
} from '../types';
import { ETypeLinkMedia } from '../types';
import { readAudioDuration } from './audio';
import { isTranscodedVideoContainer } from './videoSource';

export const VIDEO_PROCESS_CONCURRENCY = 2;
export const FILE_PROCESS_CONCURRENCY = 4;

export const getImageExtension = (url?: string): string | undefined => {
	if (!url) return undefined;

	const match = url.match(/\.(jpg|jpeg|png|webp|avif|gif|svg|heic)$/i);
	return match ? `image/${match[1].toLowerCase()}` : undefined;
};

export function getPreSendSourceFile(attachment: ApiMessageAttachment): File | undefined {
	return (attachment as PreSendMediaAttachment)._sourceFile;
}

export function getPreSendThumbnailBlob(attachment: ApiMessageAttachment): Blob | undefined {
	return (attachment as PreSendMediaAttachment)._thumbnailBlob;
}

/**
 * How many local previews stay alive at once. Leaving a channel does not drop
 * its messages — only a jump-to-present refetch or a reload does — so without a
 * cap these accumulate for the whole session. A row whose preview has been
 * revoked falls back to the network copy on its own, so the oldest can go.
 */
/**
 * Counting previews was the wrong unit. A message may carry MAX_FILE_ATTACHMENTS
 * of them, so any count below that let a single send revoke its own oldest
 * previews mid-upload — and those rows then asked the image proxy for objects
 * that had just been written, which is the one request this whole path exists to
 * avoid. The floor is therefore one full message; the byte ceiling is what keeps
 * the pathological case (an album of untouched gifs, which skip the downscale)
 * from holding half a gigabyte.
 */
const LIVE_PREVIEW_MAX_BYTES = 128 * 1024 * 1024;

const livePreviews: { url: string; bytes: number }[] = [];
let livePreviewBytes = 0;

function rememberPreview(url: string, bytes: number): string {
	livePreviews.push({ url, bytes });
	livePreviewBytes += bytes;
	while (livePreviews.length > 1 && (livePreviews.length > MAX_FILE_ATTACHMENTS || livePreviewBytes > LIVE_PREVIEW_MAX_BYTES)) {
		const oldest = livePreviews.shift();
		if (!oldest) break;
		livePreviewBytes -= oldest.bytes;
		URL.revokeObjectURL(oldest.url);
	}
	return url;
}

/** Called when a preview is revoked elsewhere, so the cap does not count it twice. */
export function forgetLocalPreview(url: string): void {
	const at = livePreviews.findIndex((preview) => preview.url === url);
	if (at === -1) return;
	livePreviewBytes -= livePreviews[at].bytes;
	livePreviews.splice(at, 1);
}

/**
 * An independent image/poster url for the message row. Composer cleanup must
 * not revoke the preview the sender is still viewing after upload.
 */
export function createLocalPreviewUrl(attachment: ApiMessageAttachment): string | undefined {
	const sourceFile = getPreSendSourceFile(attachment);
	const mime = sourceFile?.type || attachment.filetype || '';
	const isVideo = mime.startsWith('video');
	const poster = getPreSendThumbnailBlob(attachment);
	if (isVideo) {
		if (!poster) return undefined;
		try {
			return rememberPreview(URL.createObjectURL(poster), poster.size);
		} catch {
			return undefined;
		}
	}
	if (!sourceFile) return undefined;

	// Presign rewrites `filetype` to the bare upload CATEGORY ("image"), so by the
	// time the row is built the MIME survives only on the file itself. Read that
	// first and take the category as the fallback — matching on `image/` alone
	// misses every attachment that has already been through presign, which is all
	// of them by the time anything renders.
	if (!mime.startsWith('image/') && attachment.filetype !== 'image') return undefined;

	// The display-sized copy made when the file was picked, falling back to the
	// original for a row that has none. The url is minted here rather than stored
	// on the attachment, so revoking one is always recoverable: a resend, or a
	// re-render after the cap evicted this row's preview, just opens the blob
	// again instead of handing the img a url that no longer resolves.
	const source = (attachment as PreSendMediaAttachment)._previewBlob ?? sourceFile;

	try {
		return rememberPreview(URL.createObjectURL(source), source.size);
	} catch {
		return undefined;
	}
}

/**
 * `keep` is for the case where the row is being replaced rather than dropped and
 * some of its urls move to the replacement — revoking those would blank the very
 * row that just inherited them.
 */
export function revokePreSendAttachmentUrls(attachment: ApiMessageAttachment, keep?: ReadonlySet<string>): void {
	const att = attachment as PreSendMediaAttachment;
	if (att.url?.startsWith('blob:') && !keep?.has(att.url)) {
		URL.revokeObjectURL(att.url);
	}
	if (att.thumbnail?.startsWith('blob:') && !keep?.has(att.thumbnail)) {
		URL.revokeObjectURL(att.thumbnail);
	}
	if (att.local_source?.startsWith('blob:') && !keep?.has(att.local_source)) {
		forgetLocalPreview(att.local_source);
		URL.revokeObjectURL(att.local_source);
	}
}

/** Strip in-memory pre-send fields before persisting on a message entity. */
export function toPublicMessageAttachments(attachments: ApiMessageAttachment[]): ApiMessageAttachment[] {
	return attachments.map((attachment) => {
		const {
			_sourceFile: _sf,
			_thumbnailBlob: _tb,
			_previewBlob: _pb,
			_originalFile: _of,
			_compressedFile: _cf,
			_sendOriginal: _so,
			_originalDimensions: _od,
			_compressedDimensions: _cd,
			_draftUploadId: _id,
			...publicAttachment
		} = attachment as PreSendMediaAttachment;
		return publicAttachment;
	});
}

let draftUploadSeq = 0;

function createFileMetadata<T>(file: File): T {
	const checkIsImage = getImageExtension(file.name);
	return {
		filename: file.name,
		filetype: checkIsImage || file.type,
		size: file.size,
		url: URL.createObjectURL(file),
		_draftUploadId: `draft_${Date.now()}_${++draftUploadSeq}`
	} as T;
}

function processNonMediaFile<T>(file: File): Promise<T> {
	return Promise.resolve({
		...createFileMetadata(file),
		_sourceFile: file
	} as T);
}

const OGG_CONTAINER_TYPE = 'application/ogg';

async function processAudioFile<T>(file: File): Promise<T> {
	const metadata = createFileMetadata<PreSendMediaAttachment>(file);
	if (file.type === OGG_CONTAINER_TYPE) metadata.filetype = 'audio/ogg';
	const duration = await readAudioDuration(metadata.url as string);
	return { ...metadata, ...(duration ? { duration } : {}), _sourceFile: file } as T;
}

async function processVideoFile<T>(file: File): Promise<T> {
	const objectUrl = URL.createObjectURL(file);
	const metadata: PreSendMediaAttachment = {
		filename: file.name,
		filetype: getImageExtension(file.name) || file.type,
		size: file.size,
		url: objectUrl,
		_sourceFile: file,
		_draftUploadId: `draft_${Date.now()}_${++draftUploadSeq}`
	};

	try {
		const capture = await captureVideoPosterFromUrl(objectUrl);
		if (capture.width && capture.height) {
			metadata.width = capture.width;
			metadata.height = capture.height;
		}
		if (capture.posterUrl) {
			metadata.thumbnail = capture.posterUrl;
		}
		if (capture.posterBlob) {
			metadata._thumbnailBlob = capture.posterBlob;
		}
	} catch {
		/* poster optional */
	}

	return metadata as T;
}

/**
 * Longest edge of the preview the sender's own row renders. Covers the widest
 * message column on a 2x screen; past that the extra pixels are decoded, held in
 * memory and never seen.
 */
const LOCAL_PREVIEW_MAX_EDGE = 1024;

/**
 * Formats a canvas cannot copy without destroying them. `drawImage` takes a
 * single frame, so a gif or an animated webp comes back as a still — and since
 * the sender's row prefers its local copy for as long as the row exists, that
 * still is what they would watch until a reload. These keep their original
 * bytes instead; the live-preview cap is what makes that affordable.
 */
const ANIMATED_IMAGE_TYPES = new Set(['image/gif', 'image/webp', 'image/apng', 'image/avif']);

/**
 * A display-sized copy of a picked image, made from the decode `processImageFile`
 * already pays for. CSS cannot do this: a 4000x3000 photo drawn into a 200px box
 * still decodes to a ~48MB bitmap, so ten of them cost half a gigabyte. Sizing it
 * here is what makes the preview affordable when a whole album is in flight.
 */
function downscaledPreviewBlob(img: HTMLImageElement, type: string): Promise<Blob | undefined> {
	return new Promise((resolve) => {
		try {
			const longest = Math.max(img.width, img.height);
			if (!longest) return resolve(undefined);

			const scale = Math.min(1, LOCAL_PREVIEW_MAX_EDGE / longest);
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(img.width * scale));
			canvas.height = Math.max(1, Math.round(img.height * scale));

			const ctx = canvas.getContext('2d');
			if (!ctx) return resolve(undefined);
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

			// Keep alpha for the formats that carry it; everything else is smaller
			// as a jpeg, and this copy is thrown away as soon as the row is gone.
			const outputType = type === 'image/png' ? type : 'image/jpeg';
			canvas.toBlob((blob) => resolve(blob ?? undefined), outputType, 0.85);
		} catch {
			resolve(undefined);
		}
	});
}

export const IMAGE_COMPRESS_MAX_WIDTH = 2560;
const IMAGE_COMPRESS_QUALITY = 0.85;
const IMAGE_COMPRESS_MIN_BYTES = 256 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export async function isAnimatedPng(file: Blob): Promise<boolean> {
	if (!file || file.size < 33) return false;
	try {
		const initialSize = Math.min(file.size, 65536);
		const initialSlice = file.slice(0, initialSize);
		const initialBuf =
			typeof initialSlice.arrayBuffer === 'function' ? await initialSlice.arrayBuffer() : await new Response(initialSlice).arrayBuffer();
		const initialBytes = new Uint8Array(initialBuf);
		if (initialBytes.length < 8) return false;
		for (let i = 0; i < PNG_SIGNATURE.length; i++) {
			if (initialBytes[i] !== PNG_SIGNATURE[i]) return false;
		}
		let offset = 8;
		for (let chunk = 0; chunk < 64 && offset + 8 <= file.size; chunk++) {
			let header: DataView;
			if (offset + 8 <= initialBytes.byteLength) {
				header = new DataView(initialBuf, offset, 8);
			} else {
				const slice = file.slice(offset, offset + 8);
				const sliceBuf = typeof slice.arrayBuffer === 'function' ? await slice.arrayBuffer() : await new Response(slice).arrayBuffer();
				if (sliceBuf.byteLength < 8) return false;
				header = new DataView(sliceBuf);
			}
			const length = header.getUint32(0, false);
			const type = String.fromCharCode(header.getUint8(4), header.getUint8(5), header.getUint8(6), header.getUint8(7));
			if (offset + 12 + length > file.size) return false;
			if (type === 'acTL') return true;
			if (type === 'IDAT' || type === 'IEND') return false;
			offset += 12 + length;
		}
		return false;
	} catch {
		return false;
	}
}

function replaceFileExtension(filename: string, mimeType: string): string {
	const ext = mimeType === 'image/webp' ? '.webp' : mimeType === 'image/jpeg' ? '.jpg' : '.png';
	const dot = filename.lastIndexOf('.');
	return dot > 0 ? `${filename.slice(0, dot)}${ext}` : `${filename}${ext}`;
}

function encodeCanvasBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
	return new Promise((resolve) => {
		try {
			canvas.toBlob((blob) => resolve(blob), mimeType, quality);
		} catch {
			resolve(null);
		}
	});
}

export async function compressImageForUpload(img: HTMLImageElement, file: File): Promise<{ file: File; width: number; height: number } | undefined> {
	if (ANIMATED_IMAGE_TYPES.has(file.type) || file.type === 'image/svg+xml' || !file.type.startsWith('image/')) {
		return undefined;
	}
	if (await isAnimatedPng(file)) {
		return undefined;
	}
	if (!img.width || !img.height) return undefined;
	if (file.size < IMAGE_COMPRESS_MIN_BYTES && img.width <= IMAGE_COMPRESS_MAX_WIDTH) {
		return undefined;
	}
	try {
		const scale = Math.min(1, IMAGE_COMPRESS_MAX_WIDTH / img.width);
		const width = Math.max(1, Math.round(img.width * scale));
		const height = Math.max(1, Math.round(img.height * scale));
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) return undefined;
		ctx.drawImage(img, 0, 0, width, height);

		let blob = await encodeCanvasBlob(canvas, 'image/webp', IMAGE_COMPRESS_QUALITY);
		let outputType = blob?.type === 'image/webp' ? 'image/webp' : '';
		if (!outputType && file.type !== 'image/png') {
			blob = await encodeCanvasBlob(canvas, 'image/jpeg', IMAGE_COMPRESS_QUALITY);
			outputType = blob?.type === 'image/jpeg' ? 'image/jpeg' : '';
		}
		if (!blob || !outputType || blob.size === 0 || blob.size >= file.size) {
			return undefined;
		}
		const compressed = new File([blob], replaceFileExtension(file.name, outputType), { type: outputType, lastModified: file.lastModified });
		return { file: compressed, width, height };
	} catch {
		return undefined;
	}
}

function processImageFile<T>(file: File): Promise<T> {
	return new Promise((resolve) => {
		const reader = new FileReader();
		const fallback = () => resolve({ ...createFileMetadata(file), _sourceFile: file } as T);
		reader.onerror = fallback;
		reader.onabort = fallback;
		reader.onload = (event) => {
			if (typeof event.target?.result !== 'string' || !event.target.result) {
				fallback();
				return;
			}
			const img = new Image();
			img.onload = async () => {
				const isAnimated = ANIMATED_IMAGE_TYPES.has(file.type) || (await isAnimatedPng(file));
				const [previewBlob, compressed] = await Promise.all([
					isAnimated ? Promise.resolve(undefined) : downscaledPreviewBlob(img, file.type),
					isAnimated ? Promise.resolve(undefined) : compressImageForUpload(img, file)
				]);
				const base = createFileMetadata<PreSendMediaAttachment>(file);
				const metadata: PreSendMediaAttachment = compressed
					? {
							...base,
							filename: compressed.file.name,
							filetype: compressed.file.type,
							size: compressed.file.size,
							width: compressed.width,
							height: compressed.height,
							_sourceFile: compressed.file,
							_originalFile: file,
							_compressedFile: compressed.file,
							_sendOriginal: false,
							_originalDimensions: { width: img.width, height: img.height },
							_compressedDimensions: { width: compressed.width, height: compressed.height },
							_previewBlob: previewBlob
						}
					: {
							...base,
							width: img.width,
							height: img.height,
							_sourceFile: file,
							_previewBlob: previewBlob
						};

				resolve(metadata as T);
			};
			img.onerror = fallback;
			img.src = event.target.result;
		};
		reader.readAsDataURL(file);
	});
}

export function processFile<T>(file: File): Promise<T> {
	if (file.type.startsWith('audio/') || file.type === OGG_CONTAINER_TYPE) {
		return processAudioFile(file);
	}

	if (
		file.type.endsWith('adobe.photoshop') ||
		file.type.endsWith(ETypeLinkMedia.VIDEO_TS_FILE) ||
		(!file.type.startsWith('image/') && !file.type.startsWith('video/'))
	) {
		return processNonMediaFile(file);
	}

	if (file.type.startsWith('video/')) {
		return processVideoFile(file);
	}

	return processImageFile(file);
}

export async function processFilesForAttachment(files: File[]): Promise<ApiMessageAttachment[]> {
	if (files.length === 0) {
		return [];
	}

	const results: ApiMessageAttachment[] = new Array(files.length);
	const videoIndexes: number[] = [];
	const lightweightIndexes: number[] = [];

	files.forEach((file, index) => {
		if (file.type.startsWith('video/') && !file.type.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) {
			videoIndexes.push(index);
		} else {
			lightweightIndexes.push(index);
		}
	});

	const runPool = async (indexes: number[], concurrency: number) => {
		let next = 0;
		const worker = async () => {
			while (next < indexes.length) {
				const index = indexes[next++];
				results[index] = await processFile<ApiMessageAttachment>(files[index]);
			}
		};
		await Promise.all(Array.from({ length: Math.min(concurrency, indexes.length) }, () => worker()));
	};

	await Promise.all([runPool(lightweightIndexes, FILE_PROCESS_CONCURRENCY), runPool(videoIndexes, VIDEO_PROCESS_CONCURRENCY)]);
	return results;
}

const UNSUPPORTED_MEDIA_TYPES = new Set([
	'video/x-ms-wmv',
	'video/wmv',
	'video/avi',
	'video/flv',
	'video/mkv',
	'video/rmvb',
	'audio/wma',
	'audio/ra',
	'audio/atrac',
	'image/tiff',
	'image/bmp',
	'image/psd'
]);

/** Extensions of the types above, for senders that give us no usable MIME. */
const UNSUPPORTED_MEDIA_EXTENSIONS = new Set(['wmv', 'avi', 'flv', 'mkv', 'm2ts', 'mts', 'rmvb', 'wma', 'ra', 'tiff', 'tif', 'bmp', 'psd']);

export function isMediaTypeNotSupported(mediaType?: string, url?: string) {
	if (isTranscodedVideoContainer(url)) {
		return false;
	}

	if (mediaType && UNSUPPORTED_MEDIA_TYPES.has(mediaType)) {
		return true;
	}

	// The desktop client sends a category ("image", "video") rather than a MIME,
	// so the check above never matched anything it uploaded: a .bmp took the image
	// path, imgproxy could not read it, and the reader was left with a broken
	// thumbnail. The extension is the only thing left to go on.
	const extension = url?.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase();
	return Boolean(extension && UNSUPPORTED_MEDIA_EXTENSIONS.has(extension));
}

export function isImageFile(file: File): boolean {
	return fileTypeImage.includes(file.type);
}

export function getMaxFileSize(file: File): number {
	return isImageFile(file) ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE;
}

export function isFileSizeExceeded(file: File): boolean {
	const maxSize = getMaxFileSize(file);
	return file.size > maxSize;
}

const pastedFilesByClipboard = new WeakMap<DataTransfer, File[]>();

export function getPastedFiles(clipboardData: DataTransfer | null | undefined): File[] {
	if (!clipboardData) {
		return [];
	}
	const cached = pastedFilesByClipboard.get(clipboardData);
	if (cached) {
		return cached;
	}
	const files = Array.from(clipboardData.items)
		.filter((item) => item.kind === 'file' && !item.webkitGetAsEntry?.()?.isDirectory)
		.map((item) => item.getAsFile())
		.filter((file): file is File => Boolean(file));
	pastedFilesByClipboard.set(clipboardData, files);
	return files;
}

async function keepReadableFiles(files: File[]): Promise<File[]> {
	const readable = await Promise.all(
		files.map((file) =>
			file
				.slice(0, 1)
				.arrayBuffer()
				.then(
					() => file,
					() => undefined
				)
		)
	);
	return readable.filter((file): file is File => Boolean(file));
}

export function readPastedFiles(clipboardData: DataTransfer | null | undefined): Promise<File[]> {
	const pasted = getPastedFiles(clipboardData);
	return pasted.length ? keepReadableFiles(pasted) : Promise.resolve([]);
}

export type AttachmentLimitViolation = { reason: UploadLimitReason; limit?: number };

export function getAttachmentLimitViolation(files: File[], attachedCount: number): AttachmentLimitViolation | undefined {
	if (files.length + attachedCount > MAX_FILE_ATTACHMENTS) {
		return { reason: UploadLimitReason.COUNT };
	}
	const limitOf = (file: File) => (file.type?.startsWith('image/') ? IMAGE_MAX_FILE_SIZE : MAX_FILE_SIZE);
	const oversizedFile = files.find((file) => file.size > limitOf(file));
	return oversizedFile ? { reason: UploadLimitReason.SIZE, limit: limitOf(oversizedFile) } : undefined;
}

export function formatMentionsToString(array: MentionDataProps[]) {
	const mentionStrings = array.map((item) => `@[${item?.display?.replace('@', '')}](${item.id})`);
	return mentionStrings.join(' ');
}
export function getDisplayMention(array: MentionDataProps[]) {
	const mentionStrings = array.map((item) => `${item?.display}`);
	return mentionStrings.join(' ');
}
export function filterMentionsWithAtSign(array: MentionDataProps[]) {
	const seenIds = new Set<string>();

	return array.filter((item: MentionDataProps) => {
		if (item?.display?.startsWith('@') && !seenIds.has(item?.id as string)) {
			seenIds.add(item?.id as string);
			return true;
		}
		return false;
	});
}

export const convertMentionOnfile = (roles: IRolesClan[], contentString: string, ment: MentionItem[]): IMentionOnMessage[] => {
	const roleIds = new Set(roles.map((role) => role.id));
	const mentions: IMentionOnMessage[] = [];

	ment.forEach((mention) => {
		const { id, display } = mention;
		const startIndex = contentString.indexOf(display);
		if (startIndex !== -1) {
			const s = startIndex;
			const e = s + display.length;
			const isRole = roleIds.has(id);
			if (isRole) {
				mentions.push({ role_id: id, s, e });
			} else {
				mentions.push({ user_id: id, s, e });
			}
		}
	});

	return mentions;
};

type ExtractLinksParams = {
	text: string;
	links: IStartEndIndex[];
};

type HandleProcessTextAndLinksParams = {
	newPlainTextValue: string;
	currentDmOrChannelId: string | undefined;
	request: RequestInput;
	props: MentionReactInputProps;
	dispatch: Dispatch;
	setRequestInput: (request: RequestInput, isThread?: boolean) => void;
	links: IStartEndIndex[];
	processLinks: (extractedLinks: string[]) => Promise<ApiMessageAttachment[]>;
	referencesActions: any;
	hasAttachment: boolean;
};

export function extractLinks(text: string, links: IStartEndIndex[]) {
	return links.map((link) => text.slice(link.s, link.e));
}

export const handleProcessTextAndLinks = ({
	newPlainTextValue,
	currentDmOrChannelId,
	request,
	props,
	dispatch,
	setRequestInput,
	links,
	processLinks,
	referencesActions,
	hasAttachment
}: HandleProcessTextAndLinksParams): Promise<void> => {
	const extractedLinks: string[] = extractLinks(newPlainTextValue.trim(), links);
	const uniqueLinks: string[] = [...new Set(extractedLinks)];
	const onlyLink = (links[0]?.e && links[0]?.e - (links[0]?.s ?? 0)) === newPlainTextValue.trim().length;

	return processLinks(uniqueLinks)
		.then((attachmentUrls: ApiMessageAttachment[]) => {
			dispatch(
				referencesActions.replaceAttachments({
					channelId: currentDmOrChannelId ?? '',
					files: attachmentUrls
				})
			);

			if (links.length === 1 && onlyLink && attachmentUrls.length === 1 && !hasAttachment) {
				setRequestInput(
					{
						...request,
						valueTextInput: newPlainTextValue,
						content: '',
						mentionRaw: []
					},
					props.isThread
				);
			}
		})
		.catch((error) => {
			console.error('Cannot get images from link:', error);
		});
};
