import type { EUserStatus } from '@mezon/utils';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import type { ReactNode } from 'react';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';
import { UserStatusIconClan } from './IconStatus';

const BaseProfile = ({
	avatar,
	name,
	hideIcon = false,
	hideName = false,
	status,
	displayName,
	userStatus,
	isAnonymous,
	userId
}: {
	avatar: string;
	name?: string;
	displayName?: ReactNode;
	status?: EUserStatus;
	hideIcon?: boolean;
	hideName?: boolean;
	userStatus?: string;
	isAnonymous?: boolean;
	userId?: string;
}) => {
	return (
		<div className={`relative h-10 flex gap-3 items-center text-theme-primary`}>
			<UserAvatarFrame userId={userId} anonymous={isAnonymous}>
				<AvatarImage
					alt={name || ''}
					username={name}
					className="min-w-8 min-h-8 max-w-8 max-h-8"
					classNameText="font-semibold"
					srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
					src={avatar}
					isAnonymous={isAnonymous}
				/>
			</UserAvatarFrame>
			{!hideIcon && (
				<div
					className="rounded-full left-5 absolute bottom-0 inline-flex items-center justify-center gap-1 p-[3px] text-sm text-theme-primary"
					data-e2e={generateE2eId('icon.profile_status')}
				>
					<UserStatusIconClan status={status} />
				</div>
			)}

			{!hideName && (
				<div className="flex flex-col justify-center min-w-0 flex-1">
					{(displayName || name) && (
						<div className="flex items-center min-w-0">
							<span className="one-line text-start truncate" data-e2e={generateE2eId('base_profile.display_name')}>
								{displayName || name}
							</span>
							<ProNameBadge userId={userId} anonymous={isAnonymous} className="ml-1" />
						</div>
					)}
					{userStatus && (
						<span
							className="text-[11px] text-left text-theme-primary opacity-60 line-clamp-1 truncate"
							data-e2e={generateE2eId('base_profile.user_status')}
						>
							{userStatus}
						</span>
					)}
				</div>
			)}
		</div>
	);
};

export default BaseProfile;
