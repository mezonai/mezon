import { expect, it, jest } from '@jest/globals';
import { processUserData } from './dataHelper';

jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 2, CHANNEL_TYPE_DM: 3 } }));

it('offers a friend but not a person who is still hidden', () => {
	const friends = [
		{ id: 'ann', user: { id: 'ann', username: 'ann' } },
		{ id: 'bob', user: { id: 'bob', username: '', display_name: 'Hidden user' } }
	] as Parameters<typeof processUserData>[2];

	expect(processUserData([], [], friends).map((user) => user.id)).toEqual(['ann']);
});

it('excludes currentUserId across clan members, DMs, and friends, and excludes non-accepted friend states', () => {
	const members = [
		{ id: 'me', user: { id: 'me', username: 'me' } },
		{ id: 'peer', user: { id: 'peer', username: 'peer' } }
	] as Parameters<typeof processUserData>[0];
	const directs = [
		{ id: 'dm-self', type: 3, user_ids: ['me'], usernames: ['me'] },
		{ id: 'dm-peer', type: 3, user_ids: ['peer'], usernames: ['peer'] },
		{ id: 'group-1', channel_id: 'group-1', type: 2, user_ids: ['me', 'peer'], usernames: ['me', 'peer'], channel_label: 'Team' }
	] as Parameters<typeof processUserData>[1];
	const friends = [
		{ id: 'me', state: 0, user: { id: 'me', username: 'me' } },
		{ id: 'accepted', state: 0, user: { id: 'accepted', username: 'accepted' } },
		{ id: 'incoming', state: 1, user: { id: 'incoming', username: 'incoming' } },
		{ id: 'outgoing', state: 2, user: { id: 'outgoing', username: 'outgoing' } },
		{ id: 'blocked', state: 3, user: { id: 'blocked', username: 'blocked' } }
	] as Parameters<typeof processUserData>[2];

	expect(processUserData(members, directs, friends, 'me').map((user) => user.id)).toEqual(['accepted', 'peer', 'group-1']);
});
