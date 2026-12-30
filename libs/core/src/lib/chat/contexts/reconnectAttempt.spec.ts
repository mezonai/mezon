import type { HealthyEndpointResult } from '@mezon/transport';
import {
	beginReconnectWave,
	consumeReconnectAttempt,
	getReconnectWaveAttempts,
	MAX_RECONNECT_ATTEMPTS_PER_WAVE
} from '../utils/socketReconnectBudget';
import { prepareReconnectAttempt, RECONNECT_WAVE_COOLDOWN_MS } from './reconnectAttempt';

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { mezonReconnectWaveReset: 'mezon:reconnect-wave-reset' } }), { virtual: true });

describe('prepareReconnectAttempt', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		beginReconnectWave();
	});

	afterEach(() => jest.useRealTimers());

	function setup(verdict: HealthyEndpointResult) {
		const askHealthyEndpoint = jest.fn(() => new Promise<HealthyEndpointResult>((resolve) => setTimeout(() => resolve(verdict), 50)));
		const onSessionRejected = jest.fn();
		const onWaveExhausted = jest.fn();
		const options = { askHealthyEndpoint, onSessionRejected, onWaveExhausted };
		return { ...options, prepare: () => prepareReconnectAttempt(options) };
	}

	function exhaustWave() {
		for (let attempt = 0; attempt < MAX_RECONNECT_ATTEMPTS_PER_WAVE; attempt += 1) {
			expect(consumeReconnectAttempt()).toBe(true);
		}
	}

	it('allows the first connection attempt without asking the gateway', async () => {
		const { prepare, askHealthyEndpoint, onSessionRejected, onWaveExhausted } = setup('same');

		await expect(prepare()).resolves.toBe('READY');

		expect(getReconnectWaveAttempts()).toBe(1);
		expect(askHealthyEndpoint).not.toHaveBeenCalled();
		expect(onSessionRejected).not.toHaveBeenCalled();
		expect(onWaveExhausted).not.toHaveBeenCalled();
	});

	it('ends an exhausted wave on the single rejected verdict without a second throttled ask', async () => {
		exhaustWave();
		const { prepare, askHealthyEndpoint, onSessionRejected, onWaveExhausted } = setup('rejected');
		// A repeat in the same tick would be skipped by the real gateway's five-second floor.
		askHealthyEndpoint.mockResolvedValueOnce('rejected').mockResolvedValue('skipped');

		await expect(prepare()).resolves.toBe('ATTEMPTS_EXHAUSTED');
		await jest.advanceTimersByTimeAsync(RECONNECT_WAVE_COOLDOWN_MS * 2);

		expect(askHealthyEndpoint).toHaveBeenCalledTimes(1);
		expect(askHealthyEndpoint).toHaveBeenCalledWith();
		expect(onSessionRejected).toHaveBeenCalledTimes(1);
		expect(onWaveExhausted).not.toHaveBeenCalled();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('ends the wave as soon as credential recovery confirms rejection', async () => {
		consumeReconnectAttempt();
		const { prepare, askHealthyEndpoint, onSessionRejected, onWaveExhausted } = setup('rejected');

		const result = prepare();
		await jest.advanceTimersByTimeAsync(49);
		expect(onSessionRejected).not.toHaveBeenCalled();
		await jest.advanceTimersByTimeAsync(1);

		await expect(result).resolves.toBe('ATTEMPTS_EXHAUSTED');
		expect(askHealthyEndpoint).toHaveBeenCalledTimes(1);
		expect(onSessionRejected).toHaveBeenCalledTimes(1);
		expect(onWaveExhausted).not.toHaveBeenCalled();
		expect(getReconnectWaveAttempts()).toBe(1);
	});

	it.each<HealthyEndpointResult>(['same', 'skipped', 'failed', 'unreachable'])(
		'keeps the session and resumes after the existing cooldown for %s',
		async (verdict) => {
			exhaustWave();
			const { prepare, askHealthyEndpoint, onSessionRejected, onWaveExhausted } = setup(verdict);
			const finished = jest.fn();
			const result = prepare().then((value) => {
				finished(value);
				return value;
			});

			await jest.advanceTimersByTimeAsync(50);
			expect(onWaveExhausted).toHaveBeenCalledTimes(1);
			expect(getReconnectWaveAttempts()).toBe(0);
			await jest.advanceTimersByTimeAsync(RECONNECT_WAVE_COOLDOWN_MS - 1);
			expect(finished).not.toHaveBeenCalled();
			await jest.advanceTimersByTimeAsync(1);

			await expect(result).resolves.toBe('WAVE_COOLDOWN');
			expect(onSessionRejected).not.toHaveBeenCalled();
			expect(askHealthyEndpoint).toHaveBeenCalledTimes(1);
			await expect(prepare()).resolves.toBe('READY');
			expect(getReconnectWaveAttempts()).toBe(1);
			expect(askHealthyEndpoint).toHaveBeenCalledTimes(1);
		}
	);

	it.each<HealthyEndpointResult>(['changed', 'renewed'])('gives %s recovery a fresh budget without waiting for cooldown', async (verdict) => {
		exhaustWave();
		const { prepare, askHealthyEndpoint, onSessionRejected, onWaveExhausted } = setup(verdict);

		const result = prepare();
		await jest.advanceTimersByTimeAsync(50);

		await expect(result).resolves.toBe('READY');
		expect(getReconnectWaveAttempts()).toBe(1);
		expect(askHealthyEndpoint).toHaveBeenCalledTimes(1);
		expect(onSessionRejected).not.toHaveBeenCalled();
		expect(onWaveExhausted).not.toHaveBeenCalled();
		expect(jest.getTimerCount()).toBe(0);
	});
});
