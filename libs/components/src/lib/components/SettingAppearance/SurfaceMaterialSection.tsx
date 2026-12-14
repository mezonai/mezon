import type { GlassIntensityPreset, SurfaceMaterialSettings } from '@mezon/themes';
import { ThemeManager, getSurfaceMaterial, setSurfaceMaterial, subscribeSurfaceMaterial } from '@mezon/themes';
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
