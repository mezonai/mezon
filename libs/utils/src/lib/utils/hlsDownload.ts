import { FragmentedMp4Indexer, finalizedMp4Blob } from './fragmentedMp4';
import { HLS_INDEX_PROBE_INTERVAL_MS, getHlsIndexPlaylistUrl } from './videoSource';

const HLS_PLAYLIST_TAG = '#EXTM3U';
const HLS_END_TAG = '#EXT-X-ENDLIST';
const HLS_VARIANT_TAG = '#EXT-X-STREAM-INF';
const HLS_MAP_PREFIX = '#EXT-X-MAP:URI="';
const HLS_PARTS_IN_FLIGHT = 6;
const HLS_PART_ATTEMPTS = 3;
const HLS_PART_RETRY_BASE_MS = 500;

const PARALLEL_DOWNLOAD_MIN_SIZE = 16 * 1024 * 1024;
const PARALLEL_DOWNLOAD_CHUNK_SIZE = 8 * 1024 * 1024;
const PARALLEL_DOWNLOAD_CONCURRENCY = 6;
const PARALLEL_DOWNLOAD_PART_ATTEMPTS = 3;
const PARALLEL_DOWNLOAD_RETRY_BASE_MS = 500;

export type FetchDownloadOptions = {
	expectedSize?: number;
	onProgress?: (fraction: number) => void;
	chunkSize?: number;
	minParallelSize?: number;
	concurrency?: number;
	maxPartAttempts?: number;
	retryBaseDelayMs?: number;
};

class RangeHttpError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`Range request failed (${status})`);
		this.status = status;
	}
}

class HlsSegmentHttpError extends Error {
	readonly status: number;

	constructor(status: number) {
		super(`HLS part answered ${status}`);
		this.status = status;
	}
}

class RangeIgnoredError extends Error {
	constructor() {
		super('Range response ignored or mismatched');
	}
}

function isAbortError(error: unknown): boolean {
	return error instanceof Error && error.name === 'AbortError';
}

function isRetryableStatus(status: number): boolean {
	return status === 408 || status === 429 || status >= 500;
}

function waitWithSignal(ms: number, signal: AbortSignal): Promise<void> {
	if (ms <= 0) return Promise.resolve();
	if (signal.aborted) return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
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

function mergeRangeHeaders(headersInit: HeadersInit | undefined, start: number, end: number): Headers {
	const headers = new Headers(headersInit);
	headers.set('Range', `bytes=${start}-${end}`);
	return headers;
}

function cancelBody(response: Response): void {
	void response.body?.cancel?.().catch(() => undefined);
}

export function finishedHlsParts(playlist: string, text: string): string[] | undefined {
	if (!text.startsWith(HLS_PLAYLIST_TAG) || !text.includes(HLS_END_TAG) || text.includes(HLS_VARIANT_TAG)) {
		return undefined;
	}
	let init: string | undefined;
	const segments: string[] = [];
	try {
		for (const raw of text.split('\n')) {
			const line = raw.trim();
			if (!line) {
				continue;
			}
			if (line.startsWith(HLS_MAP_PREFIX)) {
				const rest = line.slice(HLS_MAP_PREFIX.length);
				const quote = rest.indexOf('"');
				if (quote <= 0 || init !== undefined) {
					return undefined;
				}
				init = new URL(rest.slice(0, quote), playlist).href;
			} else if (!line.startsWith('#')) {
				segments.push(new URL(line, playlist).href);
			}
		}
	} catch {
		return undefined;
	}
	if (!init || segments.length === 0) {
		return undefined;
	}
	return [init, ...segments];
}

async function fetchFinishedHlsParts(url?: string, signal?: AbortSignal): Promise<string[] | undefined> {
	const playlist = getHlsIndexPlaylistUrl(url);
	if (!playlist) {
		return undefined;
	}
	const probeUrl = `${playlist}?probe=${Math.floor(Date.now() / HLS_INDEX_PROBE_INTERVAL_MS)}`;
	const response = await fetch(probeUrl, { signal });
	if (!response.ok) {
		return undefined;
	}
	return finishedHlsParts(probeUrl, await response.text());
}

export async function hasFinishedHlsCopy(url?: string, signal?: AbortSignal): Promise<boolean> {
	try {
		return (await fetchFinishedHlsParts(url, signal)) !== undefined;
	} catch {
		return false;
	}
}

export async function fetchHlsCopy(url: string, signal?: AbortSignal, options?: { retryBaseDelayMs?: number }): Promise<Blob | undefined> {
	if (signal?.aborted) {
		return undefined;
	}
	const controller = new AbortController();
	const onAbort = () => controller.abort();
	signal?.addEventListener('abort', onAbort, { once: true });
	const retryBaseDelayMs = options?.retryBaseDelayMs ?? HLS_PART_RETRY_BASE_MS;
	try {
		const partUrls = await fetchFinishedHlsParts(url, controller.signal);
		if (!partUrls?.length) {
			return undefined;
		}
		const indexer = new FragmentedMp4Indexer();
		const parts: Blob[] = [];
		const completedBuffers: Array<Uint8Array | undefined> = new Array(partUrls.length);
		let nextIndex = 0;
		let nextFlushIndex = 0;

		const flushCompleted = () => {
			while (nextFlushIndex < partUrls.length) {
				const bytes = completedBuffers[nextFlushIndex];
				if (!bytes) break;
				completedBuffers[nextFlushIndex] = undefined;
				indexer.push(bytes);
				parts.push(new Blob([bytes]));
				nextFlushIndex += 1;
			}
		};

		const fetchSegmentWithRetry = async (partUrl: string): Promise<Uint8Array> => {
			let attempt = 0;
			for (;;) {
				if (controller.signal.aborted) {
					throw new DOMException('The operation was aborted.', 'AbortError');
				}
				try {
					const response = await fetch(partUrl, { signal: controller.signal });
					if (!response.ok) {
						cancelBody(response);
						throw new HlsSegmentHttpError(response.status);
					}
					return new Uint8Array(await response.arrayBuffer());
				} catch (error) {
					attempt += 1;
					const retryable = !isAbortError(error) && (!(error instanceof HlsSegmentHttpError) || isRetryableStatus(error.status));
					if (controller.signal.aborted || attempt >= HLS_PART_ATTEMPTS || !retryable) {
						throw error;
					}
					await waitWithSignal(retryBaseDelayMs * 2 ** (attempt - 1), controller.signal);
				}
			}
		};

		const worker = async () => {
			while (!controller.signal.aborted) {
				const index = nextIndex++;
				if (index >= partUrls.length) return;
				completedBuffers[index] = await fetchSegmentWithRetry(partUrls[index]);
				flushCompleted();
			}
		};

		const workerCount = Math.min(HLS_PARTS_IN_FLIGHT, partUrls.length);
		await Promise.all(
			Array.from({ length: workerCount }, () =>
				worker().catch((error) => {
					controller.abort();
					throw error;
				})
			)
		);
		if (controller.signal.aborted) {
			return undefined;
		}
		const blob = new Blob(parts, { type: 'video/mp4' });
		const fin = indexer.finish();
		return fin ? finalizedMp4Blob(blob, fin, 'video/mp4') : blob;
	} catch {
		controller.abort();
		return undefined;
	} finally {
		signal?.removeEventListener('abort', onAbort);
	}
}

async function fetchDownloadSingle(url: string, signal?: AbortSignal, init: RequestInit = {}): Promise<Blob | undefined> {
	let response: Response;
	try {
		response = await fetch(url, { ...init, signal });
	} catch (error) {
		if (signal?.aborted) {
			throw error;
		}
		return fetchHlsCopy(url, signal);
	}
	if (response.ok) {
		return response.blob();
	}
	if (response.status === 403 || response.status === 404) {
		cancelBody(response);
		return fetchHlsCopy(url, signal);
	}
	cancelBody(response);
	return undefined;
}

export async function fetchDownloadBlob(
	url: string,
	signal?: AbortSignal,
	init: RequestInit = {},
	options?: FetchDownloadOptions
): Promise<Blob | undefined> {
	const minParallelSize = options?.minParallelSize ?? PARALLEL_DOWNLOAD_MIN_SIZE;
	const expectedSize = options?.expectedSize;
	if (typeof expectedSize !== 'number' || !Number.isFinite(expectedSize) || expectedSize < minParallelSize) {
		return fetchDownloadSingle(url, signal, init);
	}
	if (signal?.aborted) {
		throw new DOMException('The operation was aborted.', 'AbortError');
	}

	const requestedChunkSize = Math.max(1, options?.chunkSize ?? PARALLEL_DOWNLOAD_CHUNK_SIZE);
	const firstRequestedEnd = Math.min(requestedChunkSize - 1, expectedSize - 1);
	let chunk0Res: Response;
	try {
		chunk0Res = await fetch(url, {
			...init,
			headers: mergeRangeHeaders(init.headers, 0, firstRequestedEnd),
			signal
		});
	} catch (error) {
		if (signal?.aborted) {
			throw error;
		}
		return fetchDownloadSingle(url, signal, init);
	}

	if (chunk0Res.status === 200) {
		return chunk0Res.blob();
	}
	if (chunk0Res.status === 403 || chunk0Res.status === 404) {
		cancelBody(chunk0Res);
		return fetchHlsCopy(url, signal);
	}
	if (chunk0Res.status !== 206) {
		cancelBody(chunk0Res);
		return fetchDownloadSingle(url, signal, init);
	}

	const rangeMatch = /^bytes 0-(\d+)\/(\d+)$/i.exec(chunk0Res.headers.get('content-range') ?? '');
	if (!rangeMatch) {
		cancelBody(chunk0Res);
		return fetchDownloadSingle(url, signal, init);
	}
	const firstEnd = Number(rangeMatch[1]);
	const total = Number(rangeMatch[2]);
	if (!Number.isSafeInteger(firstEnd) || !Number.isSafeInteger(total) || total < minParallelSize || firstEnd < 0 || firstEnd >= total) {
		cancelBody(chunk0Res);
		return fetchDownloadSingle(url, signal, init);
	}

	const firstBuf = await chunk0Res.arrayBuffer();
	if (firstBuf.byteLength !== firstEnd + 1) {
		return fetchDownloadSingle(url, signal, init);
	}

	const contentType = chunk0Res.headers.get('content-type') || undefined;
	const firstBlob = new Blob([firstBuf]);
	let downloadedBytes = firstBuf.byteLength;
	options?.onProgress?.(Math.min(1, downloadedBytes / total));

	if (firstEnd + 1 >= total) {
		return contentType ? new Blob([firstBlob], { type: contentType }) : firstBlob;
	}

	const effectiveChunkSize = Math.max(1, Math.min(requestedChunkSize, firstEnd + 1));
	const remaining: Array<{ index: number; start: number; end: number }> = [];
	for (let start = firstEnd + 1; start < total; start += effectiveChunkSize) {
		remaining.push({
			index: 1 + remaining.length,
			start,
			end: Math.min(start + effectiveChunkSize - 1, total - 1)
		});
	}

	const chunks: Blob[] = new Array(1 + remaining.length);
	chunks[0] = firstBlob;

	const controller = new AbortController();
	const onAbort = () => controller.abort();
	signal?.addEventListener('abort', onAbort, { once: true });

	const concurrency = Math.max(1, Math.min(options?.concurrency ?? PARALLEL_DOWNLOAD_CONCURRENCY, remaining.length));
	const maxAttempts = Math.max(1, options?.maxPartAttempts ?? PARALLEL_DOWNLOAD_PART_ATTEMPTS);
	const retryBaseDelayMs = options?.retryBaseDelayMs ?? PARALLEL_DOWNLOAD_RETRY_BASE_MS;
	let nextJob = 0;

	const fetchRangeWithRetry = async (job: { index: number; start: number; end: number }) => {
		const expectedLen = job.end - job.start + 1;
		let attempt = 0;
		for (;;) {
			if (controller.signal.aborted) {
				throw new DOMException('The operation was aborted.', 'AbortError');
			}
			try {
				const res = await fetch(url, {
					...init,
					headers: mergeRangeHeaders(init.headers, job.start, job.end),
					signal: controller.signal
				});
				if (res.status === 200 || res.status === 416) {
					cancelBody(res);
					throw new RangeIgnoredError();
				}
				if (res.status !== 206) {
					cancelBody(res);
					throw new RangeHttpError(res.status);
				}
				const chunkRangeMatch = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(res.headers.get('content-range') ?? '');
				if (
					!chunkRangeMatch ||
					Number(chunkRangeMatch[1]) !== job.start ||
					Number(chunkRangeMatch[2]) !== job.end ||
					(chunkRangeMatch[3] !== '*' && Number(chunkRangeMatch[3]) !== total)
				) {
					cancelBody(res);
					throw new RangeIgnoredError();
				}
				const buf = await res.arrayBuffer();
				if (buf.byteLength !== expectedLen) {
					throw new Error(`Incomplete range response (${buf.byteLength}/${expectedLen})`);
				}
				chunks[job.index] = new Blob([buf]);
				downloadedBytes += buf.byteLength;
				options?.onProgress?.(Math.min(1, downloadedBytes / total));
				return;
			} catch (error) {
				attempt += 1;
				const retryable =
					!(error instanceof RangeIgnoredError) &&
					!isAbortError(error) &&
					(!(error instanceof RangeHttpError) || isRetryableStatus(error.status));
				if (controller.signal.aborted || attempt >= maxAttempts || !retryable) {
					throw error;
				}
				await waitWithSignal(retryBaseDelayMs * 2 ** (attempt - 1), controller.signal);
			}
		}
	};

	const worker = async () => {
		while (!controller.signal.aborted) {
			const i = nextJob++;
			if (i >= remaining.length) return;
			await fetchRangeWithRetry(remaining[i]);
		}
	};

	try {
		await Promise.all(
			Array.from({ length: concurrency }, () =>
				worker().catch((error) => {
					controller.abort();
					throw error;
				})
			)
		);
		return new Blob(chunks, contentType ? { type: contentType } : undefined);
	} catch (error) {
		if (signal?.aborted) {
			throw error;
		}
		if (error instanceof RangeIgnoredError) {
			return fetchDownloadSingle(url, signal, init);
		}
		if (error instanceof RangeHttpError && (error.status === 403 || error.status === 404)) {
			return fetchHlsCopy(url, signal);
		}
		return undefined;
	} finally {
		signal?.removeEventListener('abort', onAbort);
	}
}
