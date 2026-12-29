import { TypeMessage } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createSelector, createSlice } from '@reduxjs/toolkit';
import { cdnSignatureActions } from '../cdnSignature/cdnSignature.slice';
import { listChannelsByUserActions } from '../channels/channelUser.slice';
import { messagesActions } from '../messages/messages.slice';

export const AUDIO_PLAYER_FEATURE_KEY = 'audioPlayer';

export type AudioTrackKind = 'music' | 'voice';

export type AudioPlayerStatus = 'loading' | 'playing' | 'paused' | 'error';

export interface AudioTrack {
	id: string;
	url: string;
	channelId?: string;
	topicId?: string;
	messageId?: string;
	clanId?: string;
	channelIds?: string[];
	place?: string;
	senderId?: string;
	senderName?: string;
	filename?: string;
	size?: number;
	duration?: number;
	cover?: string;
	kind: AudioTrackKind;
}

export interface AudioPlayerState {
	track: AudioTrack | null;
	interrupted: AudioTrack | null;
	status: AudioPlayerStatus;
	volume: number;
	muted: boolean;
	durations: Record<string, number>;
	failed: Record<string, true>;
}

export const initialAudioPlayerState: AudioPlayerState = {
	track: null,
	interrupted: null,
	status: 'paused',
	volume: 1,
	muted: false,
	durations: {},
	failed: {}
};

export const getAudioTrackId = (messageId: string | undefined, url: string) => `${messageId ?? ''}|${url.split('?')[0]}`;

const dropTracks = (state: AudioPlayerState, isGone: (track: AudioTrack) => boolean) => {
	if (state.interrupted && isGone(state.interrupted)) state.interrupted = null;
	if (state.track && isGone(state.track)) {
		state.track = null;
		state.status = 'paused';
	}
};

const dropMessage = (state: AudioPlayerState, messageId?: string, channelIds: Array<string | undefined> = []) =>
	dropTracks(
		state,
		(track) =>
			!!track.messageId &&
			track.messageId === messageId &&
			channelIds.some((channelId) => !!channelId && (channelId === track.channelId || channelId === track.topicId))
	);

const dropChannel = (state: AudioPlayerState, channelId: string) =>
	dropTracks(state, (track) => !!channelId && (channelId === track.channelId || !!track.channelIds?.includes(channelId)));

export const audioPlayerSlice = createSlice({
	name: AUDIO_PLAYER_FEATURE_KEY,
	initialState: initialAudioPlayerState,
	reducers: {
		start: (state, action: PayloadAction<{ track: AudioTrack; interrupted: AudioTrack | null }>) => {
			state.track = action.payload.track;
			state.interrupted = action.payload.interrupted;
			state.status = 'loading';
			delete state.failed[action.payload.track.id];
		},
		setStatus: (state, action: PayloadAction<{ id: string; status: AudioPlayerStatus }>) => {
			if (state.track?.id === action.payload.id) state.status = action.payload.status;
		},
		learnDuration: (state, action: PayloadAction<{ id: string; duration: number }>) => {
			state.durations[action.payload.id] = action.payload.duration;
		},
		fail: (state, action: PayloadAction<string>) => {
			state.failed[action.payload] = true;
			if (state.track?.id !== action.payload) return;
			if (!state.track.messageId) state.track = null;
			state.status = state.track ? 'error' : 'paused';
		},
		stop: (state) => {
			state.track = null;
			state.interrupted = null;
			state.status = 'paused';
			state.muted = false;
		},
		setVolume: (state, action: PayloadAction<{ volume: number; muted: boolean }>) => {
			state.volume = action.payload.volume;
			state.muted = action.payload.muted;
		},
		toggleMuted: (state) => {
			state.muted = !state.muted;
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(messagesActions.remove, (state, action) => {
				dropMessage(state, action.payload.messageId, [action.payload.channelId]);
			})
			.addCase(messagesActions.newMessage, (state, action) => {
				const { code, id, channel_id, topic_id } = action.payload;
				if (code !== TypeMessage.ChatRemove && code !== TypeMessage.DeleteEphemeralMsg) return;
				dropMessage(state, id, [channel_id, topic_id]);
			})
			.addCase(cdnSignatureActions.removeByChannelId, (state, action) => {
				dropChannel(state, action.payload);
			})
			.addCase(listChannelsByUserActions.remove, (state, action) => {
				dropChannel(state, action.payload);
			})
			.addCase(listChannelsByUserActions.bulkRemove, (state, action) => {
				action.payload.forEach((channelId) => dropChannel(state, channelId));
			})
			.addCase(listChannelsByUserActions.removeByClanId, (state, action) => {
				dropTracks(state, (track) => !!track.clanId && track.clanId === action.payload.clanId);
			});
	}
});

export const audioPlayerReducer = audioPlayerSlice.reducer;

export const audioPlayerActions = audioPlayerSlice.actions;

type AudioPlayerRootState = { [AUDIO_PLAYER_FEATURE_KEY]: AudioPlayerState };

export const getAudioPlayerState = (rootState: AudioPlayerRootState): AudioPlayerState => rootState[AUDIO_PLAYER_FEATURE_KEY];

export const selectAudioPlayerTrack = createSelector(getAudioPlayerState, (state) => state.track);

export const selectAudioPlayerStatus = createSelector(getAudioPlayerState, (state) => state.status);

export const selectAudioBarTrack = createSelector(getAudioPlayerState, ({ track, interrupted }) => (track?.messageId ? track : interrupted));

export const selectAudioVolume = createSelector(getAudioPlayerState, (state) => state.volume);

export const selectAudioMuted = createSelector(getAudioPlayerState, (state) => state.muted);

export const selectAudioTrackStatus = (state: AudioPlayerRootState, id: string): AudioPlayerStatus | 'idle' => {
	const player = getAudioPlayerState(state);
	if (player.track?.id === id) return player.status;
	return player.failed[id] ? 'error' : 'idle';
};

export const selectLearnedAudioDuration = (state: AudioPlayerRootState, id: string): number | undefined => getAudioPlayerState(state).durations[id];
