import i18n from '@mezon/translations';
import { USER_PRO_PLAN_ITEM_TYPE, USER_PRO_PLAN_MIN_PRICE, USER_PRO_PLAN_PRICE, compareBigInt, type LoadingStatus } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createListenerMiddleware, createSelector, createSlice, isAnyOf } from '@reduxjs/toolkit';
import { safeJSONParse } from 'mezon-js';
import type { ClaimRedEnvelopeQRResponse, ExtraInfo, IEphemeralKeyPair, IZkProof, MmnClient } from 'mmn-client-js';
import { ETransferType } from 'mmn-client-js';
import { toast } from 'react-toastify';
import { selectAllAccount } from '../account/account.slice';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx } from '../helpers';
import type { RootState } from '../store';
import { EErrorType, toastActions } from '../toasts';
import {
	clearWalletCredentials,
	extractUserIdFromJwt,
	loadOrMigrateWalletCredentials,
	saveWalletCredentials,
	scrubLegacyWalletStorage
} from './walletVault';

export const WALLET_FEATURE_KEY = 'wallet';

export interface WalletDetail {
	address: string;
	balance: string;
}

export interface WalletState {
	loadingStatus: LoadingStatus;
	error?: string | null;
	wallet?: WalletDetail;
	zkProofs?: IZkProof;
	ephemeralKeyPair?: IEphemeralKeyPair;
	isEnabled?: boolean;
	ownerUserId?: string;
}

let sendTransactionLock: Promise<void> = Promise.resolve();

function isValidMmnAddress(mmnClient: MmnClient, value: string): boolean {
	try {
		return Boolean(mmnClient.validateAddress(value));
	} catch {
		return false;
	}
}

const fetchWalletDetail = createAsyncThunk('wallet/fetchWalletDetail', async ({ userId }: { userId: string }, thunkAPI) => {
	const mezon = await ensureSession(getMezonCtx(thunkAPI));
	if (!mezon.mmnClient) {
		return thunkAPI.rejectWithValue('MmnClient not initialized');
	}
	if (!mezon.indexerClient) {
		return thunkAPI.rejectWithValue('IndexerClient not initialized');
	}
	const response = await mezon.mmnClient.getAccountByUserId(userId);
	return {
		wallet: {
			address: response.address,
			balance: response.balance
		}
	};
});

const fetchEphemeralKeyPair = createAsyncThunk('wallet/fetchEphemeralKeyPair', async (_, thunkAPI) => {
	const mezon = await ensureSession(getMezonCtx(thunkAPI));
	if (!mezon.mmnClient) {
		return thunkAPI.rejectWithValue('MmnClient not initialized');
	}
	const response = await mezon.mmnClient.generateEphemeralKeyPair();
	return {
		ephemeralKeyPair: response
	};
});

const hydrateWalletCredentials = createAsyncThunk('wallet/hydrateWalletCredentials', async ({ userId }: { userId: string }, thunkAPI) => {
	const normalizedUserId = (userId || '').trim();
	if (!normalizedUserId) {
		return null;
	}
	const state = thunkAPI.getState() as RootState;
	const walletState = state[WALLET_FEATURE_KEY];
	if (walletState?.ephemeralKeyPair && walletState?.zkProofs && walletState?.ownerUserId === normalizedUserId) {
		return {
			ephemeralKeyPair: walletState.ephemeralKeyPair,
			zkProofs: walletState.zkProofs,
			userId: normalizedUserId
		};
	}
	const credentials = await loadOrMigrateWalletCredentials(normalizedUserId);
	if (!credentials) {
		return null;
	}
	return {
		ephemeralKeyPair: credentials.ephemeralKeyPair,
		zkProofs: credentials.zkProofs,
		userId: normalizedUserId
	};
});

const fetchZkProofs = createAsyncThunk<
	{ response: IZkProof; ephemeralKeyPair: IEphemeralKeyPair; userId: string },
	{ jwt: string; userId?: string },
	ThunkConfigWithError
>('wallet/fetchZkProofs', async (req, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!mezon.zkClient || !mezon.mmnClient) {
			return thunkAPI.rejectWithValue('ZkClient or MmnClient not initialized', { error: { toast: false } });
		}
		const ephemeralKeyPair = await mezon.mmnClient.generateEphemeralKeyPair();
		const store = thunkAPI.getState() as RootState;
		const userId = req.userId || selectAllAccount(store)?.user?.id || extractUserIdFromJwt(req.jwt) || '';
		const address = await mezon.mmnClient.getAddressFromUserId(userId || '');
		const response = await mezon.zkClient.getZkProofs({
			userId,
			jwt: req.jwt,
			address,
			ephemeralPublicKey: ephemeralKeyPair.publicKey
		});
		if (response) {
			if (userId) {
				await saveWalletCredentials(userId, { ephemeralKeyPair, zkProofs: response });
				await thunkAPI.dispatch(walletActions.fetchWalletDetail({ userId }));
			}
			thunkAPI.dispatch(walletActions.setIsEnabledWallet(true));
		}

		return {
			response,
			ephemeralKeyPair,
			userId
		};
	} catch (error) {
		if (error instanceof Error) {
			thunkAPI.dispatch(
				toastActions.addToast({
					message: error.message,
					type: 'error'
				})
			);
		}
		return thunkAPI.rejectWithValue(error instanceof Error ? error.message : i18n.t('token:toast.error.anErrorOccurred'), {
			error: { toast: false }
		});
	}
});

const sendTransaction = createAsyncThunk(
	'wallet/sendTransaction',
	async (
		{
			sender,
			recipient,
			amount,
			textData,
			extraInfo,
			isSendByAddress,
			isMobile = false
		}: {
			sender?: string;
			recipient?: string;
			amount?: number | string;
			textData?: string;
			extraInfo?: ExtraInfo;
			isSendByAddress?: boolean;
			isMobile?: boolean;
		},
		thunkAPI
	) => {
		const notifyError = (message: string) => {
			if (!isMobile) {
				thunkAPI.dispatch(toastActions.addToast({ message, type: 'error' }));
			}
		};

		let zkProofs = selectZkProofs(thunkAPI.getState() as any);
		let ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
		if (!zkProofs || !ephemeralKeyPair) {
			const hydrationUserId = selectAllAccount(thunkAPI.getState() as RootState)?.user?.id || (!isSendByAddress ? sender : '') || '';
			if (hydrationUserId) {
				await thunkAPI.dispatch(walletActions.hydrateWalletCredentials({ userId: hydrationUserId }));
				zkProofs = selectZkProofs(thunkAPI.getState() as any);
				ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
			}
		}
		const walletDetail = selectWalletDetail(thunkAPI.getState() as any);

		if (!sender || !zkProofs || !ephemeralKeyPair) {
			const errMsg = i18n.t('message:wallet.notAvailable');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue({ message: i18n.t('message:wallet.notAvailable'), errType: EErrorType.WALLET });
		}

		if (!recipient) {
			const errMsg = i18n.t('token:toast.error.mustSelectUser');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		}

		if (amount === undefined || amount === null || amount === '') {
			const errMsg = i18n.t('token:toast.error.amountMustThanZero');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		}
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!mezon.mmnClient) {
			return thunkAPI.rejectWithValue('MmnClient not initialized');
		}

		let scaledAmount: string;
		try {
			if (BigInt(amount) <= 0n) {
				const errMsg = i18n.t('token:toast.error.amountMustThanZero');
				notifyError(errMsg);
				return thunkAPI.rejectWithValue(errMsg);
			}
			scaledAmount = mezon.mmnClient.scaleAmountToDecimals(amount);
		} catch {
			const errMsg = i18n.t('token:toast.error.amountMustThanZero');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		}

		if (compareBigInt(walletDetail?.balance || '', scaledAmount) < 0) {
			const errMsg = i18n.t('token:toast.error.exceedWallet');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		}

		const senderAddress = isSendByAddress
			? isValidMmnAddress(mezon.mmnClient, sender)
				? sender
				: mezon.mmnClient.getAddressFromUserId(sender)
			: undefined;

		if (isSendByAddress && !isValidMmnAddress(mezon.mmnClient, recipient)) {
			const errMsg = 'Invalid recipient address';
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		}

		const previousSend = sendTransactionLock;
		let releaseSendLock: () => void = () => undefined;
		sendTransactionLock = new Promise<void>((resolve) => {
			releaseSendLock = resolve;
		});
		await previousSend;

		try {
			const currentNonce = senderAddress
				? await mezon.mmnClient.getCurrentNonceByAddress(senderAddress, 'pending')
				: await mezon.mmnClient.getCurrentNonce(sender, 'pending');

			if (currentNonce?.error) {
				const errMsg = safeJSONParse(currentNonce.error)?.message || currentNonce.error;
				notifyError(errMsg || i18n.t('token:toast.error.anErrorOccurred'));
				return thunkAPI.rejectWithValue(errMsg || i18n.t('token:toast.error.anErrorOccurred'));
			}

			const response = senderAddress
				? await mezon.mmnClient.sendTransactionByAddress({
						sender: senderAddress,
						recipient,
						amount: scaledAmount,
						nonce: currentNonce.nonce + 1,
						textData,
						extraInfo,
						publicKey: ephemeralKeyPair.publicKey,
						privateKey: ephemeralKeyPair.privateKey,
						zkProof: zkProofs.proof,
						zkPub: zkProofs.public_input
					})
				: await mezon.mmnClient.sendTransaction({
						sender,
						recipient,
						amount: scaledAmount,
						nonce: currentNonce.nonce + 1,
						textData,
						extraInfo,
						publicKey: ephemeralKeyPair.publicKey,
						privateKey: ephemeralKeyPair.privateKey,
						zkProof: zkProofs.proof,
						zkPub: zkProofs.public_input
					});

			if (!response?.ok) {
				const errMsg = safeJSONParse(response.error)?.message || response.error;
				notifyError(errMsg || i18n.t('token:toast.error.anErrorOccurred'));
				return thunkAPI.rejectWithValue(errMsg || i18n.t('token:toast.error.anErrorOccurred'));
			}

			return response;
		} catch (error) {
			const errMsg = error instanceof Error ? error.message : i18n.t('token:toast.error.anErrorOccurred');
			notifyError(errMsg);
			return thunkAPI.rejectWithValue(errMsg);
		} finally {
			releaseSendLock();
		}
	}
);

const buyUserProPlan = createAsyncThunk(
	'wallet/buyUserProPlan',
	async (
		{ senderUserId, senderUsername, recipientUserId }: { senderUserId: string; senderUsername: string; recipientUserId: string },
		thunkAPI
	) => {
		try {
			const normalizedRecipientUserId = (recipientUserId || '').trim();
			if (!senderUserId || !normalizedRecipientUserId) {
				const message = 'User Pro purchase details are incomplete';
				toast.error(message);
				return null;
			}

			if (!Number.isSafeInteger(USER_PRO_PLAN_PRICE) || USER_PRO_PLAN_PRICE < USER_PRO_PLAN_MIN_PRICE) {
				const message = 'User Pro price is invalid';
				toast.error(message);
				return null;
			}

			return await thunkAPI
				.dispatch(
					sendTransaction({
						sender: senderUserId,
						recipient: normalizedRecipientUserId,
						isSendByAddress: true,
						isMobile: true,
						amount: USER_PRO_PLAN_PRICE,
						textData: 'unlock item',
						extraInfo: {
							type: ETransferType.UnlockItem,
							ItemId: String(senderUserId),
							ItemType: USER_PRO_PLAN_ITEM_TYPE.toString(),
							UserReceiverId: normalizedRecipientUserId,
							UserSenderId: String(senderUserId),
							UserSenderUsername: senderUsername
						}
					})
				)
				.unwrap();
		} catch (error) {
			const message =
				error instanceof Error
					? error.message
					: typeof error === 'string'
						? error
						: (error as { message?: string })?.message || 'User Pro purchase failed';
			toast.error(message);
			return null;
		}
	}
);

const claimAmountRedEnvelopeQR = createAsyncThunk(
	'wallet/claimAmountRedEnvelopeQR',
	async (
		{
			id,
			userId
		}: {
			id: string;
			userId: string;
		},
		thunkAPI
	) => {
		let zkProofs = selectZkProofs(thunkAPI.getState() as any);
		let ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
		if ((!zkProofs || !ephemeralKeyPair) && userId) {
			await thunkAPI.dispatch(walletActions.hydrateWalletCredentials({ userId }));
			zkProofs = selectZkProofs(thunkAPI.getState() as any);
			ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
		}
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!mezon.dongClient) {
			return thunkAPI.rejectWithValue('DongClient not initialized');
		}

		const response = await mezon.dongClient.claimAmountRedEnvelopeQR({
			id,
			user_id: userId,
			proof_b64: zkProofs?.proof || '',
			public_b64: zkProofs?.public_input || '',
			publickey: ephemeralKeyPair?.publicKey || ''
		});

		return response as ClaimRedEnvelopeQRResponse;
	}
);

const claimRedEnvelopeQR = createAsyncThunk(
	'wallet/claimAmountRedEnvelopeQR',
	async (
		{
			id,
			splitMoneyId,
			userId
		}: {
			id: string;
			splitMoneyId: number;
			userId: string;
		},
		thunkAPI
	) => {
		let zkProofs = selectZkProofs(thunkAPI.getState() as any);
		let ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
		if ((!zkProofs || !ephemeralKeyPair) && userId) {
			await thunkAPI.dispatch(walletActions.hydrateWalletCredentials({ userId }));
			zkProofs = selectZkProofs(thunkAPI.getState() as any);
			ephemeralKeyPair = selectEphemeralKeyPair(thunkAPI.getState() as any);
		}
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!mezon.dongClient) {
			return thunkAPI.rejectWithValue('DongClient not initialized');
		}

		const response = await mezon.dongClient.claimRedEnvelopeQR(id, {
			split_money_id: splitMoneyId,
			user_id: userId,
			proof_b64: zkProofs?.proof || '',
			public_b64: zkProofs?.public_input || '',
			publickey: ephemeralKeyPair?.publicKey || ''
		});

		return response;
	}
);

export const initialWalletState: WalletState = {
	loadingStatus: 'not loaded',
	error: null,
	wallet: undefined,
	zkProofs: undefined,
	ephemeralKeyPair: undefined,
	isEnabled: false,
	ownerUserId: undefined
};

export const walletSlice = createSlice({
	name: WALLET_FEATURE_KEY,
	initialState: initialWalletState,
	reducers: {
		updateWalletByAction(state: WalletState, action: PayloadAction<(currentValue: string) => string>) {
			if (state.wallet?.balance) {
				try {
					state.wallet.balance = action.payload(state.wallet.balance);
				} catch (error) {
					console.error('Error updating wallet by action:', error);
				}
			}
		},
		setIsEnabledWallet(state: WalletState, action: PayloadAction<boolean>) {
			try {
				state.isEnabled = action.payload;
			} catch (error) {
				console.error('Error updating isEnabled wallet by action:', error);
			}
		},
		setLogout(state) {
			state.wallet = undefined;
			state.zkProofs = undefined;
			state.ephemeralKeyPair = undefined;
			state.ownerUserId = undefined;
			state.loadingStatus = 'not loaded';
			state.error = null;
			state.isEnabled = false;
		},
		resetState(state) {
			state.isEnabled = false;
			state.wallet = undefined;
			state.error = null;
			state.zkProofs = undefined;
			state.ephemeralKeyPair = undefined;
			state.ownerUserId = undefined;
			state.loadingStatus = 'not loaded';
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchWalletDetail.pending, (state: WalletState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchWalletDetail.fulfilled, (state: WalletState, action) => {
				state.wallet = action.payload.wallet;
				state.loadingStatus = 'loaded';
			})
			.addCase(fetchWalletDetail.rejected, (state: WalletState, action) => {
				state.wallet = undefined;
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchEphemeralKeyPair.pending, (state: WalletState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchEphemeralKeyPair.fulfilled, (state: WalletState, action) => {
				state.ephemeralKeyPair = action.payload.ephemeralKeyPair;
				state.loadingStatus = 'loaded';
			})
			.addCase(fetchEphemeralKeyPair.rejected, (state: WalletState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(fetchZkProofs.pending, (state: WalletState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(fetchZkProofs.fulfilled, (state: WalletState, action) => {
				state.zkProofs = action.payload?.response;
				if (action?.payload?.ephemeralKeyPair) {
					state.ephemeralKeyPair = action.payload.ephemeralKeyPair;
				}
				if (action?.payload?.userId) {
					state.ownerUserId = action.payload.userId;
				}
				state.loadingStatus = 'loaded';
			})
			.addCase(fetchZkProofs.rejected, (state: WalletState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(hydrateWalletCredentials.fulfilled, (state: WalletState, action) => {
				if (action.payload) {
					state.zkProofs = action.payload.zkProofs;
					state.ephemeralKeyPair = action.payload.ephemeralKeyPair;
					state.ownerUserId = action.payload.userId;
					state.isEnabled = true;
				}
			});
	}
});

export const walletVaultListenerMiddleware = createListenerMiddleware();
walletVaultListenerMiddleware.startListening({
	matcher: isAnyOf(walletSlice.actions.setLogout, walletSlice.actions.resetState),
	effect: async () => {
		scrubLegacyWalletStorage();
		await clearWalletCredentials();
	}
});

export const getWalletState = (rootState: { [WALLET_FEATURE_KEY]: WalletState }): WalletState => rootState[WALLET_FEATURE_KEY];
export const walletReducer = walletSlice.reducer;
export const walletActions = {
	...walletSlice.actions,
	fetchWalletDetail,
	fetchEphemeralKeyPair,
	fetchZkProofs,
	hydrateWalletCredentials,
	sendTransaction,
	buyUserProPlan,
	claimAmountRedEnvelopeQR,
	claimRedEnvelopeQR
};

export const selectWalletDetail = createSelector(getWalletState, (state) => state?.wallet);

export const selectZkProofs = createSelector(getWalletState, (state) => state?.zkProofs);

export const selectEphemeralKeyPair = createSelector(getWalletState, (state) => state?.ephemeralKeyPair);

export const selectAddress = createSelector(getWalletState, (state) => state?.wallet?.address);

export const selectIsEnabledWallet = createSelector(getWalletState, (state) => state?.isEnabled);

export const selectIsWalletAvailable = createSelector(
	getWalletState,
	(state) => !!state?.isEnabled && !!state?.zkProofs && !!state?.ephemeralKeyPair
);
