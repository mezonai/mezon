import { useUserById } from '@mezon/core';
import { selectAllAccount, selectCurrentClanId } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { formatDateI18n, generateE2eId, isRealClanId } from '@mezon/utils';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import RoleUserProfile from '../../ModalUserProfile/RoleUserProfile';

type AboutMeProps = {
	createTime?: string | number;
	userId?: string;
	isDM?: boolean;
};

const AboutMe = ({ createTime, userId, isDM }: AboutMeProps) => {
	const { t } = useTranslation('common');
	const userProfile = useSelector(selectAllAccount);
	const currentClanId = useSelector(selectCurrentClanId);
	const userById = useUserById(userId);
	const checkUser = useMemo(() => userProfile?.user?.id === userId, [userId, userProfile?.user?.id]);
	const aboutText = (checkUser ? userProfile?.user?.about_me : userById?.user?.about_me)?.trim() || '';
	const showClanRoles = !isDM && isRealClanId(currentClanId) && Boolean(userId);

	const formatCreateTime = () => {
		if (!createTime) return '';
		const timestamp = typeof createTime === 'number' ? (createTime.toString().length <= 10 ? createTime * 1000 : createTime) : createTime;
		return formatDateI18n(new Date(timestamp), 'en', 'MMMM d, yyyy');
	};

	const formattedDate = formatCreateTime();

	return (
		<div className="flex flex-col gap-4">
			{aboutText && (
				<div className="flex flex-col gap-1">
					<p className="text-[11px] font-semibold uppercase tracking-wider text-theme-muted">{t('userProfile.aboutMe')}</p>
					<p className="text-sm leading-relaxed text-theme-primary-active break-words" data-e2e={generateE2eId('full_profile.about_me')}>
						{aboutText}
					</p>
				</div>
			)}

			<div className="flex flex-col gap-1">
				<p className="text-[11px] font-semibold uppercase tracking-wider text-theme-muted">{t('userProfile.memberSince')}</p>
				<div className="inline-flex items-center gap-2 text-sm font-medium text-theme-primary-active">
					<MezonIcon icon={MzIcons16.mzCalendar} className="text-[var(--mz-icon)] shrink-0" />
					<span data-e2e={generateE2eId('full_profile.member_since')}>{formattedDate || '—'}</span>
				</div>
			</div>

			{showClanRoles && (
				<div className="pt-3 border-t border-color-primary">
					<RoleUserProfile userID={userId} dropdownPlacement="inline" />
				</div>
			)}
		</div>
	);
};

export default AboutMe;
