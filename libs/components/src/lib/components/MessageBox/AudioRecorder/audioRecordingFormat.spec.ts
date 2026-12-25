import { afterEach, describe, expect, it } from '@jest/globals';
import { createAudioRecording } from './audioRecording';

const createdWith: Array<string | undefined> = [];
let supported: string[] = [];

class FakeMediaRecorder {
	static isTypeSupported = (type: string) => supported.includes(type);
	mimeType: string;
	state = 'inactive';
	ondataavailable: ((event: { data: Blob }) => void) | null = null;
	onstop: (() => void) | null = null;
	onstart: (() => void) | null = null;
	onerror: (() => void) | null = null;
	constructor(_stream: MediaStream, options?: { mimeType?: string }) {
		createdWith.push(options?.mimeType);
		this.mimeType = options?.mimeType ?? '';
	}
	start() {
		this.state = 'recording';
	}
	stop() {
		this.state = 'inactive';
	}
}

const stream = { getTracks: () => [] } as unknown as MediaStream;

const recordWith = (types: string[]) => {
	supported = types;
	(globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeMediaRecorder;
	createAudioRecording(stream).cancel();
	return createdWith[createdWith.length - 1];
};

describe('recording format', () => {
	afterEach(() => {
		createdWith.length = 0;
	});

	it('takes Ogg Opus when the browser cannot record MP4 but can record both Ogg and WebM', () => {
		expect(recordWith(['audio/webm;codecs=opus', 'audio/ogg;codecs=opus'])).toBe('audio/ogg;codecs=opus');
	});

	it('still takes MP4 when the browser can record it', () => {
		expect(recordWith(['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'])).toBe(
			'audio/mp4;codecs=mp4a.40.2'
		);
	});

	it('takes WebM Opus when it is the only type the browser can record', () => {
		expect(recordWith(['audio/webm;codecs=opus'])).toBe('audio/webm;codecs=opus');
	});
});
