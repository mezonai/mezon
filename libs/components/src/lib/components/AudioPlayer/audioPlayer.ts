import type { AudioTrack, RootState } from '@mezon/store';
import { audioPlayerActions, cdnSignatureActions, getAudioPlayerState, getCdnSignatureState, getStore, selectCdnSignatureEntry } from '@mezon/store';
import { appendCdnSignature, parseSignedCdnMediaSrc, readAudioDuration } from '@mezon/utils';

type ResumePoint = { track: AudioTrack; src: string };

let audio: HTMLAudioElement | undefined;
let current: AudioTrack | null = null;
let resumeAfterVoice: ResumePoint | null = null;
let pausedForCall = false;
let renewedSignature = '';
let pendingSeek: number | undefined;
let dragging = false;
const holders = new Map<string, number>();
const positions = new Map<string, number>();

const readState = () => getStore().getState() as RootState;

const isFinitePositive = (value: number) => Number.isFinite(value) && value > 0;

const setStatus = (status: 'loading' | 'playing' | 'paused') => {
	if (current) getStore().dispatch(audioPlayerActions.setStatus({ id: current.id, status }));
};

const startPlayback = (element: HTMLAudioElement) => {
	dragging = false;
	element.play().catch((error: DOMException) => {
		if (error?.name === 'AbortError' || error?.name === 'NotSupportedError') return;
		setStatus('paused');
	});
};

const load = (element: HTMLAudioElement, src: string, time?: number) => {
	pendingSeek = time && time > 0 ? time : undefined;
	element.src = src;
};

const savePosition = () => {
	if (current) positions.set(current.id, getAudioPosition());
};

const start = (element: HTMLAudioElement, track: AudioTrack, src: string) => {
	const time = positions.get(track.id);
	positions.delete(track.id);
	current = track;
	renewedSignature = '';
	getStore().dispatch(audioPlayerActions.start(track));
	load(element, src, time);
	startPlayback(element);
};

const clear = (element: HTMLAudioElement) => {
	element.pause();
	element.removeAttribute('src');
	element.load();
	current = null;
	pendingSeek = undefined;
	dragging = false;
	renewedSignature = '';
};

const SIGNATURE_WAIT_MS = 10000;

const waitForSignature = (channelId: string, failed: string): Promise<string | undefined> =>
	new Promise((resolve) => {
		const store = getStore();
		const read = () => {
			const state = store.getState() as RootState;
			const signature = selectCdnSignatureEntry(state, channelId)?.signature;
			if (signature && signature !== failed) return signature;
			return getCdnSignatureState(state).requestIdByChannelId[channelId] ? null : undefined;
		};
		const first = read();
		if (first !== null) {
			resolve(first);
			return;
		}
		const unsubscribe = store.subscribe(() => {
			const value = read();
			if (value === null) return;
			clearTimeout(timer);
			unsubscribe();
			resolve(value);
		});
		const timer = setTimeout(() => {
			unsubscribe();
			resolve(undefined);
		}, SIGNATURE_WAIT_MS);
	});

const renewSignature = async (url: string, channelId: string, failed: string): Promise<string | undefined> => {
	const known = selectCdnSignatureEntry(readState(), channelId)?.signature;
	if (!known || known === failed) await getStore().dispatch(cdnSignatureActions.fetchCdnSignature({ channelId, failedSignature: failed }));
	const signature = await waitForSignature(channelId, failed);
	return signature ? appendCdnSignature(url, signature) : undefined;
};

const onError = async () => {
	const element = getAudioElement();
	const track = current;
	if (!track) return;
	const media = parseSignedCdnMediaSrc(element.currentSrc || element.src, track.channelId);
	if (media && renewedSignature !== media.signature) {
		renewedSignature = media.signature;
		pendingSeek = getAudioPosition();
		const renewed = await renewSignature(media.url, media.channelId, media.signature);
		if (current?.id !== track.id) return;
		if (renewed) {
			load(element, renewed, getAudioPosition());
			if (getAudioPlayerState(readState()).status !== 'paused') startPlayback(element);
			return;
		}
	}
	const resume = takeResumePoint(track);
	savePosition();
	clear(element);
	getStore().dispatch(audioPlayerActions.fail(track.id));
	if (resume) start(element, resume.track, resume.src);
};

const takeResumePoint = (ended: AudioTrack | null) => {
	const resume = ended?.kind === 'voice' && resumeAfterVoice && holders.get(resumeAfterVoice.track.id) ? resumeAfterVoice : null;
	resumeAfterVoice = null;
	return resume;
};

const onEnded = () => {
	if (dragging) return;
	const element = getAudioElement();
	const resume = takeResumePoint(current);
	if (resume) {
		start(element, resume.track, resume.src);
		return;
	}
	clear(element);
	getStore().dispatch(audioPlayerActions.stop());
};

const learnDuration = (id: string, seconds: number) => {
	if (!isFinitePositive(seconds)) return;
	const duration = Math.max(1, Math.round(seconds));
	if (getAudioPlayerState(readState()).durations[id] !== duration) {
		getStore().dispatch(audioPlayerActions.learnDuration({ id, duration }));
	}
};

const onDuration = () => {
	if (current) learnDuration(current.id, getAudioElement().duration);
};

const DURATION_READ_TIMEOUT_MS = 60000;

const readMissingDuration = async ({ id, duration }: AudioTrack, src: string) => {
	if (duration || getAudioPlayerState(readState()).durations[id]) return;
	const seconds = await readAudioDuration(src, DURATION_READ_TIMEOUT_MS);
	if (seconds) learnDuration(id, seconds);
};

const onMetadata = () => {
	const element = getAudioElement();
	if (pendingSeek !== undefined) {
		element.currentTime = pendingSeek;
		pendingSeek = undefined;
	}
	onDuration();
	if (current && element.duration === Infinity) void readMissingDuration(current, element.currentSrc || element.src);
};

export function getAudioElement(): HTMLAudioElement {
	if (!audio) {
		audio = new Audio();
		audio.preload = 'auto';
		audio.addEventListener('playing', () => setStatus('playing'));
		audio.addEventListener('waiting', () => setStatus('loading'));
		audio.addEventListener('pause', () => {
			if (!audio?.ended) setStatus('paused');
		});
		audio.addEventListener('ended', onEnded);
		audio.addEventListener('error', () => void onError());
		audio.addEventListener('loadedmetadata', onMetadata);
		audio.addEventListener('durationchange', onDuration);
	}
	return audio;
}

export function getAudioPosition(): number {
	return pendingSeek ?? getAudioElement().currentTime;
}

export function getCurrentAudioTrackId(): string | undefined {
	return current?.id;
}

export function playAudioTrack(track: AudioTrack, src: string) {
	const element = getAudioElement();
	if (current?.id === track.id) {
		startPlayback(element);
		return;
	}
	savePosition();
	if (track.kind === 'music') resumeAfterVoice = null;
	else if (current?.kind === 'music' && !element.paused) resumeAfterVoice = { track: current, src: element.currentSrc || element.src };
	pausedForCall = false;
	start(element, track, src);
}

export function toggleAudioTrack(track: AudioTrack, src: string) {
	const element = getAudioElement();
	if (current?.id !== track.id) {
		playAudioTrack(track, src);
		return;
	}
	if (element.paused) startPlayback(element);
	else element.pause();
}

export function beginAudioDrag() {
	dragging = true;
}

export function seekAudioTrack(id: string, seconds: number) {
	const element = getAudioElement();
	if (current?.id !== id) return;
	const endedInDrag = dragging && element.ended;
	dragging = false;
	const duration = isFinitePositive(element.duration) ? element.duration : current.duration;
	const position = Math.max(0, duration ? Math.min(seconds, duration) : seconds);
	if (pendingSeek === undefined) element.currentTime = position;
	else pendingSeek = position;
	if (!endedInDrag) return;
	if (element.ended) onEnded();
	else startPlayback(element);
}

export function holdAudioTrack(id: string): () => void {
	holders.set(id, (holders.get(id) ?? 0) + 1);
	return () => {
		if (dragging && current?.id === id) {
			dragging = false;
			if (getAudioElement().ended) onEnded();
		}
		const left = (holders.get(id) ?? 1) - 1;
		if (left > 0) {
			holders.set(id, left);
			return;
		}
		holders.delete(id);
		setTimeout(() => {
			if (holders.has(id)) return;
			positions.delete(id);
			if (resumeAfterVoice?.track.id === id) resumeAfterVoice = null;
			if (current?.id === id) stopAudioPlayer();
		}, 0);
	};
}

export function stopAudioPlayer() {
	if (!audio) return;
	resumeAfterVoice = null;
	pausedForCall = false;
	const hadTrack = !!current;
	clear(audio);
	if (hadTrack) getStore().dispatch(audioPlayerActions.stop());
}

export function pauseAudioForCall() {
	if (!audio || !current || audio.paused) return;
	pausedForCall = true;
	audio.pause();
}

export function resumeAudioAfterCall() {
	if (!audio || !current || !pausedForCall) return;
	pausedForCall = false;
	startPlayback(audio);
}
