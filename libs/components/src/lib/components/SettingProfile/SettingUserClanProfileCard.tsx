import { useAuth, useMemberStatus } from '@mezon/core';
import type { ClanBadge } from '@mezon/store';
import { selectAccountCustomStatus, selectAccountProPlan } from '@mezon/store';
import { MzIcons20, SpinningIcon } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import AvatarProfile from '../ModalUserProfile/AvatarProfile';
import { ClanBadgeChip, ProNameBadge, UserMessageClanBadge, UserProfileClanBadges } from '../ProfileBadges';
import ProfileCover from '../ProfileCover';
import { getColorAverageFromURL } from './AverageColor';
export type Profilesform = {
	displayName: string;
	urlImage: string;
	banner?: string;
};
export type propProfilesform = {
	profiles: Profilesform;
	currentDisplayName?: string;
	isLoading?: boolean;
	draftFrame?: number;
	draftShowProBadge?: boolean;
	draftMessageClanBadge?: ClanBadge | null;
	draftProfileClanBadges?: ClanBadge[];
};
const SettingUserClanProfileCard = (props: propProfilesform) => {
	const { userProfile } = useAuth();
	const { profiles, currentDisplayName } = props;
	const checkUrl = profiles.urlImage === undefined || profiles.urlImage === '';
	const userStatusProfile = useSelector(selectAccountCustomStatus);
	const isPro = useSelector(selectAccountProPlan);
	const [color, setColor] = useState<string>('#323232');
	const userStatus = useMemberStatus(userProfile?.user?.id || '');

	useEffect(() => {
		const getColor = async () => {
			if (!checkUrl) {
				const colorImg = await getColorAverageFromURL(profiles.urlImage);
				if (colorImg) setColor(colorImg);
			}
		};

		getColor();
	}, [checkUrl, profiles.urlImage]);

	return (
		<div className="bg-theme-setting-nav border-theme-primary rounded-lg flex flex-col relative">
			{props.isLoading && (
				<div className="absolute w-[78px] h-[78px] top-[61px] left-[22px] z-20 flex items-center justify-center">
					<div className="absolute w-full h-full bg-white rounded-full opacity-30"></div>
					<SpinningIcon icon={MzIcons20.mzSpinner} />
				</div>
			)}

			<ProfileCover
				data-e2e={generateE2eId('user_setting.profile.user_profile.preview.cover_photo')}
				banner={profiles.banner ?? userProfile?.banner ?? userProfile?.user?.banner}
				color={color}
				className="h-[105px] rounded-tr-[10px] rounded-tl-[10px]"
			/>
			<AvatarProfile
				avatar={profiles.urlImage || userProfile?.user?.avatar_url || ''}
				username={userProfile?.user?.username}
				userToDisplay={true}
				customStatus={userStatusProfile}
				userID={userProfile?.user?.id}
				statusOnline={userStatus.status}
				identifierE2E="avatar_clan_profile"
				isPro={isPro}
				frame={props.draftFrame}
			/>

			<div className="p-4 flex flex-col gap-4">
				<div className="bg-theme-setting-primary text-theme-primary border-theme-primary shadow w-full p-4 rounded-[10px] flex flex-col gap-y-6 xl:gap-y-7">
					<div className="w-full min-w-0">
						<div className="flex items-center min-w-0">
							<p
								className="font-bold tracking-wider text-xl one-line"
								data-e2e={generateE2eId('user_setting.profile.user_profile.preview.display_name')}
							>
								{profiles.displayName || currentDisplayName || userProfile?.user?.username}
							</p>
							{props.draftMessageClanBadge !== undefined ? (
								props.draftMessageClanBadge ? (
									<ClanBadgeChip badge={props.draftMessageClanBadge} className="ml-1" />
								) : props.draftShowProBadge !== undefined ? (
									<ProNameBadge isPro={isPro && props.draftShowProBadge} className="ml-1" />
								) : (
									<ProNameBadge userId={userProfile?.user?.id} className="ml-1" />
								)
							) : (
								<UserMessageClanBadge userId={userProfile?.user?.id} className="ml-1" />
							)}
						</div>
						<p className="font-medium tracking-wide text-sm">{userProfile?.user?.username}</p>
						{props.draftProfileClanBadges !== undefined ? (
							props.draftProfileClanBadges.length > 0 ? (
								<div className="flex flex-wrap items-center gap-1 mt-1.5">
									{props.draftProfileClanBadges.map((badge) => (
										<ClanBadgeChip key={`${badge.clanId}:${badge.id}`} badge={badge} />
									))}
								</div>
							) : null
						) : (
							<UserProfileClanBadges userId={userProfile?.user?.id} className="mt-1.5" />
						)}
					</div>
				</div>
			</div>
		</div>
	);
};
export default SettingUserClanProfileCard;
