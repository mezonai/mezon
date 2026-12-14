import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

const EmptyFile = () => {
	const { t } = useTranslation('channelTopbar');

	return (
		<div className="flex flex-1 flex-col items-center justify-center min-h-[340px] px-8 py-10 text-center">
			<div
				className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-theme-primary bg-theme-setting-nav text-[var(--mz-accent-ink,var(--mz-accent))]"
				aria-hidden
			>
				<MezonIcon icon={MzIcons24.mzFile} />
			</div>
			<h2 className="text-lg text-theme-primary-active font-semibold mb-1.5">{t('files.emptyTitle')}</h2>
			<p className="text-sm leading-relaxed text-theme-muted max-w-[320px]">{t('files.emptyDescription')}</p>
		</div>
	);
};

export default EmptyFile;
