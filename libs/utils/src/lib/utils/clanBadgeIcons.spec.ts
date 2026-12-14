import { existsSync } from 'fs';
import * as path from 'path';
import {
	CLAN_BADGE_COLOR_NEUTRAL,
	CLAN_BADGE_COLORS,
	CLAN_BADGE_ICON_NONE,
	CLAN_BADGE_ICONS,
	CLAN_BADGE_MAX_PER_CLAN,
	CLAN_BADGE_NAME_MAX,
	CLAN_BADGE_NAME_MIN,
	clanBadgeColor,
	clanBadgeIconKey,
	clanBadgeIconUrl,
	clanBadgeNameLength,
	isValidClanBadgeName,
	normalizeClanBadgeName,
	sanitizeClanBadgeNameInput
} from './clanBadgeIcons';

describe('clanBadgeIcons', () => {
	const expectedKeys = [
		'leaf',
		'sword',
		'heart',
		'fire',
		'water',
		'skull',
		'moon',
		'lightning',
		'sparkles',
		'mushroom',
		'crown',
		'diamond',
		'paw',
		'star',
		'snowflake',
		'sun',
		'rocket',
		'shield',
		'ghost',
		'gamepad'
	];

	it('defines exactly 20 icons with ids 1..20 in the fixed order', () => {
		expect(CLAN_BADGE_ICONS).toHaveLength(20);
		expect(CLAN_BADGE_ICONS.map((entry) => entry.id)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
		expect(CLAN_BADGE_ICONS.map((entry) => entry.key)).toEqual(expectedKeys);
		expect(CLAN_BADGE_ICON_NONE).toBe(0);
	});

	it('has a matching .svg file on disk for every catalog icon', () => {
		const svgDir = path.resolve(__dirname, '../../../../assets/src/assets/images/clan-badges');
		for (const entry of CLAN_BADGE_ICONS) {
			expect(existsSync(path.join(svgDir, `${entry.key}.svg`))).toBe(true);
		}
	});

	it('resolves known icon keys and urls for dev and production and returns undefined for unknown ids', () => {
		const originalEnv = process.env.NODE_ENV;
		try {
			process.env.NODE_ENV = 'development';
			expect(clanBadgeIconKey(1)).toBe('leaf');
			expect(clanBadgeIconKey(20)).toBe('gamepad');
			expect(clanBadgeIconUrl(1)).toBe('/assets/images/clan-badges/leaf.svg');
			expect(clanBadgeIconUrl(20)).toBe('/assets/images/clan-badges/gamepad.svg');

			process.env.NODE_ENV = 'production';
			expect(clanBadgeIconUrl(8)).toBe('/chat/assets/images/clan-badges/lightning.svg');

			for (const invalid of [undefined, 0, -1, 21, 999, 1.5, Number.NaN]) {
				expect(clanBadgeIconKey(invalid)).toBeUndefined();
				expect(clanBadgeIconUrl(invalid)).toBeUndefined();
			}
		} finally {
			process.env.NODE_ENV = originalEnv;
		}
	});

	it('defines 8 colors with ids 1..8 in fixed order and returns undefined for neutral or unknown ids', () => {
		expect(CLAN_BADGE_COLOR_NEUTRAL).toBe(0);
		expect(CLAN_BADGE_COLORS).toHaveLength(8);
		expect(CLAN_BADGE_COLORS.map((entry) => entry.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		expect(clanBadgeColor(1)).toEqual({ id: 1, key: 'blackRed', background: '#17171B', text: '#FF5C5C', border: '#C8102E' });
		expect(clanBadgeColor(2)).toEqual({ id: 2, key: 'red', background: '#C8102E', text: '#FFFFFF', border: '#C8102E' });
		expect(clanBadgeColor(3)).toEqual({ id: 3, key: 'black', background: '#17171B', text: '#F4F4F5', border: '#52525B' });
		expect(clanBadgeColor(4)).toEqual({ id: 4, key: 'white', background: '#F4F4F5', text: '#17171B', border: '#D4D4D8' });
		expect(clanBadgeColor(5)).toEqual({ id: 5, key: 'blue', background: '#1D4ED8', text: '#FFFFFF', border: '#1D4ED8' });
		expect(clanBadgeColor(6)).toEqual({ id: 6, key: 'green', background: '#15803D', text: '#FFFFFF', border: '#15803D' });
		expect(clanBadgeColor(7)).toEqual({ id: 7, key: 'purple', background: '#6D28D9', text: '#FFFFFF', border: '#6D28D9' });
		expect(clanBadgeColor(8)).toEqual({ id: 8, key: 'yellow', background: '#FACC15', text: '#1C1917', border: '#FACC15' });

		for (const invalid of [undefined, 0, -1, 9, 999, 1.5, Number.NaN]) {
			expect(clanBadgeColor(invalid)).toBeUndefined();
		}
	});

	it('normalizes and validates badge names across Unicode NFC, Vietnamese, case, single spaces, and 16 code point limit', () => {
		expect(CLAN_BADGE_NAME_MIN).toBe(2);
		expect(CLAN_BADGE_NAME_MAX).toBe(16);
		expect(CLAN_BADGE_MAX_PER_CLAN).toBe(3);

		expect(sanitizeClanBadgeNameInput('KOMU')).toBe('KOMU');
		expect(sanitizeClanBadgeNameInput('Mezoner')).toBe('Mezoner');
		expect(sanitizeClanBadgeNameInput('NCC-re\u0309')).toBe('NCC-rẻ');
		expect(normalizeClanBadgeName('NCC-re\u0309')).toBe('NCC-rẻ');
		expect(clanBadgeNameLength('NCC-re\u0309')).toBe(6);
		expect(isValidClanBadgeName('NCC-re\u0309')).toBe(true);

		expect(sanitizeClanBadgeNameInput('người sôi nổi')).toBe('người sôi nổi');
		expect(clanBadgeNameLength('người sôi nổi')).toBe(13);
		expect(isValidClanBadgeName('người sôi nổi')).toBe(true);
		expect(isValidClanBadgeName('bug hunter')).toBe(true);

		expect(sanitizeClanBadgeNameInput('  a!@  b#1  ')).toBe('a b1 ');
		expect(sanitizeClanBadgeNameInput('12345678901234567')).toBe('1234567890123456');

		const fifteenAsciiPlusAstral = `abcdefghijklmno\u{10400}`;
		expect(sanitizeClanBadgeNameInput(fifteenAsciiPlusAstral)).toBe(fifteenAsciiPlusAstral);
		expect(clanBadgeNameLength(fifteenAsciiPlusAstral)).toBe(16);
		expect(isValidClanBadgeName(fifteenAsciiPlusAstral)).toBe(true);

		const sixteenAsciiPlusAstral = `abcdefghijklmnop\u{10400}`;
		expect(sanitizeClanBadgeNameInput(sixteenAsciiPlusAstral)).toBe('abcdefghijklmnop');
		expect(Array.from(sanitizeClanBadgeNameInput(sixteenAsciiPlusAstral))).toHaveLength(16);

		expect(isValidClanBadgeName('')).toBe(false);
		expect(isValidClanBadgeName('a')).toBe(false);
		expect(isValidClanBadgeName('a ')).toBe(false);
		expect(isValidClanBadgeName('ab')).toBe(true);
		expect(isValidClanBadgeName('a  b')).toBe(false);
		expect(isValidClanBadgeName('ab!')).toBe(false);
		expect(isValidClanBadgeName('- -')).toBe(false);
		expect(isValidClanBadgeName('12345678901234567')).toBe(false);
		expect(isValidClanBadgeName(sixteenAsciiPlusAstral)).toBe(false);
	});
});
