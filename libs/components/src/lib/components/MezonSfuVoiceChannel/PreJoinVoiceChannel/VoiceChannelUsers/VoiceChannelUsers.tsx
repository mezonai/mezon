import type { VoiceUserData } from '@mezon/store';
import { selectMemberClanByUserId, useAppSelector } from '@mezon/store';
import { createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize, useSyncEffect, useWindowSize } from '@mezon/utils';
import { useCallback, useState } from 'react';
import { AvatarImage } from '../../../AvatarImage/AvatarImage';
import { UserAvatarFrame } from '../../../ProfileBadges';

const getMemberRowKey = (user: VoiceUserData, index: number) => {
	if (!('streaming_channel_id' in user) && user.id && user.id !== '0') {
		return user.id;
	}
	return `${user.user_id}-${index}`;
};

export type VoiceChannelUsersProps = {
	voiceChannelMembers: VoiceUserData[];
	total?: number;
};

export function VoiceChannelUsers({ voiceChannelMembers, total }: VoiceChannelUsersProps) {
	const [displayedMembers, setDisplayedMembers] = useState<VoiceUserData[]>([]);
	const [remainingCount, setRemainingCount] = useState(0);

	const handleSizeWidth = useCallback(() => {
		const membersToShow = [...voiceChannelMembers];
		let maxMembers = 3;

		if (window.innerWidth < 1000) {
			maxMembers = 2;
		} else if (window.innerWidth < 1200) {
			maxMembers = 3;
		} else if (window.innerWidth < 1300) {
			maxMembers = 4;
		} else if (window.innerWidth < 1400) {
			maxMembers = 5;
		} else if (window.innerWidth < 1700) {
			maxMembers = 6;
		}

		const extraMembers = (total ?? membersToShow.length) - Math.min(membersToShow.length, maxMembers);

		setDisplayedMembers(membersToShow.slice(0, maxMembers));
		setRemainingCount(extraMembers > 0 ? extraMembers : 0);
	}, [voiceChannelMembers, total]);

	useSyncEffect(() => {
		handleSizeWidth();
	}, [voiceChannelMembers, total]);

	useWindowSize(() => {
		handleSizeWidth();
	});

	return (
		<div className="flex items-center gap-2">
			{displayedMembers.map((user, index) => (
				<div key={getMemberRowKey(user, index)} className="flex items-center">
					<VoiceUserItem userId={user.user_id || ''} userAvatar={user.user_avatar} userName={user.user_name} />
				</div>
			))}
			{remainingCount > 0 && (
				<div className="w-14 h-14 rounded-full  bg-item-theme text-theme-primary-active font-medium flex items-center justify-center">
					+{remainingCount}
				</div>
			)}
		</div>
	);
}

export function VoiceUserItem({ userId, userName, userAvatar }: { userId: string; userName: string; userAvatar: string }) {
	const userVoice = useAppSelector((state) => selectMemberClanByUserId(state, userId));
	const username = getNameForPrioritize(userVoice?.clan_nick, userVoice?.user?.display_name, userVoice?.user?.username) || userName?.trim() || '';
	const avatar = getAvatarForPrioritize(userVoice?.clan_avatar, userVoice?.user?.avatar_url) || userAvatar || '';
	const avatarUrl = avatar ? createImgproxyUrl(avatar, { width: 100, height: 100, resizeType: 'fill-down' }) : undefined;

	return (
		<div className="size-14 rounded-full">
			<UserAvatarFrame userId={userId}>
				<AvatarImage
					alt={username || ''}
					username={username}
					className="size-14"
					classNameText="font-semibold !text-xl"
					srcImgProxy={avatarUrl}
					src={avatar}
				/>
			</UserAvatarFrame>
		</div>
	);
}
