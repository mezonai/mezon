import { bitmapHasQrCode } from './imageQrBitmap';

export type ImageQrWorkerRequest = { id: number; bitmap: ImageBitmap };
export type ImageQrWorkerReply = { id: number; found: boolean } | { id: number; error: string };

const scope = globalThis as unknown as {
	onmessage: ((event: MessageEvent<ImageQrWorkerRequest>) => void) | null;
	postMessage: (message: ImageQrWorkerReply) => void;
};

scope.onmessage = ({ data: { id, bitmap } }) => {
	try {
		scope.postMessage({ id, found: bitmapHasQrCode(bitmap) });
	} catch (error) {
		scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
	} finally {
		bitmap.close();
	}
};
