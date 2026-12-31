/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { AudioPlayerSession } from './AudioPlayerSession';
import { finishAudioTrack, getCurrentAudioTrackId, pauseAudioForCall, resumeAudioAfterCall, stopAudioPlayer, unmuteAudio } from './audioPlayer';

const quiet = { voiceRoom: false, groupCall: false, watchedStream: false, ownBroadcast: false, joinedCall: false, call: false };
const music = { id: 'm1|a' };
const playing = { ...quiet, track: music as object | null, barTrack: music as object | null };
let mockState = playing;

jest.mock(
	'@mezon/store',
	() => ({
		useAppSelector: (selector: (state: typeof mockState) => unknown) => selector(mockState),
		selectAudioPlayerTrack: (state: typeof mockState) => state.track,
		selectAudioBarTrack: (state: typeof mockState) => state.barTrack,
		selectVoiceJoined: (state: typeof mockState) => state.voiceRoom,
		selectGroupCallJoined: (state: typeof mockState) => state.groupCall,
		selectIsJoin: (state: typeof mockState) => state.watchedStream,
		selectIsLiveActive: (state: typeof mockState) => state.ownBroadcast,
		selectJoinedCall: (state: typeof mockState) => state.joinedCall,
		selectIsInCall: (state: typeof mockState) => state.call
	}),
	{ virtual: true }
);
jest.mock('./audioPlayer', () => ({
	finishAudioTrack: jest.fn(),
	getCurrentAudioTrackId: jest.fn(),
	pauseAudioForCall: jest.fn(),
	resumeAudioAfterCall: jest.fn(),
	stopAudioPlayer: jest.fn(),
	unmuteAudio: jest.fn()
}));

describe('AudioPlayerSession', () => {
	let change: (next: Partial<typeof mockState>) => void;

	beforeEach(() => {
		mockState = playing;
		const { rerender } = render(<AudioPlayerSession />);
		change = (next) => {
			mockState = { ...mockState, ...next };
			rerender(<AudioPlayerSession />);
		};
		jest.clearAllMocks();
	});

	afterEach(cleanup);

	it.each(Object.keys(quiet))('pauses for %s and goes on afterwards', (reason) => {
		change({ [reason]: true });
		expect(pauseAudioForCall).toHaveBeenCalledTimes(1);
		expect(resumeAudioAfterCall).not.toHaveBeenCalled();
		change({ [reason]: false });
		expect(resumeAudioAfterCall).toHaveBeenCalledTimes(1);
	});

	it('stays paused when a person who watches a stream goes live', () => {
		change({ watchedStream: true });
		change({ ownBroadcast: true });
		change({ watchedStream: false });
		expect(resumeAudioAfterCall).not.toHaveBeenCalled();
		change({ ownBroadcast: false });
		expect(resumeAudioAfterCall).toHaveBeenCalledTimes(1);
	});

	it('leaves mute when the bar with its button goes away, not while it is there', () => {
		change({ barTrack: { id: 'm2|b' } });
		expect(unmuteAudio).not.toHaveBeenCalled();
		change({ barTrack: null });
		expect(unmuteAudio).toHaveBeenCalledTimes(1);
	});

	it('ends a file that the store has dropped, and stops with the app', () => {
		change({ track: null });
		expect(finishAudioTrack).not.toHaveBeenCalled();
		change({ track: music });
		jest.mocked(getCurrentAudioTrackId).mockReturnValue(music.id);
		change({ track: null });
		expect(finishAudioTrack).toHaveBeenCalledTimes(1);
		cleanup();
		expect(stopAudioPlayer).toHaveBeenCalledTimes(1);
	});
});
