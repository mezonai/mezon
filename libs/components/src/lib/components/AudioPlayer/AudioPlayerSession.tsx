import type { RootState } from '@mezon/store';
import {
	selectAudioPlayerTrack,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectDmGroupCurrentId,
	selectGroupCallJoined,
	selectIsInCall,
	selectIsJoin,
	selectJoinedCall,
	selectVoiceJoined,
	useAppSelector
} from '@mezon/store';
import { isRealClanId } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { getCurrentAudioTrackId, pauseAudioForCall, resumeAudioAfterCall, stopAudioPlayer } from './audioPlayer';

const selectOpenConversationId = (state: RootState) =>
	(!isRealClanId(selectCurrentClanId(state)) ? selectDmGroupCurrentId(state) : selectCurrentChannelId(state)) || '';

const selectInCall = (state: RootState) =>
	!!(selectVoiceJoined(state) || selectGroupCallJoined(state) || selectIsJoin(state) || selectJoinedCall(state) || selectIsInCall(state));

export function AudioPlayerSession() {
	const track = useAppSelector(selectAudioPlayerTrack);
	const openConversationId = useAppSelector(selectOpenConversationId);
	const inCall = useAppSelector(selectInCall);
	const openedRef = useRef(openConversationId);

	useEffect(() => () => stopAudioPlayer(), []);

	useEffect(() => {
		if (openedRef.current === openConversationId) return;
		openedRef.current = openConversationId;
		stopAudioPlayer();
	}, [openConversationId]);

	useEffect(() => {
		if (!track && getCurrentAudioTrackId()) stopAudioPlayer();
	}, [track]);

	useEffect(() => {
		if (inCall) pauseAudioForCall();
		else resumeAudioAfterCall();
	}, [inCall]);

	return null;
}
