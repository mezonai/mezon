export type AudioPlaybackFailure = (track: MediaStreamTrack, reason: string) => void;
export type AudioPlaybackBlockedChange = (track: MediaStreamTrack, blocked: boolean) => void;

export const isIosWebKit = (): boolean => {
	if (typeof navigator === 'undefined') return false;
	const ua = navigator.userAgent || '';
	const platform = navigator.platform || '';
	const maxTouchPoints = navigator.maxTouchPoints || 0;
	return /iPad|iPhone|iPod/i.test(ua) || (/Mac/i.test(platform) && maxTouchPoints > 1);
};

const activePlaybackUnlockers = new Set<() => void>();

const getErrorName = (cause: unknown): string => {
	const name = (cause as { name?: unknown } | null)?.name;
	return typeof name === 'string' && name ? name : 'PlaybackError';
};

const isDocumentHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export const unlockAudioPlayback = (): void => {
	activePlaybackUnlockers.forEach((unlock) => unlock());
};

export const attachAudioPlayback = (
	element: HTMLAudioElement,
	track: MediaStreamTrack,
	onFailure?: AudioPlaybackFailure,
	onBlockedChange?: AudioPlaybackBlockedChange
) => {
	let disposed = false;
	let inFlight = false;
	let inFlightFromGesture = false;
	let playGen = 0;
	let blocked = false;
	let notifiedBlocked = false;
	let failures = 0;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let failureTimer: ReturnType<typeof setTimeout> | undefined;
	const setBlocked = (next: boolean) => {
		blocked = next;
		if (notifiedBlocked === next) return;
		notifiedBlocked = next;
		onBlockedChange?.(track, next);
	};
	const clearFailure = () => {
		if (failureTimer !== undefined) clearTimeout(failureTimer);
		failureTimer = undefined;
	};
	const reportFailure = (reason: string) => {
		if (!onFailure || failureTimer !== undefined) return;
		failureTimer = setTimeout(() => {
			failureTimer = undefined;
			if (!disposed && element.srcObject === stream && !element.muted && element.volume > 0 && element.paused) onFailure(track, reason);
		}, 15_000);
	};
	const stream = new MediaStream([track]);
	element.srcObject = stream;

	const clearRetry = () => {
		if (retryTimer !== undefined) clearTimeout(retryTimer);
		retryTimer = undefined;
	};
	const play = (fromGesture = false, allowWhenBlocked = false) => {
		if (disposed || element.srcObject !== stream || track.readyState === 'ended') return;
		if (inFlight && (!fromGesture || inFlightFromGesture)) return;
		if (!fromGesture && ((blocked && !allowWhenBlocked) || failures >= 4)) return;
		const gen = ++playGen;
		inFlight = true;
		inFlightFromGesture = fromGesture;
		void element
			.play()
			.then(() => {
				if (disposed || gen !== playGen || element.srcObject !== stream) return;
				clearFailure();
				clearRetry();
				failures = 0;
				setBlocked(false);
			})
			.catch((cause: unknown) => {
				if (disposed || gen !== playGen || element.srcObject !== stream) return;
				const name = getErrorName(cause);
				// eslint-disable-next-line no-console
				console.warn('[MezonSFU] remote audio playback failed', { trackId: track.id, name });
				if (name === 'NotAllowedError') {
					setBlocked(true);
					if (!onBlockedChange) reportFailure('audio_playback_blocked');
					return;
				}
				failures += 1;
				reportFailure('audio_playback_failed');
				if (failures < 4) {
					clearRetry();
					retryTimer = setTimeout(
						() => {
							retryTimer = undefined;
							play();
						},
						500 * 2 ** (failures - 1)
					);
				}
			})
			.finally(() => {
				if (gen === playGen) {
					inFlight = false;
					inFlightFromGesture = false;
				}
			});
	};
	const resume = () => {
		if (isDocumentHidden() || inFlight || retryTimer !== undefined || (!element.paused && !blocked)) return;
		clearRetry();
		play();
	};
	const gesture = () => {
		if (!blocked && !element.paused) return;
		failures = 0;
		clearRetry();
		play(true);
	};
	const visibilityChange = () => {
		if (document.visibilityState === 'visible' && element.paused) {
			clearRetry();
			play(false, true);
		}
	};
	const playing = () => {
		clearFailure();
		setBlocked(false);
		failures = 0;
		clearRetry();
	};
	const unmute = () => {
		failures = 0;
		clearRetry();
		resume();
	};
	activePlaybackUnlockers.add(gesture);
	track.addEventListener('unmute', unmute);
	element.addEventListener('canplay', resume);
	element.addEventListener('pause', resume);
	element.addEventListener('playing', playing);
	const gestureEvents = ['touchend', 'click', 'keydown'] as const;
	for (const eventName of gestureEvents) {
		document.addEventListener(eventName, gesture, { capture: true });
	}
	document.addEventListener('visibilitychange', visibilityChange);
	play();
	return () => {
		disposed = true;
		activePlaybackUnlockers.delete(gesture);
		setBlocked(false);
		clearRetry();
		clearFailure();
		track.removeEventListener('unmute', unmute);
		element.removeEventListener('canplay', resume);
		element.removeEventListener('pause', resume);
		element.removeEventListener('playing', playing);
		for (const eventName of gestureEvents) {
			document.removeEventListener(eventName, gesture, { capture: true });
		}
		document.removeEventListener('visibilitychange', visibilityChange);
		if (element.srcObject === stream) {
			element.pause();
			element.srcObject = null;
		}
	};
};
