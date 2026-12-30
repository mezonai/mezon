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

	it('keeps the stored color ids, with 4 retired, and returns undefined for neutral or unknown ids', () => {
		expect(CLAN_BADGE_COLOR_NEUTRAL).toBe(0);
		expect(CLAN_BADGE_COLORS.map((entry) => [entry.id, entry.key])).toEqual([
			[1, 'blackRed'],
			[2, 'red'],
			[3, 'black'],
			[5, 'blue'],
			[6, 'green'],
			[7, 'purple'],
			[8, 'yellow']
		]);
		expect(clanBadgeColor(1)).toEqual({ id: 1, key: 'blackRed', iconOnLight: '#FF5C6C', iconOnDark: '#FF5C6C', blackChip: true });
		expect(clanBadgeColor(2)).toEqual({ id: 2, key: 'red', iconOnLight: '#D92D43', iconOnDark: '#FF808D', blackChip: false });

		for (const invalid of [undefined, 0, -1, 4, 9, 999, 1.5, Number.NaN]) {
			expect(clanBadgeColor(invalid)).toBeUndefined();
		}
	});

	it('normalizes and validates badge names across Unicode NFC, Vietnamese, case, single spaces, and 6 code point limit', () => {
		expect(CLAN_BADGE_NAME_MIN).toBe(2);
		expect(CLAN_BADGE_NAME_MAX).toBe(6);
		expect(CLAN_BADGE_MAX_PER_CLAN).toBe(3);

		expect(sanitizeClanBadgeNameInput('KOMU')).toBe('KOMU');
		expect(sanitizeClanBadgeNameInput('Mezon')).toBe('Mezon');
		expect(sanitizeClanBadgeNameInput('NCC-re\u0309')).toBe('NCC-rẻ');
		expect(normalizeClanBadgeName('NCC-re\u0309')).toBe('NCC-rẻ');
		expect(clanBadgeNameLength('NCC-re\u0309')).toBe(6);
		expect(isValidClanBadgeName('NCC-re\u0309')).toBe(true);

		expect(sanitizeClanBadgeNameInput('người')).toBe('người');
		expect(clanBadgeNameLength('người')).toBe(5);
		expect(isValidClanBadgeName('người')).toBe(true);
		expect(isValidClanBadgeName('a b-1')).toBe(true);

		expect(sanitizeClanBadgeNameInput('  a!@  b#1  ')).toBe('a b1 ');
		expect(sanitizeClanBadgeNameInput('1234567')).toBe('123456');
		expect(sanitizeClanBadgeNameInput('1234567890', 9)).toBe('123456789');

		const fiveAsciiPlusAstral = `abcde\u{10400}`;
		expect(sanitizeClanBadgeNameInput(fiveAsciiPlusAstral)).toBe(fiveAsciiPlusAstral);
		expect(clanBadgeNameLength(fiveAsciiPlusAstral)).toBe(6);
		expect(isValidClanBadgeName(fiveAsciiPlusAstral)).toBe(true);

		const sixAsciiPlusAstral = `abcdef\u{10400}`;
		expect(sanitizeClanBadgeNameInput(sixAsciiPlusAstral)).toBe('abcdef');
		expect(Array.from(sanitizeClanBadgeNameInput(sixAsciiPlusAstral))).toHaveLength(6);

		expect(isValidClanBadgeName('')).toBe(false);
		expect(isValidClanBadgeName('a')).toBe(false);
		expect(isValidClanBadgeName('a ')).toBe(false);
		expect(isValidClanBadgeName('ab')).toBe(true);
		expect(isValidClanBadgeName('a  b')).toBe(false);
		expect(isValidClanBadgeName('ab!')).toBe(false);
		expect(isValidClanBadgeName('- -')).toBe(false);
		expect(isValidClanBadgeName('1234567')).toBe(false);
		expect(isValidClanBadgeName(sixAsciiPlusAstral)).toBe(false);
	});
});
