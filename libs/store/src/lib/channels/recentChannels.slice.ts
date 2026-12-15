import { createSlice } from '@reduxjs/toolkit';
import type { RootState } from '../store';
import { channelsActions } from './channels.slice';

export const RECENT_CHANNELS_FEATURE_KEY = 'recentChannels';

const MAX_STORED_RECENT_CHANNELS = 50;

export interface RecentChannel {
	clanId: string;
	channelId: string;
}

export interface RecentChannelsState {
	channels: RecentChannel[];
}

export const initialRecentChannelsState: RecentChannelsState = {
	channels: []
};

export const recentChannelsSlice = createSlice({
	name: RECENT_CHANNELS_FEATURE_KEY,
	initialState: initialRecentChannelsState,
	reducers: {},
	extraReducers: (builder) => {
		builder
			.addCase(channelsActions.setPreviousChannels, (state, action) => {
				const { clanId, channelId } = action.payload;
				if (!channelId) return;
				state.channels = [{ clanId, channelId }, ...state.channels.filter((item) => item.channelId !== channelId)].slice(
					0,
					MAX_STORED_RECENT_CHANNELS
				);
			})
			.addCase(channelsActions.removePreviousChannel, (state, action) => {
				state.channels = state.channels.filter((item) => item.channelId !== action.payload.channelId);
			})
			.addCase('auth/setLogout', () => initialRecentChannelsState)
			.addCase('auth/resetSession', () => initialRecentChannelsState);
	}
});

export const recentChannelsReducer = recentChannelsSlice.reducer;

export const selectRecentChannels = (state: RootState) => state[RECENT_CHANNELS_FEATURE_KEY].channels;
