import {
	appActions,
	selectVoiceCallEffects,
	selectVoiceCallPipAutoOpen,
	useAppDispatch,
	type VoiceCallEffect,
	type VoiceCallPipAutoOpen
} from '@mezon/store';
import { Menu, MezonIcon, MzIcons20 } from '@mezon/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

const PIP_AUTO_OPEN_MODES: VoiceCallPipAutoOpen[] = ['never', 'always'];

const CALL_EFFECTS: VoiceCallEffect[] = ['showRaisedHands', 'raiseHandSound', 'showEmojiReactions', 'reactionSound'];

type CallSettingsTab = 'pip' | 'reactions';

const PictureInPictureSettings = ({
	autoOpenMenuOpen,
	setAutoOpenMenuOpen
}: {
	autoOpenMenuOpen: boolean;
	setAutoOpenMenuOpen: (open: boolean) => void;
}) => {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const autoOpen = useSelector(selectVoiceCallPipAutoOpen);
	const autoOpenTriggerRef = useRef<HTMLButtonElement>(null);

	const selectAutoOpen = (mode: VoiceCallPipAutoOpen) => {
		dispatch(appActions.setVoiceCallPipAutoOpen(mode));
		setAutoOpenMenuOpen(false);
		autoOpenTriggerRef.current?.focus();
	};

	const autoOpenMenu = (
		<div
			role="listbox"
			tabIndex={-1}
			aria-label={t('pip.autoOpen.title')}
			className="mz-glass-elevated flex flex-col gap-0.5 rounded-lg border border-theme-primary bg-theme-setting-primary p-1 shadow-lg outline-none"
		>
			{PIP_AUTO_OPEN_MODES.map((mode) => (
				<button
					key={mode}
					type="button"
					role="option"
					aria-selected={mode === autoOpen}
					onClick={() => selectAutoOpen(mode)}
					className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm ${
						mode === autoOpen ? 'bg-item-theme text-theme-primary-active' : 'bg-item-theme-hover text-theme-primary'
					}`}
				>
					{t(`pip.autoOpen.${mode}`)}
				</button>
			))}
		</div>
	);

	return (
		<>
			<p id="voice-call-pip-auto-open" className="text-base font-medium text-theme-primary-active">
				{t('pip.autoOpen.title')}
			</p>
			<p className="mt-1 max-w-[360px] text-sm">{t('pip.autoOpen.description')}</p>
			<div className="mt-3 w-full max-w-[440px]">
				<Menu
					menu={autoOpenMenu}
					placement="bottomLeft"
					className="!bg-transparent"
					visible={autoOpenMenuOpen}
					onVisibleChange={setAutoOpenMenuOpen}
				>
					<button
						ref={autoOpenTriggerRef}
						type="button"
						aria-labelledby="voice-call-pip-auto-open"
						aria-haspopup="listbox"
						aria-expanded={autoOpenMenuOpen}
						className="mz-call-settings-select flex w-full cursor-pointer items-center justify-between rounded-md border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none"
					>
						<span className="truncate">{t(`pip.autoOpen.${autoOpen}`)}</span>
						<MezonIcon icon={MzIcons20.mzCaretDown} className="shrink-0 text-[var(--mz-icon)]" />
					</button>
				</Menu>
			</div>
		</>
	);
};

const CallEffectsSettings = () => {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const effects = useSelector(selectVoiceCallEffects);

	return (
		<div className="flex flex-col gap-3">
			<p className="text-sm">{t('callEffects.description')}</p>
			{CALL_EFFECTS.map((effect) => {
				const id = `voice-call-effect-${effect}`;
				const checked = effects[effect];
				return (
					<div
						key={effect}
						className="flex items-center justify-between gap-4 rounded-lg border border-color-primary bg-theme-setting-nav p-4"
					>
						<div className="flex min-w-0 flex-col gap-1">
							<h3 id={`${id}-label`} className="text-base font-medium text-theme-primary-active">
								{t(`callEffects.${effect}.title`)}
							</h3>
							<p id={`${id}-description`} className="text-sm text-theme-primary">
								{t(`callEffects.${effect}.description`)}
							</p>
						</div>
						<label className="relative inline-flex shrink-0 cursor-pointer rounded-full border-2 border-transparent p-px">
							<input
								type="checkbox"
								role="switch"
								checked={checked}
								onChange={() => dispatch(appActions.toggleVoiceCallEffect(effect))}
								aria-labelledby={`${id}-label`}
								aria-describedby={`${id}-description`}
								className="peer sr-only"
							/>
							<span
								className={`flex h-5 w-8 items-center rounded-full border px-0.5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500 ${checked ? 'justify-end border-[#5865f2] bg-[#5865f2] hover:bg-[#4752c4]' : 'justify-start border-color-primary bg-theme-input bg-item-hover'}`}
							>
								<span className={`h-3 w-3 rounded-full bg-[var(--text-secondary)] ${checked ? '' : 'opacity-50'}`} />
							</span>
						</label>
					</div>
				);
			})}
		</div>
	);
};

export const CallSettingsModal = ({
	onClose,
	pipSupported,
	callEffectsSupported
}: {
	onClose: () => void;
	pipSupported: boolean;
	callEffectsSupported: boolean;
}) => {
	const { t } = useTranslation('channelVoice');
	const tabs: { id: CallSettingsTab; label: string; icon: typeof MzIcons20.mzHandRaise }[] = [
		...(pipSupported ? [{ id: 'pip' as const, label: t('pip.title'), icon: MzIcons20.mzExternalLink }] : []),
		...(callEffectsSupported ? [{ id: 'reactions' as const, label: t('callEffects.title'), icon: MzIcons20.mzHandRaise }] : [])
	];
	const [activeTab, setActiveTab] = useState<CallSettingsTab>(tabs[0].id);
	const [autoOpenMenuOpen, setAutoOpenMenuOpen] = useState(false);

	useEffect(() => {
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && !autoOpenMenuOpen) onClose();
		};
		document.addEventListener('keydown', closeOnEscape);
		return () => document.removeEventListener('keydown', closeOnEscape);
	}, [onClose, autoOpenMenuOpen]);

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
					{tabs.map((tab) => (
						<button
							key={tab.id}
							type="button"
							aria-current={activeTab === tab.id ? 'page' : undefined}
							className={`flex h-11 w-full items-center gap-3 rounded-r-full pl-6 text-left text-sm font-medium ${activeTab === tab.id ? 'bg-item-theme text-theme-primary-active' : 'bg-item-theme-hover'}`}
							onClick={() => setActiveTab(tab.id)}
						>
							<MezonIcon icon={tab.icon} />
							{tab.label}
						</button>
					))}
				</nav>
				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					<div className="flex shrink-0 justify-end p-3">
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
					<div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
						{activeTab === 'pip' ? (
							<PictureInPictureSettings autoOpenMenuOpen={autoOpenMenuOpen} setAutoOpenMenuOpen={setAutoOpenMenuOpen} />
						) : (
							<CallEffectsSettings />
						)}
					</div>
				</div>
			</div>
		</div>
	);
};
