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
	it('has 82 unique frame ids', () => {
		expect(AVATAR_FRAMES).toHaveLength(82);
		expect(new Set(AVATAR_FRAMES).size).toBe(82);
	});

	it('locks the exact 18-frame catalog order', () => {
		expect(AVATAR_FRAMES.slice(0, 18)).toEqual([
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

	it('locks the exact 64 new frame catalog order', () => {
		expect(AVATAR_FRAMES.slice(18)).toEqual([
			'cyber_1',
			'cyber_2',
			'cyber_3',
			'cyber_4',
			'element_1',
			'element_2',
			'element_3',
			'element_4',
			'legend_1',
			'legend_2',
			'legend_3',
			'legend_4',
			'royal_1',
			'royal_2',
			'royal_3',
			'royal_4',
			'acc_1',
			'acc_2',
			'acc_3',
			'acc_4',
			'space_1',
			'space_2',
			'space_3',
			'space_4',
			'xmas_1',
			'xmas_2',
			'xmas_3',
			'xmas_4',
			'tet_1',
			'tet_2',
			'tet_3',
			'tet_4',
			'tet_5',
			'tet_6',
			'tet_7',
			'tet_8',
			'tet_9',
			'tet_10',
			'tet_11',
			'tet_12',
			'fan_1',
			'fan_2',
			'fan_3',
			'fan_4',
			'fan_5',
			'fan_6',
			'fan_7',
			'fan_8',
			'mo_1',
			'mo_2',
			'mo_3',
			'mo_4',
			'lx_1',
			'lx_2',
			'lx_3',
			'lx_4',
			'bv_1',
			'bv_2',
			'bv_3',
			'bv_4',
			'it_hk',
			'it_dev',
			'it_qa',
			'it_ds'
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

	it('serves frame urls under the /chat base in a production build', () => {
		const previous = process.env.NODE_ENV;
		process.env.NODE_ENV = 'production';
		try {
			expect(avatarFrameUrl('edu_2', false)).toBe('/chat/assets/images/avatar-frames/edu_2.png');
			expect(avatarFrameUrl('edu_2', true)).toBe('/chat/assets/images/avatar-frames/edu_2.webp');
		} finally {
			process.env.NODE_ENV = previous;
		}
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
		[true, 83, '1775731111020111872', 'mascot_2'],
		[true, 1.5, '1775731111020111872', 'mascot_2'],
		[true, -1.5, '1775731111020111872', 'mascot_2'],
		[true, 1, '1775731111020111872', 'edu_1'],
		[true, 18, '1775731111020111872', 'food_2'],
		[true, 19, '1775731111020111872', 'cyber_1'],
		[true, 82, '1775731111020111872', 'it_ds'],
		[true, 1, undefined, 'edu_1'],
		[true, 0, undefined, undefined],
		[true, 0, '', undefined],
		[true, undefined, '', undefined]
	])('userFrameId(%s, %s, %s) returns %s', (proPlan, frame, userId, expected) => {
		expect(userFrameId(proPlan, frame, userId)).toBe(expected);
	});

	it('has 24 unique clan frame ids starting with the 18 original frames followed by clan_1..clan_6', () => {
		expect(CLAN_FRAMES).toHaveLength(24);
		expect(new Set(CLAN_FRAMES).size).toBe(24);
		expect(CLAN_FRAMES).toEqual([...AVATAR_FRAMES.slice(0, 18), 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6']);
	});

	it.each([
		[true, 19, 'clan_1'],
		[true, 24, 'clan_6'],
		[false, 19, undefined]
	])('resolves vip clanFrameId(%s, %s) to %s', (proPlan, frame, expected) => {
		expect(clanFrameId(proPlan, frame)).toBe(expected);
	});

	it('does not resolve clan frames for users', () => {
		expect(userFrameId(true, 19, '1')).toBe('cyber_1');
		expect(AVATAR_FRAMES.some((id) => id.startsWith('clan_'))).toBe(false);
	});
});
