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
		<div className="mt-6 rounded-lg border border-theme-primary bg-theme-setting-nav p-4 flex flex-col gap-3">
			<div className="flex items-center justify-between gap-4">
				<div className="flex flex-col min-w-0">
					<h2 className="text-base font-medium text-theme-primary-active mb-1 inline-flex items-center gap-1.5">
						<MezonIcon icon={MzIcons16.mzSparkles} className="text-[var(--button-theme-primary,#5265ec)] shrink-0" />
						<span>{t('surfaceMaterial.title')}</span>
					</h2>
					<p className="text-sm text-theme-primary">{t('surfaceMaterial.desc')}</p>
				</div>
				<div className="ml-2 flex-shrink-0">
					<label className="relative inline-flex items-center cursor-pointer">
						<input
							type="checkbox"
							data-testid="mz-surface-material-toggle"
							checked={isGlassEnabled}
							onChange={(e) => handleToggleGlass(e.target.checked)}
							className="sr-only peer"
						/>
						<div className="w-11 h-6 bg-[var(--bg-item-hover)] border border-theme-primary rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--button-theme-primary,#5265ec)] peer-checked:border-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--button-theme-primary,#5265ec)] peer-focus-visible:outline-offset-2"></div>
					</label>
				</div>
			</div>

			{isGlassEnabled && (
				<div className="pt-3 border-t border-theme-primary flex flex-col gap-3">
					{isHighContrast && (
						<div
							data-testid="mz-glass-hc-notice"
							className="rounded-lg border border-theme-primary bg-theme-hover px-3 py-2 text-xs text-theme-primary-active flex items-center gap-2"
						>
							<MezonIcon icon={MzIcons16.mzInfo} className="shrink-0 text-[var(--button-theme-primary,#5265ec)]" />
							<span>{t('surfaceMaterial.highContrastNotice')}</span>
						</div>
					)}

					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.intensityLabel')}</span>
						<div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('surfaceMaterial.intensityLabel')}>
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
										className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors"
										style={{
											background: active ? 'var(--bg-active-button)' : 'var(--bg-hover)',
											borderColor: active ? 'var(--button-theme-primary, #5265ec)' : 'var(--border-primary)',
											color: active ? 'var(--text-secondary)' : 'var(--text-theme-primary)'
										}}
									>
										{t(opt.labelKey)}
									</button>
								);
							})}
						</div>
					</div>

					<div className="flex flex-col gap-2">
						<div className="flex items-center justify-between gap-2">
							<div className="flex flex-col min-w-0">
								<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.transparencyLabel')}</span>
								<span className="text-xs text-theme-primary">{t('surfaceMaterial.transparencyDesc')}</span>
							</div>
							<div className="flex items-center gap-2 shrink-0">
								<span
									data-testid="mz-glass-transparency-value"
									className="px-2 py-0.5 rounded-md border border-theme-primary bg-theme-setting-primary text-xs font-semibold text-theme-primary-active tabular-nums"
								>
									{settings.transparency}%
								</span>
								<button
									type="button"
									data-testid="mz-glass-transparency-reset"
									disabled={settings.transparency === DEFAULT_GLASS_TRANSPARENCY}
									onClick={() => handleTransparencyChange(DEFAULT_GLASS_TRANSPARENCY)}
									className="px-2.5 py-1 rounded-md border border-theme-primary bg-button-secondary bg-secondary-button-hover text-xs font-medium text-theme-primary-active cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
								>
									{t('surfaceMaterial.transparencyReset')}
								</button>
							</div>
						</div>
						<div className="flex items-center gap-3">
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
								className="flex-1 h-2 rounded-full accent-[var(--button-theme-primary,#5265ec)] cursor-pointer"
							/>
							<span className="text-[11px] font-medium text-theme-primary shrink-0">{t('surfaceMaterial.transparencyClear')}</span>
						</div>
						<div
							className="relative rounded-xl border border-theme-primary overflow-hidden p-3 flex items-center justify-between gap-3"
							style={{
								background:
									'radial-gradient(circle at 18% 25%, color-mix(in srgb, var(--button-theme-primary, #5265ec) 68%, transparent), transparent 52%), radial-gradient(circle at 82% 72%, color-mix(in srgb, #f355ff 48%, transparent), transparent 55%), linear-gradient(120deg, var(--theme-setting-primary, #2b2d31) 0%, var(--theme-setting-nav, #1e1f26) 100%)'
							}}
						>
							<div className="mz-glass-surface relative rounded-lg px-3 py-1.5 text-xs font-medium text-theme-primary-active shrink-0">
								Mezon
							</div>
							<div className="mz-glass-modal rounded-lg px-3 py-1.5 flex items-center gap-2 min-w-0">
								<span className="text-xs text-theme-primary-active truncate">{t('surfaceMaterial.title')}</span>
								<span className="btn-primary rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0">
									{settings.transparency}%
								</span>
							</div>
						</div>
					</div>

					<div className="flex items-center justify-between gap-4">
						<div className="flex flex-col min-w-0">
							<span className="text-xs font-semibold text-theme-primary-active">{t('surfaceMaterial.refractionTitle')}</span>
							<span className="text-xs text-theme-primary">
								{IS_SAFARI ? t('surfaceMaterial.refractionSafariDesc') : t('surfaceMaterial.refractionDesc')}
							</span>
						</div>
						<div className="ml-2 flex-shrink-0">
							<label className="relative inline-flex items-center cursor-pointer">
								<input
									type="checkbox"
									data-testid="mz-glass-refraction-toggle"
									disabled={IS_SAFARI}
									checked={!IS_SAFARI && settings.lensRefraction}
									onChange={(e) => handleToggleRefraction(e.target.checked)}
									className="sr-only peer"
								/>
								<div className="w-10 h-5 bg-[var(--bg-item-hover)] border border-theme-primary rounded-full peer peer-disabled:opacity-50 peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--button-theme-primary,#5265ec)] peer-checked:border-transparent"></div>
							</label>
						</div>
					</div>
				</div>
			)}
		</div>
	);
};

export default SurfaceMaterialSection;
