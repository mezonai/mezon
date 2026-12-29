import { useAppNavigation, useDirect } from '@mezon/core';
import type { ChannelMetaEntity, DirectEntity } from '@mezon/store';
import {
	appActions,
	categoriesActions,
	channelsActions,
	directActions,
	listChannelsByUserActions,
	messagesActions,
	selectAllAccount,
	selectAllChannelsInAllClans,
	selectAllCtrlK,
	selectAllDirectMessages,
	selectChannelMetaEntities,
	selectClanMemberPointEntities,
	selectClansEntities,
	selectDmMetaEntities,
	selectPreviousChannels,
	useAppDispatch,
	useAppSelector,
	userChannelsActions
} from '@mezon/store';
import { InputField } from '@mezon/ui';
import type { SearchItemProps } from '@mezon/utils';
import {
	TypeSearch,
	createImgproxyUrl,
	filterListByName,
	generateE2eId,
	isDmOrGroupChannelType,
	isRealClanId,
	normalizeString,
	sortFilteredList
} from '@mezon/utils';
import debounce from 'lodash.debounce';
import { ChannelType } from 'mezon-js';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalLayout } from '../../components';
import { ListGroupSearchModal } from './ListGroupSeacrhModal';
import { dedupeSearchItems, resolveDmUserId } from './searchModalUtils';

export type SearchModalProps = {
	onClose: () => void;
};
type ClassifiedLists = {
	recentList: SearchItemProps[];
	unreadList: SearchItemProps[];
};
const withChannelMetaUnread = (lastSent: number, lastSeen: number, countUnread: number | undefined, meta?: ChannelMetaEntity) => {
	const fromList = {
		lastSentTimeStamp: lastSent,
		lastSeenTimeStamp: lastSeen,
		count_messsage_unread: countUnread
	};
	if (!meta) {
		return fromList;
	}
	const listSaysUnread = (countUnread ?? 0) > 0 || lastSent > lastSeen;
	const metaSaysUnread = (meta.count_mess_unread ?? 0) > 0 || (meta.lastSentTimestamp ?? 0) > (meta.lastSeenTimestamp ?? 0);
	if (listSaysUnread && metaSaysUnread) {
		return fromList;
	}
	return {
		lastSentTimeStamp: Math.max(lastSent, meta.lastSentTimestamp ?? 0),
		lastSeenTimeStamp: meta.lastSeenTimestamp ?? 0,
		count_messsage_unread: meta.count_mess_unread ?? undefined
	};
};

const SEARCH_DEBOUNCE_MS = 500;

// Past this a slow SearchCtrlK stops holding the list back, so the local matches show
// and the server rows land on top of them later.
const SEARCH_SETTLE_TIMEOUT_MS = 1000;

// Rows the 250px list shows before it scrolls. Their avatars are fetched before the new
// list swaps in, so a first-time avatar does not pop in after its row.
const PRELOAD_AVATAR_ROWS = 10;
// A slow avatar holds the list back at most this long; past it the row shows and the
// image fills in when it lands, as before.
const AVATAR_PRELOAD_TIMEOUT_MS = 300;

const preloadImages = (urls: string[], timeoutMs: number) => {
	const loads = urls.map((url) => {
		const image = new Image();
		image.src = url;
		return image.decode().catch(() => undefined);
	});
	const timeout = new Promise((resolve) => setTimeout(resolve, timeoutMs));
	return Promise.race([Promise.all(loads), timeout]);
};

// While `isHeld` is true, keeps returning the value from the last render where it was
// false. Lets the modal keep the previous results on screen until the new query's server
// rows are in, so the list is replaced once instead of showing the local matches and then
// reshuffling under the cursor when SearchCtrlK answers a few frames later.
const useHeldWhile = <T,>(value: T, isHeld: boolean): T => {
	const [heldValue, setHeldValue] = useState(value);
	if (!isHeld && heldValue !== value) {
		setHeldValue(value);
	}
	return isHeld ? heldValue : value;
};

function SearchModal({ onClose }: SearchModalProps) {
	const { t } = useTranslation('common');
	const dispatch = useAppDispatch();
	const currentUser = useAppSelector(selectAllAccount)?.user;
	const allClanUsersEntities = useAppSelector(selectClanMemberPointEntities);
	const dmGroupChatList = useAppSelector(selectAllDirectMessages);
	const dmMetaEntities = useAppSelector(selectDmMetaEntities);
	const cltrKList = useAppSelector(selectAllCtrlK);
	const clansEntities = useAppSelector(selectClansEntities);
	const previousChannels = useAppSelector(selectPreviousChannels);
	const channelMetaEntities = useAppSelector(selectChannelMetaEntities);
	const allChannels = useAppSelector(selectAllChannelsInAllClans);

	const resolveClanName = useCallback(
		(clanId?: string, fallback?: string) => (clanId ? clansEntities?.[clanId]?.clan_name : '') || fallback || '',
		[clansEntities]
	);

	const { toDmGroupPageFromMainApp, toChannelPage, navigate } = useAppNavigation();
	const { createDirectMessageWithUser } = useDirect();

	const [searchText, setSearchText] = useState('');
	const [settledSearchText, setSettledSearchText] = useState('');

	const debouncedSetSearchText = useMemo(() => debounce((value) => setSearchText(value), SEARCH_DEBOUNCE_MS), []);
	const searchAbortRef = useRef<AbortController | null>(null);
	const { listDirectSearch, directCoveredIds } = useMemo(() => {
		const listDmSearchMap: SearchItemProps[] = [];
		const coveredIds = new Set<string>();
		if (dmGroupChatList.length) {
			dmGroupChatList.forEach((itemDM: DirectEntity) => {
				const dmChannelId = itemDM.channel_id || itemDM.id;
				const dmUserId = itemDM.type === ChannelType.CHANNEL_TYPE_DM ? resolveDmUserId(itemDM, currentUser) : undefined;
				const isSelfDm = Boolean(itemDM.type === ChannelType.CHANNEL_TYPE_DM && dmUserId && currentUser?.id && dmUserId === currentUser.id);
				if (itemDM.active === 1) {
					const participantIds = itemDM?.user_ids?.length ? itemDM.user_ids : dmUserId ? [dmUserId] : [];
					const clanNicks = participantIds.map((uid) => allClanUsersEntities[uid]?.clan_nick).filter(Boolean);
					const dmMeta = withChannelMetaUnread(
						Number(itemDM.last_sent_message?.timestamp_seconds || 0),
						Number(itemDM?.last_seen_message?.timestamp_seconds || 0),
						itemDM.count_mess_unread,
						dmMetaEntities[dmChannelId ?? '']
					);
					listDmSearchMap.push({
						id: dmChannelId,
						name:
							(itemDM?.usernames?.toString() ||
								(isSelfDm ? currentUser?.username : '') ||
								itemDM?.display_names?.toString() ||
								itemDM?.channel_label?.toString()) ??
							'',
						displayName: itemDM.channel_label,
						avatarUser:
							itemDM.type === ChannelType.CHANNEL_TYPE_DM
								? itemDM?.avatars?.[0] || (isSelfDm ? currentUser?.avatar_url : '') || ''
								: itemDM?.channel_avatar,
						idDM: itemDM.type === ChannelType.CHANNEL_TYPE_DM ? dmUserId : dmChannelId,
						lastSentTimeStamp: dmMeta.lastSentTimeStamp,
						typeChat: TypeSearch.Dm_Type,
						type: itemDM.type,
						count_messsage_unread: dmMeta?.count_messsage_unread,
						lastSeenTimeStamp: dmMeta?.lastSeenTimeStamp,
						searchName: [
							...(itemDM?.usernames || []),
							...(itemDM?.display_names || []),
							...(isSelfDm ? [currentUser?.username, currentUser?.display_name] : []),
							...clanNicks,
							itemDM?.channel_label
						]
							.filter(Boolean)
							.join('.'),
						prioritizeName: itemDM.channel_label || itemDM?.display_names?.toString() || itemDM?.usernames?.toString() || ''
					});
				}
				if (itemDM.active === 1 && itemDM.type === ChannelType.CHANNEL_TYPE_DM) {
					if (dmUserId) {
						coveredIds.add(dmUserId);
					}
					if (dmChannelId) {
						coveredIds.add(dmChannelId);
					}
				}
				if (itemDM.type === ChannelType.CHANNEL_TYPE_GROUP && dmChannelId) {
					coveredIds.add(dmChannelId);
				}
			});
		}
		return { listDirectSearch: listDmSearchMap, directCoveredIds: coveredIds };
	}, [dmGroupChatList, dmMetaEntities, allClanUsersEntities, currentUser]);
	const listChannelSearch = useMemo(() => {
		const list: SearchItemProps[] = [];
		if (cltrKList.length) {
			cltrKList.forEach((item) => {
				if (!item.id) {
					return;
				}
				if (directCoveredIds.has(item.id) || (item.typeChat === TypeSearch.Dm_Type && item.idDM && directCoveredIds.has(item.idDM))) {
					return;
				}
				if (item.typeChat === TypeSearch.Channel_Type) {
					if (isDmOrGroupChannelType(item.type) || !isRealClanId(item.clanId)) {
						return;
					}
					const clanName = resolveClanName(item.clanId, item.subText);
					if (clanName !== item.subText) {
						list.push({ ...item, subText: clanName });

						return;
					}
				}
				list.push(item);
			});
		}
		return list;
	}, [cltrKList, resolveClanName, directCoveredIds]);
	const listChannelClan = useMemo(() => {
		const list: SearchItemProps[] = [];
		const recentIds = new Set(previousChannels.map((item) => item.channelId));
		Object.values(channelMetaEntities)?.map((meta) => {
			if (!recentIds.has(meta.id)) {
				if (allChannels[meta.clanId]?.entities?.entities?.[meta.id]) {
					const channel = allChannels[meta.clanId].entities.entities?.[meta.id];

					recentIds.add(meta.id);
					list.push({
						count_messsage_unread: meta.count_mess_unread,
						channelId: meta.id,
						id: meta.id,
						channel_private: channel.channel_private || 0,
						name: channel?.channel_label ?? '',
						subText: resolveClanName(channel?.clan_id, channel.clan_name),
						icon: '#',
						clanId: channel?.clan_id ?? '',
						typeChat: TypeSearch.Channel_Type,
						prioritizeName: channel?.channel_label ?? '',
						age_restricted: channel.age_restricted,
						type: channel?.type,
						parent_id: channel?.parent_id,
						lastSeenTimeStamp: meta.lastSeenTimestamp,
						lastSentTimeStamp: meta.lastSentTimestamp
					});
				}
			}
		});

		return list as SearchItemProps[];
	}, [allClanUsersEntities, dmGroupChatList]);
	const normalizeSearchText = useMemo(() => {
		return normalizeString(searchText);
	}, [searchText]);

	const isSearchByUsername = useMemo(() => {
		return searchText.startsWith('@');
	}, [searchText]);

	const totalLists = useMemo(() => {
		const list = listChannelClan.concat(listChannelSearch, listDirectSearch);
		// Server rows carry no lastSentTimeStamp; without the `|| 0` the comparator returns NaN
		// and every recompute can order those rows differently.
		const sortedList = list.slice().sort((a: any, b: any) => (b.lastSentTimeStamp || 0) - (a.lastSentTimeStamp || 0));
		return sortedList;
	}, [listChannelClan, listChannelSearch, listDirectSearch]);

	const totalListsFiltered = useMemo(() => {
		return filterListByName(totalLists, normalizeSearchText, isSearchByUsername);
	}, [totalLists, normalizeSearchText, isSearchByUsername]);

	const totalListsSorted = useMemo(() => {
		return sortFilteredList(totalListsFiltered, normalizeSearchText, isSearchByUsername);
	}, [totalListsFiltered, normalizeSearchText, isSearchByUsername]);

	const channelSearchSorted = useMemo(() => {
		return totalListsSorted.filter((item) => item.typeChat === TypeSearch.Channel_Type);
	}, [totalListsSorted]);

	const totalListsMemberFiltered = useMemo(() => {
		if (!listDirectSearch.length && !listChannelSearch.length) {
			return [];
		}

		return filterListByName([...listDirectSearch, ...listChannelSearch], normalizeSearchText, isSearchByUsername);
	}, [listDirectSearch, listChannelSearch, normalizeSearchText, isSearchByUsername]);

	const totalListMembersSorted = useMemo(() => {
		return sortFilteredList(totalListsMemberFiltered, normalizeSearchText, isSearchByUsername);
	}, [totalListsMemberFiltered, normalizeSearchText, isSearchByUsername]);

	const listItemWithoutRecent = useMemo(() => {
		if (normalizeSearchText.startsWith('@')) {
			return dedupeSearchItems(totalListMembersSorted);
		}
		if (normalizeSearchText.startsWith('#')) {
			return dedupeSearchItems(channelSearchSorted);
		}

		return dedupeSearchItems(totalListsSorted);
	}, [channelSearchSorted, normalizeSearchText, totalListMembersSorted, totalListsSorted]);

	const classificationList = useMemo(() => {
		const recentIds = new Set(previousChannels.map((item) => item.channelId));
		const unreadIds = new Set<string>();

		const { recentList, unreadList } = listItemWithoutRecent.reduce<ClassifiedLists>(
			(acc, item) => {
				const hasUnread = item?.lastSentTimeStamp > item?.lastSeenTimeStamp || (item?.count_messsage_unread ?? 0) > 0;
				if (!hasUnread) return acc;

				const isChannel = item.type === ChannelType.CHANNEL_TYPE_CHANNEL || item.type === ChannelType.CHANNEL_TYPE_THREAD;
				const isDmOrGroup = item.type === ChannelType.CHANNEL_TYPE_DM || item.type === ChannelType.CHANNEL_TYPE_GROUP;

				if (isChannel) {
					acc.unreadList.push(item);
					item.id && unreadIds.add(item.id);
				} else if (isDmOrGroup && item.id && !recentIds.has(item.id)) {
					acc.unreadList.push(item);
					unreadIds.add(item.id);
				}

				return acc;
			},
			{ recentList: [], unreadList: [] }
		);

		const listPrevious = new Set<string>();
		if (previousChannels.length > 0) {
			for (const previous of previousChannels) {
				if (listPrevious.has(previous.channelId)) {
					continue;
				}
				const channel = allChannels[previous.clanId].entities.entities?.[previous.channelId];
				const meta = channelMetaEntities?.[previous.channelId];

				if (channel) {
					listPrevious.add(channel.id);
					recentList.push({
						count_messsage_unread: meta.count_mess_unread,
						channelId: meta.id,
						id: meta.id,
						channel_private: channel.channel_private || 0,
						name: channel?.channel_label ?? '',
						subText: resolveClanName(channel?.clan_id, channel.clan_name),
						icon: '#',
						clanId: channel?.clan_id ?? '',
						typeChat: TypeSearch.Channel_Type,
						prioritizeName: channel?.channel_label ?? '',
						age_restricted: channel.age_restricted,
						type: channel?.type,
						parent_id: channel?.parent_id,
						lastSeenTimeStamp: meta.lastSeenTimestamp,
						lastSentTimeStamp: meta.lastSentTimestamp
					});
				}
			}
		}

		return { recentList, unreadList };
	}, [listItemWithoutRecent, previousChannels, channelMetaEntities, resolveClanName]);

	const { recentList, unreadList } = classificationList;

	const listRecent = useMemo(() => {
		const previous: SearchItemProps[] = [...recentList];
		if (listDirectSearch.length > 0) {
			const previousIds = new Set(previous.map((item) => item.id));
			const recentChannelIds = new Set(previousChannels.map((item) => item.channelId));
			for (let i = listDirectSearch.length - 1; i >= 0; i--) {
				const itemDMId = listDirectSearch[i]?.id || '';
				if (recentChannelIds.has(itemDMId) && !previousIds.has(itemDMId)) {
					previousIds.add(itemDMId);
					previous.unshift(listDirectSearch[i]);
				}
			}
		}

		return previous;
	}, [recentList, listDirectSearch, previousChannels]);

	// Only the local DM rows carry an avatar (server rows have none), so these are known
	// before SearchCtrlK answers and can load alongside it.
	const firstRowAvatarUrls = useMemo(() => {
		const rows = normalizeSearchText ? listItemWithoutRecent : [...listRecent, ...unreadList];
		return rows
			.slice(0, PRELOAD_AVATAR_ROWS)
			.map((item) => item.avatarUser)
			.filter((avatarUrl): avatarUrl is string => !!avatarUrl)
			.map((avatarUrl) => createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' }));
	}, [normalizeSearchText, listItemWithoutRecent, listRecent, unreadList]);

	const isAwaitingSearch = settledSearchText !== searchText;
	const shownListRecent = useHeldWhile(listRecent, isAwaitingSearch);
	const shownUnreadList = useHeldWhile(unreadList, isAwaitingSearch);
	const shownListItemWithoutRecent = useHeldWhile(listItemWithoutRecent, isAwaitingSearch);
	const shownSearchText = useHeldWhile(normalizeSearchText, isAwaitingSearch);

	const handleSelectMem = useCallback(
		async (user: SearchItemProps) => {
			const foundDirect = dmGroupChatList.find(
				(item) => item.id === user.id || (item.type === ChannelType.CHANNEL_TYPE_DM && item.user_ids?.includes(user.idDM || user.id || ''))
			);
			dispatch(appActions.setIsShowSettingFooterStatus(false));
			if (foundDirect !== undefined) {
				dispatch(
					channelsActions.setPreviousChannels({
						clanId: '0',
						channelId: foundDirect.id || ''
					})
				);
				dispatch(directActions.openDirectMessage({ channelId: foundDirect.id || '', clanId: '0' }));
				const result = await dispatch(
					directActions.joinDirectMessage({
						directMessageId: foundDirect.id ?? '',
						channelName: '',
						type: foundDirect?.type ?? ChannelType.CHANNEL_TYPE_DM,
						noCache: true
					})
				);
				if (result) {
					navigate(toDmGroupPageFromMainApp(foundDirect.id ?? '', foundDirect.type ?? ChannelType.CHANNEL_TYPE_DM));
				}
			} else {
				const response = await createDirectMessageWithUser(user.idDM || '', user.displayName || user.name, user.name, user.avatarUser);
				if (response?.channel_id) {
					const directChat = toDmGroupPageFromMainApp(response.channel_id, Number(response.type));
					navigate(directChat);
				}
			}
		},
		[createDirectMessageWithUser, dispatch, dmGroupChatList, navigate, toDmGroupPageFromMainApp]
	);

	const handleSelectChannel = useCallback(
		async (channel: SearchItemProps) => {
			if (!channel?.id) {
				return;
			}
			dispatch(appActions.setIsShowSettingFooterStatus(false));
			dispatch(categoriesActions.setCtrlKSelectedChannelId(channel?.id ?? ''));
			const channelUrl = toChannelPage(channel?.id ?? '', channel?.clanId ?? '');
			dispatch(categoriesActions.setCtrlKFocusChannel({ id: channel?.id, parentId: channel?.parent_id ?? '' }));
			navigate(channelUrl);
		},
		[dispatch, navigate, toChannelPage]
	);

	const handleItemClick = useCallback(
		(item: SearchItemProps) => {
			try {
				if (!item) {
					return;
				}
				dispatch(appActions.setIsShowCanvas(false));
				const isChannel = item?.typeChat === TypeSearch.Channel_Type;
				if (isChannel) {
					listChannelsByUserActions.updateChannelBadgeCount({
						channelId: item?.channelId as string,
						count: (item?.count_messsage_unread || 0) * -1,
						isReset: true
					});
					handleSelectChannel(item);
					dispatch(messagesActions.setIsFocused(true));
				} else {
					handleSelectMem(item);
				}
			} catch (error) {
				console.error({ error });
			} finally {
				onClose();
			}
		},
		[onClose, handleSelectChannel, dispatch, handleSelectMem]
	);

	useEffect(() => {
		searchAbortRef.current?.abort();
		const controller = new AbortController();
		searchAbortRef.current = controller;

		let isLatestSearch = true;
		const settle = () => {
			if (isLatestSearch) {
				setSettledSearchText(searchText);
			}
		};
		const settleTimeout = setTimeout(settle, SEARCH_SETTLE_TIMEOUT_MS);
		// Deliberately the avatars of this render only: re-running on every list change would
		// refetch SearchCtrlK and restart the hold.
		const searchLoaded = dispatch(userChannelsActions.fetchSearchCtrlK({ textSearch: searchText, signal: controller.signal }));
		const avatarsLoaded = preloadImages(firstRowAvatarUrls, AVATAR_PRELOAD_TIMEOUT_MS);
		Promise.all([searchLoaded, avatarsLoaded]).finally(() => {
			clearTimeout(settleTimeout);
			settle();
		});
		return () => {
			isLatestSearch = false;
			clearTimeout(settleTimeout);
			controller.abort();
		};
	}, [searchText]);

	return (
		<ModalLayout onClose={onClose}>
			{/* Pinned to the top a full list would be centered at: centering made the input
			    jump up and down under the caret every time the result count changed. */}
			<div
				className="mz-glass-elevated relative z-10 mx-4 md:!w-[640px] self-start mt-[max(1rem,calc(50vh-200px))] px-6 py-4 rounded-xl shadow-shadowBorder bg-modal-theme-search"
				data-e2e={generateE2eId('modal.search')}
			>
				<div className="flex flex-col" data-e2e={generateE2eId('modal.search.input')}>
					<InputField
						type="text"
						placeholder={t('searchModal.placeholder')}
						className="py-[12px] md:py-[18px] text-[16px] mt-2 mb-[15px] bg-input-secondary rounded-lg text-theme-message border-theme-primary"
						onChange={(e) => {
							searchAbortRef.current?.abort();
							debouncedSetSearchText(e.target.value);
						}}
						autoFocus
					/>
				</div>
				<ListGroupSearchModal
					listRecent={shownListRecent}
					unreadList={shownUnreadList}
					listItemWithoutRecent={shownListItemWithoutRecent}
					normalizeSearchText={shownSearchText}
					handleItemClick={handleItemClick}
				/>
				<FooterNoteModal />
			</div>
		</ModalLayout>
	);
}

export default memo(SearchModal);

const FooterNoteModal = memo(() => {
	const { t } = useTranslation('common');
	return (
		<div className="pt-2">
			<span className="text-[13px] font-medium text-theme-primary">
				<span className="text-[#2DC770] opacity-100 font-bold">{t('searchModal.protip')} </span>
				{t('searchModal.protipDescription')}
			</span>
		</div>
	);
});
