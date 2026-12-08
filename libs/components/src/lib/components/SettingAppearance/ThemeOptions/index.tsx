import { useApp } from '@mezon/core';
import { selectTheme } from '@mezon/store';
import type { StandardThemeName } from '@mezon/themes';
import { QUY_DAO_PRESETS, deriveCustomTheme, useTheme } from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20, SpinningIcon } from '@mezon/ui';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

export interface ThemeOptionsProps {
	onSelectStandardTheme?: (themeName: StandardThemeName) => void;
	activeThemeOverride?: string;
}

const ThemeOptions = ({ onSelectStandardTheme, activeThemeOverride }: ThemeOptionsProps) => {
	const { t } = useTranslation('common');
	const reduxTheme = useSelector(selectTheme);
	const appearanceTheme = activeThemeOverride ?? reduxTheme;
	const { setAppearanceTheme } = useApp();
	const { isLoading, error } = useTheme();

	const presetCards = useMemo(() => {
		return QUY_DAO_PRESETS.map((preset) => {
			const derived = deriveCustomTheme(preset.spec);
			return {
				preset,
				railBg: derived.cssVars['--mz-rail-bg'],
				sideBg: derived.cssVars['--mz-side-bg'],
				chatBg: derived.cssVars['--mz-chat-bg'],
				accent: derived.tokens.accent
			};
		});
	}, []);

	const quyDaoCards = useMemo(() => presetCards.filter((c) => c.preset.group === 'quy-dao'), [presetCards]);
	const studioCards = useMemo(() => presetCards.filter((c) => c.preset.group === 'studio'), [presetCards]);

	const handleThemeSelect = (themeName: StandardThemeName) => {
		if (isLoading) return;
		if (onSelectStandardTheme) {
			onSelectStandardTheme(themeName);
		} else {
			setAppearanceTheme(themeName);
		}
	};

	const renderPresetCard = (item: (typeof presetCards)[number]) => {
		const { preset, railBg, sideBg, chatBg, accent } = item;
		const isSelected = appearanceTheme === preset.key;
		const displayName = t(`themeOptions.${preset.key}`, { defaultValue: preset.name });

		return (
			<button
				key={preset.key}
				type="button"
				aria-pressed={isSelected}
				data-testid={`mz-preset-${preset.key}`}
				onClick={() => handleThemeSelect(preset.key)}
				className="relative rounded-lg overflow-hidden text-left transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
				style={{
					borderWidth: '1.5px',
					borderStyle: 'solid',
					borderColor: isSelected ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
					boxShadow: isSelected ? '0 0 0 2px color-mix(in srgb, var(--mz-accent-ink, var(--mz-accent)) 32%, transparent)' : 'none',
					background: 'var(--mz-chat, var(--theme-setting-primary))'
				}}
			>
				<div className="h-9 grid relative" style={{ gridTemplateColumns: '14px 28px 1fr' }}>
					<div style={{ background: railBg }} />
					<div style={{ background: sideBg }} />
					<div style={{ background: chatBg }} />
					<span
						className={`absolute ${isSelected ? 'right-6' : 'right-1.5'} bottom-1.5 w-3.5 h-3.5 rounded-full border border-white/80`}
						style={{ background: accent }}
					/>
					{isSelected && (
						<span
							className="absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center"
							style={{
								background: 'var(--mz-accent, var(--button-theme-primary))',
								color: 'var(--mz-on-accent, #ffffff)'
							}}
						>
							<MezonIcon icon={MzIcons16.mzCheck} />
						</span>
					)}
				</div>
				<div className="px-2 py-1.5 flex flex-col gap-0.5 min-w-0" style={{ background: 'var(--mz-side, var(--theme-setting-nav))' }}>
					<span className="text-xs font-bold truncate leading-tight text-[var(--mz-t1,var(--text-theme-message))]" title={displayName}>
						{displayName}
					</span>
					<span className="text-[11px] leading-tight truncate text-[var(--mz-muted,var(--text-muted))]">{preset.tag}</span>
				</div>
			</button>
		);
	};

	return (
		<div className="flex flex-col gap-4" data-testid="theme-options-panel">
			{error && (
				<div
					className="p-3 rounded-lg border flex items-center gap-2 text-xs font-semibold"
					style={{
						background: 'color-mix(in srgb, var(--mz-danger, #fa6863) 12%, var(--mz-raised, var(--bg-modal-theme)))',
						borderColor: 'var(--mz-danger, #fa6863)',
						color: 'var(--mz-danger, #fa6863)'
					}}
				>
					<MezonIcon icon={MzIcons16.mzChannelWarning} />
					<span>{error}</span>
				</div>
			)}

			{isLoading && (
				<div
					className="p-3 rounded-lg border flex items-center gap-2 text-xs"
					style={{
						background: 'var(--mz-hover, var(--bg-hover))',
						borderColor: 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<SpinningIcon icon={MzIcons20.mzSpinner} />
					<span>{t('switchingTheme')}</span>
				</div>
			)}

			<section
				className="rounded-xl border p-3.5 flex flex-col gap-3"
				style={{
					background: 'var(--mz-raised, var(--bg-modal-theme))',
					borderColor: 'var(--mz-line, var(--border-primary))'
				}}
			>
				<div className="flex items-center justify-between gap-2 flex-wrap">
					<span className="text-xs font-bold uppercase tracking-wider text-[var(--mz-t2,var(--text-theme-primary))]">
						{t('themeStudio.quyDaoSection')}
					</span>
					<span className="text-[11.5px] text-[var(--mz-muted,var(--text-muted))]">{t('themeStudio.freeForAll')}</span>
				</div>
				<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{quyDaoCards.map(renderPresetCard)}</div>
			</section>

			<section
				className="rounded-xl border p-3.5 flex flex-col gap-3"
				style={{
					background: 'var(--mz-raised, var(--bg-modal-theme))',
					borderColor: 'var(--mz-line, var(--border-primary))'
				}}
			>
				<div className="flex items-center justify-between gap-2 flex-wrap">
					<span className="text-xs font-bold uppercase tracking-wider text-[var(--mz-t2,var(--text-theme-primary))]">
						{t('themeStudio.studioSection')}
					</span>
					<span className="text-[11.5px] text-[var(--mz-muted,var(--text-muted))]">{t('themeStudio.freeWcag')}</span>
				</div>
				<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{studioCards.map(renderPresetCard)}</div>
			</section>
		</div>
	);
};

export default ThemeOptions;
