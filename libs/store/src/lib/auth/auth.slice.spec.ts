import { captureSentryError } from '@mezon/logger';
import { publishSessionUpdate, subscribeSessionUpdate } from '@mezon/transport';
import { configureStore } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import { ensureSession, getMezonCtx, restoreLocalStorage } from '../helpers';
import { AUTH_FEATURE_KEY, authActions, authReducer, authenticateMezon, logOut, registrationPassword, setupSessionSyncListener } from './auth.slice';

const mockAuthenticateMezon = jest.fn();
const mockConnectSocket = jest.fn();
const mockRegistrationPassword = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/transport',
	() => ({
		grpcCodeFromEnvelopeStatus: (status: number) => {
			switch (status) {
				case 400:
					return 3;
				case 401:
					return 16;
				case 403:
					return 7;
				case 404:
					return 5;
				case 429:
					return 8;
				case 500:
					return 13;
				default:
					return 2;
			}
		},
		publishSessionUpdate: jest.fn(),
		resolveSessionWsUrl: (session: { ws_url?: string }) => session.ws_url || 'sock.mezon.ai',
		subscribeSessionUpdate: jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/utils', () => ({ clearPendingUploads: jest.fn(async () => undefined) }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../cache-metadata', () => ({ clearApiCallTracker: jest.fn() }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({ cdnSignatureActions: { removeAll: () => ({ type: 'cdn/removeAll' }) } }));
jest.mock('../channels/channelUser.slice', () => ({ listChannelsByUserActions: { removeAll: () => ({ type: 'channelUser/removeAll' }) } }));
jest.mock('../fcm/fcm.slice', () => ({ fcmActions: { clearGotifyToken: () => ({ type: 'fcm/clearGotifyToken' }) } }));
jest.mock('../helpers', () => ({
	ensureClientAsync: jest.fn(),
	ensureSession: jest.fn(),
	getMezonCtx: jest.fn(),
	restoreLocalStorage: jest.fn()
}));
jest.mock('../stream/videoStream.slice', () => ({
	getVideoStreamState: jest.fn(),
	videoStreamActions: { resetPlayback: () => ({ type: 'videoStream/resetPlayback' }) },
	watchStream: jest.fn()
}));
jest.mock('../voice/voice.slice', () => ({ voiceActions: { resetVoiceControl: () => ({ type: 'voice/resetVoiceControl' }) } }));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: { fetchZkProofs: jest.fn(), setLogout: () => ({ type: 'wallet/setLogout' }) } }));

const sessionWithoutIdToken = {
	token: 'jwt-token',
	refresh_token: 'refresh-token',
	session_id: 'session-123',
	api_url: 'https://api.mezon.ai',
	ws_url: 'sock.mezon.ai',
	created: true,
	created_at: 1000
};

const createStore = () => configureStore({ reducer: { [AUTH_FEATURE_KEY]: authReducer } });

describe('authenticateMezon', () => {
	let sessionRef: { current: unknown };
	let clientRef: { current: { authenticateMezon: jest.Mock } | null };

	beforeEach(() => {
		mockAuthenticateMezon.mockReset();
		mockConnectSocket.mockReset();
		jest.mocked(captureSentryError).mockReset();
		sessionRef = { current: null };
		clientRef = { current: { authenticateMezon: mockAuthenticateMezon } };
		jest.mocked(getMezonCtx).mockImplementation(() => ({ clientRef, sessionRef, connectSocket: mockConnectSocket }) as never);
	});

	it('fulfills and persists the session when connectSocket rejects before handshake', async () => {
		mockAuthenticateMezon.mockResolvedValueOnce(sessionWithoutIdToken);
		mockConnectSocket.mockRejectedValueOnce(new Error('Connection closed before receiving a handshake'));
		const store = createStore();

		const action = await store.dispatch(authenticateMezon('code'));

		expect(authenticateMezon.fulfilled.match(action)).toBe(true);
		expect(action.payload).toMatchObject({ token: 'jwt-token', session_id: 'session-123' });
		expect(sessionRef.current).toMatchObject({ token: 'jwt-token', session_id: 'session-123' });
		expect(mockConnectSocket).toHaveBeenCalledTimes(1);
		expect(captureSentryError).toHaveBeenCalledWith(expect.any(Error), 'auth/connectSocketAfterLogin');
	});

	it('fulfills and persists the session when connectSocket resolves', async () => {
		mockAuthenticateMezon.mockResolvedValueOnce(sessionWithoutIdToken);
		mockConnectSocket.mockResolvedValueOnce(undefined);
		const store = createStore();

		const action = await store.dispatch(authenticateMezon('code'));

		expect(authenticateMezon.fulfilled.match(action)).toBe(true);
		expect(action.payload).toMatchObject({ token: 'jwt-token', session_id: 'session-123' });
		expect(sessionRef.current).toMatchObject({ token: 'jwt-token', session_id: 'session-123' });
		expect(mockConnectSocket).toHaveBeenCalledTimes(1);
	});

	it('rejects with Invalid session without calling connectSocket when authenticateMezon resolves undefined', async () => {
		mockAuthenticateMezon.mockResolvedValueOnce(undefined);
		const store = createStore();

		const action = await store.dispatch(authenticateMezon('code'));

		expect(authenticateMezon.rejected.match(action)).toBe(true);
		expect(action.payload).toBe('Invalid session');
		expect(mockConnectSocket).not.toHaveBeenCalled();
	});

	it('rejects with Client not initialized when clientRef.current is null', async () => {
		clientRef.current = null;
		const store = createStore();

		const action = await store.dispatch(authenticateMezon('code'));

		expect(authenticateMezon.rejected.match(action)).toBe(true);
		expect(action.payload).toBe('Client not initialized');
		expect(mockConnectSocket).not.toHaveBeenCalled();
	});
});

describe('setupSessionSyncListener', () => {
	const s1 = sessionWithoutIdToken;
	const s2 = {
		...sessionWithoutIdToken,
		token: 'jwt-token-2',
		session_id: 'session-456'
	};

	let listener: Parameters<typeof subscribeSessionUpdate>[0];
	let store: ReturnType<typeof createStore>;

	beforeEach(() => {
		jest.mocked(subscribeSessionUpdate).mockReset();
		jest.mocked(subscribeSessionUpdate).mockImplementation((l) => {
			listener = l;
			return () => undefined;
		});
		store = createStore();
		setupSessionSyncListener(store);
	});

	it('sets session and sets isLogin true on cross-tab update when logged out', () => {
		listener({ session: s1, source: 'cross-tab', sequence: 1 });

		const state = store.getState();
		expect(state.auth.session).toEqual(s1);
		expect(state.auth.isLogin).toBe(true);
	});

	it('stores session and keeps isLogin false on refresh update when logged out', () => {
		listener({ session: s1, source: 'refresh', sequence: 1 });

		const state = store.getState();
		expect(state.auth.session).toEqual(s1);
		expect(state.auth.isLogin).toBe(false);
	});

	it('clears session and sets isLogin false on cross-tab null session update when logged in', () => {
		store.dispatch(authActions.setSession(s1));

		listener({ session: null, source: 'cross-tab', sequence: 1 });

		const state = store.getState();
		expect(state.auth.session).toBeNull();
		expect(state.auth.isLogin).toBe(false);
	});

	it('updates session to s2 and keeps isLogin true on refresh update when logged in', () => {
		store.dispatch(authActions.setSession(s1));

		listener({ session: s2, source: 'refresh', sequence: 1 });

		const state = store.getState();
		expect(state.auth.session).toEqual(s2);
		expect(state.auth.isLogin).toBe(true);
	});

	it('ignores updates with a sequence not greater than the last applied one', () => {
		listener({ session: s2, source: 'cross-tab', sequence: 2 });
		listener({ session: s1, source: 'cross-tab', sequence: 2 });
		listener({ session: null, source: 'cross-tab', sequence: 1 });

		const state = store.getState();
		expect(state.auth.session).toEqual(s2);
		expect(state.auth.isLogin).toBe(true);
	});
});

describe('registrationPassword', () => {
	beforeEach(() => {
		mockRegistrationPassword.mockReset();
		jest.mocked(ensureSession).mockReset();
		jest.mocked(toast.success).mockReset();
		jest.mocked(toast.error).mockReset();
		jest.mocked(captureSentryError).mockReset();
		jest.mocked(ensureSession).mockResolvedValue({
			client: { registrationPassword: mockRegistrationPassword },
			session: sessionWithoutIdToken
		} as never);
	});

	it('toasts incorrectCurrent and fulfills with undefined when client rejects with gRPC code 3 and oldPassword', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ code: 3, message: new Uint8Array() });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toBeUndefined();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.incorrectCurrent');
	});

	it('toasts updateFail when client rejects with gRPC code 13 and oldPassword', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ code: 13, message: new Uint8Array() });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toBeUndefined();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.updateFail');
	});

	it('toasts incorrectCurrent when client rejects with C envelope error code 400 and oldPassword', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ code: 0, error: { code: 400, message: 'x' } });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toBeUndefined();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.incorrectCurrent');
	});

	it('toasts incorrectCurrent when client rejects with legacy json response having code 3 and oldPassword', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ json: async () => ({ code: 3 }) });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toBeUndefined();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.incorrectCurrent');
	});

	it('toasts createFail when client rejects with Error without oldPassword', async () => {
		mockRegistrationPassword.mockRejectedValueOnce(new Error('Request timed out.'));
		const store = createStore();

		const action = await store.dispatch(registrationPassword({ email: 'user@example.com', password: 'newPassword1!' }));

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toBeUndefined();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.createFail');
	});

	it('rejects with value containing extracted message when isMobile is true', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ code: 0, error: { code: 400, message: 'x' } });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!', isMobile: true })
		);

		expect(registrationPassword.rejected.match(action)).toBe(true);
		expect(action.payload).toMatchObject({ message: 'x' });
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.incorrectCurrent');
	});

	it('toasts updateFail when a legacy response body cannot be parsed', async () => {
		mockRegistrationPassword.mockRejectedValueOnce({ json: async () => Promise.reject(new Error('empty body')) });
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.updateFail');
	});

	it('rejects with only a message when isMobile and the client rejects with a string', async () => {
		mockRegistrationPassword.mockRejectedValueOnce('Socket connection has not been established yet.');
		const store = createStore();

		const action = await store.dispatch(registrationPassword({ email: 'user@example.com', password: 'newPassword1!', isMobile: true }));

		expect(registrationPassword.rejected.match(action)).toBe(true);
		expect(action.payload).toEqual({ message: 'Socket connection has not been established yet.' });
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.createFail');
	});

	it('toasts once and does not throw when the client rejects with undefined', async () => {
		mockRegistrationPassword.mockRejectedValueOnce(undefined);
		const store = createStore();

		const action = await store.dispatch(registrationPassword({ email: 'user@example.com', password: 'newPassword1!' }));

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(toast.error).toHaveBeenCalledWith('accountSetting:setPasswordAccount.error.createFail');
	});

	it('toasts success and fulfills with response when client resolves', async () => {
		const response = { email: 'user@example.com' };
		mockRegistrationPassword.mockResolvedValueOnce(response);
		const store = createStore();

		const action = await store.dispatch(
			registrationPassword({ email: 'user@example.com', password: 'newPassword1!', oldPassword: 'oldPassword1!' })
		);

		expect(registrationPassword.fulfilled.match(action)).toBe(true);
		expect(action.payload).toEqual(response);
		expect(toast.success).toHaveBeenCalledTimes(1);
		expect(toast.success).toHaveBeenCalledWith('accountSetting:setPasswordAccount.toast.success');
		expect(toast.error).not.toHaveBeenCalled();
	});
});

describe('logOut', () => {
	let calls: string[];
	let finishServerLogout: () => void;
	let mockLogOutMezon: jest.Mock;

	beforeEach(() => {
		calls = [];
		mockLogOutMezon = jest.fn(async () => {
			calls.push('sessionLogout');
			await new Promise<void>((resolve) => {
				finishServerLogout = resolve;
			});
			calls.push('disconnect');
		});
		jest.mocked(publishSessionUpdate).mockReset();
		jest.mocked(publishSessionUpdate).mockImplementation((session, source) => {
			calls.push(`publish:${String(session)}:${source}`);
			return { session, source, sequence: 1 };
		});
		jest.mocked(restoreLocalStorage).mockReset();
		jest.mocked(restoreLocalStorage).mockImplementation(() => {
			calls.push('clearStorage');
		});
		jest.mocked(getMezonCtx).mockImplementation(() => ({ logOutMezon: mockLogOutMezon }) as never);
	});

	it('revokes the session and closes the socket before it publishes the logout and clears local state', async () => {
		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		const pending = store.dispatch(logOut({ device_id: 'user', platform: 'desktop' }));
		await Promise.resolve();

		expect(mockLogOutMezon).toHaveBeenCalledWith('user', 'desktop', false);
		expect(publishSessionUpdate).not.toHaveBeenCalled();
		expect(restoreLocalStorage).not.toHaveBeenCalled();
		expect(store.getState()[AUTH_FEATURE_KEY].isLogin).toBe(true);

		finishServerLogout();
		await pending;

		expect(calls).toEqual(['sessionLogout', 'disconnect', 'publish:null:logout', 'clearStorage']);
		expect(store.getState()[AUTH_FEATURE_KEY].isLogin).toBe(false);
		expect(store.getState()[AUTH_FEATURE_KEY].session).toBeNull();
	});

	it('still logs out locally when the server logout fails', async () => {
		mockLogOutMezon.mockRejectedValueOnce(new Error('sessionLogout timed out'));
		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));
		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

		await store.dispatch(logOut({}));

		expect(publishSessionUpdate).toHaveBeenCalledWith(null, 'logout');
		expect(restoreLocalStorage).toHaveBeenCalledTimes(1);
		expect(store.getState()[AUTH_FEATURE_KEY].isLogin).toBe(false);
		consoleError.mockRestore();
	});
});
