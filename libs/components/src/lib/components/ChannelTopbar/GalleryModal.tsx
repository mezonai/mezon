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
import type { AttachmentEntity } from '@mezon/store';
import {
	attachmentActions,
	galleryActions,
	getStore,
	mapChannelAttachmentsToEntity,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectCurrentDM,
	selectGalleryAttachmentsByChannel,
	selectGalleryPaginationByChannel,
	selectMessageByMessageId,
	selectMessageEntitiesByChannelId,
	useAppDispatch,
	useAppSelector,
	type MediaFilterType
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24, MzIcons32 } from '@mezon/ui';
import {
	EMimeTypes,
	ETypeLinkMedia,
	LoadMoreDirection,
	convertDateStringI18n,
	createImgproxyUrl,
	generateAttachmentId,
	generateE2eId,
	isAttachmentPresignPendingForMessage,
	isMediaTypeNotSupported,
	isRealClanId,
	isTranscodedVideoContainer,
	shouldHidePresignAttachment
} from '@mezon/utils';
import { clamp, endOfDay, format, getUnixTime, isSameDay, startOfDay } from 'date-fns';

import type { RefObject } from 'react';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useVideoSource } from '../MessageWithUser/useVideoSource';
import InfiniteScroll from './InfiniteScroll';

const DatePickerWrapper = lazy(() => import('../ChannelList/EventChannelModal/ModalCreate/DatePickerWrapper'));

const DatePickerPlaceholder = () => <div className="w-full h-[32px] bg-theme-surface animate-pulse rounded"></div>;

const GALLERY_MIN_DATE = new Date(2020, 0, 1);
const GALLERY_PAGE_LIMIT = 50;

const isVideoAttachment = (filetype?: string, url?: string) =>
	Boolean(
		(filetype?.startsWith(ETypeLinkMedia.VIDEO_PREFIX) && !filetype?.endsWith(ETypeLinkMedia.VIDEO_TS_FILE)) || isTranscodedVideoContainer(url)
	);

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
	const [isShowGallery, setIsShowGallery] = useState<boolean>(false);
	const dispatch = useAppDispatch();
	const { channelId: currentChannelId, clanId: currentClanId } = useGalleryTarget();
	const galleryRef = useRef<HTMLDivElement | null>(null);
	const openRequestIdRef = useRef(0);

	useEffect(() => {
		openRequestIdRef.current += 1;
		setIsShowGallery(false);
	}, [currentClanId, currentChannelId]);

	useEffect(() => {
		return () => {
			openRequestIdRef.current += 1;
		};
	}, []);

	const handleShowGallery = async () => {
		if (isShowGallery) {
			openRequestIdRef.current += 1;
			setIsShowGallery(false);
			return;
		}
		if (!currentChannelId) return;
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
		setIsShowGallery(true);
	};

	const handleClose = useCallback(() => {
		openRequestIdRef.current += 1;
		setIsShowGallery(false);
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
	const dispatch = useAppDispatch();
	const { channelId: currentChannelId, clanId: currentClanId } = useGalleryTarget();
	const attachments = useAppSelector((state) => selectGalleryAttachmentsByChannel(state, currentChannelId));
	const paginationState = useAppSelector((state) => selectGalleryPaginationByChannel(state, currentChannelId));
	const messageEntities = useAppSelector((state) => selectMessageEntitiesByChannelId(state, currentChannelId));
	const [startDate, setStartDate] = useState<Date | null>(null);
	const [endDate, setEndDate] = useState<Date | null>(null);
	const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false);
	const [dateValidationError, setDateValidationError] = useState<string | null>(null);
	const [mediaFilter, setMediaFilter] = useState<MediaFilterType>('image');
	const today = new Date();

	const modalRef = useRef<HTMLDivElement>(null);

	const rangeAttachments = useMemo(() => {
		if (!attachments || attachments.length === 0) return [];

		let listAttach = [...attachments];

		if (mediaFilter === 'image') {
			listAttach = listAttach.filter((att) => att.filetype?.startsWith(ETypeLinkMedia.IMAGE_PREFIX) || att.filetype === EMimeTypes.sticker);
		} else if (mediaFilter === 'video') {
			listAttach = listAttach.filter((att) => isVideoAttachment(att.filetype, att.url));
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
		if (!isDateDropdownOpen) return;

		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Element;

			if (target.closest('.react-datepicker') || target.closest('.react-datepicker-popper') || target.closest('[class*="react-datepicker"]')) {
				return;
			}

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

	// Opening, switching tab, applying or clearing a range all start a new view: the 'initial' fetch replaces the list.
	const fetchGalleryView = useCallback(
		(filter: MediaFilterType, start: Date | null, end: Date | null) => {
			if (!currentChannelId) return;
			const { after, before } = getRangeBounds(start, end);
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
			if (paginationState.isLoading || !currentChannelId) {
				return;
			}

			if (direction === 'before' && !paginationState.hasMoreBefore) {
				return;
			}
			if (direction === 'after' && !paginationState.hasMoreAfter) {
				return;
			}
			dispatch(galleryActions.setGalleryLoading({ channelId: currentChannelId, isLoading: true }));

			try {
				// Page from the edge of what the current view shows; the raw list may also hold new socket items or the other media type.
				const edge = direction === 'before' ? rangeAttachments[rangeAttachments.length - 1] : rangeAttachments[0];
				const cursor = edge?.create_time_seconds ? Number(edge.create_time_seconds) : undefined;
				const range = getRangeBounds(startDate, endDate);

				await dispatch(
					galleryActions.fetchGalleryAttachments({
						clanId: currentClanId,
						channelId: currentChannelId,
						fileType: mediaFilter,
						mediaFilter,
						limit: paginationState.limit,
						direction,
						before: direction === 'before' ? (cursor ?? range.before) : range.before,
						after: direction === 'after' ? (cursor ?? range.after) : range.after
					})
				);
			} catch (error) {
				console.error('Error loading more attachments:', error);
				dispatch(galleryActions.setGalleryLoading({ channelId: currentChannelId, isLoading: false }));
			}
		},
		[
			paginationState.isLoading,
			paginationState.limit,
			paginationState.hasMoreBefore,
			paginationState.hasMoreAfter,
			currentChannelId,
			currentClanId,
			rangeAttachments,
			startDate,
			endDate,
			mediaFilter,
			dispatch
		]
	);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			const target = event.target as Element;

			if (
				target.closest('[data-floating-dropdown="true"]') ||
				target.closest('.react-datepicker') ||
				target.closest('.react-datepicker-popper')
			) {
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
			// min/max only restrict the picker popup; a typed date (e.g. 1960) still gets through.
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

		fetchGalleryView(mediaFilter, startDate, endDate);

		setDateValidationError(null);
		setIsDateDropdownOpen(false);
	}, [currentChannelId, currentClanId, startDate, endDate, mediaFilter, validateDateRange, fetchGalleryView]);

	const clearDateFilter = useCallback(() => {
		setStartDate(null);
		setEndDate(null);
		setDateValidationError(null);
		fetchGalleryView(mediaFilter, null, null);
	}, [mediaFilter, fetchGalleryView]);

	const handleMediaFilterChange = useCallback(
		(filter: MediaFilterType) => {
			if (filter === mediaFilter) return;
			setMediaFilter(filter);
			fetchGalleryView(filter, startDate, endDate);
		},
		[mediaFilter, startDate, endDate, fetchGalleryView]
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
						hasMoreBefore: paginationState.hasMoreBefore,
						hasMoreAfter: false
					})
				);
			}
		},
		[dispatch, filteredAttachments, paginationState.hasMoreBefore]
	);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="absolute top-10 right-0 max-md:fixed max-md:top-14 max-md:left-3 max-md:right-3 z-[9999] origin-top-right text-theme-primary"
			data-e2e={generateE2eId('clan_page.modal.gallery')}
		>
			<div className="mz-glass-elevated flex flex-col w-full md:w-[500px] lg:w-[540px] max-md:w-auto min-h-[420px] max-h-[80vh] max-sm:h-[calc(100dvh-4.5rem)] max-sm:min-h-0 rounded-xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_16px_40px_rgba(0,0,0,0.36))] overflow-hidden">
				<div className="flex flex-row items-center justify-between gap-3 px-4 h-[52px] shrink-0 bg-theme-setting-nav border-b border-color-primary">
					<div className="flex flex-row items-center gap-2.5 shrink-0">
						<MezonIcon icon={MzIcons20.mzFileImage} className="shrink-0 text-[var(--mz-icon-selected,var(--mz-icon))]" />
						<span className="text-[15px] font-semibold text-theme-primary-active whitespace-nowrap cursor-default">
							{t('gallery.title')}
						</span>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)] transition-colors cursor-pointer"
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<div className="bg-theme-setting-nav border-b border-color-primary flex flex-row items-center justify-between gap-3 px-4 py-2.5 shrink-0">
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => handleMediaFilterChange('image')}
							className={`h-8 px-3 rounded-lg text-xs transition-colors cursor-pointer ${
								mediaFilter === 'image'
									? 'btn-primary btn-primary-hover font-semibold'
									: 'border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active font-medium'
							}`}
							data-e2e={generateE2eId('clan_page.modal.gallery.tab.image')}
						>
							{t('gallery.filters.images')}
						</button>
						<button
							type="button"
							onClick={() => handleMediaFilterChange('video')}
							className={`h-8 px-3 rounded-lg text-xs transition-colors cursor-pointer ${
								mediaFilter === 'video'
									? 'btn-primary btn-primary-hover font-semibold'
									: 'border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active font-medium'
							}`}
							data-e2e={generateE2eId('clan_page.modal.gallery.tab.video')}
						>
							{t('gallery.filters.videos')}
						</button>
					</div>
					<div>
						<button
							type="button"
							ref={refs.setReference}
							{...getReferenceProps()}
							className="h-8 px-3 inline-flex items-center gap-2 rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-xs font-medium text-theme-primary-active transition-colors focus:outline-none cursor-pointer"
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
										className="mz-glass-elevated bg-theme-contexify rounded-xl [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.36))] z-[10000] p-4 border border-theme-primary min-w-[300px] text-theme-primary"
										data-floating-dropdown="true"
									>
										<div className="space-y-4">
											<div>
												<label className="block text-xs font-medium text-theme-muted mb-1.5">{t('gallery.fromDate')}</label>
												<Suspense fallback={<DatePickerPlaceholder />}>
													<DatePickerWrapper
														className={`w-full bg-theme-input border rounded-lg px-3 py-2 text-sm text-theme-primary-active outline-none dark:[color-scheme:dark] ${
															dateValidationError ? 'border-[var(--mz-danger)]' : 'border-color-primary'
														}`}
														wrapperClassName="w-full"
														selected={startDate}
														onChange={handleStartDateChange}
														onClear={() => handleStartDateChange(null)}
														dateFormat="dd/MM/yyyy"
														minDate={GALLERY_MIN_DATE}
														maxDate={endDate && endDate < today ? endDate : today}
													/>
												</Suspense>
											</div>
											<div>
												<label className="block text-xs font-medium text-theme-muted mb-1.5">{t('gallery.toDate')}</label>
												<Suspense fallback={<DatePickerPlaceholder />}>
													<DatePickerWrapper
														className={`w-full bg-theme-input border rounded-lg px-3 py-2 text-sm text-theme-primary-active outline-none dark:[color-scheme:dark] ${
															dateValidationError ? 'border-[var(--mz-danger)]' : 'border-color-primary'
														}`}
														wrapperClassName="w-full"
														selected={endDate}
														onChange={handleEndDateChange}
														onClear={() => handleEndDateChange(null)}
														dateFormat="dd/MM/yyyy"
														minDate={startDate ?? GALLERY_MIN_DATE}
														maxDate={today}
													/>
												</Suspense>
											</div>

											{dateValidationError && (
												<div className="text-[var(--mz-danger)] text-xs bg-[color-mix(in_srgb,var(--mz-danger)_12%,transparent)] border border-[color-mix(in_srgb,var(--mz-danger)_32%,transparent)] rounded-lg px-2.5 py-1.5">
													{dateValidationError}
												</div>
											)}

											<div className="flex justify-between items-center pt-1">
												<button
													type="button"
													onClick={clearDateFilter}
													className="text-theme-muted text-xs focus:outline-none hover:underline cursor-pointer"
												>
													{t('gallery.buttons.clearAll')}
												</button>
												<button
													type="button"
													onClick={handleApplyDateFilter}
													disabled={!!dateValidationError}
													className={`h-8 px-3.5 text-xs font-semibold rounded-lg transition-colors ${
														dateValidationError
															? 'bg-theme-input text-theme-muted cursor-not-allowed'
															: 'btn-primary btn-primary-hover cursor-pointer'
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

				<div className="flex flex-col gap-4 py-3 px-4 min-h-0 flex-1 overflow-hidden">
					{virtualData.length === 0 ? (
						<div className="flex flex-1 flex-col items-center justify-center min-h-[280px] px-8 py-10 text-center">
							<div
								className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-theme-primary bg-theme-setting-nav text-[var(--mz-accent-ink,var(--mz-accent))]"
								aria-hidden
							>
								<MezonIcon icon={MzIcons24.mzFileImage} />
							</div>
							<h2 className="text-lg font-semibold text-theme-primary-active mb-1.5">{t('gallery.title')}</h2>
							<p className="text-sm leading-relaxed text-theme-muted max-w-[320px]">
								{mediaFilter === 'image'
									? t('gallery.emptyState.noImages')
									: mediaFilter === 'video'
										? t('gallery.emptyState.noVideos')
										: startDate || endDate
											? t('gallery.emptyState.noMediaFilesDateRange')
											: t('gallery.emptyState.noMediaFiles')}
							</p>
							{(startDate || endDate) && (
								<button
									type="button"
									onClick={clearDateFilter}
									className="mt-5 h-9 px-4 inline-flex items-center justify-center rounded-lg btn-primary btn-primary-hover text-sm font-semibold transition-colors cursor-pointer"
								>
									{t('gallery.buttons.clearDateFilter')}
								</button>
							)}
						</div>
					) : (
						<GalleryContent
							virtualData={virtualData}
							channelId={currentChannelId}
							handleImageClick={handleImageClick}
							formatDate={formatDate}
							onLoadMore={handleLoadMoreAttachments}
							isLoading={paginationState.isLoading}
							hasMoreBefore={paginationState.hasMoreBefore}
							hasMoreAfter={paginationState.hasMoreAfter}
							t={t}
						/>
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
	t: (key: string, options?: any) => string;
}

const GalleryAttachmentTile = React.memo(({ attachment, channelId, dateKey, attachmentIndex, onClick, t }: GalleryAttachmentTileProps) => {
	const sourceMessage = useAppSelector((state) =>
		attachment.message_id && channelId ? selectMessageByMessageId(state, channelId, attachment.message_id) : undefined
	);
	const isPresignPending = isAttachmentPresignPendingForMessage(attachment.url, sourceMessage);
	const { signCdnUrl } = useCdnUrlSigner([attachment.url], channelId);

	const cacheKey = attachment.id || attachment.message_id || `${dateKey}-${attachment.url}-${attachmentIndex}`;
	const isVideo = isVideoAttachment(attachment.filetype, attachment.url);

	if (isPresignPending) {
		return <div key={cacheKey} className="aspect-square rounded-lg bg-theme-setting-nav" />;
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
			isVideo={isVideo}
			filetype={attachment.filetype}
			t={t}
		/>
	);
});

GalleryAttachmentTile.displayName = 'GalleryAttachmentTile';

interface GalleryContentProps {
	virtualData: VirtualDataItem[];
	channelId: string;
	handleImageClick: (attachment: AttachmentEntity) => void;
	formatDate: (date: Date) => string;
	onLoadMore?: (direction: 'before' | 'after') => void;
	isLoading?: boolean;
	hasMoreBefore?: boolean;
	hasMoreAfter?: boolean;
	t: (key: string, options?: any) => string;
}

interface ImageWithLoadingProps {
	src: string;
	alt: string;
	className?: string;
	onClick?: () => void;
	cacheKey?: string;
	t?: (key: string, options?: any) => string;
	isVideo?: boolean;
	filetype?: string;
}

const ImageWithLoading = React.memo<ImageWithLoadingProps>(
	({ src, alt, className, onClick, cacheKey, t, isVideo }) => {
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
			<div ref={containerRef} className="mz-hover aspect-square relative cursor-pointer rounded-lg overflow-hidden bg-theme-setting-nav" onClick={onClick}>
				{isLoading && !isVideoFailed && (
					<div className="absolute inset-0 bg-theme-setting-nav flex items-center justify-center">
						<MezonIcon icon={MzIcons32.mzImage} className="text-[var(--mz-icon)] opacity-60" />
					</div>
				)}

				{(hasError || isVideoFailed) && (
					<div className="absolute inset-0 bg-theme-setting-nav flex items-center justify-center">
						<div className="text-center">
							<MezonIcon icon={MzIcons32.mzWarning} className="text-[var(--mz-icon)] mx-auto mb-1" />
							<span className="text-xs text-theme-muted">{t?.('gallery.imageError') || 'Error'}</span>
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
			return prevProps.cacheKey === nextProps.cacheKey;
		}
		return (
			prevProps.src === nextProps.src &&
			prevProps.alt === nextProps.alt &&
			prevProps.className === nextProps.className &&
			prevProps.cacheKey === nextProps.cacheKey &&
			prevProps.isVideo === nextProps.isVideo &&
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
	formatDate,
	onLoadMore,
	isLoading = false,
	hasMoreBefore = false,
	hasMoreAfter = false,
	t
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
				<div className="flex items-center justify-center py-4 text-theme-muted text-sm">
					<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[var(--mz-accent,var(--button-theme-primary))] mr-2" />
					{t('gallery.loading.olderImages')}
				</div>
			)}

			<div className="py-2 space-y-5">
				{virtualData.map((item, _index) => {
					if (item.type === 'dateHeader') {
						return (
							<div key={`${item.dateKey}-header`} className="flex items-center gap-3">
								<h3 className="text-sm font-semibold text-theme-primary-active">{formatDate(item.date)}</h3>
								<div className="flex-1 h-px bg-[var(--border-theme-primary)]" />
								<span className="text-xs text-theme-muted">{t('gallery.filesCount', { count: item.count })}</span>
							</div>
						);
					}

					if (item.type === 'imagesGrid') {
						return (
							<div key={`${item.dateKey}-grid`} className="gallery-item grid grid-cols-3 gap-2.5">
								{item.attachments.map((attachment: AttachmentEntity, attachmentIndex: number) => (
									<GalleryAttachmentTile
										key={attachment.id || attachment.message_id || `${item.dateKey}-${attachment.url}-${attachmentIndex}`}
										attachment={attachment}
										channelId={channelId}
										dateKey={item.dateKey}
										attachmentIndex={attachmentIndex}
										onClick={handleImageClick}
										t={t}
									/>
								))}
							</div>
						);
					}

					return null;
				})}
			</div>

			{hasMoreAfter && (isLoadingMore || isLoading) && (
				<div className="flex items-center justify-center py-4 text-theme-muted text-sm">
					<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[var(--mz-accent,var(--button-theme-primary))] mr-2" />
					{t('gallery.loading.newerImages')}
				</div>
			)}
		</InfiniteScroll>
	);
};
