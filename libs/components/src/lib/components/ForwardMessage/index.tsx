import { useAuth, useDirect, useForwardChannelSearch, useSendForwardMessage } from '@mezon/core';
import type { DirectEntity, MessagesEntity } from '@mezon/store';
import {
	EStateFriend,
	channelsActions,
	getIsFowardAll,
	getSelectedMessage,
	getStore,
	selectAllChannelMembers,
	selectAllChannelsByUser,
	selectAllDirectMessages,
	selectAllFriends,
	selectClanMemberPointEntities,
	selectClansEntities,
	selectCurrentChannel,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectDmGroupCurrentId,
	selectLoadingStatus,
	selectMessageByMessageId,
	selectModeResponsive,
	selectRecentChannels,
	toggleIsShowPopupForwardFalse,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons32, SpinningIcon } from '@mezon/ui';
import type { ChannelThreads, SearchItemProps, UsersClanEntity } from '@mezon/utils';
import {
	ModeResponsive,
	TypeSearch,
	addAttributesSearchList,
	filterListByName,
	forwardableServerChannels,
	generateE2eId,
	getAvatarForPrioritize,
	isAttachmentPresignPendingForMessage,
	isFileAttachment,
	isImageFileType,
	isRealClanId,
	isVideoFileType,
	normalizeString,
	pickRecentSuggestions,
	removeDuplicatesById
} from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { ModalLayout } from '../../components';
import { useEnsureVisibleClanMembers } from '../../hooks/useEnsureVisibleClanMembers';
import { clanUserFromMentionUser, useRemoteClanMembers } from '../ChannelSetting/Component/useRemoteClanMembers';
import MessageContent from '../MessageWithUser/MessageContent';
import ListSearchForwardMessage from './ListSearchForwardMessage';

import { MAX_FORWARD_MESSAGE_LENGTH } from '@mezon/utils';

const FORWARD_CHANNEL_TYPES: ReadonlySet<number> = new Set([ChannelType.CHANNEL_TYPE_CHANNEL, ChannelType.CHANNEL_TYPE_THREAD]);

type ObjectSend = {
	id: string;
	type: number;
	clanId?: string;
	channelLabel?: string;
	isPublic: boolean;
	isFriend?: boolean;
};
const ForwardMessageModal = () => {
	const { t } = useTranslation('forwardMessage');
	const dispatch = useAppDispatch();
	const dmGroupChatList = useSelector(selectAllDirectMessages);
	const listChannels = useSelector(selectAllChannelsByUser);
	const isLoading = useSelector(selectLoadingStatus);
	const listGroup = dmGroupChatList.filter((groupChat) => groupChat.type === ChannelType.CHANNEL_TYPE_GROUP);
	const listDM = dmGroupChatList.filter((groupChat) => groupChat.type === ChannelType.CHANNEL_TYPE_DM);
	const { sendForwardMessage } = useSendForwardMessage();
	const { createDirectMessageWithUser } = useDirect();
	const { userProfile } = useAuth();
	const selectedMessage = useSelector(getSelectedMessage);
	const accountId = userProfile?.user?.id ?? '';
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentDmId = useSelector(selectDmGroupCurrentId);
	const modeResponsive = useSelector(selectModeResponsive);
	const membersInClan = useAppSelector((state) => selectAllChannelMembers(state, currentChannelId as string));
	const isForwardAll = useSelector(getIsFowardAll);
	const [selectedObjectIdSends, setSelectedObjectIdSends] = useState<ObjectSend[]>([]);
	const [searchText, setSearchText] = useState('');
	const [forwardMessage, setForwardMessage] = useState('');
	const [sendingProgress, setSendingProgress] = useState<{ current: number; total: number } | null>(null);

	const remainingChars = MAX_FORWARD_MESSAGE_LENGTH - forwardMessage.length;
	const isMessageTooLong = forwardMessage.length > MAX_FORWARD_MESSAGE_LENGTH;

	const allFriends = useSelector(selectAllFriends);
	const currentChannel = useSelector(selectCurrentChannel);

	useEffect(() => {
		if (isLoading === 'loaded') {
			dispatch(channelsActions.openCreateNewModalChannel({ isOpen: false, clanId: currentChannel?.clan_id as string }));
		}
	}, [dispatch, isLoading, currentChannel?.clan_id]);

	const handleCloseModal = () => {
		dispatch(toggleIsShowPopupForwardFalse());
	};

	const handleForward = () => {
		return isForwardAll ? handleForwardAllMessage() : sentToMessage();
	};

	const sendMultipleMessages = async (combineMessages: MessagesEntity[], clanId: string, channelId: string, mode: number, isPublic: boolean) => {
		for (let i = 0; i < combineMessages.length; i++) {
			const message = combineMessages[i];
			const isLastMessage = i === combineMessages.length - 1;
			await sendForwardMessage(
				clanId,
				channelId,
				mode,
				isPublic,
				{
					...message,
					references: []
				},
				isLastMessage ? forwardMessage : undefined
			);
		}
	};

	const handleDirectMessageForwardAll = async (selectedObjectIdSend: ObjectSend, combineMessages: MessagesEntity[]) => {
		let channelId = selectedObjectIdSend.id;

		if (selectedObjectIdSend.isFriend) {
			const friend = allFriends.find((f) => f?.user?.id === selectedObjectIdSend.id);
			if (!friend?.user?.id) return;

			const response = await createDirectMessageWithUser(
				friend.user.id,
				friend.user.display_name || friend.user.username,
				friend.user.username,
				friend.user.avatar_url
			);

			if (!response?.channel_id) return;
			channelId = response.channel_id;
		}

		await sendMultipleMessages(combineMessages, '', channelId, ChannelStreamMode.STREAM_MODE_DM, false);
	};

	const handleGroupForwardAll = async (selectedObjectIdSend: ObjectSend, combineMessages: MessagesEntity[]) => {
		await sendMultipleMessages(combineMessages, '', selectedObjectIdSend.id, ChannelStreamMode.STREAM_MODE_GROUP, false);
	};

	const handleChannelForwardAll = async (selectedObjectIdSend: ObjectSend, combineMessages: MessagesEntity[]) => {
		await sendMultipleMessages(
			combineMessages,
			selectedObjectIdSend.clanId || '',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			selectedObjectIdSend ? selectedObjectIdSend.isPublic : false
		);
	};

	const handleThreadForwardAll = async (selectedObjectIdSend: ObjectSend, combineMessages: MessagesEntity[]) => {
		await sendMultipleMessages(
			combineMessages,
			selectedObjectIdSend.clanId || '',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_THREAD,
			selectedObjectIdSend ? selectedObjectIdSend.isPublic : false
		);
	};

	const forwardAllToSingleDestination = async (selectedObjectIdSend: ObjectSend, combineMessages: MessagesEntity[]) => {
		switch (selectedObjectIdSend.type) {
			case ChannelType.CHANNEL_TYPE_DM:
				await handleDirectMessageForwardAll(selectedObjectIdSend, combineMessages);
				break;
			case ChannelType.CHANNEL_TYPE_GROUP:
				await handleGroupForwardAll(selectedObjectIdSend, combineMessages);
				break;
			case ChannelType.CHANNEL_TYPE_CHANNEL:
				await handleChannelForwardAll(selectedObjectIdSend, combineMessages);
				break;
			case ChannelType.CHANNEL_TYPE_THREAD:
				await handleThreadForwardAll(selectedObjectIdSend, combineMessages);
				break;
			default:
				break;
		}
	};

	const handleForwardAllMessage = async () => {
		const store = getStore();
		const state = store.getState();
		const channelMessageEntity =
			state.messages.channelMessages?.[(modeResponsive === ModeResponsive.MODE_CLAN ? currentChannelId : currentDmId) || ''];
		if (!channelMessageEntity) return;

		const allMessageIds = channelMessageEntity.ids;
		const allMessagesEntities = channelMessageEntity.entities;
		const startIndex = allMessageIds.findIndex((id) => id === selectedMessage.id);

		const combineMessages: MessagesEntity[] = [];
		combineMessages.push(selectedMessage);

		let index = startIndex + 1;
		while (index < allMessageIds.length && allMessagesEntities?.[allMessageIds[index]]?.sender_id === selectedMessage?.user?.id) {
			combineMessages.push(allMessagesEntities?.[allMessageIds[index]]);
			index++;
		}

		const total = selectedObjectIdSends.length;
		setSendingProgress({ current: 0, total });

		for (let i = 0; i < selectedObjectIdSends.length; i++) {
			await forwardAllToSingleDestination(selectedObjectIdSends[i], combineMessages);
			setSendingProgress({ current: i + 1, total });
		}

		setSendingProgress(null);
		dispatch(toggleIsShowPopupForwardFalse());
	};

	const handleDirectMessageForward = async (selectedObjectIdSend: ObjectSend) => {
		if (selectedObjectIdSend.isFriend) {
			const friend = allFriends.find((f) => f?.user?.id === selectedObjectIdSend.id);
			if (!friend?.user?.id) return;

			const response = await createDirectMessageWithUser(
				friend.user.id,
				friend.user.display_name || friend.user.username,
				friend.user.username,
				friend.user.avatar_url
			);

			if (!response?.channel_id) return;

			await sendForwardMessage(
				'',
				response.channel_id,
				ChannelStreamMode.STREAM_MODE_DM,
				false,
				{
					...selectedMessage,
					references: []
				},
				forwardMessage
			);
			return;
		}

		await sendForwardMessage(
			'',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_DM,
			false,
			{
				...selectedMessage,
				references: []
			},
			forwardMessage
		);
	};

	const handleGroupForward = async (selectedObjectIdSend: ObjectSend) => {
		await sendForwardMessage(
			'',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_GROUP,
			false,
			{
				...selectedMessage,
				references: []
			},
			forwardMessage
		);
	};

	const handleChannelForward = async (selectedObjectIdSend: ObjectSend) => {
		await sendForwardMessage(
			selectedObjectIdSend.clanId || '',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_CHANNEL,
			selectedObjectIdSend.isPublic,
			{ ...selectedMessage, references: [] },
			forwardMessage
		);
	};

	const handleThreadForward = async (selectedObjectIdSend: ObjectSend) => {
		await sendForwardMessage(
			selectedObjectIdSend.clanId || '',
			selectedObjectIdSend.id,
			ChannelStreamMode.STREAM_MODE_THREAD,
			selectedObjectIdSend.isPublic,
			{ ...selectedMessage, references: [] },
			forwardMessage
		);
	};

	const forwardToSingleDestination = async (selectedObjectIdSend: ObjectSend) => {
		switch (selectedObjectIdSend.type) {
			case ChannelType.CHANNEL_TYPE_DM:
				await handleDirectMessageForward(selectedObjectIdSend);
				break;
			case ChannelType.CHANNEL_TYPE_GROUP:
				await handleGroupForward(selectedObjectIdSend);
				break;
			case ChannelType.CHANNEL_TYPE_CHANNEL:
				await handleChannelForward(selectedObjectIdSend);
				break;
			case ChannelType.CHANNEL_TYPE_THREAD:
				await handleThreadForward(selectedObjectIdSend);
				break;
			default:
				break;
		}
	};

	const sentToMessage = async () => {
		const total = selectedObjectIdSends.length;
		setSendingProgress({ current: 0, total });

		for (let i = 0; i < selectedObjectIdSends.length; i++) {
			await forwardToSingleDestination(selectedObjectIdSends[i]);
			setSendingProgress({ current: i + 1, total });
		}

		setSendingProgress(null);
		dispatch(toggleIsShowPopupForwardFalse());
	};

	const currentClanId = useSelector(selectCurrentClanId) ?? '';
	const isInClan = modeResponsive === ModeResponsive.MODE_CLAN && isRealClanId(currentClanId);
	const clanMemberEntities = useSelector(selectClanMemberPointEntities);
	const friends = useSelector(selectAllFriends);

	const blockedUserIds = useMemo(() => {
		return new Set(friends.filter((friend) => friend.state === EStateFriend.BLOCK).map((friend) => friend.id));
	}, [friends]);

	const localUserSearchItems = useMemo(() => {
		const listDMSearch = listDM.length
			? listDM
					.filter((itemDM) => !blockedUserIds.has(itemDM?.user_ids?.[0] ?? ''))
					.map((itemDM: DirectEntity) => ({
						id: itemDM?.user_ids?.[0] ?? '',
						name: itemDM?.usernames?.toString() ?? '',
						displayName: itemDM.channel_label
					}))
			: [];
		const listFriendsSearch = allFriends.length
			? allFriends
					.filter((friend) => friend.state === EStateFriend.FRIEND && !blockedUserIds.has(friend?.user?.id ?? ''))
					.map((friend) => ({
						id: friend?.user?.id ?? '',
						name: friend?.user?.username ?? '',
						displayName: friend?.user?.display_name ?? friend?.user?.username ?? ''
					}))
			: [];
		const localEntities = Object.values(clanMemberEntities) as UsersClanEntity[];
		const clanMap = new Map(localEntities.filter((u) => u?.id).map((u) => [u.id, u] as const));
		const merged = [...listDMSearch, ...listFriendsSearch].filter((item) => item.id !== accountId && !blockedUserIds.has(item.id));
		return merged.map((item) => {
			const clanMember = isInClan ? clanMap.get(item.id) : undefined;
			const clanNick = clanMember?.clan_nick || '';
			const displayName = clanMember?.user?.display_name || item.displayName;
			return {
				...item,
				clanNick,
				displayName,
				prioritizeName: clanNick || displayName || item.name
			};
		});
	}, [accountId, allFriends, blockedUserIds, clanMemberEntities, isInClan, listDM]);

	const remoteUserQuery = !isInClan || searchText.trim().startsWith('#') ? '' : searchText;
	const forwardNeedle = normalizeString(remoteUserQuery.trim()).replace(/đ/gi, 'd').toLowerCase();
	const hasLocalUserMatch = useMemo(() => {
		if (!forwardNeedle) return false;
		return localUserSearchItems.some((item) =>
			[item.prioritizeName, item.clanNick, item.displayName, item.name].some(
				(field) => Boolean(field) && normalizeString(field!).replace(/đ/gi, 'd').toLowerCase().includes(forwardNeedle)
			)
		);
	}, [localUserSearchItems, forwardNeedle]);
	const {
		users: remoteUsers,
		pending: isSearchingRemote,
		saveSelectedUsers
	} = useRemoteClanMembers(remoteUserQuery, {
		hasLocalMatch: hasLocalUserMatch
	});

	const handleToggle = useCallback(
		(id: string, type: number, isPublic: boolean, clanId?: string, channelLabel?: string, isFriend?: boolean) => {
			const exists = selectedObjectIdSends.some((item) => item.id === id && item.type === type);
			if (!exists && type === ChannelType.CHANNEL_TYPE_DM) {
				saveSelectedUsers?.([id]);
			}
			setSelectedObjectIdSends((prevItems) => {
				const existingIndex = prevItems.findIndex((item) => item.id === id && item.type === type);
				if (existingIndex !== -1) {
					return [...prevItems.slice(0, existingIndex), ...prevItems.slice(existingIndex + 1)];
				}
				return [...prevItems, { id, type, clanId, channelLabel, isPublic, isFriend }];
			});
		},
		[selectedObjectIdSends, saveSelectedUsers]
	);

	const listMemSearch = useMemo(() => {
		const listDMSearch = listDM.length
			? listDM
					.filter((itemDM) => !blockedUserIds.has(itemDM?.user_ids?.[0] ?? ''))
					.map((itemDM: DirectEntity) => {
						return {
							id: itemDM?.user_ids?.[0] ?? '',
							name: itemDM?.usernames?.toString() ?? '',
							avatarUser: itemDM?.avatars?.[0] ?? '',
							idDM: itemDM?.id ?? '',
							typeChat: ChannelType.CHANNEL_TYPE_DM,
							displayName: itemDM.channel_label,
							lastSentTimeStamp: itemDM.last_sent_message?.timestamp_seconds,
							typeSearch: TypeSearch.Dm_Type
						};
					})
			: [];
		const listGroupSearch = listGroup.length
			? listGroup.map((itemGr: DirectEntity) => {
					return {
						id: itemGr?.channel_id ?? '',
						name: itemGr?.channel_label ?? '',
						avatarUser: itemGr?.channel_avatar || '/assets/images/avatar-group.png',
						idDM: itemGr?.id ?? '',
						typeChat: ChannelType.CHANNEL_TYPE_GROUP,
						displayName: itemGr.channel_label,
						lastSentTimeStamp: itemGr.last_sent_message?.timestamp_seconds,
						typeSearch: TypeSearch.Dm_Type
					};
				})
			: [];

		const usersClanMap = new Map(
			(isInClan ? [...(Object.values(clanMemberEntities) as UsersClanEntity[]), ...remoteUsers.map(clanUserFromMentionUser)] : [])
				.filter((u) => u?.id && !blockedUserIds.has(u.id))
				.map((u) => [u.id, u] as const)
		);

		const listFriendsSearch = allFriends.length
			? allFriends
					.filter((friend) => friend.state === EStateFriend.FRIEND && !blockedUserIds.has(friend?.user?.id ?? ''))
					.map((friend) => {
						return {
							id: friend?.user?.id ?? '',
							name: friend?.user?.username ?? '',
							avatarUser: friend?.user?.avatar_url ?? '',
							idDM: friend?.user?.id ?? '',
							typeChat: ChannelType.CHANNEL_TYPE_DM,
							displayName: friend?.user?.display_name ?? friend?.user?.username ?? '',
							lastSentTimeStamp: '0',
							typeSearch: TypeSearch.Dm_Type,
							isFriend: true,
							prioritizeName: friend?.user?.display_name ?? friend?.user?.username ?? ''
						};
					})
			: [];

		const applyClan = <T extends { id: string; displayName?: string; avatarUser?: string }>(item: T) => {
			const u = usersClanMap.get(item.id);
			if (!u) return item;
			return {
				...item,
				clanNick: u.clan_nick || '',
				displayName: u.user?.display_name || item.displayName,
				avatarUser: getAvatarForPrioritize(u.clan_avatar, u.user?.avatar_url) || item.avatarUser || ''
			};
		};

		const listSearch = [
			...listDMSearch.map(applyClan),
			...listGroupSearch,
			...listFriendsSearch.filter((friend) => !listDMSearch.some((dm) => dm.id === friend.id)).map(applyClan)
		];
		return removeDuplicatesById(listSearch.filter((item) => item.id !== accountId).filter((item) => !blockedUserIds.has(item.id)));
	}, [accountId, listDM, listGroup, isInClan, clanMemberEntities, remoteUsers, blockedUserIds, allFriends]);

	const listChannelSearch = useMemo(() => {
		const listChannelForward = listChannels.filter(
			(channel) => channel.type === ChannelType.CHANNEL_TYPE_CHANNEL || channel.type === ChannelType.CHANNEL_TYPE_THREAD
		);
		const list = listChannelForward.map((item: ChannelThreads) => {
			return {
				id: item?.id ?? '',
				name: item?.channel_label ?? '',
				subText: item?.category_name ?? '',
				icon: '#',
				type: item?.type,
				clanId: item?.clan_id ?? '',
				channelLabel: item?.channel_label ?? '',
				lastSentTimeStamp: item.last_sent_message?.timestamp_seconds,
				typeSearch: TypeSearch.Channel_Type,
				prioritizeName: item?.channel_label ?? '',
				isPublic: item ? !item.channel_private : false,
				channel_private: item?.channel_private ? 1 : 0,
				age_restricted: (item as any)?.age_restricted,
				parent_id: item?.parent_id
			};
		});
		return list;
	}, [listChannels]);

	const { channels: searchedChannels, pending: isSearchingServer } = useForwardChannelSearch(searchText);
	const clansEntities = useSelector(selectClansEntities);

	const listSearchedChannel = useMemo(() => {
		const listedIds = new Set(listChannelSearch.map((item) => item.id));
		return forwardableServerChannels(
			searchedChannels,
			FORWARD_CHANNEL_TYPES,
			(clanId) => Boolean(clansEntities?.[clanId]),
			(channelId) => listedIds.has(channelId)
		).map((channel) => ({
			id: channel.channel_id ?? '',
			name: channel.channel_label ?? '',
			icon: '#',
			type: channel.type,
			clanId: channel.clan_id ?? '',
			channelLabel: channel.channel_label ?? '',
			typeSearch: TypeSearch.Channel_Type,
			prioritizeName: channel.channel_label ?? '',
			isPublic: !channel.channel_private,
			channel_private: channel.channel_private ? 1 : 0,
			age_restricted: channel.age_restricted,
			parent_id: channel.parent_id,
			isSearchedOnServer: true
		}));
	}, [searchedChannels, listChannelSearch, clansEntities]);

	const listAllChannelSearch = useMemo(() => [...listChannelSearch, ...listSearchedChannel], [listChannelSearch, listSearchedChannel]);

	const addPropsIntoListMember = useMemo(() => addAttributesSearchList(listMemSearch, membersInClan), [listMemSearch, membersInClan]);
	const totalsSearch = useMemo(() => [...addPropsIntoListMember, ...listAllChannelSearch], [addPropsIntoListMember, listAllChannelSearch]);

	const recentChannels = useSelector(selectRecentChannels);
	const suggestionList = useMemo(() => {
		const directItems = addPropsIntoListMember.filter((item) => !item.isFriend);
		const latestDirectItems = [...directItems].sort((a, b) => (b.lastSentTimeStamp || 0) - (a.lastSentTimeStamp || 0));
		const isTopicMessage = !!selectedMessage?.topic_id && selectedMessage.topic_id !== '0';
		return pickRecentSuggestions<SearchItemProps>(
			recentChannels.map((item) => item.channelId),
			[...directItems, ...listChannelSearch],
			(item) => item.idDM || item.id,
			[...latestDirectItems, ...addPropsIntoListMember, ...listChannelSearch],
			isTopicMessage ? undefined : selectedMessage?.channel_id
		);
	}, [addPropsIntoListMember, listChannelSearch, recentChannels, selectedMessage?.topic_id, selectedMessage?.channel_id]);

	const normalizedSearchText = normalizeString(searchText.trim());
	const channelSearchText = normalizedSearchText.slice(1).trim();

	const visibleIds = useMemo(
		() => (isInClan && !normalizedSearchText ? suggestionList.map((i) => (i.typeChat === ChannelType.CHANNEL_TYPE_DM ? i.id : undefined)) : []),
		[isInClan, normalizedSearchText, suggestionList]
	);
	const { listRef, onScroll } = useEnsureVisibleClanMembers(isInClan ? currentClanId : '', visibleIds);

	const isNoResult = useMemo(
		() => (normalizedSearchText ? filterListByName(totalsSearch, normalizedSearchText, false).length === 0 : suggestionList.length === 0),
		[totalsSearch, normalizedSearchText, suggestionList]
	);
	const isNoChannelResult = useMemo(
		() => filterListByName(listAllChannelSearch, channelSearchText, false).length === 0,
		[listAllChannelSearch, channelSearchText]
	);

	const isSearching = isSearchingServer || isSearchingRemote;
	const emptyState = isSearching ? (
		<span className=" flex flex-row justify-center ">
			<SpinningIcon icon={MzIcons20.mzSpinner} className="text-[var(--mz-icon)]" />
		</span>
	) : (
		<span className=" flex flex-row justify-center ">{t('modal.noResults')}</span>
	);

	const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
		}
	};

	const allForwardAttachments = useMemo(() => {
		if (!isForwardAll) {
			return selectedMessage?.attachments || [];
		}

		const store = getStore();
		const state = store.getState();
		const channelMessageEntity =
			state.messages.channelMessages?.[(modeResponsive === ModeResponsive.MODE_CLAN ? currentChannelId : currentDmId) || ''];

		if (!channelMessageEntity) {
			return selectedMessage?.attachments || [];
		}

		const allMessageIds = channelMessageEntity.ids;
		const allMessagesEntities = channelMessageEntity.entities;
		const startIndex = allMessageIds.findIndex((id) => id === selectedMessage.id);

		const combineMessages: MessagesEntity[] = [];
		combineMessages.push(selectedMessage);

		let index = startIndex + 1;
		while (index < allMessageIds.length && allMessagesEntities?.[allMessageIds[index]]?.sender_id === selectedMessage?.user?.id) {
			combineMessages.push(allMessagesEntities?.[allMessageIds[index]]);
			index++;
		}
		const allAttachments = combineMessages.flatMap((msg) => msg.attachments || []);
		return allAttachments;
	}, [isForwardAll, selectedMessage?.id, selectedMessage?.attachments, modeResponsive, currentChannelId, currentDmId]);
	const { attachmentStats, previewAttachment } = useMemo(() => {
		const images: typeof allForwardAttachments = [];
		const videos: typeof allForwardAttachments = [];
		const files: typeof allForwardAttachments = [];
		let firstImage: (typeof allForwardAttachments)[0] | undefined;
		let firstVideo: (typeof allForwardAttachments)[0] | undefined;
		for (const attachment of allForwardAttachments) {
			if (isImageFileType(attachment.filetype)) {
				images.push(attachment);
				if (!firstImage) firstImage = attachment;
			} else if (isVideoFileType(attachment.filetype)) {
				videos.push(attachment);
				if (!firstVideo) firstVideo = attachment;
			} else if (isFileAttachment(attachment.filetype)) {
				files.push(attachment);
			}
		}

		const stats = {
			images,
			videos,
			files,
			imageCount: images.length > 99 ? '99+' : images.length,
			videoCount: videos.length > 99 ? '99+' : videos.length,
			fileCount: files.length > 99 ? '99+' : files.length
		};

		const preview = (() => {
			const attachment = firstImage || firstVideo;
			if (!attachment) return null;

			return {
				attachment,
				isVideo: isVideoFileType(attachment.filetype)
			};
		})();

		return { attachmentStats: stats, previewAttachment: preview };
	}, [allForwardAttachments]);

	// Forwarding a whole run of messages means the preview can belong to a sibling
	// of the selected one, so gate against whichever message actually carries it.
	const previewMessageId = previewAttachment?.attachment?.message_id;
	const previewChannelId = (modeResponsive === ModeResponsive.MODE_CLAN ? currentChannelId : currentDmId) || '';
	const previewOwnerMessage = useAppSelector((state) =>
		previewMessageId && previewMessageId !== selectedMessage?.id && previewChannelId
			? selectMessageByMessageId(state, previewChannelId, previewMessageId)
			: undefined
	);
	// The message being forwarded may still be uploading; requesting its CDN url
	// now would only cache a not-found.
	const isPreviewPresignPending = isAttachmentPresignPendingForMessage(previewAttachment?.attachment?.url, previewOwnerMessage ?? selectedMessage);

	return (
		<ModalLayout onClose={handleCloseModal}>
			<div
				className="mz-glass-elevated bg-theme-setting-primary border border-theme-primary w-[550px] text-theme-primary pt-4 rounded-xl"
				data-e2e={generateE2eId('modal.forward_message')}
			>
				<div>
					<h1 className=" text-xl font-semibold text-center">{t('modal.title')}</h1>
				</div>
				<div className="px-4 pt-4">
					<input
						type="text"
						className=" bg-theme-input outline-none w-full h-10 p-[10px] border-theme-primary text-base rounded-lg "
						placeholder={t('modal.searchPlaceholder')}
						onChange={(e) => setSearchText(e.target.value)}
						onKeyDown={(e) => handleInputKeyDown(e)}
						data-e2e={generateE2eId('modal.forward_message.input.search')}
					/>
					<div ref={listRef} onScroll={onScroll} className={`mt-4 mb-2 overflow-y-auto h-[300px] thread-scroll `}>
						{!normalizedSearchText.startsWith('@') && !normalizedSearchText.startsWith('#') ? (
							<>
								<ListSearchForwardMessage
									listSearch={normalizedSearchText ? totalsSearch : suggestionList}
									searchText={normalizedSearchText}
									selectedObjectIdSends={selectedObjectIdSends}
									handleToggle={handleToggle}
									keepOrder={!normalizedSearchText}
								/>
								{isNoResult && emptyState}
							</>
						) : (
							<>
								{normalizedSearchText.startsWith('@') && (
									<>
										<span className=" text-left opacity-60 text-[11px] pb-1 uppercase">{t('modal.searchFriendsUsers')}</span>
										<ListSearchForwardMessage
											listSearch={addPropsIntoListMember}
											searchText={searchText.slice(1)}
											selectedObjectIdSends={selectedObjectIdSends}
											handleToggle={handleToggle}
										/>
									</>
								)}
								{normalizedSearchText.startsWith('#') && (
									<>
										<span className=" text-left opacity-60 text-[11px] pb-1 uppercase">{t('modal.searchingChannel')}</span>
										<ListSearchForwardMessage
											listSearch={listAllChannelSearch}
											searchText={channelSearchText}
											selectedObjectIdSends={selectedObjectIdSends}
											handleToggle={handleToggle}
										/>
										{isNoChannelResult && emptyState}
									</>
								)}
							</>
						)}
					</div>
				</div>
				<div className="px-4">
					<div className="mb-2 flex items-center gap-2">
						<label htmlFor="clearAfter" className="text-xs uppercase font-semibold text-theme-primary">
							{t('modal.sharedContent')}
						</label>
					</div>

					<div className="bg-item-theme  p-3 flex items-center justify-between gap-3 border-l-4 border-[var(--text-theme-primary)]">
						<div className="flex-1 min-w-0">
							{selectedMessage?.content?.t && (
								<div className="max-h-12 overflow-hidden text-sm text-theme-primary mb-2 line-clamp-2">
									<MessageContent message={selectedMessage} />
								</div>
							)}

							{allForwardAttachments.length > 0 && (
								<div className="flex flex-col gap-1 text-xs text-theme-primary opacity-60">
									{attachmentStats.images.length > 0 && (
										<div className="flex items-center gap-1.5">
											<MezonIcon icon={MzIcons16.mzImageAdd} className="text-[var(--mz-icon)]" />
											<span>
												{attachmentStats.imageCount}{' '}
												{attachmentStats.images.length === 1 ? t('modal.image') : t('modal.images')}
											</span>
										</div>
									)}
									{attachmentStats.videos.length > 0 && (
										<div className="flex items-center gap-1.5">
											<MezonIcon icon={MzIcons16.mzPlay} className="text-[var(--mz-icon)]" />
											<span>
												{attachmentStats.videoCount}{' '}
												{attachmentStats.videos.length === 1 ? t('modal.video') : t('modal.videos')}
											</span>
										</div>
									)}
									{attachmentStats.files.length > 0 && (
										<div className="flex items-center gap-1.5">
											<MezonIcon icon={MzIcons16.mzFile} className="text-[var(--mz-icon)]" />
											<span>
												{attachmentStats.fileCount} {attachmentStats.files.length === 1 ? t('modal.file') : t('modal.files')}
											</span>
										</div>
									)}
								</div>
							)}
						</div>
						{previewAttachment && (
							<div className="relative w-20 h-20 rounded overflow-hidden bg-theme-input flex-shrink-0">
								{isPreviewPresignPending ? (
									<div className="w-full h-full" />
								) : previewAttachment.isVideo ? (
									<>
										<video src={previewAttachment.attachment.url} className="w-full h-full object-cover" />
										<div className="absolute inset-0 flex items-center justify-center bg-black/30 rounded-lg">
											<MezonIcon icon={MzIcons32.mzPlay} className="text-white" />
										</div>
									</>
								) : (
									<img
										src={previewAttachment.attachment.url}
										alt={previewAttachment.attachment.filename || 'attachment'}
										className="w-full h-full object-cover"
									/>
								)}
								{allForwardAttachments.length > 1 && (
									<div className="absolute bottom-1 right-1 bg-black/70 rounded-full w-6 h-6 flex items-center justify-center text-[10px] text-white font-semibold">
										+{allForwardAttachments.length - 1}
									</div>
								)}
							</div>
						)}
					</div>

					<div className="mt-4 mb-2 flex items-center justify-between">
						<label htmlFor="forwardMessage" className="text-xs uppercase font-semibold text-theme-primary">
							{t('modal.additionalMessage')}
						</label>
						{forwardMessage.length > MAX_FORWARD_MESSAGE_LENGTH - 200 && (
							<span
								className={`text-xs font-semibold ${
									isMessageTooLong ? 'text-red-500' : remainingChars < 100 ? 'text-yellow-500' : 'text-theme-secondary'
								}`}
							>
								{remainingChars}
							</span>
						)}
					</div>
					<input
						id="forwardMessage"
						className={`bg-theme-input outline-none w-full p-[10px] text-base rounded-lg resize-none ${
							isMessageTooLong ? 'border-2 border-red-500' : 'border-theme-primary'
						}`}
						placeholder={t('modal.additionalMessagePlaceholder')}
						value={forwardMessage}
						onChange={(e) => setForwardMessage(e.target.value)}
						maxLength={MAX_FORWARD_MESSAGE_LENGTH}
					/>
					<FooterButtonsModal
						onClose={handleCloseModal}
						sentToMessage={handleForward}
						t={t}
						hasSelectedDestination={selectedObjectIdSends.length > 0}
						selectedCount={selectedObjectIdSends.length}
						isMessageTooLong={isMessageTooLong}
						sendingProgress={sendingProgress}
					/>
				</div>
			</div>
		</ModalLayout>
	);
};
export default ForwardMessageModal;

type FooterButtonsModalProps = {
	onClose: () => void;
	sentToMessage: () => Promise<void>;
	t: (key: string, options?: Record<string, any>) => string;
	hasSelectedDestination: boolean;
	selectedCount: number;
	isMessageTooLong?: boolean;
	sendingProgress?: { current: number; total: number } | null;
};

const FooterButtonsModal = (props: FooterButtonsModalProps) => {
	const { onClose, sentToMessage, t, hasSelectedDestination, selectedCount, isMessageTooLong = false, sendingProgress } = props;
	const [loading, setLoading] = useState(false);

	const displayCount = selectedCount > 99 ? '99+' : selectedCount;

	const handleSend = async () => {
		setLoading(true);
		try {
			await sentToMessage();
		} finally {
			setLoading(false);
		}
	};

	const getButtonText = () => {
		if (sendingProgress) {
			return t('modal.sendingProgress', { current: sendingProgress.current, total: sendingProgress.total });
		}
		if (loading) {
			return t('modal.sending');
		}
		return `${t('modal.send')} ${selectedCount > 0 ? `(${displayCount})` : ''}`;
	};

	return (
		<div className="flex justify-end p-4 rounded-b gap-4">
			<button
				className="py-2 h-10 px-4 rounded-lg border-theme-primary hover:!underline focus:ring-transparent"
				type="button"
				onClick={onClose}
				disabled={loading}
				data-e2e={generateE2eId('modal.forward_message.button.cancel')}
			>
				{t('modal.cancel')}
			</button>
			<button
				onClick={handleSend}
				className="py-2 h-10 px-4 rounded text-white bg-bgSelectItem hover:!bg-bgSelectItemHover focus:ring-transparent disabled:opacity-50 disabled:cursor-not-allowed"
				disabled={loading || !hasSelectedDestination || isMessageTooLong}
				data-e2e={generateE2eId('modal.forward_message.button.send')}
			>
				{getButtonText()}
			</button>
		</div>
	);
};
