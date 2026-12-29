import { selectAllUserClans } from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import type { UsersClanEntity } from '@mezon/utils';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { searchNeedle, serverRowsFor } from '../../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, useRemoteClanMembers } from '../../ChannelSetting/Component/useRemoteClanMembers';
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
	const searchQuery = isClanMode && !hasKeySearch && valueInputSearch ? (valueDisplay ?? '') : '';
	const localMatches = useMemo(() => {
		if (!searchQuery) return [];
		const needle = searchNeedle(searchQuery);
		if (!needle) return [];
		const named = usersClan.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return serverRowsFor({ needle: '', users: named }, needle);
	}, [usersClan, searchQuery]);
	const { users: remoteUsers } = useRemoteClanMembers(searchQuery, { hasLocalMatch: localMatches.length > 0 });

	const userClanSearch = useMemo(() => {
		if (localMatches.length > 0 || !remoteUsers.length) {
			return localMatches.slice(0, 3);
		}
		const merged: UsersClanEntity[] = [];
		const seenIds = new Set<string>();
		for (const remoteUser of remoteUsers) {
			if (remoteUser.id && !seenIds.has(remoteUser.id)) {
				seenIds.add(remoteUser.id);
				merged.push(clanUserFromMentionUser(remoteUser));
				if (merged.length >= 3) break;
			}
		}
		return merged;
	}, [localMatches, remoteUsers]);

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
		window.addEventListener(WINDOW_EVENTS.keyDown, handleKeyDown as EventListener);
		return () => {
			window.removeEventListener(WINDOW_EVENTS.keyDown, handleKeyDown as EventListener);
		};
	}, [index, totalOptions, onClickSearchOptions]);

	return (
		<div
			className={`mz-glass-elevated bg-theme-contexify absolute right-0 top-[calc(100%+14px)] max-[900px]:fixed max-[900px]:top-[calc(74px_+_var(--mz-audio-bar-h,0px))] max-[900px]:right-3 pb-3 border-r-b-l-theme-primary ${valueDisplay ? 'pt-0' : 'pt-3'} rounded-xl theme-base-color z-[9999] w-widthModalSearch max-w-[calc(100vw-24px)] shadow `}
			tabIndex={0}
		>
			{valueDisplay && (
				<div className="first:mt-0 mt-3 p-3 rounded-t border-theme-primary last:border-b-0 last:bottom-b-0">
					<div className="flex items-center justify-between">
						<div className="flex flex-row items-center flex-1 overflow-x-hidden">
							<h3 className="text-xs font-medium  uppercase mr-1 flex-shrink-0">{t('searchFor')}</h3>
							<p className="text-sm font-semibold  w-full mr-[10px] whitespace-normal text-ellipsis overflow-x-hidden">
								{valueDisplay}
							</p>
						</div>
						<button className="px-1 h-5 w-10 text-xs font-semibold rounded bg-borderDividerLight">{t('enter')}</button>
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
							className={`${index === idx ? '' : ''}`}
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
