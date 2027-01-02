const VOICE_MESSAGE_NAME = /^(?:(?:audio-|voice_)\d{13}|voice-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.[a-z0-9]+)?$/i;

export const isVoiceMessageFile = (filename?: string): boolean => VOICE_MESSAGE_NAME.test(filename || '');

export const isSoundStickerFile = (filetype?: string, filename?: string): boolean =>
	filetype === 'audio/mpeg' && !!filename && !/\.[a-z0-9]{1,5}$/i.test(filename);

type GraphemeSegmenter = new (
	locales: undefined,
	options: { granularity: 'grapheme' }
) => { segment: (text: string) => Iterable<{ segment: string }> };

export const splitCharacters = (text: string): string[] => {
	const { Segmenter } = Intl as typeof Intl & { Segmenter?: GraphemeSegmenter };
	if (!Segmenter) return Array.from(text);
	return Array.from(new Segmenter(undefined, { granularity: 'grapheme' }).segment(text), ({ segment }) => segment);
};

export const splitAudioFileName = (name: string): [string, string] => {
	const characters = splitCharacters(name);
	const ending = name.match(/\.[a-z0-9]{1,6}$/i)?.[0] ?? '';
	const cut = characters.length - Math.min(Math.floor(characters.length / 2), ending.length + 6);
	return [characters.slice(0, cut).join(''), characters.slice(cut).join('')];
};

export const formatAudioTime = (totalSeconds: number): string => {
	const seconds = Math.max(0, Math.floor(totalSeconds));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const rest = String(seconds % 60).padStart(2, '0');
	return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};

export const formatAudioFileSize = (bytes?: number): string => {
	if (!bytes || bytes < 0) return '';
	if (bytes < 1000) return `${bytes} B`;
	if (bytes < 1000 * 1000) return `${Math.round(bytes / 1000)} KB`;
	return `${(bytes / 1000 / 1000).toFixed(1)} MB`;
};
