import { useAppParams, useAttachments, useCdnUrlSigner, useEnsureClanMember } from '@mezon/core';
import type { AttachmentEntity } from '@mezon/store';
import {
	appActions,
	attachmentActions,
	getStore,
	messagesActions,
	selectAllListAttachmentByChannel,
	selectAttachment,
	selectAttachmentListChannelId,
	selectAttachmentPaginationByChannel,
	selectChannelById,
	selectCurrentAttachmentShowImage,
	selectCurrentChannelId,
	selectCurrentChannelLabel,
	selectCurrentClanId,
	selectCurrentTopicId,
	selectDirectById,
	selectDmChannelLabelById,
	selectIsShowCanvas,
	selectMemberClanByUserId,
	selectMemberGroupByUserId,
	selectMessageByMessageId,
	selectMessageIdAttachment,
	selectModeAttachment,
	selectModeResponsive,
	selectOpenModalAttachment,
	selectPinMessageByChannelId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import { Icons, MezonIcon, MzIcons16, MzIcons20, MzIcons48 } from '@mezon/ui';
import {
	ETypeLinkMedia,
	ModeResponsive,
	SHOW_POSITION,
	createImgproxyUrl,
	formatDateI18n,
	handleSaveImage,
	hasVideoExtension,
	isAttachmentPresignPendingForMessage,
	normalizeClanId
} from '@mezon/utils';
import type { ApiMessageAttachment } from 'mezon-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useNotificationJump } from '../../../hooks/useNotificationJump';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import type { MessageContextMenuProps } from '../../ContextMenu';
import { useMessageContextMenu } from '../../ContextMenu';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import { useVideoSource } from '../useVideoSource';
import ListAttachment from './listAttachment';
export const MAX_SCALE_IMAGE = 5;
const VIEWER_IMAGE_PROXY_OPTIONS = { width: 1600, height: 1600, resizeType: 'fit', enlarge: false };
const ORIGINAL_IMAGE_PROXY_OPTIONS = { width: 0, height: 0, resizeType: 'force' };

const MessageModalImage = () => {
	const { directId } = useAppParams();
	const [scale, setScale] = useState(1);
	const [rotate, setRotate] = useState(0);
	const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
	const [original, setOriginal] = useState<{ url: string; src: string; failed?: boolean } | null>(null);
	const modalRef = useRef<HTMLDivElement>(null);
	const videoRef = useRef<HTMLVideoElement>(null);

	const [showList, setShowList] = useState(true);
	const currentChannelId = useAppSelector(selectCurrentChannelId);
	const listChannelId = useAppSelector(selectAttachmentListChannelId);
	const currentAttachment = useAppSelector(selectCurrentAttachmentShowImage);
	const currentAttachmentContext = currentAttachment as (AttachmentEntity & { channelId?: string; clanId?: string; topicId?: string }) | null;
	const attachmentChannelId = (listChannelId || currentAttachmentContext?.channelId || directId || currentChannelId) as string;
	const selectedClanId = useAppSelector(selectCurrentClanId);
	const currentClanId = currentAttachmentContext?.clanId || selectedClanId || '';
	const attachments = useAppSelector((state) => selectAllListAttachmentByChannel(state, attachmentChannelId));
	const paginationState = useAppSelector((state) => selectAttachmentPaginationByChannel(state, attachmentChannelId));
	const { setOpenModalAttachment } = useAttachments();
	const openModalAttachment = useAppSelector(selectOpenModalAttachment);
	const attachment = useAppSelector(selectAttachment);
	const urlImg = currentAttachment ? (currentAttachment.url ?? '') : attachment;
	const useOriginalSize = Boolean(urlImg) && zoomedImageUrl === urlImg;
	const [currentIndexAtt, setCurrentIndexAtt] = useState(-1);
	const { showMessageContextMenu, setPositionShow, setImageURL } = useMessageContextMenu();
	const [isPlaying, setIsPlaying] = useState(false);
	const [isMediaLoading, setIsMediaLoading] = useState(true);
	const [showSkeleton, setShowSkeleton] = useState(false);
	const skeletonTimerRef = useRef<NodeJS.Timeout | null>(null);

	const isVideo = useMemo(() => {
		if (
			currentAttachment?.filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) &&
			!currentAttachment?.filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)
		) {
			return true;
		}

		return hasVideoExtension(urlImg);
	}, [currentAttachment?.filetype, urlImg]);

	const mode = useAppSelector(selectModeAttachment);
	const messageId = useAppSelector(selectMessageIdAttachment);
	const isShowCanvas = useAppSelector(selectIsShowCanvas);
	const channelIdForAttachments = attachmentChannelId;
	const fallbackChannelId = (directId || currentChannelId) as string;
	const currentTopicId = useAppSelector(selectCurrentTopicId);
	const attachmentChannelIdForJump =
		(currentAttachment as (AttachmentEntity & ApiMessageAttachment) | null)?.channel_id || currentAttachmentContext?.channelId;
	const inboxTopicId = currentAttachmentContext?.topicId;
	const topicContextId = currentTopicId && channelIdForAttachments === currentTopicId ? currentTopicId : undefined;
	const sourceMessageId = useAppSelector((state) => {
		const attachmentMessageId = currentAttachment?.message_id;
		if (!attachmentMessageId || attachmentMessageId === '0') return undefined;
		const pinnedMessage = selectPinMessageByChannelId(state, channelIdForAttachments).find(
			(pinMessage) => String(pinMessage.id) === String(attachmentMessageId)
		);
		return pinnedMessage?.message_id ? String(pinnedMessage.message_id) : String(attachmentMessageId);
	});
	const sourceMessage = useAppSelector((state) => {
		if (!sourceMessageId) return undefined;
		if (inboxTopicId) return selectMessageByMessageId(state, inboxTopicId, sourceMessageId);
		const messageStoreChannelId = topicContextId || attachmentChannelIdForJump || channelIdForAttachments || fallbackChannelId;
		const messageFromStore = messageStoreChannelId ? selectMessageByMessageId(state, messageStoreChannelId, sourceMessageId) : undefined;
		if (messageFromStore) return messageFromStore;
		if (attachmentChannelIdForJump && !topicContextId) return undefined;
		return fallbackChannelId && fallbackChannelId !== messageStoreChannelId
			? selectMessageByMessageId(state, fallbackChannelId, sourceMessageId)
			: undefined;
	});
	const isSourceInTopicStore = useAppSelector((state) =>
		Boolean(topicContextId && sourceMessageId && selectMessageByMessageId(state, topicContextId, sourceMessageId))
	);
	const topicIdToJump =
		sourceMessage?.topic_id && sourceMessage.topic_id !== '0' ? sourceMessage.topic_id : isSourceInTopicStore ? topicContextId : undefined;
	const topicParentChannelId = useAppSelector((state) => {
		if (!topicIdToJump) return undefined;
		const parentChannelId = selectChannelById(state, topicIdToJump)?.parent_id;
		return parentChannelId && parentChannelId !== '0' ? parentChannelId : undefined;
	});
	const channelIdToJump = topicIdToJump
		? (sourceMessage?.channel_id && sourceMessage.channel_id !== topicIdToJump ? sourceMessage.channel_id : undefined) ||
			topicParentChannelId ||
			currentChannelId ||
			fallbackChannelId
		: sourceMessage?.channel_id || attachmentChannelIdForJump || channelIdForAttachments || fallbackChannelId;
	const messageIdToJump = sourceMessageId;
	const directType = useAppSelector((state) => (channelIdToJump ? selectDirectById(state, channelIdToJump)?.type : undefined));
	const navigate = useNavigate();
	const { handleClickJump: jumpToInboxTopic } = useNotificationJump({
		messageId: sourceMessageId,
		channelId: attachmentChannelIdForJump,
		clanId: currentClanId,
		topicId: inboxTopicId,
		isTopic: true,
		mode
	});
	const { t: tCommon } = useTranslation('common');
	const isMainPresignPending = isAttachmentPresignPendingForMessage(urlImg ?? currentAttachment?.url, sourceMessage);
	const { signCdnUrl } = useCdnUrlSigner([urlImg]);
	const signedUrlImg = signCdnUrl(urlImg ?? '');
	const { failed: isVideoFailed, handleError: handleVideoError } = useVideoSource(videoRef, signedUrlImg, isVideo && !isMainPresignPending);

	const getSourceMessageForAttachment = useCallback(
		(att: AttachmentEntity | undefined) => {
			if (!att?.message_id) return undefined;
			const state = getStore()?.getState();
			const fromAttachmentChannel = channelIdForAttachments
				? selectMessageByMessageId(state, channelIdForAttachments, att.message_id)
				: undefined;
			if (fromAttachmentChannel) return fromAttachmentChannel;
			return fallbackChannelId && fallbackChannelId !== channelIdForAttachments
				? selectMessageByMessageId(state, fallbackChannelId, att.message_id)
				: undefined;
		},
		[channelIdForAttachments, fallbackChannelId]
	);

	const isAttPresignPending = useCallback(
		(att: AttachmentEntity | undefined) => isAttachmentPresignPendingForMessage(att?.url, getSourceMessageForAttachment(att)),
		[getSourceMessageForAttachment]
	);

	const findSelectableIndex = useCallback(
		(fromIndex: number, step: number) => {
			if (!attachments?.length) return fromIndex;
			let index = fromIndex + step;
			while (index >= 0 && index < attachments.length) {
				if (!isAttPresignPending(attachments[index])) return index;
				index += step;
			}
			return fromIndex;
		},
		[attachments, isAttPresignPending]
	);

	const dispatch = useAppDispatch();
	const handleShowList = () => {
		setShowList(!showList);
	};

	const handleLoadMoreAttachments = useCallback(
		async (direction: 'before' | 'after') => {
			const channelId = attachmentChannelId;
			if (paginationState.isLoading || !channelId) {
				return;
			}

			if (direction === 'before' && !paginationState.hasMoreBefore) {
				return;
			}
			if (direction === 'after' && !paginationState.hasMoreAfter) {
				return;
			}

			dispatch(attachmentActions.setAttachmentLoading({ channelId, isLoading: true }));

			try {
				const state = getStore()?.getState();
				const currentAttachments = selectAllListAttachmentByChannel(state, channelId);
				const timestamp =
					direction === 'before'
						? currentAttachments?.[currentAttachments.length - 1]?.create_time_seconds
						: currentAttachments?.[0]?.create_time_seconds;
				const timestampNumber = timestamp ? Math.floor(Number(timestamp)) : undefined;

				const clanId = normalizeClanId(currentClanId);

				let beforeParam: number | undefined;
				let afterParam: number | undefined;

				if (direction === 'before') {
					beforeParam = timestampNumber;
				} else {
					afterParam = timestampNumber;
				}

				await dispatch(
					attachmentActions.fetchChannelAttachments({
						clanId,
						channelId,
						limit: paginationState.limit,
						direction,
						...(beforeParam && { before: beforeParam }),
						...(afterParam && { after: afterParam }),
						noCache: true
					})
				);
			} catch (error) {
				console.error('Error loading more attachments:', error);
				dispatch(attachmentActions.setAttachmentLoading({ channelId, isLoading: false }));
			}
		},
		[
			paginationState.isLoading,
			paginationState.limit,
			paginationState.hasMoreBefore,
			paginationState.hasMoreAfter,
			attachmentChannelId,
			currentClanId,
			dispatch
		]
	);

	const toggleVideoPlayback = useCallback(() => {
		if (videoRef.current) {
			if (isPlaying) {
				videoRef.current.pause();
			} else {
				videoRef.current.play().catch((error) => {
					console.error(error);
				});
			}
			setIsPlaying(!isPlaying);
		}
	}, [isPlaying]);

	const handleMediaLoaded = useCallback(() => {
		if (skeletonTimerRef.current) {
			clearTimeout(skeletonTimerRef.current);
			skeletonTimerRef.current = null;
		}
		setShowSkeleton(false);
		setIsMediaLoading(false);
	}, []);

	useEffect(() => {
		if (isVideoFailed) handleMediaLoaded();
	}, [isVideoFailed, handleMediaLoaded]);

	const imageSrc =
		original && (original.failed ? original.src === signedUrlImg : original.url === urlImg)
			? original.src
			: createImgproxyUrl(signedUrlImg, useOriginalSize ? ORIGINAL_IMAGE_PROXY_OPTIONS : VIEWER_IMAGE_PROXY_OPTIONS);

	const handleImageError = () => {
		if (imageSrc !== signedUrlImg && imageSrc !== original?.src) {
			setOriginal({ url: urlImg, src: signedUrlImg });
			return;
		}
		setOriginal({ url: urlImg, src: imageSrc, failed: true });
		handleMediaLoaded();
	};

	useEffect(() => {
		if (!urlImg) return;

		setIsMediaLoading(true);
		setShowSkeleton(false);

		if (skeletonTimerRef.current) {
			clearTimeout(skeletonTimerRef.current);
		}

		skeletonTimerRef.current = setTimeout(() => {
			setShowSkeleton(true);
		}, 300);

		return () => {
			if (skeletonTimerRef.current) {
				clearTimeout(skeletonTimerRef.current);
			}
		};
	}, [urlImg]);

	useEffect(() => {
		setShowList(true);
		if (openModalAttachment && modalRef.current) {
			modalRef.current.focus();
		}
	}, [openModalAttachment]);

	useEffect(() => {
		setScale(1);
		setRotate(0);
		setPosition({ x: 0, y: 0 });
		setZoomedImageUrl(null);
		setIsPlaying(false);
		if (videoRef.current) {
			videoRef.current.pause();
			videoRef.current.currentTime = 0;
		}
	}, [openModalAttachment, urlImg]);

	useEffect(() => {
		if (attachments && attachments.length > 0 && currentAttachment?.id) {
			const indexImage = attachments.findIndex((img) => img.id === currentAttachment.id);
			setCurrentIndexAtt(indexImage);
		}
	}, [attachments, currentAttachment?.id]);

	const handleDrag = (e: React.DragEvent<HTMLImageElement>) => {
		e.preventDefault();
		e.stopPropagation();
	};

	const handleWheel = (event: React.WheelEvent<HTMLImageElement>) => {
		const deltaY = event.deltaY;
		if (deltaY <= 0 && urlImg) {
			setZoomedImageUrl(urlImg);
		}
		setScale((prevScale) => {
			const newScale = deltaY > 0 ? Math.max(1, prevScale - 0.05) : Math.min(5, prevScale + 0.05);
			return newScale;
		});
		if (scale === 1) {
			setPosition({
				x: 0,
				y: 0
			});
		}
	};

	const closeModal = useCallback(() => {
		setOpenModalAttachment(false);
		setPositionShow(SHOW_POSITION.NONE);
		setImageURL('');
		dispatch(attachmentActions.removeCurrentAttachment());
	}, [dispatch, setImageURL, setOpenModalAttachment, setPositionShow]);

	const handleJumpToMessage = (event: React.MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (inboxTopicId) {
			void jumpToInboxTopic();
			closeModal();
			return;
		}
		if (!messageIdToJump || !channelIdToJump) return;
		if (isShowCanvas) dispatch(appActions.setIsShowCanvas(false));

		dispatch(
			messagesActions.jumpToMessage({
				clanId: sourceMessage?.clan_id || currentClanId || '0',
				messageId: messageIdToJump,
				channelId: channelIdToJump,
				topicId: topicIdToJump,
				mode: directType,
				navigate: channelIdToJump === directId ? undefined : navigate
			})
		);
		closeModal();
	};

	const handleContextMenu = useCallback(
		(event: React.MouseEvent<HTMLElement>, props?: Partial<MessageContextMenuProps>) => {
			showMessageContextMenu(event, messageId, mode ?? 2, false, props);
			setPositionShow(SHOW_POSITION.IN_VIEWER);
			setImageURL(urlImg);
		},
		[showMessageContextMenu, messageId, mode, setPositionShow, setImageURL, urlImg]
	);

	const handleSelectImage = useCallback(
		(newIndex: number) => {
			if (!attachments) {
				return;
			}
			if (isAttPresignPending(attachments[newIndex])) return;
			setScale(1);
			setRotate(0);
			setPosition({ x: 0, y: 0 });
			setZoomedImageUrl(null);
			setCurrentIndexAtt(newIndex);
			dispatch(attachmentActions.setCurrentAttachment(attachments[newIndex]));
		},
		[attachments, dispatch, isAttPresignPending]
	);

	const handleSelectNextImage = useCallback(() => {
		if (!attachments) {
			return;
		}

		const newIndex = currentIndexAtt < attachments.length - 1 ? findSelectableIndex(currentIndexAtt, 1) : currentIndexAtt;
		if (newIndex !== currentIndexAtt) {
			handleSelectImage(newIndex);
		}
	}, [attachments, currentIndexAtt, findSelectableIndex, handleSelectImage]);

	const handleSelectPreviousImage = useCallback(() => {
		const newIndex = currentIndexAtt > 0 ? findSelectableIndex(currentIndexAtt, -1) : currentIndexAtt;
		if (newIndex !== currentIndexAtt) {
			handleSelectImage(newIndex);
		}
	}, [currentIndexAtt, findSelectableIndex, handleSelectImage]);

	const handleKeyDown = useCallback(
		(event: KeyboardEvent) => {
			if (event.repeat) {
				return;
			}

			if (event.key === 'Escape') {
				closeModal();
				return;
			}
			if (event.key === ' ' && isVideo && !(event.target instanceof HTMLButtonElement)) {
				event.preventDefault();
				toggleVideoPlayback();
				return;
			}
			if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
				handleSelectPreviousImage();
			}

			if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
				handleSelectNextImage();
			}
		},
		[closeModal, isVideo, toggleVideoPlayback, handleSelectNextImage, handleSelectPreviousImage]
	);

	useEffect(() => {
		window.addEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);

		return () => {
			window.removeEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);
		};
	}, [handleKeyDown]);

	const [position, setPosition] = useState({ x: 0, y: 0 });
	const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
	const [dragging, setDragging] = useState(false);
	const handleMouseDown = (event: React.MouseEvent<HTMLImageElement, MouseEvent>) => {
		event.stopPropagation();
		setDragging(true);
		setDragStart({
			x: event.clientX - position.x,
			y: event.clientY - position.y
		});
	};

	const handleMouseMove = (event: React.MouseEvent<HTMLImageElement>) => {
		if (dragging && scale !== 1) {
			setPosition({
				x: event.clientX - dragStart.x,
				y: event.clientY - dragStart.y
			});
		}
	};

	const handleMouseUp = (event: React.MouseEvent<HTMLImageElement, MouseEvent>) => {
		event.stopPropagation();
		setDragging(false);
	};

	const currentChannelLabel = useAppSelector(selectCurrentChannelLabel);
	const currentDmLabel = useAppSelector((state) => selectDmChannelLabelById(state, (directId as string) || ''));

	const handleRotateImg = (direction: 'LEFT' | 'RIGHT') => {
		if (direction === 'LEFT') {
			setRotate(rotate - 90);
		} else {
			setRotate(rotate + 90);
		}
	};

	const handleScaleImage = (scaleUp: boolean) => {
		if (scaleUp) {
			if (urlImg) {
				setZoomedImageUrl(urlImg);
			}
			if (scale < MAX_SCALE_IMAGE) {
				setScale(scale + 1.5);
			}
			return;
		}
		setScale(1);
		setPosition({
			x: 0,
			y: 0
		});
	};

	const handleDownloadImage = async () => {
		await handleSaveImage(signedUrlImg);
	};

	const stopPropagation = (e: React.MouseEvent<HTMLImageElement, MouseEvent>) => {
		e.stopPropagation();
	};

	const handleClickOutsideImage = () => {
		closeModal();
	};

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className={`justify-center items-center flex flex-col fixed z-40 inset-0 outline-none focus:outline-none bg-black text-colorTextLightMode select-none`}
		>
			<div className="flex justify-center items-center bg-[#2e2e2e] w-full h-[30px] relative">
				<div className="text-textDarkTheme">{currentDmLabel || currentChannelLabel}</div>
				<div onClick={closeModal} className="w-4 absolute right-2 top-2 cursor-pointer">
					<MezonIcon icon={MzIcons16.mzClose} className="text-white" />
				</div>
			</div>
			<div className="flex w-full h-[calc(100dvh_-_30px_-_56px_-_var(--app-top-strip,0px))] bg-[#141414] max-sbm:flex-col">
				<div
					className="flex-1 flex justify-center items-center px-5 py-3 overflow-hidden h-full w-full relative"
					onClick={handleClickOutsideImage}
				>
					{showSkeleton && isMediaLoading && (
						<div
							role="status"
							className="absolute flex items-center justify-center rounded-[10px] bg-[#2e2e2e] animate-pulse"
							style={{
								width: currentAttachment?.width ? `${currentAttachment.width}px` : '60%',
								height: currentAttachment?.height ? `${currentAttachment.height}px` : '60%',
								maxWidth: '100%',
								maxHeight: '100%'
							}}
						>
							<MezonIcon icon={MzIcons48.mzImage} className="w-16 h-16 text-[#4a4a4a]" />
							<span className="sr-only">Loading...</span>
						</div>
					)}
					{isMainPresignPending ? (
						<div
							className="max-h-full max-w-full rounded-[10px] bg-bgLightSecondary dark:bg-bgSecondary animate-pulse"
							style={{
								width: currentAttachment?.width ? `${Math.min(currentAttachment.width, 480)}px` : '60%',
								height: currentAttachment?.height ? `${Math.min(currentAttachment.height, 360)}px` : '60%',
								maxWidth: '100%',
								maxHeight: '100%'
							}}
						/>
					) : isVideo ? (
						<video
							ref={videoRef}
							className={`max-h-full max-w-full object-scale-down rounded-[10px] cursor-pointer transition-opacity duration-300 ${isMediaLoading ? 'opacity-0' : 'opacity-100'}`}
							controls
							onContextMenu={handleContextMenu}
							onClick={(e) => {
								e.stopPropagation();
								toggleVideoPlayback();
							}}
							onPlay={() => setIsPlaying(true)}
							onPause={() => setIsPlaying(false)}
							onLoadedData={handleMediaLoaded}
							onError={handleVideoError}
						/>
					) : (
						<img
							key={urlImg}
							src={imageSrc}
							alt={urlImg}
							className={`max-h-full object-scale-down rounded-[10px] cursor-default transition-opacity duration-300 ${isMediaLoading ? 'opacity-0' : 'opacity-100'} ${rotate % 180 === 90 ? 'w-[calc(100dvh_-_30px_-_56px_-_var(--app-top-strip,0px))] h-auto' : 'h-auto'}`}
							onDragStart={handleDrag}
							onWheel={handleWheel}
							onMouseUp={handleMouseUp}
							onMouseMove={handleMouseMove}
							onMouseDown={handleMouseDown}
							onMouseLeave={handleMouseUp}
							style={{
								transform: `scale(${scale}) translate(${position.x / scale}px, ${position.y / scale}px) `,
								transition: `${dragging ? '' : 'transform 0.2s ease'}`,
								rotate: `${rotate}deg`
							}}
							onContextMenu={handleContextMenu}
							onClick={stopPropagation}
							onLoad={handleMediaLoaded}
							onError={handleImageError}
						/>
					)}
					<div
						className={`h-full w-12 absolute flex flex-col right-0 gap-2 justify-center max-sbm:h-auto max-sbm:w-full max-sbm:right-0 max-sbm:bottom-3 max-sbm:flex-row max-sbm:gap-4 ${scale === 1 && !isVideo ? 'opacity-100' : 'opacity-0 hover:opacity-100'}`}
						onClick={stopPropagation}
					>
						<div
							className="rounded-full rotate-180 max-sbm:rotate-90 bg-bgTertiary cursor-pointer w-10 aspect-square flex items-center justify-center text-white"
							onClick={handleSelectNextImage}
						>
							<MezonIcon icon={MzIcons20.mzChevronDown} />
						</div>
						<div
							className="rounded-full max-sbm:-rotate-90 bg-bgTertiary cursor-pointer w-10 aspect-square flex items-center justify-center text-white"
							onClick={handleSelectPreviousImage}
						>
							<MezonIcon icon={MzIcons20.mzChevronDown} />
						</div>
					</div>
					{messageIdToJump && channelIdToJump && (
						<button
							type="button"
							aria-label={tCommon('jumpToMessage')}
							onClick={handleJumpToMessage}
							className="absolute top-5 right-5 z-10 inline-flex items-center rounded-lg bg-bgTertiary px-2 py-1 text-xs text-white shadow-lg hover:bg-bgSecondary"
						>
							<span>{tCommon('jumpTo')}</span>
						</button>
					)}
				</div>
				{showList && (
					<ListAttachment
						attachments={attachments ? attachments : []}
						channelId={channelIdForAttachments}
						handleDrag={handleDrag}
						setScale={setScale}
						setPosition={setPosition}
						setCurrentIndexAtt={setCurrentIndexAtt}
						currentIndexAtt={currentIndexAtt}
						currentAttachmentId={currentAttachment?.id}
						onLoadMore={handleLoadMoreAttachments}
						isLoading={paginationState.isLoading}
						hasMoreBefore={paginationState.hasMoreBefore}
						hasMoreAfter={paginationState.hasMoreAfter}
					/>
				)}
			</div>
			<div className="h-14 flex px-4 w-full items-center justify-between bg-[#2e2e2e]">
				<div className="flex items-center  flex-1">
					<SenderUser />
				</div>
				<div className="gap-3  flex-1 text-white flex items-center justify-center">
					<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={handleDownloadImage}>
						<MezonIcon icon={MzIcons20.mzDownload} />
					</div>
					{!isVideo && (
						<>
							<div className="">
								<Icons.StraightLineIcon className="w-5" />
							</div>
							<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={() => handleRotateImg('LEFT')}>
								<MezonIcon icon={MzIcons20.mzRotateLeft} />
							</div>
							<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={() => handleRotateImg('RIGHT')}>
								<MezonIcon icon={MzIcons20.mzRotateRight} />
							</div>
							<div className="">
								<Icons.StraightLineIcon className="w-5" />
							</div>
							<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={() => handleScaleImage(true)}>
								<MezonIcon icon={MzIcons20.mzZoomIn} />
							</div>
							<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={() => handleScaleImage(false)}>
								<MezonIcon icon={MzIcons20.mzAspectRatio} />
							</div>
						</>
					)}
				</div>
				<div className="flex justify-end flex-1">
					<div className="p-2 hover:bg-[#434343] rounded-md cursor-pointer" onClick={handleShowList}>
						<MezonIcon icon={MzIcons20.mzSidebar} className="text-white" />
					</div>
				</div>
			</div>
		</div>
	);
};

const SenderUser = () => {
	const { t } = useTranslation('userProfile');
	const { directId } = useAppParams();
	const attachment = useAppSelector(selectCurrentAttachmentShowImage);
	const currentChannelId = useAppSelector(selectCurrentChannelId);
	const listChannelId = useAppSelector(selectAttachmentListChannelId);
	const selectedClanId = useAppSelector(selectCurrentClanId);
	const message = useAppSelector((state) => {
		const attachmentMessageId = attachment?.message_id || '';
		if (!attachmentMessageId) return undefined;
		const fromListChannel = listChannelId ? selectMessageByMessageId(state, listChannelId, attachmentMessageId) : undefined;
		return fromListChannel ?? selectMessageByMessageId(state, currentChannelId, attachmentMessageId);
	});
	const modeResponsive = useAppSelector(selectModeResponsive);
	const attachmentContext = attachment as (AttachmentEntity & { clanId?: string; clan_id?: string }) | null;
	const clanId = attachmentContext?.clanId || attachmentContext?.clan_id || message?.clan_id || selectedClanId || '';
	const NX_CHAT_APP_ANNONYMOUS_USER_ID = process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID || 'anonymous';
	const isAnonymous = attachment?.uploader === NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const ensuredClanUser = useEnsureClanMember(clanId, attachment?.uploader, Boolean(modeResponsive === ModeResponsive.MODE_CLAN && !isAnonymous));
	const fallbackClanUser = useAppSelector((state) => selectMemberClanByUserId(state, attachment?.uploader as string));
	const clanUser = ensuredClanUser ?? fallbackClanUser;
	const dmUser = useAppSelector((state) => selectMemberGroupByUserId(state, directId as string, attachment?.uploader as string));
	const user = modeResponsive === ModeResponsive.MODE_CLAN ? clanUser : dmUser;
	const displayName =
		user?.clan_nick ||
		user?.user?.display_name ||
		user?.user?.username ||
		message?.display_name ||
		message?.user?.name ||
		message?.user?.username ||
		(isAnonymous ? 'Anonymous' : t('labels.noInformationShort'));
	const avatarUrl = user?.clan_avatar || user?.user?.avatar_url || message?.avatar || '';

	return (
		<div className="flex gap-2 items-center">
			<UserAvatarFrame userId={attachment?.uploader} anonymous={isAnonymous}>
				<div className="w-10 aspect-square object-cover overflow-hidden">
					<AvatarImage
						alt={displayName || 'user-avatar'}
						username={displayName}
						src={avatarUrl}
						srcImgProxy={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
						className="w-10 h-10 min-w-10 min-h-10 max-w-10 max-h-10"
						isAnonymous={isAnonymous}
						useUserPlaceholder={modeResponsive === ModeResponsive.MODE_CLAN}
					/>
				</div>
			</UserAvatarFrame>
			<div className="flex flex-col justify-between min-w-0 overflow-hidden">
				<div className="flex items-center min-w-0">
					<div className="text-[14px] font-semibold text-textDarkTheme truncate max-sm:w-12">{displayName}</div>
					<ProNameBadge userId={attachment?.uploader} anonymous={isAnonymous} className="ml-1" onDark />
				</div>
				<div className="text-[12px] text-bgTextarea truncate max-sm:w-12">
					{attachment?.create_time
						? formatDateI18n(new Date(attachment.create_time), 'en', 'dd/MM/yyyy')
						: attachment?.create_time_seconds
							? formatDateI18n(new Date(Number(attachment.create_time_seconds) * 1000), 'en', 'dd/MM/yyyy')
							: 'N/A'}
				</div>
			</div>
		</div>
	);
};

export default MessageModalImage;
