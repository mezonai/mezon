import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useTranslation } from 'react-i18next';

const SearchCanvas = ({ setKeywordSearch }: { setKeywordSearch: React.Dispatch<React.SetStateAction<string>> }) => {
	const { t } = useTranslation('channelMenu');

	const hanldeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
		setKeywordSearch(event.target.value.trim());
	};
	return (
		<div className="relative flex-1 max-w-[240px]">
			<div className="flex h-8 w-full items-center gap-1.5 rounded-lg border border-theme-primary bg-theme-input px-2.5 focus-within:border-[var(--border-focus,var(--mz-accent))] transition-colors">
				<input
					type="text"
					placeholder={t('menu.thread.searchCanvas')}
					className="outline-none bg-transparent w-full min-w-0 text-xs text-theme-primary-active placeholder:text-[var(--text-muted)]"
					onChange={(event) => hanldeChange(event)}
				/>
				<MezonIcon icon={MzIcons16.mzSearch} className="shrink-0 text-[var(--mz-icon)]" />
			</div>
		</div>
	);
};

export default SearchCanvas;
