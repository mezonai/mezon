import { getUserAvatarOverride, getUserClanAvatarOverride, selectAvatarVersion, useAppSelector } from '@mezon/store';
import type { IMessageWithUser } from '@mezon/utils';
import { createImgproxyUrl } from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import { memo } from 'react';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { UserAvatarFrame } from '../ProfileBadges';
import getPendingNames from './usePendingNames';

type IMessageAvatarProps = {
	message: IMessageWithUser;
	isEditing?: boolean;
	mode?: number;
	frameHovered?: boolean;
	onClick?: (e: React.MouseEvent<HTMLImageElement, MouseEvent>) => void;
};

const MessageAvatar = ({ message, mode, frameHovered, onClick }: IMessageAvatarProps) => {
	useAppSelector(selectAvatarVersion);
	const clanAvatar = message?.clan_avatar;
	const generalAvatar = message?.avatar;

	const overrideAvatar = getUserAvatarOverride(message.user?.id || '');
	const overrideClanAvatar = message.clan_id ? getUserClanAvatarOverride(message.user?.id || '', message.clan_id as string) : undefined;
	const { pendingUserAvatar, pendingClanAvatar } = getPendingNames(
		message,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		message?.avatar,
		generalAvatar,
		clanAvatar,
		message?.clan_avatar
	);

	const avatarUrl =
		((mode === ChannelStreamMode.STREAM_MODE_THREAD || mode === ChannelStreamMode.STREAM_MODE_CHANNEL
			? overrideClanAvatar || clanAvatar || pendingClanAvatar
			: overrideAvatar || pendingUserAvatar) ||
			message?.avatar) ??
		'';

	const isAnonymous = message.sender_id === process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID;
	return (
		<div className="absolute left-[16px]">
			<UserAvatarFrame userId={message.sender_id} anonymous={isAnonymous || Boolean(message.isAnonymous)} hovered={frameHovered}>
				<AvatarImage
					onContextMenu={(e) => {
						e.preventDefault();
						e.stopPropagation();
					}}
					alt={message.username ?? ''}
					username={message.username}
					data-popover-target="popover-content"
					srcImgProxy={createImgproxyUrl(isAnonymous ? message.avatar || '' : avatarUrl, {
						width: 100,
						height: 100,
						resizeType: 'fill-down'
					})}
					src={isAnonymous ? message.avatar : avatarUrl}
					className="min-w-10 min-h-10 select-none"
					classNameText="font-semibold"
					isAnonymous={isAnonymous}
					useUserPlaceholder={mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD}
					onClick={onClick}
					isSending={message?.isSending}
				/>
			</UserAvatarFrame>
		</div>
	);
};

export default memo(
	MessageAvatar,
	(prev, curr) =>
		prev.message.clan_avatar === curr.message.clan_avatar &&
		prev.message.avatar === curr.message.avatar &&
		prev.message.sender_id === curr.message.sender_id &&
		prev.frameHovered === curr.frameHovered &&
		Boolean(prev.message.isAnonymous) === Boolean(curr.message.isAnonymous)
);
