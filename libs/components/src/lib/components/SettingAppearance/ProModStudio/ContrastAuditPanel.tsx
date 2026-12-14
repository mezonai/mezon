import type { DerivedThemeResult } from '@mezon/themes';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

interface ContrastAuditPanelProps {
	derived: DerivedThemeResult;
	onAutoFix: () => void;
}

const ContrastAuditPanel = ({ derived, onAutoFix }: ContrastAuditPanelProps) => {
	const { t } = useTranslation('common');
	const { report, warnings, adjustments } = derived;

	return (
		<div className="flex flex-col gap-2.5" data-testid="wcag-contrast-panel">
			<div className="flex items-center justify-between gap-2 flex-wrap">
				<div className="flex items-center gap-1.5 text-xs font-bold text-[var(--mz-t1,var(--text-theme-message))]">
					<MezonIcon
						icon={report.failCount === 0 ? MzIcons16.mzCheckCircle : MzIcons16.mzWarning}
						className={report.failCount === 0 ? 'text-[var(--mz-online,#58cd78)]' : 'text-[var(--mz-danger,#fa6863)]'}
					/>
					<span>
						{report.failCount === 0
							? t('themeStudio.wcagPassHeadline', {
									pass: report.passCount,
									total: report.total,
									status: report.status,
									min: report.minTextRatio
								})
							: t('themeStudio.wcagFailHeadline', {
									fail: report.failCount,
									total: report.total,
									reason: report.hardBlocked ? t('themeStudio.wcagHardBlocked') : t('themeStudio.wcagWarning')
								})}
					</span>
				</div>
				{report.failCount > 0 && (
					<button
						type="button"
						onClick={onAutoFix}
						className="px-3 py-1 rounded-md text-xs font-bold cursor-pointer"
						style={{
							background: 'var(--mz-accent, var(--button-theme-primary))',
							color: 'var(--mz-on-accent, #ffffff)'
						}}
					>
						{t('themeStudio.autoFixBtn')}
					</button>
				)}
			</div>

			{warnings.length > 0 && (
				<div
					className="p-2 rounded-lg text-xs leading-relaxed border"
					style={{
						background: 'color-mix(in srgb, var(--mz-idle, #f1bf4e) 18%, var(--mz-chat, var(--bg-secondary)))',
						borderColor: 'var(--mz-idle, #f1bf4e)',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					{warnings.join(' ')}
				</div>
			)}

			{adjustments.length > 0 && (
				<div
					className="p-2 rounded-lg text-xs leading-relaxed"
					style={{
						background: 'var(--mz-hover, var(--bg-hover))',
						color: 'var(--mz-t2, var(--text-theme-primary))'
					}}
				>
					<strong>{t('themeStudio.oklchNotesLabel')}</strong> {adjustments.join(' · ')}
				</div>
			)}

			<div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
				{report.checks.map((c) => {
					const label = t(`themeStudio.checks.${c.labelKey}`, { defaultValue: c.labelKey });
					return (
						<div
							key={c.id}
							className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs"
							style={{
								background: 'var(--mz-chat, var(--theme-setting-primary))',
								borderColor: 'var(--mz-line, var(--border-primary))'
							}}
						>
							<div className="flex items-center gap-2 min-w-0">
								<span
									className="w-[22px] h-[22px] rounded flex items-center justify-center font-bold text-[11px] shrink-0 border"
									style={{
										color: c.fg,
										background: c.bg,
										borderColor: 'var(--mz-line, var(--border-primary))'
									}}
								>
									Aa
								</span>
								<span className="truncate text-[var(--mz-t1,var(--text-theme-message))]" title={label}>
									{label}
								</span>
							</div>
							<span
								className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap border"
								style={{
									background: c.pass
										? 'color-mix(in srgb, var(--mz-online, #58cd78) 16%, transparent)'
										: 'color-mix(in srgb, var(--mz-danger, #fa6863) 16%, transparent)',
									borderColor: c.pass ? 'var(--mz-online, #58cd78)' : 'var(--mz-danger, #fa6863)',
									color: 'var(--mz-t1, var(--text-theme-message))'
								}}
							>
								{c.ratio}:1 {c.pass ? c.grade : 'LOW'}
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
};

export default ContrastAuditPanel;
