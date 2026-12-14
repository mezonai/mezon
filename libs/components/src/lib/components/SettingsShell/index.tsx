import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { ReactNode, RefObject } from 'react';

export type SettingsShellProps = {
	contextTitle: string;
	contextIcon?: ReactNode;
	sectionTitle?: string;
	onClose: () => void;
	closeButtonE2eId?: string;
	sidebar: ReactNode;
	children: ReactNode;
	menuIsOpen: boolean;
	onToggleMenu: () => void;
	onCloseMenu: () => void;
	compact?: boolean;
	wideContent?: boolean;
	containerRef?: RefObject<HTMLDivElement>;
	stopMouseDownPropagation?: boolean;
	zIndexClassName?: string;
};

export const SettingsShell = ({
	contextTitle,
	contextIcon,
	sectionTitle,
	onClose,
	closeButtonE2eId,
	sidebar,
	children,
	menuIsOpen,
	onToggleMenu,
	onCloseMenu,
	compact = false,
	wideContent = false,
	containerRef,
	stopMouseDownPropagation = false,
	zIndexClassName = 'z-50'
}: SettingsShellProps) => {
	const frameWidthClass = compact ? 'max-w-[960px]' : 'max-w-[1160px]';
	const railWidthClass = compact ? 'w-[220px]' : 'w-[244px]';

	return (
		<div
			ref={containerRef}
			tabIndex={-1}
			onMouseDown={stopMouseDownPropagation ? (event) => event.stopPropagation() : undefined}
			className={`mz-glass-settings-shell fixed inset-0 ${zIndexClassName} flex flex-col bg-theme-setting-primary text-theme-primary outline-none`}
		>
			<header className="h-14 shrink-0 border-b-theme-primary bg-theme-setting-nav">
				<div className={`w-full ${frameWidthClass} mx-auto h-full px-4 sbm:px-6 flex items-center justify-between gap-4`}>
					<div className="flex items-center gap-2.5 min-w-0">
						<button
							type="button"
							onClick={onToggleMenu}
							aria-label="Toggle settings navigation"
							className="sbm:hidden h-8 w-8 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-theme-setting-primary text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] cursor-pointer shrink-0"
						>
							<MezonIcon icon={menuIsOpen ? MzIcons20.mzClose : MzIcons20.mzMenu} />
						</button>
						<div className="flex items-center gap-2 min-w-0">
							{contextIcon && <span className="shrink-0 flex items-center text-[var(--mz-icon)]">{contextIcon}</span>}
							<span className="text-sm font-semibold text-theme-primary-active truncate">{contextTitle}</span>
							{sectionTitle && (
								<>
									<MezonIcon icon={MzIcons16.mzChevronRight} className="text-theme-muted shrink-0" />
									<span className="text-sm font-medium text-theme-muted truncate">{sectionTitle}</span>
								</>
							)}
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close settings"
						data-e2e={closeButtonE2eId}
						className="inline-flex items-center gap-2 h-8 pl-2.5 pr-2 rounded-lg border border-theme-primary bg-theme-setting-primary bg-item-hover text-theme-primary-active text-xs font-medium cursor-pointer transition-colors shrink-0 group/close"
					>
						<kbd className="hidden sbm:inline-block font-mono text-[10px] font-semibold tracking-wider text-theme-muted">ESC</kbd>
						<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)] group-hover/close:text-[var(--mz-icon-selected)]" />
					</button>
				</div>
			</header>

			<div className="flex-1 min-h-0 overflow-hidden">
				<div className={`w-full ${frameWidthClass} mx-auto h-full flex relative`}>
					{menuIsOpen && <div className="fixed inset-0 top-14 bg-black/45 z-40 sbm:hidden" onClick={onCloseMenu} />}
					<aside
						className={`${
							menuIsOpen
								? 'flex fixed left-0 top-14 bottom-0 z-50 bg-theme-setting-nav shadow-xl sbm:static sbm:shadow-none sbm:bg-theme-setting-primary'
								: 'hidden sbm:flex'
						} ${railWidthClass} shrink-0 flex-col sbm:h-full border-r-theme-primary overflow-y-auto thread-scroll py-5 px-3`}
					>
						{sidebar}
					</aside>
					<main className="flex-1 min-w-0 h-full overflow-y-auto hide-scrollbar">
						<div
							className={`w-full ${wideContent ? 'max-w-none' : 'max-w-[860px]'} min-h-full flex flex-col px-4 sbm:px-8 py-6 sbm:py-7 pb-24`}
						>
							{children}
						</div>
					</main>
				</div>
			</div>
		</div>
	);
};

export type SettingsNavItemProps = {
	label: string;
	active?: boolean;
	danger?: boolean;
	disabled?: boolean;
	indented?: boolean;
	onClick?: () => void;
	trailing?: ReactNode;
	e2eId?: string;
};

export const SettingsNavItem = ({
	label,
	active = false,
	danger = false,
	disabled = false,
	indented = false,
	onClick,
	trailing,
	e2eId
}: SettingsNavItemProps) => {
	const stateClass = disabled
		? 'text-theme-disabled opacity-50 cursor-not-allowed'
		: danger
			? 'text-[var(--mz-danger-ink,var(--mz-danger,#fa6863))] hover:bg-[color-mix(in_srgb,var(--mz-danger,#fa6863)_12%,transparent)] cursor-pointer'
			: active
				? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_12%,transparent)] text-theme-primary-active font-semibold before:content-[""] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-[var(--mz-accent,var(--button-theme-primary))] cursor-pointer'
				: 'text-theme-primary bg-item-hover text-theme-primary-hover cursor-pointer';

	return (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			data-mz-active={active ? 'true' : undefined}
			data-e2e={e2eId}
			className={`relative w-full h-9 ${indented ? 'pl-6 pr-3' : 'px-3'} rounded-lg text-sm font-medium text-left flex items-center justify-between gap-2 transition-colors ${stateClass}`}
		>
			<span className="truncate flex-1">{label}</span>
			{trailing}
		</button>
	);
};

export const SettingsNavGroupLabel = ({ children, e2eId }: { children: ReactNode; e2eId?: string }) => (
	<p
		data-e2e={e2eId}
		className="select-none px-3 pt-3 pb-1.5 first:pt-0 text-[11px] font-semibold uppercase tracking-wider text-theme-muted truncate"
	>
		{children}
	</p>
);
