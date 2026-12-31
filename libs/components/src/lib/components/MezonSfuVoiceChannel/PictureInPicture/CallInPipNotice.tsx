import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

const WINDOW_DOTS = [0, 1, 2];

export const CallInPipNotice = ({ onBringBack }: { onBringBack: () => void }) => {
	const { t } = useTranslation('channelVoice');
	return (
		<div className="mz-sfu-pip-notice m-3 flex min-h-0 flex-1 flex-col items-center justify-center gap-4 rounded-xl bg-theme-setting-nav px-6 text-center">
			<div className="relative h-28 w-[168px]" aria-hidden="true">
				<div className="absolute left-0 top-0 flex h-[88px] w-[136px] gap-[5px] rounded-[10px] border-2 border-zinc-500/60 px-2.5 py-2">
					{WINDOW_DOTS.map((dot) => (
						<span key={dot} className="h-1.5 w-1.5 rounded-full bg-zinc-500/60" />
					))}
				</div>
				<div className="absolute bottom-0 right-0 flex h-[62px] w-[92px] items-center justify-center rounded-[10px] bg-[#5865f2] shadow-lg">
					<MezonIcon icon={MzIcons24.mzScreenShare} className="text-white" />
				</div>
			</div>
			<p className="text-xl text-theme-primary-active">{t('pip.notice.title')}</p>
			<p className="text-sm text-theme-primary">{t('pip.notice.description')}</p>
			<button
				type="button"
				className="mt-4 rounded-md px-3 py-1.5 text-sm font-semibold text-[#5865f2] hover:bg-[#5865f2]/10"
				onClick={onBringBack}
			>
				{t('pip.notice.bringBack')}
			</button>
		</div>
	);
};
