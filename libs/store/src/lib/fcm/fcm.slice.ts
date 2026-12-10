import { PublicKeyMaterial, notificationService } from '@mezon/utils';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { ApiPubKey, ApiSession } from 'mezon-js';
import { selectCurrentUserId } from '../account/account.slice';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx, withRetry } from '../helpers';
import type { RootState } from '../store';

const REGIS_FCM_TOKEN_CACHED_TIME = 1000 * 60 * 60;

export const FCM_FEATURE_KEY = 'fcm';
export interface fcm {
	token: string | null;
	deviceId?: string | null;
	connectionRequestId?: string;
}

const initialState: fcm = {
	token: null,
	deviceId: null
};

type FcmDeviceTokenPayload = {
	session: ApiSession;
	tokenId: string;
	deviceId: string;
	platform?: string;
	voipToken?: string;
};

const createFcmThunk = createAsyncThunk.withTypes<ThunkConfigWithError>();

export const registFcmDeviceToken = createFcmThunk(
	'fcm/registFcmDeviceToken',
	async ({ session, tokenId, deviceId, platform, voipToken }: FcmDeviceTokenPayload, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await withRetry(
				(latestSession) => mezon.client.registFCMDeviceToken(latestSession, tokenId, '', platform || '', voipToken || ''),
				{
					maxRetries: 3,
					initialDelay: 1000,
					scope: 'regist-fcm',
					mezon
				}
			);
			if (!response) {
				return thunkAPI.rejectWithValue(null, { error: { toast: false } });
			}
			return response;
		} catch (e) {
			console.warn('registFcmDeviceToken: push registration failed', e);
			return null;
		}
	}
);

export const connectNotificationService = createFcmThunk('fcm/connectNotificationService', async (_, thunkAPI) => {
	try {
		const state = thunkAPI.getState() as RootState;
		const session = state.auth?.session;
		const isCurrentSession = () => {
			const currentState = thunkAPI.getState() as RootState;
			const currentSession = currentState.auth?.session;
			return (
				state.auth?.isLogin &&
				session &&
				currentState.auth?.isLogin &&
				currentSession &&
				currentSession.user_id === session.user_id &&
				currentState.fcm.connectionRequestId === thunkAPI.requestId
			);
		};
		if (!isCurrentSession()) return null;
		const userId =
			selectCurrentUserId(state) || (typeof state.auth?.session?.user_id === 'string' ? state.auth.session.user_id.trim() : '') || '';
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (!isCurrentSession()) return null;

		const response = await withRetry((session) => mezon.client.registFCMDeviceToken(session, state.fcm.deviceId || '', '', 'desktop', ''), {
			maxRetries: 3,
			initialDelay: 1000,
			scope: 'regist-fcm-connect',
			mezon
		});
		// A registration response must not reopen Gotify after logout or an account switch.
		if (!isCurrentSession()) return null;

		const notifyToken = `${response.token || state.fcm.token || ''}`.trim();
		if (!notifyToken) {
			console.warn('connectNotificationService: no notification token from API or store; WebSocket not started.');
		} else if (!userId) {
			console.warn('connectNotificationService: userId missing (profile and session); WebSocket not started.');
		} else {
			notificationService.setE2eeSenderPublicKeyResolver?.(async (senderId: string) => {
				let pk: ApiPubKey | undefined = (thunkAPI.getState() as RootState).e2ee?.entities?.[senderId]?.PK;
				if (!pk) {
					try {
						const latestMezon = await ensureSession(getMezonCtx(thunkAPI));
						const pubKeysResp = await latestMezon.client.getPubKeys(latestMezon.session, [senderId]);
						pk = pubKeysResp.pub_keys?.find((item) => item.user_id === senderId)?.PK;
					} catch {
						return undefined;
					}
				}
				if (!pk) {
					return undefined;
				}
				try {
					return await PublicKeyMaterial.fromJsonable(pk);
				} catch {
					return undefined;
				}
			});
			void notificationService.connect(notifyToken, userId);
		}

		return {
			token: response.token || '',
			userId,
			deviceId: response.device_id
		};
	} catch (e) {
		console.warn('connectNotificationService: push registration failed', e);
		// Push registration is optional; a failure must not open the channel error modal.
		return thunkAPI.rejectWithValue(e ?? null, { error: { toast: false } });
	}
});

export const fcmSlice = createSlice({
	name: FCM_FEATURE_KEY,
	initialState,
	reducers: {
		setGotifyToken(state, action) {
			state.token = action.payload;
		},
		clearGotifyToken(state) {
			state.token = null;
			state.deviceId = null;
			delete state.connectionRequestId;
		}
	},
	extraReducers: (builder) => {
		// Invalidate requests even when a revoked session logs out without the logOut thunk.
		// Use action types to avoid a circular import from auth, which already imports fcm.
		builder.addCase('auth/setLogout', () => initialState);
		builder.addCase('auth/resetSession', () => initialState);
		builder.addCase(connectNotificationService.pending, (state, action) => {
			state.connectionRequestId = action.meta.requestId;
		});
		builder.addCase(connectNotificationService.rejected, (state, action) => {
			if (state.connectionRequestId === action.meta.requestId) delete state.connectionRequestId;
		});
		builder.addCase(connectNotificationService.fulfilled, (state, action) => {
			if (state.connectionRequestId !== action.meta.requestId) return;
			delete state.connectionRequestId;
			if (!action.payload) return;
			const { token, deviceId } = action.payload;
			if (!state.deviceId && deviceId) {
				state.deviceId = deviceId;
			}
			if (token) {
				state.token = token;
			}
		});
	}
});

export const fcmReducer = fcmSlice.reducer;

export const fcmActions = { ...fcmSlice.actions, registFcmDeviceToken, connectNotificationService };

export const getFcmState = (rootState: { [FCM_FEATURE_KEY]: fcm }): fcm => rootState[FCM_FEATURE_KEY];
