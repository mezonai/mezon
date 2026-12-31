export const CAPP_KV_DB_NAME = 'mezon-capp-kv-v1';
export const CAPP_KV_STORE_NAME = 'entries';
export const CAPP_KV_KEY_STORE_NAME = 'keys';
export const CAPP_KV_NAMESPACE_INDEX = 'by_namespace';

const cleanupCallbacks = new Set<() => void>();
let inFlightDeletePromise: Promise<void> | null = null;
const BLOCKED_DELETE_GRACE_MS = 50;

export function registerCappKvCleanup(cb: () => void): () => void {
	cleanupCallbacks.add(cb);
	return () => {
		cleanupCallbacks.delete(cb);
	};
}

async function clearStoresIfBlocked(): Promise<void> {
	if (typeof indexedDB === 'undefined' || typeof indexedDB.open !== 'function') {
		return;
	}
	await new Promise<void>((resolve) => {
		try {
			const openReq = indexedDB.open(CAPP_KV_DB_NAME);
			openReq.onsuccess = () => {
				const db = openReq.result;
				try {
					const storeNames = [CAPP_KV_STORE_NAME, CAPP_KV_KEY_STORE_NAME].filter((name) => db.objectStoreNames.contains(name));
					if (storeNames.length === 0) {
						db.close();
						resolve();
						return;
					}
					const tx = db.transaction(storeNames, 'readwrite');
					for (const name of storeNames) {
						tx.objectStore(name).clear();
					}
					tx.oncomplete = () => {
						try {
							db.close();
						} catch {
							// ignore close errors
						}
						resolve();
					};
					tx.onerror = () => {
						try {
							db.close();
						} catch {
							// ignore close errors
						}
						resolve();
					};
					tx.onabort = () => {
						try {
							db.close();
						} catch {
							// ignore close errors
						}
						resolve();
					};
				} catch {
					try {
						db.close();
					} catch {
						// ignore close errors
					}
					resolve();
				}
			};
			openReq.onerror = () => resolve();
			openReq.onblocked = () => resolve();
		} catch {
			resolve();
		}
	});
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
			let settled = false;
			let blockedTimer: ReturnType<typeof setTimeout> | undefined;
			const finish = () => {
				if (settled) return;
				settled = true;
				if (blockedTimer !== undefined) {
					clearTimeout(blockedTimer);
					blockedTimer = undefined;
				}
				resolve();
			};
			try {
				const req = indexedDB.deleteDatabase(CAPP_KV_DB_NAME);
				req.onsuccess = () => finish();
				req.onerror = () => finish();
				req.onblocked = () => {
					if (blockedTimer !== undefined) return;
					blockedTimer = setTimeout(() => {
						void clearStoresIfBlocked().finally(finish);
					}, BLOCKED_DELETE_GRACE_MS);
				};
			} catch {
				finish();
			}
		}).finally(() => {
			inFlightDeletePromise = null;
		});
	}

	await inFlightDeletePromise;
}
