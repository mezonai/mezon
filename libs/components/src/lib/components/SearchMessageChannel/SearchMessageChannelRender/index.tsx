import type { ChannelsEntity, SearchMessageEntity } from '@mezon/store';
import {
	getStore,
	messagesActions,
	searchMessagesActions,
	selectAllAccount,
	selectAllChannels,
	selectChannelById,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectMessageByMessageId,
	selectSearchedContentByChannelId,
	selectTheme,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Pagination } from '@mezon/ui';
import type { IMessageWithUser, UsersClanEntity } from '@mezon/utils';
import {
	SIZE_PAGE_SEARCH,
	TypeMessage,
	getMessageCreateTimeSeconds,
	getPresignExpiryDelayMs,
	getPresignMarkersMaxAgeSec,
	isRealClanId,
	withoutExpiredPresignFinish
} from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { MouseEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { MessageContextMenuProvider } from '../../ContextMenu';
import { SearchHighlightContext } from '../../MarkdownFormatText/PlainText';
import MessageWithUser from '../../MessageWithUser';
import { PanelResizeHandle } from '../../PanelResizeHandle';
import EmptySearch from './EmptySearch';

type searchMessagesProps = {
	searchMessages: SearchMessageEntity[];
	currentPage: number;
	totalResult: number;
	channelId: string;
	isDm?: boolean;
	isLoading?: boolean;
};

type GroupedMessages = {
	label: string;
	channelId: string;
	messages: SearchMessageEntity[];
}[];

const SearchMessageChannelRender = ({ searchMessages, currentPage, totalResult, channelId, isDm, isLoading }: searchMessagesProps) => {
	const { t } = useTranslation('searchMessageChannel');
	const dispatch = useAppDispatch();
	const userId = useSelector(selectAllAccount)?.user?.id;
	const currentClanUser = useAppSelector((state) => selectMemberClanByUserId(state, userId as string));
	const messageContainerRef = useRef<HTMLDivElement>(null);
	const onPageChange = (page: number) => {
		dispatch(searchMessagesActions.setCurrentPage({ channelId, page }));
	};

	const searchChannel = useAppSelector((state) => selectChannelById(state, channelId ?? '')) || {};
	const searchedContent = useAppSelector((state) => selectSearchedContentByChannelId(state, channelId));
	const highlightTerms = useMemo(
		() => [...new Set(searchedContent.split(/[^\p{L}\p{M}\p{N}]+/u).filter((term) => [...term].length >= 2))].sort((a, b) => b.length - a.length),
		[searchedContent]
	);

	const channelLabelMap = useMemo(() => {
		const allChannels = selectAllChannels(getStore().getState());
		const map: Record<string, string> = {};
		allChannels.forEach((channel) => {
			if (channel.channel_id || channel.id) {
				map[channel.channel_id || channel.id] = channel.channel_label || '';
			}
		});
		return map;
	}, []);

	const groupedMessages: GroupedMessages = [];
	let currentGroup: SearchMessageEntity[] = [];
	let currentChannelId: string | null | undefined = null;

	searchMessages.forEach((message) => {
		const msgChannelId = message.channel_id ?? '';
		if (msgChannelId !== currentChannelId) {
			if (currentGroup.length > 0 && currentChannelId) {
				groupedMessages.push({
					label: channelLabelMap[currentChannelId] || currentChannelId,
					channelId: currentChannelId,
					messages: currentGroup
				});
				currentGroup = [];
			}
			currentChannelId = msgChannelId;
		}
		currentGroup.push(message);
	});

	if (currentGroup.length > 0 && currentChannelId) {
		groupedMessages.push({
			label: channelLabelMap[currentChannelId] || currentChannelId,
			channelId: currentChannelId,
			messages: currentGroup
		});
	}

	useEffect(() => {
		if (messageContainerRef.current) {
			messageContainerRef.current.scrollTop = 0;
		}
	}, [currentPage]);

	const appearanceTheme = useSelector(selectTheme);

	if (isLoading) {
		return (
			<>
				<div className="w-1 h-full bg-theme-primary"></div>
				<div className="mz-right-subpanel mz-search-subpanel flex flex-col w-[420px] xl:relative xl:w-[var(--mz-search-panel-w,420px)] h-full">
					<PanelResizeHandle panel="search" />
					<div className="flex flex-row justify-between items-center h-14 p-4 text-theme-primary bg-theme-direct-message border-b-theme-primary">
						<h3 className="select-none">{t('searching')}</h3>
					</div>
					<div className="flex items-center justify-center flex-1 bg-theme-direct-message">
						<div className="animate-spin rounded-full h-8 w-8 border-b-2 border-textPrimary"></div>
					</div>
				</div>
			</>
		);
	}

	return (
		<SearchHighlightContext.Provider value={highlightTerms}>
			<div className="w-1 h-full bg-theme-primary"></div>
			<div className="mz-right-subpanel mz-search-subpanel flex flex-col w-[420px] xl:relative xl:w-[var(--mz-search-panel-w,420px)] h-full">
				<PanelResizeHandle panel="search" />
				<div className="flex flex-row justify-between items-center h-14 p-4 text-theme-primary bg-theme-direct-message border-b-theme-primary">
					<h3 className="select-none">{totalResult < 1 ? t('noResults') : t('resultsCount', { count: totalResult })}</h3>
				</div>
				<MessageContextMenuProvider channelId={channelId}>
					{groupedMessages.length > 0 ? (
						<div
							ref={messageContainerRef}
							className={`flex flex-col flex-1 h-full p-4 bg-theme-direct-message max-h-[calc(100vh_-_120px)] overflow-y-auto overflow-x-hidden ${appearanceTheme === 'light' ? 'customScrollLightMode' : 'app-scroll'}`}
						>
							<div className="flex flex-col flex-1 gap-[20px]">
								{groupedMessages.map((group, groupIndex) => {
									return (
										<div key={groupIndex} className="flex flex-col">
											{!isDm && (
												<h3 className="mb-[8px] text-theme-primary font-medium text-ellipsis whitespace-nowrap overflow-hidden">
													# {group.label}
												</h3>
											)}
											<div key={groupIndex} className="flex flex-col gap-[8px]">
												{group.messages.map((searchMessage) => (
													<SearchedItem
														key={searchMessage.message_id}
														channelId={channelId}
														searchChannel={searchChannel}
														searchMessage={searchMessage}
														user={currentClanUser}
														isDm={isDm}
													/>
												))}
											</div>
										</div>
									);
								})}
							</div>
							{totalResult > 25 && (
								<div className="mt-4 h-10">
									<Pagination
										totalPages={Math.ceil(totalResult / SIZE_PAGE_SEARCH)}
										currentPage={currentPage}
										onPageChange={onPageChange}
									/>
								</div>
							)}
						</div>
					) : (
						<EmptySearch />
					)}
				</MessageContextMenuProvider>
			</div>
		</SearchHighlightContext.Provider>
	);
};

interface ISearchedItemProps {
	channelId: string;
	searchMessage: SearchMessageEntity;
	searchChannel: ChannelsEntity;
	user: UsersClanEntity;
	isDm?: boolean;
}

const SearchedItem = ({ channelId, searchMessage, searchChannel, user, isDm }: ISearchedItemProps) => {
	const { t } = useTranslation('searchMessageChannel');
	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const clanId = searchMessage.clan_id || searchChannel.clan_id;
	const sender = useAppSelector((state) =>
		!isDm && isRealClanId(clanId) ? selectMemberByIdAndClanId(state, clanId, searchMessage.sender_id || '') : null
	);

	const createTimeSeconds = getMessageCreateTimeSeconds(searchMessage);
	const hasPresignFinish = !!searchMessage.content && 'presign_finish' in searchMessage.content;
	const presignMarkersMaxAgeSec = getPresignMarkersMaxAgeSec(searchMessage.content);
	const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));

	useEffect(() => {
		if (!hasPresignFinish) return;
		const delay = getPresignExpiryDelayMs(createTimeSeconds, Date.now(), presignMarkersMaxAgeSec);
		if (delay === null) return;
		if (delay === 0) {
			setNowSeconds(Math.floor(Date.now() / 1000));
			return;
		}
		const timeout = setTimeout(() => setNowSeconds(Math.floor(Date.now() / 1000)), delay);
		return () => clearTimeout(timeout);
	}, [hasPresignFinish, createTimeSeconds, presignMarkersMaxAgeSec]);

	const messageId = searchMessage.message_id || searchMessage.id;
	const messageChannelId = searchMessage.channel_id || '';
	const isMissingAttachments = hasPresignFinish && !searchMessage.attachments?.length;
	const loadedAttachments = useAppSelector((state) =>
		isMissingAttachments ? selectMessageByMessageId(state, messageChannelId, messageId)?.attachments : undefined
	);
	const shouldFetchAttachments = isMissingAttachments && !loadedAttachments?.length && !!messageChannelId;

	useEffect(() => {
		if (!shouldFetchAttachments || !createTimeSeconds) return;
		dispatch(
			searchMessagesActions.fetchMissingAttachments({
				clanId: searchMessage.clan_id || '0',
				channelId: messageChannelId,
				messageId,
				createTimeSeconds
			})
		);
	}, [dispatch, shouldFetchAttachments, searchMessage.clan_id, messageChannelId, messageId, createTimeSeconds]);

	const content = searchMessage.content ? withoutExpiredPresignFinish(searchMessage.content, createTimeSeconds, nowSeconds) : searchMessage.content;
	const isPoll = !!content && ('poll_id' in content || 'question' in content || 'answer_counts' in content);

	const convertedMessage = {
		...searchMessage,
		attachments: loadedAttachments?.length ? loadedAttachments : searchMessage.attachments,
		content,
		code: isPoll ? TypeMessage.Poll : undefined,
		clan_avatar: sender?.clan_avatar,
		clan_nick: sender?.clan_nick,
		user: {
			id: searchMessage.sender_id || '',
			name: searchMessage.username || '',
			username: searchMessage.username || ''
		}
	} as unknown as IMessageWithUser;

	const handleClickJump = () => {
		if (!searchMessage) return;
		const mainCol = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.mz-chat-island .mz-chat-main-col') : null;
		const isChatHiddenBySearch =
			(mainCol && typeof getComputedStyle === 'function' && getComputedStyle(mainCol).display === 'none') ||
			(typeof document !== 'undefined' &&
				document.documentElement.getAttribute('data-mz-material') === 'liquid-glass' &&
				typeof window !== 'undefined' &&
				window.innerWidth >= 768 &&
				window.innerWidth < 1280);
		if (isChatHiddenBySearch) {
			if (channelId) {
				dispatch(searchMessagesActions.setIsSearchMessage({ channelId, isSearchMessage: false }));
			}
			if (searchMessage.channel_id && searchMessage.channel_id !== channelId) {
				dispatch(searchMessagesActions.setIsSearchMessage({ channelId: searchMessage.channel_id, isSearchMessage: false }));
			}
		}
		dispatch(
			messagesActions.jumpToMessage({
				clanId: searchMessage?.clan_id || '0',
				messageId: searchMessage?.message_id || searchMessage.id,
				channelId: searchMessage?.channel_id as string,
				navigate
			})
		);
	};

	const handleClickItem = (event: MouseEvent<HTMLDivElement>) => {
		if ((event.target as HTMLElement).closest('[data-search-jump]')) {
			handleClickJump();
		}
	};

	return (
		<div className="flex items-center px-[5px] pb-[12px] bg-item-theme rounded-md relative group" data-search-item onClick={handleClickItem}>
			<button
				onClick={handleClickJump}
				className="absolute py-1 px-2 text-theme-primary bg-theme-chat top-[10px] z-50 right-3 text-[10px] rounded-[6px] group-hover:block hidden"
			>
				{t('jump')}
			</button>
			<MessageWithUser
				allowDisplayShortProfile={false}
				message={convertedMessage as IMessageWithUser}
				mode={
					isDm
						? searchMessage.channel_type === ChannelType.CHANNEL_TYPE_GROUP
							? ChannelStreamMode.STREAM_MODE_GROUP
							: ChannelStreamMode.STREAM_MODE_DM
						: (searchMessage.channel_type ?? searchChannel?.type) === ChannelType.CHANNEL_TYPE_THREAD
							? ChannelStreamMode.STREAM_MODE_THREAD
							: ChannelStreamMode.STREAM_MODE_CHANNEL
				}
				isSearchMessage={true}
				user={user}
			/>
		</div>
	);
};

export default SearchMessageChannelRender;
