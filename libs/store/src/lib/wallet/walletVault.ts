import type { IEphemeralKeyPair, IZkProof } from 'mmn-client-js';

export interface WalletVaultCredentials {
	ephemeralKeyPair: IEphemeralKeyPair;
	zkProofs: IZkProof;
}

interface StoredVaultRecord {
	userId: string;
	iv: Uint8Array;
	ciphertext: ArrayBuffer;
}

interface StoredKeyRecord {
	id: string;
	key: CryptoKey;
}

const WALLET_VAULT_DB_NAME = 'mm-wallet-vault';
const WALLET_VAULT_DB_VERSION = 1;
const KEYS_STORE = 'keys';
const CREDENTIALS_STORE = 'credentials';
const WRAP_KEY_ID = 'wrap-key';
const AES_GCM_IV_BYTES = 12;
export const LEGACY_PERSIST_WALLET_KEY = 'persist:wallet';

let pendingLegacyCredentials: WalletVaultCredentials | null = null;
let inFlightWrapKeyPromise: Promise<CryptoKey> | null = null;

function getWebCrypto(): Crypto | null {
	const cryptoObj = globalThis.crypto;
	if (!cryptoObj || !cryptoObj.subtle) {
		return null;
	}
	return cryptoObj;
}

function isValidWalletCredentials(value: unknown): value is WalletVaultCredentials {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const record = value as Record<string, unknown>;
	const keyPair = record.ephemeralKeyPair as Record<string, unknown> | undefined;
	const proofs = record.zkProofs as Record<string, unknown> | undefined;
	return Boolean(
		keyPair &&
			typeof keyPair.privateKey === 'string' &&
			keyPair.privateKey.length > 0 &&
			typeof keyPair.publicKey === 'string' &&
			keyPair.publicKey.length > 0 &&
			proofs &&
			typeof proofs.proof === 'string' &&
			proofs.proof.length > 0 &&
			typeof proofs.public_input === 'string' &&
			proofs.public_input.length > 0
	);
}

function encodeAad(userId: string): Uint8Array {
	return new TextEncoder().encode(`wallet-vault:v1:${userId}`);
}

function openVaultDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined' || !getWebCrypto()) {
		return Promise.resolve(null);
	}
	return new Promise((resolve) => {
		try {
			const req = indexedDB.open(WALLET_VAULT_DB_NAME, WALLET_VAULT_DB_VERSION);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (!db.objectStoreNames.contains(KEYS_STORE)) {
					db.createObjectStore(KEYS_STORE, { keyPath: 'id' });
				}
				if (!db.objectStoreNames.contains(CREDENTIALS_STORE)) {
					db.createObjectStore(CREDENTIALS_STORE, { keyPath: 'userId' });
				}
			};
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => resolve(null);
			req.onblocked = () => resolve(null);
		} catch {
			resolve(null);
		}
	});
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | undefined> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction([storeName], 'readonly');
		const req = tx.objectStore(storeName).get(key);
		req.onsuccess = () => resolve(req.result as T | undefined);
		req.onerror = () => reject(req.error);
	});
}

function idbPut(db: IDBDatabase, storeName: string, value: unknown): Promise<void> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction([storeName], 'readwrite');
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
		tx.objectStore(storeName).put(value);
	});
}

function idbDelete(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<void> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction([storeName], 'readwrite');
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
		tx.objectStore(storeName).delete(key);
	});
}

function idbClearAll(db: IDBDatabase): Promise<void> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction([CREDENTIALS_STORE, KEYS_STORE], 'readwrite');
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
		tx.objectStore(CREDENTIALS_STORE).clear();
		tx.objectStore(KEYS_STORE).delete(WRAP_KEY_ID);
	});
}

function getOrCreateWrapKey(cryptoObj: Crypto): Promise<CryptoKey> {
	if (inFlightWrapKeyPromise) {
		return inFlightWrapKeyPromise;
	}
	const promise = (async () => {
		const db = await openVaultDb();
		if (!db) {
			throw new Error('Wallet vault database unavailable');
		}
		try {
			const existing = await idbGet<StoredKeyRecord>(db, KEYS_STORE, WRAP_KEY_ID);
			if (existing?.key) {
				return existing.key;
			}
			const key = await cryptoObj.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
			await idbPut(db, KEYS_STORE, { id: WRAP_KEY_ID, key } satisfies StoredKeyRecord);
			return key;
		} finally {
			db.close();
		}
	})();
	inFlightWrapKeyPromise = promise;
	const clearInFlight = () => {
		if (inFlightWrapKeyPromise === promise) {
			inFlightWrapKeyPromise = null;
		}
	};
	promise.then(clearInFlight, clearInFlight);
	return promise;
}

export async function saveWalletCredentials(userId: string, credentials: WalletVaultCredentials): Promise<boolean> {
	const normalizedUserId = userId.trim();
	if (!normalizedUserId || !isValidWalletCredentials(credentials)) {
		return false;
	}
	const cryptoObj = getWebCrypto();
	if (!cryptoObj) {
		return false;
	}
	let key: CryptoKey;
	try {
		key = await getOrCreateWrapKey(cryptoObj);
	} catch {
		return false;
	}
	const db = await openVaultDb();
	if (!db) {
		return false;
	}
	try {
		const iv = cryptoObj.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
		const plaintext = new TextEncoder().encode(JSON.stringify(credentials));
		const ciphertext = await cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encodeAad(normalizedUserId) }, key, plaintext);
		await idbPut(db, CREDENTIALS_STORE, {
			userId: normalizedUserId,
			iv,
			ciphertext
		} satisfies StoredVaultRecord);
		return true;
	} catch {
		return false;
	} finally {
		db.close();
	}
}

export async function loadWalletCredentials(userId: string): Promise<WalletVaultCredentials | null> {
	const normalizedUserId = userId.trim();
	if (!normalizedUserId) {
		return null;
	}
	const cryptoObj = getWebCrypto();
	if (!cryptoObj) {
		return null;
	}
	const db = await openVaultDb();
	if (!db) {
		return null;
	}
	try {
		const [keyRecord, record] = await Promise.all([
			idbGet<StoredKeyRecord>(db, KEYS_STORE, WRAP_KEY_ID),
			idbGet<StoredVaultRecord>(db, CREDENTIALS_STORE, normalizedUserId)
		]);
		if (!keyRecord?.key || !record || !(record.iv instanceof Uint8Array) || record.iv.byteLength !== AES_GCM_IV_BYTES) {
			return null;
		}
		const decrypted = await cryptoObj.subtle.decrypt(
			{ name: 'AES-GCM', iv: record.iv, additionalData: encodeAad(normalizedUserId) },
			keyRecord.key,
			record.ciphertext
		);
		const parsed = JSON.parse(new TextDecoder().decode(decrypted));
		return isValidWalletCredentials(parsed) ? parsed : null;
	} catch {
		return null;
	} finally {
		db.close();
	}
}

export async function clearWalletCredentials(userId?: string): Promise<void> {
	pendingLegacyCredentials = null;
	const normalizedUserId = userId?.trim();
	if (!normalizedUserId && inFlightWrapKeyPromise) {
		await inFlightWrapKeyPromise.catch(() => undefined);
	}
	const db = await openVaultDb();
	if (!db) {
		return;
	}
	try {
		if (normalizedUserId) {
			await idbDelete(db, CREDENTIALS_STORE, normalizedUserId);
		} else {
			await idbClearAll(db);
		}
	} catch {
		return;
	} finally {
		db.close();
	}
}

function parsePersistedField(value: unknown): unknown {
	if (typeof value !== 'string') {
		return value;
	}
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

export function captureAndScrubLegacyWalletStorage(): boolean {
	try {
		if (typeof localStorage === 'undefined') {
			return false;
		}
		const raw = localStorage.getItem(LEGACY_PERSIST_WALLET_KEY);
		if (!raw) {
			return false;
		}
		const outer = JSON.parse(raw) as Record<string, unknown>;
		if (!outer || typeof outer !== 'object') {
			return false;
		}
		const hasLegacySecret = 'ephemeralKeyPair' in outer || 'zkProofs' in outer;
		if (!hasLegacySecret) {
			return false;
		}
		const candidate = {
			ephemeralKeyPair: parsePersistedField(outer.ephemeralKeyPair),
			zkProofs: parsePersistedField(outer.zkProofs)
		};
		if (isValidWalletCredentials(candidate)) {
			pendingLegacyCredentials = candidate;
		}
		delete outer.ephemeralKeyPair;
		delete outer.zkProofs;
		localStorage.setItem(LEGACY_PERSIST_WALLET_KEY, JSON.stringify(outer));
		return true;
	} catch {
		return false;
	}
}

export function scrubLegacyWalletStorage(): void {
	pendingLegacyCredentials = null;
	try {
		if (typeof localStorage === 'undefined') {
			return;
		}
		const raw = localStorage.getItem(LEGACY_PERSIST_WALLET_KEY);
		if (!raw) {
			return;
		}
		const outer = JSON.parse(raw) as Record<string, unknown>;
		if (!outer || typeof outer !== 'object') {
			return;
		}
		if ('ephemeralKeyPair' in outer || 'zkProofs' in outer) {
			delete outer.ephemeralKeyPair;
			delete outer.zkProofs;
			localStorage.setItem(LEGACY_PERSIST_WALLET_KEY, JSON.stringify(outer));
		}
	} catch {
		return;
	}
}

export async function loadOrMigrateWalletCredentials(userId: string): Promise<WalletVaultCredentials | null> {
	const normalizedUserId = userId.trim();
	if (!normalizedUserId) {
		return null;
	}
	const existing = await loadWalletCredentials(normalizedUserId);
	if (existing) {
		pendingLegacyCredentials = null;
		scrubLegacyWalletStorage();
		return existing;
	}
	captureAndScrubLegacyWalletStorage();
	if (pendingLegacyCredentials) {
		const migrated = pendingLegacyCredentials;
		pendingLegacyCredentials = null;
		await saveWalletCredentials(normalizedUserId, migrated);
		return migrated;
	}
	return null;
}

export function extractUserIdFromJwt(jwt: string): string {
	if (!jwt || typeof jwt !== 'string') {
		return '';
	}
	const parts = jwt.split('.');
	if (parts.length !== 3) {
		return '';
	}
	try {
		const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
		const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
		const payload = JSON.parse(atob(padded)) as Record<string, unknown>;
		const rawId = payload?.user_id ?? payload?.sub;
		return typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId).trim() : '';
	} catch {
		return '';
	}
}
