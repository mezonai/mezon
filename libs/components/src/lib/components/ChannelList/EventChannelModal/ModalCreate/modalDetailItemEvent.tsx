import { useAppNavigation, useEnsureClanMember, useEnsureClanMembers, useEscapeKeyClose, useOnClickOutside } from '@mezon/core';
import type { EventManagementEntity, RootState } from '@mezon/store';
import {
	eventManagementActions,
	selectChannelById,
	selectChooseEvent,
	selectCurrentClan,
	selectCurrentClanId,
	selectCurrentClanLogo,
	selectCurrentClanName,
	selectMemberClanByUserId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { clanFrameId, createImgproxyUrl, generateE2eId, isRealClanId, meetingShareUrl } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { ProAvatarFrame, ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';
import { renderDescriptionWithLinks } from '../eventHelper';
import { timeFomat } from '../timeFomatEvent';

enum tabs {
	event = 'Events',
	interest = 'Interested'
}

type ModalDetailItemEventProps = {
	onCloseAll?: () => void;
};

const ModalDetailItemEvent = (props?: ModalDetailItemEventProps) => {
	const { onCloseAll } = props || {};
	const [currentTab, setCurrentTab] = useState('Events');
	const event = useSelector(selectChooseEvent);
	const dispatch = useAppDispatch();
	const { t } = useTranslation('eventCreator');

	const clearChooseEvent = useCallback(() => {
		dispatch(eventManagementActions.setChooseEvent(null));
		dispatch(eventManagementActions.showModalDetailEvent(false));
	}, [dispatch]);

	const panelRef = useRef(null);
	const modalRef = useRef<HTMLDivElement>(null);
	useOnClickOutside(panelRef, clearChooseEvent);
	useEscapeKeyClose(modalRef, clearChooseEvent);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="outline-none w-[100vw] h-[100vh] overflow-hidden fixed top-0 left-0 z-50 bg-black bg-opacity-80 bg-modal-overlay flex flex-row justify-center items-center"
		>
			<div
				ref={panelRef}
				className="mz-glass-modal w-[600px] min-h-[400px] max-h-[600px] rounded-2xl overflow-hidden text-base bg-theme-setting-primary text-theme-primary"
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item')}
			>
				{event?.logo && (
					<img
						src={createImgproxyUrl(event.logo, { width: 0, height: 0, resizeType: 'force' })}
						alt={event?.title}
						className="w-full h-44 object-cover"
					/>
				)}
				<div className="flex justify-between items-center pt-4 border-b font-bold  cursor-pointer ">
					<div className="flex items-center gap-x-4 ml-4">
						<div className="gap-x-6 flex items-center">
							<h4
								className={`pb-4 ${currentTab === tabs.event ? 'text-theme-primary-active border-b border-white' : 'text-zinc-400'}`}
								onClick={() => setCurrentTab(tabs.event)}
								data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.tab.event_info')}
							>
								{t('eventDetail.eventInfo')}
							</h4>
							<h4
								className={`pb-4 ${currentTab === tabs.interest ? 'text-theme-primary-active border-b border-white' : 'text-zinc-400'}`}
								onClick={() => setCurrentTab(tabs.interest)}
								data-e2e={generateE2eId(
									'clan_page.modal.create_event.event_management.item.modal_detail_item.tab.number_of_interested'
								)}
							>
								{t('eventDetail.interested', { count: event?.user_ids?.filter((id) => id !== '0')?.length || 0 })}
							</h4>
						</div>
					</div>
					<span
						className=" leading-3  mr-4 -mt-[14px] text-theme-primary-active hover:text-red-500 cursor-pointer"
						onClick={() => clearChooseEvent()}
						data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.button.close_detail_modal')}
					>
						✕
					</span>
				</div>
				{currentTab === tabs.event && <EventInfoDetail event={event} onClose={clearChooseEvent} onCloseAll={onCloseAll} />}
				{currentTab === tabs.interest && (
					<InterestedDetail clanId={event?.clan_id} userIds={event?.user_ids?.filter((id) => id !== '0') || []} />
				)}
			</div>
		</div>
	);
};

export default ModalDetailItemEvent;

type EventInfoDetailProps = {
	event: EventManagementEntity | null;
	onClose: () => void;
	onCloseAll?: () => void;
};

const EventInfoDetail = (props: EventInfoDetailProps) => {
	const { event, onClose, onCloseAll } = props;
	const { t } = useTranslation('eventCreator');
	const channelVoice = useAppSelector((state) => selectChannelById(state, event?.channel_voice_id ?? '')) || {};
	const currentClan = useSelector(selectCurrentClan);
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClanLogo = useSelector(selectCurrentClanLogo);
	const currentClanName = useSelector(selectCurrentClanName);
	const clanFrame = clanFrameId(currentClan?.pro_plan, currentClan?.frame);
	const avatarClan = currentClanName?.charAt(0).toUpperCase();
	const eventClanId = event?.clan_id && isRealClanId(event.clan_id) ? event.clan_id : (currentClanId ?? '');
	const ensuredCreator = useEnsureClanMember(eventClanId, event?.creator_id);
	const fallbackCreator = useAppSelector((state) => selectMemberClanByUserId(state, event?.creator_id || ''));
	const userCreate = ensuredCreator ?? fallbackCreator;
	const time = useMemo(() => timeFomat((event?.start_time_seconds || 0) * 1000), [event?.start_time_seconds]);

	const { toChannelPage, navigate } = useAppNavigation();

	const hasAddress = !!event?.address;
	const hasVoiceChannel = !!event?.channel_voice_id && !!channelVoice?.channel_id;
	const isHiddenVoiceChannel = !!event?.channel_voice_id && !channelVoice?.channel_id;
	const isPrivateEvent = event?.is_external;

	const handleStopPropagation = (e: any) => {
		e.stopPropagation();
	};

	const redirectToVoice = () => {
		if (channelVoice && channelVoice.channel_id) {
			const channelUrl = toChannelPage(channelVoice.channel_id as string, channelVoice.clan_id as string);
			navigate(channelUrl);
			onClose();
			if (onCloseAll) {
				onCloseAll();
			}
		}
	};
	const avatarDefault = userCreate?.clan_avatar || userCreate?.user?.avatar_url;
	const userName = userCreate?.clan_nick || userCreate?.user?.display_name || userCreate?.user?.username;

	const clanLogoContent = currentClanLogo ? (
		<img
			src={createImgproxyUrl(currentClanLogo, { width: 100, height: 100, resizeType: 'fill-down' })}
			alt={currentClanName}
			className="size-5 rounded-full"
		/>
	) : (
		<div className="size-5 rounded-full flex justify-center items-center text-theme-primary text-lg font-bold bg-item-theme hover:[background:var(--bg-item-hover)]">
			{avatarClan}
		</div>
	);

	return (
		<div className="px-4 py-8 space-y-2 text-theme-primary max-h-[370px] h-fit hide-scrollbar overflow-auto">
			<h4
				className="font-semibold inline-flex gap-x-3"
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.start_date_time')}
			>
				<MezonIcon icon={MzIcons24.mzEvent} className="text-[var(--mz-icon)]" />
				{time}
			</h4>
			<p
				className="font-bold text-theme-primary-active text-lg truncate select-text"
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.topic')}
				title={event?.title}
			>
				{event?.title}
			</p>
			<div className="flex items-center gap-x-3">
				{clanFrame ? (
					<ProAvatarFrame isPro userId="" frameId={clanFrame}>
						{clanLogoContent}
					</ProAvatarFrame>
				) : (
					clanLogoContent
				)}
				<p className="hover:underline">{currentClanName}</p>
			</div>
			<div
				className="flex items-center gap-x-3 "
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.channel_name')}
			>
				{(() => {
					if (hasAddress) {
						return (
							<>
								<MezonIcon icon={MzIcons20.mzLocation} className="text-[var(--mz-icon)]" />

								{renderDescriptionWithLinks(event?.address)}
							</>
						);
					}

					if (hasVoiceChannel && !isPrivateEvent) {
						const linkProps = {
							onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
								handleStopPropagation(e);
								redirectToVoice();
							}
						};
						return (
							<a {...linkProps} className="flex gap-x-3 cursor-pointer items-center">
								<MezonIcon icon={channelVoice?.channel_private ? MzIcons20.mzSpeakerLock : MzIcons20.mzSpeaker} />
								<p className="hover:underline">{channelVoice?.channel_label}</p>
							</a>
						);
					}

					if (isHiddenVoiceChannel && !isPrivateEvent) {
						return (
							<>
								<MezonIcon icon={MzIcons20.mzSpeakerLock} />
								<p>{t('eventDetail.privateChannel')}</p>
							</>
						);
					}

					if (isPrivateEvent) {
						const externalLink = meetingShareUrl(event?.meet_room);
						const openPrivateRoomInNewTab = () => {
							if (externalLink) {
								window.open(externalLink, '_blank', 'noopener,noreferrer');
								onClose();
								if (onCloseAll) {
									onCloseAll();
								}
							}
						};
						return (
							<a
								onClick={(e) => {
									handleStopPropagation(e);
									openPrivateRoomInNewTab();
								}}
								className="flex gap-x-3 cursor-pointer items-center"
							>
								<MezonIcon icon={MzIcons20.mzSpeaker} />
								<p className="hover:underline">{t('eventDetail.privateRoom')}</p>
							</a>
						);
					}

					return (
						<>
							<MezonIcon icon={MzIcons20.mzLocation} className="text-[var(--mz-icon)]" />
							<p className="hover:underline">No location specified</p>
						</>
					);
				})()}
			</div>
			<div
				className="flex items-center gap-x-3"
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.number_of_interested')}
			>
				<MezonIcon icon={MzIcons20.mzMembers} className="text-[var(--mz-icon)]" />
				<p>
					{t(
						(event?.user_ids?.filter((id) => id !== '0')?.length || 0) === 1
							? 'eventDetail.personInterested'
							: 'eventDetail.personInteresteds',
						{ count: event?.user_ids?.filter((id) => id !== '0')?.length || 0 }
					)}
				</p>
			</div>
			<div className="flex items-center gap-x-3">
				<UserAvatarFrame userId={event?.creator_id}>
					{avatarDefault ? (
						<img
							src={createImgproxyUrl(avatarDefault, { width: 100, height: 100, resizeType: 'fill-down' })}
							alt={userName}
							className="size-5 rounded-full object-cover"
						/>
					) : (
						<div className="size-5 rounded-full bg-bgDisable flex items-center justify-center">
							<MezonIcon icon={MzIcons16.mzUser} className="text-[var(--mz-icon)]" />
						</div>
					)}
				</UserAvatarFrame>
				<p>{t('eventDetail.createdBy', { username: userName })}</p>
			</div>
			<div
				className="break-all whitespace-pre-wrap select-text"
				data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.description')}
			>
				{renderDescriptionWithLinks(event?.description)}
			</div>
		</div>
	);
};

const INTERESTED_PAGE_SIZE = 50;
const INTERESTED_ROW_HEIGHT = 44;
const INTERESTED_FETCH_STEP = 25;

type InterestedDetailProps = {
	clanId?: string;
	userIds: Array<string>;
};

export const InterestedDetail = ({ clanId, userIds }: InterestedDetailProps) => {
	const currentClanId = useSelector(selectCurrentClanId);
	const targetClanId = clanId && isRealClanId(clanId) ? clanId : (currentClanId ?? '');
	const [renderedCount, setRenderedCount] = useState(INTERESTED_PAGE_SIZE);
	const [windowStart, setWindowStart] = useState(0);

	useEffect(() => {
		setRenderedCount(INTERESTED_PAGE_SIZE);
		setWindowStart(0);
	}, [targetClanId]);

	const visibleUserIds = useMemo(() => userIds.slice(0, renderedCount), [userIds, renderedCount]);
	const clampedStart = Math.min(windowStart, Math.max(0, visibleUserIds.length - INTERESTED_PAGE_SIZE));
	const ensureIds = useMemo(() => visibleUserIds.slice(clampedStart, clampedStart + INTERESTED_PAGE_SIZE), [visibleUserIds, clampedStart]);

	useEnsureClanMembers(targetClanId, ensureIds);

	const handleScroll = useCallback(
		(e: UIEvent<HTMLDivElement>) => {
			const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
			if (scrollTop + clientHeight >= scrollHeight - 120) {
				setRenderedCount((prev) => (prev >= userIds.length ? prev : Math.min(userIds.length, prev + INTERESTED_PAGE_SIZE)));
			}
			const topRow = Math.max(0, Math.floor(scrollTop / INTERESTED_ROW_HEIGHT));
			const nextStart = Math.floor(topRow / INTERESTED_FETCH_STEP) * INTERESTED_FETCH_STEP;
			setWindowStart((prev) => (prev === nextStart ? prev : nextStart));
		},
		[userIds.length]
	);

	const clanEntities = useSelector((state: RootState) => (targetClanId ? state.usersClan?.byClans?.[targetClanId]?.entities?.entities : undefined));
	const profileCache = useSelector((state: RootState) => (targetClanId ? state.usersClan?.byClans?.[targetClanId]?.profileCache : undefined));
	const userData = useMemo(
		() => visibleUserIds.map((uid) => clanEntities?.[uid] ?? profileCache?.[uid] ?? null),
		[visibleUserIds, clanEntities, profileCache]
	);
	const { t } = useTranslation('eventCreator');

	return (
		<div
			onScroll={handleScroll}
			className="p-4 space-y-1 dark:text-zinc-300 text-colorTextLightMode text-base font-semibold max-h-[250px] h-[250px] hide-scrollbar overflow-auto"
		>
			{userData.length === 0 ? (
				<div className="flex items-center justify-center py-4 h-full">
					<p className="text-center text-theme-primary py-4">{t('eventDetail.noOneInterested')}</p>
				</div>
			) : (
				userData.map((user, index) => {
					const name = user?.clan_nick || user?.user?.display_name || user?.user?.username;
					const avatarUrl = user?.clan_avatar || user?.user?.avatar_url;
					const attendeeUserId = user?.user?.id || user?.id;

					return (
						<div
							key={index}
							className="flex items-center gap-x-3 rounded bg-item-theme-hover p-2"
							data-e2e={generateE2eId('clan_page.modal.create_event.event_management.item.modal_detail_item.user_interested.item')}
						>
							<UserAvatarFrame userId={attendeeUserId}>
								{avatarUrl ? (
									<img
										src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
										alt={name}
										className="size-7 rounded-full object-cover"
									/>
								) : (
									<div className="size-7 rounded-full bg-bgDisable flex items-center justify-center">
										<MezonIcon icon={MzIcons16.mzUser} className="text-[var(--mz-icon)]" />
									</div>
								)}
							</UserAvatarFrame>
							<div className="flex items-center min-w-0">
								<p
									className="text-theme-primary truncate"
									data-e2e={generateE2eId(
										'clan_page.modal.create_event.event_management.item.modal_detail_item.user_interested.item.display_name'
									)}
								>
									{name}
								</p>
								<ProNameBadge userId={attendeeUserId} className="ml-1" />
							</div>
						</div>
					);
				})
			)}
		</div>
	);
};
