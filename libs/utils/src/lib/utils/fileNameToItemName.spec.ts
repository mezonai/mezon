import { isSoundStickerFile } from './audioMessage';
import { fileNameToItemName, uniqueEmojiName } from './fileNameToItemName';

const EMOJI_DISALLOWED = /[^a-zA-Z0-9_-]/g;

describe('fileNameToItemName', () => {
	it.each([
		['happy_cat.png', 'happy_cat', 'happy_cat'],
		['M\u00e8o Vui V\u1ebb.png', 'Meo_Vui_Ve', 'Meo_Vui_Ve'],
		['Me\u0300o Vui Ve\u0309.png', 'Meo_Vui_Ve', 'Meo_Vui_Ve'],
		['\u0110\u00e1 b\u00f3ng.gif', 'Da_bong', 'Da_bong'],
		['\u0110a\u0301 bo\u0301ng.gif', 'Da_bong', 'Da_bong'],
		['my.cat.v2.png', 'mycatv2', 'my_cat_v2'],
		['my.cat.v2.mp3', 'mycatv2', 'my_cat_v2'],
		['a..b.mp3', '', ''],
		['a..bc.mp3', 'abc', 'a__bc'],
		['a.b.mp3', '', ''],
		['.png', '', ''],
		['ab.png', '', ''],
		[`${'a'.repeat(100)}.png`, 'a'.repeat(62), 'a'.repeat(62)],
		['!@#$%^&*().png', '', ''],
		['\u306d\u3053\u3061\u3083\u3093.png', '', '\u306d\u3053\u3061\u3083\u3093'],
		['\u30d0\u30ba\u30fc\u30ab.mp3', '', '\u30d0\u30ba\u30fc\u30ab'],
		['\u30cf\u3099\u30b9\u3099\u30fc\u30ab.mp3', '', '\u30d0\u30ba\u30fc\u30ab'],
		['\u041c\u043e\u0439 \u043a\u043e\u0442.mp3', '', '\u041c\u043e\u0439_\u043a\u043e\u0442'],
		['\u041c\u043e\u0438\u0306 \u043a\u043e\u0442.mp3', '', '\u041c\u043e\u0439_\u043a\u043e\u0442'],
		[
			'\u041c\u043e\u0439 \u043b\u044e\u0431\u0438\u043c\u044b\u0439 \u043a\u043e\u0442 \u043d\u0430 \u0434\u0430\u0447\u0435.png',
			'',
			'\u041c\u043e\u0439_\u043b\u044e\u0431\u0438\u043c\u044b\u0439_\u043a\u043e\u0442_\u043d\u0430_\u0434\u0430\u0447\u0435'
		],
		['\u8868\u60c5 2.png', '', '\u8868\u60c5_2'],
		['\u8868 2.png', '', ''],
		['cat \u{1F600}.png', 'cat', 'cat_\u{1F600}'],
		['- cat -.png', 'cat', 'cat'],
		['__-cat-__.png', 'cat', 'cat'],
		['a-b-c.png', 'a-b-c', 'a-b-c'],
		['..my.cat..mp3', 'mycat', 'my_cat'],
		['___---.png', '', ''],
		[`${'a'.repeat(61)}_b.png`, 'a'.repeat(61), 'a'.repeat(61)],
		[`${'a'.repeat(60)}--b.png`, 'a'.repeat(60), 'a'.repeat(60)],
		[`${'\u3042'.repeat(20)}a_\u3042.mp3`, '', `${'\u3042'.repeat(20)}a`],
		[`ab${'_'.repeat(60)}cd.png`, '', ''],
		[`__-${'a'.repeat(62)}.png`, 'a'.repeat(62), 'a'.repeat(62)],
		['\u03bc\u03ad\u03c1\u03b1.mp3', '', '\u03bc\u03ad\u03c1\u03b1'],
		['Caf\u00e9 Z\u00fcrich.mp3', 'Cafe_Zurich', 'Cafe_Zurich'],
		['a   b   c.png', 'a_b_c', 'a_b_c'],
		['  ab  .png', '', ''],
		['   .png', '', '']
	])('normalizes %j', (input, expectedEmoji, expectedSound) => {
		expect(fileNameToItemName(input, EMOJI_DISALLOWED, 62)).toBe(expectedEmoji);
		expect(fileNameToItemName(input, undefined, 62, { replaceDots: true })).toBe(expectedSound);
	});

	it('handles names without an extension', () => {
		expect(fileNameToItemName('plain_name', EMOJI_DISALLOWED, 62)).toBe('plain_name');
		expect(fileNameToItemName('plain_name', undefined, 62, { replaceDots: true })).toBe('plain_name');
	});

	it('replaces dots in sound names so they stay sound stickers', () => {
		for (const input of ['my.cat.v2.mp3', 'a..bc.mp3']) {
			const name = fileNameToItemName(input, undefined, 62, { replaceDots: true });
			expect(name.includes('.')).toBe(false);
			expect(isSoundStickerFile('audio/mpeg', name)).toBe(true);
		}
	});

	it('caps automatic names at 62 characters and 64 UTF-8 bytes on whole characters', () => {
		const jp = fileNameToItemName(`${'\u3042'.repeat(27)}.mp3`, undefined, 62, { replaceDots: true });
		expect(jp).toBe('\u3042'.repeat(21));
		expect(jp.length).toBe(21);
		expect(Buffer.byteLength(jp, 'utf8')).toBe(63);

		const ru = fileNameToItemName(`${'\u0430'.repeat(47)}.mp3`, undefined, 62, { replaceDots: true });
		expect(ru).toBe('\u0430'.repeat(32));
		expect(ru.length).toBe(32);
		expect(Buffer.byteLength(ru, 'utf8')).toBe(64);

		const ascii = fileNameToItemName(`${'a'.repeat(62)}.mp3`, undefined, 62, { replaceDots: true });
		expect(ascii).toBe('a'.repeat(62));
		expect(Buffer.byteLength(ascii, 'utf8')).toBe(62);

		const emojiCut = fileNameToItemName(`${'a'.repeat(61)}\u{1F600}b.mp3`, undefined, 62, { replaceDots: true });
		expect(emojiCut).toBe('a'.repeat(61));
		expect(Buffer.byteLength(emojiCut, 'utf8')).toBe(61);
		expect(/[\uD800-\uDFFF]/.test(emojiCut)).toBe(false);

		const emojiFit = fileNameToItemName(`${'a'.repeat(60)}\u{1F600}b.mp3`, undefined, 62, { replaceDots: true });
		expect(emojiFit).toBe(`${'a'.repeat(60)}\u{1F600}`);
		expect(emojiFit.length).toBe(62);
		expect(Buffer.byteLength(emojiFit, 'utf8')).toBe(64);

		const jpEmojiCut = fileNameToItemName(`${'\u3042'.repeat(20)}a\u{1F600}.mp3`, undefined, 62, { replaceDots: true });
		expect(jpEmojiCut).toBe(`${'\u3042'.repeat(20)}a`);
		expect(Buffer.byteLength(jpEmojiCut, 'utf8')).toBe(61);
		expect(/[\uD800-\uDFFF]/.test(jpEmojiCut)).toBe(false);

		const jpEmojiFit = fileNameToItemName(`${'\u3042'.repeat(20)}\u{1F600}.mp3`, undefined, 62, { replaceDots: true });
		expect(jpEmojiFit).toBe(`${'\u3042'.repeat(20)}\u{1F600}`);
		expect(Buffer.byteLength(jpEmojiFit, 'utf8')).toBe(64);

		const zwjCut = fileNameToItemName(`${'a'.repeat(50)}\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}.mp3`, undefined, 62, {
			replaceDots: true
		});
		expect(zwjCut).toBe('a'.repeat(50));
		expect(Buffer.byteLength(zwjCut, 'utf8')).toBe(50);
	});
});

describe('uniqueEmojiName', () => {
	it('returns empty string for empty suggestion', () => {
		expect(uniqueEmojiName('', [':cat:'])).toBe('');
	});

	it('returns the name when free or only suffixed variant is taken', () => {
		expect(uniqueEmojiName('cat', [])).toBe('cat');
		expect(uniqueEmojiName('cat', [':dog:'])).toBe('cat');
		expect(uniqueEmojiName('cat', [':cat_2:'])).toBe('cat');
	});

	it('adds the first free numeric suffix while stripping colons and respecting case', () => {
		expect(uniqueEmojiName('cat', [':cat:'])).toBe('cat_2');
		expect(uniqueEmojiName('cat', [':cat:', ':cat_2:'])).toBe('cat_3');
		expect(uniqueEmojiName('Cat', [':cat:'])).toBe('Cat');
		expect(uniqueEmojiName('cat', [':Cat:'])).toBe('cat');
	});

	it('shortens long bases to stay within maxLength without trailing separators before the suffix', () => {
		const sixtyTwo = 'a'.repeat(62);
		expect(uniqueEmojiName(sixtyTwo, [`:${sixtyTwo}:`])).toBe(`${'a'.repeat(60)}_2`);
		expect(uniqueEmojiName(sixtyTwo, [`:${sixtyTwo}:`]).length).toBe(62);

		const takenUpToNine = [`:${sixtyTwo}:`, ...Array.from({ length: 8 }, (_, i) => `:${'a'.repeat(60)}_${i + 2}:`)];
		expect(uniqueEmojiName(sixtyTwo, takenUpToNine)).toBe(`${'a'.repeat(59)}_10`);
		expect(uniqueEmojiName(sixtyTwo, takenUpToNine).length).toBe(62);

		const trailingUnderscore = `${'a'.repeat(59)}_bc`;
		expect(uniqueEmojiName(trailingUnderscore, [`:${trailingUnderscore}:`])).toBe(`${'a'.repeat(59)}_2`);

		const trailingDashUnderscore = `${'a'.repeat(58)}-_bc`;
		expect(uniqueEmojiName(trailingDashUnderscore, [`:${trailingDashUnderscore}:`])).toBe(`${'a'.repeat(58)}_2`);
	});
});
