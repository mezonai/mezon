import { uploadFileToPath } from '../minio';

export const FILE_INGEST_CHUNK_SIZE = 8 * 1024 * 1024;
export const FILE_INGEST_MAX_SIZE = 1024 * 1024 * 1024;
export const FILE_INGEST_TIMEOUT_MS = 10 * 60 * 1000;
export const FILE_INGEST_CONCURRENCY = 4;
const STATUS_POLL_MS = 2000;
const LONG_POLL_FAST_RETURN_MS = 200;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000, 30000];
const RETRY_STATUSES = new Set([408, 500, 503]);
const VIDEO_EXTENSIONS = new Set(['3g2', '3gp', 'avi', 'flv', 'm2ts', 'm4v', 'mkv', 'mov', 'mp4', 'mpeg', 'mpg', 'mts', 'ogv', 'qt', 'webm', 'wmv']);

type ByteRange = [number, number];

interface FileIngestStatus {
	size: number;
	received?: ByteRange[];
	stored: boolean;
	hls: string;
}

export interface FileIngestFile {
	type?: string;
	name?: string;
	size?: number;
}

function ingestBaseUrls(): Map<string, string> {
	const bases = new Map<string, string>();
	for (const pair of (process.env.NX_CHAT_APP_FILE_INGEST ?? '').split(',')) {
		const at = pair.indexOf('=');
		const host = pair.slice(0, at).trim().toLowerCase();
		const base = pair
			.slice(at + 1)
			.trim()
			.replace(/\/+$/, '');
		if (at > 0 && host && /^https?:\/\/[^/?#]+$/i.test(base)) bases.set(host, base);
	}
	return bases;
}

export function isFileIngestCandidate({ type, name, size = 0 }: FileIngestFile): boolean {
	if (type === 'audio' || type?.startsWith('audio/')) return false;
	const dot = name?.lastIndexOf('.') ?? -1;
	const isVideo = Boolean(type?.startsWith('video')) || (dot > 0 && VIDEO_EXTENSIONS.has((name ?? '').slice(dot + 1).toLowerCase()));
	return isVideo && size >= 1 && size <= FILE_INGEST_MAX_SIZE && ingestBaseUrls().size > 0;
}

export function getFileIngestUrl(presignedUrl: string | undefined, file: FileIngestFile): string | undefined {
	const match = presignedUrl && isFileIngestCandidate(file) ? /^https?:\/\/([^/?#]+)(\/.*)$/i.exec(presignedUrl) : null;
	const base = match ? ingestBaseUrls().get(match[1].toLowerCase()) : undefined;
	return match && base ? base + match[2] : undefined;
}

export function appendIngestWaitParam(url: string): string {
	return `${url}${url.includes('?') ? '&' : '?'}wait=1`;
}

export async function moovAfterMdat(file: Blob): Promise<number> {
	let off = 0;
	let mdat = false;
	while (off + 8 <= file.size) {
		const h = new DataView(await file.slice(off, off + 16).arrayBuffer());
		let size = h.getUint32(0);
		const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
		if (size === 1) {
			if (h.byteLength < 16) return -1;
			size = Number(h.getBigUint64(8));
		} else if (size === 0) {
			size = file.size - off;
		}
		if (type === 'moov') return mdat ? off : -1;
		if (type === 'mdat') mdat = true;
		if (size < 8) return -1;
		off += size;
	}
	return -1;
}

function mergeByteRanges(a: ByteRange[], b: ByteRange[]): ByteRange[] {
	const all = [...a, ...b].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
	const merged: ByteRange[] = [];
	for (const [from, to] of all) {
		const prev = merged[merged.length - 1];
		if (!prev || from > prev[1] + 1) {
			merged.push([from, to]);
		} else if (to > prev[1]) {
			prev[1] = to;
		}
	}
	return merged;
}

function rangeFullyHeld(ranges: ByteRange[], first: number, last: number): boolean {
	let cursor = first;
	for (const [from, to] of ranges) {
		if (from > cursor) return false;
		if (to >= cursor) cursor = to + 1;
		if (cursor > last) return true;
	}
	return cursor > last;
}

/** The next chunk the ingest misses: from the start of `moov` to the end first when `moov` follows `mdat`, then from byte 0. */
export function nextFileIngestChunk(size: number, received: ByteRange[], moov: number): ByteRange | undefined {
	return nextFileIngestChunks(size, received, moov, 1)[0];
}

/** Up to `maxCount` non-overlapping missing chunks; keeps `moov` tail chunks strictly ahead of body chunks. */
export function nextFileIngestChunks(size: number, received: ByteRange[], moov: number, maxCount: number, inFlight: ByteRange[] = []): ByteRange[] {
	if (maxCount <= 0 || size <= 0) return [];
	const heldOrFlying = mergeByteRanges(received, inFlight);
	const tailPending = moov > 0 && !rangeFullyHeld(received, moov, size - 1);
	const order: ByteRange[] = tailPending ? [[moov, size - 1]] : moov > 0 ? [[0, moov - 1]] : [[0, size - 1]];
	const out: ByteRange[] = [];
	for (const [first, last] of order) {
		let start = first;
		while (start <= last && out.length < maxCount) {
			let advanced = false;
			for (const [from, to] of heldOrFlying) {
				if (from > start) break;
				if (to >= start) {
					start = to + 1;
					advanced = true;
				}
			}
			if (start > last) break;
			if (advanced) continue;
			const following = heldOrFlying.find(([from]) => from > start);
			const end = Math.min(start + FILE_INGEST_CHUNK_SIZE - 1, last, following ? following[0] - 1 : last);
			out.push([start, end]);
			start = end + 1;
		}
	}
	return out;
}

export function presignedUrlExpiry(url: string): number | undefined {
	const queryStart = url.indexOf('?');
	if (queryStart === -1) return undefined;
	const query = new URLSearchParams(url.slice(queryStart + 1));
	const date = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(query.get('X-Amz-Date') ?? '');
	const rawExpires = query.get('X-Amz-Expires');
	if (!date || rawExpires === null || rawExpires.trim() === '') return undefined;
	const expires = Number(rawExpires);
	if (!Number.isFinite(expires) || expires < 0) return undefined;
	return Date.UTC(+date[1], +date[2] - 1, +date[3], +date[4], +date[5], +date[6]) + expires * 1000;
}

const wait = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(new Error('Upload aborted'));
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(new Error('Upload aborted'));
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal?.addEventListener('abort', onAbort, { once: true });
	});

/**
 * Whether the ingest has stored the original. The ingest finishes an upload on its own once it holds every byte,
 * so a tab that went away while "Finishing" may still have delivered the file.
 */
export async function isFileIngestStored(ingestUrl: string): Promise<boolean> {
	const response = await fetch(ingestUrl, { credentials: 'omit', cache: 'no-store' }).catch(() => undefined);
	if (response?.status !== 200) return false;
	const status = (await response.json().catch(() => undefined)) as FileIngestStatus | undefined;
	return status?.stored === true;
}

function putChunkWithXhr(
	url: string,
	chunk: Blob,
	rangeHeader: string,
	onSentBytes: (loaded: number) => void,
	signal: AbortSignal
): Promise<Response | undefined> {
	return new Promise((resolve) => {
		if (signal.aborted) {
			resolve(undefined);
			return;
		}
		const xhr = new XMLHttpRequest();
		const onAbort = () => xhr.abort();
		const cleanup = () => signal.removeEventListener('abort', onAbort);
		xhr.open('PUT', url);
		xhr.withCredentials = false;
		xhr.setRequestHeader('Content-Range', rangeHeader);
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) onSentBytes(Math.min(chunk.size, Math.max(0, event.loaded)));
		};
		xhr.onload = () => {
			cleanup();
			if (xhr.status < 200 || xhr.status > 599) {
				resolve(undefined);
				return;
			}
			if (xhr.status === 200) {
				onSentBytes(chunk.size);
			}
			const nullBody = xhr.status === 204 || xhr.status === 205 || xhr.status === 304;
			try {
				resolve(new Response(nullBody ? null : xhr.responseText || null, { status: xhr.status }));
			} catch {
				resolve(undefined);
			}
		};
		xhr.onerror = () => {
			cleanup();
			resolve(undefined);
		};
		xhr.onabort = () => {
			cleanup();
			resolve(undefined);
		};
		xhr.ontimeout = () => {
			cleanup();
			resolve(undefined);
		};
		signal.addEventListener('abort', onAbort, { once: true });
		xhr.send(chunk);
	});
}

function countHeldBytes(status: FileIngestStatus, size: number): number {
	return status.stored ? size : (status.received ?? []).reduce((total, [from, to]) => total + to - from + 1, 0);
}

/**
 * Uploads `file` as mezon-streaming-server's docs/protocol/file-ingest.md asks; resolves once the original is stored.
 * `onSent` runs whenever the ingest holds every byte, before the wait for the original to be stored.
 */
export async function uploadToFileIngest(
	file: Blob,
	presignedUrl: string,
	ingestUrl: string,
	onProgress?: (fraction: number) => void,
	onSent?: () => void,
	externalSignal?: AbortSignal
): Promise<void> {
	let timeoutAt = Date.now() + FILE_INGEST_TIMEOUT_MS;
	const expiresAt = presignedUrlExpiry(presignedUrl) ?? Infinity;
	const requireValidUrl = () => {
		if (Date.now() >= expiresAt) throw new Error('The file ingest URL expired');
	};
	const timeoutError = () => new Error('The file ingest timed out');
	const controller = new AbortController();
	const onExternalAbort = () => controller.abort();
	if (externalSignal) {
		if (externalSignal.aborted) {
			controller.abort();
			throw new Error('Upload aborted');
		}
		externalSignal.addEventListener('abort', onExternalAbort, { once: true });
	}
	const remaining = () => {
		if (externalSignal?.aborted) throw new Error('Upload aborted');
		const ms = timeoutAt - Date.now();
		if (ms <= 0) throw timeoutError();
		return ms;
	};
	// Bound stalls in requests, response bodies, direct uploads and polling, not the total upload time.
	const bounded = async <T>(operation: () => Promise<T>): Promise<T> => {
		const ms = remaining();
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			return await Promise.race([
				operation(),
				new Promise<never>((_, reject) => {
					const check = () => {
						if (externalSignal?.aborted) {
							reject(new Error('Upload aborted'));
							controller.abort();
							return;
						}
						const left = timeoutAt - Date.now();
						if (left > 0) {
							timer = setTimeout(check, left);
							return;
						}
						reject(timeoutError());
						controller.abort();
					};
					timer = setTimeout(check, ms);
				})
			]);
		} finally {
			clearTimeout(timer);
		}
	};

	try {
		const size = file.size;
		const moov = await bounded(() => moovAfterMdat(file));
		let status: FileIngestStatus | undefined;
		let receivedBytes = 0;
		let retries = 0;
		let sentNotified = false;
		let useLongPoll = true;
		let lastLongPollFast = false;
		const inFlightSent = new Map<number, number>();
		const useXhr = Boolean(onProgress) && typeof XMLHttpRequest !== 'undefined';

		const reportProgress = () => {
			if (!onProgress || size <= 0) return;
			let extra = 0;
			inFlightSent.forEach((bytes) => {
				extra += bytes;
			});
			onProgress(Math.min(1, (receivedBytes + extra) / size));
		};

		const notifySent = () => {
			if (sentNotified) return;
			sentNotified = true;
			onSent?.();
		};

		const put = ([first, last]: ByteRange, signal: AbortSignal) => {
			const rangeHeader = `bytes ${first}-${last}/${size}`;
			const body = file.slice(first, last + 1);
			if (useXhr) {
				inFlightSent.set(first, 0);
				return bounded(() =>
					putChunkWithXhr(
						ingestUrl,
						body,
						rangeHeader,
						(loaded) => {
							const prev = inFlightSent.get(first) ?? 0;
							if (loaded > prev) {
								inFlightSent.set(first, loaded);
								timeoutAt = Date.now() + FILE_INGEST_TIMEOUT_MS;
								reportProgress();
							}
						},
						signal
					)
				).finally(() => inFlightSent.delete(first));
			}
			return bounded(() =>
				fetch(ingestUrl, {
					method: 'PUT',
					headers: { 'Content-Range': rangeHeader },
					body,
					credentials: 'omit',
					signal
				}).catch(() => undefined)
			);
		};

		const getStatus = async (delayMs: number, longPoll = false): Promise<{ response: Response | undefined; elapsedMs: number }> => {
			if (delayMs > 0) await wait(Math.min(delayMs, remaining()), controller.signal);
			const target = longPoll ? appendIngestWaitParam(ingestUrl) : ingestUrl;
			const reqStart = Date.now();
			const response = await bounded(() =>
				fetch(target, { credentials: 'omit', cache: 'no-store', signal: controller.signal }).catch(() => undefined)
			);
			return { response, elapsedMs: Date.now() - reqStart };
		};

		const accept = async (response: Response, authoritative = false) => {
			const next = (await bounded(() => response.json())) as FileIngestStatus;
			if (next.size !== size) throw new Error('The file ingest reported a different file size');
			const prevHeld = receivedBytes;
			if (authoritative || !status) {
				status = next;
				receivedBytes = countHeldBytes(next, size);
			} else {
				const stored = Boolean(status.stored || next.stored);
				const mergedReceived = stored ? next.received : mergeByteRanges(status.received ?? [], next.received ?? []);
				status = { ...next, stored, ...(mergedReceived ? { received: mergedReceived } : {}) };
				receivedBytes = countHeldBytes(status, size);
			}
			if (receivedBytes > prevHeld) {
				timeoutAt = Date.now() + FILE_INGEST_TIMEOUT_MS;
			}
			reportProgress();
		};

		const restart = () => {
			remaining();
			requireValidUrl();
			status = undefined;
			receivedBytes = 0;
			sentNotified = false;
			inFlightSent.clear();
			onProgress?.(0);
		};

		const fail = (response: Response) => new Error(`The file ingest answered ${response.status}`);

		const uploadDirect = async () => {
			requireValidUrl();
			timeoutAt = Date.now() + FILE_INGEST_TIMEOUT_MS;
			let sent = 0;
			const directProgress = (fraction: number) => {
				if (fraction > sent) {
					sent = fraction;
					timeoutAt = Date.now() + FILE_INGEST_TIMEOUT_MS;
				}
				onProgress?.(fraction);
			};
			const progress = onProgress || typeof XMLHttpRequest !== 'undefined' ? directProgress : undefined;
			if (!(await bounded(() => uploadFileToPath(presignedUrl, file, size, progress, controller.signal)))) {
				throw new Error('The direct upload failed');
			}
		};

		const retryWithStatus = async () => {
			for (;;) {
				if (retries >= RETRY_DELAYS_MS.length) throw new Error('The file ingest is unreachable');
				const { response: answer } = await getStatus(RETRY_DELAYS_MS[retries++], false);
				if (answer?.status === 200) {
					await accept(answer, true);
					return;
				}
				if (answer?.status === 404) {
					restart();
					return;
				}
				if (answer && !RETRY_STATUSES.has(answer.status)) throw fail(answer);
			}
		};

		for (;;) {
			remaining();
			// After a reload, an expired URL may still identify an upload the ingest already started.
			const probeExistingUpload = !status && Date.now() >= expiresAt;
			const batchConcurrency = status ? FILE_INGEST_CONCURRENCY : 1;
			const chunks = probeExistingUpload || status?.stored ? [] : nextFileIngestChunks(size, status?.received ?? [], moov, batchConcurrency);
			if (chunks.length === 0) {
				if (status) {
					notifySent();
					if (status.stored) return;
				}
				const wantLongPoll = Boolean(status) && useLongPoll;
				const delayMs = !status ? 0 : wantLongPoll && !lastLongPollFast ? 0 : STATUS_POLL_MS;
				const { response, elapsedMs } = await getStatus(delayMs, wantLongPoll);
				if (response?.status === 200) {
					await accept(response, true);
					lastLongPollFast = wantLongPoll && !status?.stored && elapsedMs < LONG_POLL_FAST_RETURN_MS;
					retries = 0;
					continue;
				}
				if (wantLongPoll && (response?.status === 400 || response?.status === 403)) {
					useLongPoll = false;
					lastLongPollFast = false;
					continue;
				}
				if (response?.status === 404) {
					restart();
					continue;
				}
				if (response && !RETRY_STATUSES.has(response.status)) throw fail(response);
				await retryWithStatus();
				continue;
			}

			// Send the first chunk serially so 403/503/413 fallbacks never waste 4x bandwidth,
			// then upload up to FILE_INGEST_CONCURRENCY disjoint chunks in parallel.
			const batchController = new AbortController();
			const onMainAbort = () => batchController.abort();
			controller.signal.addEventListener('abort', onMainAbort, { once: true });
			let needDirect = false;
			let hardError: unknown;
			let needRetry = false;
			const pending = new Map<number, { range: ByteRange; promise: Promise<{ key: number; response: Response | undefined }> }>();
			try {
				const inFlightRanges = () => Array.from(pending.values(), (entry) => entry.range);
				const schedule = () => {
					const maxParallel = status ? FILE_INGEST_CONCURRENCY : 1;
					while (pending.size < maxParallel && !needDirect && !hardError && !needRetry && !batchController.signal.aborted) {
						if (status?.stored) break;
						const next = nextFileIngestChunks(size, status?.received ?? [], moov, maxParallel - pending.size, inFlightRanges());
						if (next.length === 0) break;
						for (const range of next) {
							const key = range[0];
							if (pending.has(key)) continue;
							const promise = put(range, batchController.signal).then((response) => ({ key, response }));
							pending.set(key, { range, promise });
						}
					}
				};
				schedule();
				while (pending.size > 0) {
					const { key, response } = await Promise.race(Array.from(pending.values(), (entry) => entry.promise));
					pending.delete(key);
					if (needDirect || hardError || needRetry) continue;
					if (response?.status === 200) {
						await accept(response, false);
						retries = 0;
						schedule();
						continue;
					}
					if (response?.status === 403 || (!status && (response?.status === 503 || response?.status === 413))) {
						needDirect = true;
						batchController.abort();
						continue;
					}
					if (response && !RETRY_STATUSES.has(response.status)) {
						hardError = fail(response);
						batchController.abort();
						continue;
					}
					needRetry = true;
					batchController.abort();
				}
			} finally {
				controller.signal.removeEventListener('abort', onMainAbort);
				batchController.abort();
				pending.forEach((entry) => void entry.promise.catch(() => undefined));
			}
			if (hardError) throw hardError;
			if (needDirect) {
				await uploadDirect();
				return;
			}
			if (needRetry) {
				await retryWithStatus();
			}
		}
	} finally {
		if (externalSignal) {
			externalSignal.removeEventListener('abort', onExternalAbort);
		}
	}
}
