import {
	CAPP_KV_DB_NAME,
	CAPP_KV_KEY_STORE_NAME,
	CAPP_KV_NAMESPACE_INDEX,
	CAPP_KV_STORE_NAME,
	clearCappKvStorage,
	registerCappKvCleanup
} from '@mezon/utils';
import { CapStatus, resolveCappFetchUrl } from './cappProtocol';

export { clearCappKvStorage };

const MAX_KEY_BYTES = 4096;
const MAX_KEYS_PER_NAMESPACE = 2048;
const ENCRYPTED_PREFIX = 'enc:v1:';
const EPHEMERAL_QUERY_PARAMS = new Set(['code', 'data', 'state', 'token']);

interface CappKvRecord {
	namespace: string;
	key: string;
	value: string;
}

interface CappKvKeyRecord {
	namespace: string;
	key: CryptoKey;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

function utf8ByteLength(value: string): number {
	return textEncoder.encode(value).byteLength;
}

function makeKvError(message: string, code: number): Error & { code: number; isCappCapError: true } {
	return Object.assign(new Error(message), { code, isCappCapError: true as const });
}

function bytesToBase64(bytes: Uint8Array): string {
	let bin = '';
	for (let i = 0; i < bytes.byteLength; i++) {
		bin += String.fromCharCode(bytes[i]!);
	}
	return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) {
		out[i] = bin.charCodeAt(i);
	}
	return out;
}

function requireSubtleCrypto(): Crypto {
	const c = globalThis.crypto;
	if (!c?.subtle || typeof c.getRandomValues !== 'function') {
		throw makeKvError('WebCrypto SubtleCrypto is required for encrypted Capp KV storage', CapStatus.HOST_ERROR);
	}
	return c;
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
			const retainedParams = new URLSearchParams();
			const entries = Array.from(parsed.searchParams.entries()).filter(([k]) => !EPHEMERAL_QUERY_PARAMS.has(k.toLowerCase()));
			entries.sort(([a], [b]) => a.localeCompare(b));
			for (const [k, v] of entries) {
				retainedParams.append(k, v);
			}
			const qs = retainedParams.toString();
			appScope = `url:${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ''}`;
		} catch {
			appScope = `url:${resolvedUrl}`;
		}
	}
	return `user:${encodeURIComponent(userId)}:${appScope}`;
}

function openCappKvDatabase(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(CAPP_KV_DB_NAME, 2);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(CAPP_KV_STORE_NAME)) {
				const store = db.createObjectStore(CAPP_KV_STORE_NAME, { keyPath: ['namespace', 'key'] });
				store.createIndex(CAPP_KV_NAMESPACE_INDEX, 'namespace', { unique: false });
			}
			if (!db.objectStoreNames.contains(CAPP_KV_KEY_STORE_NAME)) {
				db.createObjectStore(CAPP_KV_KEY_STORE_NAME, { keyPath: 'namespace' });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error('Failed to open isolated Capp KV database'));
		req.onblocked = () => reject(new Error('Isolated Capp KV database open blocked'));
	});
}

function hasDedicatedKeyStore(db: IDBDatabase): boolean {
	const list = db.objectStoreNames as Partial<DOMStringList>;
	return typeof list.item === 'function' && db.objectStoreNames.contains(CAPP_KV_KEY_STORE_NAME);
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

interface NamespaceByteIndex {
	keyBytes: Map<string, number>;
	totalBytes: number;
}

const memoryStorageByNamespace = new Map<string, Map<string, string>>();
const cryptoKeysByNamespace = new Map<string, CryptoKey>();
const byteIndexByNamespace = new Map<string, NamespaceByteIndex>();
const namespaceOperationQueues = new Map<string, Promise<void>>();
const activeStores = new Set<CappIsolatedKvStore>();
let cleanupGeneration = 0;

registerCappKvCleanup(() => {
	cleanupGeneration += 1;
	for (const store of Array.from(activeStores)) {
		store.close();
	}
	memoryStorageByNamespace.clear();
	cryptoKeysByNamespace.clear();
	byteIndexByNamespace.clear();
});

export function clearInMemoryCappKvForTests(): void {
	cleanupGeneration += 1;
	for (const store of Array.from(activeStores)) {
		store.close();
	}
	memoryStorageByNamespace.clear();
	cryptoKeysByNamespace.clear();
	byteIndexByNamespace.clear();
}

export class CappIsolatedKvStore {
	private readonly namespace: string;
	private readonly quotaBytes: number;
	private db: IDBDatabase | null = null;
	private dbPromise: Promise<IDBDatabase | null> | null = null;
	private closed = false;

	constructor(opts: { namespace: string; quotaBytes: number }) {
		if (!opts.namespace) {
			throw makeKvError('KV namespace is required', CapStatus.INVALID_ARGS);
		}
		if (typeof opts.quotaBytes !== 'number' || !Number.isFinite(opts.quotaBytes) || opts.quotaBytes < 0) {
			throw makeKvError('Invalid KV quotaBytes', CapStatus.INVALID_ARGS);
		}
		this.namespace = opts.namespace;
		this.quotaBytes = Math.floor(opts.quotaBytes);
		activeStores.add(this);
	}

	close(): void {
		this.closed = true;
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

	private assertOpen(opGeneration: number): void {
		if (this.closed || opGeneration !== cleanupGeneration) {
			throw makeKvError('KV store has been closed', CapStatus.PERMISSION_DENIED);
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

	private enqueue<T>(fn: (opGeneration: number) => Promise<T>): Promise<T> {
		if (this.closed) {
			return Promise.reject(makeKvError('KV store has been closed', CapStatus.PERMISSION_DENIED));
		}
		const opGeneration = cleanupGeneration;
		const prev = namespaceOperationQueues.get(this.namespace) ?? Promise.resolve();
		const run = prev.then(
			() => {
				this.assertOpen(opGeneration);
				return fn(opGeneration);
			},
			() => {
				this.assertOpen(opGeneration);
				return fn(opGeneration);
			}
		);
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

	private async getDatabase(opGeneration: number): Promise<IDBDatabase | null> {
		this.assertOpen(opGeneration);
		if (typeof indexedDB === 'undefined') return null;
		if (this.db) return this.db;
		if (!this.dbPromise) {
			const openPromise = openCappKvDatabase()
				.then((db) => {
					if (this.closed || opGeneration !== cleanupGeneration || this.dbPromise !== openPromise) {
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
		const db = await this.dbPromise;
		if (db && (this.closed || opGeneration !== cleanupGeneration)) {
			try {
				db.close();
			} catch {
				// ignore close errors
			}
			this.db = null;
			return null;
		}
		return db;
	}

	private async getNamespaceCryptoKey(db: IDBDatabase | null, opGeneration: number): Promise<CryptoKey> {
		this.assertOpen(opGeneration);
		const cached = cryptoKeysByNamespace.get(this.namespace);
		if (cached) return cached;

		const c = requireSubtleCrypto();
		if (db && hasDedicatedKeyStore(db)) {
			try {
				const readTx = db.transaction(CAPP_KV_KEY_STORE_NAME, 'readonly');
				const existing = (await requestToPromise(readTx.objectStore(CAPP_KV_KEY_STORE_NAME).get(this.namespace))) as
					| CappKvKeyRecord
					| undefined;
				await transactionDone(readTx).catch(() => undefined);
				if (existing?.key && typeof existing.key === 'object') {
					this.assertOpen(opGeneration);
					cryptoKeysByNamespace.set(this.namespace, existing.key);
					return existing.key;
				}
			} catch {
				// Fall through to generating a new non-extractable DEK
			}
		}

		const generated = await c.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
		this.assertOpen(opGeneration);

		if (db && hasDedicatedKeyStore(db)) {
			try {
				const writeTx = db.transaction(CAPP_KV_KEY_STORE_NAME, 'readwrite');
				await requestToPromise(
					writeTx.objectStore(CAPP_KV_KEY_STORE_NAME).put({ namespace: this.namespace, key: generated } satisfies CappKvKeyRecord)
				);
				await transactionDone(writeTx);
			} catch {
				// Continue using the in-memory CryptoKey if key-store write fails
			}
		}

		this.assertOpen(opGeneration);
		cryptoKeysByNamespace.set(this.namespace, generated);
		return generated;
	}

	private buildAad(key: string): Uint8Array {
		return textEncoder.encode(`${this.namespace}\0${key}`);
	}

	private async encryptValue(cryptoKey: CryptoKey, key: string, plaintext: string): Promise<string> {
		const c = requireSubtleCrypto();
		const iv = c.getRandomValues(new Uint8Array(12));
		const ptBytes = textEncoder.encode(plaintext);
		const aad = this.buildAad(key);
		const cipherBuf = await c.subtle.encrypt(
			{ name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: new Uint8Array(aad), tagLength: 128 },
			cryptoKey,
			new Uint8Array(ptBytes)
		);
		const cipherBytes = new Uint8Array(cipherBuf);
		const combined = new Uint8Array(12 + cipherBytes.byteLength);
		combined.set(iv, 0);
		combined.set(cipherBytes, 12);
		return `${ENCRYPTED_PREFIX}${bytesToBase64(combined)}`;
	}

	private async decryptValue(cryptoKey: CryptoKey, key: string, storedValue: string): Promise<string> {
		if (!storedValue.startsWith(ENCRYPTED_PREFIX)) {
			throw makeKvError('Corrupt or unencrypted KV record rejected', CapStatus.HOST_ERROR);
		}
		const c = requireSubtleCrypto();
		const raw = base64ToBytes(storedValue.slice(ENCRYPTED_PREFIX.length));
		if (raw.byteLength < 12 + 16) {
			throw makeKvError('Truncated encrypted KV record', CapStatus.HOST_ERROR);
		}
		const iv = raw.subarray(0, 12);
		const ciphertext = raw.subarray(12);
		const aad = this.buildAad(key);
		try {
			const ptBuf = await c.subtle.decrypt(
				{ name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: new Uint8Array(aad), tagLength: 128 },
				cryptoKey,
				new Uint8Array(ciphertext)
			);
			return textDecoder.decode(new Uint8Array(ptBuf));
		} catch {
			throw makeKvError('KV decryption authentication failed', CapStatus.HOST_ERROR);
		}
	}

	private getMemoryMap(): Map<string, string> {
		let map = memoryStorageByNamespace.get(this.namespace);
		if (!map) {
			map = new Map<string, string>();
			memoryStorageByNamespace.set(this.namespace, map);
		}
		return map;
	}

	private async readAllIdbRecords(db: IDBDatabase): Promise<CappKvRecord[]> {
		const tx = db.transaction(CAPP_KV_STORE_NAME, 'readonly');
		const store = tx.objectStore(CAPP_KV_STORE_NAME);
		const index = store.index(CAPP_KV_NAMESPACE_INDEX);
		return (await requestToPromise(index.getAll(this.namespace))) as CappKvRecord[];
	}

	async get(rawKey: unknown): Promise<string | null> {
		const key = this.validateKey(rawKey);
		return this.enqueue(async (opGen) => {
			const db = await this.getDatabase(opGen);
			const cryptoKey = await this.getNamespaceCryptoKey(db, opGen);
			if (!db) {
				const enc = this.getMemoryMap().get(key);
				return enc !== undefined ? this.decryptValue(cryptoKey, key, enc) : null;
			}
			const tx = db.transaction(CAPP_KV_STORE_NAME, 'readonly');
			const store = tx.objectStore(CAPP_KV_STORE_NAME);
			const record = (await requestToPromise(store.get([this.namespace, key]))) as CappKvRecord | undefined;
			await transactionDone(tx);
			this.assertOpen(opGen);
			if (!record || typeof record.value !== 'string') return null;
			return this.decryptValue(cryptoKey, key, record.value);
		});
	}

	private async ensureByteIndex(db: IDBDatabase | null, cryptoKey: CryptoKey, opGeneration: number): Promise<NamespaceByteIndex> {
		const cached = byteIndexByNamespace.get(this.namespace);
		if (cached) return cached;

		const keyBytes = new Map<string, number>();
		let totalBytes = 0;
		if (!db) {
			const map = this.getMemoryMap();
			for (const [existingKey, existingEnc] of map.entries()) {
				const existingPlain = await this.decryptValue(cryptoKey, existingKey, existingEnc);
				this.assertOpen(opGeneration);
				const entryBytes = utf8ByteLength(existingKey) + utf8ByteLength(existingPlain);
				keyBytes.set(existingKey, entryBytes);
				totalBytes += entryBytes;
			}
		} else {
			const records = await this.readAllIdbRecords(db);
			this.assertOpen(opGeneration);
			for (const rec of records) {
				const existingPlain = await this.decryptValue(cryptoKey, rec.key, rec.value);
				this.assertOpen(opGeneration);
				const entryBytes = utf8ByteLength(rec.key) + utf8ByteLength(existingPlain);
				keyBytes.set(rec.key, entryBytes);
				totalBytes += entryBytes;
			}
		}

		const index: NamespaceByteIndex = { keyBytes, totalBytes };
		byteIndexByNamespace.set(this.namespace, index);
		return index;
	}

	async set(rawKey: unknown, rawValue: unknown): Promise<boolean> {
		const key = this.validateKey(rawKey);
		const value = typeof rawValue === 'string' ? rawValue : String(rawValue ?? '');
		const incomingEntryBytes = utf8ByteLength(key) + utf8ByteLength(value);

		return this.enqueue(async (opGen) => {
			const db = await this.getDatabase(opGen);
			const cryptoKey = await this.getNamespaceCryptoKey(db, opGen);
			const index = await this.ensureByteIndex(db, cryptoKey, opGen);
			const previousEntryBytes = index.keyBytes.get(key) ?? 0;
			const nextTotalBytes = index.totalBytes - previousEntryBytes + incomingEntryBytes;
			const nextCount = index.keyBytes.has(key) ? index.keyBytes.size : index.keyBytes.size + 1;
			if (nextCount > MAX_KEYS_PER_NAMESPACE || nextTotalBytes > this.quotaBytes) {
				throw makeKvError('KV quota exceeded', CapStatus.QUOTA_EXCEEDED);
			}
			const encrypted = await this.encryptValue(cryptoKey, key, value);
			this.assertOpen(opGen);

			if (!db) {
				this.getMemoryMap().set(key, encrypted);
			} else {
				const writeTx = db.transaction(CAPP_KV_STORE_NAME, 'readwrite');
				const writeStore = writeTx.objectStore(CAPP_KV_STORE_NAME);
				await requestToPromise(writeStore.put({ namespace: this.namespace, key, value: encrypted } satisfies CappKvRecord));
				await transactionDone(writeTx);
			}

			index.keyBytes.set(key, incomingEntryBytes);
			index.totalBytes = nextTotalBytes;
			return true;
		});
	}

	async delete(rawKey: unknown): Promise<boolean> {
		const key = this.validateKey(rawKey);
		return this.enqueue(async (opGen) => {
			const db = await this.getDatabase(opGen);
			if (!db) {
				this.getMemoryMap().delete(key);
			} else {
				const tx = db.transaction(CAPP_KV_STORE_NAME, 'readwrite');
				const store = tx.objectStore(CAPP_KV_STORE_NAME);
				await requestToPromise(store.delete([this.namespace, key]));
				await transactionDone(tx);
			}
			const index = byteIndexByNamespace.get(this.namespace);
			if (index) {
				const removedBytes = index.keyBytes.get(key);
				if (removedBytes !== undefined) {
					index.keyBytes.delete(key);
					index.totalBytes = Math.max(0, index.totalBytes - removedBytes);
				}
			}
			return true;
		});
	}

	async listKeys(prefix?: unknown): Promise<string[]> {
		if (prefix !== undefined && prefix !== null && typeof prefix !== 'string') {
			throw makeKvError('KV listKeys prefix must be a string', CapStatus.INVALID_ARGS);
		}
		const prefixStr = typeof prefix === 'string' && prefix.length > 0 ? prefix : undefined;
		return this.enqueue(async (opGen) => {
			const db = await this.getDatabase(opGen);
			if (!db) {
				const keys = Array.from(this.getMemoryMap().keys());
				return prefixStr ? keys.filter((k) => k.startsWith(prefixStr)) : keys;
			}
			const records = await this.readAllIdbRecords(db);
			this.assertOpen(opGen);
			const keys = records.map((r) => r.key);
			return prefixStr ? keys.filter((k) => k.startsWith(prefixStr)) : keys;
		});
	}

	async usageBytes(): Promise<number> {
		return this.enqueue(async (opGen) => {
			const db = await this.getDatabase(opGen);
			const cryptoKey = await this.getNamespaceCryptoKey(db, opGen);
			const index = await this.ensureByteIndex(db, cryptoKey, opGen);
			return index.totalBytes;
		});
	}
}
