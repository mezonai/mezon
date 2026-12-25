/* eslint-disable react/jsx-no-useless-fragment */
import { toMembersPage, useAppNavigation, useMarkAsRead, usePermissionChecker, useReference } from '@mezon/core';
import type { MuteChannelPayload } from '@mezon/store';
import {
	FAVORITE_CATEGORY_ID,
	channelMembersActions,
	channelsActions,
	clansActions,
	getChannelMembersState,
	notificationSettingActions,
	searchMessagesActions,
	selectAllChannelsFavorite,
	selectCategoryById,
	selectChannelById,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectCurrentUserId,
	selectDefaultNotificationCategory,
	selectDefaultNotificationClanByClanId,
	selectMemberIdsByChannelId,
	selectNotifiSettingsEntitiesById,
	selectWelcomeChannelByClanId,
	stickerSettingActions,
	threadsActions,
	toastActions,
	topicsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import {
	EMuteState,
	ENotificationTypes,
	EOverriddenPermission,
	EPermission,
	FOR_15_MINUTES_SEC,
	FOR_1_HOUR_SEC,
	FOR_24_HOURS_SEC,
	FOR_3_HOURS_SEC,
	FOR_8_HOURS_SEC,
	ThreadStatus,
	copyChannelLink
} from '@mezon/utils';
import { format } from 'date-fns';
import { ChannelType, NotificationType } from 'mezon-js';
import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { Coords } from '../ChannelLink';
import ModalConfirm from '../ModalConfirm';
import GroupPanels from './GroupPanels';
import ItemPanel from './ItemPanel';
import { usePanelPosition } from './usePanelPosition';

type PanelChannel = {
	coords: Coords;
	channel: IChannel;
	onDeleteChannel: () => void;
	selectedChannel?: string;
	openSetting: () => void;
	setIsShowPanelChannel: React.Dispatch<React.SetStateAction<boolean>>;
	rootRef?: RefObject<HTMLElement>;
	isUnread?: boolean;
};

const typeChannel = {
	text: ChannelType.CHANNEL_TYPE_CHANNEL,
	thread: ChannelType.CHANNEL_TYPE_THREAD,
	voice: ChannelType.CHANNEL_TYPE_MEZON_VOICE
};
// Legacy constants - use translated versions in components
// TODO: Deprecated - use createNotiLabelsTranslated instead
export const notiLabels: Record<number, string> = {
	[NotificationType.ALL_MESSAGE]: 'All',
	[NotificationType.MENTION_MESSAGE]: 'Only @mention',
	[NotificationType.NOTHING_MESSAGE]: 'Nothing'
};

// TODO: Deprecated - use createNotificationTypesListTranslated instead
export const notificationTypesList = [
	{
		label: 'All',
		value: NotificationType.ALL_MESSAGE
	},
	{
		label: 'Only @mention',
		value: NotificationType.MENTION_MESSAGE
	},
	{
		label: 'Nothing',
		value: NotificationType.NOTHING_MESSAGE
	}
];

// Factory functions for translated versions
export const createNotiLabelsTranslated = (t: (key: string) => string): Record<number, string> => ({
	[NotificationType.ALL_MESSAGE]: t('menu.notification.all'),
	[NotificationType.MENTION_MESSAGE]: t('menu.notification.onlyMention'),
	[NotificationType.NOTHING_MESSAGE]: t('menu.notification.nothing')
});

export const createNotificationTypesListTranslated = (t: (key: string) => string) => [
	{
		label: t('menu.notification.all'),
		value: NotificationType.ALL_MESSAGE
	},
	{
		label: t('menu.notification.onlyMention'),
		value: NotificationType.MENTION_MESSAGE
	},
	{
		label: t('menu.notification.nothing'),
		value: NotificationType.NOTHING_MESSAGE
	}
];

export const getNotificationLabel = (value: NotificationType, t?: (key: string) => string) => {
	if (t) {
		const notificationType = createNotificationTypesListTranslated(t).find((type) => type.value === value);
		return notificationType ? notificationType.label : null;
	}
	const notificationType = notificationTypesList.find((type) => type.value === value);
	return notificationType ? notificationType.label : null;
};

const PanelChannel = ({ coords, channel, openSetting, setIsShowPanelChannel, onDeleteChannel, rootRef, selectedChannel, isUnread }: PanelChannel) => {
	const { t } = useTranslation('channelMenu');

	const notiLabelsTranslated = createNotiLabelsTranslated(t);
	const notificationTypesListTranslated = createNotificationTypesListTranslated(t);

	const channelId = channel?.id || channel?.channel_id || '';
	const targetChannelId = selectedChannel || channelId;
	const currentChannel = useAppSelector((state) => selectChannelById(state, targetChannelId)) || channel;
	const channelMemberIds = useAppSelector((state) => selectMemberIdsByChannelId(state, targetChannelId));
	const isMemberListLoaded = useAppSelector((state) => !!getChannelMembersState(state).memberChannels?.[targetChannelId]?.cache);
	const getNotificationChannelSelected = useAppSelector((state) => selectNotifiSettingsEntitiesById(state, channelId));
	const dispatch = useAppDispatch();
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentClanId = useSelector(selectCurrentClanId);
	const welcomeChannelId = useSelector((state) => selectWelcomeChannelByClanId(state, currentClanId as string));

	const [nameChildren, setNameChildren] = useState('');
	const [mutedUntil, setmutedUntil] = useState('');
	const [defaultNotifiName, setDefaultNotifiName] = useState('');

	const defaultNotificationCategory = useAppSelector((state) => selectDefaultNotificationCategory(state, channel?.category_id as string));

	const defaultNotificationClan = useAppSelector((state) => selectDefaultNotificationClanByClanId(state, channel?.clan_id || ''));
	const isThread = !!channel?.parent_id && channel?.parent_id !== '0';

	const currentUserId = useSelector(selectCurrentUserId);
	const threadCreatorId = currentChannel.creator_id || channel.creator_id;
	const canLeaveThread =
		!!currentUserId &&
		currentUserId !== threadCreatorId &&
		(!!channelMemberIds?.includes(currentUserId) || (!isMemberListLoaded && currentChannel.active === ThreadStatus.joined));
	const [hasClanOwnerPermission, hasAdminPermission, canManageClan, canManageThread, canManageChannel] = usePermissionChecker(
		[EPermission.clanOwner, EPermission.administrator, EPermission.manageClan, EOverriddenPermission.manageThread, EPermission.manageChannel],
		channelId
	);
	const isChannelCreator = !!currentUserId && channel.creator_id === currentUserId;
	const hasArchiveChannelPermission = hasClanOwnerPermission || hasAdminPermission || canManageClan || canManageChannel || isChannelCreator;
	const hasManageThreadPermission = (canManageThread && isChannelCreator) || hasClanOwnerPermission || hasAdminPermission;
	const currentCategory = useAppSelector((state) => selectCategoryById(state, channel?.category_id as string));
	const favoriteChannel = useSelector(selectAllChannelsFavorite);
	const [isFavorite, setIsFavorite] = useState<boolean>(false);
	const navigate = useNavigate();
	const { toChannelPage } = useAppNavigation();
	const { setOpenThreadMessageState } = useReference();

	useEffect(() => {
		if (favoriteChannel && favoriteChannel.length > 0) {
			const isFav = favoriteChannel.some((channelId) => channelId === channel.id);

			setIsFavorite(isFav);
		}
	}, [favoriteChannel, channel.id]);

	const maskFavoriteChannel = () => {
		dispatch(channelsActions.addFavoriteChannel({ channel_id: channel.id, clan_id: currentClanId as string }));
		setIsShowPanelChannel(false);
	};

	const removeFavoriteChannel = () => {
		dispatch(channelsActions.removeFavoriteChannel({ channelId: channel.id, clanId: currentClanId || '' }));
		setIsShowPanelChannel(false);
	};

	const handleEditChannel = () => {
		openSetting();
		setIsShowPanelChannel(false);
	};

	const handleDeleteChannel = () => {
		onDeleteChannel();
	};

	const handleLeaveChannel = () => {
		dispatch(
			threadsActions.leaveThread({
				clanId: currentClanId || '',
				threadId: targetChannelId,
				channelId: currentChannel.parent_id || '',
				isPrivate: currentChannel.channel_private || 0
			})
		).then(({ payload }) => {
			if (currentUserId && payload === targetChannelId) {
				dispatch(channelMembersActions.remove({ channelId: targetChannelId, userId: currentUserId }));
			}
		});
		if (channel.count_mess_unread) {
			dispatch(clansActions.updateClanBadgeCount({ clanId: currentClanId || '', count: -channel.count_mess_unread }));
		}

		handleCloseModalConfirm();
		navigate(`/chat/clans/${currentClanId}/channels/${currentChannel.parent_id}`);
	};

	const [openModelConfirm, closeModelConfirm] = useModal(() => (
		<ModalConfirm
			handleCancel={handleCloseModalConfirm}
			handleConfirm={handleLeaveChannel}
			title={t('modalConFirmLeaveThread.title')}
			buttonName={t('modalConFirmLeaveThread.yesButton')}
			message={t('modalConFirmLeaveThread.textConfirm')}
		/>
	));

	const handleOpenModalConfirm = () => {
		dispatch(stickerSettingActions.openModalInChild());
		openModelConfirm();
	};

	const handleCloseModalConfirm = () => {
		dispatch(stickerSettingActions.closeModalInChild());
		closeModelConfirm();
		handleClosePanel();
	};

	const handleArchiveChannel = async () => {
		try {
			await dispatch(channelsActions.archiveChannel({ channelId: channel.id, clanId: currentClanId as string })).unwrap();
			dispatch(
				toastActions.addToast({
					message: isThread ? t('toastArchiveThread') : t('toastArchiveChannel'),
					type: 'success',
					autoClose: 3000
				})
			);
			if (channel.id === currentChannelId || channel.id === selectedChannel) {
				if (currentClanId) {
					navigate(toMembersPage(currentClanId));
				} else {
					navigate(`/chat/direct/friends`);
				}
			}
		} catch (error) {
			// Ignored intentionally or handled globally
		} finally {
			handleCloseArchiveConfirm();
		}
	};

	const [openArchiveConfirm, closeArchiveConfirm] = useModal(() => {
		const keyPrefix = isThread ? 'modalConfirmArchiveThread' : 'modalConfirmArchiveChannel';
		return (
			<ModalConfirm
				handleCancel={handleCloseArchiveConfirm}
				handleConfirm={handleArchiveChannel}
				title={t(`${keyPrefix}.title`)}
				buttonName={t(`${keyPrefix}.button`)}
				message={t(`${keyPrefix}.textConfirm`)}
			/>
		);
	});

	const handleOpenArchiveConfirm = () => {
		dispatch(stickerSettingActions.openModalInChild());
		openArchiveConfirm();
	};

	const handleCloseArchiveConfirm = () => {
		dispatch(stickerSettingActions.closeModalInChild());
		closeArchiveConfirm();
		handleClosePanel();
	};

	const handleScheduleMute = (duration: number) => {
		menuOpenMute.current = false;

		const body: MuteChannelPayload = {
			channel_id: channelId || '0',
			mute_time: duration !== Infinity ? duration : EMuteState.MUTED_INFINITY,
			clan_id: currentClanId || ''
		};
		dispatch(notificationSettingActions.setMuteChannel(body));
	};

	const muteOrUnMuteChannel = (active: number) => {
		const body: MuteChannelPayload = {
			channel_id: channelId || '0',
			clan_id: currentClanId || '',
			mute_time: active
		};
		dispatch(notificationSettingActions.setMuteChannel(body));
	};

	const setNotification = (notificationType: number | 0) => {
		menuOpenNoti.current = false;
		if (notificationType) {
			const body = {
				channel_id: channelId || '0',
				notification_type: notificationType || 0,
				clan_id: currentClanId || '',
				is_current_channel: channelId === currentChannelId
			};
			dispatch(notificationSettingActions.setNotificationSetting(body));
		} else {
			dispatch(
				notificationSettingActions.deleteNotiChannelSetting({
					channel_id: channelId || '0',
					clan_id: currentClanId || '',
					is_current_channel: channelId === currentChannelId
				})
			);
		}
		handleClosePanel();
	};

	useEffect(() => {
		if (!getNotificationChannelSelected?.time_mute_seconds) {
			if (channel.parent_id === '0' || !channel.parent_id) {
				setNameChildren(t('menu.notification.muteChannelStatus'));
			} else {
				setNameChildren(t('menu.notification.muteThreadStatus'));
			}
			setmutedUntil('');
		} else {
			if (channel.parent_id === '0' || !channel.parent_id) {
				setNameChildren(t('menu.notification.unmuteChannelStatus'));
			} else {
				setNameChildren(t('menu.notification.unmuteThreadStatus'));
			}
			if (getNotificationChannelSelected?.time_mute_seconds) {
				const timeMute = getNotificationChannelSelected.time_mute_seconds;
				const currentTime = Date.now();
				if (timeMute > currentTime) {
					const formattedDate = format(timeMute, 'dd/MM, HH:mm');
					setmutedUntil(`${t('menu.notification.mutedUntil')} ${formattedDate}`);
				}
			}
		}
		if (defaultNotificationCategory?.notification_setting_type) {
			setDefaultNotifiName(notiLabelsTranslated[defaultNotificationCategory?.notification_setting_type]);
		} else if (defaultNotificationClan?.notification_setting_type) {
			setDefaultNotifiName(notiLabelsTranslated[defaultNotificationClan.notification_setting_type]);
		}
	}, [getNotificationChannelSelected, defaultNotificationCategory, defaultNotificationClan, notiLabelsTranslated]);

	const handleClosePanel = useCallback(() => {
		setIsShowPanelChannel(false);
	}, []);

	const handleCreateThread = () => {
		handleClosePanel();
		if (channel.id !== currentChannelId) {
			navigate(toChannelPage(channel.id, channel.clan_id || currentClanId || ''));
		}
		dispatch(topicsActions.setIsShowCreateTopic(false));
		dispatch(searchMessagesActions.setIsSearchMessage({ channelId: channel.id, isSearchMessage: false }));
		dispatch(threadsActions.setNameThreadError(''));
		dispatch(threadsActions.setMessageThreadError(''));
		setOpenThreadMessageState(false);
		dispatch(threadsActions.setIsShowCreateThread({ channelId: channel.id, isShowCreateThread: true }));
	};

	const menuOpenMute = useRef(false);
	const menuOpenNoti = useRef(false);
	const shouldKeepPanelOpen = useCallback(() => menuOpenMute.current || menuOpenNoti.current, []);

	const { panelRef, positionTop } = usePanelPosition(coords, handleClosePanel, rootRef, shouldKeepPanelOpen);

	const handleOpenCreateChannelModal = () => {
		dispatch(
			channelsActions.setCurrentCategory({
				clanId: currentClanId || '',
				category: currentCategory
			})
		);
		dispatch(channelsActions.openCreateNewModalChannel({ isOpen: true, clanId: currentClanId as string }));
	};

	const { handleMarkAsReadChannel, statusMarkAsReadChannel } = useMarkAsRead();
	useEffect(() => {
		if (statusMarkAsReadChannel === 'success' || statusMarkAsReadChannel === 'error') {
			setIsShowPanelChannel(false);
		}
	}, [statusMarkAsReadChannel, t]);

	const shouldShowNotificationSettings =
		channel &&
		channel.type !== undefined &&
		(channel.type === typeChannel.text || channel.type === typeChannel.thread || (isThread && channel.parent_id && channel.parent_id !== '0'));

	const menuMute = useMemo(() => {
		const menuItems = [
			<ItemPanel children={t('menu.notification.for15Minutes')} onClick={() => handleScheduleMute(FOR_15_MINUTES_SEC)} />,
			<ItemPanel children={t('menu.notification.for1Hour')} onClick={() => handleScheduleMute(FOR_1_HOUR_SEC)} />,
			<ItemPanel children={t('menu.notification.for3Hours')} onClick={() => handleScheduleMute(FOR_3_HOURS_SEC)} />,
			<ItemPanel children={t('menu.notification.for8Hours')} onClick={() => handleScheduleMute(FOR_8_HOURS_SEC)} />,
			<ItemPanel children={t('menu.notification.for24Hours')} onClick={() => handleScheduleMute(FOR_24_HOURS_SEC)} />,
			<ItemPanel children={t('menu.notification.untilTurnedBackOn')} onClick={() => handleScheduleMute(Infinity)} />
		];
		return <>{menuItems}</>;
	}, [t]);

	const menuNoti = useMemo(() => {
		const menuItems = [
			<ItemPanel
				children={t('menu.notification.useCategoryDefault')}
				type="radio"
				name="NotificationSetting"
				defaultNotifi={true}
				checked={
					getNotificationChannelSelected?.notification_setting_type === ENotificationTypes.DEFAULT ||
					getNotificationChannelSelected?.notification_setting_type === undefined
				}
				subText={defaultNotifiName}
				onClick={() => setNotification(ENotificationTypes.DEFAULT)}
			/>
		];

		notificationTypesListTranslated.map((notification) =>
			menuItems.push(
				<ItemPanel
					children={notification.label}
					notificationId={notification.value}
					type="radio"
					name="NotificationSetting"
					key={notification.value}
					checked={getNotificationChannelSelected?.notification_setting_type === notification.value}
					onClick={() => setNotification(notification.value)}
				/>
			)
		);

		return <>{menuItems}</>;
	}, [notificationTypesListTranslated, t, getNotificationChannelSelected, defaultNotifiName]);

	const handleOpenMenuMute = useCallback((visible: boolean) => {
		menuOpenMute.current = visible;
	}, []);
	const handleOpenMenuNoti = useCallback((visible: boolean) => {
		menuOpenNoti.current = visible;
	}, []);

	const onToggleMenuMute = useCallback(() => {
		muteOrUnMuteChannel(EMuteState.MUTED_INFINITY);
		menuOpenMute.current = false;
	}, []);

	const isFavoriteCategory = channel?.category_id === FAVORITE_CATEGORY_ID;

	const isHideArchive =
		channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE ||
		channel.type === ChannelType.CHANNEL_TYPE_STREAMING ||
		channel.type === ChannelType.CHANNEL_TYPE_APP ||
		channel.id === welcomeChannelId;

	return (
		<div
			ref={panelRef}
			tabIndex={-1}
			style={{ left: coords.mouseX, bottom: positionTop ? '12px' : 'auto', top: positionTop ? 'auto' : coords.mouseY }}
			className="mz-glass-elevated outline-none fixed top-full bg-theme-contexify border-theme-primary rounded-xl shadow z-30 w-[200px] py-[10px] px-[10px]"
		>
			{!isFavoriteCategory && (
				<GroupPanels>
					<ItemPanel
						onClick={statusMarkAsReadChannel === 'pending' ? undefined : () => handleMarkAsReadChannel(channel)}
						disabled={statusMarkAsReadChannel === 'pending'}
					>
						{statusMarkAsReadChannel === 'pending' ? t('menu.notification.processing') : t('menu.watchMenu.markAsRead')}
					</ItemPanel>
				</GroupPanels>
			)}
			<GroupPanels>
				<ItemPanel
					children={t('menu.inviteMenu.copyLink')}
					onClick={() => {
						copyChannelLink(currentClanId as string, channel.id);
						handleClosePanel();
					}}
				/>
			</GroupPanels>
			{channel.parent_id === '0' || !channel.parent_id ? (
				<>
					<GroupPanels>
						{!isHideArchive && hasArchiveChannelPermission && (
							<ItemPanel children={t('menu.notification.archiveChannel')} onClick={handleOpenArchiveConfirm} />
						)}
						{!getNotificationChannelSelected?.time_mute_seconds ? (
							<Menu
								trigger="hover"
								menu={menuMute}
								align={{
									points: ['bl', 'br']
								}}
								className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
								onVisibleChange={handleOpenMenuMute}
							>
								<div>
									<ItemPanel children={nameChildren} dropdown="change here" onClick={onToggleMenuMute} />
								</div>
							</Menu>
						) : (
							<ItemPanel children={nameChildren} onClick={() => muteOrUnMuteChannel(EMuteState.UN_MUTE)} subText={mutedUntil} />
						)}

						{shouldShowNotificationSettings && (
							<Menu
								menu={menuNoti}
								trigger="hover"
								align={{
									points: ['bl', 'br']
								}}
								onVisibleChange={handleOpenMenuNoti}
								className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
							>
								<div>
									<ItemPanel
										children={t('menu.notification.notification')}
										dropdown="change here"
										subText={
											getNotificationChannelSelected?.notification_setting_type === ENotificationTypes.DEFAULT ||
											getNotificationChannelSelected?.notification_setting_type === undefined
												? defaultNotifiName
												: notiLabelsTranslated[getNotificationChannelSelected?.notification_setting_type || 0]
										}
									/>
								</div>
							</Menu>
						)}
						{isFavorite ? (
							<ItemPanel children={t('menu.inviteMenu.unMarkFavorite')} onClick={removeFavoriteChannel} />
						) : (
							<ItemPanel children={t('menu.inviteMenu.markFavorite')} onClick={maskFavoriteChannel} />
						)}
					</GroupPanels>

					{channel.type === ChannelType.CHANNEL_TYPE_CHANNEL && !isThread && canManageThread && (
						<GroupPanels>
							<ItemPanel children={t('menu.organizationMenu.createThread')} onClick={handleCreateThread} />
						</GroupPanels>
					)}

					{canManageChannel && (
						<GroupPanels>
							<ItemPanel onClick={handleEditChannel} children={t('menu.organizationMenu.edit')} />
							{channel.type === typeChannel.text && (
								<ItemPanel children={t('menu.organizationMenu.createTextChannel')} onClick={handleOpenCreateChannelModal} />
							)}
							{channel.type === typeChannel.voice && (
								<ItemPanel children={t('menu.organizationMenu.createVoiceChannel')} onClick={handleOpenCreateChannelModal} />
							)}
							{welcomeChannelId !== channel.id && (
								<ItemPanel onClick={handleDeleteChannel} children={t('menu.organizationMenu.deleteChannel')} danger />
							)}
						</GroupPanels>
					)}
				</>
			) : (
				<>
					<GroupPanels>
						{!isHideArchive && hasManageThreadPermission && (
							<ItemPanel
								children={isThread ? t('menu.notification.archiveThread') : t('menu.notification.archiveChannel')}
								onClick={handleOpenArchiveConfirm}
							/>
						)}
						{!getNotificationChannelSelected?.time_mute_seconds ? (
							<Menu
								trigger="hover"
								menu={menuMute}
								align={{
									points: ['bl', 'br']
								}}
								className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
								onVisibleChange={handleOpenMenuMute}
							>
								<div>
									<ItemPanel children={nameChildren} dropdown="change here" onClick={onToggleMenuMute} />
								</div>
							</Menu>
						) : (
							<ItemPanel children={nameChildren} onClick={() => muteOrUnMuteChannel(EMuteState.UN_MUTE)} subText={mutedUntil} />
						)}

						{shouldShowNotificationSettings && (
							<Menu
								menu={menuNoti}
								trigger="hover"
								align={{
									points: ['bl', 'br']
								}}
								onVisibleChange={handleOpenMenuNoti}
								className="mz-glass-elevated bg-theme-contexify text-theme-primary border-theme-primary rounded-xl ml-[3px] py-[6px] px-[8px] w-[200px]"
							>
								<div>
									<ItemPanel
										children={t('menu.notification.notification')}
										dropdown="change here"
										subText={
											getNotificationChannelSelected?.notification_setting_type === ENotificationTypes.DEFAULT ||
											getNotificationChannelSelected?.notification_setting_type === undefined
												? defaultNotifiName
												: notiLabelsTranslated[getNotificationChannelSelected?.notification_setting_type || 0]
										}
									/>
								</div>
							</Menu>
						)}
						{canLeaveThread && <ItemPanel onClick={handleOpenModalConfirm} children={t('menu.manageThreadMenu.leaveThread')} danger />}
					</GroupPanels>

					{hasManageThreadPermission && (
						<GroupPanels>
							<ItemPanel onClick={handleEditChannel} children={t('menu.manageThreadMenu.editThread')} />
							<ItemPanel onClick={handleDeleteChannel} children={t('menu.manageThreadMenu.deleteThread')} danger />
						</GroupPanels>
					)}
				</>
			)}
		</div>
	);
};

export default PanelChannel;
