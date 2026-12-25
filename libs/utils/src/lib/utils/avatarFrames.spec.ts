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
const BASIC_IDS = USER_FRAME_GROUPS[8].frames.map((frame) => frame.id);

describe('avatarFrames', () => {
	it('organizes 124 unique user frames across 10 groups in manifest order', () => {
		expect(USER_FRAME_GROUPS.map((group) => group.key)).toEqual([
			'cosmos',
			'clouds',
			'tet',
			'xmas',
			'avengers_doomsday',
			'birthday',
			'zodiac',
			'legend',
			'basic',
			'it'
		]);
		expect(USER_FRAME_GROUPS.map((group) => group.frames.length)).toEqual([22, 5, 23, 12, 8, 8, 12, 12, 18, 4]);
		expect(ALL_GROUP_FRAMES).toHaveLength(124);
		expect(new Set(ALL_GROUP_FRAMES.map((frame) => frame.id)).size).toBe(124);
		expect(new Set(ALL_GROUP_FRAMES.map((frame) => frame.value)).size).toBe(124);
	});

	it('locks the exact 18 basic frames and values 1..18', () => {
		expect(USER_FRAME_GROUPS[8].frames).toEqual([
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

	it('locks the exact cosmos, clouds, avengers_doomsday, birthday, and zodiac frame groups and server values', () => {
		expect(USER_FRAME_GROUPS[0].frames).toEqual([
			{ value: 83, id: 'cosmos_twilight_amethyst' },
			{ value: 84, id: 'cosmos_twilight' },
			{ value: 85, id: 'cosmos_twilight_blue' },
			{ value: 86, id: 'cosmos_twilight_dusk' },
			{ value: 87, id: 'cosmos_twilight_fuchsia' },
			{ value: 88, id: 'cosmos_constellations' },
			{ value: 89, id: 'cosmos_constellations_amethyst' },
			{ value: 90, id: 'cosmos_constellations_beryl' },
			{ value: 91, id: 'cosmos_constellations_fuchsia' },
			{ value: 92, id: 'cosmos_nova_surge' },
			{ value: 93, id: 'cosmos_moon_blood' },
			{ value: 94, id: 'cosmos_moon_dusk' },
			{ value: 95, id: 'cosmos_moon_amethyst' },
			{ value: 96, id: 'cosmos_moon_blue' },
			{ value: 97, id: 'cosmos_planetary_amethyst' },
			{ value: 98, id: 'cosmos_planetary_strawberry' },
			{ value: 99, id: 'cosmos_planetary_blueberry' },
			{ value: 100, id: 'cosmos_comets_blue' },
			{ value: 101, id: 'cosmos_comets_amethyst' },
			{ value: 102, id: 'cosmos_comets_rose' },
			{ value: 103, id: 'cosmos_comets_dusk' },
			{ value: 104, id: 'cosmos_solar_flare' }
		]);
		expect(USER_FRAME_GROUPS[1].frames).toEqual([
			{ value: 148, id: 'clouds_sunset' },
			{ value: 149, id: 'clouds_daydream' },
			{ value: 150, id: 'clouds_lavender' },
			{ value: 151, id: 'clouds_aurora' },
			{ value: 152, id: 'clouds_midnight' }
		]);
		expect(USER_FRAME_GROUPS[4].frames).toEqual([
			{ value: 120, id: 'doom_ironman' },
			{ value: 121, id: 'doom_thor' },
			{ value: 122, id: 'doom_portal' },
			{ value: 123, id: 'doom_shield' },
			{ value: 124, id: 'doom_spiderweb' },
			{ value: 125, id: 'doom_symbiote' },
			{ value: 126, id: 'doom_torch_nova' },
			{ value: 127, id: 'doom_mask' }
		]);
		expect(USER_FRAME_GROUPS[5].frames).toEqual([
			{ value: 128, id: 'bday_gift_ribbon' },
			{ value: 129, id: 'bday_showtime' },
			{ value: 130, id: 'bday_magic_wand' },
			{ value: 131, id: 'bday_sparklers' },
			{ value: 132, id: 'bday_cake' },
			{ value: 133, id: 'bday_confetti' },
			{ value: 134, id: 'bday_balloons' },
			{ value: 135, id: 'bday_crown' }
		]);
		expect(USER_FRAME_GROUPS[6].frames).toEqual([
			{ value: 136, id: 'zodiac_ty' },
			{ value: 137, id: 'zodiac_suu' },
			{ value: 138, id: 'zodiac_dan' },
			{ value: 139, id: 'zodiac_mao' },
			{ value: 140, id: 'zodiac_thin' },
			{ value: 141, id: 'zodiac_ti' },
			{ value: 142, id: 'zodiac_ngo' },
			{ value: 143, id: 'zodiac_mui' },
			{ value: 144, id: 'zodiac_than' },
			{ value: 145, id: 'zodiac_dau' },
			{ value: 146, id: 'zodiac_tuat' },
			{ value: 147, id: 'zodiac_hoi' }
		]);
	});

	it('locks the exact tet and xmas frame groups and server values', () => {
		expect(USER_FRAME_GROUPS[2].frames).toEqual([
			{ value: 105, id: 'tet27_quat_do' },
			{ value: 106, id: 'tet27_ca_chep' },
			{ value: 107, id: 'tet27_kim_duong' },
			{ value: 108, id: 'tet27_hoa_mai' },
			{ value: 109, id: 'tet27_hoa_dao' },
			{ value: 110, id: 'tet27_li_xi' },
			{ value: 111, id: 'tet27_phao_hoa' },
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
		expect(USER_FRAME_GROUPS[3].frames).toEqual([
			{ value: 112, id: 'xmas_polar_bear' },
			{ value: 113, id: 'xmas_string_lights' },
			{ value: 114, id: 'xmas_pine_ribbon' },
			{ value: 115, id: 'xmas_santa_sleigh' },
			{ value: 116, id: 'xmas_wreath' },
			{ value: 117, id: 'xmas_snowglobe' },
			{ value: 118, id: 'xmas_aurora' },
			{ value: 119, id: 'xmas_antlers' },
			{ value: 43, id: 'xmas_1' },
			{ value: 44, id: 'xmas_2' },
			{ value: 45, id: 'xmas_3' },
			{ value: 46, id: 'xmas_4' }
		]);
	});

	it('locks the exact legend and it frame groups to their original server values', () => {
		expect(USER_FRAME_GROUPS[7].frames).toEqual([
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
		expect(USER_FRAME_GROUPS[9].frames).toEqual([
			{ value: 79, id: 'it_hk' },
			{ value: 80, id: 'it_dev' },
			{ value: 81, id: 'it_qa' },
			{ value: 82, id: 'it_ds' }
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
		expect(BASIC_IDS.indexOf(frameId)).toBe(expectedIndex);
		expect(frameId).toBe(expectedId);
	});

	it('builds static and animated frame cdn urls across groups, clan_vip, and clan_pro', () => {
		expect(avatarFrameUrl('edu_2', false)).toBe('https://cdn.komu.vn/avatar-decorator/basic/edu_2.png');
		expect(avatarFrameUrl('edu_2', true)).toBe('https://cdn.komu.vn/avatar-decorator/basic/edu_2.webp');
		expect(avatarFrameUrl('cosmos_twilight_amethyst', false)).toBe('https://cdn.komu.vn/avatar-decorator/cosmos/cosmos_twilight_amethyst.png');
		expect(avatarFrameUrl('cosmos_twilight_amethyst', true)).toBe('https://cdn.komu.vn/avatar-decorator/cosmos/cosmos_twilight_amethyst.webp');
		expect(avatarFrameUrl('clouds_sunset', false)).toBe('https://cdn.komu.vn/avatar-decorator/clouds/clouds_sunset.png');
		expect(avatarFrameUrl('clan_doomsday_crest', false)).toBe('https://cdn.komu.vn/avatar-decorator/clan_vip/clan_doomsday_crest.png');
		expect(avatarFrameUrl('clan_bday_crest', false)).toBe('https://cdn.komu.vn/avatar-decorator/clan_vip/clan_bday_crest.png');
		expect(avatarFrameUrl('clan_1', true)).toBe('https://cdn.komu.vn/avatar-decorator/clan_vip/clan_1.webp');
		expect(avatarFrameUrl('clan_pro_crown', false)).toBe('https://cdn.komu.vn/avatar-decorator/clan_pro/clan_pro_crown.png');
	});

	it('serves the same cdn frame urls in a production build', () => {
		const previous = process.env.NODE_ENV;
		process.env.NODE_ENV = 'production';
		try {
			expect(avatarFrameUrl('edu_2', false)).toBe('https://cdn.komu.vn/avatar-decorator/basic/edu_2.png');
			expect(avatarFrameUrl('edu_2', true)).toBe('https://cdn.komu.vn/avatar-decorator/basic/edu_2.webp');
		} finally {
			process.env.NODE_ENV = previous;
		}
	});

	it.each([
		[false, 5, undefined],
		[true, 0, undefined],
		[true, 1, 'edu_1'],
		[true, 18, 'food_2'],
		[true, 25, 'clan_doomsday_crest'],
		[true, 30, 'clan_bday_crest'],
		[true, 31, 'clan_pro_crown'],
		[true, 42, 'clan_pro_pixel_flame'],
		[true, 43, undefined],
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
		[true, 99, '1775731111020111872', 'cosmos_planetary_blueberry'],
		[true, 83, '1775731111020111872', 'cosmos_twilight_amethyst'],
		[true, 105, '1775731111020111872', 'tet27_quat_do'],
		[true, 112, '1775731111020111872', 'xmas_polar_bear'],
		[true, 120, '1775731111020111872', 'doom_ironman'],
		[true, 128, '1775731111020111872', 'bday_gift_ribbon'],
		[true, 136, '1775731111020111872', 'zodiac_ty'],
		[true, 147, '1775731111020111872', 'zodiac_hoi'],
		[true, 148, '1775731111020111872', 'clouds_sunset'],
		[true, 152, '1775731111020111872', 'clouds_midnight'],
		[true, 999, '1775731111020111872', 'mascot_2'],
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
		[83, true],
		[99, true],
		[147, true],
		[148, true],
		[152, true],
		[999, false],
		[1.5, false],
		[Number.NaN, false],
		[undefined, false]
	])('isSupportedUserFrameValue(%s) returns %s', (frame, expected) => {
		expect(isSupportedUserFrameValue(frame)).toBe(expected);
	});

	it('has 42 unique clan frame ids starting with the 18 original frames followed by clan_vip and clan_pro frames', () => {
		expect(CLAN_FRAMES).toHaveLength(42);
		expect(new Set(CLAN_FRAMES).size).toBe(42);
		expect(CLAN_FRAMES).toEqual([
			...BASIC_IDS,
			'clan_1',
			'clan_2',
			'clan_3',
			'clan_4',
			'clan_5',
			'clan_6',
			'clan_doomsday_crest',
			'clan_multiverse_core',
			'clan_tet27_crest',
			'clan_tet27_lanterns',
			'clan_xmas_crest',
			'clan_bday_crest',
			'clan_pro_crown',
			'clan_pro_verified',
			'clan_pro_star',
			'clan_pro_gem',
			'clan_pro_trophy',
			'clan_pro_flame',
			'clan_pro_pixel_crown',
			'clan_pro_pixel_verified',
			'clan_pro_pixel_star',
			'clan_pro_pixel_gem',
			'clan_pro_pixel_trophy',
			'clan_pro_pixel_flame'
		]);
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
