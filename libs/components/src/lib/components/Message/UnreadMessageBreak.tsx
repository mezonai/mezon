import { useTranslation } from 'react-i18next';

export default function UnreadMessageBreak() {
	const { t } = useTranslation('common');

	return (
		<div className="flex items-center gap-2">
			<div className="flex-1 h-[1px] bg-[var(--mz-danger-solid,#da373c)]"></div>
			<div className="flex items-center">
				<div className="w-0 h-0 border-t-[6px] border-t-transparent border-r-[4px] border-r-[var(--mz-danger-solid,#da373c)] border-b-[6px] border-b-transparent"></div>
				<span className="py-[2px] text-[8px] font-semibold text-[var(--mz-on-danger-solid,#ffffff)] uppercase bg-[var(--mz-danger-solid,#da373c)] px-[4px] rounded whitespace-nowrap">
					{t('newMessage')}
				</span>
			</div>
		</div>
	);
}
