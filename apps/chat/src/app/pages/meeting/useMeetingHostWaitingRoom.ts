import { playVoiceJoinRequestSound } from '@mezon/core';
import { selectVoiceWaitingUsersByChannelId, useAppDispatch, useAppSelector, voiceActions } from '@mezon/store';
import { socketState, useMezon } from '@mezon/transport';
import type { VoiceJoinReviewedEvent, VoiceJoinWaitingEvent } from 'mezon-js';
import { useEffect, useRef } from 'react';

const RECONNECT_FIRST_DELAY_MS = 2_000;
const RECONNECT_MAX_DELAY_MS = 30_000;

export function useMeetingHostWaitingRoom(meetingId: string | undefined) {
	const dispatch = useAppDispatch();
	const { clientRef, sessionRef, reconnectSocket, askHealthyEndpoint } = useMezon();
	const waitingUsers = useAppSelector((state) => selectVoiceWaitingUsersByChannelId(state, meetingId ?? ''));
	const announcedUserIdsRef = useRef<Set<string>>(new Set());

	useEffect(() => {
		const hasNewUser = waitingUsers.some((user) => !announcedUserIdsRef.current.has(user.user_id));
		announcedUserIdsRef.current = new Set(waitingUsers.map((user) => user.user_id));
		if (hasNewUser) playVoiceJoinRequestSound();
	}, [waitingUsers]);

	useEffect(() => {
		const client = clientRef.current;
		if (!meetingId || !client) return;

		const previousWaiting = client.onvoicejoinwaiting;
		const previousReviewed = client.onvoicejoinreviewed;
		const handleWaiting = (event: VoiceJoinWaitingEvent) => {
			if (String(event?.channel_id) === meetingId) dispatch(voiceActions.receiveVoiceJoinWaitingEvent(event));
		};
		const handleReviewed = (event: VoiceJoinReviewedEvent) => {
			if (String(event?.channel_id) === meetingId) dispatch(voiceActions.receiveVoiceJoinReviewedEvent({ event }));
		};
		client.onvoicejoinwaiting = handleWaiting;
		client.onvoicejoinreviewed = handleReviewed;

		let disposed = false;
		let reconnectTimer: number | undefined;
		let reconnectDelay = RECONNECT_FIRST_DELAY_MS;

		const scheduleReconnect = () => {
			if (disposed || !sessionRef.current) return;
			window.clearTimeout(reconnectTimer);
			reconnectTimer = window.setTimeout(async () => {
				try {
					await reconnectSocket();
				} catch {
					await askHealthyEndpoint().catch(() => undefined);
				}
				if (!socketState.isConnected) scheduleReconnect();
			}, reconnectDelay);
			reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_DELAY_MS);
		};

		const handleConnected = () => {
			window.clearTimeout(reconnectTimer);
			reconnectDelay = RECONNECT_FIRST_DELAY_MS;
			void dispatch(voiceActions.fetchVoiceJoinWaiting({ channelId: meetingId }));
		};

		const unsubscribe = socketState.subscribe((status) => {
			if (status === 'connected') handleConnected();
			if (status === 'disconnected') scheduleReconnect();
		});
		if (socketState.isConnected) {
			handleConnected();
		} else {
			scheduleReconnect();
		}

		return () => {
			disposed = true;
			window.clearTimeout(reconnectTimer);
			unsubscribe();
			if (client.onvoicejoinwaiting === handleWaiting) client.onvoicejoinwaiting = previousWaiting;
			if (client.onvoicejoinreviewed === handleReviewed) client.onvoicejoinreviewed = previousReviewed;
			dispatch(voiceActions.setVoiceWaitingUsers({ channelId: meetingId, users: [] }));
		};
	}, [meetingId, dispatch, clientRef, sessionRef, reconnectSocket, askHealthyEndpoint]);
}
