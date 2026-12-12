import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

interface PushToTalkHintProps {
	active: boolean;
	onDismiss?: () => void;
}

export const PushToTalkHint = ({ active, onDismiss }: PushToTalkHintProps) => {
	const { t } = useTranslation('channelVoice');
	const accent = active ? 'text-[var(--mz-online)]' : 'text-[var(--mz-idle)]';

	return (
		<div className="pointer-events-none absolute bottom-full left-[-16px] z-30 mb-[7px] w-80 max-md:hidden">
			<div className="pointer-events-auto relative rounded-lg border border-theme-primary bg-theme-setting-primary p-4 text-left text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]">
				<div className="flex items-center gap-2">
					<MezonIcon icon={MzIcons20.mzPtt} className={`shrink-0 ${accent}`} />
					<span className="min-w-0 flex-1 truncate text-sm font-semibold text-theme-primary-active">
						{t(active ? 'pushToTalk.holdingSpace' : 'pushToTalk.holdSpace')}
					</span>
					<button
						type="button"
						aria-label="Close"
						className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)]"
						onClick={onDismiss}
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<p className="mt-2 text-xs text-theme-muted">{t('pushToTalk.hintBody')}</p>
				<span
					aria-hidden="true"
					className="absolute -bottom-[5px] left-[34px] h-2 w-2 rotate-45 border-b border-r border-color-primary bg-theme-setting-primary"
				/>
			</div>
		</div>
	);
};
