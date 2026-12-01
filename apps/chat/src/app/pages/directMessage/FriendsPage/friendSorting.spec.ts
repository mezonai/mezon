import type { DirectEntity, FriendsEntity } from '@mezon/store';
import { ChannelType } from 'mezon-js';
import { RECENT_FRIENDS_LIMIT, buildFriendRows, getDmFriendIds } from './friendSorting';

jest.mock('mezon-js-protobuf', () => ({}));

const makeFriend = (id: string, overrides: Partial<FriendsEntity> = {}): FriendsEntity => ({
	id,
	state: 0,
	source_id: 'me',
	user: {
		id,
		username: `user_${id}`,
		display_name: `User ${id}`
	},
	...overrides
});

const makeDirect = (id: string, overrides: Partial<DirectEntity> = {}): DirectEntity => ({
	id,
	channel_id: id,
	type: ChannelType.CHANNEL_TYPE_DM,
	user_ids: ['me', 'u1'],
	...overrides
});

describe('getDmFriendIds', () => {
	it('keeps sidebar order, excludes groups and self, deduplicates peers, and includes empty DMs', () => {
		expect(
			getDmFriendIds(
				[
					makeDirect('alo', { user_ids: ['me', 'alo123'] }),
					makeDirect('group', { type: ChannelType.CHANNEL_TYPE_GROUP, user_ids: ['me', 'group-user'] }),
					makeDirect('ha', { user_ids: ['ha-anh-sao'] }),
					makeDirect('alo-again', { user_ids: ['alo123'] }),
					makeDirect('self', { user_ids: ['me'] }),
					makeDirect('empty-users', { user_ids: [] })
				],
				'me'
			)
		).toEqual(['alo123', 'ha-anh-sao']);
	});
});

describe('buildFriendRows', () => {
	const friendRows = (friends: FriendsEntity[]) => friends.map((friend) => ({ type: 'friend', friend }));

	it.each(['recent', 'name'] as const)('refills Recent after unfriending without duplicates, sorted by %s', (sortOrder) => {
		const friends = Array.from({ length: 7 }, (_, index) => makeFriend(`friend_${index}`));
		const recentFriendIds = friends.map((friend) => friend.id);
		const remainingFriends = friends.filter((friend) => friend.id !== friends[0].id);
		expect(buildFriendRows({ friends: remainingFriends, sortOrder, recentFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows(friends.slice(1, 6)),
			{ type: 'header', key: 'others' },
			...friendRows([friends[6]])
		]);
	});

	it('includes empty 1-1 DMs and excludes groups and non-friends before taking five', () => {
		const empty = makeFriend('empty');
		const messaged = makeFriend('messaged');
		const other = makeFriend('other');
		const recentFriendIds = getDmFriendIds(
			[
				makeDirect('stranger', { user_ids: ['not-a-friend'] }),
				makeDirect('empty', { user_ids: ['empty'] }),
				makeDirect('group', { type: ChannelType.CHANNEL_TYPE_GROUP, user_ids: ['other'] }),
				makeDirect('messaged', { user_ids: ['messaged'], last_sent_message: { id: 'old', timestamp_seconds: 1 } })
			],
			'me'
		);
		expect(buildFriendRows({ friends: [other, messaged, empty], sortOrder: 'recent', recentFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([empty, messaged]),
			{ type: 'header', key: 'others' },
			...friendRows([other])
		]);
	});

	it('returns the displaced sixth friend to its API position among other friends', () => {
		const recent = Array.from({ length: 5 }, (_, index) => makeFriend(`recent_${index}`));
		const before = makeFriend('z_before', { update_time: '2000-01-01T00:00:00Z' });
		const after = makeFriend('a_after', { update_time: '2026-01-01T00:00:00Z' });
		const promoted = makeFriend('friend-record', { user: { id: 'new-peer', username: 'new-peer' } });
		const friends = [before, ...recent, after, promoted];
		const recentFriendIds = recent.map((friend) => friend.id);
		const buildRows = (ids: string[]) => buildFriendRows({ friends, sortOrder: 'recent', recentFriendIds: ids, withRecentLayer: true });
		expect(buildRows(recentFriendIds)).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows(recent),
			{ type: 'header', key: 'others' },
			...friendRows([before, after, promoted])
		]);
		expect(buildRows(['new-peer', ...recentFriendIds])).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([promoted, ...recent.slice(0, 4)]),
			{ type: 'header', key: 'others' },
			...friendRows([before, recent[4], after])
		]);
		expect(friends).toEqual([before, ...recent, after, promoted]);
	});

	it.each(['recent', 'name'] as const)('keeps all friends visible without eligible DMs, sorted by %s', (sortOrder) => {
		const first = makeFriend('zulu', { update_time: '2000-01-01T00:00:00Z' });
		const second = makeFriend('alpha', { update_time: '2026-01-01T00:00:00Z' });
		expect(buildFriendRows({ friends: [first, second], sortOrder, recentFriendIds: [], withRecentLayer: true })).toEqual(
			friendRows(sortOrder === 'name' ? [second, first] : [first, second])
		);
	});

	it('caps Recent at five and preserves API order unless alphabetical sorting is selected', () => {
		const friends = Array.from({ length: 12 }, (_, index) => makeFriend(`friend_${String(index + 1).padStart(2, '0')}`));
		const noDm = makeFriend('a_no_dm');
		const input = [...friends, noDm];
		const recentFriendIds = [...friends].reverse().map((friend) => friend.id);
		const expectedRecent = [...friends].reverse().slice(0, RECENT_FRIENDS_LIMIT);
		const defaultRows = buildFriendRows({ friends: input, sortOrder: 'recent', recentFriendIds, withRecentLayer: true });
		expect(defaultRows).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows(expectedRecent),
			{ type: 'header', key: 'others' },
			...friendRows([...friends.slice(0, 7), noDm])
		]);
		expect(buildFriendRows({ friends: input, sortOrder: 'name', recentFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows(expectedRecent),
			{ type: 'header', key: 'others' },
			...friendRows([noDm, ...friends.slice(0, 7)])
		]);
		expect(input).toEqual([...friends, noDm]);
	});

	it('keeps friends without DMs in API order even when Recent has fewer than five', () => {
		const first = makeFriend('zulu');
		const recent = makeFriend('recent');
		const last = makeFriend('alpha');
		expect(buildFriendRows({ friends: [first, recent, last], sortOrder: 'recent', recentFriendIds: [recent.id], withRecentLayer: true })).toEqual(
			[{ type: 'header', key: 'recent' }, ...friendRows([recent]), { type: 'header', key: 'others' }, ...friendRows([first, last])]
		);
	});

	it('omits empty headers and deduplicates Recent', () => {
		const friends = [makeFriend('first'), makeFriend('second')];
		expect(buildFriendRows({ friends, sortOrder: 'recent', recentFriendIds: ['second', 'second', 'first'], withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([friends[1], friends[0]])
		]);
		expect(buildFriendRows({ friends: [], sortOrder: 'recent', recentFriendIds: [], withRecentLayer: true })).toEqual([]);
	});

	it.each(['recent', 'name'] as const)('keeps search results flat and uses the chosen order: %s', (sortOrder) => {
		const first = makeFriend('zulu');
		const second = makeFriend('alpha');
		expect(buildFriendRows({ friends: [first, second], sortOrder, recentFriendIds: [second.id], withRecentLayer: false })).toEqual(
			friendRows(sortOrder === 'name' ? [second, first] : [first, second])
		);
	});
});
