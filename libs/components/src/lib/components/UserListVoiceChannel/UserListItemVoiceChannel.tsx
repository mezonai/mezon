import { EInvoice, selectMemberClanByUserId, selectStatusInVoice, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, NameComponent } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import type { ReactNode } from 'react';
import { memo } from 'react';
import { AvatarImage } from '../../components';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';

type UserListItemProps = {
	id: string;
	user_name: string;
	user_avatar: string;
	showScreenShareIcon?: boolean;
	channelId?: string;
	isSharingScreen?: boolean;
	children?: ReactNode;
};

function UserListItem({ id, user_name, user_avatar, showScreenShareIcon = true, channelId, isSharingScreen, children }: UserListItemProps) {
	const userStream = useAppSelector((state) => selectMemberClanByUserId(state, id ?? ''));
	const name = getNameForPrioritize(userStream?.clan_nick, userStream?.user?.display_name, userStream?.user?.username) || user_name?.trim() || '';
	const avatar = getAvatarForPrioritize(userStream?.clan_avatar, userStream?.user?.avatar_url) || user_avatar || '';
	const invoiceStatus = useAppSelector((state) => selectStatusInVoice(state, id));
	const isSharing =
		showScreenShareIcon &&
		(isSharingScreen !== undefined
			? isSharingScreen
			: invoiceStatus?.status === EInvoice.SHARING_SCREEN && (!channelId || invoiceStatus.channelId === channelId));
	return (
		<div
			className={`bg-item-hover text-theme-primary-hover w-[90%] flex justify-between p-1 pr-2 rounded-lg ml-[18px] items-center gap-3 cursor-pointer`}
			data-e2e={generateE2eId('clan_page.channel_list.item.user_list.item')}
		>
			<div className="flex items-center gap-2 min-w-0">
				<div className="w-5 h-5 shrink-0">
					{avatar || name ? (
						<UserAvatarFrame userId={id}>
							<AvatarImage
								alt={avatar || ''}
								username={name}
								className="min-w-5 min-h-5 max-w-5 max-h-5"
								srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
								src={avatar}
							/>
						</UserAvatarFrame>
					) : (
						<MezonIcon icon={MzIcons20.mzUserCircle} className="text-[var(--mz-icon)]" />
					)}
				</div>
				<div className="flex items-center min-w-0">
					{name ? (
						<>
							<NameComponent id={id || ''} name={name || ''} />
							<ProNameBadge userId={id} className="ml-1" />
						</>
					) : null}
				</div>
			</div>
			{isSharing ? (
				<MezonIcon
					icon={MzIcons16.mzScreenShare}
					className="text-[#22c55e] shrink-0"
					data-e2e={generateE2eId('clan_page.channel_list.item.user_list.item.screen_share')}
				/>
			) : null}
			{children}
		</div>
	);
}

export default memo(
	UserListItem,
	(prevProps, nextProps) =>
		prevProps.id === nextProps.id &&
		prevProps.user_name === nextProps.user_name &&
		prevProps.user_avatar === nextProps.user_avatar &&
		prevProps.showScreenShareIcon === nextProps.showScreenShareIcon &&
		prevProps.channelId === nextProps.channelId &&
		prevProps.isSharingScreen === nextProps.isSharingScreen
);
