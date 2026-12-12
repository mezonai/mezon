import { toChannelPage, useChannels, useMenu } from '@mezon/core';
import {
	ETypeMission,
	FAVORITE_CATEGORY_ID,
	appActions,
	categoriesActions,
	channelsActions,
	getStore,
	notificationSettingActions,
	onboardingActions,
	selectAppChannelById,
	selectBuzzStateByChannelId,
	selectChannelBadgeById,
	selectCurrentMission,
	selectEventsByChannelId,
	selectIsChannelMuted,
	selectStreamMembersByChannelId,
	selectToCheckAppIsOpening,
	threadsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { CLOSE_CLAN_SETTINGS_EVENT } from '@mezon/transport';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { ApiChannelAppResponseExtend, ChannelThreads, IChannel } from '@mezon/utils';
import { ChannelStatusEnum, generateE2eId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { DragEvent } from 'react';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import BuzzBadge from '../BuzzBadge';
import { AppChannelListIcon } from '../ChannelList/AppChannelListIcon';
import type { IChannelLinkPermission } from '../ChannelList/CategorizedChannels';
import SettingChannel from '../ChannelSetting';
import EventSchedule from '../EventSchedule';
import ModalConfirm from '../ModalConfirm';
import PanelChannel from '../PanelChannel';
import { StreamViewerCount } from '../StreamPlayer/StreamPublisher';

export type ChannelLinkProps = {
	clanId?: string;
	channel: IChannel;
	isPrivate?: number;
	isUnReadChannel?: boolean;
	numberNotification?: number;
	channelType?: number;
	permissions: IChannelLinkPermission;
	isActive: boolean;
	dragStart?: (e: DragEvent<HTMLDivElement>) => void;
	dragEnter?: (e: DragEvent<HTMLDivElement>) => void;
};

export interface Coords {
	mouseX: number;
	mouseY: number;
	distanceToBottom: number;
}

enum StatusVoiceChannel {
	Active = 1,
	No_Active = 0
}

export const classes = {
	active: 'flex flex-row items-center px-2 mx-2 rounded relative p-1 text-theme-primary-active',
	inactiveUnread: 'flex flex-row items-center px-2 mx-2 rounded relative p-1 bg-item-hover text-theme-primary-hover',
	inactiveRead: 'flex flex-row items-center px-2 mx-2 rounded relative p-1 bg-item-hover text-theme-primary-hover'
};

export type ChannelLinkRef = {
	scrollIntoView: (options?: ScrollIntoViewOptions) => void;
	isInViewport: () => boolean;
};

const ChannelLinkComponent = ({ clanId, channel, isPrivate, isUnReadChannel, numberNotification, isActive, permissions }: ChannelLinkProps) => {
	const { hasAdminPermission, hasClanPermission, hasChannelManagePermission, isClanOwner } = permissions;
	const dispatch = useAppDispatch();
	const channelLinkRef = useRef<HTMLAnchorElement | null>(null);
	const navigate = useNavigate();
	const coords = useRef<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});
	const buzzState = useAppSelector((state) => selectBuzzStateByChannelId(state, channel?.channel_id ?? ''));
	const events = useAppSelector((state) => selectEventsByChannelId(state, channel.clan_id ?? '', channel?.channel_id ?? ''));
	const isChannelMuted = useAppSelector((state) => selectIsChannelMuted(state, clanId ?? '', channel?.channel_id ?? ''));
	const isStreamChannel = channel.type === ChannelType.CHANNEL_TYPE_STREAMING;
	const isStreamLive = useAppSelector((state) => isStreamChannel && selectStreamMembersByChannelId(state, channel.id).length > 0);

	const handleOpenCreate = () => {
		openSettingModal();
		closeProfileItem();
	};

	const channelPath = `/chat/clans/${clanId}/channels/${channel.id}`;
	const state = isActive ? 'active' : isUnReadChannel ? 'inactiveUnread' : 'inactiveRead';

	const handleMouseClick = async (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		const mouseX = event.clientX;
		const mouseY = event.clientY;
		const windowHeight = window.innerHeight;

		await dispatch(
			notificationSettingActions.getNotificationSetting({
				channelId: channel.id || channel.channel_id || '0',
				isCurrentChannel: isActive
			})
		);

		const distanceToBottom = windowHeight - event.clientY;
		coords.current = { mouseX, mouseY, distanceToBottom };
		openProfileItem();
	};

	const handleOpenModalConfirm = () => {
		openDeleteModal();
		closeProfileItem();
	};

	const { setStatusMenu } = useMenu();

	const setTurnOffThreadMessage = () => {
		dispatch(threadsActions.setOpenThreadMessageState(false));
		dispatch(threadsActions.setValueThread(null));
	};

	const currentMission = useSelector((state) => selectCurrentMission(state, clanId as string));
	const handleClick = (e: React.MouseEvent) => {
		if (e.shiftKey || e.ctrlKey || e.metaKey) {
			e.preventDefault();
			e.stopPropagation();
			const link = toChannelPage(channel.id, clanId as string);
			navigate(link);
		}
		const store = getStore();
		const isChannelApp = channel.type === ChannelType.CHANNEL_TYPE_APP;
		const appIsOpening = selectToCheckAppIsOpening(store.getState(), channel.channel_id as string);
		if (channel.category_id === FAVORITE_CATEGORY_ID) {
			dispatch(categoriesActions.setCtrlKFocusChannel({ id: channel?.id, parentId: channel?.parent_id ?? '' }));
		}

		setTurnOffThreadMessage();
		setStatusMenu(false);
		if (channel.type !== ChannelType.CHANNEL_TYPE_STREAMING) {
			dispatch(
				channelsActions.setCurrentChannelId({
					clanId: channel.clan_id as string,
					channelId: channel.id
				})
			);
		}
		dispatch(appActions.setIsShowCanvas(false));
		if (currentMission && currentMission.channel_id === channel.id && currentMission.task_type === ETypeMission.VISIT) {
			dispatch(onboardingActions.doneMission({ clan_id: clanId as string }));
		}
		if (isChannelApp && appIsOpening) {
			const appChannel = selectAppChannelById(store.getState(), channel.channel_id as string);
			dispatch(channelsActions.setAppChannelFocus({ app: appChannel as ApiChannelAppResponseExtend }));
		}
	};

	const isShowSettingChannel = isClanOwner || hasAdminPermission || hasClanPermission || hasChannelManagePermission;

	const notVoiceOrAppOrStreamChannel =
		channel.type !== ChannelType.CHANNEL_TYPE_APP &&
		channel.type !== ChannelType.CHANNEL_TYPE_STREAMING &&
		channel.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE;
	const showWhiteDot = isUnReadChannel && !isActive && notVoiceOrAppOrStreamChannel;
	const hightLightTextChannel = (isActive || isUnReadChannel) && notVoiceOrAppOrStreamChannel;
	const isIconActive = isActive || (isUnReadChannel && notVoiceOrAppOrStreamChannel) || Boolean(numberNotification);
	const iconColorClass = isIconActive ? 'text-[var(--mz-icon-selected)]' : 'text-[var(--mz-icon)] group-hover:text-[var(--mz-icon-selected)]';

	const [openProfileItem, closeProfileItem] = useModal(() => {
		return (
			<PanelChannel
				isUnread={isUnReadChannel}
				onDeleteChannel={handleOpenModalConfirm}
				channel={channel}
				coords={coords.current}
				openSetting={openSettingModal}
				setIsShowPanelChannel={closeProfileItem}
			/>
		);
	}, [channel]);

	const [openDeleteModal, closeDeleteModal] = useModal(() => {
		return (
			<ModalConfirmComponent
				handleCancel={closeDeleteModal}
				channelId={channel.channel_id as string}
				clanId={clanId as string}
				modalName={`${channel?.channel_label || 'Unknown Channel'}`}
			/>
		);
	}, [channel.channel_id, channel?.channel_label]);

	const [isSettingModalOpen, setIsSettingModalOpen] = useState(false);
	const [openSettingModalInner, closeSettingModal] = useModal(() => {
		return (
			<SettingChannel
				onClose={() => {
					closeSettingModal();
					setIsSettingModalOpen(false);
				}}
				channel={channel}
			/>
		);
	}, [channel]);
	const openSettingModal = () => {
		setIsSettingModalOpen(true);
		openSettingModalInner();
	};

	useEffect(() => {
		if (!isSettingModalOpen) return;
		const closeChannelSettings = () => {
			closeSettingModal();
			setIsSettingModalOpen(false);
		};
		window.addEventListener(CLOSE_CLAN_SETTINGS_EVENT, closeChannelSettings);
		return () => window.removeEventListener(CLOSE_CLAN_SETTINGS_EVENT, closeChannelSettings);
	}, [closeSettingModal, isSettingModalOpen]);

	const isAgeRestrictedChannel = useMemo(() => {
		return channel?.age_restricted === 1;
	}, [channel?.age_restricted]);

	return (
		<div
			onContextMenu={handleMouseClick}
			id={channel.id}
			role="button"
			className={`relative group z-10   ${showWhiteDot ? 'before:bg-[var(--text-secondary)] :content-[""] before:w-1 before:h-2 before:rounded-[0px_4px_4px_0px] before:absolute  before:top-3' : ''}`}
		>
			{
				<Link
					to={channelPath}
					id={`${channel.category_id}-${channel.id}`}
					onClick={handleClick}
					className={`channel-link mz-hover block  rounded-lg mt-[0.2rem] text-theme-primary-hover  ${classes[state]} ${isActive ? 'bg-item-theme text-theme-primary-active' : 'text-theme-primary'} ${(numberNotification || isUnReadChannel) && notVoiceOrAppOrStreamChannel ? 'text-theme-primary-active' : ''} ${isStreamChannel && isShowSettingChannel ? 'group-hover:pr-8' : ''}`}
					draggable="false"
				>
					<span
						ref={channelLinkRef}
						className={`flex flex-row items-center rounded relative flex-1 pointer-events-none ${isStreamChannel ? 'min-w-0' : ''} ${hightLightTextChannel ? ' font-semibold text-theme-primary-active' : 'font-medium '} ${isChannelMuted ? 'opacity-70' : ''}`}
					>
						<div className={`relative ${isStreamChannel ? 'shrink-0' : ''}`} data-e2e={generateE2eId('clan_page.channel_list.item.icon')}>
							{channel.type === ChannelType.CHANNEL_TYPE_CHANNEL && isAgeRestrictedChannel && (
								<MezonIcon icon={MzIcons20.mzChannelWarning} className={iconColorClass} />
							)}
							{isPrivate === ChannelStatusEnum.isPrivate &&
								channel.type === ChannelType.CHANNEL_TYPE_CHANNEL &&
								!isAgeRestrictedChannel && (
									<MezonIcon
										icon={MzIcons20.mzChannelPrivate}
										className={iconColorClass}
										data-e2e={generateE2eId('clan_page.channel_list.item.icon.hashtag_lock')}
									/>
								)}
							{channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE &&
								(channel.channel_private ? (
									<MezonIcon
										icon={MzIcons20.mzSpeakerLock}
										className={iconColorClass}
										data-e2e={generateE2eId('clan_page.channel_list.item.icon.speaker_lock')}
									/>
								) : (
									<MezonIcon
										icon={MzIcons20.mzSpeaker}
										className={iconColorClass}
										data-e2e={generateE2eId('clan_page.channel_list.item.icon.speaker')}
									/>
								))}

							{isPrivate !== 1 && channel.type === ChannelType.CHANNEL_TYPE_CHANNEL && !isAgeRestrictedChannel && (
								<MezonIcon
									icon={MzIcons20.mzChannel}
									className={iconColorClass}
									data-e2e={generateE2eId('clan_page.channel_list.item.icon.hashtag')}
								/>
							)}
							{isStreamChannel && (
								<MezonIcon
									icon={MzIcons20.mzLive}
									className={isStreamLive ? 'text-green-500' : iconColorClass}
									data-e2e={generateE2eId('clan_page.channel_list.item.icon.stream')}
								/>
							)}
							{isPrivate !== 1 && channel.type === ChannelType.CHANNEL_TYPE_APP && (
								<AppChannelListIcon isEmphasized={isActive || isUnReadChannel || Boolean(numberNotification)} />
							)}
							{isPrivate && channel.type === ChannelType.CHANNEL_TYPE_APP ? (
								<MezonIcon icon={MzIcons20.mzChannelAppPrivate} className={iconColorClass} />
							) : null}
						</div>
						{events[0] && <EventSchedule event={events[0]} className="ml-1.5 mt-0.5 shrink-0" />}
						<p
							className={`ml-2 w-full pointer-events-none text-base focus:bg-bgModifierHover ${isStreamChannel ? 'truncate' : ''} ${isChannelMuted ? 'opacity-70' : ''}`}
							title={channel.channel_label && channel?.channel_label.length > 20 ? channel?.channel_label : undefined}
							data-e2e={generateE2eId('clan_page.channel_list.item.name')}
						>
							{channel.channel_label && channel?.channel_label.length > 20
								? `${channel?.channel_label.substring(0, 20)}...`
								: channel?.channel_label}
						</p>
					</span>
					{isStreamChannel && (
						<>
							<StreamViewerCount channelId={channel.id} className="ml-2 text-theme-primary" />
							<ChannelBadge channelId={channel.id} buzzState={buzzState?.isReset} inline />
						</>
					)}
				</Link>
			}

			{isShowSettingChannel && (
				<MezonIcon
					icon={MzIcons20.mzSettings}
					className={`absolute ml-auto right-3 cursor-pointer hidden group-hover:block hover:text-[var(--mz-icon-selected)] top-2 ${isActive ? 'text-[var(--mz-icon-selected)]' : 'text-transparent'}`}
					onClick={handleOpenCreate}
				/>
			)}

			{!isStreamChannel && <ChannelBadge channelId={channel.id} buzzState={buzzState?.isReset} />}
		</div>
	);
};

export const ChannelLink = memo(
	ChannelLinkComponent,
	(prev, curr) =>
		prev.channel?.id === curr?.channel?.id &&
		prev.isActive === curr.isActive &&
		prev.numberNotification === curr.numberNotification &&
		prev.isUnReadChannel === curr.isUnReadChannel &&
		prev.channel?.channel_label === curr?.channel?.channel_label &&
		prev.channel?.channel_private === curr?.channel?.channel_private &&
		prev.channel?.age_restricted === curr?.channel?.age_restricted &&
		(prev.channel as ChannelThreads)?.threads === (curr?.channel as ChannelThreads)?.threads &&
		prev.permissions === curr.permissions
);
type ModalConfirmComponentProps = {
	handleCancel: () => void;
	channelId: string;
	clanId: string;
	modalName: string;
};

const ModalConfirmComponent: React.FC<ModalConfirmComponentProps> = ({ handleCancel, channelId, clanId, modalName }) => {
	const { handleConfirmDeleteChannel } = useChannels();
	const handleDeleteChannel = () => {
		handleConfirmDeleteChannel(channelId, clanId);
		handleCancel();
	};
	const { t } = useTranslation('channelSetting');

	return (
		<ModalConfirm
			handleCancel={handleCancel}
			handleConfirm={handleDeleteChannel}
			title={t('confirm.deleteChannel.title')}
			modalName={modalName}
			customTitle={t('confirm.deleteChannel.content', { channelName: modalName || 'Unknown Channel' })}
		/>
	);
};

const ChannelBadge = memo(({ channelId, buzzState, inline = false }: { channelId: string; buzzState?: boolean; inline?: boolean }) => {
	const badgeChannel = useSelector((state) => selectChannelBadgeById(state, channelId));
	const countNumberNotification = badgeChannel && badgeChannel > 99 ? '99+' : (badgeChannel ?? 0);
	if (inline && !buzzState && !badgeChannel) return null;

	return (
		<div
			className={`flex gap-1 text-white group-hover:hidden items-center justify-center ${inline ? 'ml-2 shrink-0' : 'absolute top-[9px] right-3'}`}
		>
			{buzzState ? <BuzzBadge mode={ChannelStreamMode.STREAM_MODE_CHANNEL} /> : null}
			{badgeChannel ? (
				<div className=" ml-auto w-4 h-4  bg-red-600 flex justify-center items-center rounded-full text-xs">{countNumberNotification}</div>
			) : null}
		</div>
	);
});
