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

export const AVATAR_FRAMES = [
	...AUTOMATIC_FRAMES,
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
] as const;

export const CLAN_FRAMES = [...AUTOMATIC_FRAMES, 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6'] as const;

export type UserFrameId = (typeof AVATAR_FRAMES)[number];

export type AvatarFrameId = UserFrameId | (typeof CLAN_FRAMES)[number];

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
	return `${process.env.NODE_ENV === 'production' ? '/chat' : ''}/assets/images/avatar-frames/${id}.${animated ? 'webp' : 'png'}`;
}

export function clanFrameId(proPlan?: boolean, frame?: number): AvatarFrameId | undefined {
	if (!proPlan || typeof frame !== 'number' || !Number.isInteger(frame) || frame < 1 || frame > CLAN_FRAMES.length) {
		return undefined;
	}
	return CLAN_FRAMES[frame - 1];
}

export const USER_FRAME_HIDDEN = -1;
export const USER_FRAME_AUTO = 0;

export function userFrameId(proPlan?: boolean, frame?: number, userId?: string): AvatarFrameId | undefined {
	if (!proPlan) {
		return undefined;
	}
	if (typeof frame === 'number' && Number.isInteger(frame)) {
		if (frame < 0) {
			return undefined;
		}
		if (frame >= 1 && frame <= AVATAR_FRAMES.length) {
			return AVATAR_FRAMES[frame - 1];
		}
	}
	return userId ? defaultAvatarFrameForUser(userId) : undefined;
}
