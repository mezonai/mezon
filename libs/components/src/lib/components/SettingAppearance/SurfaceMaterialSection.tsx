import type { GlassIntensityPreset, SurfaceMaterialSettings } from '@mezon/themes';
import { DEFAULT_GLASS_TRANSPARENCY, ThemeManager, getSurfaceMaterial, setSurfaceMaterial, subscribeSurfaceMaterial } from '@mezon/themes';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { IS_SAFARI } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const INTENSITY_OPTIONS: readonly { id: GlassIntensityPreset; labelKey: string }[] = [
	{ id: 'subtle', labelKey: 'surfaceMaterial.subtle' },
	{ id: 'balanced', labelKey: 'surfaceMaterial.balanced' },
	{ id: 'vivid', labelKey: 'surfaceMaterial.vivid' }
];

const SurfaceMaterialSection = () => {
	const { t } = useTranslation('common');
	const [settings, setSettings] = useState<SurfaceMaterialSettings>(() => getSurfaceMaterial());
	const [isHighContrast, setIsHighContrast] = useState<boolean>(() => Boolean(ThemeManager.getActiveSurfaceContext().isHighContrast));

	useEffect(() => {
		const unsubMaterial = subscribeSurfaceMaterial(() => {
			setSettings(getSurfaceMaterial());
		});
		const unsubTheme = ThemeManager.subscribe(() => {
			setIsHighContrast(Boolean(ThemeManager.getActiveSurfaceContext().isHighContrast));
		});
		return () => {
			unsubMaterial();
			unsubTheme();
		};
	}, []);

	const isGlassEnabled = settings.mode === 'liquid-glass';

	const handleToggleGlass = (checked: boolean) => {
		setSettings(setSurfaceMaterial({ mode: checked ? 'liquid-glass' : 'standard' }));
	};

	const handleIntensityChange = (intensity: GlassIntensityPreset) => {
		setSettings(setSurfaceMaterial({ intensity }));
	};

	const handleToggleRefraction = (checked: boolean) => {
		setSettings(setSurfaceMaterial({ lensRefraction: checked }));
	};

	const handleTransparencyChange = (transparency: number) => {
		setSettings(setSurfaceMaterial({ transparency }));
	};

	return (
		<div
			className="rounded-xl border p-4 flex flex-col gap-3"
			style={{
				background: 'var(--mz-raised, var(--bg-modal-theme))',
				borderColor: 'var(--mz-line, var(--border-primary))'
			}}
		>
			<div className="flex items-center justify-between gap-4">
				<div className="flex flex-col min-w-0">
					<h2 className="text-base font-medium text-theme-primary-active mb-1 inline-flex items-center gap-1.5">
						<MezonIcon icon={MzIcons16.mzSparkles} className="text-[var(--mz-accent-ink,var(--mz-accent))] shrink-0" />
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
						<div className="w-11 h-6 bg-[var(--mz-hover-strong,var(--bg-item-hover))] border border-[var(--mz-line,var(--border-primary))] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--mz-t1,#ffffff)] peer-checked:after:bg-[var(--mz-on-accent,#ffffff)] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--mz-accent,var(--button-theme-primary))] peer-checked:border-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--mz-orbit,#f355ff)] peer-focus-visible:outline-offset-2"></div>
					</label>
				</div>
			</div>

			{isGlassEnabled && (
				<div
					className="pt-3 border-t flex flex-col gap-3"
					style={{ borderColor: 'var(--mz-line, var(--border-primary))' }}
				>
					{isHighContrast && (
						<div
							data-testid="mz-glass-hc-notice"
							className="rounded-lg border px-3 py-2 text-xs flex items-center gap-2"
							style={{
								background: 'var(--mz-hover, var(--bg-hover))',
								borderColor: 'var(--mz-line, var(--border-primary))',
								color: 'var(--mz-t1, var(--text-theme-message))'
							}}
						>
							<MezonIcon icon={MzIcons16.mzInfo} className="shrink-0 text-[var(--mz-accent-ink,var(--mz-accent))]" />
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
										data-testid={`mz-glass-intensity-${opt.id}`}
										onClick={() => handleIntensityChange(opt.id)}
										className="px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors"
										style={{
											background: active ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
											borderColor: active ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
											color: active ? 'var(--mz-t1, var(--text-theme-message))' : 'var(--mz-t2, var(--text-theme-primary))'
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
									className="px-2 py-0.5 rounded-md border border-theme-primary bg-theme-setting-nav text-xs font-semibold text-theme-primary-active tabular-nums"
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
							<span className="text-[11px] font-medium text-theme-muted shrink-0">{t('surfaceMaterial.transparencyOpaque')}</span>
							<input
								type="range"
								min={0}
								max={100}
								step={5}
								value={settings.transparency}
								data-testid="mz-glass-transparency-slider"
								aria-label={t('surfaceMaterial.transparencyLabel')}
								onChange={(e) => handleTransparencyChange(Number(e.target.value))}
								className="flex-1 h-2 rounded-full accent-[var(--mz-accent,var(--button-theme-primary))] cursor-pointer"
							/>
							<span className="text-[11px] font-medium text-theme-muted shrink-0">{t('surfaceMaterial.transparencyClear')}</span>
						</div>
						<div
							className="relative rounded-xl border border-theme-primary overflow-hidden p-3 flex items-center justify-between gap-3"
							style={{
								background:
									'radial-gradient(circle at 18% 25%, color-mix(in srgb, var(--mz-accent, #5265ec) 68%, transparent), transparent 52%), radial-gradient(circle at 82% 72%, color-mix(in srgb, var(--mz-orbit, #f355ff) 62%, transparent), transparent 55%), linear-gradient(120deg, var(--mz-chat, #1e1f26) 0%, var(--mz-side, #14151b) 100%)'
							}}
						>
							<div className="mz-glass-surface rounded-lg px-3 py-1.5 text-xs font-medium text-theme-primary-active shrink-0">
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
								<div className="w-10 h-5 bg-[var(--mz-hover-strong,var(--bg-item-hover))] border border-[var(--mz-line,var(--border-primary))] rounded-full peer peer-disabled:opacity-50 peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--mz-t1,#ffffff)] peer-checked:after:bg-[var(--mz-on-accent,#ffffff)] after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--mz-accent,var(--button-theme-primary))] peer-checked:border-transparent"></div>
							</label>
						</div>
					</div>
				</div>
			)}
		</div>
	);
};

export default SurfaceMaterialSection;
