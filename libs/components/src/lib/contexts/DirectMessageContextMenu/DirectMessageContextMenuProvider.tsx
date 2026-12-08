import { useAppNavigation, useAppParams } from '@mezon/core';
import type { ChannelMembersEntity, RootState } from '@mezon/store';
import {
	EStateFriend,
	directActions,
	selectAllAccount,
	selectFriendById,
	selectHasKeyE2ee,
	selectNotifiSettingsEntitiesById,
	selectPinnedDms,
	selectUpdateDmGroupError,
	selectUpdateDmGroupLoading,
	settingActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { EMuteState, FOR_15_MINUTES_SEC, FOR_1_HOUR_SEC, FOR_24_HOURS_SEC, FOR_3_HOURS_SEC, FOR_8_HOURS_SEC } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import type { FC } from 'react';
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Menu, Submenu, useContextMenu } from 'react-contexify';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import LeaveGroupModal from '../../components/LeaveGroupModal';
import ModalEditGroup from '../../components/ModalEditGroup';
import ItemPanelMember from '../../components/PanelMember/ItemPanelMember';
import ShareContactModal from '../../components/ShareContact';
import { useEditGroupModal } from '../../hooks/useEditGroupModal';
import { useRemoveFriendModal } from '../../hooks/useRemoveFriendModal';
import { MemberMenuItem } from '../MemberContextMenu';
import { useModals } from '../MemberContextMenu/useModals';
import type { DirectMessageContextMenuContextType, DirectMessageContextMenuHandlers, DirectMessageContextMenuProps } from './types';
import { DIRECT_MESSAGE_CONTEXT_MENU_ID, DMCT_GROUP_CHAT_ID } from './types';
import { useContextMenuHandlers } from './useContextMenu';
import { useDefaultHandlers } from './useDefaultHandlers';
import { useMenuHandlers } from './useMenuHandlers';
import { useMenuStyles } from './useMenuStyles';
import { useNotificationSettings } from './useNotificationSettings';
import { useProfileModal } from './useProfileModal';
const DirectMessageContextMenuContext = createContext<DirectMessageContextMenuContextType | undefined>(undefined);
const MAX_PINNED_DM = 10;
export const DirectMessageContextMenuProvider: FC<DirectMessageContextMenuProps> = ({
	children,
	contextMenuId = DIRECT_MESSAGE_CONTEXT_MENU_ID,
	dataMemberCreate
}) => {
	const { t } = useTranslation('directMessage');
	const [currentUser, setCurrentUser] = useState<ChannelMembersEntity | any>(null);
	const [currentHandlers, setCurrentHandlers] = useState<DirectMessageContextMenuHandlers | null>(null);
	const [isLeaveGroupModalOpen, setIsLeaveGroupModalOpen] = useState(false);
	const dispatch = useAppDispatch();

	const userProfile = useSelector(selectAllAccount);
	const hasKeyE2ee = useAppSelector(selectHasKeyE2ee);
	const { directId } = useAppParams();
	const { navigate } = useAppNavigation();
	const { show } = useContextMenu({ id: contextMenuId });
	const showRef = useRef(show);
	showRef.current = show;

	const getChannelId = currentUser?.channelId || currentUser?.channel_id;
	const getChannelType = currentUser?.type;
	const isDmGroup = getChannelType === ChannelType.CHANNEL_TYPE_GROUP;
	const isDm = getChannelType === ChannelType.CHANNEL_TYPE_DM;
	const channelId = getChannelId;
	const pinnedDms = useAppSelector(selectPinnedDms);

	const isLastOne = (currentUser?.user_id?.length || 0) <= 1;
	const [warningStatus, setWarningStatus] = useState<string>('var(--bg-item-hover)');

	const { openUserProfile } = useProfileModal({ currentUser });
	const { openProfileItem } = useModals({
		currentUser
	});
	const updateDmGroupLoading = useAppSelector((state) => selectUpdateDmGroupLoading(currentUser?.channel_id || '0')(state));
	const updateDmGroupError = useAppSelector((state) => selectUpdateDmGroupError(currentUser?.channel_id || '0')(state));

	const editGroupModal = useEditGroupModal({
		channelId: currentUser?.channelId || currentUser?.channel_id,
		currentGroupName: currentUser?.channel_label || 'Group',
		currentAvatar: currentUser?.channel_avatar || ''
	});

	const openLeaveGroupModal = useCallback(() => {
		setIsLeaveGroupModalOpen(true);
	}, []);

	const closeLeaveGroupModal = useCallback(() => {
		setIsLeaveGroupModalOpen(false);
	}, []);

	const [showShareContactModal, hideShareContactModal] = useModal(() => {
		if (!currentUser) return null;

		return <ShareContactModal contactUser={currentUser} onClose={hideShareContactModal} />;
	}, [currentUser]);

	const openShareContactModal = useCallback(
		(user?: ChannelMembersEntity) => {
			if (user) {
				setCurrentUser(user);
			}
			showShareContactModal();
		},
		[setCurrentUser, showShareContactModal]
	);
	const showMenu = useCallback((event: React.MouseEvent) => {
		showRef.current({ event });
	}, []);

	const { menuStyles } = useMenuStyles(warningStatus);

	const {
		handleDirectMessageWithUser,
		handleMarkAsRead,
		handleRemoveMemberFromGroup,
		handleLeaveDmGroup,
		handleEnableE2ee,
		addFriend,
		deleteFriend,
		blockFriend,
		unBlockFriend
	} = useMenuHandlers({
		userProfile,
		hasKeyE2ee,
		directId: directId as string,
		openUserProfile,
		isLastOne
	});

	const { openRemoveFriendModal } = useRemoveFriendModal((username, userId) => deleteFriend(username, userId));

	const openRemoveFriendConfirm = useCallback(
		(payload?: { username?: string; userId?: string; displayName?: string }) => {
			if (payload?.username && payload?.userId) {
				openRemoveFriendModal({ username: payload.username, id: payload.userId, displayName: payload.displayName });
			}
		},
		[openRemoveFriendModal]
	);

	const notificationSettings = useAppSelector((state) => selectNotifiSettingsEntitiesById(state, channelId || ''));

	const { mutedUntilText, nameChildren, muteOrUnMuteChannel, handleScheduleMute, getNotificationSetting } = useNotificationSettings({
		channelId,
		notificationSettings,
		getChannelId
	});

	const { createDefaultHandlers } = useDefaultHandlers({
		openUserProfile,
		handleDirectMessageWithUser,
		addFriend,
		handleMarkAsRead,
		handleScheduleMute,
		muteOrUnMuteChannel,
		handleEnableE2ee,
		handleRemoveMemberFromGroup,
		handleLeaveDmGroup,
		blockFriend,
		unBlockFriend,
		openEditGroupModal: editGroupModal.openEditModal,
		openLeaveGroupModal,
		openShareContactModal,
		openRemoveFriendModal: openRemoveFriendConfirm
	});

	const { showContextMenu } = useContextMenuHandlers({
		setCurrentUser,
		setCurrentHandlers,
		showMenu,
		createDefaultHandlers,
		getNotificationSetting,
		openUserProfile
	});

	const isSelf =
		(userProfile?.user?.id === currentUser?.id || currentUser?.user_ids?.includes(userProfile?.user?.id)) &&
		currentUser?.type === ChannelType.CHANNEL_TYPE_DM;

	const isDefaultSetting = !notificationSettings?.id || notificationSettings?.id === '0';
	const muteTimeMs =
		notificationSettings?.time_mute_seconds && notificationSettings.time_mute_seconds !== EMuteState.MUTED_INFINITY
			? notificationSettings.time_mute_seconds > 1e11
				? notificationSettings.time_mute_seconds
				: notificationSettings.time_mute_seconds * 1000
			: 0;
	const hasMuteTime = (!isDefaultSetting && muteTimeMs > Date.now()) || notificationSettings?.time_mute_seconds === EMuteState.MUTED_INFINITY;
	const shouldShowUnmute = !isDefaultSetting && hasMuteTime;

	const shouldShowMuteSubmenu = isDefaultSetting || !hasMuteTime;

	const isOwnerClanOrGroup = userProfile?.user?.id && dataMemberCreate?.createId && userProfile?.user?.id === dataMemberCreate.createId;
	const infoFriend = useAppSelector((state: RootState) => selectFriendById(state, currentUser?.user_ids?.[0] || currentUser?.id || ''));
	const didIBlockUser = useMemo(() => {
		return infoFriend?.state === EStateFriend.BLOCK && infoFriend?.source_id === userProfile?.user?.id;
	}, [currentUser?.user_ids, infoFriend, userProfile?.user?.id]);

	const isFriend = infoFriend?.state === EStateFriend.FRIEND;
	const shouldShowShareContact = contextMenuId === DMCT_GROUP_CHAT_ID && !isSelf && isFriend && !didIBlockUser;

	const contextValue: DirectMessageContextMenuContextType = useMemo(
		() => ({
			setCurrentHandlers,
			showMenu,
			setCurrentUser,
			showContextMenu,
			openUserProfile,
			openProfileItem,
			contextMenuId,
			mutedUntilText
		}),
		[setCurrentHandlers, showMenu, setCurrentUser, showContextMenu, openUserProfile, openProfileItem, contextMenuId, mutedUntilText]
	);

	const shouldShowMenu = currentHandlers && !isSelf;

	return (
		<DirectMessageContextMenuContext.Provider value={contextValue}>
			{children}

			<Menu
				id={contextMenuId}
				style={menuStyles}
				className={`z-50 rounded-lg border-theme-primary ${!shouldShowMenu && '!opacity-0'}`}
				animation={false}
			>
				{currentHandlers && !isSelf && (
					<>
						{isDm && (
							<MemberMenuItem
								label={t('contextMenu.profile')}
								onClick={currentHandlers.handleViewProfile}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{channelId && (
							<MemberMenuItem
								label={t('contextMenu.markAsRead')}
								onClick={currentHandlers.handleMarkAsRead}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{channelId && (
							<MemberMenuItem
								label={
									pinnedDms.includes(channelId)
										? t('contextMenu.unpinConversation', 'Unpin Conversation')
										: t('contextMenu.pinConversation', 'Pin Conversation')
								}
								onClick={() => {
									if (!pinnedDms.includes(channelId) && pinnedDms.length >= MAX_PINNED_DM) {
										toast.error(
											t(
												'contextMenu.pinLimitExceeded',
												'You can only pin up to 10 conversations. Please unpin another conversation to pin this one'
											)
										);
										return;
									}
									dispatch(settingActions.togglePinDm({ dmId: channelId }));
								}}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{!isDm && !isDmGroup && (
							<MemberMenuItem
								label={t('contextMenu.message')}
								onClick={currentHandlers.handleMessage}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{shouldShowShareContact && (
							<MemberMenuItem
								label={t('contextMenu.shareContact')}
								onClick={currentHandlers.handleShareContact}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{!isDmGroup && infoFriend?.state !== EStateFriend.BLOCK && (
							<>
								{infoFriend?.state !== EStateFriend.FRIEND &&
									infoFriend?.state !== EStateFriend.MY_PENDING &&
									infoFriend?.state !== EStateFriend.OTHER_PENDING && (
										<MemberMenuItem
											label={t('contextMenu.addFriend')}
											onClick={currentHandlers.handleAddFriend}
											setWarningStatus={setWarningStatus}
										/>
									)}

								{infoFriend?.state === EStateFriend.FRIEND && (
									<MemberMenuItem
										label={t('contextMenu.removeFriend')}
										onClick={currentHandlers.handleRemoveFriend}
										isWarning={true}
										setWarningStatus={setWarningStatus}
									/>
								)}
							</>
						)}

						{!isDmGroup && (infoFriend?.state !== EStateFriend.BLOCK || didIBlockUser) && (
							<MemberMenuItem
								label={didIBlockUser ? t('contextMenu.unblock') : t('contextMenu.block')}
								onClick={didIBlockUser ? currentHandlers.handleUnblockFriend : currentHandlers.handleBlockFriend}
								isWarning={!didIBlockUser}
								setWarningStatus={setWarningStatus}
							/>
						)}

						{contextMenuId !== DMCT_GROUP_CHAT_ID &&
							channelId &&
							(shouldShowUnmute ? (
								<MemberMenuItem
									label={nameChildren}
									onClick={currentHandlers.handleUnmute}
									rightElement={mutedUntilText ? <span className="ml-2 text-xs">{mutedUntilText}</span> : undefined}
									setWarningStatus={setWarningStatus}
								/>
							) : shouldShowMuteSubmenu ? (
								<Submenu
									label={
										<span className="flex truncate justify-between items-center w-full font-sans text-sm font-medium text-theme-primary text-theme-primary-hover p-1.5">
											{nameChildren}
										</span>
									}
								>
									<MemberMenuItem
										label={t('contextMenu.for15Minutes')}
										onClick={() => currentHandlers.handleMute(FOR_15_MINUTES_SEC)}
										setWarningStatus={setWarningStatus}
									/>
									<MemberMenuItem
										label={t('contextMenu.for1Hour')}
										onClick={() => currentHandlers.handleMute(FOR_1_HOUR_SEC)}
										setWarningStatus={setWarningStatus}
									/>
									<MemberMenuItem
										label={t('contextMenu.for3Hours')}
										onClick={() => currentHandlers.handleMute(FOR_3_HOURS_SEC)}
										setWarningStatus={setWarningStatus}
									/>
									<MemberMenuItem
										label={t('contextMenu.for8Hours')}
										onClick={() => currentHandlers.handleMute(FOR_8_HOURS_SEC)}
										setWarningStatus={setWarningStatus}
									/>
									<MemberMenuItem
										label={t('contextMenu.for24Hours')}
										onClick={() => currentHandlers.handleMute(FOR_24_HOURS_SEC)}
										setWarningStatus={setWarningStatus}
									/>
									<MemberMenuItem
										label={t('contextMenu.untilTurnBackOn')}
										onClick={() => currentHandlers.handleMute(EMuteState.MUTED_INFINITY)}
										setWarningStatus={setWarningStatus}
									/>
								</Submenu>
							) : null)}
						{contextMenuId !== DMCT_GROUP_CHAT_ID && isDmGroup && (
							<ItemPanelMember children={t('contextMenu.editGroup')} onClick={currentHandlers.handleEditGroup} />
						)}
						{contextMenuId === DMCT_GROUP_CHAT_ID && isOwnerClanOrGroup && (
							<ItemPanelMember children={t('contextMenu.removeFromGroup')} onClick={currentHandlers.handleRemoveFromGroup} danger />
						)}

						{contextMenuId !== DMCT_GROUP_CHAT_ID && isDmGroup && (
							<ItemPanelMember children={t('contextMenu.leaveGroup')} danger onClick={currentHandlers.handleLeaveGroup} />
						)}
					</>
				)}
			</Menu>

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

			{isLeaveGroupModalOpen && currentUser && (
				<LeaveGroupModal
					onClose={closeLeaveGroupModal}
					groupWillBeLeave={currentUser}
					navigateToFriends={() => {
						dispatch(directActions.setDmGroupCurrentId(''));
						navigate('/chat/direct/friends');
					}}
				/>
			)}
		</DirectMessageContextMenuContext.Provider>
	);
};

export const useDirectMessageContextMenu = () => {
	const context = useContext(DirectMessageContextMenuContext);
	if (!context) {
		throw new Error('useDirectMessageContextMenu must be used within a DirectMessageContextMenuProvider');
	}
	return context;
};

export * from './types';
