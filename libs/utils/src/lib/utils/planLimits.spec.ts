import { describe, expect, it } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { getClanUploadLimits, isPlanLimitError } from './planLimits';

describe('getClanUploadLimits', () => {
	it.each([
		[false, false, { emojis: 100, stickers: 10, sounds: 10, soundSeconds: 10, soundMb: 1 }],
		[false, true, { emojis: 100, stickers: 10, sounds: 10, soundSeconds: 30, soundMb: 5 }],
		[true, false, { emojis: 500, stickers: 100, sounds: 100, soundSeconds: 30, soundMb: 5 }],
		[true, true, { emojis: 500, stickers: 100, sounds: 100, soundSeconds: 30, soundMb: 5 }]
	])('clanPro=%s userPro=%s', (clanPro, userPro, expected) => {
		expect(getClanUploadLimits(clanPro, userPro)).toEqual(expected);
	});
});

it.each([
	[{ code: 11 }, true],
	[{ code: 7 }, false],
	[undefined, false],
	['refused', false]
])('isPlanLimitError(%j) is %s', (payload, expected) => {
	expect(isPlanLimitError(payload)).toBe(expected);
});

it('has the same limit texts and numbers in all 16 languages', () => {
	const dir = path.resolve(__dirname, '../../../../translations/src/languages');
	const langs = fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, 'benefitModal.json')));
	expect(langs).toHaveLength(16);
	const shape = (value: unknown): unknown =>
		typeof value === 'string'
			? value.trim() && (value.match(/{{\w+}}/g) ?? []).sort()
			: Object.fromEntries(Object.entries(value as object).map(([key, child]) => [key, shape(child)]));
	const limitOf = (lang: string) => shape(JSON.parse(fs.readFileSync(path.join(dir, lang, 'benefitModal.json'), 'utf8')).limit);
	for (const lang of langs) {
		expect(limitOf(lang)).toEqual(limitOf('en'));
	}
});
