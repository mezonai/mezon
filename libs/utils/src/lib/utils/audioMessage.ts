const VOICE_MESSAGE_NAME = /^(?:(?:audio-|voice_)\d{13}|voice-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.[a-z0-9]+)?$/i;

export const isVoiceMessageFile = (filename?: string): boolean => VOICE_MESSAGE_NAME.test(filename || '');

export const isSoundStickerFile = (filetype?: string, filename?: string): boolean =>
	filetype === 'audio/mpeg' && !!filename && !/\.[a-z0-9]{1,5}$/i.test(filename);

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
