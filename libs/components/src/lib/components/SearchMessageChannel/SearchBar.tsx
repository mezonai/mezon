import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import SearchInput from './SearchInput';
import type { SearchBarProps } from './types';

const SearchBar = ({
	expanded,
	valueInputSearch,
	valueDisplay,
	channelId,
	mode,
	currentClanId,
	searchedRequest,
	appearanceTheme,
	lightMentionsInputStyle,
	darkMentionsInputStyle,
	searchRef,
	onInputClick,
	onKeyDown,
	onChange,
	onClose,
	setIsShowSearchOptions
}: SearchBarProps) => {
	const { t } = useTranslation('searchMessageChannel');

	return (
		<>
			<div
				className={`transition-all duration-200 ${
					expanded ? 'w-64 xl:w-80' : 'w-32 xl:w-40'
				} max-w-full h-8 pl-2.5 pr-7 mz-search-bar bg-theme-input border border-theme-primary text-theme-primary rounded-lg items-center inline-flex focus-within:border-[var(--mz-accent,var(--mz-orbit))] focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--mz-accent,var(--mz-orbit))_22%,transparent)]`}
			>
				<SearchInput
					channelId={channelId}
					mode={mode}
					currentClanId={currentClanId}
					valueInputSearch={valueInputSearch}
					valueDisplay={valueDisplay}
					searchedRequest={searchedRequest}
					appearanceTheme={appearanceTheme}
					lightMentionsInputStyle={lightMentionsInputStyle}
					darkMentionsInputStyle={darkMentionsInputStyle}
					searchRef={searchRef}
					onInputClick={onInputClick}
					onKeyDown={onKeyDown}
					onChange={onChange}
					setIsShowSearchOptions={setIsShowSearchOptions}
				/>
			</div>
			<div className="w-6 h-6 flex items-center justify-center absolute right-1.5 bg-transparent top-1/2 -translate-y-1/2">
				<button
					type="button"
					onClick={onInputClick}
					aria-label={t('searchPlaceholder', { defaultValue: 'Search' })}
					tabIndex={valueInputSearch ? -1 : 0}
					aria-hidden={Boolean(valueInputSearch)}
					className={`${valueInputSearch ? 'z-0 opacity-0 scale-75 pointer-events-none' : 'z-10 opacity-100 scale-100'} w-5 h-5 flex items-center justify-center rounded text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] absolute transition-all duration-150 cursor-pointer`}
				>
					<MezonIcon icon={MzIcons16.mzSearch} />
				</button>
				<button
					type="button"
					onClick={onClose}
					aria-label={t('clearSearch', { defaultValue: 'Clear search' })}
					tabIndex={valueInputSearch ? 0 : -1}
					aria-hidden={!valueInputSearch}
					className={`${valueInputSearch ? 'z-10 opacity-100 scale-100' : 'z-0 opacity-0 scale-75 pointer-events-none'} w-5 h-5 flex items-center justify-center rounded text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] absolute transition-all duration-150 cursor-pointer`}
				>
					<MezonIcon icon={MzIcons16.mzClose} />
				</button>
			</div>
		</>
	);
};

export default memo(SearchBar);
