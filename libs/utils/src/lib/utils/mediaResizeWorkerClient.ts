import type { MediaResizeReply, MediaResizeRequest, ResizedMedia } from './mediaResize.worker';

type PendingResize = {
	resolve: (result?: ResizedMedia | boolean) => void;
	reject: (error: Error) => void;
	onProgress?: (progress: number) => void;
	stallTimer: ReturnType<typeof setTimeout>;
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const STALL_TIMEOUT_MS = 60_000;

let worker: Worker | undefined;
let nextRequestId = 0;
const pendingResizes = new Map<number, PendingResize>();

function startStallTimer() {
	return setTimeout(() => disposeWorker(new Error('Media resize stalled')), STALL_TIMEOUT_MS);
}

function settleResize(reply: MediaResizeReply) {
	const pending = pendingResizes.get(reply.id);
	if (!pending) return;
	clearTimeout(pending.stallTimer);
	if ('progress' in reply) {
		pending.stallTimer = startStallTimer();
		pending.onProgress?.(reply.progress);
		return;
	}
	pendingResizes.delete(reply.id);
	if ('error' in reply) pending.reject(new Error(reply.error));
	else pending.resolve(reply.result);
}

function disposeWorker(error: Error) {
	worker?.terminate();
	worker = undefined;
	pendingResizes.forEach(({ reject, stallTimer }) => {
		clearTimeout(stallTimer);
		reject(error);
	});
	pendingResizes.clear();
}

function mediaResizeWorker(): Worker {
	if (!worker) {
		worker = new Worker(new URL('./mediaResize.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = ({ data }: MessageEvent<MediaResizeReply>) => settleResize(data);
		worker.onerror = (event) => disposeWorker(new Error(event.message || 'Media resize worker failed'));
		worker.onmessageerror = () => disposeWorker(new Error('Media resize worker reply could not be read'));
	}
	return worker;
}

export function runInMediaResizeWorker(
	request: DistributiveOmit<MediaResizeRequest, 'id'>,
	onProgress?: (progress: number) => void
): Promise<ResizedMedia | boolean | undefined> {
	return new Promise((resolve, reject) => {
		const target = mediaResizeWorker();
		const id = ++nextRequestId;
		pendingResizes.set(id, { resolve, reject, onProgress, stallTimer: startStallTimer() });
		target.postMessage({ ...request, id });
	});
}
