import {
	FloatingFocusManager,
	FloatingPortal,
	autoUpdate,
	flip,
	offset,
	shift,
	useClick,
	useDismiss,
	useFloating,
	useInteractions,
	useRole
} from '@floating-ui/react';
import { useCdnUrlSigner, useEscapeKeyClose } from '@mezon/core';
import type { AttachmentEntity, AudioTrack } from '@mezon/store';
import {
	appActions,
	attachmentActions,
	galleryActions,
	getAudioTrackId,
	getStore,
	mapChannelAttachmentsToEntity,
	messagesActions,
	selectAudioTrackStatus,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectCurrentDM,
	selectGalleryAttachmentsByChannel,
	selectGalleryPaginationByChannel,
	selectIsShowCanvas,
	selectLearnedAudioDuration,
	selectMessageByMessageId,
	selectMessageEntitiesByChannelId,
	useAppDispatch,
	useAppSelector,
	type MediaFilterType
} from '@mezon/store';
import { DatePicker, MezonIcon, MzIcons16, MzIcons20, MzIcons32, MzIcons48 } from '@mezon/ui';
import {
	EMimeTypes,
	ETypeLinkMedia,
	LoadMoreDirection,
	convertDateStringI18n,
	createImgproxyUrl,
	downloadBlob,
	generateAttachmentId,
	generateE2eId,
	getAudioFileExtension,
	isAttachmentPresignPendingForMessage,
	isMediaTypeNotSupported,
	isRealClanId,
	isSoundStickerFile,
	isTranscodedVideoContainer,
	isVoiceMessageFile,
	shouldHidePresignAttachment
} from '@mezon/utils';
import { clamp, endOfDay, format, getUnixTime, isSameDay, startOfDay } from 'date-fns';
import type { TFunction } from 'i18next';

import type { RefObject } from 'react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { getAudioPosition, holdAudioTrack, seekAudioTrack, toggleAudioTrack } from '../AudioPlayer/audioPlayer';
import { AudioSeekLine } from '../MessageWithUser/MessageAudio/AudioSeekLine';
import { useVideoSource } from '../MessageWithUser/useVideoSource';
import InfiniteScroll from './InfiniteScroll';
import { announceTopbarPopoverOpen, subscribeTopbarPopoverOpen } from './topbarPopoverBus';

const GALLERY_MIN_DATE = new Date(2020, 0, 1);
const GALLERY_PAGE_LIMIT = 50;
const MAX_VIEWPORT_AUTOFILL_PAGES = 1;
const GALLERY_AUTOFILL_MIN_ITEMS = 12;
const STICKER_FILETYPE = EMimeTypes.sticker ?? 'sticker';

const createAutofillBudget = (): Record<MediaFilterType, number> => ({
	image: MAX_VIEWPORT_AUTOFILL_PAGES,
	video: MAX_VIEWPORT_AUTOFILL_PAGES,
	audio: MAX_VIEWPORT_AUTOFILL_PAGES,
	doc: 0
});
const IMAGE_URL_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif', 'apng']);
const VIDEO_URL_EXTENSIONS = new Set(['mp4', 'webm', 'ogg', 'mov', 'avi', 'flv', 'mkv', 'm4v', 'm2ts', 'mts', 'wmv']);

const getAttachmentUrlExtension = (url?: string): string | undefined => {
	if (!url) return undefined;
	const path = url.split(/[?#]/, 1)[0];
	const name = path.slice(path.lastIndexOf('/') + 1);
	const tail = name.slice(name.lastIndexOf('@') + 1);
	const dot = tail.lastIndexOf('.');
	if (dot <= 0 || dot === tail.length - 1) return undefined;
	return tail.slice(dot + 1).toLowerCase();
};

const isAudioAttachment = (filetype?: string) => {
	const mimeType = filetype?.split(';', 1)[0].trim().toLowerCase();
	return mimeType === 'audio' || Boolean(mimeType?.startsWith('audio/'));
};

const isVideoAttachment = (filetype?: string, url?: string) => {
	if (isAudioAttachment(filetype)) return false;
	const normalizedType = filetype?.toLowerCase() ?? '';
	if (isTranscodedVideoContainer(url)) return true;
	const ext = getAttachmentUrlExtension(url);
	if (ext && VIDEO_URL_EXTENSIONS.has(ext)) return true;
	if (normalizedType.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) return false;
	if (normalizedType === ETypeLinkMedia.VIDEO_PREFIX || normalizedType.startsWith(`${ETypeLinkMedia.VIDEO_PREFIX}/`)) {
		return true;
	}
	return normalizedType.includes('mp4') || normalizedType.includes('mov') || normalizedType.includes('webm');
};

const isImageAttachment = (filetype?: string, url?: string) => {
	if (isAudioAttachment(filetype) || isVideoAttachment(filetype, url)) return false;
	const normalizedType = filetype?.toLowerCase() ?? '';
	if (normalizedType === STICKER_FILETYPE || normalizedType.includes('svg+xml') || normalizedType.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) {
		return false;
	}
	if (normalizedType.startsWith(ETypeLinkMedia.IMAGE_PREFIX)) {
		return true;
	}
	const ext = getAttachmentUrlExtension(url);
	return Boolean(ext && IMAGE_URL_EXTENSIONS.has(ext));
};

const getRangeBounds = (startDate: Date | null, endDate: Date | null) => {
	const interval = { start: GALLERY_MIN_DATE, end: new Date() };
	return {
		after: startDate ? getUnixTime(startOfDay(clamp(startDate, interval))) - 1 : undefined,
		before: endDate ? getUnixTime(endOfDay(clamp(endDate, interval))) + 1 : undefined
	};
};

interface DateHeaderItem {
	type: 'dateHeader';
	dateKey: string;
	date: Date;
	count: number;
}

interface ImagesGridItem {
	type: 'imagesGrid';
	dateKey: string;
	attachments: AttachmentEntity[];
}

type VirtualDataItem = DateHeaderItem | ImagesGridItem;

interface GalleryModalProps {
	onClose: () => void;
	rootRef?: RefObject<HTMLElement>;
}

export function useGalleryTarget() {
	const currentClanId = useSelector(selectCurrentClanId) ?? '';
	const currentChannelId = useSelector(selectCurrentChannelId) ?? '';
	const currentDm = useSelector(selectCurrentDM);

	return useMemo(() => {
		const isDM = !isRealClanId(currentClanId);
		return {
			clanId: isDM ? '0' : currentClanId,
			channelId: (isDM ? currentDm?.id : currentChannelId) ?? ''
		};
	}, [currentClanId, currentChannelId, currentDm?.id]);
}

export function GalleryButton() {
	const { t } = useTranslation('channelTopbar');
	const [openedChannelKey, setOpenedChannelKey] = useState<string | null>(null);
	const dispatch = useAppDispatch();
	const { channelId: currentChannelId, clanId: currentClanId } = useGalleryTarget();
	const targetKey = currentChannelId ? `${currentClanId}:${currentChannelId}` : '';
	const isShowGallery = Boolean(targetKey && openedChannelKey === targetKey);
	const galleryRef = useRef<HTMLDivElement | null>(null);
	const openRequestIdRef = useRef(0);

	useEffect(() => {
		openRequestIdRef.current += 1;
		setOpenedChannelKey((prev) => (prev === targetKey ? prev : null));
	}, [targetKey]);

	useEffect(() => {
		return subscribeTopbarPopoverOpen((activeId) => {
			if (activeId !== 'gallery') {
				openRequestIdRef.current += 1;
				setOpenedChannelKey(null);
			}
		});
	}, []);

	useEffect(() => {
		return () => {
			openRequestIdRef.current += 1;
		};
	}, []);

	const handleShowGallery = async () => {
		if (isShowGallery) {
			openRequestIdRef.current += 1;
			setOpenedChannelKey(null);
			return;
		}
		if (!currentChannelId) return;
		announceTopbarPopoverOpen('gallery');
		const requestTargetKey = targetKey;
		const requestId = ++openRequestIdRef.current;
		await dispatch(
			galleryActions.fetchGalleryAttachments({
				clanId: currentClanId,
				channelId: currentChannelId,
				limit: 50,
				direction: 'initial',
				noCache: true
			})
		);
		if (openRequestIdRef.current !== requestId) return;
		setOpenedChannelKey(requestTargetKey);
	};

	const handleClose = useCallback(() => {
		openRequestIdRef.current += 1;
		setOpenedChannelKey(null);
	}, []);

	return (
		<div className="relative leading-5 h-5" ref={galleryRef} data-e2e={generateE2eId('chat.channel_message.header.button.gallery')}>
			<button
				title={t('tooltips.gallery')}
				className={`group focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowGallery ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleShowGallery}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon icon={MzIcons20.mzFileImage} />
			</button>
			{isShowGallery && <GalleryModal onClose={handleClose} rootRef={galleryRef} />}
		</div>
	);
}

export function GalleryModal({ onClose, rootRef }: GalleryModalProps) {
	const { t, i18n } = useTranslation('channelTopbar');
	const { t: tCommon } = useTranslation('common');
	const dispatch = useAppDispatch();
	const isShowCanvas = useAppSelector(selectIsShowCanvas);
	const { channelId: currentChannelId, clanId: currentClanId } = useGalleryTarget();
	const attachments = useAppSelector((state) => selectGalleryAttachmentsByChannel(state, currentChannelId));
	const paginationState = useAppSelector((state) => selectGalleryPaginationByChannel(state, currentChannelId));
	const messageEntities = useAppSelector((state) => selectMessageEntitiesByChannelId(state, currentChannelId));
	const [startDate, setStartDate] = useState<Date | null>(null);
	const [endDate, setEndDate] = useState<Date | null>(null);
	const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
	const [dateValidationError, setDateValidationError] = useState<string | null>(null);
	const [mediaFilter, setMediaFilter] = useState<MediaFilterType>('image');
	const [autofillByTab, setAutofillByTab] = useState<Record<MediaFilterType, number>>(createAutofillBudget);
	const autofillRemaining = autofillByTab[mediaFilter] ?? 0;
	const today = new Date();

	const modalRef = useRef<HTMLDivElement>(null);

	const dedicatedFeed = mediaFilter === 'audio' ? paginationState.audio : mediaFilter === 'video' ? paginationState.video : undefined;
	const dedicatedExhausted = Boolean(dedicatedFeed?.exhausted);
	const isLoadingForTab = dedicatedFeed ? Boolean(dedicatedFeed.isLoading || paginationState.isLoading) : Boolean(paginationState.isLoading);
	const hasMoreBeforeForTab = dedicatedFeed
		? !dedicatedExhausted || Boolean(paginationState.hasMoreBefore)
		: Boolean(paginationState.hasMoreBefore);
	const hasMoreAfterForTab = dedicatedFeed ? !dedicatedExhausted || Boolean(paginationState.hasMoreAfter) : Boolean(paginationState.hasMoreAfter);
	const isForwardOnly = Boolean(startDate && !endDate);
	const activeDirection: 'before' | 'after' = isForwardOnly ? 'after' : 'before';
	const hasMoreForTab = isForwardOnly ? hasMoreAfterForTab : hasMoreBeforeForTab;
	const autofillsForTab = !dedicatedFeed || !(dedicatedExhausted || dedicatedFeed.failed);

	const rangeAttachments = useMemo(() => {
		if (!attachments || attachments.length === 0) return [];

		let listAttach = [...attachments];

		if (mediaFilter === 'image') {
			listAttach = listAttach.filter((att) => isImageAttachment(att.filetype, att.url));
		} else if (mediaFilter === 'video') {
			listAttach = listAttach.filter((att) => isVideoAttachment(att.filetype, att.url));
		} else if (mediaFilter === 'audio') {
			listAttach = listAttach.filter((att) => isAudioAttachment(att.filetype));
		}

		if (startDate) {
			const startTimestamp = getUnixTime(startOfDay(startDate));
			listAttach = listAttach.filter((att) => att.create_time_seconds && Number(att.create_time_seconds) >= startTimestamp);
		}

		if (endDate) {
			const endTimestamp = getUnixTime(endOfDay(endDate));
			listAttach = listAttach.filter((att) => att.create_time_seconds && Number(att.create_time_seconds) <= endTimestamp);
		}

		return listAttach;
	}, [attachments, mediaFilter, startDate, endDate]);

	const filteredAttachments = useMemo(
		() =>
			rangeAttachments.filter((att) => {
				const sourceMessage = att.message_id ? messageEntities?.[att.message_id] : undefined;
				return !isMediaTypeNotSupported(att.filetype, att.url) && !shouldHidePresignAttachment(att.url, sourceMessage);
			}),
		[rangeAttachments, messageEntities]
	);

	const { refs, floatingStyles, context } = useFloating({
		open: isDateDropdownOpen,
		onOpenChange: setIsDateDropdownOpen,
		middleware: [offset(5), flip(), shift({ padding: 5 })],
		whileElementsMounted: autoUpdate
	});

	const click = useClick(context);
	const dismiss = useDismiss(context, {
		enabled: false
	});
	const role = useRole(context);

	const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role]);

	useEffect(() => {
		if (!isDateDropdownOpen) {
			setDateValidationError(null);
			return;
		}

		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Element;

			if (target.closest('[data-floating-dropdown="true"]')) {
				return;
			}

			const referenceElement = refs.reference.current;
			if (referenceElement && 'contains' in referenceElement && referenceElement.contains(target as Node)) {
				return;
			}

			setIsDateDropdownOpen(false);
		};

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsDateDropdownOpen(false);
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [isDateDropdownOpen, refs.floating, refs.reference]);

	useEscapeKeyClose(modalRef, onClose);

	// Opening, applying, or clearing a date range starts a fresh view; switching tabs keeps the shared channel feed (matching mezon-desktop).
	const fetchGalleryView = useCallback(
		(filter: MediaFilterType, start: Date | null, end: Date | null) => {
			if (!currentChannelId) return;
			const { after, before } = getRangeBounds(start, end);
			setAutofillByTab(createAutofillBudget());
			dispatch(
				galleryActions.fetchGalleryAttachments({
					clanId: currentClanId,
					channelId: currentChannelId,
					fileType: filter,
					mediaFilter: filter,
					limit: GALLERY_PAGE_LIMIT,
					direction: 'initial',
					noCache: true,
					before,
					after
				})
			);
		},
		[currentChannelId, currentClanId, dispatch]
	);

	const handleLoadMoreAttachments = useCallback(
		async (direction: 'before' | 'after') => {
			if (isLoadingForTab || !currentChannelId) {
				return;
			}

			if (direction === 'before' && !hasMoreBeforeForTab) {
				return;
			}
			if (direction === 'after' && !hasMoreAfterForTab) {
				return;
			}
			dispatch(galleryActions.setGalleryLoading({ channelId: currentChannelId, isLoading: true }));

			try {
				const range = getRangeBounds(startDate, endDate);
				const newestEdge = attachments?.[0];
				const newestEdgeTs = newestEdge?.create_time_seconds ? Number(newestEdge.create_time_seconds) : undefined;
				const isDedicatedFeedLoad = Boolean(dedicatedFeed && !dedicatedExhausted);
				const afterCursor = isDedicatedFeedLoad ? newestEdgeTs : (paginationState.newestFetched ?? newestEdgeTs);
				const beforeCursor = paginationState.oldestFetched;

				await dispatch(
					galleryActions.fetchGalleryAttachments({
						clanId: currentClanId,
						channelId: currentChannelId,
						fileType: mediaFilter,
						mediaFilter,
						limit: paginationState.limit,
						direction,
						before: direction === 'before' ? (isDedicatedFeedLoad ? range.before : (beforeCursor ?? range.before)) : range.before,
						after: direction === 'after' ? (afterCursor ?? range.after) : range.after
					})
				);
			} catch (error) {
				console.error('Error loading more attachments:', error);
				dispatch(galleryActions.setGalleryLoading({ channelId: currentChannelId, isLoading: false }));
			}
		},
		[
			isLoadingForTab,
			paginationState.limit,
			paginationState.oldestFetched,
			paginationState.newestFetched,
			hasMoreBeforeForTab,
			hasMoreAfterForTab,
			dedicatedFeed,
			dedicatedExhausted,
			currentChannelId,
			currentClanId,
			attachments,
			startDate,
			endDate,
			mediaFilter,
			dispatch
		]
	);

	useEffect(() => {
		if (isDateDropdownOpen || isLoadingForTab || !hasMoreForTab || autofillRemaining <= 0) {
			return;
		}
		if (!autofillsForTab) {
			setAutofillByTab((prev) => (prev[mediaFilter] === 0 ? prev : { ...prev, [mediaFilter]: 0 }));
			return;
		}
		if (filteredAttachments.length >= GALLERY_AUTOFILL_MIN_ITEMS) {
			return;
		}
		const scrollEl = modalRef.current?.querySelector<HTMLDivElement>('.thread-scroll');
		const listOverflowsViewport = Boolean(scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight + 1);
		if (filteredAttachments.length > 0 && listOverflowsViewport) {
			return;
		}
		setAutofillByTab((prev) => ({ ...prev, [mediaFilter]: Math.max(0, (prev[mediaFilter] ?? 0) - 1) }));
		void handleLoadMoreAttachments(activeDirection);
	}, [
		isDateDropdownOpen,
		isLoadingForTab,
		hasMoreForTab,
		activeDirection,
		autofillsForTab,
		autofillRemaining,
		filteredAttachments.length,
		mediaFilter,
		handleLoadMoreAttachments
	]);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Element;

			if (target.closest('[data-floating-dropdown="true"]')) {
				return;
			}

			if (modalRef.current?.contains(target as Node)) {
				return;
			}

			if (rootRef?.current?.contains(target as Node)) {
				return;
			}

			onClose();
		};

		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, [onClose, rootRef]);

	const virtualData: VirtualDataItem[] = useMemo(() => {
		if (!filteredAttachments || filteredAttachments.length === 0) {
			return [];
		}

		const groupedAttachments = filteredAttachments.reduce(
			(groups, attachment) => {
				if (!attachment.create_time) return groups;

				const date = new Date(attachment.create_time);
				const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

				if (!groups[dateKey]) {
					groups[dateKey] = {
						date,
						attachments: []
					};
				}

				groups[dateKey].attachments.push(attachment);
				return groups;
			},
			{} as Record<string, { date: Date; attachments: AttachmentEntity[] }>
		);

		const sortedDateGroups = Object.entries(groupedAttachments);

		return sortedDateGroups.flatMap(([dateKey, group]) => {
			const items: VirtualDataItem[] = [];
			items.push({
				type: 'dateHeader',
				dateKey,
				date: group.date,
				count: group.attachments.length
			});
			items.push({
				type: 'imagesGrid',
				dateKey,
				attachments: group.attachments
			});
			return items;
		});
	}, [filteredAttachments]);

	const formatDate = useCallback(
		(date: Date) => {
			return convertDateStringI18n(date.toISOString(), t, i18n.language, { dateOnly: true });
		},
		[t, i18n.language]
	);

	const validateDateRange = useCallback(
		(start: Date | null, end: Date | null): string | null => {
			const lastDay = startOfDay(new Date());
			const isOutOfRange = (date: Date | null) => !!date && (date < GALLERY_MIN_DATE || startOfDay(date) > lastDay);
			if (isOutOfRange(start) || isOutOfRange(end)) {
				return t('gallery.validation.dateOutOfRange', { minDate: format(GALLERY_MIN_DATE, 'dd/MM/yyyy') });
			}

			if (!start && !end) return null;
			if (start && !end) return null;
			if (!start && end) return null;

			if (start && end) {
				const startDay = startOfDay(start);
				const endDay = startOfDay(end);

				if (startDay.getTime() > endDay.getTime()) {
					return t('gallery.validation.startDateBeforeEnd');
				}
			}

			return null;
		},
		[t]
	);

	const handleStartDateChange = useCallback(
		(date: Date | null) => {
			setStartDate(date);
			const error = validateDateRange(date, endDate);
			setDateValidationError(error);
		},
		[endDate, validateDateRange]
	);

	const handleEndDateChange = useCallback(
		(date: Date | null) => {
			setEndDate(date);
			const error = validateDateRange(startDate, date);
			setDateValidationError(error);
		},
		[startDate, validateDateRange]
	);

	const handleApplyDateFilter = useCallback(() => {
		const validationError = validateDateRange(startDate, endDate);
		if (validationError) {
			setDateValidationError(validationError);
			return;
		}

		if (!currentChannelId || !currentClanId) {
			return;
		}

		fetchGalleryView(!startDate && !endDate ? 'image' : mediaFilter, startDate, endDate);

		setDateValidationError(null);
		setIsDateDropdownOpen(false);
	}, [currentChannelId, currentClanId, startDate, endDate, mediaFilter, validateDateRange, fetchGalleryView]);

	const clearDateFilter = useCallback(() => {
		setStartDate(null);
		setEndDate(null);
		setDateValidationError(null);
		fetchGalleryView('image', null, null);
	}, [fetchGalleryView]);

	const handleMediaFilterChange = useCallback(
		(filter: MediaFilterType) => {
			if (filter === mediaFilter) return;
			setIsDateDropdownOpen(false);
			setMediaFilter(filter);
			if ((startDate || endDate) && !validateDateRange(startDate, endDate)) {
				fetchGalleryView(filter, startDate, endDate);
			}
		},
		[mediaFilter, startDate, endDate, validateDateRange, fetchGalleryView]
	);

	const getDateRangeText = useCallback(() => {
		if (!startDate && !endDate) return t('gallery.sentDate');

		const formatDateText = (date: Date) => format(date, 'dd/MM/yyyy');

		if (startDate && !endDate) return t('gallery.dateRange.from', { date: formatDateText(startDate) });
		if (!startDate && endDate) return t('gallery.dateRange.to', { date: formatDateText(endDate) });

		if (startDate && endDate) {
			if (isSameDay(startDate, endDate)) {
				return formatDateText(startDate);
			}

			return t('gallery.dateRange.range', {
				startDate: formatDateText(startDate),
				endDate: formatDateText(endDate)
			});
		}

		return t('gallery.sentDate');
	}, [startDate, endDate, t]);

	const handleImageClick = useCallback(
		async (attachment: AttachmentEntity) => {
			const state = getStore()?.getState();
			const currentClanId = selectCurrentClanId(state);
			const currentDm = selectCurrentDM(state);
			const currentChannelId = selectCurrentChannelId(state);
			const currentDmGroupId = currentDm?.id;
			const attachmentData = attachment;

			if (!attachmentData) return;

			const isRealClan = isRealClanId(currentClanId);
			const channelId = isRealClan ? (currentChannelId as string) : (currentDmGroupId as string);
			const sourceMessage =
				attachmentData.message_id && channelId ? selectMessageByMessageId(state, channelId, attachmentData.message_id) : undefined;
			if (isAttachmentPresignPendingForMessage(attachmentData.url, sourceMessage)) return;
			if (shouldHidePresignAttachment(attachmentData.url, sourceMessage)) return;

			const enhancedAttachmentData = {
				...attachmentData,
				create_time: attachmentData.create_time || new Date().toISOString()
			};

			dispatch(
				attachmentActions.setCurrentAttachment({
					...enhancedAttachmentData,
					id: generateAttachmentId(enhancedAttachmentData, enhancedAttachmentData.message_id as string),
					uploader: enhancedAttachmentData.uploader,
					create_time: enhancedAttachmentData.create_time
				})
			);

			dispatch(attachmentActions.setOpenModalAttachment(true));
			dispatch(attachmentActions.setAttachment(enhancedAttachmentData.url));

			if ((currentClanId && currentChannelId) || currentDmGroupId) {
				const clanId = isRealClan ? currentClanId : '0';
				dispatch(
					attachmentActions.setChannelAttachments({
						channelId,
						attachments: filteredAttachments.map((att) => mapChannelAttachmentsToEntity(att, channelId, clanId)),
						hasMoreBefore: hasMoreBeforeForTab,
						hasMoreAfter: false
					})
				);
			}
		},
		[dispatch, filteredAttachments, hasMoreBeforeForTab]
	);

	const handleJumpToMessage = useCallback(
		(attachment: AttachmentEntity) => {
			if (!attachment.message_id || !currentChannelId) return;
			if (isShowCanvas) dispatch(appActions.setIsShowCanvas(false));

			dispatch(
				messagesActions.jumpToMessage({
					clanId: currentClanId || '0',
					messageId: attachment.message_id,
					channelId: currentChannelId
				})
			);
			onClose();
		},
		[currentChannelId, currentClanId, dispatch, isShowCanvas, onClose]
	);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="absolute max-sm:fixed top-10 max-sm:top-[calc(3.5rem_+_var(--mz-audio-bar-h,0px))] max-sm:w-full right-0 rounded-xl dark:shadow-shadowBorder shadow-shadowInbox z-[9999] origin-top-right"
			data-e2e={generateE2eId('clan_page.modal.gallery')}
		>
			<div className="mz-glass-elevated flex bg-theme-setting-primary flex-col rounded-xl min-h-[400px] w-[480px] max-sm:h-[calc(100dvh_-_3.5rem_-_var(--mz-audio-bar-h,0px))] max-sm:min-h-0 max-sm:max-h-[calc(100dvh_-_3.5rem_-_var(--mz-audio-bar-h,0px))] max-sm:w-full sm:max-h-[80vh] lg:w-[540px] shadow-sm overflow-hidden">
				<div className="bg-theme-setting-nav flex flex-col p-[16px] shrink-0">
					<div className="flex flex-row items-center justify-between mb-3">
						<div className="flex flex-row items-center gap-4">
							<MezonIcon icon={MzIcons20.mzFileImage} className="text-[var(--mz-icon)]" />
							<span className="text-base font-semibold cursor-default">{t('gallery.title')}</span>
						</div>
						<button onClick={onClose} className="text-theme-primary-hover group/mzi">
							<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						</button>
					</div>
					<div className="flex flex-row items-center justify-between gap-4">
						<div className="flex gap-2">
							<button
								onClick={() => handleMediaFilterChange('image')}
								className={`px-3 py-1.5 text-sm rounded transition-colors ${
									mediaFilter === 'image'
										? 'bg-buttonPrimary text-white'
										: 'bg-theme-surface text-theme-primary hover:bg-theme-surface-hover'
								}`}
								data-e2e={generateE2eId('clan_page.modal.gallery.tab.image')}
							>
								{t('gallery.filters.images')}
							</button>
							<button
								onClick={() => handleMediaFilterChange('video')}
								className={`px-3 py-1.5 text-sm rounded transition-colors ${
									mediaFilter === 'video'
										? 'bg-buttonPrimary text-white'
										: 'bg-theme-surface text-theme-primary hover:bg-theme-surface-hover'
								}`}
								data-e2e={generateE2eId('clan_page.modal.gallery.tab.video')}
							>
								{t('gallery.filters.videos')}
							</button>
							<button
								onClick={() => handleMediaFilterChange('audio')}
								className={`px-3 py-1.5 text-sm rounded transition-colors ${
									mediaFilter === 'audio'
										? 'bg-buttonPrimary text-white'
										: 'bg-theme-surface text-theme-primary hover:bg-theme-surface-hover'
								}`}
								data-e2e={generateE2eId('clan_page.modal.gallery.tab.audio')}
							>
								{t('gallery.filters.audio')}
							</button>
						</div>
						<div>
							<button
								ref={refs.setReference}
								{...getReferenceProps()}
								className="flex items-center gap-2 px-3 py-1.5 bg-theme-surface text-sm text-theme-primary hover:bg-theme-surface-hover transition-colors focus:outline-none"
							>
								<span>{getDateRangeText()}</span>
								<MezonIcon
									icon={MzIcons16.mzChevronDown}
									className={`transition-transform ${isDateDropdownOpen ? 'rotate-180' : ''} text-[var(--mz-icon)]`}
								/>
							</button>

							{isDateDropdownOpen && (
								<FloatingPortal>
									<FloatingFocusManager context={context} modal={false}>
										<div
											ref={refs.setFloating}
											style={floatingStyles}
											{...getFloatingProps()}
											className="mz-glass-elevated bg-theme-surface rounded-lg shadow-lg z-[10000] p-4 border border-theme-border min-w-[300px]"
											data-floating-dropdown="true"
										>
											<div className="space-y-4">
												<div>
													<label className="block text-xs font-medium text-theme-secondary mb-2">
														{t('gallery.fromDate')}
													</label>
													<DatePicker
														label={t('gallery.fromDate')}
														selected={startDate}
														onChange={handleStartDateChange}
														onClear={() => handleStartDateChange(null)}
														onRangeError={(date) => setDateValidationError(validateDateRange(date, endDate))}
														minDate={GALLERY_MIN_DATE}
														maxDate={endDate && endDate < today ? endDate : today}
													/>
												</div>
												<div>
													<label className="block text-xs font-medium text-theme-secondary mb-2">
														{t('gallery.toDate')}
													</label>
													<DatePicker
														label={t('gallery.toDate')}
														selected={endDate}
														onChange={handleEndDateChange}
														onClear={() => handleEndDateChange(null)}
														onRangeError={(date) => setDateValidationError(validateDateRange(startDate, date))}
														minDate={startDate ?? GALLERY_MIN_DATE}
														maxDate={today}
													/>
												</div>

												{dateValidationError && (
													<div
														role="alert"
														className="text-red-500 text-xs bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800 rounded px-2 py-1"
													>
														{dateValidationError}
													</div>
												)}

												<div className="flex justify-between items-center">
													<button
														onClick={clearDateFilter}
														className="text-theme-secondary text-xs focus:outline-none hover:underline"
													>
														{t('gallery.buttons.clearAll')}
													</button>
													<button
														onPointerDown={(event) => {
															// Blurring the invalid draft would re-enable Apply before the click fires.
															if (dateValidationError) event.preventDefault();
														}}
														onClick={handleApplyDateFilter}
														disabled={!!dateValidationError}
														className={`px-3 py-1 text-xs rounded transition-colors ${
															dateValidationError
																? 'bg-gray-300 text-gray-500 cursor-not-allowed'
																: 'btn-primary btn-primary-hover text-white'
														}`}
													>
														{t('gallery.buttons.apply')}
													</button>
												</div>
											</div>
										</div>
									</FloatingFocusManager>
								</FloatingPortal>
							)}
						</div>
					</div>
				</div>

				<div className="flex flex-col gap-4 py-4 px-[16px] min-h-0 flex-1 overflow-hidden">
					{virtualData.length === 0 ? (
						<div className="flex flex-col items-center justify-center h-64 text-center">
							{isLoadingForTab || (hasMoreForTab && autofillsForTab && autofillRemaining > 0) ? (
								<div className="flex items-center justify-center py-4 text-theme-secondary text-sm">
									<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-theme-primary mr-2"></div>
									{t('gallery.loading.filterChange')}
								</div>
							) : !(autofillRemaining === 0 && !isDateDropdownOpen && hasMoreForTab && (!dedicatedFeed || !dedicatedExhausted)) ? (
								<>
									<MezonIcon
										icon={mediaFilter === 'audio' ? MzIcons48.mzFileAudio : MzIcons48.mzFileImage}
										className="text-[var(--mz-icon)] opacity-50 mb-4"
									/>
									<p className="text-theme-secondary text-sm">
										{startDate || endDate
											? t('gallery.emptyState.noMediaFilesDateRange')
											: mediaFilter === 'image'
												? t('gallery.emptyState.noImages')
												: mediaFilter === 'video'
													? t('gallery.emptyState.noVideos')
													: mediaFilter === 'audio'
														? t('gallery.emptyState.noAudio')
														: t('gallery.emptyState.noMediaFiles')}
									</p>
									{(startDate || endDate) && (
										<button
											onClick={clearDateFilter}
											className="text-theme-primary text-theme-primary-hover text-sm underline mt-2"
										>
											{t('gallery.buttons.clearDateFilter')}
										</button>
									)}
								</>
							) : null}
						</div>
					) : (
						<GalleryContent
							virtualData={virtualData}
							channelId={currentChannelId}
							handleImageClick={handleImageClick}
							handleJumpToMessage={handleJumpToMessage}
							formatDate={formatDate}
							mediaFilter={mediaFilter}
							onLoadMore={handleLoadMoreAttachments}
							isLoading={isLoadingForTab}
							hasMoreBefore={hasMoreBeforeForTab}
							hasMoreAfter={hasMoreAfterForTab}
							t={t}
							jumpLabel={tCommon('jumpTo')}
						/>
					)}
					{autofillRemaining === 0 && !isDateDropdownOpen && hasMoreForTab && !isLoadingForTab && (
						<div className="flex shrink-0 items-center justify-center pt-1">
							<button
								type="button"
								onClick={() => void handleLoadMoreAttachments(activeDirection)}
								className="px-3 py-1 text-xs rounded bg-theme-surface text-theme-primary hover:bg-theme-surface-hover transition-colors"
							>
								{t('screenShare:loadMore')}
							</button>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

interface GalleryAttachmentTileProps {
	attachment: AttachmentEntity;
	channelId: string;
	dateKey: string;
	attachmentIndex: number;
	onClick: (attachment: AttachmentEntity) => void;
	onJump: (attachment: AttachmentEntity) => void;
	t: TFunction<'channelTopbar'>;
	jumpLabel: string;
}

const GalleryAttachmentTile = React.memo(
	({ attachment, channelId, dateKey, attachmentIndex, onClick, onJump, t, jumpLabel }: GalleryAttachmentTileProps) => {
		const sourceMessage = useAppSelector((state) =>
			attachment.message_id && channelId ? selectMessageByMessageId(state, channelId, attachment.message_id) : undefined
		);
		const isPresignPending = isAttachmentPresignPendingForMessage(attachment.url, sourceMessage);
		const { signCdnUrl } = useCdnUrlSigner([attachment.url], channelId);
		const canJump = Boolean(channelId && attachment.message_id && attachment.message_id !== '0');
		const handleJump = useCallback(
			(event: React.MouseEvent<HTMLButtonElement>) => {
				event.stopPropagation();
				onJump(attachment);
			},
			[attachment, onJump]
		);

		const cacheKey = attachment.id || attachment.message_id || `${dateKey}-${attachment.url}-${attachmentIndex}`;
		const isVideo = isVideoAttachment(attachment.filetype, attachment.url);
		const isAudio = isAudioAttachment(attachment.filetype);

		if (isPresignPending) {
			return (
				<div
					key={cacheKey}
					className={`${isAudio ? 'h-[72px] w-[240px] max-w-full' : 'aspect-square'} rounded-lg bg-bgLightSecondary dark:bg-bgSecondary`}
				/>
			);
		}

		if (isAudio) {
			const jumpTitle = t('common:jumpToMessage');
			return (
				<div
					key={cacheKey}
					className="flex h-[72px] w-[240px] max-w-full flex-col justify-center gap-1.5 overflow-hidden rounded-lg bg-theme-surface px-2"
					data-e2e={generateE2eId('clan_page.modal.gallery.audio')}
				>
					<div className="flex min-w-0 items-center gap-1.5">
						<MezonIcon icon={MzIcons16.mzMusic} className="shrink-0 text-[var(--mz-icon-selected)]" />
						<p className="min-w-0 flex-1 truncate text-[10px] text-theme-primary" title={attachment.filename || ''}>
							{attachment.filename || t('gallery.audioFile')}
						</p>
						{canJump && (
							<button
								type="button"
								aria-label={jumpTitle}
								title={jumpTitle}
								onClick={handleJump}
								className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-item-hover text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]"
							>
								<MezonIcon icon={MzIcons16.mzArrowUpRight} />
							</button>
						)}
					</div>
					<GalleryAudioPlayer attachment={attachment} channelId={channelId} src={signCdnUrl(attachment.url || '')} t={t} />
				</div>
			);
		}

		return (
			<ImageWithLoading
				key={cacheKey}
				cacheKey={cacheKey}
				src={
					isVideo
						? signCdnUrl(attachment.url || '')
						: createImgproxyUrl(signCdnUrl(attachment.url || ''), { width: 120, height: 120, resizeType: 'fill' })
				}
				alt={attachment.filename || 'Media'}
				onClick={() => onClick(attachment)}
				onJump={canJump ? handleJump : undefined}
				jumpLabel={jumpLabel}
				isVideo={isVideo}
				filetype={attachment.filetype}
				t={t}
			/>
		);
	}
);

GalleryAttachmentTile.displayName = 'GalleryAttachmentTile';

interface GalleryAudioPlayerProps {
	attachment: AttachmentEntity;
	channelId: string;
	src: string;
	t: (key: string, options?: any) => string;
}

const GalleryAudioPlayer = ({ attachment, channelId, src, t }: GalleryAudioPlayerProps) => {
	const filename = attachment.filename || '';
	const id = getAudioTrackId(attachment.message_id, attachment.url || src);
	const status = useAppSelector((state) => selectAudioTrackStatus(state, id));
	const learnedDuration = useAppSelector((state) => selectLearnedAudioDuration(state, id));
	const isPlaying = status === 'playing' || status === 'loading';
	const active = isPlaying || status === 'paused';
	useEffect(() => holdAudioTrack(id), [id]);
	const track = useMemo<AudioTrack>(
		() => ({
			id,
			url: attachment.url || src,
			channelId,
			messageId: attachment.message_id,
			senderId: attachment.uploader,
			filename,
			size: Number(attachment.filesize) || undefined,
			kind: isVoiceMessageFile(filename) || isSoundStickerFile(attachment.filetype, filename) ? 'voice' : 'music'
		}),
		[id, attachment.url, channelId, attachment.message_id, attachment.uploader, attachment.filesize, attachment.filetype, filename, src]
	);
	const handleDownload = async () => {
		try {
			const response = await fetch(src);
			if (!response.ok) return;

			const blob = await response.blob();
			downloadBlob(blob, filename || `audio-file.${getAudioFileExtension(blob.type, src)}`);
		} catch (error) {
			console.error('Audio download failed:', error);
		}
	};

	return (
		<div className="flex w-full min-w-0 items-center gap-1.5">
			<button
				type="button"
				aria-label={t(isPlaying ? 'gallery.audioControls.pause' : 'gallery.audioControls.play')}
				title={t(isPlaying ? 'gallery.audioControls.pause' : 'gallery.audioControls.play')}
				onClick={() => src && toggleAudioTrack(track, src)}
				className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-bgSelectItem hover:bg-white/80"
			>
				<MezonIcon
					icon={isPlaying ? MzIcons16.mzPause : status === 'error' ? MzIcons16.mzRefresh : MzIcons16.mzPlay}
					className={isPlaying ? '' : 'ml-0.5'}
				/>
			</button>
			{active ? (
				<AudioSeekLine
					active={active}
					duration={learnedDuration}
					label={filename}
					onSeek={(seconds, relative) => seekAudioTrack(id, relative ? getAudioPosition() + seconds : seconds)}
				/>
			) : (
				<span className="block h-1 min-w-0 flex-1 rounded-full bg-[var(--border-primary)]" />
			)}
			<button
				type="button"
				aria-label={t('fileItem.download')}
				title={t('fileItem.download')}
				onClick={handleDownload}
				className="flex h-6 w-6 shrink-0 items-center justify-center text-theme-secondary hover:text-theme-primary"
			>
				<MezonIcon icon={MzIcons20.mzDownload} className="!h-4 !w-4" />
			</button>
		</div>
	);
};

interface GalleryContentProps {
	virtualData: VirtualDataItem[];
	channelId: string;
	handleImageClick: (attachment: AttachmentEntity) => void;
	handleJumpToMessage: (attachment: AttachmentEntity) => void;
	formatDate: (date: Date) => string;
	mediaFilter: MediaFilterType;
	onLoadMore?: (direction: 'before' | 'after') => void;
	isLoading?: boolean;
	hasMoreBefore?: boolean;
	hasMoreAfter?: boolean;
	t: TFunction<'channelTopbar'>;
	jumpLabel: string;
}

interface ImageWithLoadingProps {
	src: string;
	alt: string;
	className?: string;
	onClick?: () => void;
	cacheKey?: string;
	t: TFunction<'channelTopbar'>;
	onJump?: React.MouseEventHandler<HTMLButtonElement>;
	jumpLabel?: string;
	isVideo?: boolean;
	filetype?: string;
}

const ImageWithLoading = React.memo<ImageWithLoadingProps>(
	({ src, alt, className, onClick, cacheKey, t, isVideo, onJump, jumpLabel }) => {
		const [isLoading, setIsLoading] = useState(true);
		const [hasError, setHasError] = useState(false);
		const [isInView, setIsInView] = useState(!isVideo);
		const containerRef = useRef<HTMLDivElement>(null);
		const videoRef = useRef<HTMLVideoElement>(null);
		const { failed: isVideoFailed, handleError: handleVideoError } = useVideoSource(videoRef, src, !!isVideo && isInView, { preview: true });

		useEffect(() => {
			setIsLoading(true);
			setHasError(false);
		}, [src, cacheKey]);

		useEffect(() => {
			if (!isVideo || !containerRef.current) return;

			const observer = new IntersectionObserver(
				(entries) => {
					entries.forEach((entry) => {
						if (entry.isIntersecting) {
							setIsInView(true);
							observer.disconnect();
						}
					});
				},
				{
					rootMargin: '100px',
					threshold: 0.01
				}
			);

			observer.observe(containerRef.current);

			return () => {
				observer.disconnect();
			};
		}, [isVideo]);

		const handleLoad = () => {
			setIsLoading(false);
		};

		const handleError = () => {
			setIsLoading(false);
			setHasError(true);
		};

		return (
			<div ref={containerRef} className="mz-hover group/tile aspect-square relative cursor-pointer bg-theme-setting-nav" onClick={onClick}>
				{onJump && (
					<button
						type="button"
						aria-label={t('common:jumpToMessage')}
						onClick={onJump}
						className="absolute top-1.5 right-1.5 z-10 inline-flex items-center rounded-md bg-black/70 px-2 py-1 text-[10px] font-medium text-white opacity-0 shadow transition-opacity group-hover/tile:opacity-100 focus-visible:opacity-100 hover:bg-black/90 [@media(hover:none)]:opacity-100"
					>
						<span>{jumpLabel}</span>
					</button>
				)}
				{isLoading && !isVideoFailed && (
					<div className="absolute inset-0 bg-gray-200 dark:bg-gray-700 flex items-center justify-center">
						<MezonIcon icon={MzIcons32.mzImage} className="text-gray-400 dark:text-gray-500" />
					</div>
				)}

				{(hasError || isVideoFailed) && (
					<div className="absolute inset-0 bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
						<div className="text-center">
							<MezonIcon icon={MzIcons32.mzWarning} className="text-gray-400 dark:text-gray-500 mx-auto mb-1" />
							<span className="text-xs text-gray-500">{t('gallery.imageError') || 'Error'}</span>
						</div>
					</div>
				)}

				{isVideo ? (
					<div className="relative w-full h-full bg-gray-900">
						{isInView ? (
							<video
								ref={videoRef}
								className={`w-full h-full object-cover ${isLoading ? 'opacity-0' : 'opacity-100'} ${className ?? ''}`}
								onLoadedData={handleLoad}
								onError={handleVideoError}
								preload="metadata"
								muted
								playsInline
								data-e2e={generateE2eId('clan_page.modal.gallery.video')}
							/>
						) : (
							<div className="w-full h-full bg-gray-800" />
						)}
						<div className="absolute inset-0 flex items-center justify-center pointer-events-none">
							<div className="bg-black bg-opacity-60 rounded-full p-3">
								<MezonIcon icon={MzIcons32.mzPlay} className="text-white" />
							</div>
						</div>
					</div>
				) : (
					<img
						src={src}
						alt={alt}
						className={`w-full h-full object-cover ${isLoading ? 'opacity-0' : 'opacity-100'} ${className ?? ''}`}
						onLoad={handleLoad}
						onError={handleError}
						data-e2e={generateE2eId('clan_page.modal.gallery.image')}
					/>
				)}
			</div>
		);
	},
	(prevProps, nextProps) => {
		if (prevProps.cacheKey && nextProps.cacheKey) {
			return prevProps.cacheKey === nextProps.cacheKey && prevProps.onJump === nextProps.onJump && prevProps.jumpLabel === nextProps.jumpLabel;
		}
		return (
			prevProps.src === nextProps.src &&
			prevProps.alt === nextProps.alt &&
			prevProps.className === nextProps.className &&
			prevProps.cacheKey === nextProps.cacheKey &&
			prevProps.isVideo === nextProps.isVideo &&
			prevProps.onJump === nextProps.onJump &&
			prevProps.jumpLabel === nextProps.jumpLabel &&
			prevProps.filetype === nextProps.filetype &&
			prevProps.t === nextProps.t
		);
	}
);

ImageWithLoading.displayName = 'ImageWithLoading';

const GalleryContent = ({
	virtualData,
	channelId,
	handleImageClick,
	handleJumpToMessage,
	formatDate,
	mediaFilter,
	onLoadMore,
	isLoading = false,
	hasMoreBefore = false,
	hasMoreAfter = false,
	t,
	jumpLabel
}: GalleryContentProps) => {
	const [isLoadingMore, setIsLoadingMore] = useState(false);
	const lastVirtualDataLength = useRef<number>(0);

	useEffect(() => {
		lastVirtualDataLength.current = virtualData.length;
	}, [virtualData.length]);

	useEffect(() => {
		if (isLoadingMore && !isLoading) {
			setIsLoadingMore(false);
		}
	}, [isLoading, isLoadingMore]);

	return (
		<InfiniteScroll
			className="h-full overflow-y-auto thread-scroll"
			items={virtualData}
			itemSelector=".gallery-item"
			cacheBuster={virtualData.length}
			noScrollRestore={false}
			noScrollRestoreOnTop={false}
			onLoadMore={({ direction }) => {
				if (isLoadingMore || isLoading) {
					return;
				}
				if (!onLoadMore) return;
				setIsLoadingMore(true);
				onLoadMore(direction === LoadMoreDirection.Backwards ? 'before' : 'after');
			}}
		>
			{hasMoreBefore && (isLoadingMore || isLoading) && (
				<div className="flex items-center justify-center py-4 text-theme-secondary text-sm">
					<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-theme-primary mr-2"></div>
					{t('gallery.loading.olderImages')}
				</div>
			)}

			<div className="px-4 py-4 space-y-6">
				{virtualData.map((item, _index) => {
					if (item.type === 'dateHeader') {
						return (
							<div key={`${item.dateKey}-header`} className="flex items-center gap-3">
								<h3 className="text-base font-semibold text-theme-primary">{formatDate(item.date)}</h3>
								<div className="flex-1 h-px bg-theme-border"></div>
								<span className="text-xs text-theme-secondary">{t('gallery.filesCount', { count: item.count })}</span>
							</div>
						);
					}

					if (item.type === 'imagesGrid') {
						return (
							<div
								key={`${item.dateKey}-grid`}
								className={`gallery-item grid ${mediaFilter === 'audio' ? 'grid-cols-2' : 'grid-cols-3'} gap-3`}
							>
								{item.attachments.map((attachment: AttachmentEntity, attachmentIndex: number) => (
									<GalleryAttachmentTile
										key={attachment.id || attachment.message_id || `${item.dateKey}-${attachment.url}-${attachmentIndex}`}
										attachment={attachment}
										channelId={channelId}
										dateKey={item.dateKey}
										attachmentIndex={attachmentIndex}
										onClick={handleImageClick}
										onJump={handleJumpToMessage}
										t={t}
										jumpLabel={jumpLabel}
									/>
								))}
							</div>
						);
					}

					return null;
				})}
			</div>

			{hasMoreAfter && (isLoadingMore || isLoading) && (
				<div className="flex items-center justify-center py-4 text-theme-secondary text-sm">
					<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-theme-primary mr-2"></div>
					{t('gallery.loading.newerImages')}
				</div>
			)}
		</InfiniteScroll>
	);
};
