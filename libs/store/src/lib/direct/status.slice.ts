import { captureSentryError } from '@mezon/logger';
import { EUserStatus, type IUserProfileActivity } from '@mezon/utils';
import type { EntityState, PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createEntityAdapter, createSelector, createSlice } from '@reduxjs/toolkit';
import type { ApiAllUsersAddChannelResponse, ApiUser, UserStatusEvent } from 'mezon-js';
import { ensureSocket, getMezonCtx } from '../helpers';
import type { RootState } from '../store';

export const USER_STATUS_FEATURE_KEY = 'USER_STATUS_FEATURE_KEY';

export interface UserStatusState extends EntityState<IUserProfileActivity, string> {
	loadingStatus: 'not loaded' | 'loading' | 'loaded' | 'error';
	error?: string | null;
}

const statusAdapter = createEntityAdapter({
	selectId: (user: IUserProfileActivity) => user.id
});

export function convertStatusClan(user: ApiUser & { id: string }, state: RootState): IUserProfileActivity {
	const isMe = state?.account?.userProfile?.user?.id === user?.id;
	return {
		id: user.id,
		online: !!user?.online || isMe,
		is_mobile: !!user?.is_mobile,
		status: user?.online ? user?.status : EUserStatus.INVISIBLE,
		user_status: user?.user_status
	};
}

export function convertStatusGroup(users: ApiAllUsersAddChannelResponse): IUserProfileActivity[] {
	const listGroup: IUserProfileActivity[] = [];
	users.user_ids?.map((id, index) => {
		if (id) {
			listGroup.push({
				id,
				avatar_url: users.avatars?.[index] || '',
				display_name: users.display_names?.[index] || '',
				online: users.onlines?.[index],
				username: users.usernames?.[index] || ''
			});
		}
	});
	return listGroup;
}

export const fetchListStatusClanUser = createAsyncThunk('status/fetchListStatusClanUser', async ({ clanId }: { clanId: string }, thunkAPI) => {
	try {
		const mezon = await ensureSocket(getMezonCtx(thunkAPI));
		const response = await mezon.client?.listClanUsersStatus(mezon.session, clanId);
		if (response.clan_user_statuses && response.clan_user_statuses.length) {
			return response.clan_user_statuses;
		}
		return null;
	} catch (error) {
		captureSentryError(error, 'clans/joinClan');
		return thunkAPI.rejectWithValue(error);
	}
});

export const initialUsetStatusState: UserStatusState = statusAdapter.getInitialState({
	loadingStatus: 'not loaded',
	error: null
});

function applyCustomStatusUpdates(state: UserStatusState, entries: Array<{ user_id?: string; user_status?: string }>) {
	const toUpsert: IUserProfileActivity[] = [];
	for (const entry of entries) {
		if (!entry.user_id) continue;
		const existing = state.entities[entry.user_id];
		if (existing) {
			existing.user_status = entry.user_status;
		} else {
			toUpsert.push({
				id: entry.user_id,
				user_status: entry.user_status
			});
		}
	}
	if (toUpsert.length > 0) {
		statusAdapter.upsertMany(state, toUpsert);
	}
}

export const statusSlice = createSlice({
	name: USER_STATUS_FEATURE_KEY,
	initialState: initialUsetStatusState,
	reducers: {
		updateBulkStatus: (state, action: PayloadAction<IUserProfileActivity[]>) => {
			statusAdapter.upsertMany(state, action.payload);
		},
		upsertCustomStatuses: (state, action: PayloadAction<Array<{ user_id?: string; user_status?: string }>>) => {
			applyCustomStatusUpdates(state, action.payload);
		},
		updateStatus: (state, action: PayloadAction<UserStatusEvent>) => {
			const user = action.payload;

			statusAdapter.updateOne(state, {
				id: user.user_id,
				changes: {
					status: user.custom_status
				}
			});
		},
		updateMany: statusAdapter.updateMany
	},
	extraReducers: (builder) => {
		builder.addCase(fetchListStatusClanUser.fulfilled, (state, action) => {
			if (!action.payload) {
				return;
			}
			applyCustomStatusUpdates(state, action.payload);
		});
	}
});

/*
 * Export reducer for store configuration.
 */
export const statusReducer = statusSlice.reducer;

/*
 * Export action creators to be dispatched. For use with the `useDispatch` hook.
 */
export const statusActions = {
	...statusSlice.actions,
	fetchListStatusClanUser
};

/*
 * Export selectors to query state. For use with the `useSelector` hook.
 */
const { selectEntities, selectById } = statusAdapter.getSelectors();

export const getstatusState = (rootState: { [USER_STATUS_FEATURE_KEY]: UserStatusState }): UserStatusState => rootState[USER_STATUS_FEATURE_KEY];

export const selectStatusEntities = createSelector(getstatusState, selectEntities);

export const selectUserStatusById = createSelector([getstatusState, (_, userId: string) => userId], (state, userId) => selectById(state, userId));
