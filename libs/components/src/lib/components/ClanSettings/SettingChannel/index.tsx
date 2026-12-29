import { useEnsureClanMembers } from '@mezon/core';
import {
	ETypeFetchChannelSetting,
	channelSettingActions,
	selectChannelById,
	selectCurrentClanId,
	selectMemberByIdAndClanId,
	selectMemberClanByUserId,
	selectThreadsListByParentId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu, MezonIcon, MzIcons16, MzIcons20, Pagination, SpinningIcon } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId, getDateLocale, normalizeString } from '@mezon/utils';
import { formatDistance } from 'date-fns';
import type { ApiChannelMessageHeader, ApiChannelSettingItem } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import type { ReactElement, UIEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';

import { AnchorScroll } from '../../AnchorScroll/AnchorScroll';
import AvatarGroup, { AvatarCount } from '../../Avatar/AvatarGroup';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import type { Coords } from '../../ChannelLink';

import type { IChannel } from '@mezon/utils';
import ModalLayout from '../../Modal';
import PanelChannelTable from '../../PanelChannel/PanelChannelTable';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import type { ChannelSortDirection, ChannelSortField } from './SortableChannelHeader';
import { SortableChannelHeader } from './SortableChannelHeader';

const compareChannels = (a: ApiChannelSettingItem, b: ApiChannelSettingItem, field: ChannelSortField) => {
	switch (field) {
		case 'name':
			return normalizeString(a.channel_label ?? '').localeCompare(normalizeString(b.channel_label ?? ''));

		case 'members':
			return (a.user_ids?.length ?? 0) - (b.user_ids?.length ?? 0);

		case 'messagesCount':
			return Number(a.message_count ?? 0) - Number(b.message_count ?? 0);

		case 'lastSent':
			return Number(a.last_sent_message?.timestamp_seconds ?? 0) - Number(b.last_sent_message?.timestamp_seconds ?? 0);

		case 'creator':
			return Number(a.creator_id ?? 0) - Number(b.creator_id ?? 0);

		default:
			return 0;
	}
};

type ListChannelSettingProp = {
	listChannel: ApiChannelSettingItem[];
	clanId: string;
	countChannel?: number;
	searchFilter?: string;
};

const ListChannelSetting = ({ listChannel, clanId, countChannel, searchFilter }: ListChannelSettingProp) => {
	const { t } = useTranslation('channelSetting');
	const parentRef = useRef(null);
	const dispatch = useAppDispatch();

	const [currentPage, setCurrentPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [sortField, setSortField] = useState<ChannelSortField | null>(null);
	const [sortDirection, setSortDirection] = useState<ChannelSortDirection>('asc');

	const setSort = (field: ChannelSortField) => {
		if (sortField === field) {
			setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
			return;
		}
		setSortField(field);
		setSortDirection('asc');
	};

	const sortedChannels = useMemo(() => {
		if (!listChannel || !sortField) {
			return listChannel ?? [];
		}

		return [...listChannel].sort((a, b) => {
			const result = compareChannels(a, b, sortField);

			return sortDirection === 'asc' ? result : -result;
		});
	}, [listChannel, sortField, sortDirection]);

	useEffect(() => {
		setCurrentPage(1);
	}, [clanId]);

	useEffect(() => {
		setCurrentPage(1);
	}, [searchFilter]);

	const onPageChange = async (page: number) => {
		setCurrentPage(page);

		await dispatch(
			channelSettingActions.fetchActiveChannelSettingInClan({
				clanId,
				parentId: '0',
				page,
				limit: pageSize,
				typeFetch: ETypeFetchChannelSetting.MORE_CHANNEL
			})
		);
	};

	const handleChangePageSize = useCallback(
		async (pageSizeChange: number) => {
			if (pageSizeChange === pageSize) {
				return;
			}

			setPageSize(pageSizeChange);
			setCurrentPage(1);

			if (listChannel.length < pageSizeChange) {
				await dispatch(
					channelSettingActions.fetchActiveChannelSettingInClan({
						clanId,
						parentId: '0',
						limit: pageSizeChange,
						typeFetch: ETypeFetchChannelSetting.MORE_CHANNEL
					})
				);
			}
		},
		[clanId, dispatch, listChannel.length, pageSize]
	);

	const menu = useMemo(() => {
		const itemMenu: ReactElement[] = [
			<Menu.Item key="10-item" className="bg-item-hover" onClick={() => handleChangePageSize(10)}>
				10
			</Menu.Item>,
			<Menu.Item key="20-item" className="bg-item-hover" onClick={() => handleChangePageSize(20)}>
				20
			</Menu.Item>,
			<Menu.Item key="30-item" className="bg-item-hover" onClick={() => handleChangePageSize(30)}>
				30
			</Menu.Item>
		];

		return <div>{itemMenu}</div>;
	}, [handleChangePageSize]);

	const channelListCut = useMemo(() => {
		let start = (currentPage - 1) * pageSize;
		let end = start + pageSize;

		if (start >= sortedChannels.length) {
			const lastPage = Math.ceil(sortedChannels.length / pageSize);
			start = (lastPage - 1) * pageSize;
			end = start + pageSize;
		}

		return sortedChannels.slice(start, end);
	}, [sortedChannels, currentPage, pageSize]);

	const visibleChannelMemberIds = useMemo(() => {
		const ids: string[] = [];
		for (const channel of channelListCut) {
			if (channel.creator_id) ids.push(channel.creator_id);
			if (channel.last_sent_message?.sender_id) ids.push(channel.last_sent_message.sender_id);
			const isScoped = Boolean(channel.channel_private) || Boolean(channel.parent_id && channel.parent_id !== '0');
			if (isScoped && channel.user_ids?.length) {
				ids.push(...channel.user_ids.slice(0, 3));
			}
		}
		return ids;
	}, [channelListCut]);

	useEnsureClanMembers(clanId, visibleChannelMemberIds);

	return (
		<div className="h-full w-full flex flex-col gap-1 flex-1">
			<div className="flex flex-row justify-between items-center px-4 h-12 shadow border-b-theme-primary">
				<SortableChannelHeader
					field="name"
					label={t('table.columnHeaders.name')}
					className="flex-1"
					sortField={sortField}
					sortDirection={sortDirection}
					setSort={setSort}
				/>
				<SortableChannelHeader
					field="members"
					label={t('table.columnHeaders.members')}
					className="flex-1 justify-center"
					sortField={sortField}
					sortDirection={sortDirection}
					setSort={setSort}
				/>
				<SortableChannelHeader
					field="messagesCount"
					label={t('table.columnHeaders.messagesCount')}
					className="flex-1 justify-center"
					sortField={sortField}
					sortDirection={sortDirection}
					setSort={setSort}
				/>
				<SortableChannelHeader
					field="lastSent"
					label={t('table.columnHeaders.lastSent')}
					className="flex-1 justify-center"
					sortField={sortField}
					sortDirection={sortDirection}
					setSort={setSort}
				/>
				<SortableChannelHeader
					field="creator"
					label={t('table.columnHeaders.creator')}
					className="flex-1 justify-center"
					sortField={sortField}
					sortDirection={sortDirection}
					setSort={setSort}
				/>
			</div>

			<div className="flex-1">
				<AnchorScroll anchorId={clanId} ref={parentRef} className={['hide-scrollbar']} classNameChild={['!justify-start']}>
					{channelListCut.map((channel) => (
						<RenderChannelAndThread
							channelParent={channel}
							key={`group_${channel.id}`}
							clanId={clanId}
							currentPage={currentPage}
							pageSize={pageSize}
							searchFilter={searchFilter}
						/>
					))}

					<div className="flex flex-row justify-between items-center px-4 h-[54px] border-t-theme-primary mt-0">
						<div className="flex flex-row items-center" data-e2e={generateE2eId('clan_page.channel_management.total_channels')}>
							{t('table.pagination.show')}
							<Menu menu={menu}>
								<div className="flex flex-row items-center justify-center text-center border-theme-primary rounded mx-1 px-3 w-12">
									<span className="mr-1">{pageSize}</span>
									<MezonIcon icon={MzIcons20.mzChevronDown} />
								</div>
							</Menu>
							{t('table.pagination.channelOf')} {countChannel}
						</div>

						<Pagination totalPages={Math.ceil((countChannel || 0) / pageSize)} currentPage={currentPage} onPageChange={onPageChange} />
					</div>
				</AnchorScroll>
			</div>
		</div>
	);
};

interface IRenderChannelAndThread {
	channelParent: ApiChannelSettingItem;
	clanId: string;
	currentPage: number;
	pageSize: number;
	searchFilter?: string;
}

const isAgeRestrictedChannel = (channel: ApiChannelSettingItem) => {
	return (channel as { age_restricted?: number }).age_restricted === 1;
};

const RenderChannelAndThread = ({ channelParent, clanId, currentPage, pageSize, searchFilter }: IRenderChannelAndThread) => {
	const { t } = useTranslation('channelSetting');
	const dispatch = useAppDispatch();

	const threadsList = useSelector(selectThreadsListByParentId(channelParent.id as string));

	const [showThreadsList, setShowThreadsList] = useState(false);
	const [isLoadingThreads, setIsLoadingThreads] = useState(false);

	const shouldAutoOpenRef = useRef(false);

	const handleFetchThreads = () => {
		if (!threadsList) {
			shouldAutoOpenRef.current = true;

			return dispatch(
				channelSettingActions.fetchChannelSettingInClan({
					clanId,
					parentId: channelParent.id as string,
					page: currentPage,
					limit: pageSize,
					typeFetch: ETypeFetchChannelSetting.FETCH_THREAD
				})
			);
		}
	};

	useEffect(() => {
		setShowThreadsList(false);
		setIsLoadingThreads(false);
		shouldAutoOpenRef.current = false;
	}, [clanId, channelParent.id]);

	useEffect(() => {
		if (threadsList && threadsList.length > 0 && shouldAutoOpenRef.current) {
			setShowThreadsList(true);
			shouldAutoOpenRef.current = false;
		}
	}, [threadsList]);

	const toggleThreadsList = async () => {
		if (!threadsList) {
			setIsLoadingThreads(true);

			try {
				await handleFetchThreads();
			} finally {
				setIsLoadingThreads(false);
			}

			return;
		}

		setShowThreadsList(!showThreadsList);
	};

	const isVoiceChannel = useMemo(() => {
		return channelParent.channel_type === ChannelType.CHANNEL_TYPE_MEZON_VOICE;
	}, [channelParent.channel_type]);

	const isStreamChannel = useMemo(() => {
		return channelParent.channel_type === ChannelType.CHANNEL_TYPE_STREAMING;
	}, [channelParent.channel_type]);

	const isAppChannel = useMemo(() => {
		return channelParent.channel_type === ChannelType.CHANNEL_TYPE_APP;
	}, [channelParent.channel_type]);

	const visibleThreadMemberIds = useMemo(() => {
		if (!showThreadsList || searchFilter || !threadsList?.length) return [];
		const ids: string[] = [];
		for (const thread of threadsList) {
			if (thread.creator_id) ids.push(thread.creator_id);
			if (thread.last_sent_message?.sender_id) ids.push(thread.last_sent_message.sender_id);
			if (thread.user_ids?.length) {
				ids.push(...thread.user_ids.slice(0, 3));
			}
		}
		return ids;
	}, [showThreadsList, searchFilter, threadsList]);

	useEnsureClanMembers(clanId, visibleThreadMemberIds, Boolean(showThreadsList && !searchFilter && threadsList?.length));

	return (
		<div className="flex flex-col border-b-theme-primary last:border-b-0 no-divider-last">
			<div className="relative" onClick={handleFetchThreads}>
				<ItemInfor
					clanId={clanId}
					creatorId={channelParent.creator_id as string}
					label={channelParent.channel_label as string}
					privateChannel={channelParent.channel_private as number}
					isAgeRestricted={isAgeRestrictedChannel(channelParent)}
					isThread={!!channelParent.parent_id && channelParent.parent_id !== '0'}
					userIds={channelParent.user_ids || []}
					channelId={channelParent.id as string}
					isVoice={isVoiceChannel}
					messageCount={channelParent.message_count || 0}
					lastMessage={channelParent.last_sent_message}
					isStream={isStreamChannel}
					isApp={isAppChannel}
				/>

				{!isVoiceChannel && !searchFilter && (
					<div
						onClick={toggleThreadsList}
						className={`absolute top-4 right-2 cursor-pointer transition duration-100 ease-in-out flex items-center justify-center h-6 w-6 ${
							showThreadsList ? '' : '-rotate-90'
						}`}
					>
						{isLoadingThreads ? <SpinningIcon icon={MzIcons20.mzSpinner} /> : <MezonIcon icon={MzIcons20.mzChevronDown} />}
					</div>
				)}
			</div>

			{showThreadsList && !searchFilter && (
				<div className="flex flex-col pl-8">
					{threadsList?.length > 0 ? (
						threadsList.map((thread) => (
							<ItemInfor
								clanId={clanId}
								creatorId={thread.creator_id as string}
								label={thread.channel_label as string}
								privateChannel={thread.channel_private as number}
								isAgeRestricted={isAgeRestrictedChannel(thread)}
								isThread={!!thread.parent_id && thread.parent_id !== '0'}
								key={`${thread.id}_thread`}
								userIds={thread.user_ids || []}
								channelId={thread.id as string}
								messageCount={thread.message_count || 0}
								lastMessage={thread.last_sent_message}
								isVoice={thread.channel_type === ChannelType.CHANNEL_TYPE_MEZON_VOICE}
								isStream={thread.channel_type === ChannelType.CHANNEL_TYPE_STREAMING}
								isApp={thread.channel_type === ChannelType.CHANNEL_TYPE_APP}
							/>
						))
					) : (
						<div className="w-full py-4 relative before:content-[' '] before:w-full before:h-[0.08px] before:absolute before:top-0 before:left-0 group text-textPrimaryLight dark:text-textPrimary">
							{t('table.threads.noThreads')}
						</div>
					)}
				</div>
			)}
		</div>
	);
};

type ItemInforProps = {
	clanId?: string;
	isThread?: boolean;
	label: string;
	creatorId: string;
	privateChannel: number;
	userIds: string[];
	onClick?: (id: string) => void;
	channelId: string;
	isVoice?: boolean;
	messageCount?: number | string;
	lastMessage?: ApiChannelMessageHeader;
	isStream?: boolean;
	isApp?: boolean;
	isAgeRestricted?: boolean;
};

const MEMBER_MODAL_PAGE_SIZE = 50;
const MEMBER_MODAL_ROW_HEIGHT = 40;
const MEMBER_MODAL_FETCH_STEP = 25;

type ChannelAllMembersModalProps = {
	clanId: string;
	userIds: string[];
	title: string;
	onClose: () => void;
};

export const ChannelAllMembersModal = ({ clanId, userIds, title, onClose }: ChannelAllMembersModalProps) => {
	const [renderedCount, setRenderedCount] = useState(MEMBER_MODAL_PAGE_SIZE);
	const [windowStart, setWindowStart] = useState(0);

	useEffect(() => {
		setRenderedCount(MEMBER_MODAL_PAGE_SIZE);
		setWindowStart(0);
	}, [clanId]);

	const visibleIds = useMemo(() => userIds.slice(0, renderedCount), [userIds, renderedCount]);
	const clampedStart = Math.min(windowStart, Math.max(0, visibleIds.length - MEMBER_MODAL_PAGE_SIZE));
	const ensureIds = useMemo(() => visibleIds.slice(clampedStart, clampedStart + MEMBER_MODAL_PAGE_SIZE), [visibleIds, clampedStart]);

	useEnsureClanMembers(clanId, ensureIds);

	const handleScroll = useCallback(
		(e: UIEvent<HTMLDivElement>) => {
			const { scrollTop, clientHeight, scrollHeight } = e.currentTarget;
			if (scrollTop + clientHeight >= scrollHeight - 160) {
				setRenderedCount((prev) => (prev >= userIds.length ? prev : Math.min(userIds.length, prev + MEMBER_MODAL_PAGE_SIZE)));
			}
			const topRow = Math.max(0, Math.floor(scrollTop / MEMBER_MODAL_ROW_HEIGHT));
			const nextStart = Math.floor(topRow / MEMBER_MODAL_FETCH_STEP) * MEMBER_MODAL_FETCH_STEP;
			setWindowStart((prev) => (prev === nextStart ? prev : nextStart));
		},
		[userIds.length]
	);

	return (
		<ModalLayout onClose={onClose}>
			<div className="mz-glass-modal w-full max-w-[440px] max-h-[80vh] rounded-2xl flex flex-col overflow-hidden bg-theme-setting-primary border border-theme-primary text-theme-primary shadow-2xl">
				<div className="px-5 py-4 border-b border-color-primary flex items-center justify-between gap-2">
					<h3 className="text-base font-semibold text-theme-primary-active">{title}</h3>
					<button
						type="button"
						onClick={onClose}
						aria-label="Close"
						className="w-8 h-8 rounded-full flex items-center justify-center bg-item-hover text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] cursor-pointer transition-colors"
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
				</div>
				<div className="p-3 overflow-y-auto thread-scroll flex flex-col gap-1" onScroll={handleScroll}>
					{visibleIds.map((member) => (
						<div className="px-2.5 py-1.5 rounded-lg bg-item-hover flex items-center gap-3" key={member}>
							<AvatarUserShort id={member} clanId={clanId} showName />
						</div>
					))}
				</div>
			</div>
		</ModalLayout>
	);
};

const ItemInfor = ({
	clanId,
	isThread,
	label,
	creatorId,
	privateChannel,
	userIds,
	onClick: _onClick,
	channelId,
	isVoice,
	messageCount,
	lastMessage,
	isStream,
	isApp,
	isAgeRestricted
}: ItemInforProps) => {
	const { t, i18n } = useTranslation('channelSetting');
	const currentClanId = useAppSelector(selectCurrentClanId);
	const creatorChannel = useAppSelector((state) => selectMemberClanByUserId(state, creatorId));
	const channelEntity = useAppSelector((state) => selectChannelById(state, channelId));
	const targetClanId = clanId || channelEntity?.clan_id || currentClanId || '';

	const itemRef = useRef<HTMLDivElement>(null);

	const [coords, setCoords] = useState<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});

	const [isShowPanelChannel, setIsShowPanelChannel] = useState(false);

	const isAgeRestrictedChannel = isAgeRestricted || channelEntity?.age_restricted === 1;

	const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
		e.preventDefault();
		e.stopPropagation();

		setCoords({
			mouseX: e.clientX,
			mouseY: e.clientY,
			distanceToBottom: window.innerHeight - e.clientY
		});

		setIsShowPanelChannel(true);
	};

	const [openModalAllMember, closeModalAllMember] = useModal(() => {
		return (
			<ChannelAllMembersModal
				key={channelId}
				clanId={targetClanId}
				userIds={userIds}
				title={t('table.memberModal.listMember')}
				onClose={closeModalAllMember}
			/>
		);
	}, [channelId, targetClanId, userIds, t]);

	const numberFormatter = Intl.NumberFormat('en-US', {
		notation: 'compact',
		compactDisplay: 'short'
	});

	const date = lastMessage?.timestamp_seconds
		? formatDistance((lastMessage.timestamp_seconds as number) * 1000, new Date(), {
				addSuffix: true,
				locale: getDateLocale(i18n.language)
			})
		: null;

	const handleShowAllMemberList = () => {
		if (userIds.length > 0) {
			openModalAllMember();
		}
	};

	if (!channelEntity) {
		return (
			<div
				ref={itemRef}
				className="w-full py-1 relative before:content-[' '] before:w-full before:h-[0.08px] before:absolute before:top-0 before:left-0 group text-theme-primary"
				onContextMenu={handleContextMenu}
			>
				<ChannelRow
					isThread={isThread}
					label={label}
					privateChannel={privateChannel}
					userIds={userIds}
					isVoice={isVoice}
					isStream={isStream}
					isApp={isApp}
					isAgeRestricted={isAgeRestrictedChannel}
					messageCount={messageCount}
					lastMessage={lastMessage}
					date={date}
					numberFormatter={numberFormatter}
					creatorDisplayName=""
					creatorAvatar=""
					handleShowAllMemberList={handleShowAllMemberList}
				/>
			</div>
		);
	}

	return (
		<>
			<div
				ref={itemRef}
				className="w-full py-1 relative before:content-[' '] before:w-full before:h-[0.08px] before:absolute before:top-0 before:left-0 group text-theme-primary"
				onContextMenu={handleContextMenu}
			>
				<ChannelRow
					isThread={isThread}
					label={label}
					privateChannel={privateChannel}
					userIds={userIds}
					isVoice={isVoice}
					isStream={isStream}
					isApp={isApp}
					isAgeRestricted={isAgeRestrictedChannel}
					messageCount={messageCount}
					lastMessage={lastMessage}
					date={date}
					numberFormatter={numberFormatter}
					creatorId={creatorId}
					creatorDisplayName={creatorChannel?.clan_nick || creatorChannel?.user?.display_name || creatorChannel?.user?.username || ''}
					creatorAvatar={creatorChannel?.clan_avatar || creatorChannel?.user?.avatar_url || ''}
					handleShowAllMemberList={handleShowAllMemberList}
				/>
			</div>

			{isShowPanelChannel && (
				<PanelChannelTable
					coords={coords}
					channel={channelEntity as IChannel}
					setIsShowPanelChannel={setIsShowPanelChannel}
					rootRef={itemRef}
				/>
			)}
		</>
	);
};

type ChannelRowProps = {
	isThread?: boolean;
	label: string;
	privateChannel: number;
	userIds: string[];
	isVoice?: boolean;
	isStream?: boolean;
	isApp?: boolean;
	isAgeRestricted?: boolean;
	messageCount?: number | string;
	lastMessage?: ApiChannelMessageHeader;
	date: string | null;
	numberFormatter: Intl.NumberFormat;
	creatorId?: string;
	creatorDisplayName: string;
	creatorAvatar: string;
	handleShowAllMemberList: () => void;
};

const ChannelRow = ({
	isThread,
	label,
	privateChannel,
	userIds,
	isVoice,
	isStream,
	isApp,
	isAgeRestricted,
	messageCount,
	lastMessage,
	date,
	numberFormatter,
	creatorId,
	creatorDisplayName,
	creatorAvatar,
	handleShowAllMemberList
}: ChannelRowProps) => {
	return (
		<div
			className="cursor-pointer px-3 py-2 pr-12 flex gap-3 items-center w-full bg-item-hover"
			data-e2e={generateE2eId('clan_page.channel_management.channel_item')}
		>
			<div className="h-6 w-6">
				{!isVoice &&
					!isStream &&
					!isApp &&
					(isThread ? (
						privateChannel ? (
							<MezonIcon icon={MzIcons20.mzThreadPrivate} className="text-[var(--mz-icon)]" />
						) : (
							<MezonIcon icon={MzIcons20.mzThread} className="text-[var(--mz-icon)]" />
						)
					) : isAgeRestricted ? (
						<MezonIcon icon={MzIcons20.mzChannelWarning} className="text-[var(--mz-icon)]" />
					) : privateChannel ? (
						<MezonIcon icon={MzIcons20.mzChannelPrivate} className="text-[var(--mz-icon)]" />
					) : (
						<MezonIcon icon={MzIcons20.mzChannel} className="text-[var(--mz-icon)]" />
					))}

				{isVoice &&
					(privateChannel ? (
						<MezonIcon icon={MzIcons20.mzSpeakerLock} className="text-[var(--mz-icon)]" />
					) : (
						<MezonIcon icon={MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />
					))}
				{isStream && <MezonIcon icon={MzIcons20.mzLive} className="text-[var(--mz-icon)]" />}
				{isApp &&
					(privateChannel ? (
						<MezonIcon icon={MzIcons20.mzChannelAppPrivate} className="text-[var(--mz-icon)]" />
					) : (
						<MezonIcon icon={MzIcons20.mzChannelApp} className="text-[var(--mz-icon)]" />
					))}
			</div>

			<div className="flex-1 box-border flex overflow-hidden">
				<span className="truncate pr-8" data-e2e={generateE2eId('clan_page.channel_management.channel_item.channel_name')}>
					{label}
				</span>
			</div>

			<div className="flex-1 flex" onClick={handleShowAllMemberList}>
				{privateChannel || isThread ? (
					<AvatarGroup>
						{userIds.slice(0, 3).map((member) => (
							<AvatarUserShort id={member} key={member} />
						))}

						{userIds.length > 3 && <AvatarCount number={userIds.length - 3} />}
					</AvatarGroup>
				) : (
					<p className={`italic text-xs ${isThread ? '-ml-8' : ''}`}>All members</p>
				)}
			</div>

			<div
				className={`flex-1 font-semibold ${isThread ? '-ml-8' : ''}`}
				data-e2e={generateE2eId('clan_page.channel_management.channel_item.messages_count')}
			>
				{numberFormatter.format(Number(messageCount || 0))}
			</div>

			<div className="flex-1 flex gap-1 items-center">
				{lastMessage?.sender_id ? (
					<>
						<AvatarUserShort id={lastMessage.sender_id as string} />
						<div>{date}</div>
					</>
				) : null}
			</div>

			<div className="flex w-12 items-center justify-center">
				<UserAvatarFrame userId={creatorId}>
					<AvatarImage
						title={creatorDisplayName}
						alt={creatorDisplayName}
						username={creatorDisplayName}
						src={creatorAvatar}
						srcImgProxy={createImgproxyUrl(creatorAvatar, { width: 100, height: 100, resizeType: 'fill-down' })}
						className="w-8 h-8 min-w-8 min-h-8 max-w-8 max-h-8"
					/>
				</UserAvatarFrame>
			</div>
		</div>
	);
};

export default ListChannelSetting;

export const AvatarUserShort = ({ id, clanId, showName = false }: { id: string; clanId?: string; showName?: boolean }) => {
	const member = useAppSelector((state) => (clanId ? selectMemberByIdAndClanId(state, clanId, id) : selectMemberClanByUserId(state, id)));

	const displayName = member?.clan_nick || member?.user?.display_name || member?.user?.username || '';

	const avatarUrl = member?.clan_avatar || member?.user?.avatar_url || '';

	return (
		<div className="flex items-center gap-3" data-e2e={generateE2eId('clan_page.channel_list.item.user_list_collapsed.item')}>
			<UserAvatarFrame userId={id}>
				<AvatarImage
					alt={displayName || 'User avatar'}
					username={displayName}
					src={avatarUrl}
					srcImgProxy={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
					className="rounded-full h-6 w-6 min-w-6 min-h-6 max-w-6 max-h-6"
				/>
			</UserAvatarFrame>

			{showName ? (
				<div className="flex items-center min-w-0">
					<span className="truncate">{displayName}</span>
					<ProNameBadge userId={id} className="ml-1" />
				</div>
			) : null}
		</div>
	);
};
