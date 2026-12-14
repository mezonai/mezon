import { selectAllUserClans } from '@mezon/store';
import type { UsersClanEntity } from '@mezon/utils';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import SelectGroup from '../SelectGroup';
import SelectItem from '../SelectItem';
import { getSearchOptions } from '../constant';

type SearchMessageChannelModalProps = {
	valueDisplay?: string;
	valueInputSearch?: string;
	hasKeySearch?: boolean;
	isShowSearchOptions?: string;
	onClickSearchOptions: (value: string) => void;
	theme: string;
	isClanMode?: boolean;
};

const SearchMessageChannelModal = ({
	valueDisplay,
	valueInputSearch,
	hasKeySearch,
	isShowSearchOptions,
	onClickSearchOptions,
	theme,
	isClanMode = true
}: SearchMessageChannelModalProps) => {
	const { t } = useTranslation('searchMessageChannel');
	const translatedSearchOptions = getSearchOptions(t, isClanMode);
	const usersClan = useSelector(selectAllUserClans);

	const userClanSearch = useMemo(() => {
		return usersClan.length
			? usersClan
					.filter((item: UsersClanEntity) => {
						const name = item.user?.username ?? '';
						return name.indexOf(valueDisplay ?? '') > -1;
					})
					.slice(0, 3)
			: [];
	}, [usersClan, valueDisplay]);

	const [index, setIndex] = useState(0);
	const totalOptions = translatedSearchOptions.length;

	const handleKeyDown = (e: KeyboardEvent) => {
		if (e.key === 'ArrowDown') {
			setIndex((prevIndex) => (prevIndex + 1) % totalOptions);
			e.preventDefault();
		} else if (e.key === 'ArrowUp') {
			setIndex((prevIndex) => (prevIndex - 1 + totalOptions) % totalOptions);
			e.preventDefault();
		} else if (e.key === 'Enter') {
			const selectedItem = translatedSearchOptions[index];
			if (selectedItem) {
				onClickSearchOptions(selectedItem.title);
			}
			e.preventDefault();
		}
	};

	useEffect(() => {
		window.addEventListener('keydown', handleKeyDown as EventListener);
		return () => {
			window.removeEventListener('keydown', handleKeyDown as EventListener);
		};
	}, [index, totalOptions, onClickSearchOptions]);

	return (
		<div
			className="mz-glass-elevated bg-theme-setting-primary border border-theme-primary absolute right-0 top-[calc(100%+14px)] rounded-xl z-[9999] w-[min(360px,calc(100vw-24px))] overflow-hidden [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.28))] outline-none"
			tabIndex={0}
		>
			{valueDisplay && (
				<div className="px-3.5 py-2.5 bg-theme-setting-nav border-b border-theme-primary">
					<div className="flex items-center justify-between gap-2.5">
						<div className="flex flex-row items-center gap-1.5 flex-1 min-w-0">
							<h3 className="text-[11px] font-semibold uppercase tracking-wider text-theme-muted shrink-0">{t('searchFor')}</h3>
							<p className="text-sm font-semibold text-theme-primary-active truncate">{valueDisplay}</p>
						</div>
						<button
							type="button"
							className="px-2 h-6 text-[11px] font-semibold rounded-md bg-theme-setting-primary border border-theme-primary text-theme-muted shrink-0"
						>
							{t('enter')}
						</button>
					</div>
				</div>
			)}

			{!hasKeySearch && !isShowSearchOptions && (
				<SelectGroup groupName={t('searchOptions')} isSearch>
					{translatedSearchOptions.map((searchItem, idx) => (
						<SelectItem
							key={idx}
							onClick={() => onClickSearchOptions(searchItem.title ?? '')}
							title={searchItem.title}
							content={searchItem.content}
							isActive={index === idx}
						/>
					))}
				</SelectGroup>
			)}

			{!hasKeySearch && valueInputSearch && userClanSearch.length > 0 && (
				<SelectGroup groupName={t('fromUser')}>
					{userClanSearch.map((item) => (
						<SelectItem key={item.id} title={t('prefixes.from')} content={item.user?.username} />
					))}
				</SelectGroup>
			)}
		</div>
	);
};

export default SearchMessageChannelModal;
