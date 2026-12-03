import fs from 'fs';
import path from 'path';
import {
	CLAN_FRAMES,
	USER_FRAME_AUTO,
	USER_FRAME_GROUPS,
	USER_FRAME_HIDDEN,
	avatarFrameUrl,
	clanFrameId,
	defaultAvatarFrameForUser,
	isSupportedUserFrameValue,
	userFrameId
} from './avatarFrames';

const ALL_GROUP_FRAMES = USER_FRAME_GROUPS.flatMap((group) => group.frames);
const BASIC_IDS = USER_FRAME_GROUPS[0].frames.map((frame) => frame.id);

describe('avatarFrames', () => {
	it('organizes 54 unique kept user frames across basic, tet, xmas, legend, and it groups', () => {
		expect(USER_FRAME_GROUPS.map((group) => group.key)).toEqual(['basic', 'tet', 'xmas', 'legend', 'it']);
		expect(USER_FRAME_GROUPS.map((group) => group.frames.length)).toEqual([18, 16, 4, 12, 4]);
		expect(ALL_GROUP_FRAMES).toHaveLength(54);
		expect(new Set(ALL_GROUP_FRAMES.map((frame) => frame.id)).size).toBe(54);
		expect(new Set(ALL_GROUP_FRAMES.map((frame) => frame.value)).size).toBe(54);
	});

	it('locks the exact 18 basic frames and values 1..18', () => {
		expect(USER_FRAME_GROUPS[0].frames).toEqual([
			{ value: 1, id: 'edu_1' },
			{ value: 2, id: 'edu_2' },
			{ value: 3, id: 'fest_1' },
			{ value: 4, id: 'fest_2' },
			{ value: 5, id: 'tech_1' },
			{ value: 6, id: 'tech_2' },
			{ value: 7, id: 'mascot_1' },
			{ value: 8, id: 'mascot_2' },
			{ value: 9, id: 'nature_1' },
			{ value: 10, id: 'nature_2' },
			{ value: 11, id: 'love_1' },
			{ value: 12, id: 'love_2' },
			{ value: 13, id: 'fantasy_1' },
			{ value: 14, id: 'fantasy_2' },
			{ value: 15, id: 'aesthetic_1' },
			{ value: 16, id: 'aesthetic_2' },
			{ value: 17, id: 'food_1' },
			{ value: 18, id: 'food_2' }
		]);
	});

	it('locks the exact tet and xmas frame groups and server values', () => {
		expect(USER_FRAME_GROUPS[1].frames).toEqual([
			{ value: 47, id: 'tet_1' },
			{ value: 48, id: 'tet_2' },
			{ value: 49, id: 'tet_3' },
			{ value: 50, id: 'tet_4' },
			{ value: 51, id: 'tet_5' },
			{ value: 52, id: 'tet_6' },
			{ value: 53, id: 'tet_7' },
			{ value: 54, id: 'tet_8' },
			{ value: 55, id: 'tet_9' },
			{ value: 56, id: 'tet_10' },
			{ value: 57, id: 'tet_11' },
			{ value: 58, id: 'tet_12' },
			{ value: 71, id: 'lx_1' },
			{ value: 72, id: 'lx_2' },
			{ value: 73, id: 'lx_3' },
			{ value: 74, id: 'lx_4' }
		]);
		expect(USER_FRAME_GROUPS[2].frames).toEqual([
			{ value: 43, id: 'xmas_1' },
			{ value: 44, id: 'xmas_2' },
			{ value: 45, id: 'xmas_3' },
			{ value: 46, id: 'xmas_4' }
		]);
	});

	it('locks the exact legend and it frame groups to their original server values', () => {
		expect(USER_FRAME_GROUPS[3].frames).toEqual([
			{ value: 23, id: 'element_1' },
			{ value: 24, id: 'element_2' },
			{ value: 25, id: 'element_3' },
			{ value: 27, id: 'legend_1' },
			{ value: 30, id: 'legend_4' },
			{ value: 64, id: 'fan_6' },
			{ value: 65, id: 'fan_7' },
			{ value: 68, id: 'mo_2' },
			{ value: 70, id: 'mo_4' },
			{ value: 75, id: 'bv_1' },
			{ value: 77, id: 'bv_3' },
			{ value: 78, id: 'bv_4' }
		]);
		expect(USER_FRAME_GROUPS[4].frames).toEqual([
			{ value: 79, id: 'it_hk' },
			{ value: 80, id: 'it_dev' },
			{ value: 81, id: 'it_qa' },
			{ value: 82, id: 'it_ds' }
		]);
	});

	it('has png and webp assets on disk for every kept user frame id', () => {
		const assetsDir = path.resolve(__dirname, '../../../../assets/src/assets/images/avatar-frames');
		for (const frame of ALL_GROUP_FRAMES) {
			expect(fs.existsSync(path.join(assetsDir, `${frame.id}.png`))).toBe(true);
			expect(fs.existsSync(path.join(assetsDir, `${frame.id}.webp`))).toBe(true);
		}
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
		expect(BASIC_IDS.indexOf(frameId)).toBe(expectedIndex);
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
		[false, 43, '1775731111020111872', undefined],
		[false, 47, '1775731111020111872', undefined],
		[false, 71, '1775731111020111872', undefined],
		[false, 19, '1775731111020111872', undefined],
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
		[true, 43, '1775731111020111872', 'xmas_1'],
		[true, 46, '1775731111020111872', 'xmas_4'],
		[true, 47, '1775731111020111872', 'tet_1'],
		[true, 58, '1775731111020111872', 'tet_12'],
		[true, 71, '1775731111020111872', 'lx_1'],
		[true, 74, '1775731111020111872', 'lx_4'],
		[true, 19, '1775731111020111872', 'mascot_2'],
		[true, 42, '1775731111020111872', 'mascot_2'],
		[true, 59, '1775731111020111872', 'mascot_2'],
		[true, 22, '1775731111020111872', 'mascot_2'],
		[true, 26, '1775731111020111872', 'mascot_2'],
		[true, 69, '1775731111020111872', 'mascot_2'],
		[true, 76, '1775731111020111872', 'mascot_2'],
		[true, 23, '1775731111020111872', 'element_1'],
		[true, 65, '1775731111020111872', 'fan_7'],
		[true, 70, '1775731111020111872', 'mo_4'],
		[true, 75, '1775731111020111872', 'bv_1'],
		[true, 82, '1775731111020111872', 'it_ds'],
		[true, 1, undefined, 'edu_1'],
		[true, 0, undefined, undefined],
		[true, 0, '', undefined],
		[true, undefined, '', undefined],
		[true, 19, undefined, undefined]
	])('userFrameId(%s, %s, %s) returns %s', (proPlan, frame, userId, expected) => {
		expect(userFrameId(proPlan, frame, userId)).toBe(expected);
	});

	it.each([
		[1, true],
		[18, true],
		[43, true],
		[46, true],
		[47, true],
		[58, true],
		[71, true],
		[74, true],
		[-1, false],
		[0, false],
		[23, true],
		[65, true],
		[70, true],
		[75, true],
		[82, true],
		[19, false],
		[22, false],
		[26, false],
		[42, false],
		[59, false],
		[69, false],
		[76, false],
		[83, false],
		[99, false],
		[1.5, false],
		[Number.NaN, false],
		[undefined, false]
	])('isSupportedUserFrameValue(%s) returns %s', (frame, expected) => {
		expect(isSupportedUserFrameValue(frame)).toBe(expected);
	});

	it('has 24 unique clan frame ids starting with the 18 original frames followed by clan_1..clan_6', () => {
		expect(CLAN_FRAMES).toHaveLength(24);
		expect(new Set(CLAN_FRAMES).size).toBe(24);
		expect(CLAN_FRAMES).toEqual([...BASIC_IDS, 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6']);
	});

	it.each([
		[true, 19, 'clan_1'],
		[true, 24, 'clan_6'],
		[false, 19, undefined]
	])('resolves vip clanFrameId(%s, %s) to %s', (proPlan, frame, expected) => {
		expect(clanFrameId(proPlan, frame)).toBe(expected);
	});

	it('does not resolve clan frames for users', () => {
		expect(userFrameId(true, 19, '1')).toBe('tech_1');
		expect(ALL_GROUP_FRAMES.some((frame) => frame.id.startsWith('clan_'))).toBe(false);
	});
});
