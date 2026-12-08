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

	it.each(['recent', 'name', 'name-desc'] as const)('refills Recent after unfriending without duplicates, sorted by %s', (sortOrder) => {
		const friends = Array.from({ length: 7 }, (_, index) => makeFriend(`friend_${index}`));
		const dmFriendIds = friends.map((friend) => friend.id);
		const remainingFriends = friends.filter((friend) => friend.id !== friends[0].id);
		expect(buildFriendRows({ friends: remainingFriends, sortOrder, dmFriendIds, recentFriendIds: dmFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows(friends.slice(1, 6)),
			{ type: 'header', key: 'others' },
			...friendRows([friends[6]])
		]);
	});

	it('takes five friends in interaction order and lists remaining DM friends in API order before friends without DMs', () => {
		const friends = Array.from({ length: 8 }, (_, index) => makeFriend(`friend_${index}`));
		const noDm = makeFriend('no-dm');
		const groupOnly = makeFriend('group-only');
		const directs = friends.map((friend) => makeDirect(friend.id, { user_ids: ['me', friend.id] }));
		const strangerDm = makeDirect('stranger', { user_ids: ['not-a-friend'] });
		const groupDm = makeDirect('group', { type: ChannelType.CHANNEL_TYPE_GROUP, user_ids: ['me', groupOnly.id] });
		const dmFriendIds = getDmFriendIds(
			[strangerDm, directs[1], directs[7], groupDm, directs[5], directs[2], directs[3], directs[0], directs[6], directs[4]],
			'me'
		);
		const recentFriendIds = getDmFriendIds(
			[groupDm, strangerDm, directs[7], directs[2], directs[0], directs[6], directs[4], directs[3], directs[5], directs[1]],
			'me'
		);
		const input = [...friends].reverse().concat(noDm, groupOnly);

		expect(buildFriendRows({ friends: input, sortOrder: 'recent', dmFriendIds, recentFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([friends[7], friends[2], friends[0], friends[6], friends[4]]),
			{ type: 'header', key: 'others' },
			...friendRows([friends[1], friends[5], friends[3], noDm, groupOnly])
		]);
		expect(RECENT_FRIENDS_LIMIT).toBe(5);
		expect(input).toEqual([...friends].reverse().concat(noDm, groupOnly));
	});

	it('includes empty 1-1 DMs in Recent and keeps group-only friends and friends without DMs in Others', () => {
		const empty = makeFriend('empty');
		const messaged = makeFriend('messaged');
		const groupOnly = makeFriend('group-only');
		const noDm = makeFriend('no-dm');
		const dmFriendIds = getDmFriendIds(
			[
				makeDirect('stranger', { user_ids: ['not-a-friend'] }),
				makeDirect('empty', { user_ids: ['empty'] }),
				makeDirect('group', { type: ChannelType.CHANNEL_TYPE_GROUP, user_ids: [groupOnly.id] }),
				makeDirect('messaged', { user_ids: ['messaged'], last_sent_message: { id: 'old', timestamp_seconds: 1 } })
			],
			'me'
		);
		expect(
			buildFriendRows({
				friends: [noDm, groupOnly, messaged, empty],
				sortOrder: 'recent',
				dmFriendIds,
				recentFriendIds: dmFriendIds,
				withRecentLayer: true
			})
		).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([empty, messaged]),
			{ type: 'header', key: 'others' },
			...friendRows([noDm, groupOnly])
		]);
	});

	it('returns a displaced recent friend to its DM API position among Others', () => {
		const recent = Array.from({ length: 5 }, (_, index) => makeFriend(`recent_${index}`));
		const before = makeFriend('z_before');
		const after = makeFriend('a_after');
		const promoted = makeFriend('friend-record', { user: { id: 'new-peer', username: 'new-peer' } });
		const friends = [after, promoted, ...recent, before];
		const dmFriendIds = [before.id, ...recent.map((friend) => friend.id), after.id, 'new-peer'];
		const recentFriendIds = [...recent.map((friend) => friend.id), after.id, before.id, 'new-peer'];
		const buildRows = (ids: string[]) =>
			buildFriendRows({ friends, sortOrder: 'recent', dmFriendIds, recentFriendIds: ids, withRecentLayer: true });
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
	});

	it.each(['recent', 'least', 'name', 'name-desc'] as const)(
		'lists all friends without headers when none has a 1-1 DM, sorted by %s',
		(sortOrder) => {
			const alpha = makeFriend('alpha');
			const bravo = makeFriend('bravo');
			const charlie = makeFriend('charlie');
			const expected = {
				recent: [bravo, charlie, alpha],
				least: [bravo, charlie, alpha],
				name: [alpha, bravo, charlie],
				'name-desc': [charlie, bravo, alpha]
			};
			expect(
				buildFriendRows({
					friends: [bravo, charlie, alpha],
					sortOrder,
					dmFriendIds: ['stranger'],
					recentFriendIds: ['stranger'],
					withRecentLayer: true
				})
			).toEqual(friendRows(expected[sortOrder]));
		}
	);

	it.each([true, false])('puts friends without DMs first, then reverses interaction order for least (withRecentLayer: %s)', (withRecentLayer) => {
		const newest = makeFriend('friend-record', { user: { id: 'newest-peer', username: 'newest' } });
		const older = Array.from({ length: 6 }, (_, index) => makeFriend(`older_${index}`));
		const noDm = makeFriend('no-dm');
		const friends = [older[2], older[5], newest, older[0], noDm, older[4], older[1], older[3]];
		const dmFriendIds = ['newest-peer', ...older.map((friend) => friend.id)].reverse();
		const recentFriendIds = ['newest-peer', 'not-a-friend', ...older.map((friend) => friend.id), 'newest-peer'];
		const originalFriends = [...friends];
		const originalDmFriendIds = [...dmFriendIds];
		const originalRecentFriendIds = [...recentFriendIds];

		expect(buildFriendRows({ friends, sortOrder: 'least', dmFriendIds, recentFriendIds, withRecentLayer })).toEqual(
			friendRows([noDm, ...[...older].reverse(), newest])
		);
		expect(friends).toEqual(originalFriends);
		expect(dmFriendIds).toEqual(originalDmFriendIds);
		expect(recentFriendIds).toEqual(originalRecentFriendIds);
	});

	it.each(['name', 'name-desc'] as const)('keeps Recent in interaction order and sorts only Others by %s', (sortOrder) => {
		const recent = Array.from({ length: 5 }, (_, index) => makeFriend(`recent_${index}`));
		const alpha = makeFriend('alpha');
		const zulu = makeFriend('zulu');
		const noDm = makeFriend('no-dm');
		const dmFriendIds = [zulu.id, ...recent.map((friend) => friend.id), alpha.id];
		const recentFriendIds = [...recent.map((friend) => friend.id).reverse(), zulu.id, alpha.id];
		expect(buildFriendRows({ friends: [alpha, ...recent, zulu, noDm], sortOrder, dmFriendIds, recentFriendIds, withRecentLayer: true })).toEqual([
			{ type: 'header', key: 'recent' },
			...friendRows([...recent].reverse()),
			{ type: 'header', key: 'others' },
			...friendRows(sortOrder === 'name' ? [alpha, noDm, zulu] : [zulu, noDm, alpha])
		]);
	});

	it('omits empty headers and deduplicates friends in both DM orders', () => {
		const friends = [makeFriend('first'), makeFriend('second')];
		expect(
			buildFriendRows({
				friends,
				sortOrder: 'recent',
				dmFriendIds: ['first', 'second', 'second'],
				recentFriendIds: ['second', 'second', 'first'],
				withRecentLayer: true
			})
		).toEqual([{ type: 'header', key: 'recent' }, ...friendRows([friends[1], friends[0]])]);
		expect(buildFriendRows({ friends: [], sortOrder: 'recent', dmFriendIds: [], recentFriendIds: [], withRecentLayer: true })).toEqual([]);
	});

	it.each(['recent', 'least', 'name', 'name-desc'] as const)(
		'keeps matching friends with and without DMs in flat search results sorted by %s',
		(sortOrder) => {
			const zulu = makeFriend('zulu');
			const alpha = makeFriend('alpha');
			const noDm = makeFriend('no-dm');
			const dmFriendIds = [zulu.id, 'excluded-friend', alpha.id];
			const recentFriendIds = [zulu.id, alpha.id, 'excluded-friend'];
			const expected = {
				recent: [zulu, alpha, noDm],
				least: [noDm, alpha, zulu],
				name: [alpha, noDm, zulu],
				'name-desc': [zulu, noDm, alpha]
			};
			expect(buildFriendRows({ friends: [alpha, noDm, zulu], sortOrder, dmFriendIds, recentFriendIds, withRecentLayer: false })).toEqual(
				friendRows(expected[sortOrder])
			);
		}
	);

	it('orders flat search results by recent interaction first when sortOrder is recent and withRecentLayer is false', () => {
		const older = makeFriend('older');
		const recent = makeFriend('recent');
		const noDm = makeFriend('no-dm');
		const dmFriendIds = [older.id, recent.id];
		const recentFriendIds = [recent.id, older.id];
		expect(
			buildFriendRows({ friends: [noDm, older, recent], sortOrder: 'recent', dmFriendIds, recentFriendIds, withRecentLayer: false })
		).toEqual(friendRows([recent, older, noDm]));
	});
});
