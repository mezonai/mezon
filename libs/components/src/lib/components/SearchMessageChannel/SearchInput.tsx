import { selectChannelById, selectClanRosterCapped, useAppDispatch, useAppSelector, usersClanActions } from '@mezon/store';
import { generateE2eId, isRealClanId, searchMentionsHashtag } from '@mezon/utils';
import type { ApiMentionUser } from 'mezon-js';
import { ChannelStreamMode } from 'mezon-js';
import type { Component } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MentionsInputProps } from 'react-mentions';
import { Mention as MentionComponent, MentionsInput as MentionsInputComponent } from 'react-mentions';
import { rankByMatch, serverRowsFor } from '../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import type { MentionData } from '../MessageBox/ReactionMentionInput/Mention';
import {
	appendRemoteMembers,
	hasLocalUserMentionMatch,
	mentionScopeChannelId,
	useRemoteMentionSearch
} from '../MessageBox/ReactionMentionInput/hooks/useRemoteMentionSearch';
import { UserMentionList } from '../UserMentionList';
import SelectGroup from './SelectGroup';
import SelectItemUser from './SelectItemUser';
import type { HasOption, SearchInputProps } from './types';

const MentionsInput = MentionsInputComponent as any;
const Mention = MentionComponent as any;
const MentionsInputStyle = {
	background: 'var(--bg-item-hover)',
	borderRadius: '4px',
	padding: '0 2px'
};

const HAS_OPTIONS: HasOption[] = [
	{ id: 'video', display: 'video' },
	{ id: 'link', display: 'link' },
	{ id: 'image', display: 'image' }
];

const SearchInput = ({
	channelId,
	mode,
	currentClanId,
	valueInputSearch,
	valueDisplay,
	appearanceTheme,
	lightMentionsInputStyle,
	darkMentionsInputStyle,
	searchRef,
	onInputClick,
	onKeyDown,
	onChange,
	setIsShowSearchOptions
}: SearchInputProps) => {
	const { t } = useTranslation('searchMessageChannel');
	const mentionPrefixFrom = t('mentionPrefixes.from');
	const mentionPrefixMentions = t('mentionPrefixes.mentions');
	const mentionPrefixHas = t('mentionPrefixes.has');
	const userListData = UserMentionList({
		channelID: channelId,
		channelMode: mode
	});
	const channel = useAppSelector((state) => selectChannelById(state, channelId));
	const dispatch = useAppDispatch();
	const rosterCapped = useAppSelector((state) => selectClanRosterCapped(state, currentClanId ?? ''));
	const { searchMembers, getRemoteMember, cancelSearch, lateAnswers } = useRemoteMentionSearch({
		clanId: currentClanId ?? '',
		channelId: mentionScopeChannelId(channel),
		enabled: mode === ChannelStreamMode.STREAM_MODE_CHANNEL && rosterCapped
	});
	const foundRef = useRef<ApiMentionUser[]>([]);
	const askServerRef = useRef<(() => void) | null>(null);
	const pickerRef = useRef<Component<MentionsInputProps, { suggestions?: object; focusIndex?: number }> & { _queryId?: number }>(null);

	useEffect(() => {
		foundRef.current = [];
		askServerRef.current = null;
	}, [searchMembers]);

	useEffect(() => {
		if (!valueInputSearch) askServerRef.current = null;
	}, [valueInputSearch]);

	useEffect(() => {
		askServerRef.current?.();
	}, [lateAnswers]);

	const [valueHighlight, setValueHighlight] = useState<string>('');
	const [activeTrigger, setActiveTrigger] = useState<string>('');

	const triggerGroupNames: Record<string, string> = useMemo(
		() => ({
			'>': t('fromUser'),
			'~': t('mentionsUser'),
			'&': t('hasContent')
		}),
		[t]
	);

	const searchUsers = useCallback(
		(search: string, callback: (users: MentionData[]) => void) => {
			const localUsers = searchMentionsHashtag(search, userListData) as MentionData[];
			if (!search.trim() || hasLocalUserMentionMatch(localUsers)) {
				cancelSearch();
				askServerRef.current = null;
				callback(localUsers);
				return;
			}
			const withFound = (found: ApiMentionUser[]) => {
				const users = appendRemoteMembers(localUsers, found);
				return users.length === localUsers.length
					? localUsers
					: rankByMatch(users, search, (user) => [user.display, user.username as string | undefined]);
			};
			let shownUsers = withFound(serverRowsFor({ needle: '', users: foundRef.current }, search));
			callback(shownUsers);
			const pickerQuery = pickerRef.current?._queryId;
			const askServer = async () => {
				const found = await searchMembers(search);
				if (!found.length || askServerRef.current !== askServer || pickerRef.current?._queryId !== pickerQuery) return;
				foundRef.current = found;
				const { suggestions = {}, focusIndex = 0 } = pickerRef.current?.state ?? {};
				const focusedId = Object.keys(suggestions).length ? shownUsers[focusIndex]?.id : undefined;
				shownUsers = withFound(found);
				callback(shownUsers);
				pickerRef.current?.setState({
					focusIndex: Math.max(
						shownUsers.findIndex((user) => user.id === focusedId),
						0
					)
				});
			};
			askServerRef.current = askServer;
			askServer();
		},
		[userListData, cancelSearch, searchMembers]
	);

	const handleAddUserFilter = useCallback(
		(userId: string) => {
			if (mode !== ChannelStreamMode.STREAM_MODE_CHANNEL || !currentClanId || !isRealClanId(currentClanId)) return;
			const remoteUser = getRemoteMember(userId);
			if (!remoteUser) return;
			dispatch(usersClanActions.upsertMentionUsers({ clanId: currentClanId, users: [remoteUser] }));
		},
		[mode, currentClanId, getRemoteMember, dispatch]
	);

	const handleKeyDown: typeof onKeyDown = (event) => {
		if (event.key === 'Enter') askServerRef.current = null;
		onKeyDown(event);
	};

	const handleSearchUserMentionFrom = useCallback(
		(search: string, callback: any) => {
			setActiveTrigger('>');
			setValueHighlight(search);
			searchUsers(search, callback);
		},
		[searchUsers]
	);

	const handleSearchUserMentionMentions = useCallback(
		(search: string, callback: any) => {
			setActiveTrigger('~');
			setValueHighlight(search);
			searchUsers(search, callback);
		},
		[searchUsers]
	);

	const handleSearchHasOptions = useCallback((search: string, callback: any) => {
		setActiveTrigger('&');
		setValueHighlight(search);
		const filtered = HAS_OPTIONS.filter((opt) => opt.display.toLowerCase().includes(search.toLowerCase()));
		callback(filtered.length > 0 ? filtered : HAS_OPTIONS);
	}, []);

	const renderSuggestionsContainer = useCallback(
		(children: any) => (
			<div
				className={`mz-glass-elevated absolute right-0 top-11 pb-3 bg-theme-setting-primary ${valueInputSearch ? 'pt-0' : 'pt-3'} rounded-xl z-[9999] w-widthModalSearch max-w-[calc(100vw-24px)] min-h-heightModalSearch shadow`}
			>
				{valueInputSearch && (
					<div className="first:mt-0 mt-3 p-3 rounded-t border-b last:border-b-0 last:bottom-b-0">
						<div className="flex items-center justify-between">
							<div className="flex flex-row items-center flex-1 overflow-x-hidden">
								<h3 className="text-xs font-medium  uppercase mr-1 flex-shrink-0">{t('searchFor')}</h3>
								<p className="text-sm font-semibold w-full mr-[10px] whitespace-normal text-ellipsis overflow-x-hidden">
									{valueDisplay}
								</p>
							</div>
							<button className="px-1 h-5 w-10 text-xs  font-semibold rounded bg-borderDividerLight ">{t('enter')}</button>
						</div>
					</div>
				)}
				<SelectGroup groupName={triggerGroupNames[activeTrigger] || t('fromUser')}>{children}</SelectGroup>
			</div>
		),
		[valueInputSearch, valueDisplay, activeTrigger, triggerGroupNames, t]
	);

	return (
		<MentionsInput
			ref={pickerRef}
			inputRef={searchRef as any}
			placeholder={t('searchPlaceholder')}
			value={valueInputSearch ?? ''}
			style={{
				...(appearanceTheme === 'light' ? lightMentionsInputStyle : darkMentionsInputStyle),
				suggestions: {
					...(appearanceTheme === 'light' ? lightMentionsInputStyle.suggestions : darkMentionsInputStyle.suggestions),
					width: '100%',
					left: '0px'
				}
			}}
			onChange={onChange}
			className="w-full mr-[10px] bg-transparent text-theme-primary rounded-md focus-visible:!border-0 focus-visible:!outline-none focus-visible:[&>*]:!outline-none"
			allowSpaceInQuery={true}
			singleLine={true}
			onClick={onInputClick}
			onKeyDown={handleKeyDown}
			customSuggestionsContainer={renderSuggestionsContainer as any}
			data-e2e={generateE2eId('chat.search_message.input.select')}
		>
			{/* From user filter: > */}
			<Mention
				markup=">[__display__](__id__)"
				appendSpaceOnAdd={true}
				data={handleSearchUserMentionFrom}
				onAdd={handleAddUserFilter}
				trigger=">"
				displayTransform={(id: string, display: string) => `${mentionPrefixFrom}${display}`}
				renderSuggestion={(suggestion: any, search: any, highlightedDisplay: any, index: any, focused: any) => (
					<SelectItemUser
						search={valueHighlight}
						isFocused={focused}
						title={t('prefixes.from')}
						content={t(suggestion.display) || suggestion.display}
						onClick={() => setIsShowSearchOptions('')}
					/>
				)}
				style={MentionsInputStyle}
			/>

			<Mention
				markup="~[__display__](__id__)"
				appendSpaceOnAdd={true}
				data={handleSearchUserMentionMentions}
				onAdd={handleAddUserFilter}
				trigger="~"
				displayTransform={(id: string, display: string) => `${mentionPrefixMentions}${display}`}
				renderSuggestion={(suggestion: any, search: any, highlightedDisplay: any, index: any, focused: any) => (
					<SelectItemUser
						search={valueHighlight}
						isFocused={focused}
						title={t('prefixes.mentions')}
						content={t(suggestion.display) || suggestion.display}
						onClick={() => setIsShowSearchOptions('')}
					/>
				)}
				style={MentionsInputStyle}
			/>

			<Mention
				markup="&[__display__](__id__)"
				appendSpaceOnAdd={true}
				data={handleSearchHasOptions}
				trigger="&"
				displayTransform={(id: string, display: string) => `${mentionPrefixHas}${display}`}
				renderSuggestion={(suggestion: any, search: any, highlightedDisplay: any, index: any, focused: any) => (
					<SelectItemUser
						search={search}
						isFocused={focused}
						title={t('prefixes.has')}
						content={t(`hasOptions.${suggestion.display}`) || suggestion.display}
						key={suggestion.id}
					/>
				)}
				style={MentionsInputStyle}
			/>
		</MentionsInput>
	);
};

export default memo(SearchInput);
