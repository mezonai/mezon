import { formatDateI18n, generateE2eId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';

type AboutMeProps = {
	aboutMe?: string;
	createTime?: string | number;
	isConversation?: boolean;
};

const formatCreateTime = (createTime?: string | number) => {
	if (!createTime) return '';
	const timestamp = typeof createTime === 'number' ? (createTime.toString().length <= 10 ? createTime * 1000 : createTime) : createTime;
	const date = new Date(timestamp);
	if (Number.isNaN(date.getTime())) return '';
	return formatDateI18n(date, 'en', 'MMM dd, yyyy');
};

const AboutMe = ({ aboutMe, createTime, isConversation }: AboutMeProps) => {
	const { t } = useTranslation('common');
	const sinceText = formatCreateTime(createTime);

	return (
		<div className="mz-glass-card flex-1 min-h-0 overflow-y-auto thread-scroll rounded-lg bg-theme-chat shadow-sm p-4 text-theme-primary">
			<p className="pb-2 border-b border-[var(--border-primary)] text-sm">{t('userProfile.aboutMe')}</p>
			{aboutMe && (
				<p className="mt-4 text-sm break-words whitespace-pre-wrap" data-e2e={generateE2eId('full_profile.about_me')}>
					{aboutMe}
				</p>
			)}
			{sinceText && (
				<>
					<p className="mt-4 text-xs font-semibold">{isConversation ? t('userProfile.conversationSince') : t('userProfile.memberSince')}</p>
					<p className="mt-2 text-sm" data-e2e={generateE2eId('full_profile.member_since')}>
						{sinceText}
					</p>
				</>
			)}
		</div>
	);
};

export default AboutMe;
