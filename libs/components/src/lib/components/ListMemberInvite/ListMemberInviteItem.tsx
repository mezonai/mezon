import type { SendInviteOgpPreview } from '@mezon/core';
import { useDirect, useSendInviteMessage } from '@mezon/core';
import type { DirectEntity } from '@mezon/store';
import { getStore, selectAllAccount, selectDirectById, useAppDispatch, userChannelsActions } from '@mezon/store';
import type { UsersClanEntity } from '@mezon/utils';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import type { ProcessedUser } from './dataHelper';

type ItemPorp = {
	url: string;
	inviteOgp?: SendInviteOgpPreview | null;
	inviteQrBlob?: () => Promise<Blob | null>;
	dmGroup?: DirectEntity;
	user?: UsersClanEntity;
	isSent?: boolean;
	onSend: (dmGroup: DirectEntity) => void;
	usersInviteExternal?: ProcessedUser;
	isExternalCalling?: boolean;
};
const ListMemberInviteItem = (props: ItemPorp) => {
	const { dmGroup, isSent, url, inviteOgp, inviteQrBlob, onSend, usersInviteExternal, isExternalCalling } = props;
	const { t } = useTranslation('inviteToChannel');
	const [sending, setSending] = useState(false);
	const [isInviteSent, setIsInviteSent] = useState(isSent);
	const { sendInviteMessage, sendInviteQrMessage } = useSendInviteMessage();
	const { createDirectMessageWithUser } = useDirect();
	const dispatch = useAppDispatch();
	const hasInvitePayload = Boolean(url || inviteQrBlob);

	const sendToChannel = async (channelId: string, channelMode: number) => {
		if (inviteQrBlob) {
			const blob = await inviteQrBlob();
			if (!blob) {
				throw new Error('Failed to generate QR image');
			}
			await sendInviteQrMessage(blob, channelId, channelMode, url);
			return;
		}
		await sendInviteMessage(url, channelId, channelMode, undefined, inviteOgp);
	};

	const directMessageWithUser = async (userId: string, username?: string, displayName?: string, avatar?: string) => {
		const response = await createDirectMessageWithUser(userId, displayName, username, avatar);
		if (response?.channel_id && hasInvitePayload) {
			await sendToChannel(response.channel_id, ChannelStreamMode.STREAM_MODE_DM);
		}
		return response;
	};

	const sendToRecipient = async (directParamId?: string, type?: number, userId?: string) => {
		const store = getStore();
		const getDirect = selectDirectById(store.getState(), directParamId);

		if (userId && directParamId === '0') {
			const username = usersInviteExternal?.username || dmGroup?.usernames?.toString() || '';
			const displayName = usersInviteExternal?.clan_nick || dmGroup?.channel_label || '';
			const avatar = usersInviteExternal?.clan_avatar || dmGroup?.avatars?.at(0) || '';

			const response = await directMessageWithUser(userId, username, displayName, avatar);

			if (response?.channel_id) {
				const currentUser = selectAllAccount(store.getState())?.user;
				dispatch(
					userChannelsActions.upsertMany([
						{
							id: response.channel_id,
							channel_id: response.channel_id,
							user_ids: [currentUser?.id || '', userId],
							usernames: [currentUser?.username || '', username],
							display_names: [currentUser?.display_name || '', displayName],
							avatars: [currentUser?.avatar_url || avatar, ''],
							onlines: [true, false]
						}
					])
				);
				onSend(
					dmGroup
						? { ...dmGroup, channel_id: response.channel_id }
						: {
								id: userId,
								channel_id: response.channel_id,
								user_ids: [userId],
								type: type ?? ChannelType.CHANNEL_TYPE_DM
							}
				);
			}
			return Boolean(response?.channel_id);
		}
		if (directParamId && getDirect) {
			let channelMode = 0;
			if (type === ChannelType.CHANNEL_TYPE_DM) {
				channelMode = ChannelStreamMode.STREAM_MODE_DM;
			}
			if (type === ChannelType.CHANNEL_TYPE_GROUP) {
				channelMode = ChannelStreamMode.STREAM_MODE_GROUP;
			}
			await sendToChannel(directParamId, channelMode);
			onSend(getDirect);
			return true;
		}
		return false;
	};

	const handleButtonClick = async (directParamId?: string, type?: number, userId?: string) => {
		if (!hasInvitePayload || sending || isInviteSent) return;
		setSending(true);
		try {
			if (await sendToRecipient(directParamId, type, userId)) {
				setIsInviteSent(true);
			} else {
				toast.error(t('share.error'));
			}
		} catch {
			toast.error(t('share.error'));
		} finally {
			setSending(false);
		}
	};

	useEffect(() => {
		setIsInviteSent(isSent);
	}, [isSent]);
	return isExternalCalling ? (
		<ItemInviteUser
			userId={usersInviteExternal?.id}
			type={usersInviteExternal?.type}
			avatar={usersInviteExternal?.clan_avatar}
			displayName={usersInviteExternal?.clan_nick}
			username={usersInviteExternal?.username}
			isInviteSent={isInviteSent}
			isDisabled={!hasInvitePayload || sending}
			onHandle={() =>
				handleButtonClick(
					usersInviteExternal?.dmId || (usersInviteExternal?.type === ChannelType.CHANNEL_TYPE_GROUP ? usersInviteExternal.id : '0'),
					usersInviteExternal?.type,
					usersInviteExternal?.type === ChannelType.CHANNEL_TYPE_GROUP ? undefined : usersInviteExternal?.id
				)
			}
		/>
	) : dmGroup ? (
		<ItemInviteDM
			channelID={dmGroup.channel_id}
			userId={dmGroup.type === ChannelType.CHANNEL_TYPE_GROUP ? undefined : dmGroup.user_ids?.[0]}
			avatar={
				dmGroup.type === ChannelType.CHANNEL_TYPE_GROUP ? dmGroup.channel_avatar || '/assets/images/avatar-group.png' : dmGroup.avatars?.at(0)
			}
			label={dmGroup.channel_label}
			isInviteSent={isInviteSent}
			isDisabled={!hasInvitePayload || sending}
			onHandle={() => handleButtonClick(dmGroup.channel_id || '0', dmGroup.type || 0, dmGroup.user_ids?.at(0))}
			username={dmGroup.usernames?.toString()}
		/>
	) : null;
};
export default ListMemberInviteItem;

type ItemInviteDMProps = {
	channelID?: string;
	userId?: string;
	avatar?: string;
	label?: string;
	isInviteSent?: boolean;
	isDisabled?: boolean;
	username?: string;
	onHandle: () => void;
};

const ItemInviteDM = (props: ItemInviteDMProps) => {
	const { t } = useTranslation('invitation');
	const { channelID = '', userId, avatar = '', label = '', isInviteSent = false, isDisabled = false, username = '', onHandle } = props;
	return (
		<div
			key={channelID}
			className="flex items-center justify-between h-fit group rounded-lg bg-item-hover p-1"
			data-e2e={generateE2eId('clan_page.modal.invite_people.user_item')}
		>
			<UserAvatarFrame userId={userId}>
				<AvatarImage
					alt={username}
					username={username}
					className="min-w-10 min-h-10 max-w-10 max-h-10"
					srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
					src={avatar}
				/>
			</UserAvatarFrame>
			<div className="mr-auto px-[10px] flex-1 flex items-center min-w-0">
				<p className="overflow-hidden text truncate text-theme-primary-active">{label}</p>
				<ProNameBadge userId={userId} className="ml-1" />
			</div>
			<button
				data-e2e={generateE2eId('clan_page.modal.invite_people.user_item.button.invite')}
				onClick={onHandle}
				disabled={isInviteSent || isDisabled}
				className={
					isInviteSent
						? ' rounded-lg py-[5px] px-[10px] cursor-not-allowed font-semibold'
						: isDisabled
							? 'font-sans font-normal text-[14px] border-theme-primary rounded-lg py-[5px] px-[18px] opacity-50 cursor-not-allowed'
							: 'font-sans font-normal text-[14px] group-hover:bg-green-700  hover:bg-green-900 group-hover:text-white border-theme-primary rounded-lg py-[5px] px-[18px]'
				}
			>
				{isInviteSent ? t('buttons.sent') : t('buttons.invite')}
			</button>
		</div>
	);
};

type ItemInviteUserProps = {
	userId?: string;
	type?: number;
	avatar?: string;
	displayName?: string;
	username?: string;
	isInviteSent?: boolean;
	isDisabled?: boolean;
	onHandle?: () => void;
};

const ItemInviteUser = (props: ItemInviteUserProps) => {
	const { t } = useTranslation('invitation');
	const { userId = '', type, avatar = '', displayName = '', username = '', isInviteSent = false, isDisabled = false, onHandle } = props;
	const decorUserId = type === ChannelType.CHANNEL_TYPE_GROUP ? undefined : userId;
	return (
		<div key={userId} className="flex items-center justify-between h-14">
			<UserAvatarFrame userId={decorUserId}>
				<AvatarImage
					alt={username}
					username={username}
					className="min-w-10 min-h-10 max-w-10 max-h-10"
					srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
					src={avatar}
				/>
			</UserAvatarFrame>
			<div className="mr-auto pl-[10px] max-w-[300px] flex items-center min-w-0">
				<span className="truncate">{displayName}</span>
				<ProNameBadge userId={decorUserId} className="ml-1" />
				{username && <span className="text-xs text-gray-500 ml-1 truncate">{username}</span>}
			</div>

			<button
				onClick={onHandle}
				disabled={isInviteSent || isDisabled}
				className={
					isInviteSent
						? 'dark:text-[#9c9ea0] text-[#a1a8ef] rounded-[5px] py-[5px] px-[10px] cursor-not-allowed font-semibold'
						: isDisabled
							? 'font-sans font-normal text-[14px] bg-white dark:bg-bgPrimary text-textLightTheme dark:text-textDarkTheme border border-solid border-green-700 rounded-md py-[5px] px-[18px] opacity-50 cursor-not-allowed'
							: 'font-sans font-normal text-[14px] bg-white dark:bg-bgPrimary dark:hover:bg-green-700 hover:bg-green-700 text-textLightTheme hover:text-white dark:text-textDarkTheme border border-solid border-green-700 rounded-md py-[5px] px-[18px]'
				}
			>
				{isInviteSent ? t('buttons.sent') : t('buttons.invite')}
			</button>
		</div>
	);
};
