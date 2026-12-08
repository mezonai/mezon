import {
	toChannelPage,
	useAppParams,
	useChatSending,
	useCustomNavigate,
	useGifsStickersEmoji,
	useMemberStatus,
	useMenu,
	usePathMatch
} from '@mezon/core';
import type { DirectEntity, RootState } from '@mezon/store';
import {
	EInvoice,
	EStateFriend,
	appActions,
	audioCallActions,
	canvasAPIActions,
	channelsActions,
	directActions,
	galleryActions,
	getStore,
	getStoreAsync,
	pinMessageActions,
	searchMessagesActions,
	selectAllAccount,
	selectAllTopics,
	selectChannelById,
	selectCurrentChannel,
	selectCurrentChannelAgeRestricted,
	selectCurrentChannelCategoryId,
	selectCurrentChannelChannelId,
	selectCurrentChannelClanId,
	selectCurrentChannelId,
	selectCurrentChannelLabel,
	selectCurrentChannelParentId,
	selectCurrentChannelPrivate,
	selectCurrentChannelType,
	selectCurrentClanId,
	selectCurrentDM,
	selectDefaultNotificationCategory,
	selectDefaultNotificationClanByClanId,
	selectFriendById,
	selectIsInCall,
	selectIsPinModalOpenFor,
	selectIsShowCanvas,
	selectIsShowChatStream,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectIsShowMemberList,
	selectIsShowMemberListDM,
	selectIsShowPinBadgeByChannelId,
	selectIsShowPinBadgeByDmId,
	selectIsThreadModalVisible,
	selectIsUseProfileDM,
	selectMediaChannelViewMode,
	selectMemberByGroupId,
	selectNotifiSettingsEntitiesById,
	selectOpenVoiceCall,
	selectPinMessageByChannelId,
	selectSession,
	selectStatusInVoice,
	selectTimelineViewMode,
	selectUpdateDmGroupError,
	selectUpdateDmGroupLoading,
	threadsActions,
	toastActions,
	topicsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IMessageSendPayload } from '@mezon/utils';
import { IMessageTypeCallLog, SubPanelName, createImgproxyUrl, ensureMediaPermission, generateE2eId, isRealClanId } from '@mezon/utils';
import type { ApiMessageAttachment, ApiMessageMention, ApiMessageRef } from 'mezon-js';
import { ChannelStreamMode, ChannelType, NotificationType } from 'mezon-js';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { useEditGroupModal } from '../../hooks/useEditGroupModal';
import { AppChannelListIcon } from '../ChannelList/AppChannelListIcon';
import CreateMessageGroup from '../DmList/CreateMessageGroup';
import { UserStatusIconDM } from '../MemberProfile';
import ModalEditGroup from '../ModalEditGroup';
import { NotificationTooltip } from '../NotificationList';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import SearchMessageChannel from '../SearchMessageChannel';
import { GalleryModal, useGalleryTarget } from './GalleryModal';
import CanvasModal from './TopBarComponents/Canvas/CanvasModal';
import FileModal from './TopBarComponents/FilesModal';
import NotificationSetting from './TopBarComponents/NotificationSetting';
import PinnedMessages from './TopBarComponents/PinnedMessages';

import ThreadModal from './TopBarComponents/Threads/ThreadModal';
import { useActivityStripCollapsed } from './activityStripState';

export type ChannelTopbarProps = {
	isChannelVoice?: boolean;
	mode?: ChannelStreamMode;
	isMemberPath?: boolean;
	isChannelPath?: boolean;
};

const ChannelTopbar = memo(({ children, isSidePanelOpen = false }: { children?: ReactNode; isSidePanelOpen?: boolean }) => {
	const { setSubPanelActive } = useGifsStickersEmoji();

	const dispatch = useDispatch();
	const onMouseDownTopbar = () => {
		setSubPanelActive(SubPanelName.NONE);
		dispatch(topicsActions.setFocusTopicBox(false));
		dispatch(threadsActions.setFocusThreadBox(false));
	};
	return (
		<div onMouseDown={onMouseDownTopbar} className="h-full max-sbm:z-20 flex min-w-0 w-full items-center justify-between flex-shrink">
			<TopBarChannelText isSidePanelOpen={isSidePanelOpen} />
			{children}
		</div>
	);
});

const TopBarChannelText = memo(({ isSidePanelOpen = false }: { isSidePanelOpen?: boolean }) => {
	const { t } = useTranslation('channelTopbar');
	const channelParentId = useSelector(selectCurrentChannelParentId);
	const channelLabel = useSelector(selectCurrentChannelLabel);
	const channelPrivate = useSelector(selectCurrentChannelPrivate);
	const channelType = useSelector(selectCurrentChannelType);
	const channelAgeRestricted = useSelector(selectCurrentChannelAgeRestricted);
	const currentClanId = useSelector(selectCurrentClanId);
	const memberPath = `/chat/clans/${currentClanId}/member-safety`;
	const channelPath = `/chat/clans/${currentClanId}/channel-setting`;
	const guidePath = `/chat/clans/${currentClanId}/guide`;
	const { isMemberPath, isChannelPath, isGuidePath } = usePathMatch({
		isMemberPath: memberPath,
		isChannelPath: channelPath,
		isGuidePath: guidePath
	});
	const channelParent = useAppSelector((state) => selectChannelById(state, (channelParentId ? (channelParentId as string) : '') ?? '')) || null;

	const navigate = useCustomNavigate();
	const dispatch = useAppDispatch();

	const { setStatusMenu } = useMenu();

	const openMenu = useCallback(() => {
		setStatusMenu(true);
		dispatch(appActions.setIsShowMemberList(false));
		dispatch(appActions.setIsUseProfileDM(false));
	}, [setStatusMenu, dispatch]);

	const closeMenu = useCallback(() => {
		const isMobile = window.innerWidth < 640;
		if (isMobile) {
			setStatusMenu(false);
		}
	}, [setStatusMenu]);

	const handleNavigateToParent = () => {
		if (!channelParent?.id || !isRealClanId(channelParent?.clan_id)) {
			return;
		}
		navigate(toChannelPage(channelParent.id, channelParent.clan_id));
		closeMenu();
	};
	const currentDmGroup = useSelector(selectCurrentDM);
	const channelDmGroupLabel = useMemo(() => {
		if (currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP) {
			return currentDmGroup?.channel_label || currentDmGroup?.usernames?.join(',');
		}
		return currentDmGroup?.channel_label;
	}, [currentDmGroup?.channel_label, currentDmGroup?.type, currentDmGroup?.usernames]);
	const dmUserAvatar = useMemo(() => {
		if (currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP) {
			return currentDmGroup?.channel_avatar || '/assets/images/avatar-group.png';
		}

		if (currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM && currentDmGroup?.user_ids) {
			return currentDmGroup.avatars?.at(-1) || undefined;
		}
	}, [currentDmGroup]);

	const updateDmGroupLoading = useAppSelector((state) => selectUpdateDmGroupLoading(currentDmGroup?.channel_id || '0')(state));
	const updateDmGroupError = useAppSelector((state) => selectUpdateDmGroupError(currentDmGroup?.channel_id || '0')(state));

	const editGroupModal = useEditGroupModal({
		channelId: currentDmGroup?.channel_id,
		currentGroupName: channelDmGroupLabel || '',
		currentAvatar: currentDmGroup?.channel_avatar || ''
	});

	const handleOpenEditModal = useCallback(() => {
		if (currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP) {
			editGroupModal.openEditModal();
		}
	}, [currentDmGroup?.type, editGroupModal]);

	const handleCloseCanvas = () => {
		dispatch(appActions.setIsShowCanvas(false));
		closeMenu();
	};

	const pagePathTitle = useMemo(() => {
		if (isChannelPath) {
			return t('pageTitle.channels');
		}
		if (isMemberPath) {
			return t('pageTitle.members');
		}
		if (isGuidePath) {
			return t('pageTitle.guideClan');
		}
		return '';
	}, [isChannelPath, isGuidePath, isMemberPath, t]);
	const userStatus = useMemberStatus(currentDmGroup?.user_ids?.[0] || '');
	const checkInvoice = useSelector((state) => selectStatusInVoice(state, currentDmGroup?.user_ids?.[0] || ''));
	const dmPeerUserId = currentDmGroup?.type !== ChannelType.CHANNEL_TYPE_GROUP ? currentDmGroup?.user_ids?.[0] : undefined;

	const handleJoinVoice = () => {
		if (!checkInvoice || currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP) {
			return;
		}
		const link = toChannelPage(checkInvoice.channelId, checkInvoice.clanId);
		navigate(link);
	};

	return (
		<>
			<div
				className={`flex relative flex-1 min-w-0 overflow-hidden items-center gap-2 text-theme-primary ${isSidePanelOpen ? 'mr-2' : 'mr-5'}`}
			>
				<div className="flex w-10 sbm:hidden pl-3 px-2 text-[var(--mz-icon)]" onClick={openMenu} role="button">
					<MezonIcon icon={MzIcons20.mzMenu} />
				</div>

				{pagePathTitle ? (
					<p className="text-base font-semibold truncate max-sbm:max-w-[180px]">{pagePathTitle}</p>
				) : (
					!!channelType && (
						<>
							{channelParent && (
								<div className="flex gap-1 items-center truncate max-sbm:hidden cursor-pointer" onClick={handleNavigateToParent}>
									<ChannelTopbarLabel
										isPrivate={!!channelParent?.channel_private}
										isAgeRestricted={channelParent?.age_restricted === 1}
										label={channelParent?.channel_label || ''}
										type={channelParent?.type || ChannelType.CHANNEL_TYPE_CHANNEL}
									/>
									<MezonIcon icon={MzIcons20.mzChevronRight} className="text-[var(--mz-icon)]" />
								</div>
							)}
							<ChannelTopbarLabel
								isPrivate={!!channelPrivate}
								isAgeRestricted={channelAgeRestricted === 1}
								label={channelLabel || ''}
								type={channelType || ChannelType.CHANNEL_TYPE_CHANNEL}
								onClick={handleCloseCanvas}
								compact={isSidePanelOpen}
							/>
							{isRealClanId(currentClanId) &&
								channelType !== ChannelType.CHANNEL_TYPE_MEZON_VOICE &&
								channelType !== ChannelType.CHANNEL_TYPE_STREAMING && <ActivityStripToggleButton compact={isSidePanelOpen} />}
						</>
					)
				)}

				{!isRealClanId(currentClanId) && (
					<div
						className="h-9 flex items-center gap-3 flex-1 min-w-0 relative"
						data-e2e={generateE2eId(`chat.direct_message.header.left_container`)}
					>
						<DmTopbarAvatar
							isGroup={currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP}
							avatar={dmUserAvatar}
							avatarName={currentDmGroup?.usernames?.at(0)}
							userId={dmPeerUserId}
						/>
						{currentDmGroup?.type !== ChannelType.CHANNEL_TYPE_GROUP && (
							<div className="absolute top-6 left-5 w-3 h-3" data-e2e={generateE2eId('icon.profile_status')}>
								<UserStatusIconDM status={userStatus?.status} />
							</div>
						)}
						<div
							key={`${channelDmGroupLabel}_${currentDmGroup?.channel_id as string}_display`}
							className={`flex items-center gap-2 overflow-hidden whitespace-nowrap text-ellipsis group ${
								currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP
									? 'cursor-pointer text-theme-primary-hover transition-colors bg-item-theme-hover rounded-lg pl-2 pr-4'
									: 'pointer-events-none cursor-default'
							} font-medium bg-transparent outline-none leading-10 text-theme-primary  min-w-content `}
							onClick={handleOpenEditModal}
							title={currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP ? t('tooltips.clickToEdit') : channelDmGroupLabel}
							data-e2e={generateE2eId(`chat.direct_message.chat_item.namegroup`)}
						>
							<div className="flex flex-col justify-center gap-1 h-8 min-w-0">
								<div className="flex items-center min-w-0">
									<span className="truncate min-w-0 h-4 leading-4">{channelDmGroupLabel}</span>
									<ProNameBadge userId={dmPeerUserId} className="ml-1 pointer-events-auto" />
								</div>
								{currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP && currentDmGroup.channel_id && (
									<MemberGroup channelId={currentDmGroup.channel_id} />
								)}
								{!!checkInvoice && currentDmGroup?.type !== ChannelType.CHANNEL_TYPE_GROUP && (
									<span
										className="truncate min-w-0 h-4 text-xs flex gap-1 items-center cursor-pointer pointer-events-auto"
										onClick={handleJoinVoice}
										data-e2e={generateE2eId(`chat.direct_message.header.left_container.in_voice_status`)}
									>
										{checkInvoice?.status === EInvoice.INVOICE ? (
											<>
												<MezonIcon icon={MzIcons16.mzSpeaker} className="text-[var(--mz-online,#23a55a)]" />
												{t('invoice')}
											</>
										) : (
											<>
												<MezonIcon icon={MzIcons16.mzScreenShare} className="text-[var(--mz-online,#23a55a)]" />
												{t('shareScreen')}
											</>
										)}
									</span>
								)}
							</div>
							{currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP && (
								<MezonIcon
									icon={MzIcons16.mzEdit}
									className="opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex-shrink-0 text-[var(--mz-icon)]"
								/>
							)}
						</div>
					</div>
				)}
			</div>
			<div className={`flex items-center flex-shrink-0 ${isSidePanelOpen ? 'gap-2' : 'gap-2 sm:gap-4'}`}>
				{!pagePathTitle &&
					(channelType ? (
						<ChannelTopbarTools
							isPagePath={!!isMemberPath || !!isChannelPath}
							isStream={channelType === ChannelType.CHANNEL_TYPE_STREAMING}
							isVoice={channelType === ChannelType.CHANNEL_TYPE_MEZON_VOICE}
							isApp={channelType === ChannelType.CHANNEL_TYPE_APP}
							isThread={!!(channelParentId !== '0' && channelParentId)}
							compact={isSidePanelOpen}
						/>
					) : (
						<DmTopbarTools />
					))}

				{!isMemberPath && !isChannelPath && channelType !== ChannelType.CHANNEL_TYPE_STREAMING && (
					<div className={isSidePanelOpen ? 'hidden min-[1360px]:block' : undefined}>
						<SearchMessageChannel mode={channelType ? ChannelStreamMode.STREAM_MODE_CHANNEL : ChannelStreamMode.STREAM_MODE_DM} />
					</div>
				)}
			</div>

			{editGroupModal.isEditModalOpen && (
				<ModalEditGroup
					isOpen={editGroupModal.isEditModalOpen}
					onClose={editGroupModal.closeEditModal}
					onSave={editGroupModal.handleSave}
					onImageUpload={editGroupModal.handleImageUpload}
					groupName={editGroupModal.groupName}
					onGroupNameChange={editGroupModal.setGroupName}
					imagePreview={editGroupModal.imagePreview}
					isLoading={updateDmGroupLoading}
					error={updateDmGroupError}
				/>
			)}
		</>
	);
});

const ActivityStripToggleButton = memo(({ compact = false }: { compact?: boolean }) => {
	const { t } = useTranslation('channelTopbar');
	const currentChannelId = useSelector(selectCurrentChannelId);
	const isShowCanvas = useSelector(selectIsShowCanvas);
	const pinMessages = useAppSelector((state) => selectPinMessageByChannelId(state, currentChannelId || ''));
	const allTopics = useSelector(selectAllTopics);
	const [collapsed, toggleCollapsed] = useActivityStripCollapsed();

	const topicCount = useMemo(() => {
		if (!allTopics?.length || !currentChannelId) return 0;
		return allTopics.filter((tp) => tp.channel_id === currentChannelId).length;
	}, [allTopics, currentChannelId]);

	const pinCount = pinMessages?.length || 0;

	if (isShowCanvas || (pinCount === 0 && topicCount === 0)) {
		return null;
	}

	const summaryParts: string[] = [];
	if (topicCount > 0) {
		summaryParts.push(
			topicCount === 1 ? t('activityStrip.topics_one', { count: topicCount }) : t('activityStrip.topics_other', { count: topicCount })
		);
	}
	if (pinCount > 0) {
		summaryParts.push(pinCount === 1 ? t('activityStrip.pins_one', { count: pinCount }) : t('activityStrip.pins_other', { count: pinCount }));
	}

	const tooltip = collapsed ? t('activityStrip.expand') : t('activityStrip.collapse');

	return (
		<button
			type="button"
			data-testid="mz-activity-strip-toggle"
			aria-expanded={!collapsed}
			aria-label={tooltip}
			title={tooltip}
			onClick={toggleCollapsed}
			className={`hidden sm:inline-flex items-center gap-1.5 ${compact ? 'px-1.5 py-1' : 'px-2.5 py-1'} rounded-full border text-xs font-medium shrink-0 transition-colors cursor-pointer`}
			style={{
				background: collapsed ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
				borderColor: collapsed ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
				color: collapsed ? 'var(--mz-t1, var(--text-theme-message))' : 'var(--mz-t2, var(--text-theme-primary))'
			}}
		>
			<MezonIcon icon={collapsed ? MzIcons16.mzChevronDown : MzIcons16.mzChevronUp} className="text-[var(--mz-icon)] shrink-0" />
			<span className={compact ? 'hidden 2xl:inline truncate max-w-[180px]' : 'truncate max-w-[180px]'}>{summaryParts.join(' · ')}</span>
		</button>
	);
});

const ChannelTopbarLabel = memo(
	({
		type,
		label,
		isPrivate,
		isAgeRestricted = false,
		onClick,
		compact = false
	}: {
		type: ChannelType;
		label: string;
		isPrivate: boolean;
		isAgeRestricted?: boolean;
		onClick?: () => void;
		compact?: boolean;
	}) => {
		const { setStatusMenu } = useMenu();

		const handleClick = () => {
			const isMobile = window.innerWidth < 640;
			if (isMobile) {
				setStatusMenu(false);
			}
			onClick?.();
		};

		const renderIcon = () => {
			if (type === ChannelType.CHANNEL_TYPE_CHANNEL && isAgeRestricted) {
				return <MezonIcon icon={MzIcons20.mzChannelWarning} className="text-[var(--mz-icon)]" />;
			}
			if (!isPrivate) {
				switch (type) {
					case ChannelType.CHANNEL_TYPE_CHANNEL:
						return <MezonIcon icon={MzIcons20.mzChannel} className="text-[var(--mz-icon)]" />;
					case ChannelType.CHANNEL_TYPE_THREAD:
						return <MezonIcon icon={MzIcons20.mzThread} className="text-[var(--mz-icon)]" />;
					case ChannelType.CHANNEL_TYPE_MEZON_VOICE:
						return <MezonIcon icon={MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />;
					case ChannelType.CHANNEL_TYPE_STREAMING:
						return <MezonIcon icon={MzIcons20.mzLive} className="text-[var(--mz-icon)]" />;
					case ChannelType.CHANNEL_TYPE_APP:
						return <AppChannelListIcon isEmphasized size={16} />;
					default:
						return <MezonIcon icon={MzIcons20.mzChannel} className="text-[var(--mz-icon)]" />;
				}
			}
			switch (type) {
				case ChannelType.CHANNEL_TYPE_CHANNEL:
					return <MezonIcon icon={MzIcons20.mzChannelPrivate} className="text-[var(--mz-icon)]" />;
				case ChannelType.CHANNEL_TYPE_THREAD:
					return <MezonIcon icon={MzIcons20.mzThreadPrivate} className="text-[var(--mz-icon)]" />;
				case ChannelType.CHANNEL_TYPE_MEZON_VOICE:
					return <MezonIcon icon={MzIcons20.mzSpeakerLock} className="text-[var(--mz-icon)]" />;
				case ChannelType.CHANNEL_TYPE_STREAMING:
					return <MezonIcon icon={MzIcons20.mzLive} className="text-[var(--mz-icon)]" />;
				case ChannelType.CHANNEL_TYPE_APP:
					return <AppChannelListIcon isEmphasized size={16} />;
				default:
					return <MezonIcon icon={MzIcons20.mzChannelPrivate} className="text-[var(--mz-icon)]" />;
			}
		};

		return (
			<div className={`flex items-center text-lg ${compact ? 'gap-1.5' : 'gap-3'} min-w-0`} onClick={onClick}>
				<div className="flex flex-shrink-0 items-center justify-center text-theme-message">{renderIcon()}</div>
				<p className="flex-1 min-w-0 text-base font-semibold leading-5 truncate text-theme-message">{label}</p>
			</div>
		);
	}
);

const ChannelTopbarTools = memo(
	({
		isPagePath,
		isThread,
		isApp,
		isVoice,
		isStream,
		compact = false
	}: {
		isVoice: boolean;
		isPagePath: boolean;
		isThread: boolean;
		isApp: boolean;
		isStream: boolean;
		compact?: boolean;
	}) => {
		const dispatch = useAppDispatch();
		const isTimelineView = useAppSelector(selectTimelineViewMode);
		const isCanvas = useAppSelector(selectIsShowCanvas);
		const { setStatusMenu } = useMenu();

		if (isPagePath) {
			return null;
		}

		const closeMenuOnMobile = () => {
			const isMobile = window.innerWidth < 640;
			if (isMobile) {
				setStatusMenu(false);
			}
		};

		const setTurnOffThreadMessage = async () => {
			const store = await getStoreAsync();
			const state = store.getState();
			const currentChannelId = selectCurrentChannelId(state);
			const isShowCreateThread = selectIsShowCreateThread(state as RootState, currentChannelId as string);
			const isShowCreateTopic = selectIsShowCreateTopic(state as RootState);
			if (isShowCreateThread) {
				dispatch(threadsActions.setOpenThreadMessageState(false));
				dispatch(threadsActions.setValueThread(null));
			}
			if (isShowCreateTopic) {
				dispatch(topicsActions.setOpenTopicMessageState(false));
				dispatch(topicsActions.setCurrentTopicInitMessage(null));
			}
			closeMenuOnMobile();
		};

		const fetchCanvasChannel = async () => {
			const store = await getStoreAsync();
			const state = store.getState();
			const channelId = selectCurrentChannelChannelId(state);
			const clanId = selectCurrentChannelClanId(state);
			dispatch(canvasAPIActions.getChannelCanvasList({ channel_id: channelId || '', clan_id: clanId || '' }));
			closeMenuOnMobile();
		};

		return (
			<div className={`items-center h-full flex`}>
				{!isStream ? (
					<div className="items-center gap-2 flex">
						<div className={`relative items-center ${compact ? 'gap-2' : 'gap-4'} hidden sbm:flex sbm:flex-row-reverse`}>
							<div className={`relative leading-5 h-5 border-left-theme-primary ${compact ? 'pl-2' : 'pl-4'}`}>
								<InboxButton />
							</div>
							<FileButton />
							<GalleryButton />
							<MuteButton />
							<PinButton
								isDMView={false}
								mode={ChannelStreamMode.STREAM_MODE_CHANNEL}
								styleCss={'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]'}
							/>
							{!isTimelineView && (
								<div onClick={setTurnOffThreadMessage}>
									<ChannelListButton />
								</div>
							)}
							{!isApp && <ThreadButton />}
							{!isCanvas && <TimelineViewToggleButton />}
							<CanvasButton onClick={fetchCanvasChannel} />
						</div>
						{!isTimelineView && (
							<div className="sbm:hidden mr-5" onClick={closeMenuOnMobile}>
								<ChannelListButton />
							</div>
						)}
					</div>
				) : (
					<div className="items-center gap-2 flex">
						<div className="relative items-center gap-4 hidden sbm:flex sbm:flex-row-reverse">
							<ChatButton closeMenuOnMobile={closeMenuOnMobile} />
						</div>
					</div>
				)}
			</div>
		);
	}
);

const DmTopbarAvatar = ({ isGroup, avatar, avatarName, userId }: { isGroup: boolean; avatar?: string; avatarName?: string; userId?: string }) => {
	if (isGroup) {
		if (avatar) {
			return (
				<div className="flex items-center justify-center">
					<img
						className="w-8 h-8 flex-shrink-0 rounded-full object-cover"
						src={createImgproxyUrl(avatar, { width: 100, height: 100, resizeType: 'fill-down' })}
						alt=""
						data-e2e={generateE2eId('avatar.image')}
					/>
				</div>
			);
		}
		return (
			<div className="flex items-center justify-center">
				<img className="w-8 h-8 flex-shrink-0 rounded-full object-cover" src="assets/images/avatar-group.png" alt="" />
			</div>
		);
	}
	return (
		<div className="flex items-center justify-center ">
			<UserAvatarFrame userId={userId}>
				{avatar ? (
					<img
						className="w-8 h-8 flex-shrink-0 rounded-full object-cover "
						src={createImgproxyUrl(avatar, { width: 100, height: 100, resizeType: 'fill-down' })}
						alt=""
						data-e2e={generateE2eId(`avatar.image`)}
					/>
				) : (
					<div className="size-8 rounded-full bg-bgDisable flex items-center justify-center">
						<MezonIcon icon={MzIcons20.mzUser} className="text-[var(--mz-icon)]" />
					</div>
				)}
			</UserAvatarFrame>
		</div>
	);
};

const DmTopbarTools = memo(() => {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const currentDmGroup = useSelector(selectCurrentDM);

	const isShowMemberListDM = useSelector(selectIsShowMemberListDM);
	const selectOpenVoice = useSelector(selectOpenVoiceCall);
	const isUseProfileDM = useSelector(selectIsUseProfileDM);
	const { setStatusMenu } = useMenu();
	const mode = currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM ? ChannelStreamMode.STREAM_MODE_DM : ChannelStreamMode.STREAM_MODE_GROUP;
	const { sendMessage } = useChatSending({ channelOrDirect: currentDmGroup, mode });
	const isInCall = useSelector(selectIsInCall);
	const infoFriend = useAppSelector((state: RootState) => selectFriendById(state, currentDmGroup?.user_ids?.[0] || ''));
	const userCurrent = useSelector(selectAllAccount);
	const isBlockUser = useMemo(() => infoFriend?.state === EStateFriend.BLOCK, [infoFriend]);

	const closeMenuOnMobile = useCallback(() => {
		const isMobile = window.innerWidth < 640;
		if (isMobile) {
			setStatusMenu(false);
		}
	}, [setStatusMenu]);
	const handleSend = useCallback(
		(
			content: IMessageSendPayload,
			mentions?: Array<ApiMessageMention>,
			attachments?: Array<ApiMessageAttachment>,
			references?: Array<ApiMessageRef>
		) => {
			const store = getStore();
			const state = store.getState();
			const sessionUser = selectSession(state);

			if (sessionUser) {
				sendMessage(content, mentions, attachments, references);
			} else {
				console.error('Session is not available');
			}
		},
		[sendMessage]
	);

	const handleStartCall = async (isVideoCall = false) => {
		closeMenuOnMobile();
		if (isInCall) {
			dispatch(toastActions.addToast({ message: t('toastMessages.youAreOnAnotherCall'), type: 'warning', autoClose: 3000 }));
			return;
		}
		const start = () => {
			if (!selectIsInCall(getStore().getState())) startCallDM(isVideoCall, currentDmGroup?.id, currentDmGroup?.user_ids?.[0]);
		};
		if (await ensureMediaPermission('microphone', start)) start();
	};

	const startCallDM = (isVideoCall = false, channelId?: string, userId?: string) => {
		if (!channelId) {
			dispatch(toastActions.addToast({ message: t('toastMessages.dmChannelIdMissing'), type: 'error', autoClose: 3000 }));
			return;
		}

		handleSend(
			{
				t: isVideoCall ? t('callMessages.startedVideoCall') : t('callMessages.startedVoiceCall'),
				callLog: {
					isVideo: isVideoCall,
					callLogType: IMessageTypeCallLog.STARTCALL,
					showCallBack: false
				}
			},
			[],
			[],
			[]
		);
		dispatch(audioCallActions.startDmCall({ groupId: channelId, isVideo: isVideoCall }));
		dispatch(audioCallActions.setGroupCallId(channelId));

		if (userId) {
			dispatch(audioCallActions.setUserCallId(userId));
		}

		dispatch(audioCallActions.setIsBusyTone(false));
	};
	const canShowCallButtons = currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM;
	const setIsUseProfileDM = useCallback(
		async (status: boolean) => {
			await dispatch(appActions.setIsUseProfileDM(status));
			closeMenuOnMobile();
		},
		[dispatch, closeMenuOnMobile]
	);

	const setIsShowMemberListDM = useCallback(
		async (status: boolean) => {
			await dispatch(appActions.setIsShowMemberListDM(status));
			closeMenuOnMobile();
		},
		[dispatch, closeMenuOnMobile]
	);

	useEffect(() => {
		if (selectOpenVoice?.open && currentDmGroup?.id === selectOpenVoice?.channelId) {
			const { hasVideo, channelId, userId } = selectOpenVoice;
			dispatch(audioCallActions.setCloseVoiceCall());
			const start = () => {
				if (!selectIsInCall(getStore().getState())) startCallDM(hasVideo, channelId, userId);
			};
			void ensureMediaPermission('microphone', start).then((granted) => {
				if (granted) start();
			});
		}
	}, [selectOpenVoice, currentDmGroup, sendMessage]);

	const isMe = useMemo(() => {
		if (currentDmGroup?.type !== ChannelType.CHANNEL_TYPE_DM) return false;
		return currentDmGroup?.user_ids?.[0] === userCurrent?.user?.id?.toString();
	}, [currentDmGroup?.type, currentDmGroup?.user_ids, userCurrent?.user?.id]);

	return (
		<div className="items-center h-full ml-auto flex justify-end max-sbm:mr-5">
			<div className="items-center gap-2 flex">
				<div className="justify-start items-center gap-[15px] flex ">
					{canShowCallButtons && !isBlockUser && !isMe && (
						<>
							<button
								title={t('tooltips.startVoiceCall')}
								onClick={() => handleStartCall()}
								className={`text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]`}
								data-e2e={generateE2eId(`chat.direct_message.header.right_container.call`)}
							>
								<MezonIcon icon={MzIcons20.mzCall} />
							</button>
							<button
								title={t('tooltips.startVideoCall')}
								onClick={() => handleStartCall(true)}
								className="text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]"
								data-e2e={generateE2eId(`chat.direct_message.header.right_container.video_call`)}
							>
								<MezonIcon icon={MzIcons20.mzVideo} />
							</button>
						</>
					)}
					<PinButton isDMView mode={mode} styleCss="text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]" />
					<GalleryButton />
					<div className="hidden sbm:flex">
						<FileButton />
					</div>
					{!isBlockUser && !isMe && <AddMemberToGroupDm currentDmGroup={currentDmGroup} />}
					{currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP && (
						<button
							title={!isShowMemberListDM ? t('tooltips.showMemberList') : t('tooltips.hideMemberList')}
							onClick={() => setIsShowMemberListDM(!isShowMemberListDM)}
							data-e2e={generateE2eId(`chat.direct_message.member_list.button`)}
							className={`mz-hover text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
								isShowMemberListDM ? 'text-[var(--mz-icon-selected)]' : ''
							}`}
						>
							<span>
								<MezonIcon icon={MzIcons20.mzMembers} />
							</span>
						</button>
					)}
					{currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM && (
						<button
							title={!isUseProfileDM ? t('tooltips.showUserProfile') : t('tooltips.hideUserProfile')}
							onClick={() => setIsUseProfileDM(!isUseProfileDM)}
							data-e2e={generateE2eId(`chat.direct_message.header.right_container.user_profile`)}
							className={`mz-hover text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
								isUseProfileDM ? 'text-[var(--mz-icon-selected)]' : ''
							}`}
						>
							<span>
								<MezonIcon icon={MzIcons20.mzUserCircle} />
							</span>
						</button>
					)}
				</div>
			</div>
		</div>
	);
});

function FileButton() {
	const { t } = useTranslation('channelTopbar');
	const [isShowFile, setIsShowFile] = useState<boolean>(false);
	const fileRef = useRef<HTMLDivElement | null>(null);

	const handleShowFile = () => {
		setIsShowFile(!isShowFile);
	};

	const handleClose = useCallback(() => {
		setIsShowFile(false);
	}, []);

	return (
		<div className="relative leading-5 h-5" ref={fileRef} data-e2e={generateE2eId('chat.channel_message.header.button.file')}>
			<button
				title={t('tooltips.files')}
				className={`focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowFile ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleShowFile}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon icon={MzIcons20.mzFile} />
			</button>
			{isShowFile && <FileModal onClose={handleClose} rootRef={fileRef} />}
		</div>
	);
}

function CanvasButton({ onClick }: { onClick?: () => void }) {
	const { t } = useTranslation('channelTopbar');
	const [isShowCanvas, setIsShowCanvas] = useState<boolean>(false);
	const canvasRef = useRef<HTMLDivElement | null>(null);
	const handleShowCanvas = async () => {
		setIsShowCanvas(!isShowCanvas);
		onClick?.();
	};

	const handleClose = useCallback(() => {
		setIsShowCanvas(false);
	}, []);

	return (
		<div className="relative leading-5 h-5" ref={canvasRef} data-e2e={generateE2eId('chat.channel_message.header.button.canvas')}>
			<button
				title={t('tooltips.canvas')}
				className={`group focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowCanvas ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleShowCanvas}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon icon={MzIcons20.mzCanvas} />
			</button>
			{isShowCanvas && <CanvasModal onClose={handleClose} rootRef={canvasRef} />}
		</div>
	);
}

function TimelineViewToggleButton() {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const isMediaChannelView = useAppSelector(selectMediaChannelViewMode);
	const handleToggle = useCallback(() => {
		dispatch(appActions.setMediaChannelViewMode(!isMediaChannelView));
		dispatch(appActions.setIsShowCanvas(false));
	}, [dispatch, isMediaChannelView]);

	return (
		<div className="relative leading-5 h-5" data-e2e={generateE2eId('chat.channel_message.header.button.timeline')}>
			<button
				title={isMediaChannelView ? t('tooltips.defaultView') : t('tooltips.timelineView')}
				onClick={handleToggle}
				className={`group focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isMediaChannelView ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon icon={MzIcons20.mzHistory} />
			</button>
		</div>
	);
}

function ThreadButton() {
	const { t } = useTranslation('channelTopbar');
	const isShowThread = useSelector(selectIsThreadModalVisible);

	const threadRef = useRef<HTMLDivElement | null>(null);

	const dispatch = useDispatch();

	const handleToggleThreads = () => {
		dispatch(threadsActions.toggleThreadModal());
	};

	return (
		<div className="relative leading-5 h-5 group" ref={threadRef} data-e2e={generateE2eId('chat.channel_message.header.button.thread')}>
			<button
				title={t('tooltips.threads')}
				className={`focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowThread ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleToggleThreads}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon icon={MzIcons20.mzThread} />
			</button>
			{isShowThread && <ThreadModal onClose={handleToggleThreads} rootRef={threadRef} />}
		</div>
	);
}

function MuteButton() {
	const { t } = useTranslation('channelTopbar');
	const [isMuteBell, setIsMuteBell] = useState<boolean>(false);
	const currentChannelObject = useSelector(selectCurrentChannel);
	const currentChannelCategoryId = useSelector(selectCurrentChannelCategoryId);
	const getNotificationChannelSelected = useAppSelector((state) => selectNotifiSettingsEntitiesById(state, currentChannelObject?.id || ''));
	const defaultNotificationCategory = useAppSelector((state) => selectDefaultNotificationCategory(state, currentChannelCategoryId as string));
	const defaultNotificationClan = useAppSelector((state) => selectDefaultNotificationClanByClanId(state, currentChannelObject?.id || ''));

	useEffect(() => {
		const shouldMuteBell = (): boolean => {
			if (
				!getNotificationChannelSelected?.time_mute_seconds &&
				getNotificationChannelSelected?.notification_setting_type === NotificationType.NOTHING_MESSAGE
			) {
				return true;
			}

			if (getNotificationChannelSelected?.id !== '0' && getNotificationChannelSelected?.time_mute_seconds) {
				return true;
			}

			if (getNotificationChannelSelected?.id === '0') {
				if (defaultNotificationCategory?.notification_setting_type === NotificationType.NOTHING_MESSAGE) {
					return true;
				}
				return defaultNotificationClan?.notification_setting_type === NotificationType.NOTHING_MESSAGE;
			}

			return false;
		};
		setIsMuteBell(shouldMuteBell());
	}, [getNotificationChannelSelected, defaultNotificationCategory, defaultNotificationClan]);

	const [isShowNotificationSetting, setIsShowNotificationSetting] = useState<boolean>(false);
	const notiRef = useRef<HTMLDivElement | null>(null);

	const handleShowNotificationSetting = () => {
		setIsShowNotificationSetting(!isShowNotificationSetting);
	};

	const handleClose = useCallback(() => {
		setIsShowNotificationSetting(false);
	}, []);

	return (
		<div className="relative leading-5 h-5" ref={notiRef} data-e2e={generateE2eId('chat.channel_message.header.button.mute')}>
			<button
				title={t('tooltips.notificationSettings')}
				className={`focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowNotificationSetting ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleShowNotificationSetting}
				onContextMenu={(e) => e.preventDefault()}
			>
				{isMuteBell ? <MezonIcon icon={MzIcons20.mzBellOff} /> : <MezonIcon icon={MzIcons20.mzBell} />}
			</button>
			{isShowNotificationSetting && <NotificationSetting onClose={handleClose} rootRef={notiRef} />}
		</div>
	);
}

function PinButton({ styleCss, mode, isDMView = false }: { styleCss: string; mode?: number; isDMView?: boolean }) {
	const { t } = useTranslation('channelTopbar');
	const { directId } = useAppParams();
	const dispatch = useAppDispatch();
	const currentChannelId = useSelector(selectCurrentChannelId) ?? '';
	const currentDM = useSelector(selectCurrentDM) ?? '';
	const dmId = (currentDM as { id?: string } | null)?.id ?? '';
	const activeChannelId = isDMView ? (directId ?? dmId) : currentChannelId;
	const shouldShowPinMessage = useAppSelector((state) => selectIsPinModalOpenFor(state, activeChannelId, isDMView));
	const isShowPinBadge = useAppSelector(selectIsShowPinBadgeByChannelId(currentChannelId));
	const isShowPinDMBadge = useAppSelector((state) => selectIsShowPinBadgeByDmId(state, (currentDM as { id?: string })?.id || ''));
	const isShowPinBadgeFinal = isDMView ? isShowPinDMBadge : isShowPinBadge;

	const pinRef = useRef<HTMLDivElement | null>(null);

	const handleClosePinMessage = useCallback(() => {
		if (isShowPinBadge) dispatch(pinMessageActions.setIsShowPinBadge(false));
		if (isShowPinDMBadge) dispatch(pinMessageActions.setIsShowPinDMBadge(false));
		dispatch(pinMessageActions.closePinModal());
	}, [dispatch, isShowPinBadge, isShowPinDMBadge]);

	const handleTogglePinMessage = useCallback(async () => {
		const store = getStore();
		const state = store.getState();
		const currentClanId = selectCurrentClanId(state) as string;
		const currentDmGroup = selectCurrentDM(state);

		if (!currentDmGroup?.id && !currentChannelId) {
			return;
		}
		const channelId = currentChannelId || currentDmGroup.id;
		await dispatch(pinMessageActions.fetchChannelPinMessages({ channelId, clanId: currentClanId }));
		dispatch(pinMessageActions.togglePinModal({ channelId, isDM: isDMView }));

		if (isDMView && currentDmGroup?.id && isShowPinDMBadge) {
			dispatch(directActions.setShowPinBadgeOfDM({ dmId: currentDmGroup.id, isShow: false }));
		}
		if (!isDMView && currentChannelId && isShowPinBadge) {
			dispatch(channelsActions.setShowPinBadgeOfChannel({ clanId: currentClanId, channelId: currentChannelId, isShow: false }));
		}
	}, [currentChannelId, dispatch, isDMView, isShowPinBadge, isShowPinDMBadge]);

	return (
		<div className="relative leading-5 h-5" ref={pinRef} data-e2e={generateE2eId('chat.channel_message.header.button.pin')}>
			<button
				title={t('tooltips.pinnedMessages')}
				className={`${styleCss} focus-visible:outline-none relative text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					shouldShowPinMessage ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
				onClick={handleTogglePinMessage}
				onContextMenu={(e) => e.preventDefault()}
			>
				<MezonIcon
					icon={MzIcons20.mzPin}
					className={`${
						shouldShowPinMessage ? 'text-[var(--mz-icon-selected)]' : 'text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]'
					}`}
				/>
				{isShowPinBadgeFinal && (
					<div
						className="absolute border-theme-primary
		 w-[8px] h-[8px] rounded-full bg-colorDanger outline outline-1 outline-transparent
		  font-bold text-[11px] flex items-center justify-center -bottom-[0.05rem] -right-[0.075rem]"
						data-e2e={generateE2eId('chat.channel_message.header.button.pin.pin_badge')}
					></div>
				)}
			</button>
			{shouldShowPinMessage && <PinnedMessages mode={mode} rootRef={pinRef} onClose={handleClosePinMessage} />}
		</div>
	);
}

export function InboxButton() {
	return (
		<div
			className="focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] group"
			data-e2e={generateE2eId('chat.channel_message.header.button.inbox')}
		>
			<NotificationTooltip />
		</div>
	);
}

export function RedDot() {
	return (
		<div
			className="absolute border-theme-primary
		 w-[8px] h-[8px] rounded-full bg-colorDanger outline outline-1 outline-transparent
		  font-bold text-[11px] flex items-center justify-center -bottom-[0.05rem] -right-[0.075rem]"
			data-e2e={generateE2eId('chat.channel_message.header.badge')}
		></div>
	);
}

function ChannelListButton() {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useDispatch();
	const isActive = useSelector(selectIsShowMemberList);
	const { setStatusMenu } = useMenu();

	const handleClick = () => {
		const store = getStore();
		const state = store.getState();
		const currentChannelId = selectCurrentChannelId(state);
		dispatch(appActions.setIsShowMemberList(!isActive));
		dispatch(searchMessagesActions.setIsSearchMessage({ channelId: currentChannelId as string, isSearchMessage: false }));

		const isMobile = window.innerWidth < 640;
		if (isMobile) {
			setStatusMenu(false);
		}
	};
	return (
		<div className="relative leading-5 h-5">
			<button
				title={t('tooltips.members')}
				onClick={handleClick}
				className={`text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${isActive ? 'text-[var(--mz-icon-selected)]' : ''}`}
				data-e2e={generateE2eId('chat.channel_message.header.button.member')}
			>
				<MezonIcon icon={MzIcons20.mzMembers} />
			</button>
		</div>
	);
}

function ChatButton({ closeMenuOnMobile }: { closeMenuOnMobile?: () => void }) {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useDispatch();
	const isShowChatStream = useSelector(selectIsShowChatStream);

	const handleClick = () => {
		dispatch(appActions.setIsShowChatStream(!isShowChatStream));
		closeMenuOnMobile?.();
	};

	return (
		<div className="relative leading-5 h-5" data-e2e={generateE2eId('chat.channel_message.header.button.chat')}>
			<button
				title={isShowChatStream ? t('tooltips.hideChat') : t('tooltips.showChat')}
				onClick={handleClick}
				className={`focus-visible:outline-none text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${
					isShowChatStream ? 'text-[var(--mz-icon-selected)]' : ''
				}`}
			>
				<MezonIcon icon={MzIcons20.mzChat} />
			</button>
		</div>
	);
}

const AddMemberToGroupDm = memo(({ currentDmGroup }: { currentDmGroup: DirectEntity }) => {
	const { t } = useTranslation('channelTopbar');
	const [openAddToGroup, setOpenAddToGroup] = useState<boolean>(false);
	const handleOpenAddToGroupModal = () => {
		setOpenAddToGroup(!openAddToGroup);
	};
	const rootRef = useRef<HTMLDivElement>(null);
	return (
		<div
			onClick={handleOpenAddToGroupModal}
			ref={rootRef}
			className="cursor-pointer"
			data-e2e={generateE2eId(`chat.direct_message.header.right_container.add_member`)}
		>
			{openAddToGroup && (
				<div className="relative">
					<CreateMessageGroup
						currentDM={currentDmGroup}
						isOpen={openAddToGroup}
						onClose={handleOpenAddToGroupModal}
						classNames="right-0 left-auto"
						rootRef={rootRef}
					/>
				</div>
			)}
			<span
				className={`text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] ${openAddToGroup ? 'text-[var(--mz-icon-selected)]' : ''}`}
				title={t('tooltips.addFriendsToDM')}
				data-e2e={generateE2eId(`chat.direct_message.button.add_user`)}
			>
				<MezonIcon icon={MzIcons20.mzUserPlus} />
			</span>
		</div>
	);
});

function GalleryButton() {
	const { t } = useTranslation('channelTopbar');
	const [isShowGallery, setIsShowGallery] = useState<boolean>(false);
	const dispatch = useAppDispatch();
	const { channelId: currentChannelId, clanId: currentClanId } = useGalleryTarget();
	const galleryRef = useRef<HTMLDivElement | null>(null);

	const handleShowGallery = async () => {
		if (!isShowGallery) {
			if (!currentChannelId) return;
			await dispatch(
				galleryActions.fetchGalleryAttachments({
					clanId: currentClanId,
					channelId: currentChannelId,
					limit: 50,
					direction: 'initial',
					noCache: true
				})
			);
		}
		setIsShowGallery(!isShowGallery);
	};

	const handleClose = useCallback(() => {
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

function MemberGroup({ channelId }: { channelId: string }) {
	const { t } = useTranslation('common');
	const memberGroup = useSelector((state) => selectMemberByGroupId(state, channelId));
	return (
		<span className="h-3 text-xs leading-3 lowercase">
			{memberGroup?.length} {memberGroup?.length && memberGroup?.length > 1 ? t('members') : t('member')}
		</span>
	);
}

export default ChannelTopbar;
