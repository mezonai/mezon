import { captureSentryError } from '@mezon/logger';
import { publishSessionUpdate, subscribeSessionUpdate } from '@mezon/transport';
import { clearCappKvStorage } from '@mezon/utils';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import { persistReducer, persistStore } from 'redux-persist';
import { ensureSession, getMezonCtx, restoreLocalStorage } from '../helpers';
import {
	AUTH_FEATURE_KEY,
	LOGOUT_REVOKE_TIMEOUT_MS,
	authActions,
	authLogoutCleanupListenerMiddleware,
	authReducer,
	authenticateMezon,
	logOut,
	registrationPassword,
	setupSessionSyncListener
} from './auth.slice';

const mockAuthenticateMezon = jest.fn();
const mockConnectSocket = jest.fn();
const mockRegistrationPassword = jest.fn();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock(
	'@mezon/transport',
	() => ({
		...jest.requireActual('../../../../transport/src/lib/sessionRecovery'),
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
jest.mock('@mezon/utils', () => ({
	clearPendingUploads: jest.fn(async () => undefined),
	clearCappKvStorage: jest.fn(async () => undefined)
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../badge/badgeService', () => ({ badgeService: { onReconnect: jest.fn() } }));
jest.mock('../cache-metadata', () => ({ clearApiCallTracker: jest.fn() }));
jest.mock('../cdnSignature/cdnSignature.slice', () => ({
	cdnSignatureActions: { removeAll: jest.fn(() => ({ type: 'cdnSignature/removeAll' })) }
}));
jest.mock('../channels/channelUser.slice', () => ({
	listChannelsByUserActions: { removeAll: jest.fn(() => ({ type: 'channelUser/removeAll' })) }
}));
jest.mock('../fcm/fcm.slice', () => ({
	fcmActions: { clearGotifyToken: jest.fn(() => ({ type: 'fcm/clearGotifyToken' })) }
}));
jest.mock('../gallery/gallery.slice', () => ({
	galleryActions: { removeAll: jest.fn(() => ({ type: 'gallery/removeAll' })) }
}));
jest.mock('../messages/messages.slice', () => ({
	messagesActions: { removeAll: jest.fn(() => ({ type: 'messages/removeAll' })) }
}));
jest.mock('../helpers', () => ({
	ensureClientAsync: jest.fn(),
	ensureSession: jest.fn(),
	getMezonCtx: jest.fn(),
	restoreLocalStorage: jest.fn()
}));
jest.mock('../stream/videoStream.slice', () => ({
	getVideoStreamState: jest.fn(),
	videoStreamActions: { resetPlayback: jest.fn(() => ({ type: 'videoStream/resetPlayback' })) },
	watchStream: jest.fn()
}));
jest.mock('../voice/voice.slice', () => ({
	voiceActions: { resetVoiceControl: jest.fn(() => ({ type: 'voice/resetVoiceControl' })) }
}));
jest.mock('../wallet/wallet.slice', () => ({
	walletActions: { fetchZkProofs: jest.fn(), setLogout: jest.fn(() => ({ type: 'wallet/setLogout' })) }
}));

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

describe('setupSessionSyncListener cross-tab account changes', () => {
	const token = (uid: string, version: string) => `header.${Buffer.from(JSON.stringify({ uid, jti: version })).toString('base64url')}.signature`;
	const sessionA = {
		...sessionWithoutIdToken,
		token: token('user-a', 'access-1'),
		refresh_token: token('user-a', 'refresh-1')
	};
	const sessionARefreshed = {
		...sessionA,
		token: token('user-a', 'access-2'),
		session_id: 'session-456'
	};
	const sessionB = {
		...sessionWithoutIdToken,
		token: token('user-b', 'access-1'),
		refresh_token: token('user-b', 'refresh-1')
	};

	let listener: Parameters<typeof subscribeSessionUpdate>[0];
	let store: ReturnType<typeof createStore>;
	let reload: jest.Mock;

	beforeEach(() => {
		reload = jest.fn();
		Object.defineProperty(globalThis, 'window', {
			value: { location: { reload } },
			configurable: true,
			writable: true
		});
		jest.mocked(subscribeSessionUpdate).mockReset();
		jest.mocked(subscribeSessionUpdate).mockImplementation((l) => {
			listener = l;
			return () => undefined;
		});
		store = createStore();
		setupSessionSyncListener(store);
	});

	afterEach(() => {
		Reflect.deleteProperty(globalThis, 'window');
	});

	it('reloads instead of replacing the session when another tab signs in as a different account', () => {
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: sessionB, source: 'cross-tab', sequence: 1 });

		expect(reload).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.session).toEqual(sessionA);
		expect(store.getState().auth.isLogin).toBe(true);
	});

	it('reloads instead of clearing the session when another tab logs out', () => {
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: null, source: 'cross-tab', sequence: 1 });

		expect(reload).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.session).toEqual(sessionA);
		expect(store.getState().auth.isLogin).toBe(true);
	});

	it('keeps applying same-account token refreshes without reloading', () => {
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: sessionARefreshed, source: 'cross-tab', sequence: 1 });

		expect(reload).not.toHaveBeenCalled();
		expect(store.getState().auth.session).toEqual(sessionARefreshed);
		expect(store.getState().auth.isLogin).toBe(true);
	});

	it('still adopts a login from another tab without reloading when this tab has no session', () => {
		listener({ session: sessionB, source: 'cross-tab', sequence: 1 });

		expect(reload).not.toHaveBeenCalled();
		expect(store.getState().auth.session).toEqual(sessionB);
		expect(store.getState().auth.isLogin).toBe(true);
	});

	it('reloads once on a rapid logout then different-account login without writing either into the store', () => {
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: null, source: 'cross-tab', sequence: 1 });
		listener({ session: sessionB, source: 'cross-tab', sequence: 2 });

		expect(reload).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.session).toEqual(sessionA);
	});

	it('ignores subsequent cross-tab and refresh updates after a reload has started', () => {
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: null, source: 'cross-tab', sequence: 1 });
		listener({ session: sessionARefreshed, source: 'cross-tab', sequence: 2 });
		listener({ session: sessionARefreshed, source: 'refresh', sequence: 3 });

		expect(reload).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.session).toEqual(sessionA);
		expect(store.getState().auth.isLogin).toBe(true);
	});

	it('falls back to the existing store update when window is unavailable', () => {
		Reflect.deleteProperty(globalThis, 'window');
		store.dispatch(authActions.setSession(sessionA));

		listener({ session: null, source: 'cross-tab', sequence: 1 });

		expect(store.getState().auth.session).toBeNull();
		expect(store.getState().auth.isLogin).toBe(false);
	});

	describe('with real redux-persist storage', () => {
		const accountSlice = createSlice({
			name: 'account',
			initialState: { profile: '' },
			reducers: {
				setProfile(state, action: { payload: string }) {
					state.profile = action.payload;
				}
			}
		});

		const createPersistedTestStore = async () => {
			const data = new Map<string, string>();
			const storage = {
				getItem: jest.fn(async (key: string) => data.get(key) ?? null),
				setItem: jest.fn(async (key: string, value: string) => {
					data.set(key, value);
				}),
				removeItem: jest.fn(async (key: string) => {
					data.delete(key);
				})
			};
			const persistedStore = configureStore({
				reducer: {
					[AUTH_FEATURE_KEY]: persistReducer({ key: 'auth', storage, timeout: 0 }, authReducer),
					account: persistReducer({ key: 'account', storage, timeout: 0 }, accountSlice.reducer)
				},
				middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false })
			});
			const persistor = await new Promise<ReturnType<typeof persistStore>>((resolve) => {
				const p = persistStore(persistedStore, undefined, () => resolve(p));
			});
			setupSessionSyncListener(persistedStore);
			return { persistedStore, persistor, data, storage };
		};

		it('stops all persisted slice writes once a cross-tab account switch triggers reload', async () => {
			const { persistedStore, persistor, data, storage } = await createPersistedTestStore();
			try {
				persistedStore.dispatch(authActions.setSession(sessionA));
				persistedStore.dispatch(accountSlice.actions.setProfile('user-a'));
				await persistor.flush();

				expect(JSON.parse(data.get('persist:auth') ?? '{}').session).toBe(JSON.stringify(sessionA));
				expect(JSON.parse(data.get('persist:account') ?? '{}').profile).toBe(JSON.stringify('user-a'));

				data.clear();
				const storedAuthB = JSON.stringify({ session: JSON.stringify(sessionB), isLogin: 'true' });
				const storedAccountB = JSON.stringify({ profile: JSON.stringify('user-b') });
				data.set('persist:auth', storedAuthB);
				data.set('persist:account', storedAccountB);
				storage.setItem.mockClear();

				listener({ session: sessionB, source: 'cross-tab', sequence: 1 });

				expect(reload).toHaveBeenCalledTimes(1);

				persistedStore.dispatch(accountSlice.actions.setProfile('user-a-late'));
				persistedStore.dispatch(authActions.setRedirectUrl('/stale-a'));
				await persistor.flush();

				expect(storage.setItem).not.toHaveBeenCalled();
				expect(data.get('persist:account')).toBe(storedAccountB);
				expect(data.get('persist:auth')).toBe(storedAuthB);
			} finally {
				persistor.pause();
			}
		});

		it('stops all persisted slice writes once a cross-tab logout triggers reload', async () => {
			const { persistedStore, persistor, data, storage } = await createPersistedTestStore();
			try {
				persistedStore.dispatch(authActions.setSession(sessionA));
				persistedStore.dispatch(accountSlice.actions.setProfile('user-a'));
				await persistor.flush();

				data.clear();
				storage.setItem.mockClear();

				listener({ session: null, source: 'cross-tab', sequence: 1 });

				expect(reload).toHaveBeenCalledTimes(1);

				persistedStore.dispatch(accountSlice.actions.setProfile('user-a-late'));
				persistedStore.dispatch(authActions.setRedirectUrl('/stale-a'));
				await persistor.flush();

				expect(storage.setItem).not.toHaveBeenCalled();
				expect(data.size).toBe(0);
			} finally {
				persistor.pause();
			}
		});

		it('keeps persisting when window is unavailable and fallback runs', async () => {
			Reflect.deleteProperty(globalThis, 'window');
			const { persistedStore, persistor, data, storage } = await createPersistedTestStore();
			try {
				persistedStore.dispatch(authActions.setSession(sessionA));
				persistedStore.dispatch(accountSlice.actions.setProfile('user-a'));
				await persistor.flush();
				storage.setItem.mockClear();

				listener({ session: null, source: 'cross-tab', sequence: 1 });
				persistedStore.dispatch(accountSlice.actions.setProfile('updated-after-logout'));
				await persistor.flush();

				expect(storage.setItem).toHaveBeenCalled();
				expect(JSON.parse(data.get('persist:auth') ?? '{}').session).toBe('null');
				expect(JSON.parse(data.get('persist:account') ?? '{}').profile).toBe(JSON.stringify('updated-after-logout'));
			} finally {
				persistor.pause();
			}
		});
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
	beforeEach(() => {
		jest.mocked(publishSessionUpdate).mockReset();
	});

	it('revokes the captured session first, then closes the socket, then dispatches auth/setLogout', async () => {
		const events: string[] = [];
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
		const mockLogOutMezon = jest.fn(async () => {
			events.push('logOutMezon');
		});
		const mockRevokeSession = jest.fn(async () => {
			events.push('revokeSession:start');
			await Promise.resolve();
			events.push('revokeSession:end');
		});
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);
		jest.mocked(publishSessionUpdate).mockImplementationOnce((session) => {
			sessionRef.current = session as typeof sessionWithoutIdToken | null;
		});

		const store = configureStore({
			reducer: { [AUTH_FEATURE_KEY]: authReducer },
			middleware: (getDefaultMiddleware) =>
				getDefaultMiddleware().concat(() => (next) => (action) => {
					if ((action as { type?: string }).type === authActions.setLogout.type) {
						events.push('auth/setLogout');
					}
					return next(action);
				})
		});
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(events).toEqual(['revokeSession:start', 'revokeSession:end', 'logOutMezon', 'auth/setLogout']);
		expect(mockRevokeSession).toHaveBeenCalledTimes(1);
		expect(mockRevokeSession).toHaveBeenCalledWith(sessionWithoutIdToken, 'device-1', 'web');
		expect(sessionRef.current).toBeNull();
		expect(store.getState().auth.isLogin).toBe(false);
		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', false);
	});

	it('logs out without calling revokeSession when skipServerRevoke is true', async () => {
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn().mockResolvedValue(undefined);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		await store.dispatch(logOut({ skipServerRevoke: true }));

		expect(store.getState().auth.isLogin).toBe(false);
		expect(store.getState().auth.session).toBeNull();
		expect(mockRevokeSession).not.toHaveBeenCalled();
		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon).toHaveBeenCalledWith(undefined, undefined, false);
	});

	it('finishes logOut and runs setLogout and logOutMezon after LOGOUT_REVOKE_TIMEOUT_MS when revokeSession never resolves', async () => {
		jest.useFakeTimers();
		try {
			const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
			const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
			const mockRevokeSession = jest.fn(() => new Promise<void>(() => undefined));
			jest.mocked(getMezonCtx).mockImplementation(
				() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never
			);

			const store = createStore();
			store.dispatch(authActions.setSession(sessionWithoutIdToken));

			const promise = store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

			expect(mockRevokeSession).toHaveBeenCalledTimes(1);
			expect(store.getState().auth.isLogin).toBe(true);
			expect(mockLogOutMezon).not.toHaveBeenCalled();

			await jest.advanceTimersByTimeAsync(LOGOUT_REVOKE_TIMEOUT_MS);
			await promise;

			expect(store.getState().auth.isLogin).toBe(false);
			expect(store.getState().auth.session).toBeNull();
			expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
			expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', false);
		} finally {
			jest.useRealTimers();
		}
	});

	it('deduplicates concurrent logOut calls so revokeSession is invoked only once', async () => {
		let resolveRevoke: (() => void) | undefined;
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveRevoke = resolve;
				})
		);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		const first = store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));
		const second = store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(mockRevokeSession).toHaveBeenCalledTimes(1);
		resolveRevoke?.();
		await Promise.all([first, second]);

		expect(mockRevokeSession).toHaveBeenCalledTimes(1);
		expect(store.getState().auth.isLogin).toBe(false);
		expect(mockLogOutMezon).toHaveBeenCalledTimes(2);
	});

	it('still runs clean-up when revokeSession rejects', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			const error = new Error('network error');
			const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
			const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
			const mockRevokeSession = jest.fn().mockRejectedValueOnce(error);
			jest.mocked(getMezonCtx).mockImplementation(
				() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never
			);

			const store = createStore();
			store.dispatch(authActions.setSession(sessionWithoutIdToken));

			await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

			expect(mockRevokeSession).toHaveBeenCalledTimes(1);
			expect(consoleErrorSpy).toHaveBeenCalledWith('error: ', error);
			expect(store.getState().auth.isLogin).toBe(false);
			expect(store.getState().auth.session).toBeNull();
			expect(publishSessionUpdate).toHaveBeenCalledWith(null, 'logout');
			expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
			expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', false);
		} finally {
			consoleErrorSpy.mockRestore();
		}
	});

	it('revokes when token is empty and refresh_token is present', async () => {
		const refreshOnlySession = { ...sessionWithoutIdToken, token: '' };
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: refreshOnlySession };
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn().mockResolvedValue(undefined);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();
		store.dispatch(authActions.setSession(refreshOnlySession));

		await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(mockRevokeSession).toHaveBeenCalledTimes(1);
		expect(mockRevokeSession).toHaveBeenCalledWith(refreshOnlySession, 'device-1', 'web');
		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', false);
	});

	it('does not call revokeSession when neither sessionRef nor Redux session has token or refresh_token', async () => {
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = {
			current: { ...sessionWithoutIdToken, token: '', refresh_token: '' }
		};
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn().mockResolvedValue(undefined);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();

		await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(mockRevokeSession).not.toHaveBeenCalled();
		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', true);
	});

	it('revokes the Redux session when sessionRef.current has neither token nor refresh_token', async () => {
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = {
			current: { ...sessionWithoutIdToken, token: '', refresh_token: '' }
		};
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn().mockResolvedValue(undefined);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(mockRevokeSession).toHaveBeenCalledTimes(1);
		expect(mockRevokeSession).toHaveBeenCalledWith(sessionWithoutIdToken, 'device-1', 'web');
		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon).toHaveBeenCalledWith('device-1', 'web', false);
	});

	it('calls logOutMezon with exactly three arguments', async () => {
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
		const mockLogOutMezon = jest.fn().mockResolvedValue(undefined);
		const mockRevokeSession = jest.fn().mockResolvedValue(undefined);
		jest.mocked(getMezonCtx).mockImplementation(() => ({ revokeSession: mockRevokeSession, sessionRef, logOutMezon: mockLogOutMezon }) as never);

		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		await store.dispatch(logOut({ device_id: 'device-1', platform: 'web' }));

		expect(mockLogOutMezon).toHaveBeenCalledTimes(1);
		expect(mockLogOutMezon.mock.calls[0]).toHaveLength(3);
		expect(mockLogOutMezon.mock.calls[0]).toEqual(['device-1', 'web', false]);
	});
});

describe('logOut clean-up order', () => {
	let calls: string[];
	let finishServerLogout: () => void;
	let mockLogOutMezon: jest.Mock;

	beforeEach(() => {
		calls = [];
		mockLogOutMezon = jest.fn(async () => {
			calls.push('logOutMezon:start');
			await new Promise<void>((resolve) => {
				finishServerLogout = resolve;
			});
			calls.push('logOutMezon:end');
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

	it('closes the socket (logOutMezon) before it publishes the logout and clears local state', async () => {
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

		expect(calls).toEqual(['logOutMezon:start', 'logOutMezon:end', 'publish:null:logout', 'clearStorage']);
		expect(restoreLocalStorage).toHaveBeenCalledWith(expect.arrayContaining(['mezon:surface-material:v1', 'persist:emojiRecent']));
		expect(store.getState()[AUTH_FEATURE_KEY].isLogin).toBe(false);
		expect(store.getState()[AUTH_FEATURE_KEY].session).toBeNull();
	});

	it('still logs out locally when logOutMezon fails', async () => {
		mockLogOutMezon.mockRejectedValueOnce(new Error('disconnect failed'));
		const store = createStore();
		store.dispatch(authActions.setSession(sessionWithoutIdToken));
		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

		await store.dispatch(logOut({}));

		expect(publishSessionUpdate).toHaveBeenCalledWith(null, 'logout');
		expect(restoreLocalStorage).toHaveBeenCalledTimes(1);
		expect(store.getState()[AUTH_FEATURE_KEY].isLogin).toBe(false);
		consoleError.mockRestore();
	});

	const withMockLocalStorage = async (initialEntries: Array<[string, string]>, run: (storageMap: Map<string, string>) => Promise<void>) => {
		const storageMap = new Map<string, string>(initialEntries);
		const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
		Object.defineProperty(globalThis, 'localStorage', {
			value: {
				get length() {
					return storageMap.size;
				},
				key(index: number) {
					return Array.from(storageMap.keys())[index] ?? null;
				},
				getItem(key: string) {
					return storageMap.get(key) ?? null;
				},
				setItem(key: string, val: string) {
					storageMap.set(key, val);
				},
				removeItem(key: string) {
					storageMap.delete(key);
				},
				clear() {
					storageMap.clear();
				}
			},
			configurable: true,
			writable: true
		});

		try {
			await run(storageMap);
		} finally {
			if (prevDescriptor) {
				Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
			} else {
				delete (globalThis as Record<string, unknown>).localStorage;
			}
		}
	};

	it('clears only the logging-out user personal reminders on logOut and preserves other accounts in restoreLocalStorage', async () => {
		await withMockLocalStorage(
			[
				['mezon:personal_reminders:v1:user-7', '[{"id":1}]'],
				['mezon:personal_reminders:v1:user-8', '[{"id":2}]'],
				['other_ephemeral_key', 'gone']
			],
			async (storageMap) => {
				const store = createStore();
				store.dispatch(authActions.setSession({ ...sessionWithoutIdToken, user_id: 'user-7' }));
				const pending = store.dispatch(logOut({}));
				finishServerLogout();
				await pending;

				expect(storageMap.has('mezon:personal_reminders:v1:user-7')).toBe(false);
				expect(storageMap.has('mezon:personal_reminders:v1:user-8')).toBe(true);
				expect(restoreLocalStorage).not.toHaveBeenCalledWith(expect.arrayContaining(['mezon:personal_reminders:v1:user-7']));
				expect(restoreLocalStorage).toHaveBeenCalledWith(expect.arrayContaining(['mezon:personal_reminders:v1:user-8']));
				expect(restoreLocalStorage).not.toHaveBeenCalledWith(expect.arrayContaining(['other_ephemeral_key']));
			}
		);
	});

	it('resolves logout user id from sessionRef JWT claims when redux has no account or session', async () => {
		const refToken = `header.${Buffer.from(JSON.stringify({ uid: 'user-7' })).toString('base64url')}.signature`;
		jest.mocked(getMezonCtx).mockImplementation(
			() =>
				({
					logOutMezon: mockLogOutMezon,
					sessionRef: { current: { ...sessionWithoutIdToken, token: refToken } }
				}) as never
		);

		await withMockLocalStorage(
			[
				['mezon:personal_reminders:v1:user-7', '[{"id":1}]'],
				['mezon:personal_reminders:v1:user-8', '[{"id":2}]'],
				['other_ephemeral_key', 'gone']
			],
			async (storageMap) => {
				const store = createStore();
				const pending = store.dispatch(logOut({}));
				finishServerLogout();
				await pending;

				expect(storageMap.has('mezon:personal_reminders:v1:user-7')).toBe(false);
				expect(storageMap.has('mezon:personal_reminders:v1:user-8')).toBe(true);
				expect(restoreLocalStorage).not.toHaveBeenCalledWith(expect.arrayContaining(['mezon:personal_reminders:v1:user-7']));
				expect(restoreLocalStorage).toHaveBeenCalledWith(expect.arrayContaining(['mezon:personal_reminders:v1:user-8']));
				expect(restoreLocalStorage).not.toHaveBeenCalledWith(expect.arrayContaining(['other_ephemeral_key']));
			}
		);
	});

	it('clears Capp KV storage on logOut and when setLogout or resetSession is dispatched directly', async () => {
		jest.mocked(clearCappKvStorage).mockClear();
		const sessionRef: { current: typeof sessionWithoutIdToken | null } = { current: sessionWithoutIdToken };
		jest.mocked(getMezonCtx).mockImplementation(
			() => ({ revokeSession: jest.fn(async () => undefined), sessionRef, logOutMezon: jest.fn(async () => undefined) }) as never
		);

		const store = configureStore({
			reducer: { [AUTH_FEATURE_KEY]: authReducer },
			middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(authLogoutCleanupListenerMiddleware.middleware)
		});
		store.dispatch(authActions.setSession(sessionWithoutIdToken));

		await store.dispatch(logOut({ skipServerRevoke: true }));
		expect(clearCappKvStorage).toHaveBeenCalled();

		jest.mocked(clearCappKvStorage).mockClear();
		store.dispatch(authActions.setLogout());
		await Promise.resolve();
		expect(clearCappKvStorage).toHaveBeenCalledTimes(1);

		jest.mocked(clearCappKvStorage).mockClear();
		store.dispatch(authActions.resetSession());
		await Promise.resolve();
		expect(clearCappKvStorage).toHaveBeenCalledTimes(1);
	});
});
