import { sinkIdForHtmlMediaElement } from '@mezon/utils';

type AudioContextWithSink = AudioContext & { setSinkId?: (sinkId: string) => Promise<void> };

export const USER_VOLUME_MAX = 150;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export const resolveAudioVolume = (
	volume: number,
	sinkId: string | undefined,
	isContextSinkSupported: boolean,
	allowBoost = true
): { elementVolume: number; boost: number | null } => {
	if (volume <= 1) {
		return { elementVolume: clamp(volume, 0, 1), boost: null };
	}
	if (!allowBoost) {
		return { elementVolume: 1, boost: null };
	}
	const isDefaultSink = sinkId === undefined || sinkId === '' || sinkId === 'default';
	if (isDefaultSink || isContextSinkSupported) {
		return { elementVolume: 1, boost: volume };
	}
	return { elementVolume: 1, boost: null };
};

let boostContext: AudioContext | null = null;
let boostRefCount = 0;
let gestureListenersInstalled = false;

const BOOST_RESUME_EVENTS = ['touchend', 'click', 'keydown'] as const;

const resumeBoostContextOnGesture = (): void => {
	if (!boostContext || boostContext.state === 'running' || boostContext.state === 'closed') {
		return;
	}
	void Promise.resolve(boostContext.resume()).catch(() => undefined);
};

const installBoostGestureListeners = (): void => {
	if (gestureListenersInstalled || typeof document === 'undefined') return;
	gestureListenersInstalled = true;
	for (const eventName of BOOST_RESUME_EVENTS) {
		document.addEventListener(eventName, resumeBoostContextOnGesture, { capture: true });
	}
};

const removeBoostGestureListeners = (): void => {
	if (!gestureListenersInstalled || typeof document === 'undefined') return;
	gestureListenersInstalled = false;
	for (const eventName of BOOST_RESUME_EVENTS) {
		document.removeEventListener(eventName, resumeBoostContextOnGesture, { capture: true });
	}
};

export const contextSinkSupported = (): boolean =>
	typeof AudioContext !== 'undefined' && typeof (AudioContext.prototype as AudioContextWithSink).setSinkId === 'function';

export const acquireBoostContext = (): AudioContext | null => {
	if (typeof AudioContext === 'undefined') {
		return null;
	}
	if (!boostContext || boostContext.state === 'closed') {
		boostRefCount = 0;
		try {
			boostContext = new AudioContext();
		} catch {
			boostContext = null;
			return null;
		}
	}
	boostRefCount += 1;
	installBoostGestureListeners();
	if (boostContext.state !== 'running') {
		void Promise.resolve(boostContext.resume()).catch(() => undefined);
	}
	return boostContext;
};

export const releaseBoostContext = (): void => {
	if (boostRefCount <= 0) {
		removeBoostGestureListeners();
		return;
	}
	boostRefCount -= 1;
	if (boostRefCount === 0) {
		removeBoostGestureListeners();
		if (boostContext && boostContext.state !== 'closed') {
			void Promise.resolve(boostContext.suspend()).catch(() => undefined);
		}
	}
};

export const applyBoostSink = async (ctx: AudioContext, sinkId: string | undefined): Promise<void> => {
	const ctxWithSink = ctx as AudioContextWithSink;
	if (typeof ctxWithSink.setSinkId !== 'function') return;
	try {
		await ctxWithSink.setSinkId(sinkIdForHtmlMediaElement(sinkId ?? 'default'));
	} catch (err: unknown) {
		console.warn('[MezonSFU] failed to setSinkId on AudioContext', err);
	}
};
