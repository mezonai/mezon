import type { DirectEntity, FriendsEntity } from '@mezon/store';
import { ChannelType } from 'mezon-js';

export type FriendSortOrder = 'recent' | 'name' | 'name-desc';

export type FriendListRow = { type: 'header'; key: 'recent' | 'others' } | { type: 'friend'; friend: FriendsEntity };

export interface BuildFriendRowsOptions {
	friends: FriendsEntity[];
	sortOrder: FriendSortOrder;
	dmFriendIds: string[];
	recentFriendIds: string[];
	withRecentLayer: boolean;
}

export const RECENT_FRIENDS_LIMIT = 5;

export const getDmFriendIds = (orderedDirects: DirectEntity[], currentUserId?: string): string[] => {
	const peerIds = new Set<string>();
	for (const direct of orderedDirects) {
		if (direct.type !== ChannelType.CHANNEL_TYPE_DM) continue;
		for (const userId of direct.user_ids ?? []) {
			if (userId && userId !== currentUserId) peerIds.add(userId);
		}
	}
	return [...peerIds];
};

export const compareFriendNames = (a: FriendsEntity, b: FriendsEntity): number => {
	const nameA = a.user?.display_name || a.user?.username || '';
	const nameB = b.user?.display_name || b.user?.username || '';
	return nameA.localeCompare(nameB);
};

export const buildFriendRows = ({ friends, sortOrder, dmFriendIds, recentFriendIds, withRecentLayer }: BuildFriendRowsOptions): FriendListRow[] => {
	const friendsByUserId = new Map(friends.map((friend) => [friend.user?.id || friend.id, friend]));
	if (sortOrder !== 'recent') {
		return [...friendsByUserId.values()]
			.sort(sortOrder === 'name' ? compareFriendNames : (a, b) => compareFriendNames(b, a))
			.map((friend): FriendListRow => ({ type: 'friend', friend }));
	}

	const dmFriends = [...new Set(dmFriendIds)].flatMap((id) => {
		const friend = friendsByUserId.get(id);
		return friend ? [friend] : [];
	});
	const dmFriendSet = new Set(dmFriends);
	const friendsWithoutDm = [...friendsByUserId.values()].filter((friend) => !dmFriendSet.has(friend));
	const interactionOrderedFriends = [...new Set([...recentFriendIds, ...dmFriendIds])].flatMap((id) => {
		const friend = friendsByUserId.get(id);
		return friend && dmFriendSet.has(friend) ? [friend] : [];
	});

	if (!withRecentLayer) {
		return [...interactionOrderedFriends, ...friendsWithoutDm].map((friend): FriendListRow => ({ type: 'friend', friend }));
	}

	const orderedFriends = [...dmFriends, ...friendsWithoutDm];
	const recentFriends = interactionOrderedFriends.slice(0, RECENT_FRIENDS_LIMIT);

	if (recentFriends.length === 0) {
		return orderedFriends.map((friend): FriendListRow => ({ type: 'friend', friend }));
	}

	const recentSet = new Set(recentFriends);
	const otherFriends = orderedFriends.filter((friend) => !recentSet.has(friend));

	const rows: FriendListRow[] = [{ type: 'header', key: 'recent' }, ...recentFriends.map((friend): FriendListRow => ({ type: 'friend', friend }))];

	if (otherFriends.length > 0) {
		rows.push({ type: 'header', key: 'others' });
		for (const friend of otherFriends) {
			rows.push({ type: 'friend', friend });
		}
	}

	return rows;
};
