import { TypeMessage } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createSelector, createSlice } from '@reduxjs/toolkit';
import { messagesActions } from '../messages/messages.slice';

export const AUDIO_PLAYER_FEATURE_KEY = 'audioPlayer';

export type AudioTrackKind = 'music' | 'voice';

export type AudioPlayerStatus = 'loading' | 'playing' | 'paused';

export interface AudioTrack {
	id: string;
	url: string;
	channelId?: string;
	topicId?: string;
	messageId?: string;
	filename?: string;
	size?: number;
	duration?: number;
	cover?: string;
	kind: AudioTrackKind;
}

export interface AudioPlayerState {
	track: AudioTrack | null;
	status: AudioPlayerStatus;
	durations: Record<string, number>;
	failed: Record<string, true>;
}

export const initialAudioPlayerState: AudioPlayerState = {
	track: null,
	status: 'paused',
	durations: {},
	failed: {}
};

export const getAudioTrackId = (messageId: string | undefined, url: string) => `${messageId ?? ''}|${url.split('?')[0]}`;

const isPlayingMessage = (state: AudioPlayerState, messageId?: string, channelIds: Array<string | undefined> = []) => {
	const track = state.track;
	if (!track?.messageId || track.messageId !== messageId) return false;
	return channelIds.some((channelId) => !!channelId && (channelId === track.channelId || channelId === track.topicId));
};

export const audioPlayerSlice = createSlice({
	name: AUDIO_PLAYER_FEATURE_KEY,
	initialState: initialAudioPlayerState,
	reducers: {
		start: (state, action: PayloadAction<AudioTrack>) => {
			state.track = action.payload;
			state.status = 'loading';
			delete state.failed[action.payload.id];
		},
		setStatus: (state, action: PayloadAction<{ id: string; status: AudioPlayerStatus }>) => {
			if (state.track?.id === action.payload.id) state.status = action.payload.status;
		},
		learnDuration: (state, action: PayloadAction<{ id: string; duration: number }>) => {
			state.durations[action.payload.id] = action.payload.duration;
		},
		fail: (state, action: PayloadAction<string>) => {
			state.failed[action.payload] = true;
			if (state.track?.id === action.payload) {
				state.track = null;
				state.status = 'paused';
			}
		},
		stop: (state) => {
			state.track = null;
			state.status = 'paused';
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(messagesActions.remove, (state, action) => {
				if (isPlayingMessage(state, action.payload.messageId, [action.payload.channelId])) {
					state.track = null;
					state.status = 'paused';
				}
			})
			.addCase(messagesActions.newMessage, (state, action) => {
				const { code, id, channel_id, topic_id } = action.payload;
				if (code !== TypeMessage.ChatRemove && code !== TypeMessage.DeleteEphemeralMsg) return;
				if (isPlayingMessage(state, id, [channel_id, topic_id])) {
					state.track = null;
					state.status = 'paused';
				}
			});
	}
});

export const audioPlayerReducer = audioPlayerSlice.reducer;

export const audioPlayerActions = audioPlayerSlice.actions;

type AudioPlayerRootState = { [AUDIO_PLAYER_FEATURE_KEY]: AudioPlayerState };

export const getAudioPlayerState = (rootState: AudioPlayerRootState): AudioPlayerState => rootState[AUDIO_PLAYER_FEATURE_KEY];

export const selectAudioPlayerTrack = createSelector(getAudioPlayerState, (state) => state.track);

export const selectAudioPlayerStatus = createSelector(getAudioPlayerState, (state) => state.status);

export const selectAudioTrackStatus = (state: AudioPlayerRootState, id: string): AudioPlayerStatus | 'idle' | 'error' => {
	const player = getAudioPlayerState(state);
	if (player.track?.id === id) return player.status;
	return player.failed[id] ? 'error' : 'idle';
};

export const selectLearnedAudioDuration = (state: AudioPlayerRootState, id: string): number | undefined => getAudioPlayerState(state).durations[id];
