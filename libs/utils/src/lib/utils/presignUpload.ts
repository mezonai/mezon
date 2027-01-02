import {
	MULTIPART_PART_SIZE,
	getCdnFileUrl,
	getFileIngestUrl,
	isFileIngestCandidate,
	isFileIngestStored,
	multipartPartCount,
	uploadFileToPath,
	uploadMultipart,
	uploadToFileIngest
} from '@mezon/transport';
import type { ApiMessageAttachment, ApiMessageMention, ApiSession, Client } from 'mezon-js';
import type { IMessageSendPayload } from '../types';
import { AttachmentTypeUpload, ETypeLinkMedia } from '../types';
import { isMezonMediaUrl, isTenorUrl } from './urlSanitization';
import { wantsHlsTranscode } from './videoSource';

export { presignedUrlExpiry } from '@mezon/transport';

export const PRESIGN_MULTIPART_MIN_FILE_SIZE = 16 * 1024 * 1024;

export type PreparedMultipartPlan = {
	uploadId: string;
	urls: string[];
	filename: string;
	partSize: number;
	mimeType: string;
};

export type FinishMultipartFn = (request: {
	filename: string;
	upload_id: string;
	parts: { part_number: number; e_tag: string }[];
}) => Promise<unknown>;

type PreparedAttachment = ApiMessageAttachment & {
	uploadPath?: string;
	uploadName?: string;
	ingestUrl?: string;
	multipart?: PreparedMultipartPlan;
};

export function getPresignUploadKey(uploadName?: string): string | undefined {
	return uploadName?.split('/').pop()?.split('.')[0];
}

export function getPresignIngestKeys(attachments: PreparedAttachment[] = []): string[] {
	return attachments.flatMap((attachment) => {
		const key = getPresignUploadKey(attachment.uploadName);
		return key && attachment.ingestUrl ? [key] : [];
	});
}

export async function getStoredIngestKeys(attachments: PreparedAttachment[] = []): Promise<string[]> {
	const keys = await Promise.all(
		attachments.map(async (attachment) => {
			const key = getPresignUploadKey(attachment.uploadName);
			return key && attachment.ingestUrl && (await isFileIngestStored(attachment.ingestUrl)) ? [key] : [];
		})
	);
	return keys.flat();
}

export async function putAttachmentFile(
	attachment: PreparedAttachment,
	file: Blob,
	presignedUrl: string,
	onProgress?: (key: string, fraction: number) => void,
	onSent?: () => void,
	finishMultipart?: FinishMultipartFn
): Promise<boolean> {
	const { ingestUrl, multipart } = attachment;
	const key = getPresignUploadKey(attachment.uploadName);
	if (multipart) {
		if (!finishMultipart) {
			throw new Error('Multipart upload requires finishMultipart handler');
		}
		const parts = await uploadMultipart({
			file,
			urls: multipart.urls,
			partSize: multipart.partSize,
			mimeType: multipart.mimeType,
			onProgress: (fraction) => key && onProgress?.(key, fraction)
		});
		onSent?.();
		await finishMultipart({
			filename: multipart.filename,
			upload_id: multipart.uploadId,
			parts
		});
		return true;
	}
	if (!ingestUrl) return Boolean(await uploadFileToPath(presignedUrl, file, file.size));
	await uploadToFileIngest(file, presignedUrl, ingestUrl, (fraction) => key && onProgress?.(key, fraction), onSent);
	return true;
}

type PresignedAttachmentData = { filename?: string; url?: string; type_cdn?: number };

async function requestMultipartUpload(
	client: Client,
	session: ApiSession,
	params: {
		filename: string;
		filetype: AttachmentTypeUpload;
		size: number;
		width?: number;
		height?: number;
		channelId?: string;
		mimeType: string;
		acceptSingleUrl?: boolean;
		warningMessage: string;
	}
): Promise<{ multipartPlan?: PreparedMultipartPlan; data?: PresignedAttachmentData }> {
	if (params.size < PRESIGN_MULTIPART_MIN_FILE_SIZE || typeof client.multipartUploadAttachmentFile !== 'function') {
		return {};
	}
	const expectedPartCount = multipartPartCount(params.size);
	try {
		const start = await client.multipartUploadAttachmentFile(session, {
			filename: params.filename,
			filetype: params.filetype,
			size: params.size,
			width: params.width,
			height: params.height,
			channel_id: params.channelId,
			part_count: expectedPartCount,
			transcode_hls: wantsHlsTranscode(params.filename)
		});
		if (start?.upload_id && start.filename && Array.isArray(start.urls) && start.urls.length === expectedPartCount) {
			return {
				multipartPlan: {
					uploadId: start.upload_id,
					urls: start.urls,
					filename: start.filename,
					partSize: MULTIPART_PART_SIZE,
					mimeType: params.mimeType
				},
				data: {
					filename: start.filename,
					url: start.urls[0],
					type_cdn: start.type_cdn
				}
			};
		}
		if (params.acceptSingleUrl && start?.filename && Array.isArray(start.urls) && start.urls.length === 1 && !start.upload_id && start.urls[0]) {
			return {
				data: {
					filename: start.filename,
					url: start.urls[0],
					type_cdn: start.type_cdn
				}
			};
		}
	} catch (error) {
		console.warn(params.warningMessage, error);
	}
	return {};
}

export async function generatePathAttachments(
	client: Client,
	session: ApiSession,
	attachments: Array<ApiMessageAttachment>,
	channelId?: string,
	ingest = false
) {
	const result = await Promise.all(
		attachments.map(async (attach) => {
			const nonDirectAttachments = !isTenorUrl(attach.url) && !isMezonMediaUrl(attach.url);

			if (!nonDirectAttachments) {
				return attach;
			}
			try {
				const uploadName = (attach.filename || '').replace(/[^a-zA-Z0-9.]/g, '_');
				const isVideoTsMime = Boolean(attach.filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE));
				const fileType = attach.filetype?.includes(AttachmentTypeUpload.image)
					? AttachmentTypeUpload.image
					: (attach.filetype?.includes(AttachmentTypeUpload.video) && !isVideoTsMime) || wantsHlsTranscode(uploadName)
						? AttachmentTypeUpload.video
						: attach.filetype?.includes(AttachmentTypeUpload.audio)
							? AttachmentTypeUpload.audio
							: AttachmentTypeUpload.doc;
				const size = attach.size ?? 0;
				const willUseIngest = Boolean(ingest && isFileIngestCandidate({ type: fileType, name: attach.filename, size }));
				const mimeType = attach.filetype || fileType || 'application/octet-stream';
				let multipartPlan: PreparedMultipartPlan | undefined;
				let data: PresignedAttachmentData | undefined;

				if (!willUseIngest) {
					const started = await requestMultipartUpload(client, session, {
						filename: uploadName,
						filetype: fileType,
						size,
						width: attach.width,
						height: attach.height,
						channelId,
						mimeType,
						acceptSingleUrl: true,
						warningMessage: 'Multipart presign failed, falling back to single PUT:'
					});
					multipartPlan = started.multipartPlan;
					data = started.data;
				}

				if (!data) {
					data = await client.uploadAttachmentFile(session, {
						filename: uploadName,
						filetype: fileType,
						size: attach.size,
						width: attach.width,
						height: attach.height,
						channel_id: channelId,
						transcode_hls: wantsHlsTranscode(uploadName) && !willUseIngest
					});
				}

				const ingestUrl = !multipartPlan && ingest ? getFileIngestUrl(data.url, { type: fileType, name: attach.filename, size }) : undefined;

				if (willUseIngest && !ingestUrl) {
					const fallback = await requestMultipartUpload(client, session, {
						filename: uploadName,
						filetype: fileType,
						size,
						width: attach.width,
						height: attach.height,
						channelId,
						mimeType,
						warningMessage: 'Multipart presign fallback after unmapped ingest failed, using single PUT:'
					});
					if (fallback.multipartPlan && fallback.data) {
						multipartPlan = fallback.multipartPlan;
						data = fallback.data;
					}
				}

				// The poster is uploaded HERE, before the message is posted, and its url
				// is published only once the object is actually on the CDN. It used to
				// ride along after the main file, with its result thrown away — so a
				// failed poster PUT left every client pointing at an object that was
				// never written, and one imgproxy miss on that url is cached for a
				// week. It is a few tens of kilobytes; paying for it up front is what
				// makes the url on the wire a promise the sender has already kept.
				let thumbnail = attach.thumbnail?.startsWith('blob:') ? undefined : attach.thumbnail;
				const thumbnailBlob = (attach as File & { _thumbnailBlob?: Blob })?._thumbnailBlob;
				if (attach.filetype?.startsWith('video') && thumbnailBlob) {
					const ms = Date.now();
					const filename = `${ms}_thumbnail.${thumbnailBlob.type === 'image/png' ? 'png' : 'jpg'}`;
					const presignedThumbnail = await client
						.uploadAttachmentFile(session, {
							filename,
							filetype: thumbnailBlob.type,
							size: thumbnailBlob.size,
							channel_id: channelId
						})
						.catch(() => undefined);
					if (
						presignedThumbnail?.url &&
						presignedThumbnail.filename &&
						(await uploadFileToPath(presignedThumbnail.url, thumbnailBlob, thumbnailBlob.size))
					) {
						thumbnail = getCdnFileUrl(presignedThumbnail.type_cdn, presignedThumbnail.filename);
					}
				}

				return {
					...attach,
					filetype: fileType,
					filename: attach.filename,
					uploadName: data.filename,
					url: getCdnFileUrl(data.type_cdn, data.filename),
					uploadPath: data.url,
					ingestUrl,
					...(multipartPlan ? { multipart: multipartPlan } : {}),
					thumbnail
				};
			} catch (error) {
				console.error('error: ', error);
				throw error;
			}
		})
	);

	return result.filter((attachment) => Boolean(attachment) && attachment !== null) as PreparedAttachment[];
}

export type PendingUpload = {
	messageId: string;
	userId: string;
	clanId: string;
	channelId: string;
	mode: number;
	isPublic: boolean;
	content: IMessageSendPayload;
	mentions?: ApiMessageMention[];
	attachments: PreparedAttachment[];
	createTimeSeconds: number;
	aliveAt: number;
	presignFinish?: string[];
	uploadedKeys?: string[];
	files?: (Blob | undefined)[];
};

let pendingUploadDb: Promise<IDBDatabase> | undefined;

function pendingUploadRequest<T>(storeNames: string[], mode: IDBTransactionMode, run: (...stores: IDBObjectStore[]) => IDBRequest<T>): Promise<T> {
	pendingUploadDb ??= new Promise((resolve, reject) => {
		const request = indexedDB.open('mezon_pending_uploads', 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore('meta', { keyPath: 'messageId' });
			request.result.createObjectStore('files');
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	return pendingUploadDb.then(
		(db) =>
			new Promise<T>((resolve, reject) => {
				const transaction = db.transaction(storeNames, mode);
				const request = run(...storeNames.map((name) => transaction.objectStore(name)));
				transaction.oncomplete = () => resolve(request.result);
				transaction.onabort = () => reject(transaction.error);
			})
	);
}

export function savePendingUpload(upload: PendingUpload, files: (Blob | undefined)[]) {
	return Promise.all([
		pendingUploadRequest(['meta'], 'readwrite', (meta) => meta.put(upload)),
		pendingUploadRequest(['files'], 'readwrite', (store) => store.put(files, upload.messageId))
	]);
}

export function updatePendingUpload(messageId: string, changes: Partial<PendingUpload> = {}) {
	return pendingUploadRequest(changes.presignFinish ? ['meta', 'files'] : ['meta'], 'readwrite', (meta, files) => {
		files?.delete(messageId);
		const request = meta.get(messageId);
		request.onsuccess = () => {
			if (!request.result) return;
			const mergedUploadedKeys = changes.uploadedKeys
				? Array.from(new Set([...(request.result.uploadedKeys ?? []), ...changes.uploadedKeys]))
				: request.result.uploadedKeys;
			meta.put({
				...request.result,
				...changes,
				...(mergedUploadedKeys !== undefined ? { uploadedKeys: mergedUploadedKeys } : {}),
				aliveAt: Date.now()
			});
		};
		return request;
	});
}

export function deletePendingUpload(messageId: string) {
	return pendingUploadRequest(['meta', 'files'], 'readwrite', (meta, files) => {
		files.delete(messageId);
		return meta.delete(messageId);
	});
}

export function clearPendingUploads() {
	return pendingUploadRequest(['meta', 'files'], 'readwrite', (meta, files) => {
		files.clear();
		return meta.clear();
	});
}

export function getPendingUploads(): Promise<PendingUpload[]> {
	return pendingUploadRequest<PendingUpload[]>(['meta'], 'readonly', (meta) => meta.getAll());
}

export async function getPendingUpload(messageId: string): Promise<PendingUpload | undefined> {
	const upload = await pendingUploadRequest<PendingUpload | undefined>(['meta'], 'readonly', (meta) => meta.get(messageId));
	return (
		upload && {
			...upload,
			files: await pendingUploadRequest<(Blob | undefined)[] | undefined>(['files'], 'readonly', (files) => files.get(messageId))
		}
	);
}

export function holdPendingUploadLock(messageId: string): Promise<(() => void) | undefined> {
	if (typeof navigator === 'undefined' || !navigator.locks) return Promise.resolve(() => undefined);
	return new Promise((resolve) => {
		navigator.locks
			.request(`mezon_pending_upload_${messageId}`, { ifAvailable: true }, (lock) =>
				lock ? new Promise<void>((release) => resolve(release)) : resolve(undefined)
			)
			.catch(() => resolve(() => undefined));
	});
}
