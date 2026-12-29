import { useAppNavigation } from '@mezon/core';
import { categoriesActions, selectCurrentStreamInfo, selectIsJoin, useAppDispatch } from '@mezon/store';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { isDocumentPipOpen } from '../MezonSfuVoiceChannel/PictureInPicture/documentPip';
import { getStreamVideo } from './StreamVideoSlot';
import { closeStreamPip, hidePipPlayPause, isPausedFromPip, isStreamPipOpen, resumeStreamVideo, showPipPlayPause } from './streamPip';

const PIP_CLOSE_SETTLE_MS = 200;

const isReplacedByAnotherPip = () => Boolean(document.pictureInPictureElement) || isDocumentPipOpen();

export function StreamPipSession() {
	const dispatch = useAppDispatch();
	const { toChannelPage, navigate } = useAppNavigation();
	const isJoin = useSelector(selectIsJoin);
	const streamInfo = useSelector(selectCurrentStreamInfo);
	const streamId = isJoin ? streamInfo?.streamId : undefined;
	const clanId = streamInfo?.clanId;
	const parentId = streamInfo?.parentId;

	useEffect(() => {
		if (streamId) return;
		closeStreamPip().catch((cause) => console.warn('Stream picture-in-picture did not close:', cause));
	}, [streamId]);

	useEffect(() => {
		if (!streamId || !clanId) return;
		const video = getStreamVideo();
		let settleTimer: ReturnType<typeof setTimeout> | undefined;

		const returnToStream = () => {
			const channelUrl = toChannelPage(streamId, clanId);
			if (window.location.pathname === channelUrl) return;
			dispatch(categoriesActions.setCtrlKFocusChannel({ id: streamId, parentId: parentId ?? '' }));
			navigate(channelUrl);
		};

		const handlePipClosed = () => {
			hidePipPlayPause();
			clearTimeout(settleTimer);
			settleTimer = setTimeout(() => {
				const dismissed = video.paused && !isPausedFromPip();
				if (video.paused) resumeStreamVideo();
				if (!dismissed && !isReplacedByAnotherPip()) returnToStream();
			}, PIP_CLOSE_SETTLE_MS);
		};

		if (isStreamPipOpen()) showPipPlayPause();
		video.addEventListener('enterpictureinpicture', showPipPlayPause);
		video.addEventListener('leavepictureinpicture', handlePipClosed);
		return () => {
			clearTimeout(settleTimer);
			hidePipPlayPause();
			video.removeEventListener('enterpictureinpicture', showPipPlayPause);
			video.removeEventListener('leavepictureinpicture', handlePipClosed);
		};
	}, [clanId, dispatch, navigate, parentId, streamId, toChannelPage]);

	return null;
}
