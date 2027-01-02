export const MEDIA_RESIZE_THRESHOLD = 10 * 1024 * 1024;
const MAX_USEFUL_SIZE_RATIO = 0.8;

const IMAGE_MAX_SIDE = 2048;
const HIGH_QUALITY_IMAGE_MAX_SIDE = 2560;
const TALL_IMAGE_RATIO = 3;
const TALL_IMAGE_SHORT_SIDE = 1080;
const TALL_IMAGE_MAX_SIDE = 16000;

const VIDEO_MAX_SIDE = 1280;
const HIGH_QUALITY_VIDEO_MAX_SIDE = 1920;
const VIDEO_MAX_BITRATE = 2_600_000;
const HIGH_QUALITY_VIDEO_MAX_BITRATE = 5_000_000;
const VIDEO_MIN_BITRATE_AT_720P = 2_260_000;
const VIDEO_MAX_FRAME_RATE = 30;
const HIGH_QUALITY_VIDEO_MAX_FRAME_RATE = 60;
const HEVC_TO_H264_BITRATE_FACTOR = 1.25;
const MIN_VIDEO_SIDE = 16;
const MAX_EARLY_FRAME_INTERVALS = 0.25;
const MAX_LATE_FRAME_INTERVALS = 0.1;
export const RESIZED_AUDIO_BITRATE = 128_000;

export type MediaSize = { width: number; height: number };

export type VideoSourceInfo = MediaSize & { fileSize: number; duration: number; frameRate: number; isHevcOrAv1: boolean };

export type VideoTarget = MediaSize & { bitrate: number; frameRate: number };

export function getResizedImageSize({ width, height }: MediaSize, highQuality: boolean): MediaSize {
	const longest = Math.max(width, height);
	const shortest = Math.min(width, height);
	if (shortest <= 0) return { width, height };
	const scale =
		longest / shortest > TALL_IMAGE_RATIO
			? Math.min(1, TALL_IMAGE_SHORT_SIDE / shortest, TALL_IMAGE_MAX_SIDE / longest)
			: Math.min(1, (highQuality ? HIGH_QUALITY_IMAGE_MAX_SIDE : IMAGE_MAX_SIDE) / longest);
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function isUsefulReduction(originalSize: number, resizedSize: number): boolean {
	return resizedSize <= originalSize * MAX_USEFUL_SIZE_RATIO;
}

const evenVideoSide = (value: number) => Math.max(MIN_VIDEO_SIDE, Math.round(value / 2) * 2);

export function getVideoTarget(source: VideoSourceInfo, highQuality: boolean): VideoTarget | undefined {
	const { fileSize, duration, frameRate, isHevcOrAv1 } = source;
	if (fileSize < MEDIA_RESIZE_THRESHOLD || !(duration > 0) || !(Math.min(source.width, source.height) > 0)) return undefined;

	const scale = Math.min(1, (highQuality ? HIGH_QUALITY_VIDEO_MAX_SIDE : VIDEO_MAX_SIDE) / Math.max(source.width, source.height));
	const width = evenVideoSide(source.width * scale);
	const height = evenVideoSide(source.height * scale);

	const sourceBitrate = ((fileSize * 8) / duration) * (isHevcOrAv1 ? HEVC_TO_H264_BITRATE_FACTOR : 1);
	const minBitrate = (VIDEO_MIN_BITRATE_AT_720P * width * height) / (1280 * 720);
	if (sourceBitrate < minBitrate) return undefined;

	const maxBitrate = highQuality ? HIGH_QUALITY_VIDEO_MAX_BITRATE : VIDEO_MAX_BITRATE;
	const bitrate = Math.min(Math.max(sourceBitrate * scale, minBitrate), maxBitrate);
	if (!isUsefulReduction(fileSize, ((bitrate + RESIZED_AUDIO_BITRATE) * duration) / 8)) return undefined;

	const maxFrameRate = highQuality ? HIGH_QUALITY_VIDEO_MAX_FRAME_RATE : VIDEO_MAX_FRAME_RATE;
	return {
		width,
		height,
		bitrate: Math.floor(bitrate),
		frameRate: frameRate > 0 ? Math.min(Math.max(frameRate, 1), maxFrameRate) : VIDEO_MAX_FRAME_RATE
	};
}

const isSameTarget = <T extends object>(standard: T, highQuality: T | undefined) =>
	Boolean(highQuality) && (Object.keys(standard) as (keyof T)[]).every((key) => standard[key] === highQuality?.[key]);

export function hasImageQualityChoice(size: MediaSize): boolean {
	return !isSameTarget(getResizedImageSize(size, false), getResizedImageSize(size, true));
}

export function hasVideoQualityChoice(source: VideoSourceInfo): boolean {
	const standard = getVideoTarget(source, false);
	return Boolean(standard) && !isSameTarget(standard as VideoTarget, getVideoTarget(source, true));
}

export function createFrameRateLimiter(maxFrameRate: number): (timestamp: number) => boolean {
	const interval = 1 / maxFrameRate;
	let nextFrameAt = -Infinity;
	return (timestamp) => {
		if (timestamp < nextFrameAt - interval * MAX_EARLY_FRAME_INTERVALS) return false;
		nextFrameAt = Math.max(nextFrameAt, timestamp - interval * MAX_LATE_FRAME_INTERVALS) + interval;
		return true;
	};
}
