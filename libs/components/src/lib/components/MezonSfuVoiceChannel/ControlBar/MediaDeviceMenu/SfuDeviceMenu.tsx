import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStayInRoom } from '../useStayInRoom';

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
	const panelRef = useRef<HTMLDivElement>(null);
	useStayInRoom(panelRef);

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
		<div ref={menuRef} className={`absolute -bottom-1 -right-1 ${isOpen ? 'z-50' : 'z-30'}`}>
			<button
				type="button"
				title={label}
				aria-label={label}
				className="mz-sfu-chevron-btn flex h-5 w-5 items-center justify-center rounded-full text-theme-primary-active transition-colors cursor-pointer"
				onClick={(event) => {
					event.stopPropagation();
					setIsOpen((value) => !value);
				}}
			>
				{isOpen ? <MezonIcon icon={MzIcons16.mzChevronUp} /> : <MezonIcon icon={MzIcons16.mzChevronDown} />}
			</button>
			{isOpen && (
				<div
					ref={panelRef}
					className="mz-glass-elevated absolute bottom-8 right-0 min-w-[280px] rounded-xl border border-theme-primary bg-theme-contexify p-2 text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] max-md:fixed max-md:inset-x-4 max-md:bottom-[calc(var(--mz-sfu-bar-space,57px)_+_7px)] max-md:max-h-[50vh] max-md:min-w-0 max-md:overflow-y-auto"
				>
					<p className="px-2 pb-2 text-xs font-semibold uppercase text-theme-primary">{label}</p>
					{devices.length ? (
						devices.map((device) => (
							<button
								key={device.deviceId}
								type="button"
								className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm bg-item-hover ${
									device.deviceId === selectedDeviceId
										? 'bg-item-theme text-[var(--button-theme-primary,#5265ec)] font-medium'
										: 'text-theme-primary'
								}`}
								onClick={() => {
									onSelect(device.deviceId);
									setIsOpen(false);
								}}
							>
								<span className="max-w-[220px] truncate">{device.label || label}</span>
								{device.deviceId === selectedDeviceId && <span className="text-[var(--button-theme-primary,#5265ec)]">●</span>}
							</button>
						))
					) : (
						<p className="px-3 py-2 text-sm text-theme-primary">{t('device.noDevices', { defaultValue: 'No devices found' })}</p>
					)}
				</div>
			)}
		</div>
	);
};
