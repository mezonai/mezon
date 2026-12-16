import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

export const CallSettingsControl = ({ onOpen }: { onOpen: () => void }) => {
	const { t } = useTranslation('channelVoice');
	return (
		<button
			type="button"
			title={t('pip.settings')}
			aria-label={t('pip.settings')}
			className="cursor-pointer p-2 text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]"
			onClick={onOpen}
		>
			<MezonIcon icon={MzIcons20.mzSettings} />
		</button>
	);
};
