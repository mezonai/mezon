import { memo } from 'react';
import { useTranslation } from 'react-i18next';

const DirectMessageIndexComponent = () => {
	const { t } = useTranslation('directMessage');
	return (
		<div className="flex items-center justify-center h-full w-full bg-theme-chat">
			<div className="text-center">
				<h2 className="text-2xl font-medium mb-2 text-theme-primary-active">{t('yourMessages')}</h2>
				<p className="text-theme-muted">{t('selectConversation')}</p>
			</div>
		</div>
	);
};

export default memo(DirectMessageIndexComponent);
