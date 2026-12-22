export type RemoteCallMediaPlaybackController = {
	cleanup: () => void;
	unlock: () => void;
};

const GESTURE_EVENTS = ['touchend', 'click', 'keydown'] as const;

const getErrorName = (cause: unknown): string => {
	const name = (cause as { name?: unknown } | null)?.name;
	return typeof name === 'string' && name ? name : 'PlaybackError';
};

const isDocumentHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export const mergeRemoteCallTrack = (
	existingSrcObject: MediaProvider | null | undefined,
	track: MediaStreamTrack,
	eventStream?: MediaStream
): MediaStream => {
	if (typeof MediaStream !== 'undefined' && existingSrcObject instanceof MediaStream) {
		for (const oldTrack of existingSrcObject.getTracks()) {
			if (oldTrack.readyState === 'ended' && oldTrack !== track) {
				existingSrcObject.removeTrack(oldTrack);
			}
		}
		if (!existingSrcObject.getTracks().includes(track)) {
			existingSrcObject.addTrack(track);
		}
		if (eventStream && eventStream !== existingSrcObject) {
			for (const incoming of eventStream.getTracks()) {
				if (incoming.readyState !== 'ended' && !existingSrcObject.getTracks().includes(incoming)) {
					existingSrcObject.addTrack(incoming);
				}
			}
		}
		return existingSrcObject;
	}

	const target = eventStream ?? new MediaStream();
	if (!target.getTracks().includes(track)) {
		target.addTrack(track);
	}
	return target;
};

export const attachRemoteCallMediaPlayback = (
	media: HTMLMediaElement,
	options?: {
		track?: MediaStreamTrack;
		onBlockedChange?: (blocked: boolean) => void;
	}
): RemoteCallMediaPlaybackController => {
	let disposed = false;
	let inFlight = false;
	let inFlightFromGesture = false;
	let playGen = 0;
	let blocked = false;
	let notifiedBlocked = false;

	const tracks: MediaStreamTrack[] =
		typeof MediaStream !== 'undefined' && media.srcObject instanceof MediaStream ? [...media.srcObject.getTracks()] : [];
	if (options?.track && !tracks.includes(options.track)) {
		tracks.push(options.track);
	}

	const setBlocked = (next: boolean) => {
		blocked = next;
		if (notifiedBlocked === next) return;
		notifiedBlocked = next;
		options?.onBlockedChange?.(next);
	};

	const play = (fromGesture = false, allowWhenBlocked = false) => {
		if (disposed || !media.srcObject) return;
		if (inFlight && (!fromGesture || inFlightFromGesture)) return;
		if (!fromGesture && blocked && !allowWhenBlocked) return;

		const gen = ++playGen;
		inFlight = true;
		inFlightFromGesture = fromGesture;

		void Promise.resolve(media.play())
			.then(() => {
				if (disposed || gen !== playGen || !media.srcObject) return;
				setBlocked(false);
			})
			.catch((cause: unknown) => {
				if (disposed || gen !== playGen || !media.srcObject) return;
				if (getErrorName(cause) === 'NotAllowedError') {
					setBlocked(true);
				}
				// eslint-disable-next-line no-console
				console.warn('remote call media playback deferred:', cause);
			})
			.finally(() => {
				if (gen === playGen) {
					inFlight = false;
					inFlightFromGesture = false;
				}
			});
	};

	const retryAuto = () => {
		if (isDocumentHidden() || inFlight || (!media.paused && !blocked)) return;
		play();
	};

	const gesture = () => {
		if (!blocked && !media.paused) return;
		play(true);
	};

	const onVisibilityChange = () => {
		if (typeof document !== 'undefined' && document.visibilityState === 'visible' && media.paused) {
			play(false, true);
		}
	};

	const onPlaying = () => {
		setBlocked(false);
	};

	media.addEventListener('pause', retryAuto);
	media.addEventListener('playing', onPlaying);
	for (const tracked of tracks) {
		tracked.addEventListener('unmute', retryAuto);
	}
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', onVisibilityChange);
		for (const eventName of GESTURE_EVENTS) {
			document.addEventListener(eventName, gesture, { capture: true });
		}
	}

	play();

	return {
		cleanup: () => {
			if (disposed) return;
			disposed = true;
			setBlocked(false);
			media.removeEventListener('pause', retryAuto);
			media.removeEventListener('playing', onPlaying);
			for (const tracked of tracks) {
				tracked.removeEventListener('unmute', retryAuto);
			}
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', onVisibilityChange);
				for (const eventName of GESTURE_EVENTS) {
					document.removeEventListener(eventName, gesture, { capture: true });
				}
			}
		},
		unlock: () => {
			gesture();
		}
	};
};
