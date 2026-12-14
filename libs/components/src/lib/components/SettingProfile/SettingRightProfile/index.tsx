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

const SettingRightProfile = ({ isDM }: SettingRightProfileProps) => {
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
		<div className="w-full min-w-0 flex flex-col text-theme-primary text-sm z-20">
			<div>
				<h1 className="text-xl font-semibold tracking-tight text-theme-primary-active">{t('profiles')}</h1>
				<div className="flex flex-row gap-5 mt-5 mb-6 border-b border-color-primary">
					<button
						type="button"
						onClick={handleUserSettingsClick}
						className={`pb-2.5 font-medium text-sm tracking-wide border-b-2 -mb-px transition-colors ${activeType === EActiveType.USER_SETTING ? 'border-[var(--mz-accent-ink,var(--mz-accent,var(--button-theme-primary)))] text-theme-primary-active' : 'border-transparent text-theme-muted text-theme-primary-hover'}`}
						data-e2e={generateE2eId(`user_setting.profile.user_profile.button`)}
					>
						{t('userProfile')}
					</button>

					{!isDM || !isShowSettingFooter.isUserProfile ? (
						<button
							type="button"
							onClick={handleClanProfileClick}
							className={`pb-2.5 font-medium text-sm tracking-wide border-b-2 -mb-px transition-colors ${activeType === EActiveType.CLAN_SETTING ? 'border-[var(--mz-accent-ink,var(--mz-accent,var(--button-theme-primary)))] text-theme-primary-active' : 'border-transparent text-theme-muted text-theme-primary-hover'}`}
							data-e2e={generateE2eId(`user_setting.profile.clan_profile.button`)}
						>
							{t('clanProfiles')}
						</button>
					) : null}
				</div>
			</div>

			<div className="flex-1 flex z-0 gap-6 sbm:flex-row flex-col min-w-0">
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
