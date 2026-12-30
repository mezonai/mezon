export const CLAN_CHANNEL_LIMIT_FREE = 500;
export const CLAN_CHANNEL_LIMIT_PRO = 1000;

export const CLAN_UPLOAD_LIMITS_FREE = {
	emojis: 100,
	stickers: 10,
	sounds: 10,
	soundSeconds: 10,
	soundMb: 1
};

export const CLAN_UPLOAD_LIMITS_PRO = {
	emojis: 500,
	stickers: 100,
	sounds: 100,
	soundSeconds: 30,
	soundMb: 5
};

export function getClanUploadLimits(clanPro: boolean, userPro: boolean) {
	const { emojis, stickers, sounds } = clanPro ? CLAN_UPLOAD_LIMITS_PRO : CLAN_UPLOAD_LIMITS_FREE;
	const { soundSeconds, soundMb } = clanPro || userPro ? CLAN_UPLOAD_LIMITS_PRO : CLAN_UPLOAD_LIMITS_FREE;
	return { emojis, stickers, sounds, soundSeconds, soundMb };
}

const GRPC_OUT_OF_RANGE = 11;

export function isPlanLimitError(error: unknown): boolean {
	return (error as { code?: number } | null)?.code === GRPC_OUT_OF_RANGE;
}
