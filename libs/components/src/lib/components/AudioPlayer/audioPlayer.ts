import type { AudioTrack, RootState } from '@mezon/store';
import { audioPlayerActions, cdnSignatureActions, getAudioPlayerState, getCdnSignatureState, getStore, selectCdnSignatureEntry } from '@mezon/store';
import { appendCdnSignature, parseSignedCdnMediaSrc } from '@mezon/utils';

type ResumePoint = { track: AudioTrack; src: string; time: number };

let audio: HTMLAudioElement | undefined;
let current: AudioTrack | null = null;
let resumeAfterVoice: ResumePoint | null = null;
let pausedForCall = false;
let renewedSignature = '';
let pendingSeek: number | undefined;

const readState = () => getStore().getState() as RootState;

const isFinitePositive = (value: number) => Number.isFinite(value) && value > 0;

const setStatus = (status: 'loading' | 'playing' | 'paused') => {
	if (current) getStore().dispatch(audioPlayerActions.setStatus({ id: current.id, status }));
};

const startPlayback = (element: HTMLAudioElement) => {
	element.play().catch((error: DOMException) => {
		if (error?.name === 'AbortError' || error?.name === 'NotSupportedError') return;
		setStatus('paused');
	});
};

const load = (element: HTMLAudioElement, src: string, time?: number) => {
	pendingSeek = time && time > 0 ? time : undefined;
	element.src = src;
};

const clear = (element: HTMLAudioElement) => {
	element.pause();
	element.removeAttribute('src');
	element.load();
	current = null;
	pendingSeek = undefined;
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
		const time = element.currentTime;
		const resumePlaying = getAudioPlayerState(readState()).status !== 'paused';
		const renewed = await renewSignature(media.url, media.channelId, media.signature);
		if (current?.id !== track.id) return;
		if (renewed) {
			load(element, renewed, time);
			if (resumePlaying) startPlayback(element);
			return;
		}
	}
	clear(element);
	getStore().dispatch(audioPlayerActions.fail(track.id));
};

const onEnded = () => {
	const element = getAudioElement();
	const resume = current?.kind === 'voice' ? resumeAfterVoice : null;
	resumeAfterVoice = null;
	if (!resume) {
		clear(element);
		getStore().dispatch(audioPlayerActions.stop());
		return;
	}
	current = resume.track;
	renewedSignature = '';
	getStore().dispatch(audioPlayerActions.start(resume.track));
	load(element, resume.src, resume.time);
	startPlayback(element);
};

const onDuration = () => {
	const element = getAudioElement();
	if (!current || !isFinitePositive(element.duration)) return;
	const duration = Math.max(1, Math.round(element.duration));
	if (getAudioPlayerState(readState()).durations[current.id] !== duration) {
		getStore().dispatch(audioPlayerActions.learnDuration({ id: current.id, duration }));
	}
};

const onMetadata = () => {
	const element = getAudioElement();
	if (pendingSeek !== undefined) {
		element.currentTime = pendingSeek;
		pendingSeek = undefined;
	}
	onDuration();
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

export function getCurrentAudioTrackId(): string | undefined {
	return current?.id;
}

export function playAudioTrack(track: AudioTrack, src: string) {
	const element = getAudioElement();
	if (current?.id === track.id) {
		startPlayback(element);
		return;
	}
	if (track.kind === 'music') resumeAfterVoice = null;
	else if (current?.kind === 'music' && !element.paused)
		resumeAfterVoice = { track: current, src: element.currentSrc || element.src, time: element.currentTime };
	pausedForCall = false;
	current = track;
	renewedSignature = '';
	getStore().dispatch(audioPlayerActions.start(track));
	load(element, src);
	startPlayback(element);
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

export function seekAudioTrack(id: string, seconds: number) {
	const element = getAudioElement();
	if (current?.id !== id) return;
	const duration = isFinitePositive(element.duration) ? element.duration : current.duration;
	element.currentTime = Math.max(0, duration ? Math.min(seconds, duration) : seconds);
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
