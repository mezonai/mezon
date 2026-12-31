import { fileNameToItemName } from './fileNameToItemName';

const EMOJI_DISALLOWED = /[^a-zA-Z0-9_-]/g;

describe('fileNameToItemName', () => {
	it.each([
		['happy_cat.png', 'happy_cat', 'happy_cat'],
		['M\u00e8o Vui V\u1ebb.png', 'Meo_Vui_Ve', 'Meo_Vui_Ve'],
		['Me\u0300o Vui Ve\u0309.png', 'Meo_Vui_Ve', 'Meo_Vui_Ve'],
		['\u0110\u00e1 b\u00f3ng.gif', 'Da_bong', 'Da_bong'],
		['\u0110a\u0301 bo\u0301ng.gif', 'Da_bong', 'Da_bong'],
		['my.cat.v2.png', 'mycatv2', 'my.cat.v2'],
		['.png', '', ''],
		['ab.png', '', ''],
		[`${'a'.repeat(100)}.png`, 'a'.repeat(62), 'a'.repeat(62)],
		['!@#$%^&*().png', '', '!@#$%^&*()'],
		['\u306d\u3053\u3061\u3083\u3093.png', '', '\u306d\u3053\u3061\u3083\u3093'],
		['\u30d0\u30ba\u30fc\u30ab.mp3', '', '\u30d0\u30ba\u30fc\u30ab'],
		['\u30cf\u3099\u30b9\u3099\u30fc\u30ab.mp3', '', '\u30d0\u30ba\u30fc\u30ab'],
		['a   b   c.png', 'a_b_c', 'a_b_c'],
		['  ab  .png', '', ''],
		['   .png', '', '']
	])('normalizes %j', (input, expectedEmoji, expectedSound) => {
		expect(fileNameToItemName(input, EMOJI_DISALLOWED, 62)).toBe(expectedEmoji);
		expect(fileNameToItemName(input, undefined, 62)).toBe(expectedSound);
	});

	it('handles names without an extension', () => {
		expect(fileNameToItemName('plain_name', EMOJI_DISALLOWED, 62)).toBe('plain_name');
		expect(fileNameToItemName('plain_name', undefined, 62)).toBe('plain_name');
	});
});
