import { selectSearchedThreadLoadingStatus, selectThreadInputSearchByChannelId, threadsActions, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, SpinningIcon } from '@mezon/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useThrottledCallback } from 'use-debounce';

type SearchThreadProps = {
	channelId: string;
};
const SearchThread = ({ channelId }: SearchThreadProps) => {
	const { t } = useTranslation('channelMenu');
	const dispatch = useAppDispatch();
	const statusSearching = useSelector(selectSearchedThreadLoadingStatus);
	const isLoading = statusSearching === 'loading';
	const inputSearchValue = useSelector((state) => selectThreadInputSearchByChannelId(state, channelId ?? ''));

	const handleTypingDebounced = useThrottledCallback(
		useCallback(
			(value: string) => {
				dispatch(threadsActions.searchedThreads({ label: value, channelId: channelId ?? '' }));
			},
			[channelId, dispatch]
		),
		500
	);
	const handleChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			const value = event.target.value;
			dispatch(threadsActions.setThreadInputSearch({ channelId, value }));
			handleTypingDebounced(value);
		},
		[dispatch, channelId, handleTypingDebounced]
	);

	return (
		<div className="relative flex-1 max-w-[240px]">
			<div className="flex h-8 w-full items-center gap-1.5 rounded-lg border border-theme-primary bg-theme-input px-2.5 focus-within:border-[var(--border-focus,var(--mz-accent))] transition-colors">
				<input
					type="text"
					placeholder={t('menu.thread.searchThreads')}
					className="text-xs text-theme-primary-active placeholder:text-[var(--text-muted)] outline-none bg-transparent w-full min-w-0"
					onChange={handleChange}
					value={inputSearchValue}
				/>
				{isLoading ? (
					<SpinningIcon icon={MzIcons16.mzSpinner} className="shrink-0 text-[var(--mz-icon)]" />
				) : (
					<MezonIcon icon={MzIcons16.mzSearch} className="shrink-0 text-[var(--mz-icon)]" />
				)}
			</div>
		</div>
	);
};

export default SearchThread;
