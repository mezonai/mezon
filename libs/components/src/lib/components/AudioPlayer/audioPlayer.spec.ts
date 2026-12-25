import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as AudioPlayerModule from './audioPlayer';

type Listener = () => void;

class FakeAudio {
	static last: FakeAudio;
	src = '';
	currentSrc = '';
	preload = '';
	currentTime = 0;
	duration = NaN;
	paused = true;
	ended = false;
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
	addEventListener(type: string, listener: Listener) {
		(this.listeners[type] ||= []).push(listener);
	}
	emit(type: string) {
		(this.listeners[type] || []).forEach((listener) => listener());
	}
}

const actions: Array<{ type: string; payload?: unknown }> = [];
const state = {
	audioPlayer: { track: null as unknown, status: 'paused', durations: {} as Record<string, number>, failed: {} },
	cdn: { signature: 'old', requestId: undefined as string | undefined }
};
const subscribers = new Set<() => void>();
const mockFetchSignature = jest.fn((arg: { channelId: string; failedSignature: string }) => ({ type: 'fetch', payload: arg }));

jest.mock(
	'@mezon/store',
	() => ({
		audioPlayerActions: {
			start: (payload: unknown) => ({ type: 'start', payload }),
			setStatus: (payload: unknown) => ({ type: 'setStatus', payload }),
			learnDuration: (payload: unknown) => ({ type: 'learnDuration', payload }),
			fail: (payload: unknown) => ({ type: 'fail', payload }),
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
				if (action.type === 'start') state.audioPlayer = { ...state.audioPlayer, track: action.payload, status: 'loading' };
				if (action.type === 'setStatus') state.audioPlayer = { ...state.audioPlayer, status: (action.payload as { status: string }).status };
				if (action.type === 'stop' || action.type === 'fail') state.audioPlayer = { ...state.audioPlayer, track: null, status: 'paused' };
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
		}
	}),
	{ virtual: true }
);

const music = { id: 'm1|https://cdn/c1/song.mp3', url: 'https://cdn/c1/song.mp3', channelId: 'c1', messageId: 'm1', kind: 'music' as const };
const voice = { id: 'm2|https://cdn/c1/audio-1.m4a', url: 'https://cdn/c1/audio-1.m4a', channelId: 'c1', messageId: 'm2', kind: 'voice' as const };

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('audio player', () => {
	let player: typeof AudioPlayerModule;

	beforeEach(() => {
		jest.resetModules();
		(globalThis as { Audio?: unknown }).Audio = FakeAudio;
		actions.length = 0;
		state.audioPlayer = { track: null, status: 'paused', durations: {}, failed: {} };
		state.cdn = { signature: 'old', requestId: undefined };
		mockFetchSignature.mockClear();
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
		player.holdAudioTrack(music.id);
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

	it('brings the music back when a voice message cannot be played', async () => {
		player.holdAudioTrack(music.id);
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

	it('stops when the last view of the playing file is gone, not when a view is only remounted', async () => {
		const releaseCard = player.holdAudioTrack(music.id);
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		releaseCard();
		const releaseRemounted = player.holdAudioTrack(music.id);
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		const releaseGallery = player.holdAudioTrack(music.id);
		releaseRemounted();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBe(music.id);
		releaseGallery();
		await flush();
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
		expect(actions).toContainEqual({ type: 'stop' });
	});

	it('does not bring back music whose card is gone', async () => {
		const release = player.holdAudioTrack(music.id);
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.currentSrc = element.src;
		player.holdAudioTrack(voice.id);
		player.playAudioTrack(voice, 'https://cdn/c1/audio-1.m4a?old');
		release();
		await flush();
		element.ended = true;
		element.emit('ended');
		expect(player.getCurrentAudioTrackId()).toBeUndefined();
	});

	it('learns the length once the file reports it', () => {
		player.playAudioTrack(music, 'https://cdn/c1/song.mp3?old');
		const element = FakeAudio.last;
		element.duration = 229.6;
		element.emit('durationchange');
		expect(actions).toContainEqual({ type: 'learnDuration', payload: { id: music.id, duration: 230 } });
	});
});
