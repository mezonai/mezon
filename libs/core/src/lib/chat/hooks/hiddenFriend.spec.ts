import React from 'react';
import { act, create } from 'react-test-renderer';
import { useDMInvite } from './useDMInvite';
import { useFriends } from './useFriends';

let mockDirectMessages: Array<Record<string, unknown>> = [];
let mockFriends: Array<Record<string, unknown>> | Record<string, Record<string, unknown>> = [
	{ id: 'ann', state: 0, user: { id: 'ann', username: 'ann', display_name: 'Ann' } },
	{ id: 'bob', state: 1, user: { id: 'bob', username: '', display_name: 'Hidden user' } }
];
let mockMembers: Array<Record<string, unknown>> = [{ id: 'bob', user: { id: 'bob', username: 'bob.tran', display_name: 'Bob Tran' } }];
let mockBlockedUsers: Array<Record<string, unknown>> = [];
const mockDispatch = jest.fn();
jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, MY_PENDING: 1, OTHER_PENDING: 2, BLOCK: 3 },
		channelMembersActions: { fetchChannelMembers: jest.fn() },
		friendsActions: { sendRequestDeleteFriend: (body: unknown) => body },
		selectAllChannels: () => [],
		selectAllDirectMessages: () => mockDirectMessages,
		selectAllFriends: () => (Array.isArray(mockFriends) ? mockFriends : Object.values(mockFriends)),
		selectAllUserClans: () => mockMembers,
		selectBlockedUsers: () => mockBlockedUsers,
		selectAddFriendRequestLoading: () => false,
		selectCurrentUserId: () => 'me',
		selectDmGroupCurrentId: () => '',
		selectFriendsEntities: () => mockFriends,
		selectMemberByGroupId: () => [],
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 } }));
jest.mock('react-redux', () => ({ useSelector: (selector: () => unknown) => selector() }));
jest.mock('../../auth/hooks/useAuth', () => ({ useAuth: () => ({ userId: 'me' }) }));

function run<T>(hook: () => T): T {
	let result!: T;
	const Harness = () => {
		result = hook();
		return null;
	};
	act(() => {
		create(React.createElement(Harness));
	});
	return result;
}

it('invites a hidden person under the name the clan shows, never as a hidden row', () => {
	expect(run(() => useDMInvite(undefined, true)).listDMInvite.map((row) => row.channel_label)).toEqual(['Ann', 'Bob Tran']);
	expect(run(() => useDMInvite()).listDMInvite.map((row) => row.channel_label)).toEqual(['Ann']);
});

it('does not offer a hidden person for a group', () => {
	const { filteredFriends } = run(() => useFriends());

	expect(filteredFriends('').map((friend) => friend.id)).toEqual(['ann']);
	expect(filteredFriends('', true).map((friend) => friend.id)).toEqual(['ann']);
});

it('cancels a request to a hidden person by the id alone', () => {
	run(() => useFriends()).deleteFriend('', 'bob');
	expect(mockDispatch).toHaveBeenCalledWith({ usernames: [], ids: ['bob'] });
});

it('limits clan invitations to friends and groups while keeping existing DM rows, and leaves private channel invitations as they are', () => {
	mockDirectMessages = [
		{ id: 'dm-friend-in', user_ids: ['f-in'], usernames: ['fin'], channel_label: 'Friend In Clan', type: 3 },
		{ id: 'dm-stranger', user_ids: ['stranger'], usernames: ['stranger'], channel_label: 'Stranger DM', type: 3 },
		{ id: 'dm-pending', user_ids: ['pend'], usernames: ['pend'], channel_label: 'Pending DM', type: 3 },
		{ id: 'dm-blocked', user_ids: ['blk'], usernames: ['blk'], channel_label: 'Blocked DM', type: 3 },
		{ id: 'grp-1', user_ids: ['f-in', 'stranger'], channel_label: 'Team Group', type: 2 }
	];
	mockFriends = {
		'f-in': { id: 'f-in', state: 0, user: { id: 'f-in', username: 'fin', display_name: 'Friend In Clan' } },
		'f-out': { id: 'f-out', state: 0, user: { id: 'f-out', username: 'fout', display_name: 'Friend Outside' } },
		pend: { id: 'pend', state: 1, user: { id: 'pend', username: 'pend', display_name: 'Pending User' } },
		blk: { id: 'blk', state: 3, source_id: 'me', user: { id: 'blk', username: 'blk', display_name: 'Blocked User' } }
	};
	mockMembers = [
		{ id: 'f-in', user: { id: 'f-in', username: 'fin', display_name: 'Friend In Clan' } },
		{ id: 'member', user: { id: 'member', username: 'member', display_name: 'Clan Member' } }
	];
	mockBlockedUsers = [{ id: 'blk' }];

	const clanInvite = run(() => useDMInvite()).listDMInvite;
	expect(clanInvite.map((row) => row.id)).toEqual(['dm-friend-in', 'grp-1', 'f-out']);

	const privateInvite = run(() => useDMInvite(undefined, true)).listDMInvite;
	expect(privateInvite.map((row) => row.id)).toEqual(['dm-friend-in', 'dm-stranger', 'dm-pending', 'grp-1', 'f-out', 'member']);
});
