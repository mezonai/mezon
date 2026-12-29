import { captureSentryError } from '@mezon/logger';
import { noteServerIssuedToken, persistSessionTokens, publishSessionUpdate } from '@mezon/transport';
import { notificationService, type IUserAccount, type LoadingStatus } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSelector, createSlice } from '@reduxjs/toolkit';
import { t } from 'i18next';
import type {
	ApiAccountEmail,
	ApiLinkAccountConfirmRequest,
	ApiLinkAccountMezon,
	ApiSession,
	ApiUpdateUsernameRequest,
	ApiUserStatusUpdate
} from 'mezon-js';
import { toast } from 'react-toastify';
import type { ISession } from '../auth/auth.slice';
import { authActions } from '../auth/auth.slice';
import type { CacheMetadata } from '../cache-metadata';
import { clearApiCallTracker, createApiKey, createCacheMetadata, markApiFirstCalled, shouldForceApiCall } from '../cache-metadata';
// import { selectCurrentClanId } from '../clans/clans.slice';
import { settingActions } from '../app/setting.slice';
import { fetchUserDecorations } from '../decorations/decorations.slice';
import type { ThunkConfigWithError } from '../errors';
import type { MezonValueContext } from '../helpers';
import { ensureSession, getMezonCtx, withRetry } from '../helpers';
import { personalRemindersActions } from '../personalReminders/personalReminders.slice';
import type { RootState } from '../store';
import { walletActions } from '../wallet/wallet.slice';
import { profileBannerUpdated } from './profileBanner.actions';
export const ACCOUNT_FEATURE_KEY = 'account';
export interface IAccount {
	email: string;
	password: string;
}
type WithProPlan = { pro_plan?: boolean };

export interface AccountState {
	loadingStatus: LoadingStatus;
	error?: string | null;
	account?: IAccount | null;
	userProfile?: IUserAccount | null;
	anonymousMode: Record<string, true>;
	topicAnonymousMode: boolean;
	cache?: CacheMetadata;
	avatarVersion: number;
	isProfileLoadedFromServer: boolean;
}

export const initialAccountState: AccountState = {
	loadingStatus: 'not loaded',
	account: null,
	userProfile: null,
	anonymousMode: {},
	topicAnonymousMode: false,
	avatarVersion: 0,
	isProfileLoadedFromServer: false
};

export const fetchUserProfileCached = async (getState: () => RootState, mezon: MezonValueContext, noCache = false) => {
	const currentState = getState();
	const accountData = currentState[ACCOUNT_FEATURE_KEY];
	const apiKey = createApiKey('fetchUserProfile', mezon.session?.token || currentState.auth?.session?.token || '');

	const shouldForceCall = shouldForceApiCall(apiKey, accountData?.cache, noCache);

	if (!shouldForceCall && accountData?.userProfile) {
		return {
			...accountData.userProfile,
			fromCache: true,
			time: accountData.cache?.lastFetched || Date.now()
		};
	}

	const response = await withRetry((session) => mezon.client.getAccount(session), {
		maxRetries: 3,
		initialDelay: 1000,
		scope: 'account',
		mezon
	});

	markApiFirstCalled(apiKey);

	return {
		...response,
		fromCache: false,
		time: Date.now()
	};
};

export const getUserProfile = createAsyncThunk<IUserAccount & { fromCache?: boolean }, { noCache: boolean } | void>(
	'account/user',
	async (arg, thunkAPI) => {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const noCache = arg?.noCache ?? false;
		const profileAtStart = (thunkAPI.getState() as RootState).account.userProfile;

		const response = await fetchUserProfileCached(thunkAPI.getState as () => RootState, mezon, Boolean(noCache));
		if (response?.user?.id && response?.user?.status) {
			notificationService.setUserStatus(response?.user?.id, response.user?.status);
		}

		if (!response) {
			return thunkAPI.rejectWithValue('Invalid getUserProfile');
		}
		if (response?.user?.id) {
			thunkAPI.dispatch(settingActions.setSettingLocal(response?.user?.id));
			if (typeof walletActions.hydrateWalletCredentials === 'function') {
				thunkAPI.dispatch(walletActions.hydrateWalletCredentials({ userId: response.user.id }));
			}
		}
		const ownUserId = response?.user?.id;
		const isOwnPro = Boolean(
			(response as IUserAccount & WithProPlan)?.pro_plan ||
				(response?.user as (NonNullable<IUserAccount['user']> & WithProPlan) | undefined)?.pro_plan
		);
		if (ownUserId && isOwnPro) {
			thunkAPI.dispatch(fetchUserDecorations([ownUserId]));
		}

		if (response.fromCache) {
			return {
				fromCache: true
			} as IUserAccount & { fromCache: boolean };
		}

		const { fromCache, time, ...profileData } = response;
		const currentProfile = (thunkAPI.getState() as RootState).account.userProfile;
		if (
			currentProfile?.user?.id === profileData.user?.id &&
			(currentProfile?.banner ?? currentProfile?.user?.banner) !== (profileAtStart?.banner ?? profileAtStart?.user?.banner)
		) {
			// A cover saved/received while this request was in flight is newer than its snapshot.
			profileData.banner = currentProfile?.banner ?? currentProfile?.user?.banner;
			profileData.user = { ...profileData.user, banner: profileData.banner };
		}
		if (response?.user?.id) {
			thunkAPI.dispatch(walletActions.fetchWalletDetail({ userId: response?.user?.id }));
		}
		return { ...profileData, fromCache: false };
	}
);

const GRPC_FAILED_PRECONDITION = 9;
const HTTP_PRECONDITION_FAILED = 412;

export const isFailedPreconditionError = (error: unknown): boolean => {
	const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
	return code === GRPC_FAILED_PRECONDITION || code === HTTP_PRECONDITION_FAILED || status === HTTP_PRECONDITION_FAILED;
};

export const deleteAccount = createAsyncThunk('account/deleteaccount', async (_, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const deletedUserId = (thunkAPI.getState() as RootState)?.account?.userProfile?.user?.id || '';

		const response = await mezon.client.deleteAccount(mezon.session);
		thunkAPI.dispatch(authActions.setLogout());
		if (deletedUserId) {
			thunkAPI.dispatch(personalRemindersActions.clearPersonalRemindersForUser({ userId: deletedUserId }));
		}
		thunkAPI.dispatch(walletActions.setLogout());
		clearApiCallTracker();
		return response;
	} catch (error) {
		toast.error(t(isFailedPreconditionError(error) ? 'accountSetting:toast.deleteAccount.ownsClan' : 'accountSetting:toast.deleteAccount.error'));
		throw error;
	}
});

const GRPC_ALREADY_EXISTS = 6;
const HTTP_CONFLICT = 409;

export const isLinkConflictError = (error: unknown): boolean => {
	const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
	return code === GRPC_ALREADY_EXISTS || code === HTTP_CONFLICT || status === HTTP_CONFLICT;
};

export const isLinkedToAnotherAccountError = (error: unknown): boolean =>
	isLinkConflictError(error) && (error as { linkedToAnotherAccount?: unknown }).linkedToAnotherAccount === true;

export const isLinkedToThisAccountError = (error: unknown): boolean =>
	isLinkConflictError(error) && (error as { linkedToThisAccount?: unknown }).linkedToThisAccount === true;

const GRPC_RESOURCE_EXHAUSTED = 8;
const HTTP_TOO_MANY_REQUESTS = 429;

export const isRateLimitedError = (error: unknown): boolean => {
	const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
	return code === GRPC_RESOURCE_EXHAUSTED || code === HTTP_TOO_MANY_REQUESTS || status === HTTP_TOO_MANY_REQUESTS;
};

export const addPhoneNumber = createAsyncThunk<ApiLinkAccountConfirmRequest, { data: ApiLinkAccountMezon; isMobile?: boolean }, ThunkConfigWithError>(
	'account/addPhoneNumber',
	async ({ data, isMobile = false }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.linkSMS(mezon.session, data);
			return response;
		} catch (error) {
			captureSentryError(error, 'account/addPhoneNumber');
			if (isMobile) {
				const err = error as any;
				let messageData = '';

				if (typeof err?.json === 'function') {
					const data = await err.json().catch(() => null);
					messageData = data?.message || '';
				}
				return thunkAPI.rejectWithValue({ ...err, message: messageData }, {});
			} else if (isLinkConflictError(error)) {
				await thunkAPI.dispatch(getUserProfile({ noCache: true }));
				const phoneNumber = (thunkAPI.getState() as RootState)[ACCOUNT_FEATURE_KEY]?.userProfile?.user?.phone_number?.trim();
				return thunkAPI.rejectWithValue(
					{
						code: GRPC_ALREADY_EXISTS,
						linkedToAnotherAccount: !phoneNumber,
						linkedToThisAccount: !!phoneNumber && phoneNumber === data.phone_number?.trim()
					},
					{ error: { toast: false } }
				);
			} else {
				return thunkAPI.rejectWithValue(error, { error: { toast: false } });
			}
		}
	}
);

export const linkEmail = createAsyncThunk<ApiLinkAccountConfirmRequest, { data: ApiAccountEmail; isMobile?: boolean }, ThunkConfigWithError>(
	'account/linkEmail',
	async ({ data, isMobile = false }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.linkEmail(mezon.session, data);
			return response;
		} catch (error) {
			captureSentryError(error, 'account/linkEmail');
			if (isMobile) {
				const err = error as any;
				let messageData = '';

				if (typeof err?.json === 'function') {
					const data = await err.json().catch(() => null);
					messageData = data?.message || '';
				}
				return thunkAPI.rejectWithValue({ ...err, message: messageData }, {});
			} else if (isLinkConflictError(error)) {
				await thunkAPI.dispatch(getUserProfile({ noCache: true }));
				const email = (thunkAPI.getState() as RootState)[ACCOUNT_FEATURE_KEY]?.userProfile?.email;
				return thunkAPI.rejectWithValue({ code: GRPC_ALREADY_EXISTS, linkedToAnotherAccount: !email?.trim() }, { error: { toast: false } });
			} else {
				return thunkAPI.rejectWithValue(error, { error: { toast: false } });
			}
		}
	}
);

export const confirmLinkMezonOTP = createAsyncThunk<ApiSession, ApiLinkAccountConfirmRequest, ThunkConfigWithError>(
	'account/confirmLinkMezonOTP',
	async (data, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.confirmLinkMezonOTP(mezon.session, data);
			if (!response) {
				throw new Error('Invalid link email confirmation');
			}
			return response;
		} catch (error) {
			captureSentryError(error, 'account/confirmLinkMezonOTP');
			const reason = error instanceof Error ? error.message : error;
			return thunkAPI.rejectWithValue(reason ?? 'Unable to confirm link OTP', { error: { toast: false } });
		}
	}
);

export const verifyPhone = createAsyncThunk(
	'account/verifyPhone',
	async ({ data, isMobile = false }: { data: ApiLinkAccountConfirmRequest; isMobile?: boolean }, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));
			const response = await mezon.client.confirmLinkMezonOTP(mezon.session, data);
			return response;
		} catch (error) {
			captureSentryError(error, 'account/verifyPhone');
			toast.error(t('accountSetting:setPhoneModal.updatePhoneFail'));
			if (isMobile) {
				const err = error as any;
				let messageData = '';

				if (typeof err?.json === 'function') {
					const data = await err.json().catch(() => null);
					messageData = data?.message || '';
				}
				return thunkAPI.rejectWithValue({ ...err, message: messageData });
			}
		}
	}
);

export const updateAccountStatus = createAsyncThunk('userstatusapi/updateUserStatus', async (request: ApiUserStatusUpdate, thunkAPI) => {
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		const response = await mezon.client.updateUserStatus(mezon.session, request);
		if (!response) {
			return '';
		}
		return request.status || '';
	} catch (error) {
		captureSentryError(error, 'userstatusapi/updateUserStatus');
		return thunkAPI.rejectWithValue(error);
	}
});

export const updateAccountUsername = createAsyncThunk<string, ApiUpdateUsernameRequest, ThunkConfigWithError>(
	'userstatusapi/updateAccountUsername',
	async (request: ApiUpdateUsernameRequest, thunkAPI) => {
		try {
			const mezon = await ensureSession(getMezonCtx(thunkAPI));

			const response = await mezon.client.updateUsername(mezon.session, request);
			if (!response) {
				return '';
			}
			const updatedSession = response as ISession;
			const currentSession = (thunkAPI.getState() as RootState).auth.session ?? (mezon.session as ISession);
			const nextSession = {
				...currentSession,
				token: updatedSession.token || currentSession.token,
				refresh_token: updatedSession.refresh_token || currentSession.refresh_token,
				created: false
			};
			mezon.sessionRef.current = nextSession;
			noteServerIssuedToken(nextSession.token);
			persistSessionTokens(nextSession);
			thunkAPI.dispatch(authActions.updateSession(nextSession));
			publishSessionUpdate(nextSession, 'refresh');
			return updatedSession.username || (request.username || '').toLowerCase().replace(/\s/g, '');
		} catch (error) {
			captureSentryError(error, 'userstatusapi/updateAccountUsername');
			return thunkAPI.rejectWithValue(error ?? null, { error: { toast: false } });
		}
	}
);

export const buildOwnProfileAccountPatch = (event: { encrypt_private_key?: string }, currentEncryptPrivateKey?: string): IUserAccount | null => {
	if (!event.encrypt_private_key || event.encrypt_private_key === currentEncryptPrivateKey) {
		return null;
	}
	return {
		encrypt_private_key: event.encrypt_private_key
	};
};

export const accountSlice = createSlice({
	name: ACCOUNT_FEATURE_KEY,
	initialState: initialAccountState,
	reducers: {
		setAccount(state, action) {
			state.account = action.payload;
		},
		turnOffAnonymous(state, action: PayloadAction<({ id: string } | { channelIds: string[] }) & { topic: boolean }>) {
			const channelIds = 'channelIds' in action.payload ? action.payload.channelIds : [action.payload.id];
			for (const channelId of channelIds) {
				if (state.anonymousMode?.[channelId]) {
					delete state.anonymousMode[channelId];
				}
			}
			if (action.payload.topic) {
				state.topicAnonymousMode = false;
			}
		},

		setAnonymousMode(state, action: PayloadAction<string>) {
			const id = action.payload;

			if (state.anonymousMode?.[id]) {
				const next = { ...state.anonymousMode };
				delete next[id];
				state.anonymousMode = next;
				return;
			}

			state.anonymousMode = {
				...state.anonymousMode,
				[id]: true
			};
		},
		setTopicAnonymousMode(state) {
			state.topicAnonymousMode = !state.topicAnonymousMode;
		},
		setCustomStatus(state, action: PayloadAction<string>) {
			if (state?.userProfile?.user) {
				state.userProfile.user.user_status = action.payload;
			}
		},
		setUserProPlan(state, action: PayloadAction<boolean>) {
			if (!state.userProfile) return;
			state.userProfile.pro_plan = action.payload;
			if (state.userProfile.user) {
				state.userProfile.user.pro_plan = action.payload;
			}
		},
		setWalletMetadata(state, action: PayloadAction<any>) {
			if (state?.userProfile?.user) {
				state.userProfile.user.user_status = action.payload;
			}
		},
		setLogoCustom(state, action: PayloadAction<string | undefined>) {
			if (state.userProfile) {
				state.userProfile.logo = action.payload;
			}
		},
		setWalletValue(state, action: PayloadAction<number>) {
			if (state.userProfile?.wallet) {
				try {
					state.userProfile.wallet = action.payload;
				} catch (error) {
					console.error('Error set wallet value:', error);
				}
			}
		},
		updateWalletByAction(state: AccountState, action: PayloadAction<(currentValue: number) => number>) {
			if (state.userProfile?.wallet) {
				try {
					state.userProfile.wallet = action.payload(state.userProfile?.wallet);
				} catch (error) {
					console.error('Error updating wallet by action:', error);
				}
			}
		},
		updateUserStatus(state: AccountState, action: PayloadAction<string>) {
			if (state.userProfile?.user) {
				try {
					state.userProfile.user.status = action.payload;
				} catch (error) {
					console.error('Error updating user status in metadata:', error);
				}
			}
		},
		setUpdateAccount(state, action: PayloadAction<IUserAccount>) {
			const prevProfile = state.userProfile as (IUserAccount & WithProPlan) | null | undefined;
			const nextProfile = action.payload as IUserAccount & WithProPlan;
			const prevUser = state.userProfile?.user as (NonNullable<IUserAccount['user']> & WithProPlan) | undefined;
			const nextUser = action.payload.user as (NonNullable<IUserAccount['user']> & WithProPlan) | undefined;
			const preservedProPlan = nextProfile.pro_plan !== undefined ? nextProfile.pro_plan : prevProfile?.pro_plan;
			const preservedUserProPlan = nextUser?.pro_plan !== undefined ? nextUser.pro_plan : prevUser?.pro_plan;
			const preservedEncryptPrivateKey =
				action.payload.encrypt_private_key !== undefined ? action.payload.encrypt_private_key : state.userProfile?.encrypt_private_key;
			const mergedUser: (NonNullable<IUserAccount['user']> & WithProPlan) | undefined =
				state.userProfile?.user || action.payload.user
					? {
							...state.userProfile?.user,
							...action.payload.user,
							...(preservedUserProPlan !== undefined ? { pro_plan: preservedUserProPlan } : {})
						}
					: undefined;
			const mergedProfile: IUserAccount & WithProPlan = {
				...state.userProfile,
				...action.payload,
				user: mergedUser,
				encrypt_private_key: preservedEncryptPrivateKey,
				...(preservedProPlan !== undefined ? { pro_plan: preservedProPlan } : {})
			};
			state.userProfile = mergedProfile;
		},
		incrementAvatarVersion(state) {
			state.avatarVersion = (state.avatarVersion || 0) + 1;
		},
		updatePhoneNumber(state, action: PayloadAction<string>) {
			if (state?.userProfile?.user) {
				state.userProfile.user.phone_number = action.payload;
			}
		},
		setPasswordSetted(state, action: PayloadAction<boolean>) {
			if (state?.userProfile) {
				state.userProfile.password_setted = action.payload;
			}
		},
		updateEmail(state, action: PayloadAction<string>) {
			if (state?.userProfile) {
				state.userProfile.email = action.payload;
			}
		},
		resetAllState() {
			return initialAccountState;
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(profileBannerUpdated, (state, action) => {
				const { userId, banner } = action.payload;
				if (banner && state.userProfile?.user?.id === userId) {
					state.userProfile.banner = banner;
					state.userProfile.user.banner = banner;
				}
			})
			.addCase(getUserProfile.pending, (state: AccountState) => {
				state.loadingStatus = 'loading';
			})
			.addCase(getUserProfile.fulfilled, (state: AccountState, action: PayloadAction<IUserAccount & { fromCache?: boolean }>) => {
				const { fromCache, ...profileData } = action.payload;
				if (!fromCache) {
					state.userProfile = profileData;
					state.cache = createCacheMetadata();
					state.isProfileLoadedFromServer = true;
				}

				state.loadingStatus = 'loaded';
			})
			.addCase(getUserProfile.rejected, (state: AccountState, action) => {
				state.loadingStatus = 'error';
				state.error = action.error.message;
			})
			.addCase(updateAccountUsername.fulfilled, (state, action) => {
				if (!state.userProfile?.user) return;

				state.userProfile.user.username = action.payload;
			});
	}
});

/*
 * Export reducer for store configuration.
 */
export const accountReducer = accountSlice.reducer;

export const accountActions = {
	...accountSlice.actions,
	getUserProfile,
	deleteAccount,
	addPhoneNumber,
	verifyPhone,
	updateAccountStatus,
	linkEmail,
	profileBannerUpdated,
	confirmLinkMezonOTP,
	updateAccountUsername
};

export const getAccountState = (rootState: { [ACCOUNT_FEATURE_KEY]: AccountState }): AccountState => rootState[ACCOUNT_FEATURE_KEY];

export const selectAllAccount = createSelector(getAccountState, (state: AccountState) => state.userProfile);

export const selectCurrentUserId = createSelector(getAccountState, (state: AccountState) => state?.userProfile?.user?.id || '');

export const selectIsProfileLoadedFromServer = createSelector(getAccountState, (state: AccountState) => Boolean(state.isProfileLoadedFromServer));

const getCurrentClanPreventAnonymous = (rootState: { [ACCOUNT_FEATURE_KEY]: AccountState }): boolean => {
	const clans = (rootState as Partial<RootState>).clans;
	const currentClanId = clans?.currentClanId;
	return Boolean(currentClanId && clans?.entities?.[currentClanId]?.prevent_anonymous);
};

export const selectAnonymousMode = createSelector(
	[getAccountState, getCurrentClanPreventAnonymous, (_, channelId: string) => channelId],
	(state: AccountState, preventAnonymous, channelId) => {
		if (preventAnonymous) return false;
		return !!state.anonymousMode?.[channelId];
	}
);

export const selectTopicAnonymousMode = createSelector(
	[getAccountState, getCurrentClanPreventAnonymous],
	(state: AccountState, preventAnonymous) => !preventAnonymous && state.topicAnonymousMode
);

export const selectAccountCustomStatus = createSelector(getAccountState, (state: AccountState) => state.userProfile?.user?.user_status || '');

export const selectLogoCustom = createSelector(getAccountState, (state) => state?.userProfile?.logo);

export const selectAvatarVersion = createSelector(getAccountState, (state) => state.avatarVersion);

export const selectCurrentUsername = createSelector(getAccountState, (state: AccountState) => state.userProfile?.user?.username || '');

export const selectProfileBannerByUserId = createSelector(
	[
		selectAllAccount,
		(state: RootState) => state.usersClan?.profileBanners,
		(state: RootState) => state.usersClan?.byClans,
		(state: RootState) => state.friends?.entities,
		(state: RootState) => state.clans?.currentClanId,
		(_: RootState, userId: string) => userId,
		(_: RootState, __: string, profileUser?: { id?: string; banner?: string }) => profileUser
	],
	(account, profileBanners, clans, friends, currentClanId, userId, profileUser) => {
		if (!userId || userId === '0') return undefined;
		if (account?.user?.id === userId) return account.banner ?? account.user.banner;
		if (profileBanners?.[userId] !== undefined) return profileBanners[userId];
		const currentClanBanner = currentClanId
			? (clans?.[currentClanId]?.entities?.entities?.[userId]?.user?.banner ?? clans?.[currentClanId]?.profileCache?.[userId]?.user?.banner)
			: undefined;
		if (currentClanBanner !== undefined) return currentClanBanner;
		for (const clan of Object.values(clans ?? {})) {
			const banner = clan?.entities?.entities?.[userId]?.user?.banner ?? clan?.profileCache?.[userId]?.user?.banner;
			if (banner !== undefined) return banner;
		}
		const suppliedBanner = profileUser?.id === userId ? profileUser.banner : undefined;
		return suppliedBanner || friends?.[userId]?.user?.banner;
	}
);

export const selectAccountProPlan = createSelector(getAccountState, (state: AccountState) =>
	Boolean(
		(state.userProfile as (IUserAccount & WithProPlan) | null | undefined)?.pro_plan ||
			(state.userProfile?.user as (NonNullable<IUserAccount['user']> & WithProPlan) | undefined)?.pro_plan
	)
);
