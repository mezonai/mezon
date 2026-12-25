import { formatAudioFileSize, formatAudioTime, isSoundStickerFile, isVoiceMessageFile, splitAudioFileName } from './audioMessage';

describe('audio message helpers', () => {
	it.each([
		['audio-1798153949476.m4a', true],
		['voice_1798153949476.ogg', true],
		['voice-3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.m4a', true],
		['audio-17981539494.m4a', false],
		['voice-notes.mp3', false],
		['City lights - evening edit.mp3', false],
		[undefined, false]
	])('tells a voice message from its name: %s', (name, expected) => {
		expect(isVoiceMessageFile(name)).toBe(expected);
	});

	it('takes a sound sticker for audio/mpeg with a name that has no ending', () => {
		expect(isSoundStickerFile('audio/mpeg', 'airhorn')).toBe(true);
		expect(isSoundStickerFile('audio/mpeg', 'song.mp3')).toBe(false);
		expect(isSoundStickerFile('audio', 'airhorn')).toBe(false);
	});

	it.each([
		['City lights - evening edit.mp3', 'City lights - evenin', 'g edit.mp3'],
		['Chill mix 🎧 2026.mp3', 'Chill mix ', '🎧 2026.mp3'],
		['Nhạc nền Tết 🇻🇳 2026.mp3', 'Nhạc nền Tết ', '🇻🇳 2026.mp3'],
		['Acoustic night 👩‍🎤 set.mp3', 'Acoustic night', ' 👩‍🎤 set.mp3'],
		['Nhạc Tết cả nhà.mp3'.normalize('NFD'), 'Nhạc Tết c'.normalize('NFD'), 'ả nhà.mp3'.normalize('NFD')],
		['a.mp3', 'a.m', 'p3'],
		['', '', '']
	])('cuts a name between whole characters: %s', (name, head, tail) => {
		expect(splitAudioFileName(name)).toEqual([head, tail]);
	});

	it('still keeps an emoji whole in a browser without Intl.Segmenter', () => {
		const intl = Intl as { Segmenter?: unknown };
		const original = intl.Segmenter;
		intl.Segmenter = undefined;
		try {
			expect(splitAudioFileName('Chill mix 🎧 2026.mp3')).toEqual(['Chill mix ', '🎧 2026.mp3']);
		} finally {
			intl.Segmenter = original;
		}
	});

	it('formats lengths with hours only when needed', () => {
		expect(formatAudioTime(0)).toBe('0:00');
		expect(formatAudioTime(230.9)).toBe('3:50');
		expect(formatAudioTime(4360)).toBe('1:12:40');
	});

	it('formats sizes the way the card shows them', () => {
		expect(formatAudioFileSize(undefined)).toBe('');
		expect(formatAudioFileSize(512)).toBe('512 B');
		expect(formatAudioFileSize(63175)).toBe('63 KB');
		expect(formatAudioFileSize(4400000)).toBe('4.4 MB');
	});
});
