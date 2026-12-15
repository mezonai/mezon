export const CLAN_BADGE_ICONS = [
	{ id: 1, key: 'leaf' },
	{ id: 2, key: 'sword' },
	{ id: 3, key: 'heart' },
	{ id: 4, key: 'fire' },
	{ id: 5, key: 'water' },
	{ id: 6, key: 'skull' },
	{ id: 7, key: 'moon' },
	{ id: 8, key: 'lightning' },
	{ id: 9, key: 'sparkles' },
	{ id: 10, key: 'mushroom' },
	{ id: 11, key: 'crown' },
	{ id: 12, key: 'diamond' },
	{ id: 13, key: 'paw' },
	{ id: 14, key: 'star' },
	{ id: 15, key: 'snowflake' },
	{ id: 16, key: 'sun' },
	{ id: 17, key: 'rocket' },
	{ id: 18, key: 'shield' },
	{ id: 19, key: 'ghost' },
	{ id: 20, key: 'gamepad' }
] as const;

export type ClanBadgeIconEntry = (typeof CLAN_BADGE_ICONS)[number];

export type ClanBadgeIconKey = ClanBadgeIconEntry['key'];

export const CLAN_BADGE_ICON_NONE = 0;

export const CLAN_BADGE_COLORS = [
	{ id: 1, key: 'blackRed', background: '#1B1B20', text: '#FF6B6B', border: '#4A262B' },
	{ id: 2, key: 'red', background: '#D92D43', text: '#FFFFFF', border: '#D92D43' },
	{ id: 3, key: 'black', background: '#1B1B20', text: '#F4F4F5', border: '#45454D' },
	{ id: 4, key: 'white', background: '#F1F1F4', text: '#27272A', border: '#D9D9E0' },
	{ id: 5, key: 'blue', background: '#3566E0', text: '#FFFFFF', border: '#3566E0' },
	{ id: 6, key: 'green', background: '#17824F', text: '#FFFFFF', border: '#17824F' },
	{ id: 7, key: 'purple', background: '#7C4DE3', text: '#FFFFFF', border: '#7C4DE3' },
	{ id: 8, key: 'yellow', background: '#F5C542', text: '#3B2A00', border: '#F5C542' }
] as const;

export type ClanBadgeColorEntry = (typeof CLAN_BADGE_COLORS)[number];

export type ClanBadgeColorKey = ClanBadgeColorEntry['key'];

export const CLAN_BADGE_COLOR_NEUTRAL = 0;

export const CLAN_BADGE_NAME_MIN = 2;
export const CLAN_BADGE_NAME_MAX = 16;
export const CLAN_BADGE_MAX_PER_CLAN = 3;

const CLAN_BADGE_NAME_DISALLOWED_REGEX = /[^\p{L}0-9 -]/gu;
const CLAN_BADGE_NAME_VALID_REGEX = /^(?!.* {2})(?=.*[\p{L}0-9])[\p{L}0-9 -]+$/u;

const CLAN_BADGE_ICON_BY_ID: ReadonlyMap<number, ClanBadgeIconKey> = new Map(CLAN_BADGE_ICONS.map((entry) => [entry.id, entry.key]));
const CLAN_BADGE_COLOR_BY_ID: ReadonlyMap<number, ClanBadgeColorEntry> = new Map(CLAN_BADGE_COLORS.map((entry) => [entry.id, entry]));

export function clanBadgeIconKey(iconId?: number): ClanBadgeIconKey | undefined {
	if (typeof iconId !== 'number' || !Number.isInteger(iconId)) {
		return undefined;
	}
	return CLAN_BADGE_ICON_BY_ID.get(iconId);
}

export function clanBadgeIconUrl(iconId?: number): string | undefined {
	const key = clanBadgeIconKey(iconId);
	if (!key) {
		return undefined;
	}
	return `${process.env.NODE_ENV === 'production' ? '/chat' : ''}/assets/images/clan-badges/${key}.svg`;
}

export function clanBadgeIconStyle(iconId?: number) {
	const url = clanBadgeIconUrl(iconId);
	if (!url) {
		return undefined;
	}
	const mask = `url("${url}") center / contain no-repeat`;
	return { backgroundColor: 'currentColor', mask, WebkitMask: mask };
}

export function clanBadgeColor(colorId?: number): ClanBadgeColorEntry | undefined {
	if (typeof colorId !== 'number' || !Number.isInteger(colorId)) {
		return undefined;
	}
	return CLAN_BADGE_COLOR_BY_ID.get(colorId);
}

export function normalizeClanBadgeName(raw: string): string {
	return raw.normalize('NFC').trim();
}

export function clanBadgeNameLength(name: string): number {
	return Array.from(normalizeClanBadgeName(name)).length;
}

export function sanitizeClanBadgeNameInput(raw: string): string {
	const cleaned = raw.normalize('NFC').replace(CLAN_BADGE_NAME_DISALLOWED_REGEX, '').replace(/^ +/, '').replace(/ {2,}/g, ' ');
	const codePoints = Array.from(cleaned);
	return codePoints.length > CLAN_BADGE_NAME_MAX ? codePoints.slice(0, CLAN_BADGE_NAME_MAX).join('') : cleaned;
}

export function isValidClanBadgeName(name: string): boolean {
	const normalized = normalizeClanBadgeName(name);
	const length = Array.from(normalized).length;
	return length >= CLAN_BADGE_NAME_MIN && length <= CLAN_BADGE_NAME_MAX && CLAN_BADGE_NAME_VALID_REGEX.test(normalized);
}
