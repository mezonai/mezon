import type { RootState } from '@mezon/store';
import {
	selectAudioPlayerTrack,
	selectGroupCallJoined,
	selectIsInCall,
	selectIsJoin,
	selectJoinedCall,
	selectVoiceJoined,
	useAppSelector
} from '@mezon/store';
import { useEffect } from 'react';
import { finishAudioTrack, getCurrentAudioTrackId, pauseAudioForCall, resumeAudioAfterCall, stopAudioPlayer } from './audioPlayer';

export const selectInCall = (state: RootState) =>
	!!(selectVoiceJoined(state) || selectGroupCallJoined(state) || selectIsJoin(state) || selectJoinedCall(state) || selectIsInCall(state));

export function AudioPlayerSession() {
	const track = useAppSelector(selectAudioPlayerTrack);
	const inCall = useAppSelector(selectInCall);

	useEffect(() => () => stopAudioPlayer(), []);

	useEffect(() => {
		if (!track && getCurrentAudioTrackId()) finishAudioTrack();
	}, [track]);

	useEffect(() => {
		if (inCall) pauseAudioForCall();
		else resumeAudioAfterCall();
	}, [inCall]);

	return null;
}
