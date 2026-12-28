import type { AudioTrack } from '@mezon/store';
import { useEffect } from 'react';
import { isStreamPipOpen } from '../StreamPlayer/streamPip';
import { getAudioElement, getAudioPosition, playAudioTrack, seekAudioTrack } from './audioPlayer';

type AudioPanel = {
	track: AudioTrack;
	title: string;
	artist?: string;
	duration?: number;
	playing: boolean;
	shown: boolean;
};

const SEEK_STEP_SECONDS = 10;
const ACTIONS = ['play', 'pause', 'seekto', 'seekbackward', 'seekforward'] as const;
const POSITION_EVENTS = ['playing', 'pause', 'seeked', 'durationchange'] as const;

const release = () => {
	const session = navigator.mediaSession;
	session.metadata = null;
	session.playbackState = 'none';
	session.setPositionState?.();
	if (!isStreamPipOpen()) ACTIONS.forEach((action) => session.setActionHandler(action, null));
};

export function useAudioMediaSession({ track, title, artist, duration, playing, shown }: AudioPanel) {
	const { cover } = track;
	const active = shown && 'mediaSession' in navigator;

	useEffect(() => (active ? release : undefined), [active]);

	useEffect(() => {
		if (!active) return;
		navigator.mediaSession.metadata = new MediaMetadata({ title, artist, artwork: cover ? [{ src: cover }] : [] });
	}, [active, title, artist, cover]);

	useEffect(() => {
		if (!active) return;
		const session = navigator.mediaSession;
		session.playbackState = playing ? 'playing' : 'paused';
		const takeButtons = () => {
			if (isStreamPipOpen()) return;
			session.setActionHandler('play', () => playAudioTrack(track, track.url));
			session.setActionHandler('pause', () => getAudioElement().pause());
			session.setActionHandler('seekto', ({ seekTime }) => seekAudioTrack(track.id, seekTime ?? 0));
			session.setActionHandler('seekbackward', ({ seekOffset }) =>
				seekAudioTrack(track.id, getAudioPosition() - (seekOffset || SEEK_STEP_SECONDS))
			);
			session.setActionHandler('seekforward', ({ seekOffset }) =>
				seekAudioTrack(track.id, getAudioPosition() + (seekOffset || SEEK_STEP_SECONDS))
			);
		};
		takeButtons();
		document.addEventListener('leavepictureinpicture', takeButtons);
		return () => document.removeEventListener('leavepictureinpicture', takeButtons);
	}, [active, playing, track]);

	useEffect(() => {
		if (!active) return;
		const element = getAudioElement();
		const report = () => {
			const length = Number.isFinite(element.duration) ? element.duration : duration;
			if (!length) return;
			navigator.mediaSession.setPositionState?.({
				duration: length,
				playbackRate: element.playbackRate,
				position: Math.min(getAudioPosition(), length)
			});
		};
		report();
		POSITION_EVENTS.forEach((type) => element.addEventListener(type, report));
		return () => POSITION_EVENTS.forEach((type) => element.removeEventListener(type, report));
	}, [active, duration, track.id]);
}
