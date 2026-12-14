import { generateE2eId, searchMentionsHashtag } from '@mezon/utils';
import { memo, useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mention as MentionComponent, MentionsInput as MentionsInputComponent } from 'react-mentions';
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
	valueInputSearch,
	valueDisplay,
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

	const handleSearchUserMentionFrom = useCallback(
		(search: string, callback: any) => {
			setActiveTrigger('>');
			setValueHighlight(search);
			callback(searchMentionsHashtag(search, userListData || []));
		},
		[userListData]
	);

	const handleSearchUserMentionMentions = useCallback(
		(search: string, callback: any) => {
			setActiveTrigger('~');
			setValueHighlight(search);
			callback(searchMentionsHashtag(search, userListData || []));
		},
		[userListData]
	);

	const handleSearchHasOptions = useCallback((search: string, callback: any) => {
		setActiveTrigger('&');
		setValueHighlight(search);
		const filtered = HAS_OPTIONS.filter((opt) => opt.display.toLowerCase().includes(search.toLowerCase()));
		callback(filtered.length > 0 ? filtered : HAS_OPTIONS);
	}, []);

	const renderSuggestionsContainer = useCallback(
		(children: any) => (
			<div className="mz-glass-elevated absolute right-0 top-11 bg-theme-setting-primary border border-theme-primary rounded-xl z-[9999] w-[min(360px,calc(100vw-24px))] overflow-hidden [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.28))]">
				{valueInputSearch && (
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
				<SelectGroup groupName={triggerGroupNames[activeTrigger] || t('fromUser')}>{children}</SelectGroup>
			</div>
		),
		[valueInputSearch, valueDisplay, activeTrigger, triggerGroupNames, t]
	);

	return (
		<MentionsInput
			inputRef={searchRef as any}
			placeholder={t('searchPlaceholder')}
			value={valueInputSearch ?? ''}
			style={{
				...darkMentionsInputStyle,
				suggestions: {
					...darkMentionsInputStyle.suggestions,
					width: '100%',
					left: '0px'
				}
			}}
			onChange={onChange}
			className="w-full mr-[10px] bg-transparent text-theme-primary rounded-md focus-visible:!border-0 focus-visible:!outline-none focus-visible:[&>*]:!outline-none"
			allowSpaceInQuery={true}
			singleLine={true}
			onClick={onInputClick}
			onKeyDown={onKeyDown}
			customSuggestionsContainer={renderSuggestionsContainer as any}
			data-e2e={generateE2eId('chat.search_message.input.select')}
		>
			{/* From user filter: > */}
			<Mention
				markup=">[__display__](__id__)"
				appendSpaceOnAdd={true}
				data={handleSearchUserMentionFrom}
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
