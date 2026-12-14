import { getPreferredOutputDeviceId, sinkIdForHtmlMediaElement } from '@mezon/utils';
import type { VoiceJoinWaitingEvent } from 'mezon-js';

type AudioWithSink = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

const VOICE_JOIN_REQUEST_SOUND_URL = '/assets/audio/noti-linux.mp3';
const VOICE_JOIN_REQUEST_SOUND_VOLUME = 0.5;
const VOICE_JOIN_WAITING_ACTION_REMOVED = 1;

export function shouldRingForVoiceJoinRequest(
	event: Pick<VoiceJoinWaitingEvent, 'channel_id' | 'action'>,
	isJoined: boolean,
	joinedChannelId: string | undefined
): boolean {
	return isJoined && !!joinedChannelId && event.action !== VOICE_JOIN_WAITING_ACTION_REMOVED && String(event.channel_id) === joinedChannelId;
}

export function playVoiceJoinRequestSound() {
	const audio: AudioWithSink = new Audio(VOICE_JOIN_REQUEST_SOUND_URL);
	audio.volume = VOICE_JOIN_REQUEST_SOUND_VOLUME;

	const cleanup = () => {
		audio.removeEventListener('ended', cleanup);
		audio.removeEventListener('error', cleanup);
		audio.src = '';
	};

	audio.addEventListener('ended', cleanup);
	audio.addEventListener('error', cleanup);

	const play = () =>
		audio.play().catch((error) => {
			console.error('Failed to play voice join request sound:', error);
			cleanup();
		});

	const sinkId = sinkIdForHtmlMediaElement(getPreferredOutputDeviceId());
	if (sinkId && typeof audio.setSinkId === 'function') {
		audio
			.setSinkId(sinkId)
			.catch((error) => console.warn('Failed to route voice join request sound to the selected speaker:', error))
			.finally(play);
		return;
	}
	play();
}
