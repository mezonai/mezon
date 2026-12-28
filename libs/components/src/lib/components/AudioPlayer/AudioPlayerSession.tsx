import type { RootState } from '@mezon/store';
import {
	selectAudioBarTrack,
	selectAudioPlayerTrack,
	selectGroupCallJoined,
	selectIsInCall,
	selectIsJoin,
	selectIsLiveActive,
	selectJoinedCall,
	selectVoiceJoined,
	useAppSelector
} from '@mezon/store';
import { useEffect } from 'react';
import { finishAudioTrack, getCurrentAudioTrackId, pauseAudioForCall, resumeAudioAfterCall, stopAudioPlayer, unmuteAudio } from './audioPlayer';

export const selectInCall = (state: RootState) =>
	!!(
		selectVoiceJoined(state) ||
		selectGroupCallJoined(state) ||
		selectIsJoin(state) ||
		selectIsLiveActive(state) ||
		selectJoinedCall(state) ||
		selectIsInCall(state)
	);

export function AudioPlayerSession() {
	const track = useAppSelector(selectAudioPlayerTrack);
	const barTrack = useAppSelector(selectAudioBarTrack);
	const inCall = useAppSelector(selectInCall);

	useEffect(() => () => stopAudioPlayer(), []);

	useEffect(() => {
		if (!track && getCurrentAudioTrackId()) finishAudioTrack();
	}, [track]);

	useEffect(() => {
		if (!barTrack) unmuteAudio();
	}, [barTrack]);

	useEffect(() => {
		if (inCall) pauseAudioForCall();
		else resumeAudioAfterCall();
	}, [inCall]);

	return null;
}
