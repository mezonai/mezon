import { presignedUrlExpiry } from '@mezon/transport';
import type { ApiMessageAttachment, ApiSession, Client } from 'mezon-js';
import type { PreSendMediaAttachment } from '../types';
import { Foreman } from './foreman';
import { generatePathAttachments, getPresignUploadKey, putAttachmentFile, type FinishMultipartFn, type PreparedAttachment } from './presignUpload';

export const EAGER_UPLOAD_CONCURRENCY = 2;

export type EagerProgressListener = (key: string, fraction: number) => void;

export type EagerUploadEntry = {
	draftId: string;
	channelId: string;
	ingest: boolean;
	controller: AbortController;
	preparedPromise: Promise<PreparedAttachment | undefined>;
	uploadPromise: Promise<boolean>;
	started: boolean;
	done: boolean;
	failed: boolean;
	expiresAt: number;
	subscribeProgress: (listener: EagerProgressListener) => () => void;
};

const EAGER_EXPIRY_SAFETY_MARGIN_MS = 60_000;
const EAGER_UPLOAD_CAP = 32;
const NUMERIC_CHANNEL_ID_RE = /^\d+$/;
const eagerUploads = new Map<string, EagerUploadEntry>();
let eagerUploadForeman = new Foreman(EAGER_UPLOAD_CONCURRENCY);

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

	const queueForeman = eagerUploadForeman;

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
		const progressListeners = new Set<EagerProgressListener>();
		let lastProgress: { key: string; fraction: number } | undefined;
		let resolvePrepared!: (value: PreparedAttachment | undefined) => void;
		let resolveUpload!: (ok: boolean) => void;
		const preparedPromise = new Promise<PreparedAttachment | undefined>((resolve) => {
			resolvePrepared = resolve;
		});
		const uploadPromise = new Promise<boolean>((resolve) => {
			resolveUpload = resolve;
		});

		const entry: EagerUploadEntry = {
			draftId,
			channelId,
			ingest,
			controller,
			preparedPromise,
			uploadPromise,
			started: false,
			done: false,
			failed: false,
			expiresAt: Infinity,
			subscribeProgress: (listener) => {
				if (entry.done || entry.failed) {
					return () => undefined;
				}
				progressListeners.add(listener);
				if (lastProgress) {
					listener(lastProgress.key, lastProgress.fraction);
				}
				return () => {
					progressListeners.delete(listener);
				};
			}
		};
		eagerUploads.set(draftId, entry);

		const runQueued = async () => {
			await queueForeman.requestWorker();
			try {
				if (controller.signal.aborted || entry.failed) {
					entry.failed = true;
					resolvePrepared(undefined);
					resolveUpload(false);
					return;
				}
				entry.started = true;
				let prepared: PreparedAttachment | undefined;
				try {
					const [first] = await generatePathAttachments(client, session, [attachment], channelId, ingest);
					if (!first || controller.signal.aborted) {
						entry.failed = true;
						resolvePrepared(undefined);
						resolveUpload(false);
						return;
					}
					const urlForExpiry = first.uploadPath ?? first.multipart?.urls?.[0];
					if (urlForExpiry) {
						entry.expiresAt = presignedUrlExpiry(urlForExpiry) ?? Infinity;
					}
					prepared = first;
					resolvePrepared(prepared);
				} catch {
					entry.failed = true;
					resolvePrepared(undefined);
					resolveUpload(false);
					return;
				}

				if (prepared.deduped || (!prepared.uploadPath && !prepared.multipart)) {
					entry.done = true;
					resolveUpload(true);
					return;
				}
				try {
					const ok = await putAttachmentFile(
						prepared,
						sourceFile,
						prepared.uploadPath ?? '',
						(key, fraction) => {
							lastProgress = { key, fraction };
							progressListeners.forEach((listener) => listener(key, fraction));
						},
						undefined,
						finishMultipart,
						controller.signal
					);
					if (ok && !controller.signal.aborted) {
						entry.done = true;
						resolveUpload(true);
						return;
					}
					entry.failed = true;
					resolveUpload(false);
				} catch {
					entry.failed = true;
					resolveUpload(false);
				}
			} finally {
				progressListeners.clear();
				queueForeman.releaseWorker();
				if (entry.failed && eagerUploads.get(draftId) === entry) {
					eagerUploads.delete(draftId);
				}
			}
		};

		void runQueued();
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
	if (!entry.started) {
		entry.failed = true;
		entry.controller.abort();
		return undefined;
	}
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
		entry.failed = true;
		entry.controller.abort();
	}
	eagerUploads.clear();
	eagerUploadForeman = new Foreman(EAGER_UPLOAD_CONCURRENCY);
}
