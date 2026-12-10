import { notificationService, trackError } from '@mezon/utils';
import { configureStore } from '@reduxjs/toolkit';
import { errorListenerMiddleware } from '../errors/errors.listener';
import { ensureSession } from '../helpers';
import { toastsReducer } from '../toasts/toasts.slice';
import { connectNotificationService, fcmActions, fcmReducer, registFcmDeviceToken } from './fcm.slice';

const mockRegisterDevice = jest.fn();

jest.mock('@mezon/utils', () => ({ notificationService: { connect: jest.fn() }, trackError: jest.fn() }));
jest.mock('@mezon/transport', () => ({ grpcCodeFromEnvelopeStatus: () => 13 }), { virtual: true });
jest.mock('@sentry/browser', () => ({ captureException: jest.fn() }));
jest.mock('../account/account.slice', () => ({ selectCurrentUserId: (state: { auth: AuthState }) => state.auth.session?.user_id || '' }));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: jest.fn(),
	withRetry: (callback: (session: object) => unknown) => callback({ token: 'api-token' })
}));

type Session = { user_id: string; session_id: string; token: string };
type AuthState = { isLogin: boolean; session: Session | null };
const initialSession: Session = { user_id: 'user-a', session_id: 'session-a', token: 'token-a' };
const createStore = () =>
	configureStore({
		reducer: {
			fcm: fcmReducer,
			toasts: toastsReducer,
			auth: (state: AuthState = { isLogin: true, session: initialSession }, action: { type: string; payload?: Session | null }) => {
				if (action.type === 'auth/setLogout' || action.type === 'auth/resetSession') return { isLogin: false, session: null };
				return action.type === 'test/setSession' ? { isLogin: !!action.payload, session: action.payload || null } : state;
			}
		},
		middleware: (getDefaultMiddleware) => getDefaultMiddleware().prepend(errorListenerMiddleware.middleware)
	});

const logOut = (store: ReturnType<typeof createStore>) => {
	store.dispatch({ type: 'test/setSession', payload: null });
	store.dispatch(fcmActions.clearGotifyToken());
};

beforeEach(() => {
	jest.useFakeTimers();
	jest.resetAllMocks();
	jest.mocked(ensureSession).mockResolvedValue({ client: { registFCMDeviceToken: mockRegisterDevice } } as never);
	mockRegisterDevice.mockImplementation(
		() => new Promise((resolve) => setTimeout(() => resolve({ token: 'notify-a', device_id: 'device-a' }), 1000))
	);
});

afterEach(() => {
	jest.restoreAllMocks();
	jest.useRealTimers();
});

it.each([{ code: 13 }, { code: 13, message: 'Internal error' }, { code: 14, message: 'Service unavailable' }])(
	'keeps failed push registration out of the global modal: %j',
	async (error) => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		mockRegisterDevice.mockRejectedValueOnce(error);
		const store = createStore();
		const result = await store.dispatch(connectNotificationService());
		await jest.advanceTimersByTimeAsync(0);

		expect(connectNotificationService.rejected.match(result)).toBe(true);
		expect(trackError).toHaveBeenCalled();
		expect(store.getState().toasts.toastErrors).toEqual([]);
		expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
		expect(notificationService.connect).not.toHaveBeenCalled();

		mockRegisterDevice.mockResolvedValueOnce({ token: 'notify-a' });
		await store.dispatch(connectNotificationService());
		expect(notificationService.connect).toHaveBeenCalledWith('notify-a', 'user-a');
	}
);

it('still routes a channel permission failure to the modal', async () => {
	const store = createStore();
	store.dispatch({ type: 'channels/fetch/rejected', error: { message: 'Rejected' }, payload: { code: 7, message: 'Permission denied' } });
	await jest.advanceTimersByTimeAsync(0);
	expect(store.getState().toasts.toastErrors).toEqual([expect.objectContaining({ code: 7, message: 'Permission denied' })]);
});

it.each(['empty response', 'server error'])('handles direct device registration without a modal on %s', async (failure) => {
	jest.spyOn(console, 'warn').mockImplementation(() => undefined);
	if (failure === 'server error') mockRegisterDevice.mockRejectedValueOnce({ code: 13 });
	else mockRegisterDevice.mockResolvedValueOnce(null);
	const store = createStore();
	await store.dispatch(registFcmDeviceToken({ session: initialSession, tokenId: 'push-token', deviceId: 'device' }));
	await jest.advanceTimersByTimeAsync(0);
	expect(store.getState().toasts.toastErrors).toEqual([]);
});

it('connects and stores the registration result while the session remains current', async () => {
	const store = createStore();
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(notificationService.connect).toHaveBeenCalledWith('notify-a', 'user-a');
	expect(store.getState().fcm).toEqual({ token: 'notify-a', deviceId: 'device-a' });
});

it('discards a registration that resolves after logout without restoring the token', async () => {
	const store = createStore();
	store.dispatch(fcmActions.setGotifyToken('previous-token'));
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(0);
	expect(mockRegisterDevice).toHaveBeenCalledTimes(1);

	logOut(store);
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(notificationService.connect).not.toHaveBeenCalled();
	expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
});

it('does not register when logout happens while waiting for the API client', async () => {
	jest.mocked(ensureSession).mockImplementation(
		() => new Promise((resolve) => setTimeout(() => resolve({ client: { registFCMDeviceToken: mockRegisterDevice } } as never), 1000))
	);
	const store = createStore();
	const request = store.dispatch(connectNotificationService());
	logOut(store);
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(mockRegisterDevice).not.toHaveBeenCalled();
	expect(notificationService.connect).not.toHaveBeenCalled();
});

it('ignores an old account response after a new account has connected', async () => {
	const store = createStore();
	const oldRequest = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(0);
	store.dispatch({ type: 'test/setSession', payload: { user_id: 'user-b', session_id: 'session-b', token: 'token-b' } });
	mockRegisterDevice.mockResolvedValueOnce({ token: 'notify-b', device_id: 'device-b' });
	await store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(1000);
	await oldRequest;

	expect(notificationService.connect).toHaveBeenCalledTimes(1);
	expect(notificationService.connect).toHaveBeenCalledWith('notify-b', 'user-b');
	expect(store.getState().fcm).toEqual({ token: 'notify-b', deviceId: 'device-b' });
});

it('allows token and session ID renewal for the same account while registration is pending', async () => {
	const store = createStore();
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(0);
	store.dispatch({ type: 'test/setSession', payload: { ...initialSession, token: 'refreshed-token', session_id: 'renewed-session' } });
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(notificationService.connect).toHaveBeenCalledWith('notify-a', 'user-a');
});

it.each([null, { ...initialSession, user_id: 'user-b', session_id: 'replacement-session' }])(
	'discards a response after the auth session is cleared or replaced: %j',
	async (session) => {
		const store = createStore();
		const request = store.dispatch(connectNotificationService());
		await jest.advanceTimersByTimeAsync(0);
		store.dispatch({ type: 'test/setSession', payload: session });
		await jest.advanceTimersByTimeAsync(1000);
		await request;

		expect(notificationService.connect).not.toHaveBeenCalled();
		expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
	}
);

it('does not restore the token when logout invalidates a completed request before fulfillment', async () => {
	const store = createStore();
	jest.mocked(notificationService.connect).mockImplementationOnce(async () => logOut(store));
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
});

it.each(['auth/setLogout', 'auth/resetSession'])('does not restore a token after direct %s before fulfillment', async (type) => {
	const store = createStore();
	store.dispatch(fcmActions.setGotifyToken('previous-token'));
	jest.mocked(notificationService.connect).mockImplementationOnce(async () => {
		store.dispatch({ type });
	});
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
});

it('discards a pending request across logout and login to the same account', async () => {
	const store = createStore();
	const request = store.dispatch(connectNotificationService());
	await jest.advanceTimersByTimeAsync(0);
	store.dispatch({ type: 'auth/setLogout' });
	store.dispatch({ type: 'test/setSession', payload: initialSession });
	await jest.advanceTimersByTimeAsync(1000);
	await request;

	expect(notificationService.connect).not.toHaveBeenCalled();
	expect(store.getState().fcm).toEqual({ token: null, deviceId: null });
});
