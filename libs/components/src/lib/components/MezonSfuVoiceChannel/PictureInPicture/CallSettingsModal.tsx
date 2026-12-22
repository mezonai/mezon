import { appActions, selectVoiceCallPipAutoOpen, useAppDispatch, type VoiceCallPipAutoOpen } from '@mezon/store';
import { Menu, MezonIcon, MzIcons20 } from '@mezon/ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

const PIP_AUTO_OPEN_MODES: VoiceCallPipAutoOpen[] = ['never', 'always'];

export const CallSettingsModal = ({ onClose }: { onClose: () => void }) => {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const autoOpen = useSelector(selectVoiceCallPipAutoOpen);

	useEffect(() => {
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') onClose();
		};
		document.addEventListener('keydown', closeOnEscape);
		return () => document.removeEventListener('keydown', closeOnEscape);
	}, [onClose]);

	const autoOpenMenu = (
		<div role="listbox" aria-label={t('pip.autoOpen.title')} className="mz-glass-elevated flex flex-col gap-0.5 rounded-lg p-1">
			{PIP_AUTO_OPEN_MODES.map((mode) => (
				<Menu.Item
					key={mode}
					onClick={() => dispatch(appActions.setVoiceCallPipAutoOpen(mode))}
					className={`cursor-pointer px-3 py-2 text-sm ${
						mode === autoOpen ? 'bg-item-theme text-theme-primary-active' : 'bg-item-theme-hover text-theme-primary'
					}`}
				>
					<span role="option" aria-selected={mode === autoOpen}>
						{t(`pip.autoOpen.${mode}`)}
					</span>
				</Menu.Item>
			))}
		</div>
	);

	return (
		<div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
			<div
				role="dialog"
				aria-modal="true"
				aria-label={t('pip.settings')}
				className="flex h-[480px] max-h-full w-[760px] max-w-full overflow-hidden rounded-lg bg-theme-setting-primary text-theme-primary shadow-lg max-md:flex-col"
				onClick={(event) => event.stopPropagation()}
			>
				<nav className="w-[232px] shrink-0 bg-theme-setting-nav py-5 pr-3 max-md:w-full max-md:pr-0">
					<h2 className="px-6 pb-4 text-xl font-medium text-theme-primary-active">{t('pip.settings')}</h2>
					<div className="flex h-11 items-center gap-3 rounded-r-full bg-item-theme pl-6 text-sm font-medium text-theme-primary-active">
						<MezonIcon icon={MzIcons20.mzExternalLink} />
						{t('pip.title')}
					</div>
				</nav>
				<div className="min-w-0 flex-1">
					<div className="flex justify-end p-3">
						<button
							type="button"
							title={t('pip.closeSettings')}
							aria-label={t('pip.closeSettings')}
							className="flex h-9 w-9 items-center justify-center rounded-full bg-item-theme-hover"
							onClick={onClose}
						>
							<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
						</button>
					</div>
					<div className="px-6 pb-6">
						<p id="voice-call-pip-auto-open" className="text-base font-medium text-theme-primary-active">
							{t('pip.autoOpen.title')}
						</p>
						<p className="mt-1 max-w-[360px] text-sm">{t('pip.autoOpen.description')}</p>
						<div className="mt-3 w-full max-w-[440px]">
							<Menu menu={autoOpenMenu} placement="bottomLeft" className="!bg-transparent">
								<button
									type="button"
									aria-labelledby="voice-call-pip-auto-open"
									aria-haspopup="listbox"
									className="mz-call-settings-select flex w-full cursor-pointer items-center justify-between rounded-md border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none"
								>
									<span className="truncate">{t(`pip.autoOpen.${autoOpen}`)}</span>
									<MezonIcon icon={MzIcons20.mzCaretDown} className="shrink-0 text-[var(--mz-icon)]" />
								</button>
							</Menu>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};
