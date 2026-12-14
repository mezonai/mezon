import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

const EmptyPinMess = () => {
	const { t } = useTranslation('channelTopbar');

	return (
		<div className="flex flex-1 flex-col items-center justify-center min-h-[340px] px-8 py-10 text-center">
			<div
				className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-theme-primary bg-theme-setting-nav text-[var(--mz-accent-ink,var(--mz-accent))]"
				aria-hidden
			>
				<MezonIcon icon={MzIcons24.mzPin} />
			</div>
			<h2 className="text-lg font-semibold text-theme-primary-active mb-1.5">{t('modals.pinnedMessages.title')}</h2>
			<p className="text-sm leading-relaxed text-theme-muted max-w-[320px]">{t('pinnedMessages.emptyTitle')}</p>
		</div>
	);
};

export default EmptyPinMess;
