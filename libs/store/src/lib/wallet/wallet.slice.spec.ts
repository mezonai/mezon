import { configureStore } from '@reduxjs/toolkit';
import { persistReducer, persistStore } from 'redux-persist';
import {
	WALLET_FEATURE_KEY,
	selectEphemeralKeyPair,
	selectIsWalletAvailable,
	selectZkProofs,
	walletActions,
	walletReducer,
	walletVaultListenerMiddleware
} from './wallet.slice';
import { LEGACY_PERSIST_WALLET_KEY, loadWalletCredentials, scrubLegacyWalletStorage } from './walletVault';

jest.mock('@mezon/translations', () => ({ default: { t: (key: string) => key }, t: (key: string) => key }), { virtual: true });
jest.mock('@mezon/utils', () => ({
	USER_PRO_PLAN_ITEM_TYPE: 1,
	USER_PRO_PLAN_MIN_PRICE: 1,
	USER_PRO_PLAN_PRICE: 10,
	compareBigInt: (a: string, b: string) => (BigInt(a || '0') < BigInt(b || '0') ? -1 : 1)
}));
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse }));
jest.mock('mmn-client-js', () => ({ ETransferType: { UnlockItem: 'unlock_item' } }));
jest.mock('../account/account.slice', () => ({
	selectAllAccount: (state: { account?: { userProfile?: { user?: { id?: string } } } }) => state.account?.userProfile
}));
jest.mock('../helpers', () => ({
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon,
	ensureSession: jest.fn(async (mezon: unknown) => mezon)
}));
jest.mock('../toasts', () => ({
	EErrorType: { WALLET: 'WALLET' },
	toastActions: { addToast: (payload: unknown) => ({ type: 'toast/add', payload }) }
}));

function installFakeIndexedDb() {
	const stores = {
		keys: new Map<string, unknown>(),
		credentials: new Map<string, unknown>()
	};

	const makeRequest = <T>(exec: () => T) => {
		const req: Record<string, unknown> = { result: undefined, error: null, onsuccess: null, onerror: null };
		queueMicrotask(() => {
			try {
				req.result = exec();
				if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
			} catch (err) {
				req.error = err;
				if (typeof req.onerror === 'function') (req.onerror as () => void)();
			}
		});
		return req;
	};

	const db = {
		objectStoreNames: { contains: () => true },
		createObjectStore: jest.fn(),
		close: jest.fn(),
		transaction: () => {
			const tx: Record<string, unknown> = { oncomplete: null, onerror: null, onabort: null, error: null };
			let scheduled = false;
			const finish = () => {
				if (scheduled) return;
				scheduled = true;
				queueMicrotask(() => {
					if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
				});
			};
			tx.objectStore = (name: 'keys' | 'credentials') => {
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

	Object.defineProperty(globalThis, 'indexedDB', {
		value: {
			open: () => {
				const req: Record<string, unknown> = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
				queueMicrotask(() => {
					if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
				});
				return req;
			}
		},
		configurable: true,
		writable: true
	});

	return stores;
}

function createMemoryPersistStorage() {
	const map = new Map<string, string>();
	return {
		map,
		storage: {
			getItem: async (key: string) => map.get(key) ?? null,
			setItem: async (key: string, value: string) => {
				map.set(key, value);
			},
			removeItem: async (key: string) => {
				map.delete(key);
			}
		}
	};
}

function createTestJwt(userId: string) {
	const b64url = (obj: Record<string, unknown>) =>
		Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	return `${b64url({ alg: 'RS256' })}.${b64url({ user_id: userId, sub: userId })}.sig`;
}

describe('wallet slice encrypted vault persistence', () => {
	let idbStores: { keys: Map<string, unknown>; credentials: Map<string, unknown> };

	beforeEach(() => {
		idbStores = installFakeIndexedDb();
		const lsMap = new Map<string, string>();
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				getItem: (k: string) => lsMap.get(k) ?? null,
				setItem: (k: string, v: string) => lsMap.set(k, v),
				removeItem: (k: string) => lsMap.delete(k)
			},
			configurable: true,
			writable: true
		});
		scrubLegacyWalletStorage();
	});

	afterEach(() => {
		delete (globalThis as Record<string, unknown>).indexedDB;
		delete (globalThis as Record<string, unknown>).localStorage;
	});

	function createWalletStore(
		persistBackend: ReturnType<typeof createMemoryPersistStorage>,
		userId?: string,
		mmnOverrides: Record<string, unknown> = {}
	) {
		const mmnClient = {
			generateEphemeralKeyPair: jest.fn().mockResolvedValue({
				privateKey: 'pkcs8_hex_secret_key',
				publicKey: 'ephemeral_pub_key'
			}),
			getAddressFromUserId: jest.fn().mockResolvedValue('mmn_addr_user_42'),
			getAccountByUserId: jest.fn().mockResolvedValue({ address: 'mmn_addr_user_42', balance: '5000000000' }),
			scaleAmountToDecimals: jest.fn((v: number | string) => `${v}000000`),
			getCurrentNonce: jest.fn().mockResolvedValue({ nonce: 7 }),
			sendTransaction: jest.fn().mockResolvedValue({ ok: true, tx_hash: '0xtx' }),
			...mmnOverrides
		};
		const zkClient = {
			getZkProofs: jest.fn().mockResolvedValue({
				proof: 'zk_proof_abc',
				public_input: 'zk_pub_xyz'
			})
		};
		const mezon = {
			session: {},
			mmnClient,
			zkClient,
			indexerClient: {}
		};

		const persistedWallet = persistReducer(
			{
				key: WALLET_FEATURE_KEY,
				storage: persistBackend.storage,
				whitelist: ['wallet', 'isEnabled']
			},
			walletReducer
		);

		const store = configureStore({
			reducer: {
				[WALLET_FEATURE_KEY]: persistedWallet,
				account: () => ({ userProfile: userId ? { user: { id: userId } } : undefined })
			},
			middleware: (getDefault) =>
				getDefault({ thunk: { extraArgument: { mezon } }, serializableCheck: false }).prepend(walletVaultListenerMiddleware.middleware)
		});
		const persistor = persistStore(store);
		return { store, persistor, mmnClient, zkClient };
	}

	it('keeps privateKey and zkProofs out of persisted storage, hydrates after reload, and erases vault on logout', async () => {
		const persistBackend = createMemoryPersistStorage();
		const { store, persistor } = createWalletStore(persistBackend, undefined);

		await store.dispatch(walletActions.fetchZkProofs({ jwt: createTestJwt('user-42') }));
		await persistor.flush();

		expect(selectIsWalletAvailable(store.getState() as never)).toBe(true);
		const persistedRaw = persistBackend.map.get(LEGACY_PERSIST_WALLET_KEY) || '';
		expect(persistedRaw).not.toContain('pkcs8_hex_secret_key');
		expect(persistedRaw).not.toContain('zk_proof_abc');
		expect(persistedRaw).not.toContain('ephemeralKeyPair');
		expect(persistedRaw).not.toContain('zkProofs');
		expect(persistedRaw).toContain('mmn_addr_user_42');

		expect(await loadWalletCredentials('user-42')).toEqual({
			ephemeralKeyPair: { privateKey: 'pkcs8_hex_secret_key', publicKey: 'ephemeral_pub_key' },
			zkProofs: { proof: 'zk_proof_abc', public_input: 'zk_pub_xyz' }
		});

		const reloaded = createWalletStore(persistBackend, 'user-42');
		expect(selectEphemeralKeyPair(reloaded.store.getState() as never)).toBeUndefined();
		expect(selectZkProofs(reloaded.store.getState() as never)).toBeUndefined();

		await reloaded.store.dispatch(walletActions.fetchWalletDetail({ userId: 'user-42' }));
		const txRes = await reloaded.store.dispatch(
			walletActions.sendTransaction({
				sender: 'user-42',
				recipient: 'user-99',
				amount: 10
			})
		);

		expect(txRes.meta.requestStatus).toBe('fulfilled');
		expect(reloaded.mmnClient.sendTransaction).toHaveBeenCalledWith(
			expect.objectContaining({
				privateKey: 'pkcs8_hex_secret_key',
				publicKey: 'ephemeral_pub_key',
				zkProof: 'zk_proof_abc',
				zkPub: 'zk_pub_xyz'
			})
		);

		reloaded.store.dispatch(walletActions.setLogout());
		await new Promise((r) => setTimeout(r, 20));
		expect(idbStores.credentials.size).toBe(0);
		expect(idbStores.keys.has('wrap-key')).toBe(false);
		expect(selectIsWalletAvailable(reloaded.store.getState() as never)).toBe(false);
		persistor.pause();
		reloaded.persistor.pause();
	});

	it('rejects and keeps the existing zk proofs when refetching them fails', async () => {
		const { store, persistor, zkClient } = createWalletStore(createMemoryPersistStorage(), 'user-42');
		await store.dispatch(walletActions.fetchZkProofs({ jwt: createTestJwt('user-42') }));
		zkClient.getZkProofs.mockRejectedValueOnce(new Error('zk down'));

		const res = await store.dispatch(walletActions.fetchZkProofs({ jwt: createTestJwt('user-42') }));

		expect(res.meta.requestStatus).toBe('rejected');
		expect(res.payload).toBe('zk down');
		expect(selectZkProofs(store.getState() as never)).toEqual({ proof: 'zk_proof_abc', public_input: 'zk_pub_xyz' });
		expect(selectIsWalletAvailable(store.getState() as never)).toBe(true);
		persistor.pause();
	});

	it('serializes concurrent transfers so each one gets its own nonce', async () => {
		let pendingNonce = 0;
		const { store, persistor, mmnClient } = createWalletStore(createMemoryPersistStorage(), 'user-42', {
			getCurrentNonce: jest.fn(async () => ({ nonce: pendingNonce })),
			sendTransaction: jest.fn(async () => {
				pendingNonce += 1;
				return { ok: true, tx_hash: `0xtx${pendingNonce}` };
			})
		});
		await store.dispatch(walletActions.fetchZkProofs({ jwt: createTestJwt('user-42') }));

		const results = await Promise.all([
			store.dispatch(walletActions.sendTransaction({ sender: 'user-42', recipient: 'user-99', amount: 10 })),
			store.dispatch(walletActions.sendTransaction({ sender: 'user-42', recipient: 'user-77', amount: 10 }))
		]);

		expect(results.map((r) => r.meta.requestStatus)).toEqual(['fulfilled', 'fulfilled']);
		expect((mmnClient.sendTransaction as jest.Mock).mock.calls.map(([tx]) => tx.nonce)).toEqual([1, 2]);
		persistor.pause();
	});
});
