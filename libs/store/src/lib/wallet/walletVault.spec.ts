import {
	LEGACY_PERSIST_WALLET_KEY,
	captureAndScrubLegacyWalletStorage,
	clearWalletCredentials,
	extractUserIdFromJwt,
	loadOrMigrateWalletCredentials,
	loadWalletCredentials,
	saveWalletCredentials,
	scrubLegacyWalletStorage
} from './walletVault';

interface FakeStoreMap {
	keys: Map<string, unknown>;
	credentials: Map<string, unknown>;
}

function installFakeIndexedDb() {
	const stores: FakeStoreMap = {
		keys: new Map(),
		credentials: new Map()
	};

	const makeRequest = <T>(exec: () => T) => {
		const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
		queueMicrotask(() => {
			try {
				req.result = exec();
				if (typeof req.onsuccess === 'function') {
					(req.onsuccess as () => void)();
				}
			} catch (err) {
				req.error = err;
				if (typeof req.onerror === 'function') {
					(req.onerror as () => void)();
				}
			}
		});
		return req;
	};

	const db = {
		objectStoreNames: {
			contains: (name: string) => name === 'keys' || name === 'credentials'
		},
		createObjectStore: jest.fn(),
		close: jest.fn(),
		transaction: (names: string[]) => {
			const tx: Record<string, unknown> = { oncomplete: null, onerror: null, onabort: null, error: null };
			let scheduled = false;
			const finish = () => {
				if (scheduled) return;
				scheduled = true;
				queueMicrotask(() => {
					if (typeof tx.oncomplete === 'function') {
						(tx.oncomplete as () => void)();
					}
				});
			};
			tx.objectStore = (name: 'keys' | 'credentials') => {
				if (!names.includes(name)) {
					throw new Error(`store ${name} not in transaction`);
				}
				const map = stores[name];
				const keyField = name === 'keys' ? 'id' : 'userId';
				return {
					get: (key: string) => makeRequest(() => map.get(key)),
					put: (val: Record<string, unknown>) => {
						map.set(String(val[keyField]), val);
						finish();
						return makeRequest(() => undefined);
					},
					delete: (key: string) => {
						map.delete(key);
						finish();
						return makeRequest(() => undefined);
					},
					clear: () => {
						map.clear();
						finish();
						return makeRequest(() => undefined);
					}
				};
			};
			return tx;
		}
	};

	const fakeIndexedDb = {
		open: () => {
			const req: Record<string, unknown> = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
			queueMicrotask(() => {
				if (typeof req.onupgradeneeded === 'function') {
					(req.onupgradeneeded as () => void)();
				}
				if (typeof req.onsuccess === 'function') {
					(req.onsuccess as () => void)();
				}
			});
			return req;
		}
	};

	Object.defineProperty(globalThis, 'indexedDB', { value: fakeIndexedDb, configurable: true, writable: true });
	return stores;
}

function installFakeLocalStorage() {
	const data = new Map<string, string>();
	const storage = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			data.set(key, String(value));
		},
		removeItem: (key: string) => {
			data.delete(key);
		},
		clear: () => {
			data.clear();
		}
	};
	Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
	return data;
}

const sampleCredentials = {
	ephemeralKeyPair: {
		privateKey: '302e020100300506032b657004220420deadbeefcafebabe',
		publicKey: 'base58_public_key_value'
	},
	zkProofs: {
		proof: 'zk_proof_payload_secret',
		public_input: 'zk_public_input_payload'
	}
};

describe('walletVault', () => {
	let idbStores: FakeStoreMap;
	let lsData: Map<string, string>;

	beforeEach(() => {
		idbStores = installFakeIndexedDb();
		lsData = installFakeLocalStorage();
		scrubLegacyWalletStorage();
	});

	afterEach(() => {
		delete (globalThis as Record<string, unknown>).indexedDB;
		delete (globalThis as Record<string, unknown>).localStorage;
	});

	it('encrypts credentials with a non-extractable AES-GCM-256 key and decrypts for the same user', async () => {
		const saved = await saveWalletCredentials('user-1', sampleCredentials);
		expect(saved).toBe(true);

		const keyRecord = idbStores.keys.get('wrap-key') as { id: string; key: CryptoKey };
		expect(keyRecord.key.extractable).toBe(false);
		await expect(globalThis.crypto.subtle.exportKey('raw', keyRecord.key)).rejects.toThrow();

		const credRecord = idbStores.credentials.get('user-1') as { userId: string; iv: Uint8Array; ciphertext: ArrayBuffer };
		expect(credRecord.iv).toBeInstanceOf(Uint8Array);
		expect(credRecord.iv.byteLength).toBe(12);
		const rawText = new TextDecoder().decode(credRecord.ciphertext);
		expect(rawText).not.toContain(sampleCredentials.ephemeralKeyPair.privateKey);
		expect(rawText).not.toContain(sampleCredentials.zkProofs.proof);

		const loaded = await loadWalletCredentials('user-1');
		expect(loaded).toEqual(sampleCredentials);
	});

	it('rejects cross-user AAD replay and ciphertext tampering', async () => {
		await saveWalletCredentials('user-1', sampleCredentials);
		const record = idbStores.credentials.get('user-1') as { userId: string; iv: Uint8Array; ciphertext: ArrayBuffer };

		idbStores.credentials.set('user-2', {
			userId: 'user-2',
			iv: record.iv,
			ciphertext: record.ciphertext.slice(0)
		});
		expect(await loadWalletCredentials('user-2')).toBeNull();

		const tamperedCipher = record.ciphertext.slice(0);
		new Uint8Array(tamperedCipher)[0] ^= 0xff;
		idbStores.credentials.set('user-1', { ...record, ciphertext: tamperedCipher });
		expect(await loadWalletCredentials('user-1')).toBeNull();
	});

	it('erases credentials and wrap key on clearWalletCredentials()', async () => {
		await saveWalletCredentials('user-1', sampleCredentials);
		expect(idbStores.credentials.size).toBe(1);
		expect(idbStores.keys.has('wrap-key')).toBe(true);

		await clearWalletCredentials();
		expect(idbStores.credentials.size).toBe(0);
		expect(idbStores.keys.has('wrap-key')).toBe(false);
		expect(await loadWalletCredentials('user-1')).toBeNull();
	});

	it('scrubs legacy plaintext persist:wallet immediately and migrates into encrypted vault', async () => {
		lsData.set(
			LEGACY_PERSIST_WALLET_KEY,
			JSON.stringify({
				wallet: JSON.stringify({ address: 'addr-1', balance: '1000000' }),
				isEnabled: 'true',
				ephemeralKeyPair: JSON.stringify(sampleCredentials.ephemeralKeyPair),
				zkProofs: JSON.stringify(sampleCredentials.zkProofs),
				_persist: JSON.stringify({ version: -1, rehydrated: true })
			})
		);

		expect(captureAndScrubLegacyWalletStorage()).toBe(true);

		const scrubbedRaw = lsData.get(LEGACY_PERSIST_WALLET_KEY) ?? '';
		const scrubbed = JSON.parse(scrubbedRaw);
		expect(scrubbed.ephemeralKeyPair).toBeUndefined();
		expect(scrubbed.zkProofs).toBeUndefined();
		expect(JSON.parse(scrubbed.wallet)).toEqual({ address: 'addr-1', balance: '1000000' });
		expect(scrubbed.isEnabled).toBe('true');
		expect(scrubbedRaw).not.toContain(sampleCredentials.ephemeralKeyPair.privateKey);

		const migrated = await loadOrMigrateWalletCredentials('user-1');
		expect(migrated).toEqual(sampleCredentials);
		expect(await loadWalletCredentials('user-1')).toEqual(sampleCredentials);
	});

	it('extracts user_id or sub from JWT payloads and handles invalid tokens safely', () => {
		const b64url = (obj: Record<string, unknown>) =>
			Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

		const jwtWithUserId = `${b64url({ alg: 'RS256' })}.${b64url({ user_id: '123456789', sub: 'fallback' })}.sig`;
		const jwtWithSub = `${b64url({ alg: 'RS256' })}.${b64url({ sub: '987654321' })}.sig`;

		expect(extractUserIdFromJwt(jwtWithUserId)).toBe('123456789');
		expect(extractUserIdFromJwt(jwtWithSub)).toBe('987654321');
		expect(extractUserIdFromJwt('not-a-jwt')).toBe('');
		expect(extractUserIdFromJwt('')).toBe('');
	});

	it('shares a single in-flight wrap key generation across concurrent first saves', async () => {
		const otherCredentials = {
			ephemeralKeyPair: {
				privateKey: '302e020100300506032b6570042204200123456789abcdef',
				publicKey: 'other_base58_public_key'
			},
			zkProofs: {
				proof: 'other_zk_proof',
				public_input: 'other_zk_pub'
			}
		};
		const generateKeySpy = jest.spyOn(globalThis.crypto.subtle, 'generateKey');

		const [saved1, saved2] = await Promise.all([
			saveWalletCredentials('user-1', sampleCredentials),
			saveWalletCredentials('user-2', otherCredentials)
		]);

		expect(saved1).toBe(true);
		expect(saved2).toBe(true);
		expect(generateKeySpy).toHaveBeenCalledTimes(1);
		expect(await loadWalletCredentials('user-1')).toEqual(sampleCredentials);
		expect(await loadWalletCredentials('user-2')).toEqual(otherCredentials);

		generateKeySpy.mockRestore();
	});

	it('clears the in-flight wrap key promise after a failure so subsequent saves succeed', async () => {
		const generateKeySpy = jest.spyOn(globalThis.crypto.subtle, 'generateKey').mockRejectedValueOnce(new Error('transient crypto error'));

		expect(await saveWalletCredentials('user-1', sampleCredentials)).toBe(false);
		expect(await saveWalletCredentials('user-1', sampleCredentials)).toBe(true);
		expect(await loadWalletCredentials('user-1')).toEqual(sampleCredentials);

		generateKeySpy.mockRestore();
	});
});
