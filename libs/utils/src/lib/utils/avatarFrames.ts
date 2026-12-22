const AUTOMATIC_FRAMES = [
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
] as const;

export const USER_FRAME_GROUPS = [
	{
		key: 'cosmos',
		frames: [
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
		]
	},
	{
		key: 'clouds',
		frames: [
			{ value: 148, id: 'clouds_sunset' },
			{ value: 149, id: 'clouds_daydream' },
			{ value: 150, id: 'clouds_lavender' },
			{ value: 151, id: 'clouds_aurora' },
			{ value: 152, id: 'clouds_midnight' }
		]
	},
	{
		key: 'tet',
		frames: [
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
		]
	},
	{
		key: 'xmas',
		frames: [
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
		]
	},
	{
		key: 'avengers_doomsday',
		frames: [
			{ value: 120, id: 'doom_ironman' },
			{ value: 121, id: 'doom_thor' },
			{ value: 122, id: 'doom_portal' },
			{ value: 123, id: 'doom_shield' },
			{ value: 124, id: 'doom_spiderweb' },
			{ value: 125, id: 'doom_symbiote' },
			{ value: 126, id: 'doom_torch_nova' },
			{ value: 127, id: 'doom_mask' }
		]
	},
	{
		key: 'birthday',
		frames: [
			{ value: 128, id: 'bday_gift_ribbon' },
			{ value: 129, id: 'bday_showtime' },
			{ value: 130, id: 'bday_magic_wand' },
			{ value: 131, id: 'bday_sparklers' },
			{ value: 132, id: 'bday_cake' },
			{ value: 133, id: 'bday_confetti' },
			{ value: 134, id: 'bday_balloons' },
			{ value: 135, id: 'bday_crown' }
		]
	},
	{
		key: 'zodiac',
		frames: [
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
		]
	},
	{
		key: 'legend',
		frames: [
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
		]
	},
	{
		key: 'basic',
		frames: [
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
		]
	},
	{
		key: 'it',
		frames: [
			{ value: 79, id: 'it_hk' },
			{ value: 80, id: 'it_dev' },
			{ value: 81, id: 'it_qa' },
			{ value: 82, id: 'it_ds' }
		]
	}
] as const;

const CLAN_VIP_FRAMES = [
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
	'clan_bday_crest'
] as const;

const CLAN_PRO_FRAMES = [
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
] as const;

export const CLAN_FRAMES = [...AUTOMATIC_FRAMES, ...CLAN_VIP_FRAMES, ...CLAN_PRO_FRAMES] as const;

type UserFrameGroup = (typeof USER_FRAME_GROUPS)[number];

export type UserFrameGroupKey = UserFrameGroup['key'];

export type UserFrameEntry = UserFrameGroup['frames'][number];

export type UserFrameId = UserFrameEntry['id'];

export type AvatarFrameId = UserFrameId | (typeof CLAN_FRAMES)[number];

const USER_FRAME_BY_VALUE: ReadonlyMap<number, UserFrameId> = new Map(
	USER_FRAME_GROUPS.flatMap((group) => group.frames.map((frame) => [frame.value, frame.id] as const))
);

const AVATAR_FRAME_CDN_BASE = 'https://cdn.komu.vn/avatar-decorator';

const AVATAR_FRAME_FOLDER_BY_ID: ReadonlyMap<AvatarFrameId, string> = new Map<AvatarFrameId, string>([
	...USER_FRAME_GROUPS.flatMap((group) => group.frames.map((frame) => [frame.id, group.key] as const)),
	...CLAN_VIP_FRAMES.map((id) => [id, 'clan_vip'] as const),
	...CLAN_PRO_FRAMES.map((id) => [id, 'clan_pro'] as const)
]);

const utf8Encoder = new TextEncoder();

function fnv1a32(input: string): number {
	const bytes = utf8Encoder.encode(input);
	let h = 0x811c9dc5;
	for (let i = 0; i < bytes.length; i++) {
		h ^= bytes[i];
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h;
}

export function defaultAvatarFrameForUser(userId: string): UserFrameId {
	return AUTOMATIC_FRAMES[fnv1a32(userId) % AUTOMATIC_FRAMES.length];
}

export function avatarFrameUrl(id: AvatarFrameId, animated: boolean): string {
	const folder = AVATAR_FRAME_FOLDER_BY_ID.get(id);
	return `${AVATAR_FRAME_CDN_BASE}/${folder}/${id}.${animated ? 'webp' : 'png'}`;
}

export function clanFrameId(proPlan?: boolean, frame?: number): AvatarFrameId | undefined {
	if (!proPlan || typeof frame !== 'number' || !Number.isInteger(frame) || frame < 1 || frame > CLAN_FRAMES.length) {
		return undefined;
	}
	return CLAN_FRAMES[frame - 1];
}

export const USER_FRAME_HIDDEN = -1;
export const USER_FRAME_AUTO = 0;

export function isSupportedUserFrameValue(frame?: number): frame is number {
	return frame !== undefined && USER_FRAME_BY_VALUE.has(frame);
}

export function userFrameId(proPlan?: boolean, frame?: number, userId?: string): UserFrameId | undefined {
	if (!proPlan) {
		return undefined;
	}
	if (typeof frame === 'number' && Number.isInteger(frame)) {
		if (frame < 0) {
			return undefined;
		}
		const mapped = USER_FRAME_BY_VALUE.get(frame);
		if (mapped) {
			return mapped;
		}
	}
	return userId ? defaultAvatarFrameForUser(userId) : undefined;
}
