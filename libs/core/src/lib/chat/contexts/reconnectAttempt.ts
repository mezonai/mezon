import type { HealthyEndpointResult } from '@mezon/transport';
import { consumeReconnectAttempt, getReconnectWaveAttempts, resetReconnectWave } from '../utils/socketReconnectBudget';

export const RECONNECT_WAVE_COOLDOWN_MS = 10000;

type ReconnectAttemptOptions = {
	askHealthyEndpoint: () => Promise<HealthyEndpointResult>;
	onSessionRejected: () => void;
	onWaveExhausted: () => void;
};

export async function prepareReconnectAttempt({
	askHealthyEndpoint,
	onSessionRejected,
	onWaveExhausted
}: ReconnectAttemptOptions): Promise<'READY' | 'ATTEMPTS_EXHAUSTED' | 'WAVE_COOLDOWN'> {
	// The first attempt already failed on this node. Ask once before spending more of the wave.
	if (getReconnectWaveAttempts() >= 1) {
		const verdict = await askHealthyEndpoint();
		// This verdict already includes credential recovery. Asking again would lose the refusal
		// to the gateway throttle and leave a revoked session reconnecting indefinitely.
		if (verdict === 'rejected') {
			onSessionRejected();
			return 'ATTEMPTS_EXHAUSTED';
		}
		// A new node or recovered credential deserves a full retry budget.
		if (verdict === 'changed' || verdict === 'renewed') {
			resetReconnectWave();
		}
	}

	if (consumeReconnectAttempt()) {
		return 'READY';
	}

	// Exhaustion alone, including on a pinned server, says nothing about the session.
	onWaveExhausted();
	resetReconnectWave();
	await new Promise((resolve) => setTimeout(resolve, RECONNECT_WAVE_COOLDOWN_MS));
	return 'WAVE_COOLDOWN';
}
