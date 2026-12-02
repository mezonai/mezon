import {
	AVATAR_FRAMES,
	CLAN_FRAMES,
	USER_FRAME_AUTO,
	USER_FRAME_HIDDEN,
	avatarFrameUrl,
	clanFrameId,
	defaultAvatarFrameForUser,
	userFrameId
} from './avatarFrames';

describe('avatarFrames', () => {
	it('has 18 unique frame ids', () => {
		expect(AVATAR_FRAMES).toHaveLength(18);
		expect(new Set(AVATAR_FRAMES).size).toBe(18);
	});

	it('locks the exact 18-frame catalog order', () => {
		expect(AVATAR_FRAMES).toEqual([
			'edu_1',
			'edu_2',
			'fest_1',
			'fest_2',
			'tech_1',
			'tech_2',
			'mascot_1',
			'mascot_2',
			'nature_1',
			'nature_2',
			'love_1',
			'love_2',
			'fantasy_1',
			'fantasy_2',
			'aesthetic_1',
			'aesthetic_2',
			'food_1',
			'food_2'
		]);
	});

	it.each([
		['1775731111020111872', 7, 'mascot_2'],
		['1840651530236071936', 1, 'edu_2'],
		['0', 3, 'fest_2'],
		['1', 4, 'tech_1'],
		['2048775084906123264', 13, 'fantasy_2'],
		['', 7, 'mascot_2'],
		['người-dùng-1', 12, 'fantasy_1']
	])('maps user id %s to index %i (%s)', (userId, expectedIndex, expectedId) => {
		const frameId = defaultAvatarFrameForUser(userId);
		expect(AVATAR_FRAMES.indexOf(frameId)).toBe(expectedIndex);
		expect(frameId).toBe(expectedId);
	});

	it('builds static and animated frame urls', () => {
		expect(avatarFrameUrl('edu_2', false)).toBe('/assets/images/avatar-frames/edu_2.png');
		expect(avatarFrameUrl('edu_2', true)).toBe('/assets/images/avatar-frames/edu_2.webp');
	});

	it.each([
		[false, 5, undefined],
		[true, 0, undefined],
		[true, 1, 'edu_1'],
		[true, 18, 'food_2'],
		[true, 25, undefined],
		[true, -1, undefined],
		[true, undefined, undefined]
	])('clanFrameId(%s, %s) returns %s', (proPlan, frame, expected) => {
		expect(clanFrameId(proPlan, frame)).toBe(expected);
	});

	it('exports sentinel constants for hidden and automatic user frames', () => {
		expect(USER_FRAME_HIDDEN).toBe(-1);
		expect(USER_FRAME_AUTO).toBe(0);
	});

	it.each([
		[false, -1, '1775731111020111872', undefined],
		[false, 0, '1775731111020111872', undefined],
		[false, 5, '1775731111020111872', undefined],
		[undefined, 5, '1775731111020111872', undefined],
		[true, -1, '1775731111020111872', undefined],
		[true, -5, '1775731111020111872', undefined],
		[true, 0, '1775731111020111872', 'mascot_2'],
		[true, undefined, '1775731111020111872', 'mascot_2'],
		[true, Number.NaN, '1775731111020111872', 'mascot_2'],
		[true, 99, '1775731111020111872', 'mascot_2'],
		[true, 19, '1775731111020111872', 'mascot_2'],
		[true, 1.5, '1775731111020111872', 'mascot_2'],
		[true, -1.5, '1775731111020111872', 'mascot_2'],
		[true, 1, '1775731111020111872', 'edu_1'],
		[true, 18, '1775731111020111872', 'food_2'],
		[true, 1, undefined, 'edu_1'],
		[true, 0, undefined, undefined],
		[true, 0, '', undefined],
		[true, undefined, '', undefined]
	])('userFrameId(%s, %s, %s) returns %s', (proPlan, frame, userId, expected) => {
		expect(userFrameId(proPlan, frame, userId)).toBe(expected);
	});

	it('has 24 unique clan frame ids starting with AVATAR_FRAMES followed by clan_1..clan_6', () => {
		expect(CLAN_FRAMES).toHaveLength(24);
		expect(new Set(CLAN_FRAMES).size).toBe(24);
		expect(CLAN_FRAMES).toEqual([...AVATAR_FRAMES, 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6']);
	});

	it.each([
		[true, 19, 'clan_1'],
		[true, 24, 'clan_6'],
		[false, 19, undefined]
	])('resolves vip clanFrameId(%s, %s) to %s', (proPlan, frame, expected) => {
		expect(clanFrameId(proPlan, frame)).toBe(expected);
	});

	it('does not resolve clan frames for users', () => {
		expect(userFrameId(true, 19, '1')).toBe(defaultAvatarFrameForUser('1'));
	});
});
