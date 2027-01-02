import type { ApiMessageAttachment, ApiSession, ApiUploadAttachment, Client } from 'mezon-js';
import type { MultipartUploadAttachmentPart } from 'mezon-js-protobuf';
export class CustomFile extends File {
	url?: string;
	width?: number;
	height?: number;
	thumbnail?: string;
	thumbnailBlob?: Blob;
	uploadPath?: string;
	thumbnailUpload?: string;
}

export const isValidUrl = (urlString: string) => {
	let url;
	try {
		url = new URL(urlString);
	} catch (e) {
		return false;
	}
	return url.protocol === 'https:' || url.protocol === 'http:';
};

export enum ETypesCDN {
	MEZON = 1,
	CLOUDFLARE = 2,
	US = 3,
	US_SEAWEEDFS = 4
}

export const getCdnFileUrl = (typeCdn: number | undefined, filename = '') => {
	const cdn =
		typeCdn === ETypesCDN.MEZON
			? process.env.NX_MEZON_CDN_URL
			: typeCdn === ETypesCDN.US
				? process.env.NX_US_CDN_URL
				: typeCdn === ETypesCDN.US_SEAWEEDFS
					? process.env.NX_US_SEAWEEDFS_CDN_URL
					: process.env.NX_CLOUDFLARE_CDN_URL;
	if (!cdn || !isValidUrl(cdn)) throw new Error(`CDN URL is not configured for type ${typeCdn}`);
	return `${cdn.replace(/\/+$/, '')}/${filename.replace(/^\/+/, '')}`;
};

export const isContainsUrl = (text: string): boolean => {
	if (!text) return false;
	return /(https?:\/\/[^\s]+)/.test(text);
};

function minioPresignedPutBody(stream: Blob): Blob {
	if (!stream.type) {
		return stream;
	}
	return new Blob([stream], { type: '' });
}

export function uploadImageToMinIO(url: string, stream: Blob, _size: number) {
	return fetch(url, { method: 'PUT', body: minioPresignedPutBody(stream) });
}

export function uploadImageToMinIOMobile(url: string, stream: Blob, _type: string, _size: number) {
	return fetch(url, { method: 'PUT', body: minioPresignedPutBody(stream) });
}

export async function handleUploadEmoticon(client: Client, session: ApiSession, filename: string, file: File): Promise<ApiMessageAttachment> {
	// eslint-disable-next-line no-async-promise-executor
	return new Promise<ApiMessageAttachment>(async function (resolve, reject) {
		try {
			const fileType = getUploadMimeType(file);

			const buf = await file?.arrayBuffer();

			resolve(uploadFile(client, session, filename, fileType, file.size, new Blob([buf], { type: fileType })));
		} catch (error) {
			reject(new Error(`${error}`));
		}
	});
}
const mimeTypeMap: Record<string, string> = {
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
	'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx'
};

function getFileType(mimeType: string): string {
	if (mimeType.split(';', 1)[0].trim().toLowerCase().startsWith('audio/')) {
		return 'audio';
	}
	return mimeTypeMap[mimeType] || mimeType;
}

// Fall back to the file extension when the browser gives no mime type
function getUploadMimeType(file: File): string {
	if (file.type) {
		return file.type;
	}
	const fileNameParts = file.name.split('.');
	return `text/${fileNameParts[fileNameParts.length - 1].toLowerCase()}`;
}

function isRemoteUrl(url: string): boolean {
	return url.startsWith('http://') || url.startsWith('https://');
}

async function uploadThumbnailBlob(client: Client, session: ApiSession, blob: Blob, index?: number, channelId?: string): Promise<string | undefined> {
	try {
		const type = blob.type || 'image/jpeg';
		const ext = type.includes('png') ? 'png' : 'jpg';
		const { filePath, originalFilename } = createUploadFilePath(`thumb.${ext}`, index);
		const result = await uploadFile(
			client,
			session,
			filePath,
			getFileType(type),
			blob.size,
			blob,
			originalFilename,
			undefined,
			undefined,
			undefined,
			channelId
		);
		return result.url;
	} catch {
		return undefined;
	}
}

async function uploadBlobThumbnail(
	client: Client,
	session: ApiSession,
	blobUrl: string,
	index?: number,
	channelId?: string
): Promise<string | undefined> {
	try {
		const response = await fetch(blobUrl);
		const blob = await response.blob();
		return uploadThumbnailBlob(client, session, blob, index, channelId);
	} catch {
		return undefined;
	}
}

async function resolveThumbnailForUpload(
	client: Client,
	session: ApiSession,
	file: CustomFile,
	isVideo: boolean,
	index?: number,
	channelId?: string
): Promise<string | undefined> {
	if (!isVideo) {
		return file.thumbnail;
	}
	if (file.thumbnailBlob) {
		return uploadThumbnailBlob(client, session, file.thumbnailBlob, index, channelId);
	}
	const thumbnail = file.thumbnail;
	if (!thumbnail) {
		return undefined;
	}
	if (isRemoteUrl(thumbnail)) {
		return thumbnail;
	}
	if (thumbnail.startsWith('blob:')) {
		return uploadBlobThumbnail(client, session, thumbnail, index, channelId);
	}
	return thumbnail;
}

export const MULTIPART_MIN_FILE_SIZE = 50 * 1024 * 1024;

export const MULTIPART_PART_SIZE = 10 * 1024 * 1024;

export const MULTIPART_PART_CONCURRENCY = 6;

const MULTIPART_PART_MAX_ATTEMPTS = 3;
const MULTIPART_PART_RETRY_BASE_DELAY_MS = 1000;

export function multipartPartCount(fileSize: number) {
	return Math.max(1, Math.floor((fileSize + MULTIPART_PART_SIZE - 1) / MULTIPART_PART_SIZE));
}

class PartUploadHttpError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`File part upload failed (${status})`);
		this.status = status;
	}
}

class MissingPartEtagError extends Error {
	constructor() {
		super('File part upload missing ETag');
	}
}

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

function isRetryablePartError(error: unknown): boolean {
	if (isAbortError(error) || error instanceof MissingPartEtagError) {
		return false;
	}
	if (error instanceof PartUploadHttpError) {
		return error.status === 408 || error.status === 429 || error.status >= 500;
	}
	return true;
}

function waitWithSignal(ms: number, signal: AbortSignal): Promise<void> {
	if (ms <= 0) {
		return Promise.resolve();
	}
	if (signal.aborted) {
		return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
	}
	return new Promise((resolve, reject) => {
		const onAbort = () => {
			clearTimeout(timer);
			reject(new DOMException('The operation was aborted.', 'AbortError'));
		};
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal.addEventListener('abort', onAbort, { once: true });
	});
}

async function putFilePartToPresignedUrl(presignedUrl: string, partBytes: Blob, contentType: string, signal?: AbortSignal) {
	const response = await fetch(presignedUrl, {
		method: 'PUT',
		headers: {
			'Content-Type': contentType
		},
		body: partBytes,
		...(signal ? { signal } : {})
	});

	if (!response.ok) {
		throw new PartUploadHttpError(response.status);
	}

	const etag = response.headers.get('ETag')?.trim()?.replace(/^"|"$/g, '');

	if (!etag) {
		throw new MissingPartEtagError();
	}

	return etag;
}

export type UploadMultipartParams = {
	file: Blob;
	urls: string[];
	partSize: number;
	mimeType: string;
	concurrency?: number;
	maxAttempts?: number;
	retryBaseDelayMs?: number;
	onProgress?: (fraction: number) => void;
	signal?: AbortSignal;
};

export async function uploadMultipart({
	file,
	urls,
	partSize,
	mimeType,
	concurrency = MULTIPART_PART_CONCURRENCY,
	maxAttempts = MULTIPART_PART_MAX_ATTEMPTS,
	retryBaseDelayMs = MULTIPART_PART_RETRY_BASE_DELAY_MS,
	onProgress,
	signal
}: UploadMultipartParams): Promise<MultipartUploadAttachmentPart[]> {
	const partCount = urls.length;
	if (partCount === 0) {
		return [];
	}
	if (signal?.aborted) {
		throw new DOMException('The operation was aborted.', 'AbortError');
	}

	const controller = new AbortController();
	const onExternalAbort = () => controller.abort();
	signal?.addEventListener('abort', onExternalAbort, { once: true });

	const results: MultipartUploadAttachmentPart[] = new Array(partCount);
	const workerCount = Math.max(1, Math.min(concurrency, partCount));
	const attemptsLimit = Math.max(1, maxAttempts);
	let nextIndex = 0;
	let uploadedBytes = 0;

	const runPartWithRetry = async (index: number) => {
		const offset = index * partSize;
		const end = index === partCount - 1 ? file.size : offset + partSize;
		const chunkSize = Math.max(0, end - offset);
		const chunk = file.slice(offset, end);

		let attempt = 0;
		for (;;) {
			if (controller.signal.aborted) {
				throw new DOMException('The operation was aborted.', 'AbortError');
			}
			try {
				const etag = await putFilePartToPresignedUrl(urls[index], chunk, mimeType, controller.signal);
				results[index] = {
					part_number: index + 1,
					e_tag: etag
				};
				uploadedBytes += chunkSize;
				if (file.size > 0) {
					onProgress?.(Math.min(1, uploadedBytes / file.size));
				}
				return;
			} catch (error) {
				attempt += 1;
				if (controller.signal.aborted || attempt >= attemptsLimit || !isRetryablePartError(error)) {
					throw error;
				}
				await waitWithSignal(retryBaseDelayMs * 2 ** (attempt - 1), controller.signal);
			}
		}
	};

	const worker = async () => {
		while (!controller.signal.aborted) {
			const index = nextIndex++;
			if (index >= partCount) {
				return;
			}
			await runPartWithRetry(index);
		}
	};

	try {
		await Promise.all(
			Array.from({ length: workerCount }, () =>
				worker().catch((error) => {
					controller.abort();
					throw error;
				})
			)
		);
		return results;
	} finally {
		signal?.removeEventListener('abort', onExternalAbort);
	}
}
export async function handleUploadFile(
	client: Client,
	session: ApiSession,
	filename: string,
	file: CustomFile,
	index?: number,
	channelId?: string
): Promise<ApiMessageAttachment> {
	// eslint-disable-next-line no-async-promise-executor
	return new Promise<ApiMessageAttachment>(async function (resolve, reject) {
		try {
			const fileType = getUploadMimeType(file);
			const shortFileType = getFileType(fileType);
			const { filePath, originalFilename } = createUploadFilePath(filename, index);
			const isVideo = fileType.startsWith('video/');

			if (isVideo) {
				const thumbPromise = resolveThumbnailForUpload(client, session, file, true, index, channelId);

				const videoPromise = uploadFile(
					client,
					session,
					filePath,
					shortFileType,
					file.size,
					file,
					originalFilename,
					file.width,
					file.height,
					undefined,
					channelId
				);
				const [thumbnail, videoResult] = await Promise.all([thumbPromise, videoPromise]);
				resolve({ ...videoResult, thumbnail: thumbnail ?? videoResult.thumbnail });
				return;
			}

			if (file.size > MULTIPART_MIN_FILE_SIZE) {
				const start = await client.multipartUploadAttachmentFile(session, {
					filename,
					filetype: file.type,
					height: file.height,
					size: file.size,
					width: file.width,
					part_count: multipartPartCount(file.size),
					channel_id: channelId
				});

				const uploadMultipartFiles = await uploadMultipart({
					file,
					urls: start.urls,
					partSize: MULTIPART_PART_SIZE,
					mimeType: file.type
				});

				const finish = await client.multipartUploadAttachmentFileFinish(session, {
					filename: start.filename,
					parts: uploadMultipartFiles,
					upload_id: start.upload_id
				});

				// The SDK currently returns an acknowledgement from finish; start owns the stored key and CDN.
				const storedFilename = finish?.filename || start.filename;
				const typeCdn = finish?.type_cdn ?? start.type_cdn;
				if (!storedFilename) throw new Error('Multipart upload is missing its stored filename');
				resolve({
					url: getCdnFileUrl(typeCdn, storedFilename),
					filetype: shortFileType,
					size: file.size,
					filename,
					height: file.height,
					width: file.width
				});
				return;
			}

			resolve(
				uploadFile(
					client,
					session,
					filePath,
					shortFileType,
					file.size,
					file,
					originalFilename,
					file.width,
					file.height,
					file.thumbnail,
					channelId
				)
			);
		} catch (error) {
			reject(new Error(`${error}`));
		}
	});
}

type PublicUploadOptions = { preserveContentType?: boolean };

export async function handleUploadPublicFile(
	client: Client,
	session: ApiSession,
	filename: string,
	file: CustomFile,
	options?: PublicUploadOptions
): Promise<ApiMessageAttachment> {
	const { filePath, originalFilename } = createUploadFilePath(filename);
	return uploadPublicFile(
		client,
		session,
		filePath,
		getFileType(getUploadMimeType(file)),
		file.size,
		file,
		originalFilename,
		file.width,
		file.height,
		options
	);
}

export function createUploadFilePath(filename: string, index?: number): { filePath: string; originalFilename: string } {
	const originalFilename = filename;
	// Append milliseconds timestamp to filename
	const ms = Date.now();
	filename = `${ms}_${index || ''}${filename}`;
	filename = filename.replace(/[^a-zA-Z0-9.]/g, '_');
	// Ensure valid clan and channel IDs

	const filePath = `${filename}`;
	return { filePath, originalFilename };
}

function putBlobWithProgress(url: string, body: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<Response> {
	return new Promise<Response>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		const abort = () => xhr.abort();
		const cleanup = () => signal?.removeEventListener('abort', abort);
		let lastPercent = -1;
		xhr.open('PUT', url);
		xhr.upload.onprogress = (event) => {
			if (!event.lengthComputable || event.total <= 0) {
				return;
			}
			const fraction = Math.min(1, Math.max(0, event.loaded / event.total));
			const percent = Math.floor(fraction * 100);
			if (percent !== lastPercent) {
				lastPercent = percent;
				onProgress(fraction);
			}
		};
		xhr.onload = () => {
			cleanup();
			if (xhr.status < 200 || xhr.status > 599) {
				reject(new Error(`Upload failed with status ${xhr.status}`));
				return;
			}
			if (xhr.status < 300 && lastPercent < 100) {
				lastPercent = 100;
				onProgress(1);
			}
			resolve(new Response(null, { status: xhr.status }));
		};
		const fail = (message: string) => {
			cleanup();
			reject(new Error(message));
		};
		xhr.onerror = () => fail('Upload network error');
		xhr.onabort = () => fail('Upload aborted');
		xhr.ontimeout = () => fail('Upload timed out');
		if (signal?.aborted) return fail('Upload aborted');
		signal?.addEventListener('abort', abort, { once: true });
		try {
			xhr.send(minioPresignedPutBody(body));
		} catch (error) {
			cleanup();
			reject(error);
		}
	});
}

export async function uploadFileToPath(uploadPath: string, file: Blob, _size: number, onProgress?: (fraction: number) => void, signal?: AbortSignal) {
	try {
		const res = onProgress
			? await putBlobWithProgress(uploadPath, file, onProgress, signal)
			: await fetch(uploadPath, { method: 'PUT', body: minioPresignedPutBody(file), signal });
		// fetch only rejects on a network-level failure — an expired presign (403)
		// or a bucket 5xx resolves like a success. The caller publishes the object
		// key on the strength of this return value, so a non-2xx has to read as a
		// failure; otherwise presign_finish names a key that was never written and
		// every viewer gets "Source is unreachable" from imgproxy, forever.
		// `handleUploadFile` in this same file already guards this way.
		if (!res.ok) {
			throw new Error(`Upload failed with status ${res.status}`);
		}
		return res;
	} catch (error) {
		console.error('error: ', error);
		return false;
	}
}

export async function uploadFile(
	client: Client,
	session: ApiSession,
	filename: string,
	type: string,
	size: number,
	buf: Blob,
	originalFilename?: string,
	width?: number,
	height?: number,
	thumbnail?: string,
	channelId?: string
): Promise<ApiMessageAttachment> {
	try {
		const data = await client.uploadAttachmentFile(session, {
			filename,
			filetype: type,
			size,
			width,
			height,
			channel_id: channelId
		});
		await putFileToPresignedUrl(data, buf, size);
		return {
			filename: originalFilename,
			url: getCdnFileUrl(data.type_cdn, data.filename),
			filetype: type,
			size,
			width,
			height,
			thumbnail
		};
	} catch (error) {
		throw new Error(`${error}`);
	}
}

export async function uploadPublicFile(
	client: Client,
	session: ApiSession,
	filename: string,
	type: string,
	size: number,
	buf: Blob,
	originalFilename?: string,
	width?: number,
	height?: number,
	options?: PublicUploadOptions
): Promise<ApiMessageAttachment> {
	try {
		const data = await client.uploadOauthFile(session, {
			filename,
			filetype: type,
			size,
			width,
			height
		});
		await putFileToPresignedUrl(data, buf, size, options?.preserveContentType ? type : undefined);
		return {
			filename: originalFilename,
			url: getProfileFileUrl(data.type_cdn, data.filename, data.url, options),
			filetype: type,
			size,
			width,
			height
		};
	} catch (error) {
		if (options?.preserveContentType) throw error;
		throw new Error(`${error}`);
	}
}

const US_SEAWEEDFS_UPLOAD_HOST = 'cdn-us-api.bwl.vn';
const US_R2_UPLOAD_HOST_SUFFIX = '.us.r2.cloudflarestorage.com';

function isUsSeaweedfsUploadHost(uploadUrl?: string): boolean {
	try {
		return new URL(uploadUrl || '').hostname.toLowerCase() === US_SEAWEEDFS_UPLOAD_HOST;
	} catch {
		return false;
	}
}

function isUsR2UploadHost(uploadUrl?: string): boolean {
	try {
		return new URL(uploadUrl || '').hostname.toLowerCase().endsWith(US_R2_UPLOAD_HOST_SUFFIX);
	} catch {
		return false;
	}
}

function resolveProfileReadBase(typeCdn: number | undefined, uploadUrl?: string, preserveContentType?: boolean): string | undefined {
	if (typeCdn === ETypesCDN.US) {
		return process.env.NX_US_PROFILE_IMG_URL?.replace(/\/+$/, '');
	}
	if (typeCdn === ETypesCDN.US_SEAWEEDFS) {
		return process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL?.replace(/\/+$/, '');
	}
	if (isUsSeaweedfsUploadHost(uploadUrl)) {
		const configured = process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL?.replace(/\/+$/, '');
		return configured && isValidUrl(configured) ? configured : 'https://profile-us.bwl.vn';
	}
	if (isUsR2UploadHost(uploadUrl)) {
		const configured = process.env.NX_US_PROFILE_IMG_URL?.replace(/\/+$/, '');
		return configured && isValidUrl(configured) ? configured : 'https://profile.bwl.vn';
	}
	if (preserveContentType) {
		return coverProfileReadBase(uploadUrl);
	}
	return process.env.NX_PROFILE_IMG_URL?.replace(/\/+$/, '');
}

export const getProfileFileUrl = (typeCdn: number | undefined, filename = '', uploadUrl?: string, options?: PublicUploadOptions) => {
	const profileBase = resolveProfileReadBase(typeCdn, uploadUrl, options?.preserveContentType);
	if (!profileBase || !isValidUrl(profileBase)) {
		throw new Error(`Profile CDN URL is not configured for type ${typeCdn}`);
	}
	return `${profileBase.replace(/\/+$/, '')}/${filename.replace(/^\/+/, '')}`;
};

function coverProfileReadBase(uploadUrl?: string) {
	try {
		const hostname = new URL(uploadUrl || '').hostname.toLowerCase();
		switch (hostname) {
			case 'cdn-api.mezon.ai':
				return 'https://profile.mezon.ai';
			case 'cdn-api-dev.nccsoft.vn':
				return 'https://cdn-dev-profile.nccsoft.vn';
		}
	} catch {
		// Fall back to the configured profile host for a relative upload URL.
	}
	return process.env.NX_PROFILE_IMG_URL?.replace(/\/+$/, '');
}

async function putFileToPresignedUrl(data: ApiUploadAttachment | undefined, buf: Blob, size: number, contentType?: string) {
	if (!data?.url) {
		throw new Error('Failed to upload file. URL not available.');
	}
	const res = contentType
		? await fetch(data.url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: buf, credentials: 'omit' })
		: await uploadImageToMinIO(data.url, buf, size);
	if (res.status !== 200) {
		throw new Error('Failed to upload file to MinIO.');
	}
}

export async function handleUrlInput(url: string): Promise<ApiMessageAttachment> {
	if (!isValidUrl(url) || url.length >= 512) {
		throw new Error('Invalid URL or URL too long.');
	}

	try {
		const response = await fetch(url, { method: 'HEAD' });
		if (!response.ok) {
			throw new Error('URL not available.');
		}

		const contentSize = response.headers.get('Content-Length');
		const contentType = response.headers.get('Content-Type');

		if (!contentType || !contentType.startsWith('image/')) {
			throw new Error('URL is not an image.');
		}

		return {
			filename: `${Date.now()}_${contentType.replace('image/', '')}`,
			url,
			filetype: contentType,
			size: Number(contentSize) || 0,
			width: 0,
			height: 0
		};
	} catch (error) {
		throw new Error(error instanceof Error ? error.message : 'Failed to fetch URL.');
	}
}
