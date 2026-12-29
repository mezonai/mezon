import { CAPP_KV_DB_NAME, CAPP_KV_NAMESPACE_INDEX, CAPP_KV_STORE_NAME, clearCappKvStorage, registerCappKvCleanup } from '@mezon/utils';
import { CapStatus, resolveCappFetchUrl } from './cappProtocol';

export { clearCappKvStorage };

const MAX_KEY_BYTES = 256;
const MAX_KEYS_PER_NAMESPACE = 2048;

interface CappKvRecord {
	namespace: string;
	key: string;
	value: string;
}

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
	return textEncoder.encode(value).byteLength;
}

function makeKvError(message: string, code: number): Error & { code: number } {
	return Object.assign(new Error(message), { code });
}

export function resolveCappStorageNamespace(opts: { userId?: string | null; hostAppId?: string | null; bundleUrl: string }): string {
	const userId = typeof opts.userId === 'string' ? opts.userId.trim() : '';
	if (!userId) {
		throw makeKvError('Authenticated user ID is required for Capp KV storage', CapStatus.PERMISSION_DENIED);
	}
	const hostAppId = typeof opts.hostAppId === 'string' ? opts.hostAppId.trim() : '';
	let appScope: string;
	if (hostAppId) {
		appScope = `app:${encodeURIComponent(hostAppId)}`;
	} else {
		const resolvedUrl = resolveCappFetchUrl(opts.bundleUrl);
		try {
			const parsed = new URL(resolvedUrl);
			appScope = `url:${parsed.origin}${parsed.pathname}`;
		} catch {
			appScope = `url:${resolvedUrl}`;
		}
	}
	return `user:${encodeURIComponent(userId)}:${appScope}`;
}

function openCappKvDatabase(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(CAPP_KV_DB_NAME, 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(CAPP_KV_STORE_NAME)) {
				const store = db.createObjectStore(CAPP_KV_STORE_NAME, { keyPath: ['namespace', 'key'] });
				store.createIndex(CAPP_KV_NAMESPACE_INDEX, 'namespace', { unique: false });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('Failed to open isolated Capp KV database'));
		req.onblocked = () => reject(new Error('Isolated Capp KV database open blocked'));
	});
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
	});
}

function transactionDone(tx: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
		tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
	});
}

const memoryStorageByNamespace = new Map<string, Map<string, string>>();
const namespaceOperationQueues = new Map<string, Promise<void>>();
const activeStores = new Set<CappIsolatedKvStore>();

registerCappKvCleanup(() => {
	for (const store of Array.from(activeStores)) {
		store.close();
	}
	memoryStorageByNamespace.clear();
});

export function clearInMemoryCappKvForTests(): void {
	for (const store of Array.from(activeStores)) {
		store.close();
	}
	memoryStorageByNamespace.clear();
}

export class CappIsolatedKvStore {
	private readonly namespace: string;
	private readonly quotaBytes: number;
	private db: IDBDatabase | null = null;
	private dbPromise: Promise<IDBDatabase | null> | null = null;

	constructor(opts: { namespace: string; quotaBytes: number }) {
		if (!opts.namespace) {
			throw makeKvError('KV namespace is required', CapStatus.INVALID_ARGS);
		}
		this.namespace = opts.namespace;
		this.quotaBytes = Math.max(0, Math.floor(opts.quotaBytes));
	}

	close(): void {
		activeStores.delete(this);
		this.dbPromise = null;
		if (this.db) {
			try {
				this.db.onversionchange = null;
				this.db.close();
			} catch {
				// ignore database close errors
			}
			this.db = null;
		}
	}

	private validateKey(rawKey: unknown): string {
		if (typeof rawKey !== 'string' || rawKey.length === 0) {
			throw makeKvError('KV key must be a non-empty string', CapStatus.INVALID_ARGS);
		}
		if (utf8ByteLength(rawKey) > MAX_KEY_BYTES) {
			throw makeKvError(`KV key exceeds ${MAX_KEY_BYTES} bytes`, CapStatus.INVALID_ARGS);
		}
		return rawKey;
	}

	private enqueue<T>(fn: () => Promise<T>): Promise<T> {
		const prev = namespaceOperationQueues.get(this.namespace) ?? Promise.resolve();
		const run = prev.then(fn, fn);
		const settled = run.then(
			() => undefined,
			() => undefined
		);
		namespaceOperationQueues.set(this.namespace, settled);
		void settled.then(() => {
			if (namespaceOperationQueues.get(this.namespace) === settled) {
				namespaceOperationQueues.delete(this.namespace);
			}
		});
		return run;
	}

	private async getDatabase(): Promise<IDBDatabase | null> {
		if (typeof indexedDB === 'undefined') return null;
		if (this.db) return this.db;
		if (!this.dbPromise) {
			const openPromise = openCappKvDatabase()
				.then((db) => {
					if (this.dbPromise !== openPromise) {
						try {
							db.close();
						} catch {
							// ignore database close errors
						}
						return null;
					}
					this.db = db;
					activeStores.add(this);
					db.onversionchange = () => {
						this.close();
					};
					return db;
				})
				.catch(() => null);
			this.dbPromise = openPromise;
		}
		return this.dbPromise;
	}

	private getMemoryMap(): Map<string, string> {
		let map = memoryStorageByNamespace.get(this.namespace);
		if (!map) {
			map = new Map<string, string>();
			memoryStorageByNamespace.set(this.namespace, map);
		}
		return map;
	}

	async get(rawKey: unknown): Promise<string | null> {
		const key = this.validateKey(rawKey);
		return this.enqueue(async () => {
			const db = await this.getDatabase();
			if (!db) {
				return this.getMemoryMap().get(key) ?? null;
			}
			const tx = db.transaction(CAPP_KV_STORE_NAME, 'readonly');
			const store = tx.objectStore(CAPP_KV_STORE_NAME);
			const record = (await requestToPromise(store.get([this.namespace, key]))) as CappKvRecord | undefined;
			await transactionDone(tx);
			return record?.value ?? null;
		});
	}

	async set(rawKey: unknown, rawValue: unknown): Promise<boolean> {
		const key = this.validateKey(rawKey);
		const value = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
		const incomingEntryBytes = utf8ByteLength(key) + utf8ByteLength(value);

		return this.enqueue(async () => {
			const db = await this.getDatabase();
			if (!db) {
				const map = this.getMemoryMap();
				let totalBytes = 0;
				for (const [existingKey, existingVal] of map.entries()) {
					if (existingKey !== key) {
						totalBytes += utf8ByteLength(existingKey) + utf8ByteLength(existingVal);
					}
				}
				const nextCount = map.has(key) ? map.size : map.size + 1;
				if (nextCount > MAX_KEYS_PER_NAMESPACE || totalBytes + incomingEntryBytes > this.quotaBytes) {
					throw makeKvError('KV quota exceeded', CapStatus.QUOTA_EXCEEDED);
				}
				map.set(key, value);
				return true;
			}

			const tx = db.transaction(CAPP_KV_STORE_NAME, 'readwrite');
			const store = tx.objectStore(CAPP_KV_STORE_NAME);
			const index = store.index(CAPP_KV_NAMESPACE_INDEX);
			const records = (await requestToPromise(index.getAll(this.namespace))) as CappKvRecord[];
			let totalBytes = 0;
			let hadKey = false;
			for (const rec of records) {
				if (rec.key === key) {
					hadKey = true;
				} else {
					totalBytes += utf8ByteLength(rec.key) + utf8ByteLength(rec.value);
				}
			}
			const nextCount = hadKey ? records.length : records.length + 1;
			if (nextCount > MAX_KEYS_PER_NAMESPACE || totalBytes + incomingEntryBytes > this.quotaBytes) {
				tx.abort();
				throw makeKvError('KV quota exceeded', CapStatus.QUOTA_EXCEEDED);
			}
			await requestToPromise(store.put({ namespace: this.namespace, key, value } satisfies CappKvRecord));
			await transactionDone(tx);
			return true;
		});
	}

	async delete(rawKey: unknown): Promise<boolean> {
		const key = this.validateKey(rawKey);
		return this.enqueue(async () => {
			const db = await this.getDatabase();
			if (!db) {
				this.getMemoryMap().delete(key);
				return true;
			}
			const tx = db.transaction(CAPP_KV_STORE_NAME, 'readwrite');
			const store = tx.objectStore(CAPP_KV_STORE_NAME);
			await requestToPromise(store.delete([this.namespace, key]));
			await transactionDone(tx);
			return true;
		});
	}
}
