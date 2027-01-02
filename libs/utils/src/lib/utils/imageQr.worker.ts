import type { IBankTransferOnMessage } from '../types';
import { scanBitmapForQrAndBank } from './imageQrBitmap';

export type ImageQrWorkerRequest = { id: number; bitmap: ImageBitmap };
export type ImageQrWorkerReply = { id: number; found: boolean; bk?: IBankTransferOnMessage } | { id: number; error: string };

const scope = globalThis as unknown as {
	onmessage: ((event: MessageEvent<ImageQrWorkerRequest>) => void) | null;
	postMessage: (message: ImageQrWorkerReply) => void;
};

scope.onmessage = async ({ data: { id, bitmap } }) => {
	try {
		const { found, bk } = await scanBitmapForQrAndBank(bitmap);
		scope.postMessage(bk ? { id, found, bk } : { id, found });
	} catch (error) {
		scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
	} finally {
		bitmap.close();
	}
};
