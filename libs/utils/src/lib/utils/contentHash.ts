import { Foreman } from './foreman';

export const CONTENT_HASH_MAX_BYTES = 64 * 1024 * 1024;
const hashForeman = new Foreman(1);

export async function computeFileSha256Hex(file: Blob): Promise<string | undefined> {
	if (!file || file.size <= 0 || file.size > CONTENT_HASH_MAX_BYTES) {
		return undefined;
	}
	const subtle = globalThis.crypto?.subtle;
	if (!subtle || typeof subtle.digest !== 'function') {
		return undefined;
	}
	await hashForeman.requestWorker();
	try {
		const buffer = await file.arrayBuffer();
		const digest = await subtle.digest('SHA-256', buffer);
		const bytes = new Uint8Array(digest);
		let hex = '';
		for (let i = 0; i < bytes.length; i++) {
			hex += bytes[i].toString(16).padStart(2, '0');
		}
		return hex;
	} catch {
		return undefined;
	} finally {
		hashForeman.releaseWorker();
	}
}
