import { useAuth } from '@mezon/core';
import { selectCurrentClanId, selectIsShowSettingFooter } from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import SettingRightClan from '../SettingRightClanProfile';
import SettingRightUser from '../SettingRightUserProfile';

type SettingRightProfileProps = {
	menuIsOpen: boolean;
	isDM: boolean;
};

export enum EActiveType {
	USER_SETTING = 'USER_SETTING',
	CLAN_SETTING = 'CLAN_SETTING'
}

const SettingRightProfile = ({ menuIsOpen, isDM }: SettingRightProfileProps) => {
	const { userProfile } = useAuth();
	const { t } = useTranslation('profileSetting');
	const [activeType, setActiveType] = useState<string>(EActiveType.USER_SETTING);
	const isShowSettingFooter = useSelector(selectIsShowSettingFooter);
	const currentClanId = useSelector(selectCurrentClanId);
	const [clanId, setClanId] = useState<string | undefined>(currentClanId as string);
	const handleClanProfileClick = () => {
		setActiveType(EActiveType.CLAN_SETTING);
	};

	const handleUserSettingsClick = () => {
		setActiveType(EActiveType.USER_SETTING);
	};

	useEffect(() => {
		const shouldShowClan = !isDM || !isShowSettingFooter.isUserProfile;
		const desiredActiveType =
			isShowSettingFooter?.profileInitTab === EActiveType.CLAN_SETTING && shouldShowClan ? EActiveType.CLAN_SETTING : EActiveType.USER_SETTING;

		setActiveType(desiredActiveType);
		setClanId(isShowSettingFooter.clanId ? isShowSettingFooter.clanId || '' : currentClanId || '');
	}, [isDM, isShowSettingFooter?.profileInitTab, isShowSettingFooter.clanId, isShowSettingFooter.isUserProfile, currentClanId]);

	return (
		<div
			className={`overflow-y-auto flex flex-col flex-1 shrink min-w-0 w-full sbm:w-1/2 pt-[94px] pb-7 pr-[10px] sbm:pl-[40px] pl-[10px] overflow-x-hidden ${menuIsOpen === true ? 'lg:min-w-[640px]' : ''} max-w-[740px] 2xl:max-w-[900px] hide-scrollbar z-20`}
		>
			<div className="">
				<h1 className="text-xl font-semibold tracking-wider text-theme-primary-active">{t('profiles')}</h1>
				<div className="flex flex-row gap-4 mt-6 mb-4">
					<button
						type="button"
						onClick={handleUserSettingsClick}
						className={`pt-1 font-medium text-base tracking-wider border-b-2 ${activeType === EActiveType.USER_SETTING ? 'border-[var(--mz-accent-ink,var(--mz-accent,var(--button-theme-primary)))] text-theme-primary-active' : 'border-transparent text-theme-primary'}`}
						data-e2e={generateE2eId(`user_setting.profile.user_profile.button`)}
					>
						{t('userProfile')}
					</button>

					{!isDM || !isShowSettingFooter.isUserProfile ? (
						<button
							type="button"
							onClick={handleClanProfileClick}
							className={`pt-1 font-medium text-base tracking-wider border-b-2 ${activeType === EActiveType.CLAN_SETTING ? 'border-[var(--mz-accent-ink,var(--mz-accent,var(--button-theme-primary)))] text-theme-primary-active' : 'border-transparent text-theme-primary'}`}
							data-e2e={generateE2eId(`user_setting.profile.clan_profile.button`)}
						>
							{t('clanProfiles')}
						</button>
					) : null}
				</div>
			</div>

			<div className="flex-1 flex z-0 gap-x-8 sbm:flex-row flex-col">
				{activeType === EActiveType.USER_SETTING ? (
					<SettingRightUser
						onClanProfileClick={handleClanProfileClick}
						name={userProfile?.user?.username || ''}
						avatar={userProfile?.user?.avatar_url || ''}
						currentDisplayName={userProfile?.user?.display_name || ''}
						aboutMe={userProfile?.user?.about_me || ''}
						isDM={isDM}
						dob={userProfile?.user?.dob_seconds || 0}
						logo={userProfile?.logo || ''}
					/>
				) : (
					<SettingRightClan clanId={clanId || ''} />
				)}
			</div>
		</div>
	);
};

export default SettingRightProfile;
