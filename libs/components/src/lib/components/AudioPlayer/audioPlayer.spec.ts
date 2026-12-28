import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as AudioPlayerModule from './audioPlayer';

type Listener = () => void;

class FakeAudio {
	static last: FakeAudio;
	private source = '';
	currentSrc = '';
	preload = '';
	currentTime = 0;
	duration = NaN;
	paused = true;
	ended = false;
	volume = 1;
	muted = false;
	listeners: Record<string, Listener[]> = {};
	play = jest.fn(() => {
		this.paused = false;
		return Promise.resolve();
	});
	pause = jest.fn(() => {
		this.paused = true;
		this.emit('pause');
	});
	load = jest.fn();
	removeAttribute = jest.fn(() => {
		this.src = '';
	});
	constructor() {
		FakeAudio.last = this;
	}
	get src() {
		return this.source;
	}
	set src(value: string) {
		this.source = value;
		this.paused = true;
		this.currentTime = 0;
		this.duration = NaN;
	}
	finish() {
		this.currentTime = this.duration;
		this.paused = true;
		this.ended = true;
		this.emit('pause');
		this.emit('ended');
	}
	addEventListener(type: string, listener: Listener) {
		(this.listeners[type] ||= []).push(listener);
	}
	emit(type: string) {
		(this.listeners[type] || []).forEach((listener) => listener());
	}
}

const actions: Array<{ type: string; payload?: unknown }> = [];
const state = {
	audioPlayer: {
		track: null as unknown,
		interrupted: null as unknown,
		status: 'paused',
		volume: 1,
		muted: false,
		durations: {} as Record<string, number>,
		failed: {}
	},
	cdn: { signature: 'old', requestId: undefined as string | undefined }
};
const subscribers = new Set<() => void>();
const mockReadAudioDuration = jest.fn<(src: string, timeoutMs?: number) => Promise<number | undefined>>();
const mockFetchSignature = jest.fn((arg: { channelId: string; failedSignature: string }) => ({ type: 'fetch', payload: arg }));

jest.mock(
	'@mezon/store',
	() => ({
		audioPlayerActions: {
			start: (payload: unknown) => ({ type: 'start', payload }),
			setStatus: (payload: unknown) => ({ type: 'setStatus', payload }),
			learnDuration: (payload: unknown) => ({ type: 'learnDuration', payload }),
			fail: (payload: unknown) => ({ type: 'fail', payload }),
			setVolume: (payload: unknown) => ({ type: 'setVolume', payload }),
			toggleMuted: () => ({ type: 'toggleMuted' }),
			stop: () => ({ type: 'stop' })
		},
		cdnSignatureActions: { fetchCdnSignature: (arg: { channelId: string; failedSignature: string }) => mockFetchSignature(arg) },
		getAudioPlayerState: (root: typeof state) => root.audioPlayer,
		getCdnSignatureState: (root: typeof state) => ({ requestIdByChannelId: root.cdn.requestId ? { c1: root.cdn.requestId } : {} }),
		selectCdnSignatureEntry: (root: typeof state) => ({ signature: root.cdn.signature }),
		getStore: () => ({
			getState: () => state,
			subscribe: (listener: () => void) => {
				subscribers.add(listener);
				return () => subscribers.delete(listener);
			},
			dispatch: (action: { type: string; payload?: unknown }) => {
				actions.push(action);
				if (action.type === 'start') state.audioPlayer = { ...state.audioPlayer, ...(action.payload as object), status: 'loading' };
				if (action.type === 'setStatus') state.audioPlayer = { ...state.audioPlayer, status: (action.payload as { status: string }).status };
				if (action.type === 'fail') state.audioPlayer = { ...state.audioPlayer, status: 'error' };
				if (action.type === 'stop')
					state.audioPlayer = { ...state.audioPlayer, track: null, interrupted: null, status: 'paused', muted: false };
				if (action.type === 'setVolume') state.audioPlayer = { ...state.audioPlayer, ...(action.payload as object) };
				if (action.type === 'toggleMuted') state.audioPlayer = { ...state.audioPlayer, muted: !state.audioPlayer.muted };
				if (action.type === 'learnDuration') {
					const { id, duration } = action.payload as { id: string; duration: number };
					state.audioPlayer = { ...state.audioPlayer, durations: { ...state.audioPlayer.durations, [id]: duration } };
				}
				return Promise.resolve(action);
			}
		})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		appendCdnSignature: (url: string, signature?: string) => (signature ? `${url}?${signature}` : url),
		parseSignedCdnMediaSrc: (src?: string, channelId?: string) => {
			const [url, signature] = (src || '').split('?');
			return signature && channelId ? { url, channelId, signature } : undefined;
		},
		readAudioDuration: (src: string, timeoutMs?: number) => mockReadAudioDuration(src, timeoutMs)
	}),
	{ virtual: true }
);

jest.mock('./audioTrackOrigin', () => ({ withAudioTrackOrigin: (_: unknown, track: object) => track }));

const music = { id: 'm1|https://cdn/c1/song.mp3', url: 'https://cdn/c1/song.mp3', channelId: 'c1', messageId: 'm1', kind: 'music' as const };
const voice = { id: 'm2|https://cdn/c1/audio-1.m4a', url: 'https://cdn/c1/audio-1.m4a', channelId: 'c1', messageId: 'm2', kind: 'voice' as const };

const other = { ...music, id: 'm3|x', messageId: 'm3' };
const unsent = { id: '|blob:1', url: 'blob:1', kind: 'music' as const };
const preview = { ...unsent, kind: 'voice' as const };

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('audio player', () => {
	let player: typeof AudioPlayerModule;

	beforeEach(() => {
		jest.resetModules();
		(globalThis as { Audio?: unknown }).Audio = FakeAudio;
		actions.length = 0;
		state.audioPlayer = { track: null, interrupted: null, status: 'paused', volume: 1, muted: false, durations: {}, failed: {} };
		state.cdn = { signature: 'old', requestId: undefined };
		mockFetchSignature.mockClear();
		mockReadAudioDuration.mockReset();
		player = require('./audioPlayer');
	});

	afterEach(() => {
		delete (globalThis as { Audio?: unknown }).Audio;
	});

	it('plays one file at a time on one element', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.playAudioTrack({ ...music, id: 'm3|x', messageId: 'm3' }, 'https://cdn/c1/other.mp3?old');
		expect(FakeAudio.last).toBe(element);
		expect(element.src).toBe('https://cdn/c1/other.mp3?old');
		expect(player.getCurrentAudioTrackId()).toBe('m3|x');
	});

	it('pauses and resumes the same file on toggle', () => {
		player.toggleAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.toggleAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		expect(element.pause).toHaveBeenCalled();
		player.toggleAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		expect(element.play).toHaveBeenCalledTimes(2);
	});

	it('brings the music back at the same second after a voice message ends', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 78;
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		element.ended = true;
		element.emit('ended');
		element.ended = false;
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(78);
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
	});

	it('gets a new signature after a link error and goes on at the same second', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 4300;
		state.audioPlayer.status = 'playing';
		mockFetchSignature.mockImplementationOnce((arg) => {
			state.cdn.signature = 'new';
			return { type: 'fetch', payload: arg };
		});
		element.emit('error');
		await flush();
		expect(mockFetchSignature).toHaveBeenCalledWith({ channelId: 'c1', failedSignature: 'old' });
		expect(element.src).toBe('https://cdn/c1/song.mp3?new');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(4300);
		expect(element.play).toHaveBeenCalledTimes(2);
	});

	it('stays paused, at the place the user moved to, when that happens while the link is renewed', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 4300;
		state.audioPlayer.status = 'playing';
		state.cdn.requestId = 'r1';
		element.emit('error');
		player.seekAudioTrack(music.id, 900);
		player.toggleAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		state.cdn = { signature: 'new', requestId: undefined };
		subscribers.forEach((listener) => listener());
		await flush();
		expect(element.src).toBe('https://cdn/c1/song.mp3?new');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(900);
		expect(element.play).toHaveBeenCalledTimes(1);
	});

	it('waits for a signature request that is already running', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		state.cdn.requestId = 'r1';
		element.emit('error');
		await flush();
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		state.cdn = { signature: 'new', requestId: undefined };
		subscribers.forEach((listener) => listener());
		await flush();
		expect(element.src).toBe('https://cdn/c1/song.mp3?new');
	});

	it('marks the file as failed when no new signature comes', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.emit('error');
		await flush();
		expect(actions.some((action) => action.type === 'fail' && action.payload === music.id)).toBe(true);
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
	});

	it('tries a failed file again from where it stopped', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 3000;
		element.emit('error');
		await flush();
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
		element.currentTime = 0;
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(3000);
	});

	it('pauses for a call and goes on afterwards only if it was playing', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.pauseAudioForCall();
		expect(element.pause).toHaveBeenCalledTimes(1);
		player.resumeAudioAfterCall();
		expect(element.play).toHaveBeenCalledTimes(2);
		element.pause();
		player.pauseAudioForCall();
		player.resumeAudioAfterCall();
		expect(element.play).toHaveBeenCalledTimes(2);
	});

	it('does not start again after the call once the person has played and paused it during the call', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.pauseAudioForCall();
		player.toggleAudioTrack(music);
		player.toggleAudioTrack(music);
		expect(element.paused).toBe(true);
		player.resumeAudioAfterCall();
		expect(element.paused).toBe(true);
	});

	it('keeps music that the call paused waiting through a voice message, until the call is over', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.pauseAudioForCall();
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		element.finish();
		element.ended = false;
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.paused).toBe(true);
		expect(state.audioPlayer.status).toBe('paused');
		player.resumeAudioAfterCall();
		expect(element.paused).toBe(false);

		player.pauseAudioForCall();
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		player.resumeAudioAfterCall();
		expect(player.getCurrentAudioTrackId()).toBe(voice.id);
		element.finish();
		element.ended = false;
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.paused).toBe(false);
	});

	it('does not start the waiting music during a call when the voice message is gone, played or broken', async () => {
		const ways: Array<(element: FakeAudio) => void> = [
			() => player.finishAudioTrack(),
			(element) => {
				player.toggleAudioTrack(voice);
				element.finish();
				element.ended = false;
			},
			(element) => {
				element.currentSrc = 'blob:broken-voice';
				element.emit('error');
			}
		];
		for (const leave of ways) {
			player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
			player.playAudioTrack(voice, 'blob:broken-voice');
			const element = FakeAudio.last;
			player.pauseAudioForCall();
			leave(element);
			await flush();
			expect(player.getCurrentAudioTrackId()).toBe(music.id);
			expect(element.paused).toBe(true);
			expect(state.audioPlayer.status).toBe('paused');
			player.resumeAudioAfterCall();
			expect(element.paused).toBe(false);
			player.stopAudioPlayer();
		}
	});

	it('brings back music that the person started during the call after a voice message in the same call', () => {
		player.pauseAudioForCall();
		for (const play of [player.playAudioTrack, player.toggleAudioTrack]) {
			play(music, 'https://cdn/c1/song.mp3?old');
			const element = FakeAudio.last;
			player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
			element.finish();
			element.ended = false;
			expect(player.getCurrentAudioTrackId()).toBe(music.id);
			expect(element.paused).toBe(false);
			player.stopAudioPlayer();
			player.resumeAudioAfterCall();
			player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
			player.pauseAudioForCall();
		}
	});

	it('leaves a voice message paused when the call that had paused the music is over', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.pauseAudioForCall();
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		element.pause();
		player.resumeAudioAfterCall();
		expect(player.getCurrentAudioTrackId()).toBe(voice.id);
		expect(element.paused).toBe(true);
	});

	it('starts music by hand during a call although the call had paused it', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.pauseAudioForCall();
		player.playAudioTrack(other, 'https://cdn/c1/other.mp3?old');
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		expect(element.paused).toBe(false);
	});

	it('plays at the saved volume and leaves mute when the player closes', () => {
		state.audioPlayer.volume = 0.3;
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		expect(element.volume).toBe(0.3);
		player.setAudioVolume(0.8);
		expect(element.volume).toBe(0.8);
		player.setAudioVolume(0.8, true);
		expect([element.volume, element.muted]).toEqual([0.8, true]);
		player.setAudioVolume(0.8);
		player.toggleAudioMuted();
		expect(element.muted).toBe(true);
		player.stopAudioPlayer();
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		expect([element.volume, element.muted]).toEqual([0.8, false]);
	});

	it('leaves mute at the volume from before, and changes nothing when it is not muted', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		player.setAudioVolume(0.4);
		player.toggleAudioMuted();
		player.playAudioTrack(unsent, 'blob:1');
		expect(FakeAudio.last.muted).toBe(true);
		player.unmuteAudio();
		expect([FakeAudio.last.volume, FakeAudio.last.muted, state.audioPlayer.muted]).toEqual([0.4, false, false]);
		actions.length = 0;
		player.unmuteAudio();
		expect(actions).toEqual([]);
	});

	it('brings the music back when a voice message cannot be played', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 40;
		player.playAudioTrack(voice, 'blob:broken-voice');
		element.currentSrc = 'blob:broken-voice';
		element.emit('error');
		await flush();
		expect(actions).toContainEqual({ type: 'fail', payload: voice.id });
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		element.pause();
		player.playAudioTrack({ ...voice, id: 'm4|v' }, 'https://cdn/c1/v.m4a?old');
		element.ended = true;
		element.emit('ended');
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
	});

	it('goes on when the message is no longer on the page', async () => {
		const release = player.holdAudioTrack(music.id);
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		release();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.pause).not.toHaveBeenCalled();
	});

	it('stops a file that is not sent yet when its last view is gone, not when a view is only remounted', async () => {
		const releaseCard = player.holdAudioTrack(unsent.id);
		player.playAudioTrack(unsent, 'blob:1');
		releaseCard();
		const releaseRemounted = player.holdAudioTrack(unsent.id);
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(unsent.id);
		const releaseSecondView = player.holdAudioTrack(unsent.id);
		releaseRemounted();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(unsent.id);
		releaseSecondView();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
		expect(actions).toContainEqual({ type: 'stop' });
	});

	it('brings the music back when the preview of a recording is removed while it plays', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 50;
		const release = player.holdAudioTrack(preview.id);
		player.playAudioTrack(preview, 'blob:1');
		expect(state.audioPlayer.interrupted).toEqual(music);
		release();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(50);
	});

	it('brings the music back when the voice message is removed from the store, and stops without music', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		state.audioPlayer = { ...state.audioPlayer, track: null };
		player.finishAudioTrack();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		state.audioPlayer = { ...state.audioPlayer, track: null };
		player.finishAudioTrack();
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
		expect(FakeAudio.last.src).toBe('');
	});

	it('does not bring back music that was deleted meanwhile', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		state.audioPlayer = { ...state.audioPlayer, interrupted: null };
		FakeAudio.last.finish();
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
	});

	it('plays the waiting music from the bar while a preview plays', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 50;
		player.playAudioTrack(preview, 'blob:1');
		player.toggleAudioTrack(music);
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		expect(state.audioPlayer.interrupted).toBeNull();
	});

	it('pauses, resumes and closes from the bar, also after the file has failed', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.toggleAudioTrack(music);
		expect(element.paused).toBe(true);
		player.toggleAudioTrack(music);
		expect(element.paused).toBe(false);
		element.currentSrc = element.src;
		element.currentTime = 30;
		element.emit('error');
		await flush();
		expect(state.audioPlayer.status).toBe('error');
		player.toggleAudioTrack(music);
		expect(element.src).toBe('https://cdn/c1/song.mp3?old');
		expect(player.getAudioPosition()).toBe(30);
		element.emit('error');
		await flush();
		player.stopAudioPlayer();
		expect(state.audioPlayer.track).toBeNull();
	});

	it.each([
		['another file', other],
		['a voice message', voice]
	])('plays a paused file from its last position after %s has played', (_, next) => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 2400;
		element.pause();
		player.playAudioTrack(next, 'https://cdn/c1/other?old');
		element.ended = true;
		element.emit('ended');
		element.ended = false;
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		expect(player.getAudioPosition()).toBe(2400);
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(2400);
	});

	it('plays a file from the beginning once it has ended', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 160;
		element.ended = true;
		element.emit('ended');
		element.ended = false;
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(0);
	});

	it('goes on at the same second when the link has expired by the time the music comes back', async () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.currentTime = 2400;
		player.playAudioTrack(voice, 'blob:voice');
		element.ended = true;
		element.emit('ended');
		element.ended = false;
		element.currentSrc = element.src;
		mockFetchSignature.mockImplementationOnce((arg) => {
			state.cdn.signature = 'new';
			return { type: 'fetch', payload: arg };
		});
		element.emit('error');
		await flush();
		expect(element.src).toBe('https://cdn/c1/song.mp3?new');
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(2400);
	});

	it('keeps the position of music that a second voice message interrupts while it is still loading', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 2400;
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		element.ended = true;
		element.emit('ended');
		player.playAudioTrack({ ...voice, id: 'm4|v' }, 'https://cdn/c1/v.m4a?old');
		element.emit('ended');
		element.ended = false;
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(2400);
	});

	it('takes a seek made while the file is still loading', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentTime = 2400;
		player.playAudioTrack({ ...music, id: 'm3|x', messageId: 'm3' }, 'https://cdn/c1/other.mp3?old');
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		player.seekAudioTrack(music.id, 600);
		element.emit('loadedmetadata');
		expect(element.currentTime).toBe(600);
	});

	it('waits for the release when a short message ends while its line is dragged', () => {
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		const element = FakeAudio.last;
		element.duration = 4;
		state.audioPlayer.status = 'playing';
		player.beginAudioDrag();
		element.finish();
		expect(player.getCurrentAudioTrackId()).toBe(voice.id);
		expect(state.audioPlayer.status).toBe('playing');
		Object.defineProperty(element, 'ended', { configurable: true, get: () => element.currentTime >= 4 });
		player.seekAudioTrack(voice.id, 2);
		expect(element.currentTime).toBe(2);
		expect(element.play).toHaveBeenCalledTimes(2);

		player.beginAudioDrag();
		element.currentTime = 4;
		element.emit('ended');
		player.seekAudioTrack(voice.id, 4);
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
		expect(element.play).toHaveBeenCalledTimes(2);

		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		element.duration = 4;
		element.currentTime = 4;
		element.emit('ended');
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
	});

	it('lets a message end when its dragged line leaves the page', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		player.holdAudioTrack(voice.id);
		const closeGallery = player.holdAudioTrack(voice.id);
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		player.beginAudioDrag();
		closeGallery();
		expect(player.getCurrentAudioTrackId()).toBe(voice.id);
		element.finish();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);

		element.ended = false;
		const closeAgain = player.holdAudioTrack(voice.id);
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		player.beginAudioDrag();
		element.finish();
		expect(player.getCurrentAudioTrackId()).toBe(voice.id);
		closeAgain();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
	});

	it('reads the length of a recording that reports none, without touching the playing element', async () => {
		mockReadAudioDuration.mockResolvedValue(12);
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.ogg?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		element.duration = Infinity;
		element.emit('loadedmetadata');
		await flush();
		expect(mockReadAudioDuration).toHaveBeenCalledWith('https://cdn/c1/audio-1.ogg?old', expect.any(Number));
		expect(actions).toContainEqual({ type: 'learnDuration', payload: { id: voice.id, duration: 12 } });
		expect(element.currentTime).toBe(0);
		expect(element.src).toBe('https://cdn/c1/audio-1.ogg?old');

		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.ogg?old');
		element.duration = Infinity;
		element.emit('loadedmetadata');
		player.playAudioTrack({ ...voice, id: 'm4|v', duration: 7 }, 'https://cdn/c1/v.ogg?old');
		element.duration = Infinity;
		element.emit('loadedmetadata');
		expect(mockReadAudioDuration).toHaveBeenCalledTimes(1);
	});

	it('learns the length once the file reports it', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.duration = 229.6;
		element.emit('durationchange');
		expect(actions).toContainEqual({ type: 'learnDuration', payload: { id: music.id, duration: 230 } });
	});
});
