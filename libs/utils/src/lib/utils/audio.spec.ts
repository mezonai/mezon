import { readAudioDuration } from './audio';

type FakeAudio = {
	src: string;
	preload: string;
	duration: number;
	currentTime: number;
	onloadedmetadata: (() => void) | null;
	ondurationchange: (() => void) | null;
	onerror: (() => void) | null;
	removeAttribute: jest.Mock;
	load: jest.Mock;
};

describe('readAudioDuration', () => {
	const originalDocument = globalThis.document;
	let audio: FakeAudio;

	beforeEach(() => {
		audio = {
			src: '',
			preload: '',
			duration: NaN,
			currentTime: 0,
			onloadedmetadata: null,
			ondurationchange: null,
			onerror: null,
			removeAttribute: jest.fn(),
			load: jest.fn()
		};
		(globalThis as { document?: unknown }).document = { createElement: jest.fn(() => audio) };
		jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recording');
		jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
	});

	afterEach(() => {
		(globalThis as { document?: unknown }).document = originalDocument;
		jest.restoreAllMocks();
		jest.useRealTimers();
	});

	it('reads whole seconds from the metadata of a local file and releases it', async () => {
		const result = readAudioDuration(new Blob(['a'], { type: 'audio/mpeg' }));
		expect(audio.src).toBe('blob:recording');
		expect(audio.preload).toBe('metadata');
		audio.duration = 229.6;
		audio.onloadedmetadata?.();
		await expect(result).resolves.toBe(230);
		expect(audio.removeAttribute).toHaveBeenCalledWith('src');
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:recording');
	});

	it('seeks to the end of a recording whose header has no length', async () => {
		const result = readAudioDuration(new Blob(['a'], { type: 'audio/webm' }));
		audio.duration = Infinity;
		Object.defineProperty(audio, 'seeking', { value: true });
		audio.onloadedmetadata?.();
		expect(audio.currentTime).toBe(Number.MAX_SAFE_INTEGER);
		audio.ondurationchange?.();
		audio.duration = 12.2;
		audio.ondurationchange?.();
		await expect(result).resolves.toBe(12);
	});

	it('stops at once when the browser will not seek to the end of a recording', async () => {
		const result = readAudioDuration('blob:firefox-webm');
		audio.duration = Infinity;
		Object.defineProperty(audio, 'seeking', { value: false });
		audio.onloadedmetadata?.();
		await expect(result).resolves.toBeUndefined();
		expect(audio.ondurationchange).toBeNull();
	});

	it('gives at least one second for a short clip', async () => {
		const result = readAudioDuration('blob:short');
		audio.duration = 0.3;
		audio.onloadedmetadata?.();
		await expect(result).resolves.toBe(1);
		expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	});

	it('gives no length for a file the browser cannot open', async () => {
		const result = readAudioDuration('blob:broken');
		audio.onerror?.();
		await expect(result).resolves.toBeUndefined();
	});

	it('gives up after the timeout', async () => {
		jest.useFakeTimers();
		const result = readAudioDuration('blob:slow', 100);
		jest.advanceTimersByTime(100);
		await expect(result).resolves.toBeUndefined();
		expect(audio.onloadedmetadata).toBeNull();
	});
});
