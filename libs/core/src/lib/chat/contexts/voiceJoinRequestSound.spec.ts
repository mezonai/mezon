import { playVoiceJoinRequestSound, shouldRingForVoiceJoinRequest } from './voiceJoinRequestSound';

let mockPreferredOutput = 'default';

jest.mock('@mezon/utils', () => ({
	getPreferredOutputDeviceId: () => mockPreferredOutput,
	sinkIdForHtmlMediaElement: (deviceId: string) => (deviceId === 'default' ? '' : deviceId)
}));

describe('shouldRingForVoiceJoinRequest', () => {
	it('rings for a new request to the room the user is in', () => {
		expect(shouldRingForVoiceJoinRequest({ channel_id: '5', action: 0 }, true, '5')).toBe(true);
	});

	it('rings when the event leaves the default action out', () => {
		expect(shouldRingForVoiceJoinRequest({ channel_id: '5' } as { channel_id: string; action: number }, true, '5')).toBe(true);
	});

	it('stays silent for a request to another room', () => {
		expect(shouldRingForVoiceJoinRequest({ channel_id: '6', action: 0 }, true, '5')).toBe(false);
	});

	it('stays silent when the user is not in a voice room', () => {
		expect(shouldRingForVoiceJoinRequest({ channel_id: '5', action: 0 }, false, '5')).toBe(false);
		expect(shouldRingForVoiceJoinRequest({ channel_id: '5', action: 0 }, true, undefined)).toBe(false);
	});

	it('stays silent for a withdrawn request', () => {
		expect(shouldRingForVoiceJoinRequest({ channel_id: '5', action: 1 }, true, '5')).toBe(false);
	});
});

describe('playVoiceJoinRequestSound', () => {
	const originalAudio = (globalThis as { Audio?: unknown }).Audio;

	afterEach(() => {
		(globalThis as { Audio?: unknown }).Audio = originalAudio;
		mockPreferredOutput = 'default';
	});

	const flush = async () => {
		for (let i = 0; i < 5; i++) await Promise.resolve();
	};

	function fakeAudio(play: () => Promise<void>, setSinkId?: (id: string) => Promise<void>) {
		const listeners = new Map<string, () => void>();
		const audio = {
			src: '',
			volume: 1,
			play: jest.fn(play),
			setSinkId: setSinkId ? jest.fn(setSinkId) : undefined,
			addEventListener: jest.fn((type: string, listener: () => void) => listeners.set(type, listener)),
			removeEventListener: jest.fn((type: string) => listeners.delete(type)),
			listeners
		};
		const Audio = jest.fn((src: string) => {
			audio.src = src;
			return audio;
		});
		(globalThis as { Audio?: unknown }).Audio = Audio;
		return { audio, Audio };
	}

	it('plays the two-strike chime at half volume', () => {
		const { audio, Audio } = fakeAudio(() => Promise.resolve());

		playVoiceJoinRequestSound();

		expect(Audio).toHaveBeenCalledWith('/assets/audio/noti-linux.mp3');
		expect(audio.volume).toBe(0.5);
		expect(audio.play).toHaveBeenCalledTimes(1);
	});

	it('releases the element once the chime ends', () => {
		const { audio } = fakeAudio(() => Promise.resolve());

		playVoiceJoinRequestSound();
		audio.listeners.get('ended')?.();

		expect(audio.src).toBe('');
		expect(audio.listeners.size).toBe(0);
	});

	it('releases the element when playback is refused', async () => {
		const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const { audio } = fakeAudio(() => Promise.reject(new Error('NotAllowedError')));

		playVoiceJoinRequestSound();
		await flush();

		expect(audio.src).toBe('');
		expect(audio.listeners.size).toBe(0);
		error.mockRestore();
	});

	it('plays on the speaker picked for voice', async () => {
		mockPreferredOutput = 'headset-1';
		const { audio } = fakeAudio(
			() => Promise.resolve(),
			() => Promise.resolve()
		);

		playVoiceJoinRequestSound();
		expect(audio.play).not.toHaveBeenCalled();
		await flush();

		expect(audio.setSinkId).toHaveBeenCalledWith('headset-1');
		expect(audio.play).toHaveBeenCalledTimes(1);
	});

	it('still plays on the default speaker when the picked one is gone', async () => {
		mockPreferredOutput = 'unplugged';
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { audio } = fakeAudio(
			() => Promise.resolve(),
			() => Promise.reject(new Error('NotFoundError'))
		);

		playVoiceJoinRequestSound();
		await flush();

		expect(audio.play).toHaveBeenCalledTimes(1);
		warn.mockRestore();
	});
});
