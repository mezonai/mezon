import { useSyncExternalStore } from 'react';
import { getStreamVideo } from './StreamVideoSlot';

const PIP_STATE_EVENTS = ['enterpictureinpicture', 'leavepictureinpicture', 'loadedmetadata', 'resize', 'emptied'] as const;

const subscribe = (onChange: () => void) => {
	const video = getStreamVideo();
	PIP_STATE_EVENTS.forEach((type) => video.addEventListener(type, onChange));
	return () => PIP_STATE_EVENTS.forEach((type) => video.removeEventListener(type, onChange));
};

export const isStreamPipOpen = () => document.pictureInPictureElement === getStreamVideo();

const hasPicture = () => getStreamVideo().videoWidth > 0;

export const isStreamPipSupported = () => document.pictureInPictureEnabled === true;

export const useStreamPipOpen = () => useSyncExternalStore(subscribe, isStreamPipOpen);

export const useStreamHasPicture = () => useSyncExternalStore(subscribe, hasPicture);

export const resumeStreamVideo = () => {
	void getStreamVideo()
		.play()
		.catch(() => undefined);
};

let pausedFromPip = false;

export const isPausedFromPip = () => pausedFromPip;

const pauseFromPip = () => {
	const video = getStreamVideo();
	pausedFromPip = true;
	video.addEventListener(
		'play',
		() => {
			pausedFromPip = false;
		},
		{ once: true }
	);
	video.pause();
};

export const showPipPlayPause = () => {
	navigator.mediaSession?.setActionHandler('play', resumeStreamVideo);
	navigator.mediaSession?.setActionHandler('pause', pauseFromPip);
};

export const hidePipPlayPause = () => {
	navigator.mediaSession?.setActionHandler('play', null);
	navigator.mediaSession?.setActionHandler('pause', null);
};

export const closeStreamPip = async () => {
	if (isStreamPipOpen()) await document.exitPictureInPicture();
};

export const toggleStreamPip = async () => {
	if (isStreamPipOpen()) {
		await document.exitPictureInPicture();
		return;
	}
	await getStreamVideo().requestPictureInPicture();
	if (document.fullscreenElement) await document.exitFullscreen();
};
