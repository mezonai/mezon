import React from 'react';
import { act, create } from 'react-test-renderer';
import { useDMInvite } from './useDMInvite';
import { useFriends } from './useFriends';

const mockFriends = [
	{ id: 'ann', state: 0, user: { id: 'ann', username: 'ann', display_name: 'Ann' } },
	{ id: 'bob', state: 1, user: { id: 'bob', username: '', display_name: 'Hidden user' } }
];
const mockMembers = [{ id: 'bob', user: { id: 'bob', username: 'bob.tran', display_name: 'Bob Tran' } }];
const mockDispatch = jest.fn();
jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, BLOCK: 3 },
		friendsActions: { sendRequestDeleteFriend: (body: unknown) => body },
		selectAllChannels: () => [],
		selectAllDirectMessages: () => [],
		selectAllFriends: () => mockFriends,
		selectAllUserClans: () => mockMembers,
		selectBlockedUsers: () => [],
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
