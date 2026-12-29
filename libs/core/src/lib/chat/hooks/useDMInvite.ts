import {
	EStateFriend,
	channelMembersActions,
	inviteActions,
	selectAllChannels,
	selectAllDirectMessages,
	selectAllUserClans,
	selectBlockedUsers,
	selectFriendsEntities,
	useAppDispatch
} from '@mezon/store';
import type { ApiLinkInviteUser } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import React, { useEffect, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { useAuth } from '../../auth/hooks/useAuth';

export function useDMInvite(channelID?: string, includeClanMembers = false) {
	const dispatch = useAppDispatch();
	const dmGroupChatList = useSelector(selectAllDirectMessages);
	const { userId } = useAuth();
	const usersClan = useSelector(selectAllUserClans);
	const blockedUsers = useSelector(selectBlockedUsers);
	const allChannels = useSelector(selectAllChannels);
	const isChannelPrivate = allChannels.find((channel) => channel.channel_id === channelID)?.channel_private === 1;
	const friendList = useSelector(selectFriendsEntities);

	const listDMInvite = useMemo(() => {
		const listId = new Set<string>();
		const filteredListUserClan = dmGroupChatList.filter((item) => {
			const otherId = item.user_ids?.[0] || '';
			const friend = friendList[otherId];
			const hasBlockedUser = friend?.state === EStateFriend.BLOCK && (friend?.source_id === userId || friend.user?.id === userId);
			if (hasBlockedUser) {
				return false;
			}
			if (item.type === ChannelType.CHANNEL_TYPE_GROUP || (item.user_ids && item.user_ids.length > 1)) return true;
			if (item.user_ids && item.user_ids.length === 1) {
				if (!includeClanMembers && friend?.state !== EStateFriend.FRIEND) return false;
				if (item.type === ChannelType.CHANNEL_TYPE_DM) listId.add(otherId);
				return true;
			}
			return false;
		});

		Object.values(friendList).forEach((friend) => {
			const hasBlockedUser = friend?.state === EStateFriend.BLOCK && (friend?.source_id === userId || friend.user?.id === userId);
			if (hasBlockedUser || !friend.user?.username || listId.has(friend.user.id || '')) {
				return;
			}
			if (!includeClanMembers && friend.state !== EStateFriend.FRIEND) return;
			filteredListUserClan.push({
				id: friend.user?.id || '',
				user_ids: [friend.user?.id || ''],
				usernames: [friend.user?.username || ''],
				channel_label: friend.user?.display_name || friend.user?.username || '',
				avatars: [friend.user?.avatar_url || ''],
				type: ChannelType.CHANNEL_TYPE_DM
			});
			listId.add(friend.user?.id || '');
		});
		if (includeClanMembers) {
			const blocked = new Set(blockedUsers.map((user) => user.id));
			for (const member of usersClan) {
				if (!member.id || member.id === userId || listId.has(member.id) || blocked.has(member.id)) continue;
				filteredListUserClan.push({
					id: member.id,
					user_ids: [member.id],
					usernames: [member.user?.username || ''],
					channel_label: member.clan_nick || member.user?.display_name || member.user?.username || '',
					avatars: [member.clan_avatar || member.user?.avatar_url || ''],
					type: ChannelType.CHANNEL_TYPE_DM
				});
			}
		}
		return filteredListUserClan;
	}, [channelID, dmGroupChatList, usersClan, isChannelPrivate, friendList, includeClanMembers, blockedUsers, userId]);

	const createLinkInviteUser = React.useCallback(
		async (clan_id: string, channel_id: string, expiry_time: number) => {
			const action = await dispatch(
				inviteActions.createLinkInviteUser({
					clan_id,
					channel_id,
					expiry_time
				})
			);
			const payload = action.payload as ApiLinkInviteUser;
			return payload;
		},
		[dispatch]
	);

	useEffect(() => {
		if (channelID)
			dispatch(
				channelMembersActions.fetchChannelMembers({ clanId: '', channelId: channelID || '', channelType: ChannelType.CHANNEL_TYPE_CHANNEL })
			);
	}, [channelID, dispatch]);

	return useMemo(
		() => ({
			listDMInvite,
			createLinkInviteUser
		}),
		[listDMInvite, createLinkInviteUser]
	);
}
