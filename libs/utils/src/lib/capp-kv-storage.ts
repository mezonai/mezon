export const CAPP_KV_DB_NAME = 'mezon-capp-kv-v1';
export const CAPP_KV_STORE_NAME = 'entries';
export const CAPP_KV_NAMESPACE_INDEX = 'by_namespace';

const cleanupCallbacks = new Set<() => void>();
let inFlightDeletePromise: Promise<void> | null = null;

export function registerCappKvCleanup(cb: () => void): () => void {
	cleanupCallbacks.add(cb);
	return () => {
		cleanupCallbacks.delete(cb);
	};
}

export async function clearCappKvStorage(): Promise<void> {
	for (const cb of Array.from(cleanupCallbacks)) {
		try {
			cb();
		} catch {
			// ignore cleanup callback failures
		}
	}

	if (typeof indexedDB === 'undefined' || typeof indexedDB.deleteDatabase !== 'function') {
		return;
	}

	if (!inFlightDeletePromise) {
		inFlightDeletePromise = new Promise<void>((resolve) => {
			try {
				const req = indexedDB.deleteDatabase(CAPP_KV_DB_NAME);
				req.onsuccess = () => resolve();
				req.onerror = () => resolve();
				req.onblocked = () => resolve();
			} catch {
				resolve();
			}
		}).finally(() => {
			inFlightDeletePromise = null;
		});
	}

	await inFlightDeletePromise;
}
