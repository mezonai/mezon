import {
	MEDIA_RESIZE_THRESHOLD,
	createFrameRateLimiter,
	getResizedImageSize,
	getVideoTarget,
	hasImageQualityChoice,
	hasVideoQualityChoice,
	isUsefulReduction
} from './mediaResizeLimits';

const MIB = 1024 * 1024;
const video = { width: 1920, height: 1080, fileSize: 100 * MIB, duration: 60, frameRate: 30, isHevcOrAv1: false };
const fileSizeFor = (bitrate: number, duration: number) => Math.ceil((bitrate * duration) / 8);

it.each([
	[{ width: 4000, height: 3000 }, false, { width: 2048, height: 1536 }],
	[{ width: 4000, height: 3000 }, true, { width: 2560, height: 1920 }],
	[{ width: 3000, height: 4000 }, false, { width: 1536, height: 2048 }],
	[{ width: 1000, height: 800 }, false, { width: 1000, height: 800 }],
	[{ width: 1080, height: 8000 }, false, { width: 1080, height: 8000 }],
	[{ width: 2160, height: 16000 }, false, { width: 1080, height: 8000 }],
	[{ width: 1080, height: 32000 }, true, { width: 540, height: 16000 }],
	[{ width: 0, height: 10 }, false, { width: 0, height: 10 }]
])('resizes an image of %o (high quality: %s)', (size, highQuality, expected) => {
	expect(getResizedImageSize(size, highQuality)).toEqual(expected);
});

it('keeps the original unless at least a fifth of it is saved', () => {
	expect(isUsefulReduction(100, 80)).toBe(true);
	expect(isUsefulReduction(100, 81)).toBe(false);
});

it.each([
	[false, { width: 1280, height: 720, bitrate: 2_600_000, frameRate: 30 }],
	[true, { width: 1920, height: 1080, bitrate: 5_000_000, frameRate: 60 }]
])('caps the size, bitrate and frame rate of a 4K video (high quality: %s)', (highQuality, expected) => {
	const target = getVideoTarget({ ...video, width: 3840, height: 2160, frameRate: 60 }, highQuality);
	expect(target).toEqual(expected);
});

it('keeps an upright video upright', () => {
	expect(getVideoTarget({ ...video, width: 1080, height: 1920 }, false)).toMatchObject({ width: 720, height: 1280 });
});

it('never raises the frame rate or the size of a small video', () => {
	expect(getVideoTarget({ ...video, width: 640, height: 360, frameRate: 24 }, true)).toMatchObject({ width: 640, height: 360, frameRate: 24 });
	expect(getVideoTarget({ ...video, frameRate: 0 }, true)?.frameRate).toBe(30);
});

it.each([
	['smaller than the threshold', { fileSize: MEDIA_RESIZE_THRESHOLD - 1, duration: 5 }],
	['without a duration', { duration: 0 }],
	['without a size', { width: 0 }],
	['already at a low bitrate', { width: 1280, height: 720, duration: 600, fileSize: fileSizeFor(2_000_000, 600) }],
	['that would barely shrink', { width: 1280, height: 720, duration: 600, fileSize: fileSizeFor(3_000_000, 600) }]
])('leaves a video alone when it is %s', (_reason, source) => {
	expect(getVideoTarget({ ...video, ...source }, false)).toBeUndefined();
});

it('counts HEVC and AV1 as needing more H.264 bitrate', () => {
	const source = { ...video, width: 640, height: 360, duration: 300, fileSize: fileSizeFor(460_000, 300) };
	expect(getVideoTarget(source, false)).toBeUndefined();
	const larger = { ...video, width: 1280, height: 720, duration: 300, fileSize: fileSizeFor(1_900_000, 300) };
	expect(getVideoTarget(larger, false)).toBeUndefined();
	expect(getVideoTarget({ ...larger, fileSize: fileSizeFor(3_500_000, 300), isHevcOrAv1: true }, false)).toMatchObject({ bitrate: 2_600_000 });
});

it('offers the quality choice only when it changes what is sent', () => {
	expect(hasImageQualityChoice({ width: 4000, height: 3000 })).toBe(true);
	expect(hasImageQualityChoice({ width: 1000, height: 800 })).toBe(false);
	expect(hasImageQualityChoice({ width: 1080, height: 8000 })).toBe(false);
	expect(hasVideoQualityChoice(video)).toBe(true);
	expect(hasVideoQualityChoice({ ...video, width: 1280, height: 720, duration: 300 })).toBe(false);
});

it.each([
	[60, 30, 300],
	[59.94, 30, 300],
	[50, 30, 300],
	[45, 30, 400],
	[119.88, 60, 300],
	[120, 60, 300],
	[30.02, 30, 600]
])('thins %s fps out evenly to at most %s fps', (sourceRate, maxRate, expectedFrames) => {
	const keeps = createFrameRateLimiter(maxRate);
	const jitter = (index: number) => (index % 3) * 0.001 - 0.001;
	const kept = Array.from({ length: 600 }, (_, index) => index).filter((index) => keeps(Math.max(0, index / sourceRate + jitter(index))));
	expect(Math.abs(kept.length - expectedFrames)).toBeLessThanOrEqual(2);
	const steps = new Set(kept.slice(1).map((frame, index) => frame - kept[index]));
	expect(Math.max(...steps)).toBeLessThanOrEqual(Math.ceil(sourceRate / maxRate));
});
