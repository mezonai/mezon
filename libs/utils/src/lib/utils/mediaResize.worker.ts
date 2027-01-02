import type { InputVideoTrack } from 'mediabunny';
import { AppendOnlyStreamTarget, BlobSource, Conversion, Input, MATROSKA, MP4, Mp4OutputFormat, Output, QTFF, Quality, WEBM } from 'mediabunny';
import type { MediaSize, VideoSourceInfo } from './mediaResizeLimits';
import {
	RESIZED_AUDIO_BITRATE,
	createFrameRateLimiter,
	getResizedImageSize,
	getVideoTarget,
	hasVideoQualityChoice,
	isUsefulReduction
} from './mediaResizeLimits';

export type ResizedMedia = MediaSize & { blob: Blob };

export type MediaResizeRequest = { id: number; file: File } & (
	| { action: 'hasVideoQualityChoice' }
	| { action: 'resizeImage' | 'resizeVideo'; highQuality: boolean }
);

export type MediaResizeReply = { id: number } & ({ working: true } | { result?: ResizedMedia | boolean } | { error: string });

const RESIZED_IMAGE_TYPE = 'image/jpeg';
const RESIZED_IMAGE_QUALITY = 0.9;
const RESIZED_VIDEO_TYPE = 'video/mp4';
const KEY_FRAME_INTERVAL_SECONDS = 2;
const FRAME_RATE_SAMPLE_PACKETS = 120;
const WORKING_REPORT_INTERVAL_MS = 1000;

const scope = globalThis as unknown as {
	onmessage: ((event: MessageEvent<MediaResizeRequest>) => void) | null;
	postMessage: (message: MediaResizeReply) => void;
};

let encoderFrameRate: number | undefined;

if (typeof VideoEncoder !== 'undefined') {
	globalThis.VideoEncoder = class extends VideoEncoder {
		configure(config: VideoEncoderConfig) {
			super.configure({ ...config, framerate: config.framerate ?? encoderFrameRate });
		}
	};
}

async function resizeImage(file: File, highQuality: boolean): Promise<ResizedMedia | undefined> {
	const bitmap = await createImageBitmap(file);
	try {
		const { width, height } = getResizedImageSize(bitmap, highQuality);
		const canvas = new OffscreenCanvas(width, height);
		const context = canvas.getContext('2d');
		if (!context) return undefined;
		context.fillStyle = 'white';
		context.fillRect(0, 0, width, height);
		context.imageSmoothingQuality = 'high';
		context.drawImage(bitmap, 0, 0, width, height);
		const blob = await canvas.convertToBlob({ type: RESIZED_IMAGE_TYPE, quality: RESIZED_IMAGE_QUALITY });
		return isUsefulReduction(file.size, blob.size) ? { blob, width, height } : undefined;
	} finally {
		bitmap.close();
	}
}

const openVideo = (file: File) => new Input({ source: new BlobSource(file), formats: [MP4, QTFF, MATROSKA, WEBM] });

async function readVideoSource(file: File, input: Input, track: InputVideoTrack): Promise<VideoSourceInfo> {
	const [width, height, codec, metadataDuration, stats] = await Promise.all([
		track.getDisplayWidth(),
		track.getDisplayHeight(),
		track.getCodec(),
		input.getDurationFromMetadata(),
		track.computePacketStats(FRAME_RATE_SAMPLE_PACKETS)
	]);
	return {
		width,
		height,
		fileSize: file.size,
		duration: metadataDuration ?? (await input.computeDuration()),
		frameRate: Number.isFinite(stats.averagePacketRate) ? stats.averagePacketRate : 0,
		isHevcOrAv1: codec === 'hevc' || codec === 'av1'
	};
}

async function prepareVideo(file: File, input: Input, highQuality: boolean, onWorking?: () => void) {
	const track = await input.getPrimaryVideoTrack();
	if (!track) return undefined;
	const source = await readVideoSource(file, input, track);
	const target = getVideoTarget(source, highQuality);
	if (!target) return undefined;

	const chunks: Blob[] = [];
	const output = new Output({
		format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
		target: new AppendOnlyStreamTarget(
			new WritableStream({
				write: (chunk) => {
					chunks.push(new Blob([chunk]));
					onWorking?.();
				}
			})
		)
	});
	const keepsFrameAt = target.frameRate < source.frameRate ? createFrameRateLimiter(target.frameRate) : undefined;
	const conversion = await Conversion.init({
		input,
		output,
		tracks: 'primary',
		tags: {},
		showWarnings: false,
		video: {
			width: target.width,
			height: target.height,
			fit: 'fill',
			codec: 'avc',
			quality: new Quality({ bitrate: target.bitrate }),
			process: keepsFrameAt && ((sample) => (keepsFrameAt(sample.timestamp) ? sample : null)),
			keyFrameInterval: KEY_FRAME_INTERVAL_SECONDS,
			allowTransformationMetadata: false
		},
		audio: async (audioTrack) =>
			(await audioTrack.getCodec()) === 'aac' ? {} : { codec: 'aac', quality: new Quality({ bitrate: RESIZED_AUDIO_BITRATE }) }
	});
	const audio = await input.getPrimaryAudioTrack();
	const keepsEveryTrack = [track, audio].every((required) => !required || conversion.utilizedTracks.includes(required));
	return conversion.isValid && keepsEveryTrack ? { conversion, source, target, chunks } : undefined;
}

async function canChooseVideoQuality(file: File): Promise<boolean> {
	const input = openVideo(file);
	try {
		const prepared = await prepareVideo(file, input, false);
		await prepared?.conversion.cancel();
		return Boolean(prepared && hasVideoQualityChoice(prepared.source));
	} finally {
		input.dispose();
	}
}

async function resizeVideo(file: File, highQuality: boolean, onWorking: () => void): Promise<ResizedMedia | undefined> {
	const input = openVideo(file);
	try {
		const prepared = await prepareVideo(file, input, highQuality, onWorking);
		if (!prepared) return undefined;
		const { conversion, target, chunks } = prepared;
		conversion.onProgress = onWorking;
		encoderFrameRate = target.frameRate;
		await conversion.execute();

		const blob = new Blob(chunks, { type: RESIZED_VIDEO_TYPE });
		return isUsefulReduction(file.size, blob.size) ? { blob, width: target.width, height: target.height } : undefined;
	} finally {
		input.dispose();
	}
}

function workingReporter(id: number): () => void {
	let reportedAt = 0;
	return () => {
		const now = Date.now();
		if (now - reportedAt < WORKING_REPORT_INTERVAL_MS) return;
		reportedAt = now;
		scope.postMessage({ id, working: true });
	};
}

function run(request: MediaResizeRequest): Promise<ResizedMedia | boolean | undefined> {
	switch (request.action) {
		case 'hasVideoQualityChoice':
			return canChooseVideoQuality(request.file);
		case 'resizeImage':
			return resizeImage(request.file, request.highQuality);
		case 'resizeVideo':
			return resizeVideo(request.file, request.highQuality, workingReporter(request.id));
	}
}

scope.onmessage = ({ data }) => {
	run(data).then(
		(result) => scope.postMessage({ id: data.id, result }),
		(error) => scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
	);
};
