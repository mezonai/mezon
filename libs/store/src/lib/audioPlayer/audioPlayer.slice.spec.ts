import { createAction } from '@reduxjs/toolkit';
import type { AudioPlayerState, AudioTrack } from './audioPlayer.slice';
import {
	AUDIO_PLAYER_FEATURE_KEY,
	audioPlayerActions,
	audioPlayerReducer,
	getAudioTrackId,
	initialAudioPlayerState,
	selectAudioTrackStatus,
	selectLearnedAudioDuration
} from './audioPlayer.slice';

jest.mock('@mezon/utils', () => ({ TypeMessage: { ChatUpdate: 1, ChatRemove: 2, DeleteEphemeralMsg: 15 } }));
jest.mock('../messages/messages.slice', () => {
	const { createAction: create } = jest.requireActual('@reduxjs/toolkit');
	return { messagesActions: { remove: create('messages/remove'), newMessage: create('messages/newMessage') } };
});

const remove = createAction<{ channelId: string; messageId: string }>('messages/remove');
const newMessage = createAction<Record<string, unknown>>('messages/newMessage');

const track: AudioTrack = {
	id: getAudioTrackId('m1', 'https://cdn.test/c1/song.mp3?sig=1'),
	url: 'https://cdn.test/c1/song.mp3',
	channelId: 'c1',
	topicId: 't1',
	messageId: 'm1',
	filename: 'song.mp3',
	kind: 'music'
};

const root = (state: AudioPlayerState) => ({ [AUDIO_PLAYER_FEATURE_KEY]: state });

describe('audioPlayer slice', () => {
	it('keys a track by message and file without the signature', () => {
		expect(track.id).toBe('m1|https://cdn.test/c1/song.mp3');
	});

	it('starts loading, then follows the status of the current track only', () => {
		let state = audioPlayerReducer(initialAudioPlayerState, audioPlayerActions.start(track));
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('loading');
		state = audioPlayerReducer(state, audioPlayerActions.setStatus({ id: 'other', status: 'playing' }));
		expect(state.status).toBe('loading');
		state = audioPlayerReducer(state, audioPlayerActions.setStatus({ id: track.id, status: 'playing' }));
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('playing');
		expect(selectAudioTrackStatus(root(state), 'other')).toBe('idle');
	});

	it('remembers a learned length and a failed file until it is started again', () => {
		let state = audioPlayerReducer(initialAudioPlayerState, audioPlayerActions.start(track));
		state = audioPlayerReducer(state, audioPlayerActions.learnDuration({ id: track.id, duration: 230 }));
		state = audioPlayerReducer(state, audioPlayerActions.fail(track.id));
		expect(state.track).toBeNull();
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('error');
		expect(selectLearnedAudioDuration(root(state), track.id)).toBe(230);
		state = audioPlayerReducer(state, audioPlayerActions.start(track));
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('loading');
	});

	it('stops when the message of the track is deleted in its channel or topic', () => {
		const playing = audioPlayerReducer(initialAudioPlayerState, audioPlayerActions.start(track));
		expect(audioPlayerReducer(playing, remove({ channelId: 'c2', messageId: 'm1' })).track).not.toBeNull();
		expect(audioPlayerReducer(playing, remove({ channelId: 'c1', messageId: 'm1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 1, id: 'm1', channel_id: 'c1' })).track).not.toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 2, id: 'm1', channel_id: 'x', topic_id: 't1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 15, id: 'm1', channel_id: 'c1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 2, id: 'm2', channel_id: 'c1' })).track).not.toBeNull();
	});
});
