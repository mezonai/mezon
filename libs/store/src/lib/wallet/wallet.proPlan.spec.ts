import { configureStore } from '@reduxjs/toolkit';
import { ETransferType, MmnClient } from 'mmn-client-js';
import { WALLET_FEATURE_KEY, walletActions, walletReducer } from './wallet.slice';

jest.mock('@mezon/translations', () => ({ default: { t: (key: string) => key }, t: (key: string) => key }), { virtual: true });
jest.mock('@mezon/utils', () => ({
	USER_PRO_PLAN_ITEM_TYPE: 2,
	USER_PRO_PLAN_MIN_PRICE: 50_000,
	USER_PRO_PLAN_PRICE: 50_000,
	CLAN_PRO_PLAN_ITEM_TYPE: 3,
	compareBigInt: (a: string, b: string) => {
		const bigA = BigInt(a || '0');
		const bigB = BigInt(b || '0');
		if (bigA < bigB) return -1;
		if (bigA > bigB) return 1;
		return 0;
	}
}));
jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse }));
jest.mock('../account/account.slice', () => ({ selectAllAccount: () => undefined }));
jest.mock('../helpers', () => ({
	getMezonCtx: ({ extra }: { extra: { mezon: unknown } }) => extra.mezon,
	ensureSession: jest.fn(async (mezon: unknown) => mezon)
}));
jest.mock('../toasts', () => ({
	EErrorType: { WALLET: 'WALLET' },
	toastActions: { addToast: (payload: unknown) => ({ type: 'toast/add', payload }) }
}));

interface CapturedRpcCall {
	method: string;
	params: Record<string, unknown>;
}

function setupRealMmnWallet(initialBalance = '10000000000000') {
	const mmnClient = new MmnClient({ baseUrl: 'http://127.0.0.1:9999' });
	const ephemeralKeyPair = mmnClient.generateEphemeralKeyPair();
	const rpcCalls: CapturedRpcCall[] = [];

	const fetchMock = jest.fn(async (_url: unknown, init?: { body?: string }) => {
		const body = JSON.parse(init?.body || '{}') as { id: number; method: string; params: Record<string, unknown> };
		rpcCalls.push({ method: body.method, params: body.params });
		if (body.method === 'account.getcurrentnonce') {
			return {
				ok: true,
				status: 200,
				json: async () => ({ jsonrpc: '2.0', id: body.id, result: { nonce: 11 } })
			};
		}
		if (body.method === 'tx.addtx') {
			return {
				ok: true,
				status: 200,
				json: async () => ({ jsonrpc: '2.0', id: body.id, result: { ok: true, tx_hash: '0xproplan' } })
			};
		}
		throw new Error(`Unexpected RPC method: ${body.method}`);
	});

	Object.defineProperty(globalThis, 'fetch', { value: fetchMock, configurable: true, writable: true });

	const mezon = { mmnClient, session: {} };
	const store = configureStore({
		reducer: { [WALLET_FEATURE_KEY]: walletReducer },
		preloadedState: {
			[WALLET_FEATURE_KEY]: {
				loadingStatus: 'loaded' as const,
				error: null,
				isEnabled: true,
				wallet: { address: mmnClient.getAddressFromUserId('1840654800123456789'), balance: initialBalance },
				ephemeralKeyPair,
				zkProofs: { proof: 'zk_proof_valid', public_input: 'zk_pub_valid' }
			}
		},
		middleware: (getDefault) => getDefault({ thunk: { extraArgument: { mezon } }, serializableCheck: false })
	});

	return { store, mmnClient, rpcCalls };
}

describe('wallet Pro Plan and sendTransactionByAddress with real MmnClient', () => {
	const originalFetch = globalThis.fetch;

	afterEach(() => {
		Object.defineProperty(globalThis, 'fetch', { value: originalFetch, configurable: true, writable: true });
	});

	it('converts numeric senderUserId to Base58 address in buyUserProPlan and signs a valid tx.addtx', async () => {
		const { store, mmnClient, rpcCalls } = setupRealMmnWallet();
		const senderUserId = '1840654800123456789';
		const expectedSenderAddr = mmnClient.getAddressFromUserId(senderUserId);
		const treasuryAddress = mmnClient.getAddressFromUserId('pro-plan-treasury');

		const result = await store.dispatch(
			walletActions.buyUserProPlan({
				senderUserId,
				senderUsername: 'alice',
				recipientUserId: treasuryAddress
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(rpcCalls).toHaveLength(2);
		expect(rpcCalls[0]).toEqual({
			method: 'account.getcurrentnonce',
			params: { address: expectedSenderAddr, tag: 'pending' }
		});
		expect(rpcCalls[1].method).toBe('tx.addtx');
		const txMsg = rpcCalls[1].params.tx_msg as Record<string, unknown>;
		expect(txMsg.sender).toBe(expectedSenderAddr);
		expect(txMsg.recipient).toBe(treasuryAddress);
		expect(txMsg.nonce).toBe(12);
		expect(txMsg.amount).toBe('50000000000');
		expect(typeof rpcCalls[1].params.signature).toBe('string');
	});

	it('supports Clan Pro purchase payload with numeric senderUserId and Base58 treasury recipient', async () => {
		const { store, mmnClient, rpcCalls } = setupRealMmnWallet();
		const senderUserId = '1840654800123456789';
		const expectedSenderAddr = mmnClient.getAddressFromUserId(senderUserId);
		const treasuryAddress = mmnClient.getAddressFromUserId('clan-pro-treasury');

		const result = await store.dispatch(
			walletActions.sendTransaction({
				sender: senderUserId,
				recipient: treasuryAddress,
				isSendByAddress: true,
				amount: 2_000_000,
				textData: ETransferType.UnlockItem,
				extraInfo: {
					type: ETransferType.UnlockItem,
					ItemId: 'clan-999',
					ItemType: '3',
					UserReceiverId: treasuryAddress,
					UserSenderId: senderUserId,
					UserSenderUsername: 'alice'
				}
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(rpcCalls[0]).toEqual({
			method: 'account.getcurrentnonce',
			params: { address: expectedSenderAddr, tag: 'pending' }
		});
		const txMsg = rpcCalls[1].params.tx_msg as Record<string, unknown>;
		expect(txMsg.sender).toBe(expectedSenderAddr);
		expect(txMsg.recipient).toBe(treasuryAddress);
		expect(txMsg.nonce).toBe(12);
	});

	it('does not double-hash sender when isSendByAddress=true receives a Base58 sender address', async () => {
		const { store, mmnClient, rpcCalls } = setupRealMmnWallet();
		const senderAddress = mmnClient.getAddressFromUserId('1840654800123456789');
		const recipientAddress = mmnClient.getAddressFromUserId('recipient-wallet');

		const result = await store.dispatch(
			walletActions.sendTransaction({
				sender: senderAddress,
				recipient: recipientAddress,
				isSendByAddress: true,
				amount: 100
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(rpcCalls[0]).toEqual({
			method: 'account.getcurrentnonce',
			params: { address: senderAddress, tag: 'pending' }
		});
		const txMsg = rpcCalls[1].params.tx_msg as Record<string, unknown>;
		expect(txMsg.sender).toBe(senderAddress);
		expect(txMsg.recipient).toBe(recipientAddress);
	});

	it('returns an error for an invalid recipient address before making RPC requests when isSendByAddress=true', async () => {
		const { store, rpcCalls } = setupRealMmnWallet();

		const result = await store.dispatch(
			walletActions.sendTransaction({
				sender: '1840654800123456789',
				recipient: '1840654800999999999',
				isSendByAddress: true,
				amount: 100
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(result.payload).toEqual({ ok: false, error: 'Invalid recipient address' });
		expect(rpcCalls).toHaveLength(0);
	});

	it('keeps standard userId-to-userId transfers unchanged when isSendByAddress is false', async () => {
		const { store, mmnClient, rpcCalls } = setupRealMmnWallet();
		const senderUserId = '1840654800123456789';
		const recipientUserId = '1840654800987654321';

		const result = await store.dispatch(
			walletActions.sendTransaction({
				sender: senderUserId,
				recipient: recipientUserId,
				amount: 250
			})
		);

		expect(result.meta.requestStatus).toBe('fulfilled');
		expect(rpcCalls[0]).toEqual({
			method: 'account.getcurrentnonce',
			params: { address: mmnClient.getAddressFromUserId(senderUserId), tag: 'pending' }
		});
		const txMsg = rpcCalls[1].params.tx_msg as Record<string, unknown>;
		expect(txMsg.sender).toBe(mmnClient.getAddressFromUserId(senderUserId));
		expect(txMsg.recipient).toBe(mmnClient.getAddressFromUserId(recipientUserId));
	});
});
