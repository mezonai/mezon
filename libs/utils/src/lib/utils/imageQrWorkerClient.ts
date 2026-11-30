import type { ImageQrWorkerReply, ImageQrWorkerRequest } from './imageQr.worker';

type PendingImageQrScan = { resolve: (found: boolean) => void; reject: (error: Error) => void };

let worker: Worker | undefined;
let nextScanId = 0;
const pendingScans = new Map<number, PendingImageQrScan>();

function settleScan(reply: ImageQrWorkerReply) {
	const pending = pendingScans.get(reply.id);
	if (!pending) return;
	pendingScans.delete(reply.id);
	if ('error' in reply) pending.reject(new Error(reply.error));
	else pending.resolve(reply.found);
}

function disposeWorker(error: Error) {
	worker?.terminate();
	worker = undefined;
	pendingScans.forEach(({ reject }) => reject(error));
	pendingScans.clear();
}

function imageQrWorker(): Worker {
	if (!worker) {
		worker = new Worker(new URL('./imageQr.worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = ({ data }: MessageEvent<ImageQrWorkerReply>) => settleScan(data);
		worker.onerror = (event) => disposeWorker(new Error(event.message || 'Image QR worker failed'));
		worker.onmessageerror = () => disposeWorker(new Error('Image QR worker reply could not be read'));
	}
	return worker;
}

export function scanBitmapInImageQrWorker(bitmap: ImageBitmap): Promise<boolean> {
	return new Promise((resolve, reject) => {
		const target = imageQrWorker();
		const id = ++nextScanId;
		const request: ImageQrWorkerRequest = { id, bitmap };
		pendingScans.set(id, { resolve, reject });
		try {
			target.postMessage(request, [bitmap]);
		} catch (error) {
			pendingScans.delete(id);
			throw error;
		}
	});
}
