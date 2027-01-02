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
import type { ProcessedUser } from './dataHelper';
import { processUserData } from './dataHelper';
export type ModalParam = {
	url: string;
	channelID?: string;
	includeClanMembers?: boolean;
	isInviteExternalCalling?: boolean;
	inviteOgp?: SendInviteOgpPreview | null;
	inviteQrBlob?: () => Promise<Blob | null>;
};
const ListMemberInvite = (props: ModalParam) => {
	const { t } = useTranslation('invitation');
	const { isInviteExternalCalling = false } = props;
	const { listDMInvite } = useDMInvite(props.channelID, props.includeClanMembers);
	const [searchTerm, setSearchTerm] = useState('');
	const [sendIds, setSendIds] = useState<Record<string, boolean>>({});
	const blockedUsers = useSelector(selectBlockedUsers);
	const { userId } = useAuth();
	const { users: remoteUsers, saveSelectedUsers } = useRemoteClanMembers(props.includeClanMembers ? searchTerm : '');

	const [filteredListDMBySearch, setFilterListSearch] = useState<DirectEntity[] | undefined>(listDMInvite);

	const handleFilterListSearch = useCallback(() => {
		const needle = searchNeedle(searchTerm);
		if (!needle || !listDMInvite) {
			setFilterListSearch(listDMInvite);
			return;
		}

		const listSearch = serverRowsFor(
			{
				needle: '',
				users: listDMInvite.map((dmGroup) => ({
					dmGroup,
					display_name: dmGroup.channel_label,
					username: dmGroup.usernames?.toString()
				}))
			},
			needle
		).map((entry) => entry.dmGroup);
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
		return rankByMatch([...shownRows, ...foundRows], searchNeedle(searchTerm), (dm) => [dm.channel_label, dm.usernames?.toString()]);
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
		if (!dmGroup?.id && !dmGroup?.channel_id) return;
		setSendIds((ids) => ({
			...ids,
			...(dmGroup.id ? { [dmGroup.id]: true } : {}),
			...(dmGroup.channel_id ? { [dmGroup.channel_id]: true } : {})
		}));
	};

	useEffect(() => {
		setSendIds({});
	}, [props.url]);

	const dmGroupChatList = useAppSelector(selectAllDirectMessages);
	const membersClan = useSelector(selectAllMembersInClan);
	const friends = useSelector(selectAllFriends);

	const externalOrderRef = useRef<{ url: string; order: Map<string, number> }>({ url: props.url, order: new Map() });
	const dataUserToInvite = useMemo(() => {
		if (externalOrderRef.current.url !== props.url) {
			externalOrderRef.current = { url: props.url, order: new Map() };
		}
		const orderMap = externalOrderRef.current.order;
		const userData = processUserData(membersClan as UsersClanEntity[], dmGroupChatList as DirectEntity[], friends as FriendsEntity[], userId);
		const blockedUserIds = new Set(blockedUsers?.map((user) => user.id).filter(Boolean));
		const seenIds = new Set<string>();
		const filtered: ProcessedUser[] = [];
		for (const user of userData) {
			const id = user?.id;
			if (!id || id === userId || blockedUserIds.has(id) || seenIds.has(id)) continue;
			seenIds.add(id);
			if (!orderMap.has(id)) {
				orderMap.set(id, orderMap.size);
			}
			filtered.push(user);
		}
		filtered.sort((a, b) => (orderMap.get(a.id as string) ?? 0) - (orderMap.get(b.id as string) ?? 0));
		return filtered;
	}, [props.url, membersClan, dmGroupChatList, friends, blockedUsers, userId]);
	const filteredDataToInvite = useMemo(() => {
		if (!searchTerm) {
			return dataUserToInvite;
		}

		const needle = searchTerm.toLowerCase();
		return dataUserToInvite.filter(
			(item) =>
				item?.username?.toLowerCase().includes(needle) ||
				item?.clan_nick?.toLowerCase().includes(needle) ||
				item?.display_name?.toLowerCase().includes(needle)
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
							filteredDataToInvite.map((user) => (
								<ListMemberInviteItem
									dmGroup={undefined}
									user={user as UsersClanEntity}
									key={user.id}
									url={props.url}
									inviteOgp={props.inviteOgp}
									inviteQrBlob={props.inviteQrBlob}
									onSend={handleSend}
									isSent={Boolean((user.id && sendIds[user.id]) || (user.dmId && sendIds[user.dmId]))}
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
								inviteQrBlob={props.inviteQrBlob}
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
