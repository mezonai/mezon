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
				className={`transition-all duration-300 ${
					expanded ? 'w-64 xl:w-80' : 'w-32 xl:w-40'
				} max-w-full h-8 pl-2 pr-2 py-3 bg-theme-surface border-theme-primary text-theme-primary rounded-lg items-center inline-flex focus-within:outline focus-within:outline-[length:var(--mz-focus-w,2px)] focus-within:outline-[color:var(--mz-orbit,#f355ff)] focus-within:outline-offset-2`}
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
			<div className="w-6 h-6 flex flex-row items-center pl-1 absolute right-1 bg-transparent top-1/2 transform -translate-y-1/2">
				<button
					type="button"
					onClick={onInputClick}
					aria-label={t('searchPlaceholder', { defaultValue: 'Search' })}
					tabIndex={valueInputSearch ? -1 : 0}
					aria-hidden={Boolean(valueInputSearch)}
					className={`${valueInputSearch ? 'z-0 opacity-0 rotate-0 pointer-events-none' : 'z-10 opacity-100 rotate-90'} w-4 h-4 absolute transition-transform`}
				>
					<MezonIcon icon={MzIcons16.mzSearch} className="text-[var(--mz-icon)]" />
				</button>
				<button
					type="button"
					onClick={onClose}
					aria-label={t('clearSearch', { defaultValue: 'Clear search' })}
					tabIndex={valueInputSearch ? 0 : -1}
					aria-hidden={!valueInputSearch}
					className={`${valueInputSearch ? 'z-10 opacity-100 rotate-90' : 'z-0 opacity-0 rotate-0 pointer-events-none'} w-4 h-4 absolute transition-transform`}
				>
					<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)]" />
				</button>
			</div>
		</>
	);
};

export default memo(SearchBar);
