import { useTranslation } from 'react-i18next';

const InvitesChannel = () => {
	const { t } = useTranslation('channelSetting');

	return (
		<div className="w-full min-w-0 flex flex-col flex-1 text-theme-primary">
			<p className="text-theme-primary-active">{t('tabs.invites')}</p>
		</div>
	);
};

export default InvitesChannel;
