import { BaseProfile, useRemoveFriendModal } from '@mezon/components';
import { useAppNavigation, useDirect, useFriends, useMemberStatus } from '@mezon/core';
import type { FriendsEntity } from '@mezon/store';
import { EStateFriend, audioCallActions, selectCurrentTabStatus } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { ETabUserStatus, generateE2eId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useCallback, useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';

type FriendProps = {
	friend: FriendsEntity;
};

interface Coords {
	mouseX: number;
	mouseY: number;
	distanceToBottom: number;
}

type FriendMenuProps = {
	friend: FriendsEntity;
	coords: Coords;
	onClose: () => void;
	onDeleteFriend: (friend: FriendsEntity) => void;
	onBlockFriend: (username: string, id: string) => void;
	handleCreateDm: () => Promise<string | undefined>;
};

const FriendMenu = ({ friend, coords, onClose, onDeleteFriend, onBlockFriend, handleCreateDm }: FriendMenuProps) => {
	const menuRef = useRef<HTMLDivElement>(null);
	const { t } = useTranslation('friendsPage');
	const dispatch = useDispatch();
	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
				onClose();
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
		};
	}, [onClose]);

	const menuStyle = {
		position: 'fixed' as const,
		top: coords.distanceToBottom < 200 ? coords.mouseY - 200 : coords.mouseY,
		left: coords.mouseX
	};

	const { toDmGroupPageFromFriendPage, navigate } = useAppNavigation();

	const handleCallFriend = useCallback(
		async (hasVideo: boolean) => {
			const response = await handleCreateDm();
			if (!response) return;
			dispatch(
				audioCallActions.setOpenVoiceCall({
					hasVideo,
					channelId: response,
					userId: friend?.user?.id
				})
			);
			const directChat = toDmGroupPageFromFriendPage(response, ChannelType.CHANNEL_TYPE_DM);
			navigate(directChat);
		},
		[friend]
	);

	return (
		<div
			ref={menuRef}
			className="bg-theme-contexify border-theme-primary rounded-lg [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] p-2 w-[150px] text-[14px] font-medium z-50"
			style={menuStyle}
		>
			<div className="flex flex-col gap-1">
				<button
					type="button"
					className="text-theme-primary text-theme-primary-hover bg-item-hover p-2 rounded-[5px] w-full flex text-left transition-colors"
					onClick={() => handleCallFriend(true)}
				>
					{t('friendMenu.startVideoCall')}
				</button>
				<button
					type="button"
					className="text-theme-primary text-theme-primary-hover bg-item-hover p-2 rounded-[5px] w-full flex text-left transition-colors"
					onClick={() => handleCallFriend(false)}
				>
					{t('friendMenu.startVoiceCall')}
				</button>
				<button
					type="button"
					className="p-2 rounded-[5px] w-full text-[var(--mz-danger)] hover:bg-[var(--mz-danger-solid,#da373c)] hover:text-[var(--mz-on-danger-solid,#ffffff)] flex text-left transition-colors"
					onClick={() => {
						onDeleteFriend(friend);
						onClose();
					}}
				>
					{t('friendMenu.removeFriend')}
				</button>
				<button
					type="button"
					className="p-2 rounded-[5px] w-full text-[var(--mz-danger)] hover:bg-[var(--mz-danger-solid,#da373c)] hover:text-[var(--mz-on-danger-solid,#ffffff)] flex text-left transition-colors"
					onClick={() => {
						onBlockFriend(friend?.user?.username as string, friend?.user?.id as string);
						onClose();
					}}
				>
					{t('friendMenu.block')}
				</button>
			</div>
		</div>
	);
};

const FriendsListItem = ({ friend }: FriendProps) => {
	const { t } = useTranslation('friendsPage');
	const { createDirectMessageWithUser } = useDirect();
	const { toDmGroupPageFromFriendPage, navigate } = useAppNavigation();
	const { acceptFriend, deleteFriend, blockFriend, unBlockFriend } = useFriends();
	const { openRemoveFriendModal } = useRemoveFriendModal((username, userId) => deleteFriend(username, userId));
	const currentTabStatus = useSelector(selectCurrentTabStatus);
	const userStatus = useMemberStatus(friend?.user?.id || '');

	const dispatch = useDispatch();

	const coords = useRef<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});

	const directMessageWithUser = useCallback(async () => {
		if (currentTabStatus === ETabUserStatus.PENDING) return;
		const userID = friend?.user?.id ?? '';
		const name = friend?.user?.display_name || friend.user?.username;
		const avatar = friend.user?.avatar_url;

		const response = await createDirectMessageWithUser(userID, name, friend.user?.username, avatar);
		if (response?.channel_id) {
			return response.channel_id;
		}
		return;
	}, [friend]);

	const handleAcceptFriend = (username: string, id: string, avatar?: string, displayName?: string) => {
		acceptFriend(username, id);
	};

	const handleDeleteFriend = (selectedFriend: FriendsEntity) => {
		const displayUsername = selectedFriend.user?.display_name || selectedFriend.user?.username || t('friend');
		let titleText;
		let descriptionText;
		let confirmText;

		if (selectedFriend.state === EStateFriend.OTHER_PENDING) {
			titleText = t('cancelRequestModal.title', { username: displayUsername });
			descriptionText = (
				<Trans
					i18nKey="cancelRequestModal.description"
					ns="friendsPage"
					values={{ username: displayUsername }}
					components={{ bold: <span className="font-semibold text-theme-primary-active" /> }}
				/>
			);
			confirmText = t('cancelRequestModal.confirm');
		} else if (selectedFriend.state === EStateFriend.MY_PENDING) {
			titleText = t('rejectRequestModal.title', { username: displayUsername });
			descriptionText = (
				<Trans
					i18nKey="rejectRequestModal.description"
					ns="friendsPage"
					values={{ username: displayUsername }}
					components={{ bold: <span className="font-semibold text-theme-primary-active" /> }}
				/>
			);
			confirmText = t('rejectRequestModal.confirm');
		}

		openRemoveFriendModal({
			username: selectedFriend.user?.username,
			id: selectedFriend.user?.id,
			displayName: selectedFriend.user?.display_name,
			titleText,
			descriptionText,
			confirmText
		});
	};

	const handleBlockFriend = async (username: string, id: string) => {
		try {
			const isBlocked = await blockFriend(username, id);
			if (isBlocked) {
				toast.success(t('toast.userBlockedSuccess'));
			}
		} catch (error) {
			toast.error(t('toast.userBlockedFailed'));
		}
	};

	const handleUnblockFriend = async (username: string, id: string) => {
		try {
			const isUnblocked = await unBlockFriend(username, id);
			if (isUnblocked) {
				toast.success(t('toast.userUnblockedSuccess'));
			}
		} catch (error) {
			toast.error(t('toast.userUnblockedFailed'));
		}
	};

	const handleMenuClick = (event: React.MouseEvent) => {
		const widthMenu = 150;
		event.stopPropagation();
		const mouseX = event.clientX - widthMenu;
		const mouseY = event.clientY;
		const windowHeight = window.innerHeight;
		const distanceToBottom = windowHeight - event.clientY;
		coords.current = { mouseX, mouseY, distanceToBottom };
		openFriendMenu();
	};

	const [openFriendMenu, closeFriendMenu] = useModal(
		() => (
			<FriendMenu
				friend={friend}
				coords={coords.current}
				onClose={closeFriendMenu}
				onDeleteFriend={handleDeleteFriend}
				onBlockFriend={handleBlockFriend}
				handleCreateDm={directMessageWithUser}
			/>
		),
		[friend]
	);

	const handleNavigateDM = async () => {
		const response = await directMessageWithUser();
		if (!response) return;
		const directChat = toDmGroupPageFromFriendPage(response, ChannelType.CHANNEL_TYPE_DM);
		navigate(directChat);
	};

	return (
		<div
			className="border-t-theme-primary group/list_friends text-theme-primary flex items-center h-full"
			data-e2e={generateE2eId(`chat.direct_message.friend_list.all_friend`)}
		>
			<div
				key={friend?.user?.id}
				onClick={handleNavigateDM}
				className="py-2 flex justify-between group flex-1 items-center px-3 cursor-pointer rounded-lg bg-item-hover min-w-0"
			>
				<div key={friend?.user?.id} className="flex-1 min-w-0 pr-2">
					<BaseProfile
						avatar={friend?.user?.avatar_url ?? ''}
						name={(friend?.user?.display_name || friend?.user?.username) ?? ''}
						displayName={
							<>
								{friend?.user?.display_name || friend?.user?.username}{' '}
								<span className="group-hover:inline-block hidden text-theme-muted">{friend?.user?.username}</span>
							</>
						}
						status={userStatus?.status}
						userStatus={userStatus?.user_status}
						userId={friend?.user?.id}
					/>
				</div>
				<div className="flex-shrink-0 w-auto min-w-fit" onClick={(e) => e.stopPropagation()}>
					{friend?.state === EStateFriend.FRIEND && (
						<div className="flex gap-3 items-center">
							<button
								type="button"
								onClick={handleNavigateDM}
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover border-theme-primary rounded-full p-2 group/mzi text-theme-primary-hover transition-colors"
							>
								<MezonIcon icon={MzIcons20.mzChat} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
							</button>
							<button
								type="button"
								title={t('friendMenu.more')}
								onClick={handleMenuClick}
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover border-theme-primary rounded-full p-2 group/mzi text-theme-primary-hover transition-colors"
							>
								<MezonIcon
									icon={MzIcons20.mzMoreVertical}
									className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
								/>
							</button>
						</div>
					)}
					{friend?.state === EStateFriend.OTHER_PENDING && (
						<div className="flex gap-3 items-center">
							<button
								type="button"
								title={t('friendMenu.cancel')}
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover border-theme-primary text-theme-primary text-theme-primary-hover rounded-full w-8 h-8 flex items-center justify-center transition-colors"
								onClick={() => handleDeleteFriend(friend)}
								data-e2e={generateE2eId('friend_page.button.cancel_friend_request')}
							>
								✕
							</button>
						</div>
					)}
					{friend?.state === EStateFriend.MY_PENDING && (
						<div className="flex gap-3 items-center">
							<button
								type="button"
								title={t('friendMenu.accept')}
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover border-theme-primary text-theme-primary text-theme-primary-hover rounded-full w-8 h-8 flex items-center justify-center transition-colors"
								onClick={() =>
									handleAcceptFriend(
										friend?.user?.username as string,
										friend?.user?.id as string,
										friend?.user?.avatar_url as string,
										friend?.user?.display_name as string
									)
								}
								data-e2e={generateE2eId('friend_page.button.accept_friend_request')}
							>
								✓
							</button>
							<button
								type="button"
								title={t('friendMenu.reject')}
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover border-theme-primary text-theme-primary text-theme-primary-hover rounded-full w-8 h-8 flex items-center justify-center transition-colors"
								onClick={() => handleDeleteFriend(friend)}
								data-e2e={generateE2eId('friend_page.button.reject_friend_request')}
							>
								✕
							</button>
						</div>
					)}
					{friend?.state === EStateFriend.BLOCK && (
						<div className="flex gap-3 items-center">
							<button
								type="button"
								className="bg-button-secondary [background:var(--bg-button-secondary)] bg-secondary-button-hover text-theme-primary-active border-theme-primary rounded-[6px] text-[14px] px-3 py-1.5 font-medium flex items-center justify-center transition-colors"
								onClick={() => handleUnblockFriend(friend?.user?.username as string, friend?.user?.id as string)}
							>
								{t('friendMenu.unblock')}
							</button>
						</div>
					)}
				</div>
			</div>
		</div>
	);
};

export default FriendsListItem;
