import type { GlassIntensityPreset, SurfaceMaterialSettings } from '@mezon/themes';
import {
	DEFAULT_GLASS_TRANSPARENCY,
	getSurfaceMaterial,
	isSurfaceMaterialHighContrast,
	setSurfaceMaterial,
	subscribeSurfaceMaterial
} from '@mezon/themes';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { IS_SAFARI } from '@mezon/utils';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const areSettingsEqual = (a: SurfaceMaterialSettings, b: SurfaceMaterialSettings): boolean =>
	a.mode === b.mode && a.intensity === b.intensity && a.lensRefraction === b.lensRefraction && a.transparency === b.transparency;

const INTENSITY_OPTIONS: readonly { id: GlassIntensityPreset; labelKey: string }[] = [
	{ id: 'subtle', labelKey: 'surfaceMaterial.subtle' },
	{ id: 'balanced', labelKey: 'surfaceMaterial.balanced' },
	{ id: 'vivid', labelKey: 'surfaceMaterial.vivid' }
];

const SurfaceMaterialSection = () => {
	const { t } = useTranslation('common');
	const [settings, setSettings] = useState<SurfaceMaterialSettings>(() => getSurfaceMaterial());
	const [isHighContrast, setIsHighContrast] = useState<boolean>(() => isSurfaceMaterialHighContrast());

	const updateSettingsState = useCallback((next: SurfaceMaterialSettings) => {
		setSettings((prev) => (areSettingsEqual(prev, next) ? prev : next));
	}, []);

	useEffect(() => {
		return subscribeSurfaceMaterial(() => {
			updateSettingsState(getSurfaceMaterial());
			setIsHighContrast(isSurfaceMaterialHighContrast());
		});
	}, [updateSettingsState]);

	const isGlassEnabled = settings.mode === 'liquid-glass';
	const rangeStyle = { '--mz-range-pct': `${settings.transparency}%` } as CSSProperties;

	const handleToggleGlass = (checked: boolean) => {
		updateSettingsState(setSurfaceMaterial({ mode: checked ? 'liquid-glass' : 'standard' }));
	};

	const handleIntensityChange = (intensity: GlassIntensityPreset) => {
		updateSettingsState(setSurfaceMaterial({ intensity }));
	};

	const handleToggleRefraction = (checked: boolean) => {
		updateSettingsState(setSurfaceMaterial({ lensRefraction: checked }));
	};

	const handleTransparencyChange = (transparency: number) => {
		updateSettingsState(setSurfaceMaterial({ transparency }));
	};

	return (
		<div className="mz-surface-material-card relative mt-6 w-full min-w-0 max-w-full rounded-xl border-theme-primary bg-theme-setting-nav p-4 flex flex-col gap-3.5">
			<div className="flex items-center justify-between gap-4 min-w-0">
				<div className="flex flex-col min-w-0">
					<h2 className="text-base font-medium text-theme-primary-active mb-1 inline-flex items-center gap-1.5 min-w-0">
						<MezonIcon icon={MzIcons16.mzSparkles} className="text-[var(--button-theme-primary,#5265ec)] shrink-0" />
						<span className="break-words">{t('surfaceMaterial.title')}</span>
					</h2>
					<p className="text-sm text-theme-primary break-words">{t('surfaceMaterial.desc')}</p>
				</div>
				<div className="shrink-0">
					<label className="relative inline-flex items-center cursor-pointer">
						<input
							type="checkbox"
							data-testid="mz-surface-material-toggle"
							checked={isGlassEnabled}
							onChange={(e) => handleToggleGlass(e.target.checked)}
							className="sr-only peer"
						/>
						<div className="relative w-11 h-6 bg-[var(--bg-item-hover)] ring-1 ring-inset ring-[var(--border-primary)] rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-[var(--button-theme-primary,#5265ec)] peer-checked:ring-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--button-theme-primary,#5265ec)] peer-focus-visible:outline-offset-2 transition-colors"></div>
					</label>
				</div>
			</div>

			{isGlassEnabled && (
				<div className="pt-3.5 border-t-theme-primary flex flex-col gap-3.5 min-w-0">
					{isHighContrast && (
						<div
							data-testid="mz-glass-hc-notice"
							className="rounded-lg border-theme-primary bg-theme-hover px-3 py-2 text-xs text-theme-primary-active flex items-center gap-2 min-w-0"
						>
							<MezonIcon icon={MzIcons16.mzInfo} className="shrink-0 text-[var(--button-theme-primary,#5265ec)]" />
							<span className="break-words">{t('surfaceMaterial.highContrastNotice')}</span>
						</div>
					)}

					<div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
						<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.intensityLabel')}</span>
						<div
							className="mz-glass-segmented inline-flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 rounded-xl max-w-full min-w-0"
							role="group"
							aria-label={t('surfaceMaterial.intensityLabel')}
						>
							{INTENSITY_OPTIONS.map((opt) => {
								const active = settings.intensity === opt.id;
								return (
									<button
										key={opt.id}
										type="button"
										aria-pressed={active}
										data-mz-active={active ? 'true' : undefined}
										data-testid={`mz-glass-intensity-${opt.id}`}
										onClick={() => handleIntensityChange(opt.id)}
										className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-all whitespace-nowrap shrink-0"
										style={{
											background: active ? 'var(--bg-active-button)' : 'transparent',
											borderColor: active ? 'var(--button-theme-primary, #5265ec)' : 'transparent',
											color: active ? 'var(--text-secondary)' : 'var(--text-theme-primary)'
										}}
									>
										{t(opt.labelKey)}
									</button>
								);
							})}
						</div>
					</div>

					<div className="flex flex-col gap-2.5 min-w-0">
						<div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
							<div className="flex flex-col min-w-0">
								<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.transparencyLabel')}</span>
								<span className="text-xs text-theme-primary break-words">{t('surfaceMaterial.transparencyDesc')}</span>
							</div>
							<div className="flex items-center gap-2 shrink-0">
								<span
									data-testid="mz-glass-transparency-value"
									className="mz-glass-value-pill px-2.5 py-0.5 rounded-md border-theme-primary bg-theme-setting-primary text-xs font-semibold text-theme-primary-active tabular-nums"
								>
									{settings.transparency}%
								</span>
								<button
									type="button"
									data-testid="mz-glass-transparency-reset"
									disabled={settings.transparency === DEFAULT_GLASS_TRANSPARENCY}
									onClick={() => handleTransparencyChange(DEFAULT_GLASS_TRANSPARENCY)}
									className="px-2.5 py-1 rounded-md border-theme-primary bg-button-secondary bg-secondary-button-hover text-xs font-medium text-theme-primary-active cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
								>
									{t('surfaceMaterial.transparencyReset')}
								</button>
							</div>
						</div>
						<div className="flex items-center gap-3 min-w-0">
							<span className="text-[11px] font-medium text-theme-primary shrink-0">{t('surfaceMaterial.transparencyOpaque')}</span>
							<input
								type="range"
								min={0}
								max={100}
								step={5}
								value={settings.transparency}
								data-testid="mz-glass-transparency-slider"
								aria-label={t('surfaceMaterial.transparencyLabel')}
								onChange={(e) => handleTransparencyChange(Number(e.target.value))}
								style={rangeStyle}
								className="mz-glass-range flex-1 min-w-0 w-full cursor-pointer"
							/>
							<span className="text-[11px] font-medium text-theme-primary shrink-0">{t('surfaceMaterial.transparencyClear')}</span>
						</div>
						<div
							className="mz-glass-preview-stage relative rounded-xl border-theme-primary overflow-hidden p-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 min-w-0"
							style={{
								background:
									'radial-gradient(circle at 14% 22%, color-mix(in srgb, var(--button-theme-primary, #5265ec) 88%, transparent), transparent 50%), radial-gradient(circle at 48% 84%, rgba(56, 189, 248, 0.72), transparent 52%), radial-gradient(circle at 86% 24%, rgba(244, 114, 182, 0.74), transparent 52%), radial-gradient(circle at 72% 90%, rgba(167, 139, 250, 0.56), transparent 46%), linear-gradient(130deg, var(--theme-setting-primary, #2b2d31) 0%, var(--theme-setting-nav, #1e1f26) 100%)'
							}}
						>
							<div className="mz-glass-surface mz-glass-pill relative rounded-full px-3.5 py-1.5 text-xs font-semibold text-theme-primary-active shrink-0">
								Mezon
							</div>
							<div className="mz-glass-modal relative rounded-xl px-3 py-1.5 flex items-center gap-2 min-w-0 max-w-full">
								<span className="text-xs text-theme-primary-active truncate">{t('surfaceMaterial.title')}</span>
								<span className="btn-primary rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0 tabular-nums">
									{settings.transparency}%
								</span>
							</div>
						</div>
					</div>

					<div className="flex items-center justify-between gap-4 min-w-0">
						<div className="flex flex-col min-w-0">
							<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.refractionTitle')}</span>
							<span className="text-xs text-theme-primary break-words">
								{IS_SAFARI ? t('surfaceMaterial.refractionSafariDesc') : t('surfaceMaterial.refractionDesc')}
							</span>
						</div>
						<div className="shrink-0">
							<label className="relative inline-flex items-center cursor-pointer">
								<input
									type="checkbox"
									data-testid="mz-glass-refraction-toggle"
									disabled={IS_SAFARI}
									checked={!IS_SAFARI && settings.lensRefraction}
									onChange={(e) => handleToggleRefraction(e.target.checked)}
									className="sr-only peer"
								/>
								<div className="relative w-10 h-5 bg-[var(--bg-item-hover)] ring-1 ring-inset ring-[var(--border-primary)] rounded-full peer peer-disabled:opacity-50 peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-[var(--button-theme-primary,#5265ec)] peer-checked:ring-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--button-theme-primary,#5265ec)] peer-focus-visible:outline-offset-2 transition-colors"></div>
							</label>
						</div>
					</div>
				</div>
			)}
		</div>
	);
};

export default SurfaceMaterialSection;
