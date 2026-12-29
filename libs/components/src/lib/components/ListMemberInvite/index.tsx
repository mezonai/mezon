import type { SendInviteOgpPreview } from '@mezon/core';
import { useAuth, useDMInvite } from '@mezon/core';
import type { DirectEntity, FriendsEntity } from '@mezon/store';
import { selectAllDirectMessages, selectAllFriends, selectAllMembersInClan, selectBlockedUsers, useAppSelector } from '@mezon/store';
import { generateE2eId, type UsersClanEntity } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import type { ChangeEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useThrottledCallback } from 'use-debounce';
import { rankByMatch, searchNeedle, serverRowsFor } from '../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { useRemoteClanMembers } from '../ChannelSetting/Component/useRemoteClanMembers';
import ListMemberInviteItem from './ListMemberInviteItem';
import { processUserData } from './dataHelper';
export type ModalParam = {
	url: string;
	channelID?: string;
	includeClanMembers?: boolean;
	isInviteExternalCalling?: boolean;
	inviteOgp?: SendInviteOgpPreview | null;
};
const ListMemberInvite = (props: ModalParam) => {
	const { t } = useTranslation('invitation');
	const { isInviteExternalCalling = false } = props;
	const { listDMInvite } = useDMInvite(props.channelID, props.includeClanMembers);
	const [searchTerm, setSearchTerm] = useState('');
	const [sendIds, setSendIds] = useState<Record<string, boolean>>({});
	const blockedUsers = useSelector(selectBlockedUsers);
	const { userId } = useAuth();
	const searchNeedleValue = searchNeedle(searchTerm);
	const hasLocalUserMatch = useMemo(() => {
		if (!props.includeClanMembers || !searchNeedleValue) return false;
		const skippedIds = new Set([userId, ...(blockedUsers ?? []).map((user) => user.id)]);
		const localUsers = (listDMInvite ?? [])
			.filter((dm) => dm.type !== ChannelType.CHANNEL_TYPE_GROUP && !skippedIds.has(dm.user_ids?.[0] || dm.id))
			.map((dm) => ({
				display_name: dm.channel_label,
				username: dm.usernames?.toString()
			}));
		return serverRowsFor({ needle: '', users: localUsers }, searchNeedleValue).length > 0;
	}, [props.includeClanMembers, searchNeedleValue, listDMInvite, blockedUsers, userId]);
	const { users: remoteUsers, saveSelectedUsers } = useRemoteClanMembers(props.includeClanMembers ? searchTerm : '', {
		hasLocalMatch: hasLocalUserMatch
	});

	const [filteredListDMBySearch, setFilterListSearch] = useState<DirectEntity[] | undefined>(listDMInvite);

	const handleFilterListSearch = useCallback(() => {
		if (!searchTerm.trim()) {
			setFilterListSearch(listDMInvite);
			return;
		}

		const listSearch = listDMInvite?.filter((dmGroup: any) => {
			if (dmGroup.usernames?.toString()?.toLowerCase().includes(searchTerm.toLowerCase())) {
				return dmGroup.usernames?.toString()?.toLowerCase().includes(searchTerm.toLowerCase());
			}
			return dmGroup.channel_label?.toLowerCase().includes(searchTerm.toLowerCase());
		});
		setFilterListSearch(listSearch);
	}, [searchTerm, listDMInvite]);

	useEffect(() => {
		if (!searchTerm.trim()) {
			setFilterListSearch(listDMInvite);
		} else {
			handleFilterListSearch();
		}
	}, [listDMInvite, searchTerm, handleFilterListSearch]);

	const shownListDM = useMemo(() => {
		const shownRows = filteredListDMBySearch ?? [];
		const shownIds = new Set(shownRows.map((dm) => dm.id));
		const skippedIds = new Set([userId, ...(blockedUsers ?? []).map((user) => user.id)]);
		const rowsByUser = new Map(listDMInvite.filter((dm) => dm.type !== ChannelType.CHANNEL_TYPE_GROUP).map((dm) => [dm.user_ids?.[0], dm]));
		const foundRows = remoteUsers
			.filter((user) => user.id && !skippedIds.has(user.id))
			.map<DirectEntity>(
				(user) =>
					rowsByUser.get(user.id) ?? {
						id: user.id as string,
						user_ids: [user.id as string],
						usernames: [user.username || ''],
						channel_label: user.clan_nick || user.display_name || user.username,
						avatars: [user.clan_avatar || user.avatar_url || ''],
						type: ChannelType.CHANNEL_TYPE_DM
					}
			)
			.filter((dm) => !shownIds.has(dm.id));
		if (!foundRows.length) return filteredListDMBySearch;
		return rankByMatch([...shownRows, ...foundRows], searchTerm, (dm) => [dm.channel_label, dm.usernames?.toString()]);
	}, [filteredListDMBySearch, listDMInvite, remoteUsers, blockedUsers, userId, searchTerm]);

	const throttledSetSearchTerm = useThrottledCallback(handleFilterListSearch, 300);
	const handleInputChange = useCallback(
		(e: ChangeEvent<HTMLInputElement>) => {
			setSearchTerm(e.target.value);
			throttledSetSearchTerm();
		},
		[throttledSetSearchTerm]
	);

	const handleSend = (dmGroup?: DirectEntity) => {
		if (dmGroup) {
			const ids = dmGroup.user_ids?.length ? dmGroup.user_ids : dmGroup.id ? [dmGroup.id] : [];
			if (ids.length > 0) {
				saveSelectedUsers?.(ids);
			}
		}
		if (!dmGroup?.id) return;
		setSendIds((ids) => {
			return {
				...ids,
				[dmGroup.id]: true
			};
		});
	};

	useEffect(() => {
		setSendIds({});
	}, [props.url]);

	const dmGroupChatListRef = useRef(useAppSelector(selectAllDirectMessages));
	///
	const membersClan = useSelector(selectAllMembersInClan);
	const dmGroupChatList = dmGroupChatListRef.current;
	const friends = useSelector(selectAllFriends);

	const dataUserToInvite = useMemo(() => {
		const userData = processUserData(membersClan as UsersClanEntity[], dmGroupChatList as DirectEntity[], friends as FriendsEntity[]);
		const blockedUserIds = new Set(blockedUsers?.map((user) => user.id).filter(Boolean));
		return userData.filter((user) => user?.id && !blockedUserIds.has(user.id));
	}, [membersClan, dmGroupChatList, friends, blockedUsers]);
	const filteredDataToInvite = useMemo(() => {
		if (!searchTerm) {
			return dataUserToInvite;
		}

		return dataUserToInvite.filter(
			(item) =>
				item?.username?.toLowerCase().includes(searchTerm?.toLowerCase()) ||
				item?.clan_nick?.toLowerCase().includes(searchTerm?.toLowerCase())
		);
	}, [searchTerm, dataUserToInvite]);

	return (
		<>
			<input
				type="text"
				value={searchTerm}
				onChange={handleInputChange}
				placeholder={t('searchPlaceholder')}
				className="w-full h-10 mb-1 bg-theme-input  border-theme-primary rounded-lg px-[16px] py-[13px] text-[14px] outline-none"
				data-e2e={generateE2eId('clan_page.modal.invite_people.search_input')}
			/>
			<div className={`py-[10px] cursor-default overflow-y-auto max-h-[200px] overflow-x-hidden thread-scroll `}>
				{isInviteExternalCalling ? (
					<div className="flex flex-col gap-3">
						{filteredDataToInvite?.length > 0 ? (
							filteredDataToInvite.map((user, index) => (
								<ListMemberInviteItem
									dmGroup={undefined}
									user={user as UsersClanEntity}
									key={`${index}${user.id}`}
									url={props.url}
									inviteOgp={props.inviteOgp}
									onSend={handleSend}
									isSent={!!sendIds[user.id as string]}
									isExternalCalling={true}
									usersInviteExternal={user}
								/>
							))
						) : (
							<span>{t('noResults')}</span>
						)}
					</div>
				) : listDMInvite ? (
					<div className="flex flex-col gap-3">
						{shownListDM?.map((dmGroup) => (
							<ListMemberInviteItem
								dmGroup={dmGroup}
								key={dmGroup.id}
								url={props.url}
								inviteOgp={props.inviteOgp}
								onSend={handleSend}
								isSent={!!sendIds[dmGroup.id]}
							/>
						))}
					</div>
				) : null}
			</div>
			<hr className="border-t-theme-primary rounded-t " />
		</>
	);
};

export default ListMemberInvite;
