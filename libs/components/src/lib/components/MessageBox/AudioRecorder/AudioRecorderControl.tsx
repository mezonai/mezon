import { useChatSending, useCurrentInbox } from '@mezon/core';
import { referencesActions } from '@mezon/store';
import { handleUploadFile, useMezon } from '@mezon/transport';
import { blobToFile, getChannelMode, processFilesForAttachment, reportMediaAccessError, revokePreSendAttachmentUrls } from '@mezon/utils';
import type { ApiChannelDescription } from 'mezon-js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { AudioRecorderUI } from './AudioRecorderUI';
import type { AudioRecording } from './audioRecording';
import { createAudioRecording } from './audioRecording';

type AudioRecorderProps = {
	onSendRecord: () => void;
	outerRecording: boolean;
};

type RecordingSession = {
	capture?: AudioRecording;
	timer?: ReturnType<typeof setInterval>;
	cancelled: boolean;
	stopping: boolean;
	action: 'attach' | 'send';
};

function clearRecordingTimer(session: RecordingSession) {
	clearInterval(session.timer);
	session.timer = undefined;
}

function cancelSession(session: RecordingSession) {
	session.cancelled = true;
	clearRecordingTimer(session);
	session.capture?.cancel();
}

const AudioRecorderControl: React.FC<AudioRecorderProps> = React.memo(({ onSendRecord, outerRecording }) => {
	const [isRecording, setIsRecording] = useState(false);
	const [audioUrl, setAudioUrl] = useState('');
	const audioUrlRef = useRef('');
	const [seconds, setSeconds] = useState(0);
	const activeSessionRef = useRef<RecordingSession | null>(null);
	const sessionsRef = useRef(new Set<RecordingSession>());
	const requestedRecordingRef = useRef(false);
	const { sessionRef, clientRef } = useMezon();
	const currentInbox = useCurrentInbox();
	const channelId = currentInbox?.id;
	const recordingChannelRef = useRef(channelId);
	const dispatch = useDispatch();
	const { sendMessage } = useChatSending({
		channelOrDirect: currentInbox as ApiChannelDescription,
		mode: getChannelMode(currentInbox?.type as number)
	});

	const updateAudioUrl = useCallback((blob?: Blob) => {
		if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
		audioUrlRef.current = blob ? URL.createObjectURL(blob) : '';
		setAudioUrl(audioUrlRef.current);
	}, []);

	const completeSession = useCallback(
		(session: RecordingSession) => {
			clearRecordingTimer(session);
			sessionsRef.current.delete(session);
			if (activeSessionRef.current !== session) return;
			activeSessionRef.current = null;
			updateAudioUrl();
			setSeconds(0);
			setIsRecording(false);
			onSendRecord();
		},
		[onSendRecord, updateAudioUrl]
	);

	const startRecording = useCallback(async () => {
		const session: RecordingSession = { cancelled: false, stopping: false, action: 'attach' };
		activeSessionRef.current = session;
		sessionsRef.current.add(session);
		updateAudioUrl();
		setSeconds(0);
		let stream: MediaStream | undefined;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			if (session.cancelled) {
				stream.getTracks().forEach((track) => track.stop());
				return;
			}
			const capture = createAudioRecording(stream);
			session.capture = capture;
			setIsRecording(true);
			session.timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);

			const blob = await capture.result;
			session.stopping = true;
			clearRecordingTimer(session);
			if (session.cancelled || !blob) return;
			if (activeSessionRef.current === session) {
				setIsRecording(false);
				updateAudioUrl(blob);
			}

			const file = blobToFile(blob);
			if (session.action === 'send') {
				const client = clientRef.current;
				const authSession = sessionRef.current;
				if (!client || !authSession) return;
				const attachment = await handleUploadFile(client, authSession, file.name, file, undefined, channelId);
				const duration = capture.getDuration();
				if (!session.cancelled) await sendMessage({}, [], [duration ? { ...attachment, duration } : attachment]);
			} else {
				const duration = capture.getDuration();
				const files = (await processFilesForAttachment([file])).map((attachment) => (duration ? { ...attachment, duration } : attachment));
				if (session.cancelled) {
					files.forEach((attachment) => revokePreSendAttachmentUrls(attachment));
					return;
				}
				dispatch(referencesActions.setAtachmentAfterUpload({ channelId: channelId as string, files }));
			}
		} catch (error) {
			if (!session.cancelled) {
				if (!session.capture) reportMediaAccessError('microphone', error);
				console.error('Unable to record or send audio:', error);
			}
			stream?.getTracks().forEach((track) => track.stop());
		} finally {
			completeSession(session);
		}
	}, [channelId, clientRef, sessionRef, dispatch, sendMessage, completeSession, updateAudioUrl]);

	const finishRecording = useCallback(
		(action: RecordingSession['action']) => {
			const session = activeSessionRef.current;
			if (!session || session.stopping) return;
			session.stopping = true;
			session.action = action;
			clearRecordingTimer(session);
			setIsRecording(false);
			if (session.capture) {
				session.capture.stop();
			} else {
				// Releasing the button before microphone permission resolves must not start a recording later.
				cancelSession(session);
				completeSession(session);
			}
		},
		[completeSession]
	);
	const stopRecording = useCallback(() => finishRecording('attach'), [finishRecording]);
	const sendRecording = useCallback(() => finishRecording('send'), [finishRecording]);
	const resetRecording = useCallback(() => {
		const session = activeSessionRef.current;
		if (!session) return;
		cancelSession(session);
		completeSession(session);
	}, [completeSession]);

	useEffect(() => {
		const sessions = sessionsRef.current;
		updateAudioUrl();
		setIsRecording(false);
		setSeconds(0);
		return () => {
			activeSessionRef.current = null;
			requestedRecordingRef.current = false;
			sessions.forEach(cancelSession);
			sessions.clear();
			if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
			audioUrlRef.current = '';
		};
	}, [channelId, updateAudioUrl]);

	useEffect(() => {
		if (recordingChannelRef.current !== channelId) {
			recordingChannelRef.current = channelId;
			requestedRecordingRef.current = outerRecording;
			if (outerRecording) onSendRecord();
			return;
		}
		if (requestedRecordingRef.current === outerRecording) return;
		requestedRecordingRef.current = outerRecording;
		if (outerRecording) void startRecording();
		else stopRecording();
	}, [channelId, onSendRecord, outerRecording, startRecording, stopRecording]);

	return (
		<div className="hidden">
			<AudioRecorderUI
				isRecording={isRecording}
				seconds={seconds}
				audioUrl={audioUrl}
				onStopRecording={stopRecording}
				onSendRecording={sendRecording}
				onResetRecording={resetRecording}
			/>
		</div>
	);
});

export default AudioRecorderControl;
