import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface SfuDeviceMenuProps {
	label: string;
	devices: MediaDeviceInfo[];
	selectedDeviceId: string;
	onSelect: (deviceId: string) => void;
	onOpenChange?: (open: boolean) => void;
}

export const SfuDeviceMenu = ({ label, devices, selectedDeviceId, onSelect, onOpenChange }: SfuDeviceMenuProps) => {
	const { t } = useTranslation('channelVoice');
	const [isOpen, setIsOpen] = useState(false);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		onOpenChange?.(isOpen);
	}, [isOpen, onOpenChange]);

	useEffect(() => {
		if (!isOpen) return;
		const closeMenu = (event: MouseEvent) => {
			if (!menuRef.current?.contains(event.target as Node)) setIsOpen(false);
		};
		document.addEventListener('mousedown', closeMenu);
		return () => document.removeEventListener('mousedown', closeMenu);
	}, [isOpen]);

	return (
		<div ref={menuRef} className="absolute bottom-0 right-0 z-30">
			<button
				type="button"
				title={label}
				aria-label={label}
				className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-color-primary bg-theme-surface text-theme-primary-active bg-item-hover transition-colors"
				onClick={(event) => {
					event.stopPropagation();
					setIsOpen((value) => !value);
				}}
			>
				{isOpen ? <MezonIcon icon={MzIcons16.mzChevronUp} /> : <MezonIcon icon={MzIcons16.mzChevronDown} />}
			</button>
			{isOpen && (
				<div className="mz-glass-elevated absolute bottom-7 right-0 min-w-[280px] rounded-xl border border-theme-primary bg-theme-contexify p-2 text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] max-md:fixed max-md:inset-x-4 max-md:bottom-16 max-md:max-h-[50vh] max-md:min-w-0 max-md:overflow-y-auto">
					<p className="px-2 pb-2 text-xs font-semibold uppercase text-theme-muted">{label}</p>
					{devices.length ? (
						devices.map((device) => (
							<button
								key={device.deviceId}
								type="button"
								className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm bg-item-hover ${
									device.deviceId === selectedDeviceId
										? 'bg-item-theme text-[var(--mz-accent-ink,var(--mz-accent))] font-medium'
										: 'text-theme-primary'
								}`}
								onClick={() => {
									onSelect(device.deviceId);
									setIsOpen(false);
								}}
							>
								<span className="max-w-[220px] truncate">{device.label || label}</span>
								{device.deviceId === selectedDeviceId && <span className="text-[var(--mz-accent-ink,var(--mz-accent))]">●</span>}
							</button>
						))
					) : (
						<p className="px-3 py-2 text-sm text-theme-muted">{t('device.noDevices', { defaultValue: 'No devices found' })}</p>
					)}
				</div>
			)}
		</div>
	);
};
