import { MezonIcon, MzIcons32 } from '@mezon/ui';
import type { ApiMediaExtendedPreview, ApiPhoto, IMediaDimensions, ObserveFn } from '@mezon/utils';
import {
	EMimeTypes,
	MIN_MEDIA_HEIGHT,
	SHOW_POSITION,
	buildClassName,
	calculateMediaDimensions,
	createImgproxyUrl,
	useIsIntersecting
} from '@mezon/utils';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMessageContextMenu } from '../ContextMenu';
import { AttachmentSendingIndicator } from './AttachmentSendingIndicator';

let lastSentUrl: string | null = null;

/**
 * In the layout flow on purpose. A locally picked file usually has no measured
 * width, and the wrapper is `width: auto` — so with every child positioned
 * absolutely the box collapses to zero and the row renders as nothing at all.
 * This one is what gives it a size while there is no image to show.
 */
function ImageAttachmentSkeleton({ width, height }: { width: number; height: number }) {
	return <div style={{ width, height }} className="max-w-full rounded-md bg-bgLightSecondary dark:bg-bgSecondary" />;
}

export type OwnProps<T> = {
	id?: string;
	photo: ApiPhoto | ApiMediaExtendedPreview;
	isInWebPage?: boolean;
	messageText?: string;
	isOwn?: boolean;
	observeIntersection?: ObserveFn;
	noAvatars?: boolean;
	canAutoLoad?: boolean;
	isInSelectMode?: boolean;
	isSelected?: boolean;
	uploadProgress?: number;
	forcedWidth?: number;
	size?: 'inline' | 'pictogram';
	shouldAffectAppendix?: boolean;
	dimensions?: IMediaDimensions & { isSmall?: boolean };
	asForwarded?: boolean;
	nonInteractive?: boolean;
	isDownloading?: boolean;
	isProtected?: boolean;
	className?: string;
	clickArg?: T;
	onClick?: (url?: string, attachmentId?: string) => void;
	onContextMenu?: (event: React.MouseEvent<HTMLImageElement>) => void;
	onCancelUpload?: (arg: T) => void;
	isInSearchMessage?: boolean;
	isSending?: boolean;
	isPresignPending?: boolean;
	/** Object url for the file being uploaded; shown until the CDN copy exists. */
	localSource?: string;
	loadWhenUnpending?: boolean;
	isMobile?: boolean;
	/** The CDN signature has not arrived yet: the photo stays behind its skeleton instead of loading unsigned. */
	isAwaitingSignature?: boolean;
};
const Photo = <T,>({
	id,
	photo,
	messageText,
	isOwn,
	observeIntersection,
	noAvatars,
	canAutoLoad = true,
	isInSelectMode,
	isSelected,
	uploadProgress,
	forcedWidth,
	size = 'inline',
	dimensions,
	asForwarded,
	nonInteractive,
	shouldAffectAppendix,
	isDownloading,
	isProtected,
	isInWebPage,
	clickArg,
	className,
	onClick,
	onContextMenu,
	isInSearchMessage,
	isSending,
	isPresignPending = false,
	localSource,
	loadWhenUnpending = false,
	isMobile,
	isAwaitingSignature = false
}: OwnProps<T>) => {
	const ref = useRef<HTMLDivElement>(null);

	const isIntersecting = useIsIntersecting(ref, observeIntersection);
	const photoIdentity = id ?? photo?.url?.split('?')[0];
	const trackedIdentityRef = useRef(photoIdentity);
	const sawPresignPendingRef = useRef(isPresignPending);
	const hasEnteredViewportRef = useRef(isIntersecting);

	if (trackedIdentityRef.current !== photoIdentity) {
		trackedIdentityRef.current = photoIdentity;
		sawPresignPendingRef.current = isPresignPending;
		hasEnteredViewportRef.current = isIntersecting;
	} else {
		if (isPresignPending) {
			sawPresignPendingRef.current = true;
		}
		if (isIntersecting) {
			hasEnteredViewportRef.current = true;
		}
	}

	const hasUnpended = sawPresignPendingRef.current && !isPresignPending;
	const hasEnteredViewport = isIntersecting || hasEnteredViewportRef.current;

	const isRecentlySent = !!(photo?.url && photo.url === lastSentUrl);
	const isUploading = isSending || isPresignPending;
	// The sender already holds the bytes, so their row never asks the proxy for a
	// rendition of them. That request is the one thing that can go wrong at the
	// worst moment: it lands seconds after the object is written, and a proxy
	// timeout there is cached as a failure for a week — for everyone, triggered by
	// the one person who did not need the request at all.
	//
	// The cost is that this row holds the file in memory until the message leaves
	// the store, and that a broken object stays invisible to its sender until they
	// reload. A reload has no blob and takes the ordinary path.
	const [localFailed, setLocalFailed] = useState(false);
	const showLocalPreview = !!localSource && !localFailed;
	const onLocalPreviewError = useCallback(() => setLocalFailed(true), []);

	const shouldLoad =
		canAutoLoad &&
		!isPresignPending &&
		!isAwaitingSignature &&
		!showLocalPreview &&
		(isSending || hasEnteredViewport || isRecentlySent || (loadWhenUnpending && hasUnpended));

	if (isSending && photo?.url) {
		lastSentUrl = photo.url;
	}

	const isSticker = (photo as ApiPhoto & { filetype?: string })?.filetype === EMimeTypes.sticker;
	const maxStickerWidth = isInSearchMessage ? 120 : 200;
	const maxStickerHeight = isInSearchMessage ? 120 : 220;

	const { width: realWidth, height: realHeight } = photo;
	const hasZeroDimension = !realWidth || !realHeight;

	const { width, height, isSmall } = isSticker
		? { width: maxStickerWidth, height: maxStickerHeight, isSmall: false }
		: hasZeroDimension
			? { width: 0, height: 150, isSmall: false }
			: dimensions ||
				calculateMediaDimensions({
					media: photo,
					isOwn,
					asForwarded,
					noAvatars,
					isMobile,
					messageText,
					isInWebPage
				});

	const resizeType = (() => {
		if (isSticker) {
			return 'fit';
		}

		if (hasZeroDimension || !width || !height) {
			return 'fill';
		}

		if (!realWidth || !realHeight) {
			return 'fill';
		}

		if (realWidth < width || realHeight < height) {
			return 'fill-down';
		}

		return 'fill';
	})();

	const isNonInteractive = nonInteractive || isPresignPending;

	const componentClassName = isSticker
		? buildClassName('media-inner sticker-media', !isNonInteractive && 'interactive', className)
		: buildClassName(
				'media-inner',
				!isNonInteractive && 'interactive',
				isSmall && 'small-image',
				(width === height || size === 'pictogram') && 'square-image',
				height < MIN_MEDIA_HEIGHT && 'fix-min-height',
				className
			);
	const displayWidth = isSticker ? maxStickerWidth : forcedWidth || width || 150;

	const style = isSticker
		? {
				maxWidth: `${maxStickerWidth}px`,
				maxHeight: `${maxStickerHeight}px`,
				width: 'fit-content',
				height: 'fit-content'
			}
		: size === 'inline' && isInSearchMessage && !dimensions && !hasZeroDimension
			? { width: '100%', maxWidth: `${displayWidth}px`, aspectRatio: `${width} / ${height}`, overflow: 'hidden' as const }
			: size === 'inline'
				? {
						height: height ? `${height}px` : 150,
						width: dimensions ? `${dimensions.width}px` : isInSearchMessage ? '' : `${displayWidth}px`,
						...(dimensions && {
							position: 'absolute' as const,
							left: `${dimensions.x}px`,
							top: `${dimensions.y}px`
						})
					}
				: undefined;

	const displayHeight = isSticker ? maxStickerHeight : height || 150;

	const isGif = useMemo(() => {
		return photo?.url?.endsWith('.gif') || photo?.url?.includes('.gif');
	}, [photo?.url]);

	const thumbnailDataUri = photo.thumbnail?.dataUri;
	const hasThumbnail = !!thumbnailDataUri;
	// `isPresignPending` alone leaves the upload-first paths open: an anonymous
	// send is never presign-pending, only sending, and the row already carries the
	// CDN url of an object that has not been written yet. Opening the viewer on it
	// asks the image proxy for that object and pins the failure in its cache for a
	// week. The desktop row gates on the same set of states.
	const canOpenViewer = !isUploading;

	// The proxied copy is absolutely positioned, so between "start loading" and
	// "decoded" there is nothing in the layout at all and the row goes blank for
	// the length of a network round trip. Hold the placeholder until something is
	// genuinely on screen — the local copy, the thumbnail, or the image itself.
	const [imagePainted, setImagePainted] = useState(false);
	const onImageSettled = useCallback(() => setImagePainted(true), []);
	useEffect(() => {
		setImagePainted(false);
	}, [photo?.url]);

	const somethingIsPainted = showLocalPreview || (isPresignPending && hasThumbnail) || (shouldLoad && imagePainted);

	return (
		<div
			id={id}
			ref={ref}
			className={`relative max-w-full ${componentClassName}`}
			style={style}
			onClick={() => {
				if (!canOpenViewer) return;
				if ((photo as ApiPhoto & { filetype?: string })?.filetype === EMimeTypes.sticker) return;
				onClick?.(photo?.url, id);
			}}
		>
			{shouldLoad && (
				<PhotoImage
					url={photo?.url ?? ''}
					width={width}
					height={height}
					resizeType={resizeType}
					displayWidth={displayWidth}
					displayHeight={displayHeight}
					isGif={isGif}
					isProtected={isProtected}
					onContextMenu={onContextMenu}
					isInSearchMessage={isInSearchMessage}
					onSettled={onImageSettled}
					isSticker={isSticker}
					imagePainted={imagePainted}
				/>
			)}
			{/* The sender's own copy, straight off disk: the CDN object is not there
			    yet, and requesting it early is what pins a 404 in the image proxy's
			    cache. In the layout flow, so it is also what gives the row a size. */}
			{showLocalPreview && (
				<img
					src={localSource}
					alt=""
					className="max-w-full max-h-full w-full h-full block object-cover absolute bottom-0 left-0 z-[1] rounded overflow-hidden"
					style={{ maxHeight: displayHeight, width: width || undefined }}
					onError={onLocalPreviewError}
				/>
			)}
			{isPresignPending && hasThumbnail && (
				<img
					src={thumbnailDataUri}
					alt=""
					className="max-w-full max-h-full w-full h-full block object-cover absolute bottom-0 left-0 z-[1] rounded overflow-hidden"
					style={{ width: displayWidth, height: displayHeight }}
				/>
			)}
			{!somethingIsPainted && <ImageAttachmentSkeleton width={isSticker ? 140 : displayWidth} height={isSticker ? 140 : displayHeight} />}
			{isUploading && <AttachmentSendingIndicator showLabel boxWidth={displayWidth} boxHeight={displayHeight} />}
			{isProtected && <span className="protector" />}
		</div>
	);
};

type PhotoImageProps = {
	url: string;
	width: number;
	height: number;
	resizeType: string;
	displayWidth: number;
	displayHeight?: number;
	isGif?: boolean | string | null;
	isProtected?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLImageElement>) => void;
	isInSearchMessage?: boolean;
	/** Fires once the CDN copy is painted, or has failed for good. */
	onSettled?: () => void;
	isSticker?: boolean;
	imagePainted?: boolean;
};

const PhotoImage = React.memo(
	({
		url,
		width,
		height,
		resizeType,
		displayWidth,
		displayHeight,
		isGif,
		isProtected,
		onContextMenu,
		isInSearchMessage,
		onSettled,
		isSticker,
		imagePainted
	}: PhotoImageProps) => {
		const { setImageURL, setPositionShow } = useMessageContextMenu();
		const [hasError, setHasError] = useState(false);
		const [aspectType, setAspectType] = useState<'square' | 'tall' | 'wide'>('square');

		useEffect(() => {
			setAspectType('square');
			setHasError(false);
		}, [url]);

		const imgSrc = useMemo(() => {
			return createImgproxyUrl(url, { width, height, resizeType });
		}, [url, width, height, resizeType]);

		const handleContextMenu = useCallback(
			(e: React.MouseEvent<HTMLImageElement>) => {
				setImageURL(url);
				setPositionShow(SHOW_POSITION.NONE);
				onContextMenu?.(e);
			},
			[url, setImageURL, setPositionShow, onContextMenu]
		);

		const handleError = useCallback(() => {
			setHasError(true);
			onSettled?.();
		}, [onSettled]);

		const handleLoad = useCallback(
			(e: React.SyntheticEvent<HTMLImageElement>) => {
				if (isSticker) {
					const { naturalWidth, naturalHeight } = e.currentTarget;
					if (naturalWidth && naturalHeight) {
						const ratio = naturalHeight / naturalWidth;
						if (ratio > 1.15) {
							setAspectType('tall');
						} else if (ratio < 0.85) {
							setAspectType('wide');
						} else {
							setAspectType('square');
						}
					}
				}
				onSettled?.();
			},
			[isSticker, onSettled]
		);

		if (hasError) {
			return (
				<div
					className={`flex items-center justify-center rounded overflow-hidden bg-bgSecondary ${
						isSticker ? 'w-[120px] h-[120px]' : 'max-w-full max-h-full w-full h-full absolute bottom-0 left-0 z-[1]'
					}`}
					style={isSticker ? undefined : { width: displayWidth, height: height || 150 }}
				>
					<MezonIcon icon={MzIcons32.mzImage} className="text-gray-400 dark:text-gray-500" />
				</div>
			);
		}

		if (isSticker) {
			const standardStickerSize = isInSearchMessage ? 100 : 150;
			const maxLongHeight = isInSearchMessage ? 120 : 220;
			const maxLongWidth = isInSearchMessage ? 120 : 200;

			const stickerMaxWidth = aspectType === 'wide' ? maxLongWidth : standardStickerSize;
			const stickerMaxHeight = aspectType === 'tall' ? maxLongHeight : standardStickerSize;

			return (
				<img
					onContextMenu={handleContextMenu}
					src={imgSrc}
					loading="lazy"
					className={`max-w-full max-h-full w-auto h-auto object-contain rounded select-none cursor-pointer transition-opacity duration-150 ${
						imagePainted ? 'block opacity-100' : 'opacity-0 absolute top-0 left-0 pointer-events-none'
					}`}
					style={{
						maxWidth: `${stickerMaxWidth}px`,
						maxHeight: `${stickerMaxHeight}px`
					}}
					alt=""
					draggable={!isProtected}
					onError={handleError}
					onLoad={handleLoad}
				/>
			);
		}

		return (
			<img
				onContextMenu={handleContextMenu}
				src={imgSrc}
				loading="lazy"
				className={`max-w-full max-h-full w-full h-full block ${isGif || isInSearchMessage ? 'object-contain' : 'object-cover'} absolute bottom-0 left-0 z-[1] rounded overflow-hidden cursor-pointer`}
				alt=""
				style={{ width: displayWidth }}
				draggable={!isProtected}
				onError={handleError}
				onLoad={handleLoad}
			/>
		);
	}
);

export default Photo;
