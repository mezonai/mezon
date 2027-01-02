import {
	adaptiveMultipartPartSize,
	getCdnFileUrl,
	getFileIngestUrl,
	isFileIngestCandidate,
	isFileIngestStored,
	multipartPartCount,
	presignAttachmentWithHash,
	presignMultipartWithHash,
	uploadFileToPath,
	uploadMultipart,
	uploadToFileIngest
} from '@mezon/transport';
import type { ApiMessageAttachment, ApiMessageMention, ApiSession, ApiUploadAttachment, Client } from 'mezon-js';
import type { MultipartUploadAttachmentPart } from 'mezon-js-protobuf';
import type { IMessageSendPayload, PreSendMediaAttachment } from '../types';
import { AttachmentTypeUpload, ETypeLinkMedia } from '../types';
import { computeFileSha256Hex } from './contentHash';
import { isMezonMediaUrl, isTenorUrl } from './urlSanitization';
import { wantsHlsTranscode } from './videoSource';

export const PRESIGN_MULTIPART_MIN_FILE_SIZE = 8 * 1024 * 1024;

export type PreparedMultipartPlan = {
	uploadId: string;
	urls: string[];
	partSize: number;
	filename: string;
	mimeType: string;
};

export type FinishMultipartFn = (uploadId: string, parts: MultipartUploadAttachmentPart[], filename: string) => Promise<void>;

export type PreparedAttachment = ApiMessageAttachment & {
	uploadPath?: string;
	uploadName?: string;
	ingestUrl?: string;
	multipart?: PreparedMultipartPlan;
	deduped?: boolean;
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

const FINISHED_PRESIGN_KEYS_CAP = 4096;
const finishedPresignKeys = new Set<string>();

export function markPresignKeyUploaded(key?: string): void {
	if (!key) return;
	if (finishedPresignKeys.has(key)) return;
	if (finishedPresignKeys.size >= FINISHED_PRESIGN_KEYS_CAP) {
		const oldest = finishedPresignKeys.values().next().value;
		if (oldest !== undefined) finishedPresignKeys.delete(oldest);
	}
	finishedPresignKeys.add(key);
}

export function isPresignKeyUploaded(key?: string): boolean {
	return Boolean(key && finishedPresignKeys.has(key));
}

export function clearFinishedPresignKeysForTest(): void {
	finishedPresignKeys.clear();
}

export async function putAttachmentFile(
	attachment: PreparedAttachment,
	file: Blob,
	presignedUrl: string,
	onProgress?: (key: string, fraction: number) => void,
	onSent?: () => void,
	finishMultipart?: FinishMultipartFn,
	signal?: AbortSignal
): Promise<boolean> {
	const key = getPresignUploadKey(attachment.uploadName);
	if (key && finishedPresignKeys.has(key)) {
		onProgress?.(key, 1);
		onSent?.();
		return true;
	}
	if (attachment.deduped) {
		if (key) {
			markPresignKeyUploaded(key);
			onProgress?.(key, 1);
		}
		onSent?.();
		return true;
	}
	if (attachment.multipart) {
		if (!finishMultipart) {
			throw new Error('Multipart finish callback is required');
		}
		const parts = await uploadMultipart({
			file,
			urls: attachment.multipart.urls,
			partSize: attachment.multipart.partSize,
			mimeType: attachment.multipart.mimeType,
			onProgress: (fraction) => key && onProgress?.(key, fraction),
			signal
		});
		await finishMultipart(attachment.multipart.uploadId, parts, attachment.multipart.filename);
		markPresignKeyUploaded(key);
		onSent?.();
		return true;
	}
	const { ingestUrl } = attachment;
	if (!ingestUrl) {
		const progressCb = onProgress ? (fraction: number) => key && onProgress(key, fraction) : undefined;
		const ok = Boolean(await uploadFileToPath(presignedUrl, file, file.size, progressCb, signal));
		if (ok) {
			markPresignKeyUploaded(key);
			onSent?.();
		}
		return ok;
	}
	await uploadToFileIngest(file, presignedUrl, ingestUrl, (fraction) => key && onProgress?.(key, fraction), onSent, signal);
	markPresignKeyUploaded(key);
	return true;
}

export async function generatePathAttachments(
	client: Client,
	session: ApiSession,
	attachments: Array<ApiMessageAttachment>,
	channelId?: string,
	ingest = false
) {
	const items = attachments.map((attach, index) => {
		const nonDirect = !isTenorUrl(attach.url) && !isMezonMediaUrl(attach.url);
		const uploadName = (attach.filename || '').replace(/[^a-zA-Z0-9.]/g, '_');
		const isVideoTsMime = Boolean(attach.filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE));
		const fileType = attach.filetype?.includes(AttachmentTypeUpload.image)
			? AttachmentTypeUpload.image
			: (attach.filetype?.includes(AttachmentTypeUpload.video) && !isVideoTsMime) || wantsHlsTranscode(uploadName)
				? AttachmentTypeUpload.video
				: attach.filetype?.includes(AttachmentTypeUpload.audio)
					? AttachmentTypeUpload.audio
					: AttachmentTypeUpload.doc;
		const ingestCandidate = ingest && isFileIngestCandidate({ type: fileType, name: attach.filename, size: attach.size });
		const transcodeHls = wantsHlsTranscode(uploadName) && !ingestCandidate;
		const sourceFile = (attach as PreSendMediaAttachment)?._sourceFile;
		const size = attach.size ?? sourceFile?.size ?? 0;
		const useMultipart =
			nonDirect && !ingestCandidate && size >= PRESIGN_MULTIPART_MIN_FILE_SIZE && typeof client.multipartUploadAttachmentFile === 'function';
		return { index, attach, nonDirect, uploadName, fileType, ingestCandidate, transcodeHls, sourceFile, size, useMultipart };
	});

	// Batch single-PUT attachments when multiple items exist and SDK exposes uploadBatchAttachmentFile.
	const singleBatchItems = items.filter((item) => item.nonDirect && !item.useMultipart);
	const batchResults = new Map<number, ApiUploadAttachment>();
	const batchHasHash = new Set<number>();
	if (singleBatchItems.length >= 2 && typeof client.uploadBatchAttachmentFile === 'function') {
		try {
			const batchHashes = await Promise.all(
				singleBatchItems.map((item) =>
					item.sourceFile && !item.ingestCandidate && !item.transcodeHls
						? computeFileSha256Hex(item.sourceFile)
						: Promise.resolve(undefined)
				)
			);
			const batchResp = await client.uploadBatchAttachmentFile(session, {
				upload_files: singleBatchItems.map((item, i) => ({
					filename: item.uploadName,
					filetype: item.fileType,
					size: item.size,
					width: item.attach.width,
					height: item.attach.height,
					channel_id: channelId,
					transcode_hls: item.transcodeHls,
					...(batchHashes[i] ? { sha256: batchHashes[i] } : {})
				}))
			});
			if (batchResp?.uploaded_files?.length === singleBatchItems.length) {
				singleBatchItems.forEach((item, i) => {
					batchResults.set(item.index, batchResp.uploaded_files[i]);
					if (batchHashes[i]) batchHasHash.add(item.index);
				});
			}
		} catch {
			// Fall back to per-item presign below.
		}
	}

	const result = await Promise.all(
		items.map(async (item) => {
			const { index, attach, nonDirect, uploadName, fileType, ingestCandidate, transcodeHls, sourceFile, size, useMultipart } = item;
			if (!nonDirect) {
				return attach;
			}
			try {
				const thumbnailBlob = (attach as File & { _thumbnailBlob?: Blob })?._thumbnailBlob;
				const thumbPromise: Promise<string | undefined> =
					attach.filetype?.startsWith('video') && thumbnailBlob
						? (async () => {
								const ms = Date.now();
								const thumbName = `${ms}_thumbnail.${thumbnailBlob.type === 'image/png' ? 'png' : 'jpg'}`;
								const presignedThumbnail = await client
									.uploadAttachmentFile(session, {
										filename: thumbName,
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
									return getCdnFileUrl(presignedThumbnail.type_cdn, presignedThumbnail.filename);
								}
								return undefined;
							})()
						: Promise.resolve(attach.thumbnail?.startsWith('blob:') ? undefined : attach.thumbnail);

				const mainPromise = (async (): Promise<PreparedAttachment> => {
					const sha256 =
						sourceFile && !ingestCandidate && !transcodeHls && !batchResults.has(index)
							? await computeFileSha256Hex(sourceFile)
							: undefined;

					if (useMultipart) {
						const partSize = typeof adaptiveMultipartPartSize === 'function' ? adaptiveMultipartPartSize(size) : 10 * 1024 * 1024;
						const partCount =
							typeof multipartPartCount === 'function' ? multipartPartCount(size, partSize) : Math.max(1, Math.ceil(size / partSize));
						const req = {
							filename: uploadName,
							filetype: fileType,
							size,
							width: attach.width,
							height: attach.height,
							part_count: partCount,
							channel_id: channelId,
							transcode_hls: transcodeHls,
							...(sha256 ? { sha256 } : {})
						};
						const started =
							typeof presignMultipartWithHash === 'function'
								? await presignMultipartWithHash(client, session, req, sha256)
								: await client.multipartUploadAttachmentFile(session, req);
						const deduped =
							Boolean((started as { deduped?: boolean }).deduped) ||
							Boolean(sha256 && started.filename && !started.urls?.length && !started.upload_id);
						if (!started.filename) {
							throw new Error('Multipart upload is missing its stored filename');
						}
						if (!deduped && (!started.upload_id || started.urls.length !== partCount)) {
							throw new Error(`Multipart upload returned ${started.urls.length} URLs for ${partCount} parts`);
						}
						return {
							...attach,
							filetype: fileType,
							filename: attach.filename,
							uploadName: started.filename,
							url: getCdnFileUrl(started.type_cdn, started.filename),
							uploadPath: undefined,
							ingestUrl: undefined,
							multipart: deduped
								? undefined
								: {
										uploadId: started.upload_id,
										urls: started.urls,
										partSize,
										filename: started.filename,
										mimeType: sourceFile?.type || attach.filetype || fileType
									},
							deduped
						};
					}

					const preBatched = batchResults.get(index);
					const data = preBatched
						? preBatched
						: typeof presignAttachmentWithHash === 'function'
							? await presignAttachmentWithHash(
									client,
									session,
									{
										filename: uploadName,
										filetype: fileType,
										size,
										width: attach.width,
										height: attach.height,
										channel_id: channelId,
										transcode_hls: transcodeHls,
										...(sha256 ? { sha256 } : {})
									},
									sha256
								)
							: await client.uploadAttachmentFile(session, {
									filename: uploadName,
									filetype: fileType,
									size,
									width: attach.width,
									height: attach.height,
									channel_id: channelId,
									transcode_hls: transcodeHls,
									...(sha256 ? { sha256 } : {})
								});
					const sentHash = preBatched ? batchHasHash.has(index) : Boolean(sha256);
					const deduped = Boolean((data as { deduped?: boolean }).deduped) || Boolean(sentHash && data.filename && !data.url);
					if (!data.filename) {
						throw new Error('Presigned upload is missing its stored filename');
					}
					return {
						...attach,
						filetype: fileType,
						filename: attach.filename,
						uploadName: data.filename,
						url: getCdnFileUrl(data.type_cdn, data.filename),
						uploadPath: deduped ? undefined : data.url,
						ingestUrl: !deduped && ingest ? getFileIngestUrl(data.url, { type: fileType, name: attach.filename, size }) : undefined,
						deduped
					};
				})();

				// Presign + upload the video poster in parallel with the main file presign.
				const [mainPrepared, thumbnail] = await Promise.all([mainPromise, thumbPromise]);
				return {
					...mainPrepared,
					thumbnail: thumbnail ?? (attach.thumbnail?.startsWith('blob:') ? undefined : attach.thumbnail)
				};
			} catch (error) {
				console.error('error: ', error);
				throw error;
			}
		})
	);

	return result.filter((attachment) => Boolean(attachment) && attachment !== null) as (ApiMessageAttachment & {
		uploadPath?: string;
		thumbnail?: string;
		thumbnailUpload?: string;
		uploadName?: string;
		ingestUrl?: string;
		multipart?: PreparedMultipartPlan;
		deduped?: boolean;
	})[];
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
