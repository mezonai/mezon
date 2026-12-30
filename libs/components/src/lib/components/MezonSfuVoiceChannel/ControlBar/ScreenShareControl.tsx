import { MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenShareMode } from '../MyVideoConference/screenShareQuality';
import { SFU_CONTROL_BUTTON_CLASS } from './controlStyles';
import { useStayInRoom } from './useStayInRoom';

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
	const panelRef = useRef<HTMLFieldSetElement>(null);
	useStayInRoom(panelRef);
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
				className={`${SFU_CONTROL_BUTTON_CLASS} ${active ? '!bg-blue-500 hover:!bg-blue-600' : ''}`}
				onClick={onToggle}
				disabled={changingMode}
			>
				{active ? (
					<>
						<MezonIcon icon={MzIcons24.mzScreenShareOff} className="text-white max-md:hidden" />
						<MezonIcon icon={MzIcons20.mzScreenShareOff} className="hidden text-white max-md:block" />
					</>
				) : (
					<>
						<MezonIcon icon={MzIcons24.mzScreenShare} className="text-white max-md:hidden" />
						<MezonIcon icon={MzIcons20.mzScreenShare} className="hidden text-white max-md:block" />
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
				className="mz-sfu-chevron-btn absolute -bottom-1 -right-1 z-30 flex h-5 w-5 items-center justify-center rounded-full text-theme-primary-active transition-colors disabled:opacity-40 cursor-pointer"
			>
				{isOpen ? <MezonIcon icon={MzIcons16.mzChevronUp} /> : <MezonIcon icon={MzIcons16.mzChevronDown} />}
			</button>
			{isOpen && (
				<fieldset
					ref={panelRef}
					className="mz-glass-elevated absolute bottom-[64px] right-0 z-50 w-64 min-w-0 rounded-xl border border-theme-primary bg-theme-contexify p-2.5 text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))]"
					aria-label={modeLabel}
				>
					<legend className="sr-only">{modeLabel}</legend>
					<div className="px-2 pb-2 mb-1 border-b border-color-primary flex items-center justify-between text-xs gap-2">
						<span className="font-semibold text-theme-primary truncate">{modeLabel}</span>
						<span className="px-2 py-0.5 rounded-full bg-theme-setting-nav border border-theme-primary font-semibold text-theme-primary-active shrink-0">
							{selectedLabel}
						</span>
					</div>
					<label
						data-mz-active={mode === 'text' ? 'true' : undefined}
						className="flex cursor-pointer items-start gap-2 rounded-lg p-2 bg-item-hover transition-colors"
					>
						<input
							type="radio"
							name="screen-share-mode"
							value="text"
							checked={mode === 'text'}
							onChange={handleModeChange}
							style={{ accentColor: 'var(--button-theme-primary, #5265ec)' }}
						/>
						<span>
							<span className="block text-sm font-semibold text-theme-primary-active">{textLabel}</span>
							<span className="block text-xs text-theme-primary">
								{tScreen('textModeDescription', { defaultValue: 'Sharper text and slides, lower resource use.' })}
							</span>
						</span>
					</label>
					<label
						data-mz-active={mode === 'video' ? 'true' : undefined}
						className="flex cursor-pointer items-start gap-2 rounded-lg p-2 bg-item-hover transition-colors mt-1"
					>
						<input
							type="radio"
							name="screen-share-mode"
							value="video"
							checked={mode === 'video'}
							onChange={handleModeChange}
							style={{ accentColor: 'var(--button-theme-primary, #5265ec)' }}
						/>
						<span>
							<span className="block text-sm font-semibold text-theme-primary-active">{videoLabel}</span>
							<span className="block text-xs text-theme-primary">
								{tScreen('videoModeDescription', { defaultValue: 'Smoother video; may reduce sharpness on a slow connection.' })}
							</span>
						</span>
					</label>
				</fieldset>
			)}
		</div>
	);
};
