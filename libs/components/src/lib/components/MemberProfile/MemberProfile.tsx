import { useColorsRoleById } from '@mezon/core';
import type { ChannelMembersEntity } from '@mezon/store';
import {
	selectCurrentChannelId,
	selectCurrentDmChannelId,
	selectUserDecorationFrame,
	selectUserDecorationPro,
	selectUserDecorationShowProBadge,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { UsersClanEntity } from '@mezon/utils';
import { EUserStatus, createImgproxyUrl, generateE2eId, userFrameId } from '@mezon/utils';
import type { ReactNode } from 'react';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../../components';
import { ProAvatarFrame, ProNameBadge } from '../ProfileBadges';
import { UserStatusIconClan } from './IconStatus';

type WithProPlan = { pro_plan?: boolean };

type BaseMemberProfileProps = {
	id: string;
	userMeta?: { status?: EUserStatus; online: boolean };
	user: ChannelMembersEntity | UsersClanEntity;
	username: string;
	avatar: string;
	isOwner?: boolean;
	userStatus?: ReactNode;
	isPro?: boolean;
	frame?: number;
	ownProUserId?: string;
	onContextMenu: (event: React.MouseEvent<Element, MouseEvent>, channelId: string, user: UsersClanEntity) => void;
	onClick: (event: React.MouseEvent) => void;
};

export const BaseMemberProfile = ({
	id,
	user,
	userMeta,
	username,
	avatar,
	isOwner,
	userStatus,
	isPro: isProProp,
	frame: frameProp,
	ownProUserId,
	onContextMenu,
	onClick
}: BaseMemberProfileProps) => {
	const currentChannelID = useSelector(selectCurrentChannelId);
	const currentDmId = useAppSelector(selectCurrentDmChannelId);
	const handleContextMenu = (event: React.MouseEvent) => {
		const userTemplate: UsersClanEntity = {
			...user,
			id,
			prioritizeName: username,
			clan_avatar: avatar,
			user: {
				...user?.user,
				username: user?.user?.username,
				display_name: user?.user?.display_name,
				avatar_url: user?.user?.avatar_url
			}
		};
		onContextMenu(event, (currentDmId as string) || '', userTemplate);
	};

	const isOffline = userMeta?.status === EUserStatus.INVISIBLE || !userMeta?.online;
	const memberUser = user?.user as WithProPlan | undefined;
	const isOwnPro = Boolean(ownProUserId && id === ownProUserId);
	const frameUserId = user?.user?.id || user?.id || id;
	const decorationPro = useAppSelector((state) => isProProp === undefined && selectUserDecorationPro(state, frameUserId) === true);
	const isPro = isProProp ?? (Boolean(memberUser?.pro_plan) || isOwnPro || decorationPro);
	const storedFrame = useAppSelector((state) => (frameProp === undefined ? selectUserDecorationFrame(state, frameUserId) : undefined));
	const frame = frameProp !== undefined ? frameProp : storedFrame;
	const resolvedFrameId = userFrameId(isPro, frame, frameUserId);

	return (
		<div className="relative group w-full">
			<div
				onContextMenu={handleContextMenu}
				onClick={onClick}
				className="cursor-pointer flex items-center gap-[9px] relative"
				data-e2e={generateE2eId('clan_page.secondary_side_bar.member')}
			>
				<div className={`relative ${isOffline ? 'opacity-60' : ''}`}>
					<ProAvatarFrame isPro={Boolean(resolvedFrameId)} userId="" frameId={resolvedFrameId}>
						<AvatarImage
							alt={username}
							username={user?.user?.username ?? username}
							className="min-w-8 min-h-8 max-w-8 max-h-8"
							classNameText="font-semibold"
							srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatar}
						/>
					</ProAvatarFrame>
					<div
						className="rounded-full right-[-4px] absolute bottom-0 z-10 inline-flex items-center justify-center gap-1 p-[3px] text-sm text-theme-primary"
						data-e2e={generateE2eId('icon.profile_status')}
					>
						<UserStatusIconClan
							channelId={currentChannelID || (currentDmId as string) || ''}
							userId={user.id}
							status={userMeta?.status}
						/>
					</div>
				</div>

				<div className="flex flex-col font-medium min-w-0 flex-1">
					<ClanUserName userId={frameUserId} name={username} isOwner={!!isOwner} isPro={isPro} isOffline={isOffline} />
					<p
						className={`text-xs text-left line-clamp-1 truncate overflow-hidden flex-nowrap max-w-[150px] ${typeof userStatus === 'string' ? 'text-theme-muted' : 'text-theme-primary'}`}
						data-e2e={generateE2eId('clan_page.secondary_side_bar.member.user_status')}
					>
						{userStatus}
					</p>
				</div>
			</div>
		</div>
	);
};

export function ClanUserName({
	name,
	userId,
	isOwner,
	isPro,
	isOffline = false
}: {
	name: string;
	userId: string;
	isOwner: boolean;
	isPro: boolean;
	isOffline?: boolean;
}) {
	const userRolesClan = useColorsRoleById(userId || '');
	const showProBadge = useAppSelector((state) => (isPro && userId ? selectUserDecorationShowProBadge(state, userId) === true : false));

	return (
		<div className="flex items-center text-start gap-1 min-w-0">
			<span
				style={isOffline ? undefined : { color: userRolesClan.highestPermissionRoleColor }}
				className={`one-line text-start ${isOffline ? 'text-theme-muted' : ''}`}
				data-e2e={generateE2eId('chat.direct_message.chat_item.username')}
			>
				{name}
			</span>
			<ProNameBadge isPro={showProBadge} />

			{isOwner && (
				<button className="flex items-center justify-center w-4 h-4" data-e2e={generateE2eId('icon.owner')}>
					<MezonIcon icon={MzIcons16.mzOwner} className="text-[var(--mz-idle,#F0B132)]" />
				</button>
			)}
		</div>
	);
}
