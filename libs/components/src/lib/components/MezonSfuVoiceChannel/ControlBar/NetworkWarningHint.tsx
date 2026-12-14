import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

interface NetworkWarningHintProps {
	onDismiss: () => void;
}

export const NetworkWarningHint = ({ onDismiss }: NetworkWarningHintProps) => {
	const { t } = useTranslation('channelVoice');

	return (
		<div className="pointer-events-none absolute bottom-full left-[-16px] z-30 mb-2 w-[352px] max-md:hidden">
			<div
				role="status"
				className="pointer-events-auto relative flex items-center gap-3 rounded-2xl border border-theme-primary bg-theme-setting-primary py-3 pl-4 pr-3 text-left text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]"
			>
				<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--mz-idle)]/15 text-[var(--mz-idle)]">
					<MezonIcon icon={MzIcons20.mzWarning} />
				</span>
				<div className="min-w-0 flex-1">
					<p className="text-sm font-semibold leading-5 text-theme-primary-active">{t('networkWarning.title')}</p>
					<p className="text-xs leading-4 text-theme-muted">{t('networkWarning.body')}</p>
				</div>
				<button
					type="button"
					aria-label={t('mediaPermission.close')}
					className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)]"
					onClick={onDismiss}
				>
					<MezonIcon icon={MzIcons16.mzClose} />
				</button>
				<span
					aria-hidden="true"
					className="absolute -bottom-[5px] left-[34px] h-2.5 w-2.5 rotate-45 border-b border-r border-color-primary bg-theme-setting-primary"
				/>
			</div>
		</div>
	);
};
