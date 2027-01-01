import { presignedUrlExpiry } from '@mezon/transport';
import type { ApiMessageAttachment, ApiSession, Client } from 'mezon-js';
import type { PreSendMediaAttachment } from '../types';
import { generatePathAttachments, getPresignUploadKey, putAttachmentFile, type FinishMultipartFn, type PreparedAttachment } from './presignUpload';

export type EagerUploadEntry = {
	draftId: string;
	channelId: string;
	ingest: boolean;
	controller: AbortController;
	preparedPromise: Promise<PreparedAttachment | undefined>;
	uploadPromise: Promise<boolean>;
	done: boolean;
	failed: boolean;
	expiresAt: number;
};

const EAGER_EXPIRY_SAFETY_MARGIN_MS = 60_000;
const EAGER_UPLOAD_CAP = 32;
const NUMERIC_CHANNEL_ID_RE = /^\d+$/;
const eagerUploads = new Map<string, EagerUploadEntry>();

export function startEagerPreUploads(params: {
	client?: Client | null;
	session?: ApiSession | null;
	channelId?: string;
	attachments: ApiMessageAttachment[];
	ingest?: boolean;
	finishMultipart?: FinishMultipartFn;
}): void {
	const { client, session, channelId, attachments, ingest = false, finishMultipart } = params;
	if (!client || !session || !channelId || !NUMERIC_CHANNEL_ID_RE.test(channelId) || channelId === '0' || !attachments?.length) {
		return;
	}

	for (const attachment of attachments) {
		const pre = attachment as PreSendMediaAttachment;
		const draftId = pre._draftUploadId;
		const sourceFile = pre._sourceFile;
		if (!draftId || !sourceFile || eagerUploads.has(draftId)) {
			continue;
		}
		if (eagerUploads.size >= EAGER_UPLOAD_CAP) {
			const oldestKey = eagerUploads.keys().next().value;
			if (oldestKey !== undefined) {
				cancelEagerPreUpload(oldestKey);
			}
		}
		const controller = new AbortController();
		const entry: EagerUploadEntry = {
			draftId,
			channelId,
			ingest,
			controller,
			preparedPromise: Promise.resolve(undefined),
			uploadPromise: Promise.resolve(false),
			done: false,
			failed: false,
			expiresAt: Infinity
		};
		eagerUploads.set(draftId, entry);

		const preparedPromise = generatePathAttachments(client, session, [attachment], channelId, ingest)
			.then(([prepared]) => {
				if (!prepared || controller.signal.aborted) {
					entry.failed = true;
					return undefined;
				}
				const urlForExpiry = prepared.uploadPath ?? prepared.multipart?.urls?.[0];
				if (urlForExpiry) {
					entry.expiresAt = presignedUrlExpiry(urlForExpiry) ?? Infinity;
				}
				return prepared;
			})
			.catch(() => {
				entry.failed = true;
				return undefined;
			});

		const uploadPromise = preparedPromise.then(async (prepared) => {
			if (!prepared || controller.signal.aborted) {
				entry.failed = true;
				return false;
			}
			if (prepared.deduped) {
				entry.done = true;
				return true;
			}
			if (!prepared.uploadPath && !prepared.multipart) {
				entry.done = true;
				return true;
			}
			try {
				const ok = await putAttachmentFile(
					prepared,
					sourceFile,
					prepared.uploadPath ?? '',
					undefined,
					undefined,
					finishMultipart,
					controller.signal
				);
				if (ok && !controller.signal.aborted) {
					entry.done = true;
					return true;
				}
				entry.failed = true;
				return false;
			} catch {
				entry.failed = true;
				return false;
			}
		});

		entry.preparedPromise = preparedPromise;
		entry.uploadPromise = uploadPromise;
		void uploadPromise.then(() => {
			if (entry.failed && eagerUploads.get(draftId) === entry) {
				eagerUploads.delete(draftId);
			}
		});
	}
}

export function cancelEagerPreUpload(draftId?: string): void {
	if (!draftId) return;
	const entry = eagerUploads.get(draftId);
	if (!entry) return;
	entry.failed = true;
	entry.controller.abort();
	eagerUploads.delete(draftId);
}

export function cancelChannelEagerPreUploads(channelId?: string): void {
	if (!channelId) return;
	for (const [draftId, entry] of Array.from(eagerUploads.entries())) {
		if (entry.channelId === channelId) {
			cancelEagerPreUpload(draftId);
		}
	}
}

export function consumeEagerPreUpload(draftId: string | undefined, channelId: string, wantIngest?: boolean): EagerUploadEntry | undefined {
	if (!draftId) return undefined;
	const entry = eagerUploads.get(draftId);
	if (!entry) return undefined;
	eagerUploads.delete(draftId);
	if (entry.channelId !== channelId || entry.failed || entry.controller.signal.aborted) {
		entry.controller.abort();
		return undefined;
	}
	if (wantIngest !== undefined && entry.ingest !== wantIngest) {
		entry.controller.abort();
		return undefined;
	}
	if (!entry.done && Date.now() >= entry.expiresAt - EAGER_EXPIRY_SAFETY_MARGIN_MS) {
		entry.controller.abort();
		return undefined;
	}
	return entry;
}

export function getEagerUploadKey(prepared?: PreparedAttachment): string | undefined {
	return getPresignUploadKey(prepared?.uploadName);
}

export function clearEagerPreUploadsForTest(): void {
	for (const entry of eagerUploads.values()) {
		entry.controller.abort();
	}
	eagerUploads.clear();
}
