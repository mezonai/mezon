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
		left: coords.mouseX,
		boxShadow: 'rgba(0, 0, 0, 0.25) 0px 14px 28px, rgba(0, 0, 0, 0.22) 0px 10px 10px'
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
			className="mz-glass-elevated bg-theme-contexify border border-theme-primary rounded-xl p-2 w-[150px] text-[14px] font-medium absolute z-50"
			style={menuStyle}
		>
			<div className="flex flex-col gap-1">
				<button className="text-theme-primary bg-item-hover p-2 rounded-[5px] w-full flex" onClick={() => handleCallFriend(true)}>
					{t('friendMenu.startVideoCall')}
				</button>
				<button className="text-theme-primary bg-item-hover p-2 rounded-[5px] w-full flex" onClick={() => handleCallFriend(false)}>
					{t('friendMenu.startVoiceCall')}
				</button>
				<button
					className="hover:bg-[#f67e882a] p-2 rounded-[5px] w-full text-colorDanger flex"
					onClick={() => {
						onDeleteFriend(friend);
						onClose();
					}}
				>
					{t('friendMenu.removeFriend')}
				</button>
				<button
					className="hover:bg-[#f67e882a] p-2 rounded-[5px] w-full text-colorDanger flex"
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
	const shownUserId = friend?.user?.username ? friend.user.id || '' : '';
	const userStatus = useMemberStatus(shownUserId);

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
		const isKeyboardOrigin = event.clientX === 0 && event.clientY === 0;
		const rect = isKeyboardOrigin ? event.currentTarget.getBoundingClientRect() : null;
		const rawX = rect ? rect.right - widthMenu : event.clientX - widthMenu;
		const mouseX = Math.max(8, Math.min(rawX, window.innerWidth - widthMenu - 8));
		const mouseY = rect ? rect.bottom : event.clientY;
		const windowHeight = window.innerHeight;
		const distanceToBottom = windowHeight - mouseY;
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
								<span className="group-hover:inline-block hidden text-theme-primary-hover">{friend?.user?.username}</span>
							</>
						}
						status={userStatus?.status}
						userStatus={userStatus?.user_status}
						userId={shownUserId}
					/>
				</div>
				<div className="flex-shrink-0 w-auto min-w-fit" onClick={(e) => e.stopPropagation()}>
					{friend?.state === EStateFriend.FRIEND && (
						<div className="flex gap-3 items-center">
							<button onClick={handleNavigateDM} className=" bg-button-secondary rounded-full p-2 group/mzi text-theme-primary-hover">
								<MezonIcon icon={MzIcons20.mzChat} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
							</button>
							<button
								title={t('friendMenu.more')}
								onClick={handleMenuClick}
								className="bg-button-secondary rounded-full p-2 group/mzi text-theme-primary-hover"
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
								title={t('friendMenu.cancel')}
								className="  bg-button-secondary  rounded-full w-8 h-8 flex items-center justify-center"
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
								title={t('friendMenu.accept')}
								className=" bg-button-secondary  text-theme-primary rounded-full w-8 h-8 flex items-center justify-center"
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
								title={t('friendMenu.reject')}
								className=" bg-button-secondary  text-theme-primary rounded-full w-8 h-8 flex items-center justify-center"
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
								className="bg-bgTertiary text-contentSecondary rounded-[6px] text-[14px] p-2 flex items-center justify-center hover:bg-bgPrimary"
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
