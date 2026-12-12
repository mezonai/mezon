import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';

type SelectItemProps = {
	title?: string;
	content?: string;
	onClick?: () => void;
	className?: string;
	isActive?: boolean;
};

const TRIGGER_ICON_MAP = {
	'>': MzIcons16.mzUser,
	'~': MzIcons16.mzMention,
	'&': MzIcons16.mzAttach
} as const;

const SelectItem = ({ title, content, onClick, className, isActive }: SelectItemProps) => {
	const triggerIcon = title && title in TRIGGER_ICON_MAP ? TRIGGER_ICON_MAP[title as keyof typeof TRIGGER_ICON_MAP] : null;
	const active = isActive || className === 'bg-item-theme';

	return (
		<button
			type="button"
			onClick={onClick}
			className={`mz-hover group/search-item flex flex-row justify-between items-center gap-2.5 w-full text-left cursor-pointer rounded-lg py-2 px-2.5 transition-colors bg-item-hover ${
				active ? 'bg-[var(--mz-hover,var(--bg-item-hover))] text-theme-primary-active' : 'text-theme-primary'
			} ${className ?? ''}`}
			data-e2e={generateE2eId('chat.search_message.button.select')}
		>
			<div className="flex items-center gap-2.5 min-w-0 flex-1">
				{triggerIcon ? (
					<span className="w-7 h-7 rounded-lg bg-theme-setting-nav border border-theme-primary flex items-center justify-center shrink-0 text-[var(--mz-icon)] group-hover/search-item:text-[var(--mz-icon-selected)] transition-colors">
						<MezonIcon icon={triggerIcon} />
					</span>
				) : title ? (
					<span className="px-1.5 py-0.5 rounded-md bg-theme-setting-nav border border-theme-primary text-[11px] font-semibold text-theme-muted shrink-0">
						{title.trim()}
					</span>
				) : null}
				<span className="text-sm font-medium text-theme-primary-active truncate">{content}</span>
			</div>
			<div className="flex items-center gap-1.5 shrink-0">
				{triggerIcon && (
					<kbd className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-md bg-theme-setting-nav border border-theme-primary font-mono text-xs font-bold text-theme-primary-active">
						{title}
					</kbd>
				)}
				<span
					className={`text-[var(--mz-icon)] group-hover/search-item:text-[var(--mz-icon-selected)] transition-opacity duration-150 ${
						active ? 'opacity-100' : 'opacity-0 group-hover/search-item:opacity-100'
					}`}
				>
					<MezonIcon icon={MzIcons16.mzPlus} />
				</span>
			</div>
		</button>
	);
};

export default SelectItem;
