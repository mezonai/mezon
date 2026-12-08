import { HighlightMatchBold, MezonIcon, MzIcons16 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { memo } from 'react';

type SelectItemProps = {
	search?: string;
	title?: string;
	content?: string;
	onClick?: () => void;
	isFocused?: boolean;
};

const SelectItemUser = ({ title, content, onClick, isFocused, search }: SelectItemProps) => {
	return (
		<button
			type="button"
			onClick={onClick}
			className={`mz-hover group/search-user flex flex-row justify-between items-center gap-2 w-full text-left cursor-pointer rounded-lg relative py-2 px-2.5 transition-colors bg-item-hover ${
				isFocused ? 'bg-[var(--mz-hover,var(--bg-item-hover))] text-theme-primary-active' : 'text-theme-primary'
			}`}
			data-e2e={generateE2eId('chat.search_message.select.item')}
		>
			<div className="flex items-center gap-2 min-w-0 flex-1">
				{title && (
					<span className="px-1.5 py-0.5 rounded-md bg-theme-setting-nav border border-theme-primary text-[11px] font-semibold text-theme-muted shrink-0">
						{title.trim()}
					</span>
				)}
				<span className="text-sm text-theme-primary-active truncate">{HighlightMatchBold(content ?? '', search ?? '')}</span>
			</div>
			<span
				className={`text-[var(--mz-icon)] group-hover/search-user:text-[var(--mz-icon-selected)] shrink-0 transition-opacity duration-150 ${
					isFocused ? 'opacity-100' : 'opacity-0 group-hover/search-user:opacity-100'
				}`}
			>
				<MezonIcon icon={MzIcons16.mzPlus} />
			</span>
		</button>
	);
};

export default memo(SelectItemUser);
