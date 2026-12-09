import { selectAttachmentUploadProgress, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import {
	calculateMediaDimensions,
	createImgproxyUrl,
	fetchDownloadBlob,
	getPresignKeyFromAttachmentUrl,
	useIsIntersecting,
	type ObserveFn,
	type PreSendMediaAttachment
} from '@mezon/utils';

import type { ApiMessageAttachment } from 'mezon-js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AttachmentSendingIndicator } from './AttachmentSendingIndicator';
import { useIngestPlaylistReady, useVideoSource } from './useVideoSource';
export type MessageImage = {
	readonly attachmentData: ApiMessageAttachment;
	isMobile?: boolean;
	isPreview?: boolean;
	isSending?: boolean;
	isPresignPending?: boolean;
	isIngest?: boolean;
	isCdnSignaturePending?: boolean;
	observeIntersection?: ObserveFn;
};
export const DEFAULT_HEIGHT_VIDEO_SHOW = 150;

function useVideoMediaDimensions(attachmentData: ApiMessageAttachment, isMobile: boolean, isPreview: boolean) {
	const { width: realWidth, height: realHeight } = attachmentData;
	const hasZeroDimension = !realWidth || !realHeight;
	const { width, height } = hasZeroDimension
		? { width: (150 * 16) / 9, height: 150 }
		: calculateMediaDimensions({
				media: {
					mediaType: 'video',
					width: realWidth,
					height: realHeight
				},
				isMobile
			});
	const mediaBoxStyle = isPreview
		? { width: '100%', height: '100%' }
		: { width: '100%', maxWidth: `${width}px`, aspectRatio: `${width} / ${height}` };
	const mediaStyle: React.CSSProperties = { width, maxWidth: '100%', aspectRatio: `${width} / ${height}` };

	return { width, height, mediaBoxStyle, mediaStyle };
}

function useDownloadVideo(url?: string, filename?: string) {
	const abortRef = useRef<AbortController | null>(null);
	const [isDownloading, setIsDownloading] = useState(false);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
			abortRef.current = null;
		};
	}, []);

	const download = useCallback(async () => {
		if (!url || abortRef.current) return;

		const controller = new AbortController();
		abortRef.current = controller;
		setIsDownloading(true);

		try {
			const blob = await fetchDownloadBlob(url, controller.signal, { mode: 'cors' });
			if (!blob) return;
			if (controller.signal.aborted) return;
			const blobUrl = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = blobUrl;
			a.download = filename || 'video';
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(blobUrl);
		} catch {
			/* aborted or network error */
		} finally {
			if (abortRef.current === controller) abortRef.current = null;
			setIsDownloading(false);
		}
	}, [url, filename]);

	return { download, isDownloading };
}

function DownloadSpinner({ className }: { className: string }) {
	return <span className={`inline-block border-2 border-current border-t-transparent rounded-full animate-spin ${className}`} />;
}

function usePlayOnActivation(videoRef: React.RefObject<HTMLVideoElement | null>, shouldPlay: boolean) {
	const pendingPlayRef = useRef(false);

	const requestPlay = useCallback(() => {
		pendingPlayRef.current = true;
	}, []);

	const tryPlay = useCallback(() => {
		const video = videoRef.current;
		if (!video || !pendingPlayRef.current || !shouldPlay) return;

		void video
			.play()
			.then(() => {
				pendingPlayRef.current = false;
			})
			.catch(() => {
				pendingPlayRef.current = false;
			});
	}, [shouldPlay, videoRef]);

	useEffect(() => {
		if (shouldPlay) {
			tryPlay();
		}
	}, [shouldPlay, tryPlay]);

	return { requestPlay, tryPlay };
}

function useVideoCleanup(videoRef: React.RefObject<HTMLVideoElement | null>, isActive: boolean) {
	const prevActiveRef = useRef(isActive);

	useEffect(() => {
		if (prevActiveRef.current && !isActive && videoRef.current) {
			const video = videoRef.current;
			video.pause();
			video.removeAttribute('src');
			video.load();
		}
		prevActiveRef.current = isActive;
	}, [isActive, videoRef]);

	useEffect(() => {
		const video = videoRef.current;
		return () => {
			if (video) {
				video.pause();
				video.removeAttribute('src');
				video.load();
			}
		};
	}, [videoRef]);
}

function VideoSkeleton({ style }: { style: React.CSSProperties }) {
	return (
		<div className="flex items-center justify-center bg-bgLightSecondary dark:bg-bgSecondary rounded-lg" style={style}>
			<div className="w-8 h-8 border-2 border-textSecondary800 dark:border-textSecondary border-t-transparent rounded-full animate-spin" />
		</div>
	);
}

function VideoPoster({
	thumbnailUrl,
	onThumbnailError,
	style,
	onPlay,
	disablePlay = false,
	isSending = false,
	uploadLabel,
	boxWidth,
	boxHeight
}: {
	thumbnailUrl?: string;
	onThumbnailError: () => void;
	style: React.CSSProperties;
	onPlay: () => void;
	disablePlay?: boolean;
	isSending?: boolean;
	uploadLabel?: string;
	boxWidth?: number;
	boxHeight?: number;
}) {
	return (
		<div
			className={`mz-hover relative overflow-hidden rounded-lg bg-bgLightSecondary dark:bg-bgSecondary flex items-center justify-center ${
				disablePlay ? 'cursor-default' : 'cursor-pointer'
			}`}
			style={style}
			onClick={disablePlay ? undefined : onPlay}
		>
			{thumbnailUrl && <img src={thumbnailUrl} onError={onThumbnailError} alt="" className="w-full h-full object-cover" loading="lazy" />}
			{isSending ? (
				<AttachmentSendingIndicator showLabel label={uploadLabel} boxWidth={boxWidth} boxHeight={boxHeight} />
			) : (
				<div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-30 group">
					<div className="flex items-center justify-center w-12 h-12 rounded-full bg-black bg-opacity-50 transition-transform duration-150 group-hover:scale-110">
						<MezonIcon icon={MzIcons20.mzPlay} className="text-white" />
					</div>
					{uploadLabel && (
						<span
							className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black bg-opacity-50 text-xs text-white"
							role="status"
							aria-live="polite"
						>
							{uploadLabel}
						</span>
					)}
				</div>
			)}
		</div>
	);
}

function resolveVideoThumbnailUrl(attachmentData: ApiMessageAttachment, width: number, height: number): string | undefined {
	const thumb = attachmentData.thumbnail;
	if (!thumb) return undefined;
	if (thumb.startsWith('blob:')) return thumb;
	return createImgproxyUrl(thumb, { width: Math.round(width), height: Math.round(height), resizeType: 'fit' });
}

function DefaultVideo({
	attachmentData,
	isMobile = false,
	isPreview = false,
	isSending = false,
	isPresignPending = false,
	isIngest = false,
	isCdnSignaturePending = false,
	observeIntersection
}: MessageImage) {
	const { t } = useTranslation('media');
	const containerRef = useRef<HTMLDivElement>(null);
	const isIntersecting = useIsIntersecting(containerRef, observeIntersection);
	const [activated, setActivated] = useState(false);
	const isPlayableWhileUploading = useIngestPlaylistReady(attachmentData.url, isIngest && isPresignPending && !isSending && isIntersecting);
	const isUploading = isSending || (isPresignPending && !isPlayableWhileUploading);
	const uploadProgress = useAppSelector((state) => selectAttachmentUploadProgress(state, getPresignKeyFromAttachmentUrl(attachmentData.url)));
	const uploadLabel =
		uploadProgress === undefined
			? t('attachment.uploading')
			: uploadProgress < 1
				? `${t('attachment.uploading')} ${Math.floor(uploadProgress * 100)}%`
				: t('attachment.finishing');
	const { width, height, mediaStyle } = useVideoMediaDimensions(attachmentData, isMobile, isPreview);
	const { download: handleDownloadVideo, isDownloading } = useDownloadVideo(attachmentData.url, attachmentData.filename);
	const localSource = (attachmentData as PreSendMediaAttachment).local_source;
	const [failedLocalSource, setFailedLocalSource] = useState<string>();
	const hasLocalPoster = Boolean(localSource && localSource !== failedLocalSource);
	const thumbnailUrl = hasLocalPoster
		? localSource
		: isPresignPending && !isIngest
			? undefined
			: resolveVideoThumbnailUrl(attachmentData, width, height);
	const handleThumbnailError = useCallback(() => {
		if (hasLocalPoster) setFailedLocalSource(localSource);
	}, [hasLocalPoster, localSource]);

	const videoRef = useRef<HTMLVideoElement>(null);
	const isVideoActive = activated && isIntersecting && !isUploading;

	// Scrolling away already stops the video and drops its source, so bring the poster back with it: coming into view
	// again must not reload a video nobody pressed play on, which for an HLS stream means two whole segments.
	useEffect(() => {
		if (!isIntersecting) setActivated(false);
	}, [isIntersecting]);

	const { requestPlay, tryPlay } = usePlayOnActivation(videoRef, isVideoActive);
	const { failed, handleError } = useVideoSource(videoRef, attachmentData.url, isVideoActive, { ingest: isIngest });

	useVideoCleanup(videoRef, isVideoActive);

	const handlePlay = useCallback(() => {
		if (isUploading) return;
		requestPlay();
		setActivated(true);
	}, [isUploading, requestPlay]);

	const showMedia = isUploading || isIntersecting || hasLocalPoster;

	return (
		<div ref={containerRef} className="relative overflow-hidden group rounded-lg max-w-full">
			{!showMedia && <VideoSkeleton style={mediaStyle} />}

			{showMedia && !activated && (
				<VideoPoster
					thumbnailUrl={thumbnailUrl}
					onThumbnailError={handleThumbnailError}
					style={mediaStyle}
					onPlay={handlePlay}
					disablePlay={isUploading}
					isSending={isUploading}
					uploadLabel={isSending || isPresignPending ? uploadLabel : undefined}
					boxWidth={width}
					boxHeight={height}
				/>
			)}

			{isVideoActive && (
				<>
					<video
						controls
						autoPlay={false}
						style={mediaStyle}
						ref={videoRef}
						onCanPlay={tryPlay}
						onError={handleError}
						className="object-contain"
						preload="auto"
						playsInline
					>
						{t('video.error.browserNotSupported')}
					</video>

					{failed && (
						<div className="absolute inset-0 flex flex-col items-center justify-center gap-2 z-20 p-2 rounded-lg text-center text-sm bg-bgLightSecondary dark:bg-bgSecondary text-textSecondary800 dark:text-textSecondary">
							<span>{t('video.error.cannotPlay')}</span>
							<button
								className="inline-flex items-center gap-2 underline hover:text-black dark:hover:text-white"
								onClick={handleDownloadVideo}
								disabled={isDownloading}
							>
								{isDownloading && <DownloadSpinner className="w-3.5 h-3.5" />}
								{t('video.error.downloadButton')}
							</button>
						</div>
					)}
				</>
			)}

			{showMedia && !isSending && !isPresignPending && !isCdnSignaturePending && (
				<div
					className={`${isDownloading ? 'flex cursor-default' : 'group-hover:flex hidden cursor-pointer'} top-2 right-1 absolute bg-bgSurface rounded-md w-6 h-6  items-center justify-center z-30`}
					onClick={handleDownloadVideo}
				>
					{isDownloading ? (
						<DownloadSpinner className="w-3.5 h-3.5 dark:text-[#AEAEAE] text-[#535353]" />
					) : (
						<MezonIcon icon={MzIcons20.mzDownload} />
					)}
				</div>
			)}
		</div>
	);
}

function MessageVideo(props: MessageImage) {
	return <DefaultVideo {...props} />;
}

export default MessageVideo;
