import { configureStore } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import { ensureSession, withRetry } from '../helpers';
import {
	ACCOUNT_FEATURE_KEY,
	accountActions,
	accountReducer,
	addPhoneNumber,
	buildOwnProfileAccountPatch,
	confirmLinkMezonOTP,
	getUserProfile,
	selectAnonymousMode,
	selectTopicAnonymousMode,
	updateAccountUsername
} from './account.slice';

const mockUpdateUsername = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({ notificationService: { setUserStatus: jest.fn() } }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../auth/auth.slice', () => ({
	authActions: {
		setLogout: () => ({ type: 'auth/setLogout' }),
		updateSession: (payload: unknown) => ({ type: 'auth/updateSession', payload })
	}
}));
jest.mock('../cache-metadata', () => ({
	clearApiCallTracker: jest.fn(),
	createApiKey: jest.fn(),
	createCacheMetadata: jest.fn(),
	markApiFirstCalled: jest.fn(),
	shouldForceApiCall: jest.fn(() => true)
}));
jest.mock('../app/setting.slice', () => ({
	settingActions: { setSettingLocal: jest.fn((id: string) => ({ type: 'setting/setSettingLocal', payload: id })) }
}));
jest.mock('../decorations/decorations.slice', () => ({
	fetchUserDecorations: jest.fn((ids: string[]) => ({ type: 'decorations/fetchUserDecorations', payload: ids }))
}));
jest.mock('../helpers', () => ({ ensureSession: jest.fn(), getMezonCtx: jest.fn(), withRetry: jest.fn() }));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: {
		setLogout: () => ({ type: 'wallet/setLogout' }),
		fetchWalletDetail: jest.fn((arg: unknown) => ({ type: 'wallet/fetchWalletDetail', payload: arg }))
	}
}));

const createStore = () => configureStore({ reducer: { [ACCOUNT_FEATURE_KEY]: accountReducer, auth: () => ({ session: null }) } });

describe('confirmLinkMezonOTP', () => {
	const mockConfirmLinkMezonOTP = jest.fn();
	const session = { token: 'existing-session' };
	const request = { req_id: 'email-request', otp_code: '123456' };

	beforeEach(() => {
		jest.clearAllMocks();
		mockConfirmLinkMezonOTP.mockReset();
		jest.mocked(ensureSession).mockResolvedValue({
			client: { confirmLinkMezonOTP: mockConfirmLinkMezonOTP },
			session
		} as never);
	});

	it('confirms the link using the existing session', async () => {
		mockConfirmLinkMezonOTP.mockResolvedValueOnce({});
		const store = createStore();

		await expect(store.dispatch(accountActions.confirmLinkMezonOTP(request)).unwrap()).resolves.toEqual({});

		expect(mockConfirmLinkMezonOTP).toHaveBeenCalledWith(session, request);
	});

	it.each([{ code: 3, message: 'Invalid OTP' }, undefined])('rejects failed OTPs so the modal can display one local error: %p', async (error) => {
		mockConfirmLinkMezonOTP.mockRejectedValueOnce(error);
		const result = createStore().dispatch(confirmLinkMezonOTP(request));

		await expect(result.unwrap()).rejects.toEqual(error ?? 'Unable to confirm link OTP');
		const action = await result;
		expect(confirmLinkMezonOTP.rejected.match(action)).toBe(true);
		expect((action.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
	});

	it('does not treat a missing API response as a successful confirmation', async () => {
		mockConfirmLinkMezonOTP.mockResolvedValueOnce(undefined);

		await expect(createStore().dispatch(confirmLinkMezonOTP(request)).unwrap()).rejects.toBe('Invalid link email confirmation');
	});

	it('rejects session failures without calling the confirmation API', async () => {
		jest.mocked(ensureSession).mockRejectedValueOnce(new Error('Session unavailable'));

		await expect(createStore().dispatch(confirmLinkMezonOTP(request)).unwrap()).rejects.toBe('Session unavailable');
		expect(mockConfirmLinkMezonOTP).not.toHaveBeenCalled();
	});
});

describe('deleteAccount', () => {
	const mockDeleteAccount = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
		mockDeleteAccount.mockReset();
		jest.mocked(ensureSession).mockResolvedValue({ client: { deleteAccount: mockDeleteAccount }, session: { token: 't' } } as never);
	});

	it('signs out without an error once the account is deleted', async () => {
		mockDeleteAccount.mockResolvedValueOnce({ code: 0 });
		const action = await createStore().dispatch(accountActions.deleteAccount());
		expect(accountActions.deleteAccount.fulfilled.match(action)).toBe(true);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it.each([
		{ error: { code: 9 }, message: 'accountSetting:toast.deleteAccount.ownsClan' },
		{ error: { status: 412 }, message: 'accountSetting:toast.deleteAccount.ownsClan' },
		{ error: { status: 400 }, message: 'accountSetting:toast.deleteAccount.error' },
		{ error: { code: 13 }, message: 'accountSetting:toast.deleteAccount.error' },
		{ error: 'Request timed out.', message: 'accountSetting:toast.deleteAccount.error' }
	])('explains why the account was kept: %p', async ({ error, message }) => {
		mockDeleteAccount.mockRejectedValueOnce(error);
		const action = await createStore().dispatch(accountActions.deleteAccount());
		expect(accountActions.deleteAccount.rejected.match(action)).toBe(true);
		expect(toast.error).toHaveBeenCalledWith(message);
	});
});

describe('addPhoneNumber link conflict', () => {
	const mockLinkSMS = jest.fn();

	beforeEach(() => {
		jest.clearAllMocks();
		mockLinkSMS.mockReset().mockRejectedValue({ code: 6 });
		jest.mocked(ensureSession).mockResolvedValue({ client: { linkSMS: mockLinkSMS }, session: { token: 't' } } as never);
	});

	it.each([
		{ linked: undefined, requested: '+84912345678', toAnother: true, toThis: false },
		{ linked: '+84912345678', requested: '+84912345678', toAnother: false, toThis: true },
		{ linked: '+84911680111', requested: '+84912345678', toAnother: false, toThis: false }
	])('reports whose number blocked the link: %p', async ({ linked, requested, toAnother, toThis }) => {
		jest.mocked(withRetry).mockResolvedValueOnce({ user: { id: 'u-1', phone_number: linked } } as never);

		const result = createStore().dispatch(addPhoneNumber({ data: { phone_number: requested } }));

		await expect(result.unwrap()).rejects.toEqual({ code: 6, linkedToAnotherAccount: toAnother, linkedToThisAccount: toThis });
	});
});

describe('turnOffAnonymous', () => {
	it.each([true, false])('still clears a single channel without changing other channels (reset topic: %s)', (topic) => {
		const store = createStore();
		store.dispatch(accountActions.setAnonymousMode('channel-1'));
		store.dispatch(accountActions.setAnonymousMode('channel-2'));
		store.dispatch(accountActions.setTopicAnonymousMode());

		store.dispatch(accountActions.turnOffAnonymous({ id: 'channel-1', topic }));

		expect(store.getState().account.anonymousMode).toEqual({ 'channel-2': true });
		expect(store.getState().account.topicAnonymousMode).toBe(!topic);
	});
});

describe('updateAccountUsername', () => {
	beforeEach(() => {
		mockUpdateUsername.mockReset();
		jest.mocked(ensureSession).mockResolvedValue({
			client: { updateUsername: mockUpdateUsername },
			session: { token: 't' },
			sessionRef: { current: null }
		} as never);
	});

	it('rejects with toast disabled so the global error modal stays closed', async () => {
		mockUpdateUsername.mockRejectedValueOnce({ code: 3 });

		const action = await createStore().dispatch(updateAccountUsername({ username: 'taken' }));

		expect(updateAccountUsername.rejected.match(action)).toBe(true);
		expect((action.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
		expect(action.payload).toEqual({ code: 3 });
	});

	it('keeps the toast-disabled meta when the client rejects with undefined', async () => {
		mockUpdateUsername.mockRejectedValueOnce(undefined);

		const action = await createStore().dispatch(updateAccountUsername({ username: 'taken' }));

		expect(updateAccountUsername.rejected.match(action)).toBe(true);
		expect(action.payload).toBeNull();
		expect((action.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
	});
});

describe('buildOwnProfileAccountPatch and getUserProfile decoration fetch', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.mocked(ensureSession).mockResolvedValue({
			client: { getAccount: jest.fn() },
			session: { token: 't' },
			sessionRef: { current: null }
		} as never);
	});

	it('preserves stored encrypt_private_key when event encrypt_private_key is empty or unchanged', () => {
		expect(buildOwnProfileAccountPatch({ encrypt_private_key: '' }, 'enc-stored-key')).toBeNull();
		expect(buildOwnProfileAccountPatch({ encrypt_private_key: undefined }, 'enc-stored-key')).toBeNull();
		expect(buildOwnProfileAccountPatch({ encrypt_private_key: 'enc-stored-key' }, 'enc-stored-key')).toBeNull();
	});

	it('applies non-empty encrypt_private_key from own profile event while preserving pro_plan', () => {
		let state = accountReducer(undefined, { type: 'init' });
		state = {
			...state,
			userProfile: {
				pro_plan: true,
				encrypt_private_key: 'enc-old',
				user: { id: 'u-1', pro_plan: true }
			} as never
		};

		const patch = buildOwnProfileAccountPatch({ encrypt_private_key: 'enc-new' }, state.userProfile?.encrypt_private_key);
		expect(patch).not.toBeNull();
		state = accountReducer(state, accountActions.setUpdateAccount(patch as never));

		expect(state.userProfile?.encrypt_private_key).toBe('enc-new');
		expect(state.userProfile?.pro_plan).toBe(true);
	});

	it('preserves encrypt_private_key when setUpdateAccount applies profile edits without encrypt_private_key', () => {
		let state = accountReducer(undefined, { type: 'init' });
		state = {
			...state,
			userProfile: {
				encrypt_private_key: 'enc-existing',
				user: { id: 'u-1', display_name: 'Old Name' }
			} as never
		};

		state = accountReducer(
			state,
			accountActions.setUpdateAccount({
				encrypt_private_key: undefined,
				user: { display_name: 'New Name' }
			} as never)
		);

		expect(state.userProfile?.encrypt_private_key).toBe('enc-existing');
		expect(state.userProfile?.user?.display_name).toBe('New Name');
	});

	it('dispatches fetchUserDecorations for own Pro account after getUserProfile loads and skips non-Pro', async () => {
		const dispatched: unknown[] = [];
		const dispatch = jest.fn((action: unknown) => {
			dispatched.push(action);
			return action;
		});
		const getState = () => ({ [ACCOUNT_FEATURE_KEY]: accountReducer(undefined, { type: 'init' }), auth: { session: { token: 't' } } });

		jest.mocked(withRetry).mockResolvedValueOnce({ pro_plan: true, user: { id: 'u-pro', pro_plan: true } } as never);
		await getUserProfile()(dispatch as never, getState, undefined);
		expect(dispatched).toContainEqual({ type: 'decorations/fetchUserDecorations', payload: ['u-pro'] });

		dispatched.length = 0;
		jest.mocked(withRetry).mockResolvedValueOnce({ pro_plan: false, user: { id: 'u-free', pro_plan: false } } as never);
		await getUserProfile()(dispatch as never, getState, undefined);
		expect(dispatched.some((a) => (a as { type?: string }).type === 'decorations/fetchUserDecorations')).toBe(false);
	});
});

describe('selectAnonymousMode and selectTopicAnonymousMode', () => {
	const createAccountState = (overrides: { anonymousMode?: Record<string, true>; topicAnonymousMode?: boolean } = {}) => ({
		...accountReducer(undefined, { type: 'init' }),
		...overrides
	});

	it('respects current clan prevent_anonymous for channel anonymous mode while preserving stored state', () => {
		const account = createAccountState({ anonymousMode: { c1: true } });

		const allowedState = {
			[ACCOUNT_FEATURE_KEY]: account,
			clans: {
				currentClanId: 'clan-allowed',
				entities: { 'clan-allowed': { id: 'clan-allowed', prevent_anonymous: false } }
			}
		};
		expect(selectAnonymousMode(allowedState as never, 'c1')).toBe(true);

		const preventedState = {
			[ACCOUNT_FEATURE_KEY]: account,
			clans: {
				currentClanId: 'clan-prevented',
				entities: {
					'clan-allowed': { id: 'clan-allowed', prevent_anonymous: false },
					'clan-prevented': { id: 'clan-prevented', prevent_anonymous: true }
				}
			}
		};
		expect(selectAnonymousMode(preventedState as never, 'c1')).toBe(false);

		const switchedBackState = {
			[ACCOUNT_FEATURE_KEY]: account,
			clans: {
				currentClanId: 'clan-allowed',
				entities: preventedState.clans.entities
			}
		};
		expect(selectAnonymousMode(switchedBackState as never, 'c1')).toBe(true);
	});

	it('respects current clan prevent_anonymous for topic anonymous mode', () => {
		const account = createAccountState({ topicAnonymousMode: true });

		const allowedState = {
			[ACCOUNT_FEATURE_KEY]: account,
			clans: {
				currentClanId: 'clan-allowed',
				entities: { 'clan-allowed': { id: 'clan-allowed', prevent_anonymous: false } }
			}
		};
		expect(selectTopicAnonymousMode(allowedState as never)).toBe(true);

		const preventedState = {
			[ACCOUNT_FEATURE_KEY]: account,
			clans: {
				currentClanId: 'clan-prevented',
				entities: { 'clan-prevented': { id: 'clan-prevented', prevent_anonymous: true } }
			}
		};
		expect(selectTopicAnonymousMode(preventedState as never)).toBe(false);
	});

	it('returns unchanged raw values when there is no current clan', () => {
		const enabledAccount = createAccountState({ anonymousMode: { c1: true }, topicAnonymousMode: true });
		const disabledAccount = createAccountState({ anonymousMode: {}, topicAnonymousMode: false });

		const nullClanEnabled = {
			[ACCOUNT_FEATURE_KEY]: enabledAccount,
			clans: { currentClanId: null, entities: { c: { id: 'c', prevent_anonymous: true } } }
		};
		const dmClanEnabled = {
			[ACCOUNT_FEATURE_KEY]: enabledAccount,
			clans: { currentClanId: '0', entities: { c: { id: 'c', prevent_anonymous: true } } }
		};
		const missingClansEnabled = {
			[ACCOUNT_FEATURE_KEY]: enabledAccount
		};

		expect(selectAnonymousMode(nullClanEnabled as never, 'c1')).toBe(true);
		expect(selectTopicAnonymousMode(nullClanEnabled as never)).toBe(true);
		expect(selectAnonymousMode(dmClanEnabled as never, 'c1')).toBe(true);
		expect(selectTopicAnonymousMode(dmClanEnabled as never)).toBe(true);
		expect(selectAnonymousMode(missingClansEnabled as never, 'c1')).toBe(true);
		expect(selectTopicAnonymousMode(missingClansEnabled as never)).toBe(true);

		const nullClanDisabled = {
			[ACCOUNT_FEATURE_KEY]: disabledAccount,
			clans: { currentClanId: null, entities: {} }
		};
		expect(selectAnonymousMode(nullClanDisabled as never, 'c1')).toBe(false);
		expect(selectTopicAnonymousMode(nullClanDisabled as never)).toBe(false);
	});
});
