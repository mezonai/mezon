import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStayInRoom } from '../useStayInRoom';

export interface SfuAudioDeviceMenuProps {
	inputDevices: MediaDeviceInfo[];
	outputDevices?: MediaDeviceInfo[];
	selectedInputDeviceId?: string;
	selectedOutputDeviceId?: string;
	hasSetSinkId?: boolean;
	onSelectInputDevice: (deviceId: string) => void;
	onSelectOutputDevice?: (deviceId: string) => void;
	onOpenChange?: (open: boolean) => void;
}

function getAudioDeviceSubtitle(devices: MediaDeviceInfo[], selectedDeviceId: string | undefined, systemDefaultLabel: string): string {
	if (!devices || devices.length === 0) return systemDefaultLabel;
	const active =
		devices.find((d) => d.deviceId === selectedDeviceId) ||
		(selectedDeviceId === 'default' || selectedDeviceId === '' ? devices.find((d) => d.deviceId === 'default' || d.deviceId === '') : undefined);
	if (!active) return systemDefaultLabel;
	const label = active.label?.trim();
	if (label) return label;
	return systemDefaultLabel;
}

function isDeviceSelected(device: MediaDeviceInfo, selectedId: string | undefined): boolean {
	if (!selectedId) return false;
	if (device.deviceId === selectedId) return true;
	if (selectedId === 'default' && device.deviceId === '') return true;
	if (selectedId === '' && device.deviceId === 'default') return true;
	return false;
}

export const SfuAudioDeviceMenu = ({
	inputDevices,
	outputDevices = [],
	selectedInputDeviceId,
	selectedOutputDeviceId,
	hasSetSinkId: propHasSetSinkId,
	onSelectInputDevice,
	onSelectOutputDevice,
	onOpenChange
}: SfuAudioDeviceMenuProps) => {
	const { t } = useTranslation('channelVoice');
	const [isOpen, setIsOpen] = useState(false);
	const [expandedDevice, setExpandedDevice] = useState<'input' | 'output' | null>(null);
	const [flyoutSide, setFlyoutSide] = useState<'right' | 'left'>('right');
	const menuRef = useRef<HTMLDivElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const flyoutRef = useRef<HTMLDivElement>(null);
	useStayInRoom(panelRef);
	useStayInRoom(flyoutRef);

	useEffect(() => {
		onOpenChange?.(isOpen);
	}, [isOpen, onOpenChange]);

	const hasSetSinkId = useMemo(() => {
		if (typeof propHasSetSinkId === 'boolean') {
			return propHasSetSinkId;
		}
		try {
			return typeof (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function';
		} catch {
			return false;
		}
	}, [propHasSetSinkId]);

	const systemDefaultLabel = t('device.systemDefault', { defaultValue: 'System default' });
	const inputSubtitle = useMemo(
		() => getAudioDeviceSubtitle(inputDevices, selectedInputDeviceId, systemDefaultLabel),
		[inputDevices, selectedInputDeviceId, systemDefaultLabel]
	);
	const outputSubtitle = useMemo(
		() => (hasSetSinkId ? getAudioDeviceSubtitle(outputDevices, selectedOutputDeviceId, systemDefaultLabel) : ''),
		[hasSetSinkId, outputDevices, selectedOutputDeviceId, systemDefaultLabel]
	);

	useEffect(() => {
		if (!isOpen) return;
		const closeMenu = (event: MouseEvent) => {
			if (!menuRef.current?.contains(event.target as Node)) {
				setIsOpen(false);
				setExpandedDevice(null);
			}
		};
		document.addEventListener('mousedown', closeMenu);
		return () => document.removeEventListener('mousedown', closeMenu);
	}, [isOpen]);

	useEffect(() => {
		if (!expandedDevice || !menuRef.current) return;
		const rect = menuRef.current.getBoundingClientRect();
		if (window.innerWidth - rect.right < 280) {
			setFlyoutSide('left');
		} else {
			setFlyoutSide('right');
		}
	}, [expandedDevice]);

	const flyoutPlacementClass = flyoutSide === 'right' ? 'left-full ml-1.5' : 'right-full mr-1.5';

	return (
		<div ref={menuRef} className={`absolute -bottom-1 -right-1 ${isOpen ? 'z-50' : 'z-30'}`}>
			<button
				type="button"
				title={t('device.audioSettings', { defaultValue: 'Audio settings' })}
				aria-label={t('device.audioSettings', { defaultValue: 'Audio settings' })}
				className="mz-sfu-chevron-btn flex h-5 w-5 items-center justify-center rounded-full text-theme-primary-active transition-colors cursor-pointer"
				onClick={(event) => {
					event.stopPropagation();
					const nextIsOpen = !isOpen;
					if (!nextIsOpen) {
						setExpandedDevice(null);
					}
					setIsOpen(nextIsOpen);
				}}
			>
				{isOpen ? <MezonIcon icon={MzIcons16.mzChevronUp} /> : <MezonIcon icon={MzIcons16.mzChevronDown} />}
			</button>

			{isOpen && (
				<div
					ref={panelRef}
					className="mz-glass-elevated absolute bottom-8 right-0 w-[240px] rounded-xl bg-theme-contexify border border-theme-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] z-40 overflow-visible max-md:fixed max-md:inset-x-4 max-md:bottom-[calc(var(--mz-sfu-bar-space,57px)_+_7px)] max-md:w-auto"
				>
					<div className={`relative ${hasSetSinkId ? 'border-b border-color-primary' : ''}`}>
						<div
							className={`px-4 py-3 bg-item-hover cursor-pointer flex gap-3 justify-between items-center transition-colors duration-200 ${
								hasSetSinkId ? 'rounded-t-xl' : 'rounded-xl'
							} ${expandedDevice === 'input' ? 'bg-item-theme' : ''}`}
							onClick={(e) => {
								e.stopPropagation();
								setExpandedDevice(expandedDevice === 'input' ? null : 'input');
							}}
						>
							<div className="flex flex-col flex-1 min-w-0 justify-start">
								<div className="text-theme-primary-active font-medium text-sm">
									{t('device.inputDevice', { defaultValue: 'Input device' })}
								</div>
								<div className="text-theme-primary text-xs truncate overflow-hidden whitespace-nowrap">{inputSubtitle}</div>
							</div>
							<MezonIcon icon={MzIcons20.mzChevronRight} className="shrink-0 text-[var(--mz-icon)]" />
						</div>

						{expandedDevice === 'input' && (
							<div
								ref={flyoutRef}
								className={`mz-glass-elevated mz-sfu-device-flyout z-50 rounded-xl bg-theme-contexify border border-color-primary overflow-hidden min-w-[260px] max-w-[320px] max-h-[320px] overflow-y-auto [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] p-1.5 absolute bottom-0 ${flyoutPlacementClass} max-md:static max-md:left-auto max-md:bottom-auto max-md:ml-0 max-md:mr-0 max-md:w-full max-md:max-h-[220px] max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:border-t max-md:border-color-primary max-md:shadow-none max-md:bg-theme-setting-nav`}
							>
								{inputDevices.length ? (
									inputDevices.map((device) => {
										const active = isDeviceSelected(device, selectedInputDeviceId);
										return (
											<button
												key={device.deviceId}
												type="button"
												className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors duration-150 bg-item-hover ${
													active
														? 'text-[var(--button-theme-primary,#5265ec)] bg-item-theme font-medium'
														: 'text-theme-primary'
												}`}
												onClick={(e) => {
													e.stopPropagation();
													onSelectInputDevice(device.deviceId);
													setExpandedDevice(null);
													setIsOpen(false);
												}}
											>
												{active ? (
													<MezonIcon
														icon={MzIcons20.mzCheck}
														className="shrink-0 text-[var(--button-theme-primary,#5265ec)]"
													/>
												) : (
													<span className="w-4 h-4 shrink-0" />
												)}
												<div className="flex flex-col flex-1 min-w-0">
													<span className="truncate overflow-hidden whitespace-nowrap">
														{device.label || systemDefaultLabel}
													</span>
													{device.deviceId === 'default' && !device.label?.trim() && (
														<span className="text-theme-primary text-xs">{systemDefaultLabel}</span>
													)}
												</div>
											</button>
										);
									})
								) : (
									<p className="px-3 py-2 text-xs text-theme-primary">
										{t('device.noInputDevices', { defaultValue: 'No input devices found' })}
									</p>
								)}
							</div>
						)}
					</div>

					{hasSetSinkId && (
						<div className="relative">
							<div
								className={`px-4 py-3 bg-item-hover cursor-pointer flex gap-3 justify-between items-center transition-colors duration-200 rounded-b-xl ${
									expandedDevice === 'output' ? 'bg-item-theme' : ''
								}`}
								onClick={(e) => {
									e.stopPropagation();
									setExpandedDevice(expandedDevice === 'output' ? null : 'output');
								}}
							>
								<div className="flex flex-col flex-1 min-w-0 justify-start">
									<div className="text-theme-primary-active font-medium text-sm">
										{t('device.outputDevice', { defaultValue: 'Output device' })}
									</div>
									<div className="text-theme-primary text-xs truncate overflow-hidden whitespace-nowrap">{outputSubtitle}</div>
								</div>
								<MezonIcon icon={MzIcons20.mzChevronRight} className="shrink-0 text-[var(--mz-icon)]" />
							</div>

							{expandedDevice === 'output' && (
								<div
									ref={flyoutRef}
									className={`mz-glass-elevated mz-sfu-device-flyout z-50 rounded-xl bg-theme-contexify border border-color-primary overflow-hidden min-w-[260px] max-w-[320px] max-h-[320px] overflow-y-auto [box-shadow:var(--mz-shadow-card,0_8px_24px_rgba(0,0,0,0.28))] p-1.5 absolute bottom-0 ${flyoutPlacementClass} max-md:static max-md:left-auto max-md:bottom-auto max-md:ml-0 max-md:mr-0 max-md:w-full max-md:max-h-[220px] max-md:rounded-none max-md:border-x-0 max-md:border-b-0 max-md:border-t max-md:border-color-primary max-md:shadow-none max-md:bg-theme-setting-nav`}
								>
									{outputDevices.length ? (
										outputDevices.map((device) => {
											const active = isDeviceSelected(device, selectedOutputDeviceId);
											return (
												<button
													key={device.deviceId}
													type="button"
													className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors duration-150 bg-item-hover ${
														active
															? 'text-[var(--button-theme-primary,#5265ec)] bg-item-theme font-medium'
															: 'text-theme-primary'
													}`}
													onClick={(e) => {
														e.stopPropagation();
														onSelectOutputDevice?.(device.deviceId);
														setExpandedDevice(null);
														setIsOpen(false);
													}}
												>
													{active ? (
														<MezonIcon
															icon={MzIcons20.mzCheck}
															className="shrink-0 text-[var(--button-theme-primary,#5265ec)]"
														/>
													) : (
														<span className="w-4 h-4 shrink-0" />
													)}
													<div className="flex flex-col flex-1 min-w-0">
														<span className="truncate overflow-hidden whitespace-nowrap">
															{device.label || systemDefaultLabel}
														</span>
														{device.deviceId === 'default' && !device.label?.trim() && (
															<span className="text-theme-primary text-xs">{systemDefaultLabel}</span>
														)}
													</div>
												</button>
											);
										})
									) : (
										<p className="px-3 py-2 text-xs text-theme-primary">
											{t('device.noOutputDevices', { defaultValue: 'No output devices found' })}
										</p>
									)}
								</div>
							)}
						</div>
					)}
				</div>
			)}
		</div>
	);
};
