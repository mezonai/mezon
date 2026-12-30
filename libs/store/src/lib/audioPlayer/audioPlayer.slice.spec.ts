import { createAction } from '@reduxjs/toolkit';
import type { AudioPlayerState, AudioTrack } from './audioPlayer.slice';
import {
	AUDIO_PLAYER_FEATURE_KEY,
	audioPlayerActions,
	audioPlayerReducer,
	getAudioTrackId,
	initialAudioPlayerState,
	selectAudioBarTrack,
	selectAudioTrackStatus,
	selectLearnedAudioDuration
} from './audioPlayer.slice';

jest.mock('@mezon/utils', () => ({ TypeMessage: { ChatUpdate: 1, ChatRemove: 2, DeleteEphemeralMsg: 15 } }));
jest.mock('../messages/messages.slice', () => {
	const { createAction: create } = jest.requireActual('@reduxjs/toolkit');
	return { messagesActions: { remove: create('messages/remove'), newMessage: create('messages/newMessage') } };
});
jest.mock('../cdnSignature/cdnSignature.slice', () => {
	const { createAction: create } = jest.requireActual('@reduxjs/toolkit');
	return { cdnSignatureActions: { removeByChannelId: create('cdnSignature/removeByChannelId') } };
});
jest.mock('../channels/channelUser.slice', () => {
	const { createAction: create } = jest.requireActual('@reduxjs/toolkit');
	return {
		listChannelsByUserActions: {
			remove: create('channelsByUser/remove'),
			bulkRemove: create('channelsByUser/bulkRemove'),
			removeByClanId: create('channelsByUser/removeByClanId')
		}
	};
});

const remove = createAction<{ channelId: string; messageId: string }>('messages/remove');
const newMessage = createAction<Record<string, unknown>>('messages/newMessage');
const loseSignature = createAction<string>('cdnSignature/removeByChannelId');
const loseChannel = createAction<string>('channelsByUser/remove');
const loseChannels = createAction<string[]>('channelsByUser/bulkRemove');
const loseClan = createAction<{ clanId: string }>('channelsByUser/removeByClanId');

const track: AudioTrack = {
	id: getAudioTrackId('m1', 'https://cdn.test/c1/song.mp3?sig=1'),
	url: 'https://cdn.test/c1/song.mp3',
	channelId: 'c1',
	topicId: 't1',
	messageId: 'm1',
	filename: 'song.mp3',
	clanId: 'clan1',
	channelIds: ['c1', 'c0'],
	kind: 'music'
};
const voice: AudioTrack = {
	...track,
	id: 'm2|https://cdn.test/c2/audio-1.m4a',
	messageId: 'm2',
	channelId: 'c2',
	topicId: undefined,
	clanId: 'clan2',
	channelIds: undefined,
	kind: 'voice'
};

const start = (next: AudioTrack, interrupted: AudioTrack | null = null, state = initialAudioPlayerState) =>
	audioPlayerReducer(state, audioPlayerActions.start({ track: next, interrupted }));

const root = (state: AudioPlayerState) => ({ [AUDIO_PLAYER_FEATURE_KEY]: state });

describe('audioPlayer slice', () => {
	it('keys a track by message and file without the signature', () => {
		expect(track.id).toBe('m1|https://cdn.test/c1/song.mp3');
	});

	it('starts loading, then follows the status of the current track only', () => {
		let state = start(track);
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('loading');
		state = audioPlayerReducer(state, audioPlayerActions.setStatus({ id: 'other', status: 'playing' }));
		expect(state.status).toBe('loading');
		state = audioPlayerReducer(state, audioPlayerActions.setStatus({ id: track.id, status: 'playing' }));
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('playing');
		expect(selectAudioTrackStatus(root(state), 'other')).toBe('idle');
	});

	it('remembers a learned length and a failed file until it is started again', () => {
		let state = start(track);
		state = audioPlayerReducer(state, audioPlayerActions.learnDuration({ id: track.id, duration: 230 }));
		state = audioPlayerReducer(state, audioPlayerActions.fail(track.id));
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('error');
		expect(selectLearnedAudioDuration(root(state), track.id)).toBe(230);
		state = start(track, null, state);
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('loading');
		state = audioPlayerReducer(state, audioPlayerActions.fail(track.id));
		state = start(voice, null, state);
		expect(selectAudioTrackStatus(root(state), track.id)).toBe('error');
	});

	it('keeps a failed file in the bar, but not one that has no message', () => {
		expect(selectAudioBarTrack(root(audioPlayerReducer(start(track), audioPlayerActions.fail(track.id))))).toEqual(track);
		const unsent = { ...track, id: '|blob:1', messageId: undefined };
		const state = audioPlayerReducer(start(unsent), audioPlayerActions.fail(unsent.id));
		expect(state.track).toBeNull();
		expect(selectAudioTrackStatus(root(state), unsent.id)).toBe('error');
	});

	it('shows the playing message in the bar, and the waiting music while a file without a message plays', () => {
		expect(selectAudioBarTrack(root(initialAudioPlayerState))).toBeNull();
		expect(selectAudioBarTrack(root(start(track)))).toEqual(track);
		expect(selectAudioBarTrack(root(start(voice, track)))).toEqual(voice);
		const preview: AudioTrack = { id: '|blob:1', url: 'blob:1', kind: 'voice' };
		expect(selectAudioBarTrack(root(start(preview, track)))).toEqual(track);
		expect(selectAudioBarTrack(root(start(preview)))).toBeNull();
	});

	it('remembers the volume, and leaves mute when the volume changes or the player closes', () => {
		let state = audioPlayerReducer(start(track), audioPlayerActions.setVolume({ volume: 0.4, muted: false }));
		expect([state.volume, state.muted]).toEqual([0.4, false]);
		state = audioPlayerReducer(state, audioPlayerActions.setVolume({ volume: 0.4, muted: true }));
		expect([state.volume, state.muted]).toEqual([0.4, true]);
		state = audioPlayerReducer(state, audioPlayerActions.setVolume({ volume: 0.7, muted: false }));
		expect([state.volume, state.muted]).toEqual([0.7, false]);
		state = audioPlayerReducer(state, audioPlayerActions.toggleMuted());
		expect(state.muted).toBe(true);
		state = audioPlayerReducer(state, audioPlayerActions.stop());
		expect([state.volume, state.muted, state.track, state.interrupted]).toEqual([0.7, false, null, null]);
	});

	it('stops when the message of the track is deleted in its channel or topic', () => {
		const playing = start(track);
		expect(audioPlayerReducer(playing, remove({ channelId: 'c2', messageId: 'm1' })).track).not.toBeNull();
		expect(audioPlayerReducer(playing, remove({ channelId: 'c1', messageId: 'm1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 1, id: 'm1', channel_id: 'c1' })).track).not.toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 2, id: 'm1', channel_id: 'x', topic_id: 't1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 15, id: 'm1', channel_id: 'c1' })).track).toBeNull();
		expect(audioPlayerReducer(playing, newMessage({ code: 2, id: 'm2', channel_id: 'c1' })).track).not.toBeNull();
	});

	it('stops when the person loses the channel, its parent channel, its category or the clan', () => {
		const playing = start(track);
		expect(audioPlayerReducer(playing, loseSignature('c2')).track).not.toBeNull();
		expect(audioPlayerReducer(playing, loseSignature('c1')).track).toBeNull();
		expect(audioPlayerReducer(playing, loseChannel('c2')).track).not.toBeNull();
		expect(audioPlayerReducer(playing, loseChannel('c1')).track).toBeNull();
		expect(audioPlayerReducer(playing, loseChannel('c0')).track).toBeNull();
		expect(audioPlayerReducer(playing, loseChannels(['c2', 'c3'])).track).not.toBeNull();
		expect(audioPlayerReducer(playing, loseChannels(['c2', 'c1'])).track).toBeNull();
		expect(audioPlayerReducer(playing, loseClan({ clanId: 'clan2' })).track).not.toBeNull();
		expect(audioPlayerReducer(playing, loseClan({ clanId: 'clan1' })).track).toBeNull();
		const direct = start({ ...track, clanId: undefined, channelIds: undefined });
		expect(audioPlayerReducer(direct, loseClan({ clanId: '' })).track).not.toBeNull();
		expect(audioPlayerReducer(direct, loseChannel('')).track).not.toBeNull();
		expect(audioPlayerReducer(direct, loseSignature('c1')).track).toBeNull();
	});

	it('forgets waiting music that is deleted or lost, without touching the voice message', () => {
		const playing = start(voice, track);
		for (const action of [remove({ channelId: 'c1', messageId: 'm1' }), loseChannel('c1'), loseClan({ clanId: 'clan1' })]) {
			const state = audioPlayerReducer(playing, action);
			expect([state.track, state.interrupted]).toEqual([voice, null]);
		}
		const state = audioPlayerReducer(playing, remove({ channelId: 'c2', messageId: 'm2' }));
		expect([state.track, state.interrupted]).toEqual([null, track]);
		expect(selectAudioBarTrack(root(state))).toEqual(track);
	});
});
