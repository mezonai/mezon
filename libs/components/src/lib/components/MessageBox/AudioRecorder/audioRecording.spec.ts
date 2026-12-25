import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createAudioRecording } from './audioRecording';

class FakeMediaRecorder {
	static isTypeSupported = () => true;
	static last: FakeMediaRecorder;
	mimeType = 'audio/webm;codecs=opus';
	state: 'inactive' | 'recording' = 'inactive';
	onstart: (() => void) | null = null;
	onstop: (() => void) | null = null;
	onerror: (() => void) | null = null;
	ondataavailable: ((event: { data: Blob }) => void) | null = null;
	constructor() {
		FakeMediaRecorder.last = this;
	}
	start() {
		this.state = 'recording';
	}
	stop() {
		this.state = 'inactive';
	}
}

describe('createAudioRecording', () => {
	const originalRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
	const stream = { getTracks: () => [] } as unknown as MediaStream;
	let now = 0;

	beforeEach(() => {
		(globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeMediaRecorder;
		jest.spyOn(performance, 'now').mockImplementation(() => now);
	});

	afterEach(() => {
		(globalThis as { MediaRecorder?: unknown }).MediaRecorder = originalRecorder;
		jest.restoreAllMocks();
	});

	it('measures the length between the start and the stop of the recorder', async () => {
		const capture = createAudioRecording(stream);
		const recorder = FakeMediaRecorder.last;
		now = 1000;
		recorder.onstart?.();
		expect(capture.getDuration()).toBeUndefined();
		recorder.ondataavailable?.({ data: new Blob(['a'], { type: 'audio/webm' }) });
		now = 5230;
		capture.stop();
		recorder.onstop?.();
		await expect(capture.result).resolves.toBeInstanceOf(Blob);
		expect(capture.getDuration()).toBe(4);
	});

	it('gives at least one second for a very short recording', () => {
		const capture = createAudioRecording(stream);
		const recorder = FakeMediaRecorder.last;
		now = 200;
		recorder.onstart?.();
		now = 500;
		recorder.onstop?.();
		expect(capture.getDuration()).toBe(1);
	});
});
