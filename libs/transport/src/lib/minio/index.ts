import type { ApiMessageAttachment, ApiSession, ApiUploadAttachment, Client } from 'mezon-js';
import { MultipartUploadAttachment, UploadAttachment, UploadAttachmentRequest, type MultipartUploadAttachmentPart } from 'mezon-js-protobuf';
import { allowedApiUrl } from '../apiHost';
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
	US = 3
}

export const getCdnFileUrl = (typeCdn: number | undefined, filename = '') => {
	const cdn =
		typeCdn === ETypesCDN.MEZON
			? process.env.NX_MEZON_CDN_URL
			: typeCdn === ETypesCDN.US
				? process.env.NX_US_CDN_URL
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

export const MULTIPART_MIN_FILE_SIZE = 8 * 1024 * 1024;
export const MULTIPART_PART_SIZE = 10 * 1024 * 1024;
export const MULTIPART_PART_CONCURRENCY = 6;
export const MULTIPART_PART_ATTEMPTS = 3;
const MAX_MULTIPART_PARTS = 10000;
const RETRYABLE_PART_STATUSES = new Set([408, 429]);

export function adaptiveMultipartPartSize(fileSize: number): number {
	let partSize: number;
	if (fileSize <= 50 * 1024 * 1024) {
		partSize = 5 * 1024 * 1024;
	} else if (fileSize <= 200 * 1024 * 1024) {
		partSize = 8 * 1024 * 1024;
	} else {
		partSize = 16 * 1024 * 1024;
	}
	const minForLimit = Math.ceil(Math.max(1, fileSize) / MAX_MULTIPART_PARTS);
	return Math.max(partSize, minForLimit);
}

export function multipartPartCount(fileSize: number, partSize = adaptiveMultipartPartSize(fileSize)): number {
	return Math.max(1, Math.floor((fileSize + partSize - 1) / partSize));
}

function isRetryablePartStatus(status: number): boolean {
	return RETRYABLE_PART_STATUSES.has(status) || status >= 500;
}

class PartUploadError extends Error {
	retryable: boolean;
	constructor(message: string, retryable: boolean) {
		super(message);
		this.retryable = retryable;
	}
}

function putFilePartWithXhr(
	presignedUrl: string,
	partBytes: Blob,
	contentType: string,
	onSentBytes: (loaded: number) => void,
	signal?: AbortSignal
): Promise<string> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new PartUploadError('Upload aborted', false));
			return;
		}
		const xhr = new XMLHttpRequest();
		const onAbort = () => xhr.abort();
		const cleanup = () => signal?.removeEventListener('abort', onAbort);
		xhr.open('PUT', presignedUrl);
		xhr.timeout = 120_000;
		if (contentType) {
			xhr.setRequestHeader('Content-Type', contentType);
		}
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) onSentBytes(Math.min(partBytes.size, Math.max(0, event.loaded)));
		};
		xhr.onload = () => {
			cleanup();
			if (xhr.status < 200 || xhr.status >= 300) {
				reject(new PartUploadError(`File part upload failed (${xhr.status})`, isRetryablePartStatus(xhr.status)));
				return;
			}
			const etag = xhr.getResponseHeader('ETag')?.trim()?.replace(/^"|"$/g, '');
			if (!etag) {
				reject(new PartUploadError('File part upload missing ETag', false));
				return;
			}
			onSentBytes(partBytes.size);
			resolve(etag);
		};
		xhr.onerror = () => {
			cleanup();
			reject(new PartUploadError('File part upload network error', true));
		};
		xhr.ontimeout = () => {
			cleanup();
			reject(new PartUploadError('File part upload timed out', true));
		};
		xhr.onabort = () => {
			cleanup();
			reject(new PartUploadError('Upload aborted', false));
		};
		signal?.addEventListener('abort', onAbort, { once: true });
		xhr.send(partBytes);
	});
}

async function putFilePartToPresignedUrl(
	presignedUrl: string,
	partBytes: Blob,
	contentType: string,
	onSentBytes?: (loaded: number) => void,
	signal?: AbortSignal
) {
	if (onSentBytes && typeof XMLHttpRequest !== 'undefined') {
		return putFilePartWithXhr(presignedUrl, partBytes, contentType, onSentBytes, signal);
	}
	let response: Response;
	try {
		response = await fetch(presignedUrl, {
			method: 'PUT',
			headers: {
				'Content-Type': contentType
			},
			body: partBytes,
			signal
		});
	} catch (error) {
		if (signal?.aborted) {
			throw new PartUploadError('Upload aborted', false);
		}
		throw new PartUploadError(`File part upload network error: ${error}`, true);
	}

	if (!response.ok) {
		throw new PartUploadError(`File part upload failed (${response.status})`, isRetryablePartStatus(response.status));
	}

	const etag = response.headers.get('ETag')?.trim()?.replace(/^"|"$/g, '');

	if (!etag) {
		throw new PartUploadError('File part upload missing ETag', false);
	}

	onSentBytes?.(partBytes.size);
	return etag;
}

const waitPartRetry = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(new PartUploadError('Upload aborted', false));
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(new PartUploadError('Upload aborted', false));
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal?.addEventListener('abort', onAbort, { once: true });
	});

type UploadMultipartParams = {
	file: Blob;
	urls: string[];
	partSize: number;
	mimeType: string;
	onProgress?: (fraction: number) => void;
	signal?: AbortSignal;
};

export async function uploadMultipart({
	file,
	urls,
	partSize,
	mimeType,
	onProgress,
	signal
}: UploadMultipartParams): Promise<MultipartUploadAttachmentPart[]> {
	const partCount = urls.length;
	const results: MultipartUploadAttachmentPart[] = new Array(partCount);
	const partSent = new Array<number>(partCount).fill(0);
	let lastReported = 0;
	const report = () => {
		if (!onProgress || file.size <= 0) return;
		const sum = partSent.reduce((acc, v) => acc + v, 0);
		const fraction = Math.min(1, sum / file.size);
		if (fraction >= lastReported) {
			lastReported = fraction;
			onProgress(fraction);
		}
	};

	const batchController = new AbortController();
	const onExternalAbort = () => batchController.abort();
	if (signal) {
		if (signal.aborted) throw new PartUploadError('Upload aborted', false);
		signal.addEventListener('abort', onExternalAbort, { once: true });
	}

	let nextIndex = 0;
	let firstError: unknown;
	const worker = async () => {
		while (!batchController.signal.aborted && !firstError) {
			const index = nextIndex++;
			if (index >= partCount) return;
			const offset = index * partSize;
			const end = index === partCount - 1 ? file.size : offset + partSize;
			const chunk = file.slice(offset, end);

			let lastErr: unknown;
			for (let attempt = 1; attempt <= MULTIPART_PART_ATTEMPTS; attempt++) {
				try {
					const etag = await putFilePartToPresignedUrl(
						urls[index],
						chunk,
						mimeType,
						onProgress
							? (loaded) => {
									partSent[index] = loaded;
									report();
								}
							: undefined,
						batchController.signal
					);
					results[index] = { part_number: index + 1, e_tag: etag };
					lastErr = undefined;
					break;
				} catch (err) {
					lastErr = err;
					partSent[index] = 0;
					const retryable = err instanceof PartUploadError ? err.retryable : !batchController.signal.aborted;
					if (!retryable || attempt >= MULTIPART_PART_ATTEMPTS || batchController.signal.aborted) {
						break;
					}
					try {
						await waitPartRetry(1000 * 2 ** (attempt - 1), batchController.signal);
					} catch {
						break;
					}
				}
			}
			if (lastErr) {
				if (!firstError) {
					firstError = lastErr;
					batchController.abort();
				}
				return;
			}
		}
	};

	try {
		const workerCount = Math.min(MULTIPART_PART_CONCURRENCY, partCount);
		await Promise.all(Array.from({ length: workerCount }, () => worker()));
		if (firstError) throw firstError;
		if (batchController.signal.aborted) throw new PartUploadError('Upload aborted', false);
		return results.sort((a, b) => a.part_number - b.part_number);
	} finally {
		signal?.removeEventListener('abort', onExternalAbort);
	}
}

export type PresignWithHashRequest = {
	filename: string;
	filetype?: string;
	size?: number;
	width?: number;
	height?: number;
	part_count?: number;
	channel_id?: string;
	transcode_hls?: boolean;
};

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const PRESIGN_TIMEOUT_MS = 15_000;

export async function presignAttachmentWithHash(
	client: Client,
	session: ApiSession,
	request: PresignWithHashRequest,
	sha256Hex?: string
): Promise<ApiUploadAttachment & { deduped?: boolean }> {
	const apiOrigin = sha256Hex && SHA256_HEX_RE.test(sha256Hex) ? allowedApiUrl(session)?.replace(/\/+$/, '') : undefined;
	if (apiOrigin && session?.token && sha256Hex) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), PRESIGN_TIMEOUT_MS);
		try {
			const body = UploadAttachmentRequest.encode(UploadAttachmentRequest.fromPartial(request)).finish();
			const response = await fetch(`${apiOrigin}/mezon.api.Mezon/UploadAttachmentFile`, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${session.token}`,
					Accept: 'application/proto',
					'Content-Type': 'application/proto',
					'X-Content-SHA256': sha256Hex.toLowerCase()
				},
				body: body as BodyInit,
				signal: controller.signal
			});
			if (response.ok) {
				const bytes = new Uint8Array(await response.arrayBuffer());
				const decoded = UploadAttachment.decode(bytes) as ApiUploadAttachment;
				const deduped = response.headers.get('X-Upload-Dedup') === '1' || !decoded.url;
				return { ...decoded, deduped };
			}
		} catch {
			// Fall back to SDK client RPC below.
		} finally {
			clearTimeout(timer);
		}
	}
	return client.uploadAttachmentFile(session, request);
}

export async function presignMultipartWithHash(
	client: Client,
	session: ApiSession,
	request: PresignWithHashRequest,
	sha256Hex?: string
): Promise<{ filename: string; urls: string[]; upload_id: string; type_cdn: number; deduped?: boolean }> {
	const apiOrigin = sha256Hex && SHA256_HEX_RE.test(sha256Hex) ? allowedApiUrl(session)?.replace(/\/+$/, '') : undefined;
	if (apiOrigin && session?.token && sha256Hex) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), PRESIGN_TIMEOUT_MS);
		try {
			const body = UploadAttachmentRequest.encode(UploadAttachmentRequest.fromPartial(request)).finish();
			const response = await fetch(`${apiOrigin}/mezon.api.Mezon/MultipartUploadAttachmentFileStart`, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${session.token}`,
					Accept: 'application/proto',
					'Content-Type': 'application/proto',
					'X-Content-SHA256': sha256Hex.toLowerCase()
				},
				body: body as BodyInit,
				signal: controller.signal
			});
			if (response.ok) {
				const bytes = new Uint8Array(await response.arrayBuffer());
				const decoded = MultipartUploadAttachment.decode(bytes);
				const deduped = response.headers.get('X-Upload-Dedup') === '1' || !decoded.urls?.length;
				return {
					filename: decoded.filename,
					urls: decoded.urls,
					upload_id: decoded.upload_id,
					type_cdn: decoded.type_cdn,
					deduped
				};
			}
		} catch {
			// Fall back to SDK client RPC below.
		} finally {
			clearTimeout(timer);
		}
	}
	return client.multipartUploadAttachmentFile(session, request);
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
			const thumbPromise = isVideo ? resolveThumbnailForUpload(client, session, file, true, index, channelId) : Promise.resolve(file.thumbnail);

			const bodyPromise: Promise<ApiMessageAttachment> = (async () => {
				if (file.size >= MULTIPART_MIN_FILE_SIZE) {
					const partSize = adaptiveMultipartPartSize(file.size);
					const start = await client.multipartUploadAttachmentFile(session, {
						filename,
						filetype: fileType,
						height: file.height,
						size: file.size,
						width: file.width,
						part_count: multipartPartCount(file.size, partSize),
						channel_id: channelId
					});

					if (!start.upload_id || !start.urls?.length) {
						if (!start.filename) throw new Error('Multipart upload is missing its stored filename');
						return {
							url: getCdnFileUrl(start.type_cdn, start.filename),
							filetype: shortFileType,
							size: file.size,
							filename,
							height: file.height,
							width: file.width
						};
					}

					const uploadMultipartFiles = await uploadMultipart({
						file,
						urls: start.urls,
						partSize,
						mimeType: fileType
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
					return {
						url: getCdnFileUrl(typeCdn, storedFilename),
						filetype: shortFileType,
						size: file.size,
						filename,
						height: file.height,
						width: file.width
					};
				}

				return uploadFile(
					client,
					session,
					filePath,
					shortFileType,
					file.size,
					file,
					originalFilename,
					file.width,
					file.height,
					isVideo ? undefined : file.thumbnail,
					channelId
				);
			})();

			const [thumbnail, bodyResult] = await Promise.all([thumbPromise, bodyPromise]);
			resolve({ ...bodyResult, thumbnail: thumbnail ?? bodyResult.thumbnail });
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
		const profileBase = options?.preserveContentType ? coverProfileReadBase(data.url) : process.env.NX_PROFILE_IMG_URL;
		return {
			filename: originalFilename,
			url: `${profileBase}/${data.filename}`,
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

function coverProfileReadBase(uploadUrl?: string) {
	try {
		switch (new URL(uploadUrl || '').hostname) {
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
