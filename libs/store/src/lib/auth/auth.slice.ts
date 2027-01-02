import { captureSentryError } from '@mezon/logger';
import type { MezonContextValue } from '@mezon/transport';
import {
	getSessionUserId,
	grpcCodeFromEnvelopeStatus,
	isDifferentSessionAccount,
	noteServerIssuedToken,
	publishSessionUpdate,
	resolveSessionWsUrl,
	subscribeSessionUpdate
} from '@mezon/transport';
import type { LoadingStatus } from '@mezon/utils';
import { clearCappKvStorage, clearPendingUploads } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createListenerMiddleware, createSelector, createSlice, isAnyOf } from '@reduxjs/toolkit';
import { t } from 'i18next';
import type { ApiLinkAccountConfirmRequest, ApiSession } from 'mezon-js';
import { toast } from 'react-toastify';
import { PAUSE } from 'redux-persist';
import { badgeService } from '../badge/badgeService';
import { clearApiCallTracker } from '../cache-metadata';
import { cdnSignatureActions } from '../cdnSignature/cdnSignature.slice';
import { listChannelsByUserActions } from '../channels/channelUser.slice';
import { fcmActions } from '../fcm/fcm.slice';
import { galleryActions } from '../gallery/gallery.slice';
import { ensureClientAsync, ensureSession, getMezonCtx, restoreLocalStorage } from '../helpers';
import { messagesActions } from '../messages/messages.slice';
import {
	clearPersonalRemindersForUserFromStorage,
	getPersonalRemindersStorageKey,
	listPersonalRemindersStorageKeys,
	personalRemindersActions
} from '../personalReminders/personalReminders.slice';
import { liveStreamActions } from '../stream/liveStream.slice';
import type { StreamState, VIDEO_STREAM_FEATURE_KEY } from '../stream/videoStream.slice';
import { getVideoStreamState, videoStreamActions, watchStream } from '../stream/videoStream.slice';
import { voiceActions } from '../voice/voice.slice';
import { walletActions } from '../wallet/wallet.slice';
import { setAuthPersistPaused } from './authPersistStorage';

export const AUTH_FEATURE_KEY = 'auth';
export const LOGOUT_REVOKE_TIMEOUT_MS = 3000;
let logoutRevokeInFlight: Promise<void> | null = null;
const hasRevocableToken = (session: ApiSession | null | undefined): session is ApiSession =>
	Boolean(session?.token?.trim() || session?.refresh_token?.trim());

export interface AuthState {
	loadingStatus: LoadingStatus;
	error?: string | null;
	session: ISession | null;
	isLogin?: boolean;
	isRegistering?: LoadingStatus;
	loadingStatusEmail?: LoadingStatus;
	redirectUrl?: string | null;
}

export interface ISession {
	readonly created: boolean;
	token: string;
	readonly created_at?: number;
	expires_at?: number;
	refresh_expires_at?: number;
	refresh_token: string;
	username?: string;
	user_id?: string;
	vars?: object;
	is_remember?: boolean;
	api_url: string;
	id_token?: string;
	ws_url?: string;
	session_id?: string;
}

export const initialAuthState: AuthState = {
	loadingStatus: 'not loaded',
	session: null,
	isLogin: false,
	isRegistering: 'not loaded',
	loadingStatusEmail: 'not loaded',
	redirectUrl: null
};

function normalizeSession(session: ApiSession): ISession {
	return session as ISession;
}

async function persistSessionConnectAfterLogin(mezon: MezonContextValue, session: ApiSession): Promise<ApiSession> {
	if (!mezon.clientRef.current) {
		throw new Error('Client not initialized');
	}
	const wsUrl = resolveSessionWsUrl(session);
	const merged: ApiSession = { ...session, ws_url: wsUrl };
	if (typeof noteServerIssuedToken === 'function') {
		noteServerIssuedToken(merged.token);
	}
	mezon.sessionRef.current = merged;

	try {
		await mezon.connectSocket();
	} catch (error) {
		captureSentryError(error, 'auth/connectSocketAfterLogin');
	}

	return mezon.sessionRef.current as ApiSession;
}

export const authenticateApple = createAsyncThunk('auth/authenticateApple', async (token: string, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);
	const session = await mezon.authenticateMezon(token);
	if (!session) {
		return thunkAPI.rejectWithValue('Invalid session');
	}
	return normalizeSession(session);
});
export type AuthenticateEmailPayload = {
	email: string;
	password: string;
};

export type AuthenticateEmailOTPRequestPayload = {
	email: string;
};

export type AuthenticatePhoneSMSOTPRequestPayload = {
	phone: string;
};

export const authenticateEmail = createAsyncThunk('auth/authenticateEmail', async ({ email, password }: AuthenticateEmailPayload, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);
	if (!mezon?.clientRef.current) {
		return thunkAPI.rejectWithValue('Client not initialized');
	}
	try {
		const session = await mezon?.clientRef.current?.authenticateEmail(email, password);
		if (session && session?.id_token) {
			const proofInput = {
				jwt: session.id_token
			};

			await thunkAPI.dispatch(walletActions.fetchZkProofs(proofInput));
		}
		if (!session) {
			return thunkAPI.rejectWithValue('Invalid session');
		}

		let merged: ApiSession;
		try {
			merged = await persistSessionConnectAfterLogin(mezon, session);
		} catch (error) {
			return thunkAPI.rejectWithValue((error as Error)?.message || 'Connect failed');
		}

		return normalizeSession(merged);
	} catch (error) {
		return thunkAPI.rejectWithValue(error);
	}
});

export const authenticateMezon = createAsyncThunk('auth/authenticateMezon', async (code: string, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);
	if (!mezon?.clientRef.current) {
		return thunkAPI.rejectWithValue('Client not initialized');
	}
	const session = await mezon?.clientRef.current?.authenticateMezon(code);
	if (session && session.id_token) {
		const proofInput = {
			jwt: session.id_token
		};

		await thunkAPI.dispatch(walletActions.fetchZkProofs(proofInput));
	}

	if (!session) {
		return thunkAPI.rejectWithValue('Invalid session');
	}

	let merged: ApiSession;
	try {
		merged = await persistSessionConnectAfterLogin(mezon, session);
	} catch (error) {
		return thunkAPI.rejectWithValue((error as Error)?.message || 'Connect failed');
	}

	return normalizeSession(merged);
});

export const checkSessionWithToken = createAsyncThunk('auth/checkSessionWithToken', async (_, thunkAPI) => {
	const mezon = await ensureClientAsync(getMezonCtx(thunkAPI));

	if (!mezon.sessionRef.current) {
		return thunkAPI.rejectWithValue('Invalid checkSessionWithToken');
	}

	let session;
	try {
		session = await mezon?.connectWithSession({
			...mezon.sessionRef.current
		} as ApiSession);
	} catch (error: any) {
		return thunkAPI.rejectWithValue('Redirect Login');
	}

	if (!session) {
		return thunkAPI.rejectWithValue('Invalid checkSessionWithToken');
	}

	return normalizeSession(session);
});

export const authenticateEmailOTPRequest = createAsyncThunk(
	'auth/authenticateEmailOTPRequest',
	async ({ email }: AuthenticateEmailOTPRequestPayload, thunkAPI) => {
		const mezon = getMezonCtx(thunkAPI);
		if (!mezon?.clientRef.current) {
			return thunkAPI.rejectWithValue('Client not initialized');
		}
		const res = await mezon.clientRef.current.authenticateEmailOTPRequest(email);
		if (!res) {
			return thunkAPI.rejectWithValue('Invalid session');
		}

		return res;
	}
);

export const confirmAuthenticateOTP = createAsyncThunk('auth/confirmAuthenticateOTP', async (data: ApiLinkAccountConfirmRequest, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);
	if (!mezon?.clientRef.current) {
		return thunkAPI.rejectWithValue('Client not initialized');
	}
	const session = await mezon.clientRef.current.confirmAuthenticateOTP(data);
	if (session && session?.id_token) {
		const proofInput = {
			jwt: session.id_token
		};
		await thunkAPI.dispatch(walletActions.fetchZkProofs(proofInput));
	}
	if (!session) {
		return thunkAPI.rejectWithValue('Invalid session');
	}

	let merged: ApiSession;
	try {
		merged = await persistSessionConnectAfterLogin(mezon, session);
	} catch (error) {
		return thunkAPI.rejectWithValue((error as Error)?.message || 'Connect failed');
	}

	return normalizeSession(merged);
});

export const authenticatePhoneSMSOTPRequest = createAsyncThunk(
	'auth/authenticatePhoneSMSOTPRequest',
	async ({ phone }: AuthenticatePhoneSMSOTPRequestPayload, thunkAPI) => {
		const mezon = getMezonCtx(thunkAPI);
		if (!mezon?.clientRef.current) {
			return thunkAPI.rejectWithValue('Client not initialized');
		}
		const res = await mezon.clientRef.current.authenticateSMSOTPRequest(phone);
		if (!res) {
			return thunkAPI.rejectWithValue('Invalid session');
		}

		return res;
	}
);

export const logOut = createAsyncThunk(
	'auth/logOut',
	async ({ device_id, platform, skipServerRevoke }: { device_id?: string; platform?: string; skipServerRevoke?: boolean }, thunkAPI) => {
		const mezon = getMezonCtx(thunkAPI);
		const rootState = thunkAPI.getState() as {
			[AUTH_FEATURE_KEY]: AuthState;
			[VIDEO_STREAM_FEATURE_KEY]: StreamState;
			account?: { userProfile?: { user?: { id?: string } } };
		};
		const sessionState = selectOthersSession(rootState);
		const streamState = getVideoStreamState(rootState);
		const reduxSession = selectSession(rootState);
		const refSession = mezon?.sessionRef?.current;
		const logoutUserId =
			rootState.account?.userProfile?.user?.id ||
			reduxSession?.user_id ||
			(reduxSession ? getSessionUserId(reduxSession) : null) ||
			(refSession as (ApiSession & { user_id?: string }) | null | undefined)?.user_id ||
			(refSession ? getSessionUserId(refSession) : null) ||
			'';
		const sessionToRevoke: ApiSession | null = hasRevocableToken(refSession) ? refSession : hasRevocableToken(reduxSession) ? reduxSession : null;
		if (!skipServerRevoke && sessionToRevoke && mezon?.revokeSession) {
			if (!logoutRevokeInFlight) {
				let timeoutId: ReturnType<typeof setTimeout> | undefined;
				const timeoutPromise = new Promise<void>((resolve) => {
					timeoutId = setTimeout(resolve, LOGOUT_REVOKE_TIMEOUT_MS);
				});
				let revokePromise: Promise<void>;
				try {
					revokePromise = mezon.revokeSession(sessionToRevoke, device_id, platform).catch((error) => {
						console.error('error: ', error);
					});
				} catch (error) {
					console.error('error: ', error);
					revokePromise = Promise.resolve();
				}
				const pending = Promise.race([revokePromise, timeoutPromise]).finally(() => {
					if (timeoutId !== undefined) {
						clearTimeout(timeoutId);
					}
					if (logoutRevokeInFlight === pending) {
						logoutRevokeInFlight = null;
					}
				});
				logoutRevokeInFlight = pending;
			}
			await logoutRevokeInFlight;
		}
		if (streamState?.isJoin && streamState.streamInfo) {
			thunkAPI.dispatch(watchStream({ channelId: streamState.streamInfo.streamId, watching: false }));
		}
		thunkAPI.dispatch(liveStreamActions.requestStop('user'));
		try {
			await mezon?.logOutMezon?.(device_id, platform, !sessionState);
		} catch (error) {
			console.error('error: ', error);
		}
		thunkAPI.dispatch(authActions.setLogout());
		if (logoutUserId) {
			thunkAPI.dispatch(personalRemindersActions.clearPersonalRemindersForUser({ userId: logoutUserId }));
			clearPersonalRemindersForUserFromStorage(logoutUserId);
		}
		publishSessionUpdate(null, 'logout');
		thunkAPI.dispatch(walletActions.setLogout());
		thunkAPI.dispatch(listChannelsByUserActions.removeAll());
		thunkAPI.dispatch(messagesActions.removeAll());
		thunkAPI.dispatch(galleryActions.removeAll());
		badgeService.onReconnect();
		thunkAPI.dispatch(cdnSignatureActions.removeAll());
		thunkAPI.dispatch(voiceActions.resetVoiceControl());
		thunkAPI.dispatch(videoStreamActions.resetPlayback());
		thunkAPI.dispatch(fcmActions.clearGotifyToken());
		clearApiCallTracker();
		void clearPendingUploads().catch(() => undefined);
		await clearCappKvStorage().catch(() => undefined);
		const ownReminderKey = logoutUserId ? getPersonalRemindersStorageKey(logoutUserId) : null;
		const otherReminderKeys = listPersonalRemindersStorageKeys().filter((key) => key !== ownReminderKey);
		const restoreKey = [
			'persist:apps',
			'persist:audioPlayer',
			'persist:settingsUser',
			'persist:emojiRecent',
			'current-theme',
			'hideNotificationContent',
			'i18nextLng',
			'mezon-icon-motion',
			'mezon:surface-material:v1',
			'voice-call-pip-size',
			'side-panel-widths',
			...otherReminderKeys
		];
		if (sessionState) {
			restoreKey.push('mezon_session');
		}
		restoreLocalStorage(restoreKey);
	}
);

export const createQRLogin = createAsyncThunk('auth/getQRCode', async (_, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);
	const QRlogin = await mezon?.createQRLogin();

	if (!QRlogin) {
		return thunkAPI.rejectWithValue('Invalid getQRCode');
	}
	return QRlogin;
});

export const checkLoginRequest = createAsyncThunk(
	'auth/checkLoginRequest',
	async ({ loginId, isRemember }: { loginId: string; isRemember: boolean }, thunkAPI) => {
		const mezon = getMezonCtx(thunkAPI);
		if (!mezon?.clientRef.current) {
			return thunkAPI.rejectWithValue('Client not initialized');
		}
		const session = await mezon?.clientRef.current.checkLoginRequest({ login_id: loginId, is_remember: isRemember });
		if (session) {
			if (session.id_token) {
				const proofInput = {
					jwt: session.id_token
				};

				await thunkAPI.dispatch(walletActions.fetchZkProofs(proofInput));
			}

			let merged: ApiSession;
			try {
				merged = await persistSessionConnectAfterLogin(mezon, session);
			} catch (error) {
				return thunkAPI.rejectWithValue((error as Error)?.message || 'Connect failed');
			}

			return normalizeSession(merged);
		}
		return null;
	}
);

export const confirmLoginRequest = createAsyncThunk('auth/confirmLoginRequest', async ({ loginId }: { loginId: string }, thunkAPI) => {
	const mezon = getMezonCtx(thunkAPI);

	const session = await mezon?.confirmLoginRequest({ login_id: loginId });
	if (session?.id_token) {
		const proofInput = {
			jwt: session.id_token
		};

		await thunkAPI.dispatch(walletActions.fetchZkProofs(proofInput));
	}
	if (session) {
		return normalizeSession(session);
	}
	return null;
});

export const registrationPassword = createAsyncThunk(
	`auth/registrationPassword`,
	async (
		{ email, password, oldPassword, isMobile = false }: { email: string; password: string; oldPassword?: string; isMobile?: boolean },
		thunkAPI
	) => {
		if (!email || !password || !email.trim() || !password.trim()) {
			return thunkAPI.rejectWithValue('Invalid input');
		}

		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.registrationPassword(mezon.session, email, password, oldPassword || '');

			if (!response) {
				return thunkAPI.rejectWithValue('Failed to register password');
			}
			toast.success(t(`accountSetting:setPasswordAccount.toast.success`));
			return response;
		} catch (error: any) {
			captureSentryError(error, `auth/registrationPassword`);
			let errorCode: number | undefined;
			let errorMessage = '';
			if (typeof error?.json === 'function') {
				try {
					const errPayload = await error.json();
					errorCode = errPayload?.code;
					errorMessage = typeof errPayload?.message === 'string' ? errPayload.message : '';
				} catch {
					errorCode = undefined;
				}
			} else if (typeof error?.error?.code === 'number') {
				errorCode = grpcCodeFromEnvelopeStatus(error.error.code);
				errorMessage = typeof error?.error?.message === 'string' ? error.error.message : '';
			} else if (typeof error?.code === 'number') {
				errorCode = error.code;
				errorMessage = typeof error?.message === 'string' ? error.message : '';
			} else if (typeof error?.message === 'string') {
				errorMessage = error.message;
			} else if (typeof error === 'string') {
				errorMessage = error;
			}
			toast.error(
				oldPassword
					? errorCode === 3
						? t(`accountSetting:setPasswordAccount.error.incorrectCurrent`)
						: t('accountSetting:setPasswordAccount.error.updateFail')
					: t('accountSetting:setPasswordAccount.error.createFail')
			);
			if (isMobile) {
				return thunkAPI.rejectWithValue({ ...(typeof error === 'object' && error !== null ? error : {}), message: errorMessage });
			}
		}
	}
);

export const authSlice = createSlice({
	name: AUTH_FEATURE_KEY,
	initialState: initialAuthState,
	reducers: {
		setRedirectUrl(state, action) {
			state.redirectUrl = action.payload;
		},

		setSessionId(state, action) {
			if (state.session) {
				state.session = { ...state.session, session_id: action.payload };
			}

			state.isLogin = true;
		},
		setSession(state, action) {
			state.session = action.payload;

			state.isLogin = true;
		},

		updateSession(state, action: PayloadAction<ISession>) {
			state.session = action.payload;
		},
		setLogout(state) {
			state.session = null;
			state.isLogin = false;
			state.loadingStatus = 'not loaded';
		},
		refreshStatus(state) {
			state.loadingStatus = 'not loaded';
			state.loadingStatusEmail = 'not loaded';
		},

		turnOffSetAccount(state) {
			state.isLogin = true;
		},
		resetSession(state) {
			state.session = null;
			state.isLogin = false;
			state.loadingStatus = 'not loaded';
		},
		checkFormatSession(state) {
			const session = state.session;

			if (session && typeof session === 'object' && !Array.isArray(session) && !session.token) {
				const entries = Object.entries(session);
				if (entries.length > 0) {
					const [, value] = entries[0] as [string, ISession];
					state.session = value;
				}
			}
		},
		setSessionToken(
			state,
			action: PayloadAction<{ token: string; refresh_token: string; api_url: string; created: boolean; created_at: number }>
		) {
			if (state.session) {
				state.session = { ...state.session, ...action.payload };
			} else {
				state.session = { ...action.payload };
			}
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(authenticateApple.pending, (state: AuthState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(authenticateApple.fulfilled, (state: AuthState, action) => {
				state.loadingStatus = 'loaded';
				state.session = action.payload;
				state.isLogin = true;
			})
			.addCase(authenticateApple.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(checkSessionWithToken.pending, (state: AuthState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(checkSessionWithToken.fulfilled, (state: AuthState, action) => {
				state.loadingStatus = 'loaded';
				state.session = action.payload;
				state.isLogin = true;
			})
			.addCase(checkSessionWithToken.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'not loaded';
				state.error = action.error.message;
			});
		builder
			.addCase(checkLoginRequest.fulfilled, (state: AuthState, action) => {
				if (action.payload) {
					state.session = action.payload;
					state.isLogin = true;
				}
			})
			.addCase(checkLoginRequest.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(confirmLoginRequest.pending, (state: AuthState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(confirmLoginRequest.fulfilled, (state: AuthState, action) => {
				state.loadingStatus = 'loaded';
			})
			.addCase(confirmLoginRequest.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(authenticateMezon.pending, (state: AuthState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(authenticateMezon.fulfilled, (state: AuthState, action) => {
				state.loadingStatus = 'loaded';

				state.session = action.payload;
				state.isLogin = true;
			})
			.addCase(authenticateMezon.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(authenticateEmail.pending, (state: AuthState) => {
				state.loadingStatusEmail = 'loading';
			})
			.addCase(authenticateEmail.fulfilled, (state: AuthState, action) => {
				state.loadingStatusEmail = 'loaded';
				state.isLogin = true;
				state.session = action.payload;
			})
			.addCase(authenticateEmail.rejected, (state: AuthState, action) => {
				state.loadingStatusEmail = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(confirmAuthenticateOTP.pending, (state: AuthState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(confirmAuthenticateOTP.fulfilled, (state: AuthState, action) => {
				state.loadingStatus = 'loaded';
				state.session = action.payload;
				state.isLogin = true;
			})
			.addCase(confirmAuthenticateOTP.rejected, (state: AuthState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			});
		builder
			.addCase(registrationPassword.pending, (state) => {
				state.isRegistering = 'loading';
			})
			.addCase(registrationPassword.fulfilled, (state, action) => {
				state.isRegistering = 'loaded';
			})
			.addCase(registrationPassword.rejected, (state, action) => {
				state.isRegistering = 'error';
				state.error = action.error.message;
			});
		builder.addMatcher(
			(action): action is PayloadAction<ISession> => action.type === 'auth/ensureAdminSession/fulfilled',
			(state: AuthState, action) => {
				if (action.payload) {
					state.session = action.payload;
				}
				state.isLogin = true;
			}
		);
	}
});

export const authLogoutCleanupListenerMiddleware = createListenerMiddleware();
authLogoutCleanupListenerMiddleware.startListening({
	matcher: isAnyOf(authSlice.actions.setLogout, authSlice.actions.resetSession),
	effect: async () => {
		await clearCappKvStorage().catch(() => undefined);
	}
});

/*
 * Export reducer for store configuration.
 */
export const authReducer = authSlice.reducer;

export const authActions = {
	...authSlice.actions,
	authenticateApple,
	authenticateMezon,
	createQRLogin,
	checkLoginRequest,
	confirmLoginRequest,
	logOut,
	registrationPassword,
	authenticateEmail,
	checkSessionWithToken,
	authenticateEmailOTPRequest,
	confirmAuthenticateOTP,
	authenticatePhoneSMSOTPRequest
};

export const getAuthState = (rootState: { [AUTH_FEATURE_KEY]: AuthState }): AuthState => rootState[AUTH_FEATURE_KEY];

export const selectAllAuth = createSelector(getAuthState, (state: AuthState) => state);

export const selectIsLogin = createSelector(getAuthState, (state: AuthState) => state.isLogin);

export const selectSession = createSelector(getAuthState, (state: AuthState) => {
	return state.session;
});

export const selectRegisteringStatus = createSelector(getAuthState, (state: AuthState) => state.isRegistering);

export const selectLoadingEmail = createSelector(getAuthState, (state: AuthState) => state.loadingStatusEmail);

export const selectOthersSession = createSelector(getAuthState, (state: AuthState) => {
	return state.session;
});

export const selectAllSession = createSelector(getAuthState, (state: AuthState) => {
	return state.session;
});

const reloadForCrossTabAccountChange = (store: any): boolean => {
	if (typeof window === 'undefined' || typeof window.location?.reload !== 'function') return false;
	try {
		window.location.reload();
	} catch {
		return false;
	}
	setAuthPersistPaused(true);
	store.dispatch({ type: PAUSE });
	return true;
};

export const setupSessionSyncListener = (store: any) => {
	let lastAppliedSeq = -1;
	let reloadPending = false;
	const unsubscribe = subscribeSessionUpdate(({ session, source, sequence }) => {
		if (sequence <= lastAppliedSeq) return;
		lastAppliedSeq = sequence;
		if (reloadPending) return;
		const currentSession = source === 'cross-tab' ? selectSession(store.getState()) : null;
		if (session) {
			if (source === 'cross-tab') {
				if (currentSession && isDifferentSessionAccount(currentSession, session as ISession) && reloadForCrossTabAccountChange(store)) {
					reloadPending = true;
					return;
				}
				store.dispatch(authActions.setSession(session as ISession));
			} else {
				const existing = selectSession(store.getState());
				if (
					!existing ||
					existing.token !== session.token ||
					existing.refresh_token !== session.refresh_token ||
					existing.session_id !== session.session_id ||
					existing.api_url !== session.api_url ||
					existing.ws_url !== session.ws_url
				) {
					store.dispatch(authActions.updateSession(session as ISession));
				}
			}
		} else {
			if (source === 'cross-tab' && currentSession && reloadForCrossTabAccountChange(store)) {
				reloadPending = true;
				return;
			}
			store.dispatch(authActions.resetSession());
		}
	});
	return unsubscribe;
};
