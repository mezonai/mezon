import { MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenShareMode } from '../MyVideoConference/screenShareQuality';
import { SFU_CONTROL_BUTTON_CLASS } from './controlStyles';

interface ScreenShareControlProps {
	active: boolean;
	onToggle: () => void;
	mode: ScreenShareMode;
	changingMode: boolean;
	onModeChange: (mode: ScreenShareMode) => void;
}

export const ScreenShareControl = ({ active, onToggle, mode, changingMode, onModeChange }: ScreenShareControlProps) => {
	const { t } = useTranslation('channelVoice');
	const { t: tScreen } = useTranslation('screenShare');
	const [isOpen, setIsOpen] = useState(false);
	const containerRef = useRef<HTMLDivElement>(null);
	const menuButtonRef = useRef<HTMLButtonElement>(null);
	const textLabel = tScreen('textMode', { defaultValue: 'Text' });
	const videoLabel = tScreen('videoMode', { defaultValue: 'Video' });
	const selectedLabel = mode === 'text' ? textLabel : videoLabel;
	const modeLabel = tScreen('qualityMode', { defaultValue: 'Screen share mode' });
	const toggleMenu = useCallback(() => setIsOpen((open) => !open), []);
	const handleModeChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const nextMode = event.target.value;
			if (nextMode !== 'text' && nextMode !== 'video') return;
			onModeChange(nextMode);
			setIsOpen(false);
			menuButtonRef.current?.focus();
		},
		[onModeChange]
	);

	useEffect(() => {
		if (!isOpen) return;
		const closeOnOutsideClick = (event: MouseEvent) => {
			if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			setIsOpen(false);
			menuButtonRef.current?.focus();
		};
		document.addEventListener('mousedown', closeOnOutsideClick);
		document.addEventListener('keydown', closeOnEscape);
		return () => {
			document.removeEventListener('mousedown', closeOnOutsideClick);
			document.removeEventListener('keydown', closeOnEscape);
		};
	}, [isOpen]);

	return (
		<div ref={containerRef} className="relative">
			<button
				id="btn-meet-screen"
				type="button"
				title={t(active ? 'stopScreenShare' : 'shareYourScreen')}
				aria-label={t(active ? 'stopScreenShare' : 'shareYourScreen')}
				className={`${SFU_CONTROL_BUTTON_CLASS} ${active ? 'btn-primary btn-primary-hover !border-transparent' : ''}`}
				onClick={onToggle}
				disabled={changingMode}
			>
				{active ? (
					<>
						<MezonIcon icon={MzIcons24.mzScreenShareOff} className="max-md:hidden" />
						<MezonIcon icon={MzIcons20.mzScreenShareOff} className="hidden max-md:block" />
					</>
				) : (
					<>
						<MezonIcon icon={MzIcons24.mzScreenShare} className="max-md:hidden" />
						<MezonIcon icon={MzIcons20.mzScreenShare} className="hidden max-md:block" />
					</>
				)}
			</button>
			<button
				ref={menuButtonRef}
				type="button"
				title={`${modeLabel}: ${selectedLabel}`}
				aria-label={`${modeLabel}: ${selectedLabel}`}
				aria-expanded={isOpen}
				disabled={changingMode}
				onClick={toggleMenu}
				className={`group absolute bottom-0 right-0 z-30 flex h-5 min-w-5 items-center whitespace-nowrap rounded-full border-2 border-color-primary bg-theme-surface text-[10px] text-theme-primary-active transition-[max-width,padding,background-color] duration-200 ease-out hover:max-w-24 bg-item-hover hover:px-1.5 focus-visible:max-w-24 focus-visible:px-1.5 disabled:opacity-40 cursor-pointer ${
					isOpen ? 'max-w-24 px-1.5 justify-end overflow-hidden' : 'max-w-5 px-0 justify-center'
				}`}
			>
				<span
					className={`overflow-hidden transition-[max-width,opacity,margin] duration-200 ease-out group-hover:mr-1 group-hover:max-w-20 group-hover:opacity-100 group-focus-visible:mr-1 group-focus-visible:max-w-20 group-focus-visible:opacity-100 ${
						isOpen ? 'mr-1 max-w-20 opacity-100' : 'px-0 mr-0 max-w-0 opacity-0'
					}`}
				>
					{selectedLabel}
				</span>
				{isOpen ? (
					<MezonIcon icon={MzIcons16.mzChevronUp} className="shrink-0" />
				) : (
					<MezonIcon icon={MzIcons16.mzChevronDown} className="shrink-0" />
				)}
			</button>
			{isOpen && (
				<fieldset
					className="absolute bottom-[52px] right-0 z-30 w-64 rounded-lg border-theme-primary bg-theme-contexify p-3 text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]"
					aria-label={modeLabel}
				>
					<legend className="sr-only">{modeLabel}</legend>
					<label className="flex cursor-pointer items-start gap-2 rounded p-2 bg-item-hover">
						<input
							type="radio"
							name="screen-share-mode"
							value="text"
							checked={mode === 'text'}
							onChange={handleModeChange}
							style={{ accentColor: 'var(--mz-accent, var(--button-theme-primary))' }}
						/>
						<span>
							<span className="block text-sm font-semibold text-theme-primary-active">{textLabel}</span>
							<span className="block text-xs text-theme-muted">
								{tScreen('textModeDescription', { defaultValue: 'Sharper text and slides, lower resource use.' })}
							</span>
						</span>
					</label>
					<label className="flex cursor-pointer items-start gap-2 rounded p-2 bg-item-hover">
						<input
							type="radio"
							name="screen-share-mode"
							value="video"
							checked={mode === 'video'}
							onChange={handleModeChange}
							style={{ accentColor: 'var(--mz-accent, var(--button-theme-primary))' }}
						/>
						<span>
							<span className="block text-sm font-semibold text-theme-primary-active">{videoLabel}</span>
							<span className="block text-xs text-theme-muted">
								{tScreen('videoModeDescription', { defaultValue: 'Smoother video; may reduce sharpness on a slow connection.' })}
							</span>
						</span>
					</label>
				</fieldset>
			)}
		</div>
	);
};
