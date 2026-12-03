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
		key: 'tet',
		frames: [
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
			{ value: 43, id: 'xmas_1' },
			{ value: 44, id: 'xmas_2' },
			{ value: 45, id: 'xmas_3' },
			{ value: 46, id: 'xmas_4' }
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
		key: 'it',
		frames: [
			{ value: 79, id: 'it_hk' },
			{ value: 80, id: 'it_dev' },
			{ value: 81, id: 'it_qa' },
			{ value: 82, id: 'it_ds' }
		]
	}
] as const;

export const CLAN_FRAMES = [...AUTOMATIC_FRAMES, 'clan_1', 'clan_2', 'clan_3', 'clan_4', 'clan_5', 'clan_6'] as const;

type UserFrameGroup = (typeof USER_FRAME_GROUPS)[number];

export type UserFrameGroupKey = UserFrameGroup['key'];

export type UserFrameEntry = UserFrameGroup['frames'][number];

export type UserFrameId = UserFrameEntry['id'];

export type AvatarFrameId = UserFrameId | (typeof CLAN_FRAMES)[number];

const USER_FRAME_BY_VALUE: ReadonlyMap<number, UserFrameId> = new Map(
	USER_FRAME_GROUPS.flatMap((group) => group.frames.map((frame) => [frame.value, frame.id] as const))
);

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
