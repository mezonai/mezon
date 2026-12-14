import { autoUpdate, flip, FloatingPortal, offset, shift, useClick, useDismiss, useFloating, useInteractions } from '@floating-ui/react';
import { useAppNavigation, useAuth, usePermissionChecker } from '@mezon/core';
import type { EventManagementEntity } from '@mezon/store';
import {
	addUserEvent,
	deleteUserEvent,
	eventManagementActions,
	selectChannelById,
	selectChannelFirst,
	selectMeetRoomByEventId,
	selectMemberClanByUserId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl, EEventStatus, EPermission, generateE2eId, ONE_MINUTE_MS, OptionEvent } from '@mezon/utils';
import type { ApiUserEventRequest } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import Tooltip from 'rc-tooltip';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { AvatarImage } from '../../../AvatarImage/AvatarImage';
import ButtonCopy from '../../../ButtonSwitchCustom/CopyButtonComponent';
import ModalInvite from '../../../ListMemberInvite/modalInvite';
import { UserAvatarFrame } from '../../../ProfileBadges';
import { renderDescriptionWithLinks } from '../eventHelper';
import { createI18nTimeFormatter } from '../timeFomatEvent';
import ModalDelEvent from './modalDelEvent';
import ModalShareEvent from './modalShareEvent';
import PanelEventItem from './panelEventItem';

export type ItemEventManagementProps = {
	reviewDescription?: string;
	option: string;
	topic: string;
	voiceChannel: string;
	titleEvent: string;
	address?: string;
	logo?: string;
	logoRight?: string;
	start?: string;
	end?: string;
	event?: EventManagementEntity;
	isReviewEvent?: boolean;
	openModelUpdate?: () => void;
	onEventUpdateId?: (id: string) => void;
	textChannelId?: string;
	onClose: () => void;
	isPrivate?: boolean;
};

const ItemEventManagement = (props: ItemEventManagementProps) => {
	const {
		topic,
		voiceChannel,
		reviewDescription,
		option,
		address,
		logo,
		logoRight,
		start,
		event,
		isReviewEvent,
		openModelUpdate,
		onEventUpdateId,
		textChannelId,
		onClose,
		isPrivate
	} = props;
	const isChannelEvent = textChannelId && textChannelId !== '0';
	const isPrivateEvent = !isChannelEvent && ((!isReviewEvent && event?.is_external) || (isReviewEvent && isPrivate));
	const isClanEvent = !isChannelEvent && ((!isReviewEvent && !event?.is_external) || (isReviewEvent && !isPrivate));
	const { t, i18n } = useTranslation(['eventMenu', 'eventCreator']);
	const dispatch = useAppDispatch();

	const formatTimeI18n = useMemo(() => createI18nTimeFormatter(i18n.language), [i18n.language]);
	const channelFirst = useSelector(selectChannelFirst);
	const channelVoice = useAppSelector((state) => selectChannelById(state, voiceChannel ?? '')) || {};
	const canViewVoice = Boolean(channelVoice?.channel_id);
	const isPrivateVoice = Boolean(channelVoice?.channel_private) || (Boolean(voiceChannel) && !canViewVoice);
	const voiceIcon = isPrivateVoice ? MzIcons20.mzSpeakerLock : MzIcons20.mzSpeaker;
	const voiceLabel = canViewVoice || !voiceChannel ? channelVoice?.channel_label : t('eventCreator:eventDetail.privateChannel');
	const textChannel = useAppSelector((state) => selectChannelById(state, textChannelId ?? '')) || {};
	const isThread = textChannel?.type === ChannelType.CHANNEL_TYPE_THREAD;
	const userCreate = useAppSelector((state) => selectMemberClanByUserId(state, event?.creator_id || ''));
	const [isClanOwner] = usePermissionChecker([EPermission.clanOwner]);
	const checkOptionVoice = useMemo(() => option === OptionEvent.OPTION_SPEAKER, [option]);
	const checkOptionLocation = useMemo(() => option === OptionEvent.OPTION_LOCATION, [option]);

	const [openPanel, setOpenPanel] = useState(false);
	const [openModalDelEvent, setOpenModalDelEvent] = useState(false);
	const [openModalShare, setOpenModalShare] = useState(false);

	const { refs, floatingStyles, context } = useFloating({
		open: openPanel,
		onOpenChange: setOpenPanel,
		placement: 'bottom-start',
		strategy: 'fixed',
		middleware: [offset(8), flip(), shift({ padding: 8 })],
		whileElementsMounted: autoUpdate
	});

	const click = useClick(context);
	const dismiss = useDismiss(context, { escapeKey: true, outsidePress: true });
	const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

	const getPrivateMeetingRoom = useAppSelector((state) => selectMeetRoomByEventId(state, event?.id as string));
	const eventIsUpcomming = event?.event_status === EEventStatus.UPCOMING;
	const eventIsOngoing = event?.event_status === EEventStatus.ONGOING;

	const actualEventStatus = useMemo(() => {
		if (!event?.start_time_seconds) return { isUpcoming: eventIsUpcomming, isOngoing: eventIsOngoing };

		const startTime = event.start_time_seconds * 1000;
		const currentTime = Date.now();
		const endTime = event.end_time_seconds ? event.end_time_seconds * 1000 : startTime + 2 * 60 * 60 * 1000;

		const isActuallyUpcoming = (startTime - currentTime) / ONE_MINUTE_MS <= 10;
		const isActuallyOngoing = currentTime >= startTime && currentTime <= endTime;

		return {
			isUpcoming: isActuallyUpcoming,
			isOngoing: isActuallyOngoing
		};
	}, [event?.start_time_seconds, event?.end_time_seconds, eventIsUpcomming, eventIsOngoing]);

	const externalLink = event?.meet_room?.external_link || getPrivateMeetingRoom?.external_link;
	const hasLink = Boolean(externalLink);

	const link = useMemo(() => {
		if (isPrivateEvent) {
			return `${process.env.NX_CHAT_APP_REDIRECT_URI}${externalLink}`;
		}
		return `${process.env.NX_CHAT_APP_REDIRECT_URI}/chat/clans/${event?.clan_id}/channels/${event?.channel_voice_id || event?.channel_id}`;
	}, []);

	const handleCopyLink = useCallback(() => {
		navigator.clipboard.writeText(link).catch((err) => {
			toast.error(err?.message || 'Failed to copy link.');
		});
		setOpenPanel(false);
	}, [link]);

	const handleOpenLink = useCallback(() => {
		window.open(link, '_blank', 'noopener,noreferrer');
	}, [link]);

	const [openInviteClanModal, closeInviteClanModal] = useModal(() => (
		<ModalInvite onClose={closeInviteClanModal} open={true} isInviteExternalCalling={true} privateRoomLink={link} />
	));

	const handleInvite = useCallback(() => {
		openInviteClanModal();
	}, []);

	const handleStopPropagation = (e: any) => {
		e.stopPropagation();
	};

	const timeUntilEvent = useMemo(() => {
		if (!event?.start_time_seconds || !actualEventStatus.isUpcoming) return null;

		const startTime = event.start_time_seconds * 1000;
		const currentTime = Date.now();
		const timeDiff = startTime - currentTime;
		const minutesLeft = Math.ceil(timeDiff / ONE_MINUTE_MS);
		if (minutesLeft <= 10 && minutesLeft > 0) {
			return minutesLeft === 1 ? t('countdown.joinIn_one') : t('countdown.joinIn_other', { count: minutesLeft });
		}

		return null;
	}, [event?.start_time_seconds, actualEventStatus.isUpcoming, t]);

	const cssEventIconStatus = useMemo(() => {
		if (actualEventStatus.isOngoing) return 'text-[var(--mz-online)]';
		if (actualEventStatus.isUpcoming && timeUntilEvent) return 'text-[var(--mz-accent-ink,var(--mz-accent))]';
		return '';
	}, [actualEventStatus.isOngoing, actualEventStatus.isUpcoming, timeUntilEvent]);

	const cssEventLabelStatus = useMemo(() => {
		if (actualEventStatus.isOngoing) return 'text-theme-primary-active';
		if (actualEventStatus.isUpcoming && timeUntilEvent) return 'text-[var(--mz-accent-ink,var(--mz-accent))]';
		return '';
	}, [actualEventStatus.isOngoing, actualEventStatus.isUpcoming, timeUntilEvent]);

	const { toChannelPage, navigate } = useAppNavigation();

	const redirectToVoice = () => {
		if (channelVoice) {
			const channelUrl = toChannelPage(channelVoice.channel_id as string, channelVoice.clan_id as string);
			navigate(channelUrl);
			onClose();
		}
	};

	const canOpenTextChannel = !isReviewEvent && Boolean(textChannel?.channel_id);
	const isPrivateTextChannel = Boolean(textChannel?.channel_private);
	const textChannelIcon = isThread
		? isPrivateTextChannel
			? MzIcons20.mzThreadPrivate
			: MzIcons20.mzThread
		: isPrivateTextChannel
			? MzIcons20.mzChannelPrivate
			: MzIcons20.mzChannel;

	const redirectToTextChannel = () => {
		if (!canOpenTextChannel) return;
		navigate(toChannelPage(textChannel.channel_id as string, textChannel.clan_id as string));
		onClose();
	};

	const setChooseEvent = useCallback(
		(event: EventManagementEntity) => {
			dispatch(eventManagementActions.setChooseEvent(event));
			dispatch(eventManagementActions.showModalDetailEvent(true));
		},
		[dispatch]
	);

	const { userId } = useAuth();
	const [isInterested, setIsInterested] = useState(false);
	const creatorDisplayName = userCreate?.clan_nick || userCreate?.user?.display_name || userCreate?.user?.username || '';

	useEffect(() => {
		if (userId && event?.user_ids) {
			setIsInterested(event.user_ids.includes(userId));
		}
	}, [userId, event]);

	const handleToggleUserEvent = () => {
		if (!event?.id) return;

		const request: ApiUserEventRequest = {
			clan_id: event.clan_id,
			event_id: event.id
		};

		if (isInterested) {
			dispatch(deleteUserEvent(request));
		} else {
			dispatch(addUserEvent(request));
		}

		setIsInterested(!isInterested);
	};

	const displayLabel = useMemo(() => {
		if (actualEventStatus.isOngoing) return t('countdown.joinNow');
		if (actualEventStatus.isUpcoming) return timeUntilEvent;
		return start || formatTimeI18n(new Date((event?.start_time_seconds || 0) * 1000).toISOString());
	}, [actualEventStatus.isUpcoming, actualEventStatus.isOngoing, timeUntilEvent, start, event?.start_time_seconds, t]);

	return (
		<div className="rounded-lg overflow-hidden bg-theme-setting-nav border-theme-primary">
			{logo && (
				<img
					src={createImgproxyUrl(logo, { width: 0, height: 0, resizeType: 'force' })}
					alt="logo"
					className="w-full max-h-[180px] object-cover"
				/>
			)}
			<div
				className="p-4 border-b-theme-primary cursor-pointer"
				onClick={() => event && !window.getSelection()?.toString() && setChooseEvent(event)}
			>
				<div className="flex justify-between">
					<div className="flex items-center gap-x-2 mb-4">
						<MezonIcon icon={MzIcons24.mzEvent} className={`font-semibold ${cssEventIconStatus}`} />
						<p
							className={`font-semibold ${cssEventLabelStatus}`}
							data-e2e={generateE2eId('clan_page.modal.create_event.review.start_time')}
						>
							{displayLabel}
						</p>
						{isClanEvent && (
							<p
								className="bg-[var(--mz-accent)] text-[var(--mz-on-accent)] rounded-sm px-1.5 text-center"
								data-e2e={generateE2eId('clan_page.modal.create_event.review.type')}
							>
								{t('eventCreator:eventDetail.clanEvent')}
							</p>
						)}
						{isChannelEvent && (
							<p
								className="bg-[var(--mz-active)] border-theme-primary text-theme-primary-active rounded-sm px-1.5 text-center"
								data-e2e={generateE2eId('clan_page.modal.create_event.review.type')}
							>
								{t('eventCreator:eventDetail.channelEvent')}
							</p>
						)}
						{isPrivateEvent && (
							<p
								className="bg-[var(--mz-danger-solid,#da373c)] text-[var(--mz-on-danger-solid,#ffffff)] rounded-sm px-1.5 text-center"
								data-e2e={generateE2eId('clan_page.modal.create_event.review.type')}
							>
								{t('eventCreator:eventDetail.privateEvent')}
							</p>
						)}
					</div>
					{event?.creator_id && (
						<Tooltip
							placement="left"
							showArrow={false}
							overlay={
								<p className="text-theme-primary-active w-[max-content] bg-theme-pop border border-color-primary rounded-md px-2 py-1 shadow-md">
									{t('eventCreator:eventDetail.createdBy', { username: creatorDisplayName })}
								</p>
							}
						>
							<div
								className="flex  items-center gap-x-4 mb-3 mr-4"
								data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.open_detail_modal')}
							>
								<UserAvatarFrame userId={event.creator_id}>
									<AvatarImage
										alt={creatorDisplayName}
										username={creatorDisplayName}
										className="min-w-6 min-h-6 max-w-6 max-h-6"
										srcImgProxy={createImgproxyUrl((userCreate?.clan_avatar || userCreate?.user?.avatar_url) ?? '', {
											width: 100,
											height: 100,
											resizeType: 'fill-down'
										})}
										src={userCreate?.clan_avatar || userCreate?.user?.avatar_url}
										classNameText="text-[9px] pt-[3px]"
									/>
								</UserAvatarFrame>
								<div
									className="flex items-center gap-x-1 w-full justify-end px-2 py-1 rounded-full bg-theme-input border-theme-primary text-theme-primary-active"
									title={t(
										(event?.user_ids?.filter((id) => id !== '0')?.length || 0) === 1
											? 'eventCreator:eventDetail.personInterested'
											: 'eventCreator:eventDetail.personInteresteds',
										{ count: event?.user_ids?.filter((id) => id !== '0')?.length || 0 }
									)}
								>
									<span
										className="text-md"
										data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.number_of_interested')}
									>
										{event?.user_ids?.filter((id) => id !== '0')?.length || '0'}
									</span>
									<MezonIcon icon={MzIcons16.mzMembers} className="text-[var(--mz-icon)]" />
								</div>
							</div>
						</Tooltip>
					)}
				</div>

				<div className="flex justify-between gap-4 select-text">
					<div className={`${isReviewEvent || !logoRight ? 'w-full' : 'w-3/5'} `}>
						<p
							className="hover:underline font-bold text-base truncate"
							data-e2e={generateE2eId('clan_page.modal.create_event.review.event_topic')}
						>
							{topic}
						</p>
						<div className="flex justify-between">
							<div
								className="break-all max-h-[75px] eventDescriptionTruncate whitespace-pre-wrap"
								data-e2e={generateE2eId('clan_page.modal.create_event.review.description')}
							>
								{renderDescriptionWithLinks(isReviewEvent ? reviewDescription : event?.description)}
							</div>
						</div>
					</div>
					{logoRight && (
						<img
							src={createImgproxyUrl(logoRight, { width: 300, height: 300, resizeType: 'fit' })}
							alt="logoRight"
							className="w-[60%] max-h-[100px] object-contain rounded flex-grow basis-2/5"
						/>
					)}
				</div>
			</div>

			<div
				onClick={(e) => {
					handleStopPropagation(e);
				}}
				className="px-4 py-3 flex items-center gap-x-2 justify-between cursor-default"
			>
				<div
					className="flex gap-x-2 overflow-hidden min-w-0"
					onClick={(e) => {
						handleStopPropagation(e);
					}}
				>
					{checkOptionVoice &&
						!isPrivateEvent &&
						(isReviewEvent || !canViewVoice ? (
							<span className="flex gap-x-2">
								<MezonIcon icon={voiceIcon} className="text-[var(--mz-icon)]" />
								<p data-e2e={generateE2eId('clan_page.modal.create_event.review.voice_channel')}>{voiceLabel}</p>
							</span>
						) : (
							<a
								onClick={(e) => {
									handleStopPropagation(e);
									redirectToVoice();
								}}
								className="flex gap-x-2 cursor-pointer"
							>
								<MezonIcon icon={voiceIcon} className="text-[var(--mz-icon)]" />
								<p data-e2e={generateE2eId('clan_page.modal.create_event.review.voice_channel')}>{voiceLabel}</p>
							</a>
						))}
					{checkOptionLocation && (
						<span className="flex gap-x-2 items-start min-w-0">
							<span className="mt-0.5 shrink-0">
								<MezonIcon icon={MzIcons20.mzLocation} className="text-[var(--mz-icon)]" />
							</span>
							<span className="break-all" data-e2e={generateE2eId('clan_page.modal.create_event.review.location_name')}>
								{renderDescriptionWithLinks(address)}
							</span>
						</span>
					)}
					{option === '' && !address && !channelVoice && (
						<>
							<MezonIcon icon={MzIcons20.mzLocation} className="text-[var(--mz-icon)]" />
							<p className="hover:underline ">{channelFirst.channel_label}</p>
						</>
					)}
					{isPrivateEvent && (
						<div className="flex gap-x-2 items-center">
							<MezonIcon icon={MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />
							{!isReviewEvent && link ? (
								<a href={link} target="_blank" rel="noopener noreferrer" className="cursor-pointer whitespace-normal break-words">
									{t('eventCreator:eventDetail.privateRoom')}
								</a>
							) : (
								<span className="whitespace-normal break-words">{t('eventCreator:eventDetail.privateRoom')}</span>
							)}
						</div>
					)}
				</div>

				{event && (
					<div
						className="flex gap-x-2 items-center"
						onClick={(e) => {
							handleStopPropagation(e);
						}}
					>
						<div
							ref={refs.setReference}
							{...getReferenceProps({
								onClick: (e) => {
									handleStopPropagation(e);
								}
							})}
							className="text-theme-primary-hover cursor-pointer group/mzi"
							data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.open_panel')}
						>
							<MezonIcon
								icon={MzIcons20.mzMoreVertical}
								className="rotate-90 text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
							/>
						</div>

						{!checkOptionLocation && (
							<button
								onClick={() => setOpenModalShare(true)}
								className="flex gap-x-1 rounded-lg px-4 py-2 bg-theme-input border-theme-primary text-theme-primary-active bg-secondary-button-hover font-medium group/mzi"
								data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.share_event')}
							>
								{checkOptionVoice && (
									<MezonIcon
										icon={MzIcons20.mzLink}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
								)}
								{checkOptionLocation && (
									<MezonIcon
										icon={MzIcons20.mzShare}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
								)}
								{t('eventCreator:eventDetail.share')}
							</button>
						)}

						{actualEventStatus.isOngoing && isClanOwner ? (
							<button
								className="flex gap-x-1 rounded-lg px-4 py-2 bg-theme-input border-theme-primary text-theme-primary-active bg-secondary-button-hover"
								onClick={() => setOpenModalDelEvent(true)}
							>
								{t('dashboard.endEvent')}
							</button>
						) : !actualEventStatus.isOngoing ? (
							<button
								onClick={handleToggleUserEvent}
								className="flex items-center gap-x-1 rounded-lg px-4 py-2 bg-theme-input border-theme-primary text-theme-primary-active bg-secondary-button-hover group/mzi"
								data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.interested')}
							>
								{isInterested ? (
									<MezonIcon
										icon={MzIcons16.mzBellOff}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
								) : (
									<MezonIcon
										icon={MzIcons16.mzBell}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
								)}
								<span className="whitespace-nowrap">{isInterested ? t('dashboard.UnInterested') : t('dashboard.Interested')}</span>
							</button>
						) : (
							<></>
						)}
					</div>
				)}
			</div>
			<div className="flex gap-x-2 mx-4 mb-2">
				{isPrivateEvent ? (
					<span className="flex flex-row flex-wrap items-center gap-x-3 gap-y-1">
						<p className="">{t('eventCreator:eventDetail.onlyInvitedMembers')}</p>
						{hasLink && (
							<span className="flex items-center gap-x-3">
								<button onClick={handleOpenLink} className="text-[var(--mz-link)] hover:underline whitespace-nowrap">
									{t('eventCreator:eventDetail.openLink')}
								</button>

								<button onClick={handleInvite} className="text-[var(--mz-link)] hover:underline whitespace-nowrap">
									{t('eventCreator:eventDetail.invite')}
								</button>
								<ButtonCopy
									copyText={link}
									title={t('eventCreator:eventDetail.copyLink')}
									className="bg-transparent flex-row-reverse !p-0 whitespace-nowrap hover:!bg-transparent !text-[var(--mz-link)] hover:!underline"
								/>
							</span>
						)}
					</span>
				) : isChannelEvent ? (
					<span className="flex flex-row">
						<p className="">
							{t('eventCreator:eventDetail.audienceConsists')}{' '}
							{isThread ? t('eventCreator:eventDetail.thread') : t('eventCreator:eventDetail.channel')}{' '}
							<strong
								onClick={redirectToTextChannel}
								className={`inline-flex items-center gap-x-1 align-bottom ${canOpenTextChannel ? 'cursor-pointer hover:underline' : ''}`}
								data-e2e={generateE2eId('clan_page.modal.create_event.review.text_channel')}
							>
								<MezonIcon icon={textChannelIcon} className="shrink-0 text-[var(--mz-icon)]" />
								{textChannel.channel_label}
							</strong>
						</p>
					</span>
				) : isClanEvent ? (
					<span className="flex flex-row">
						<p className="">{t('dashboard.noti')}</p>
					</span>
				) : null}
			</div>

			{openPanel && (
				<FloatingPortal>
					<div
						ref={refs.setFloating}
						style={floatingStyles}
						className="z-[110]"
						{...getFloatingProps({
							onClick: (e) => {
								handleStopPropagation(e);
							}
						})}
					>
						<PanelEventItem
							event={event}
							onHandle={handleStopPropagation}
							setOpenModalUpdateEvent={openModelUpdate}
							setOpenModalDelEvent={setOpenModalDelEvent}
							onTrigerEventUpdateId={() => {
								if (onEventUpdateId) {
									onEventUpdateId(event?.id || '');
								}
							}}
							handleCopyLink={handleCopyLink}
							onClose={() => setOpenPanel(false)}
						/>
					</div>
				</FloatingPortal>
			)}
			{openModalDelEvent && <ModalDelEvent event={event} setOpenModalDelEvent={setOpenModalDelEvent} />}
			{openModalShare && (
				<ModalShareEvent link={link} channelLabel={voiceLabel} isPrivateVoice={isPrivateVoice} setOpenModalShareEvent={setOpenModalShare} />
			)}
		</div>
	);
};

export default ItemEventManagement;
