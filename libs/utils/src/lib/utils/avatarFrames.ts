export const AVATAR_FRAMES = [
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

export const CLAN_FRAMES = [...AVATAR_FRAMES, 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6'] as const;

export type UserFrameId = (typeof AVATAR_FRAMES)[number];

export type AvatarFrameId = (typeof CLAN_FRAMES)[number];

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
	return AVATAR_FRAMES[fnv1a32(userId) % AVATAR_FRAMES.length];
}

export function avatarFrameUrl(id: AvatarFrameId, animated: boolean): string {
	return `/assets/images/avatar-frames/${id}.${animated ? 'webp' : 'png'}`;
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
