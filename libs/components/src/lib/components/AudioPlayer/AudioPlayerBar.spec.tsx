/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AudioPlayerBar } from './AudioPlayerBar';

const music = { id: 'm1|a', url: 'a', messageId: 'm1', kind: 'music', filename: 'song.mp3', place: '# music-room', duration: 230 };
const voice = { id: 'm2|b', url: 'b', messageId: 'm2', kind: 'voice', filename: 'audio-1.m4a', place: '# general', senderName: 'Alice' };

const mockState = { track: null as unknown, status: 'playing', volume: 1, muted: false, inCall: false };
const mockPlayer = {
	toggleAudioTrack: jest.fn(),
	stopAudioPlayer: jest.fn(),
	seekAudioTrack: jest.fn(),
	setAudioVolume: jest.fn(),
	toggleAudioMuted: jest.fn()
};
const mockRoom = jest.fn();
const mockPanel = jest.fn();

jest.mock(
	'@mezon/store',
	() => ({
		useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
		selectAudioBarTrack: (state: typeof mockState) => state.track,
		selectAudioTrackStatus: (state: typeof mockState) => state.status,
		selectLearnedAudioDuration: () => undefined,
		selectAudioVolume: (state: typeof mockState) => state.volume,
		selectAudioMuted: (state: typeof mockState) => state.muted
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/ui',
	() => {
		const names = new Proxy({}, { get: (_, name) => name });
		return { MezonIcon: ({ icon }: { icon: string }) => <i data-icon={icon} />, MzIcons16: names, MzIcons20: names };
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		isVoiceMessageFile: (name?: string) => !!name?.startsWith('audio-'),
		formatAudioTime: (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('./audioPlayer', () => ({
	getAudioElement: () => Object.assign(new EventTarget(), { duration: NaN }),
	getAudioPosition: () => 0,
	beginAudioDrag: jest.fn(),
	toggleAudioTrack: (track: unknown) => mockPlayer.toggleAudioTrack(track),
	stopAudioPlayer: () => mockPlayer.stopAudioPlayer(),
	seekAudioTrack: (id: string, seconds: number) => mockPlayer.seekAudioTrack(id, seconds),
	setAudioVolume: (volume: number, muted: boolean) => mockPlayer.setAudioVolume(volume, muted),
	toggleAudioMuted: () => mockPlayer.toggleAudioMuted()
}));
jest.mock('./AudioPlayerSession', () => ({ selectInCall: (state: typeof mockState) => state.inCall }));
jest.mock('./audioBarRoom', () => ({ setAudioBarRoom: (open: boolean) => mockRoom(open) }));
jest.mock('./useAudioMediaSession', () => ({ useAudioMediaSession: (panel: unknown) => mockPanel(panel) }));

const icons = (node: ReactNode) => {
	const { container, rerender, unmount } = render(<>{node}</>);
	return {
		list: () => Array.from(container.querySelectorAll('[data-icon]')).map((icon) => icon.getAttribute('data-icon')),
		container,
		rerender,
		unmount
	};
};

describe('AudioPlayerBar', () => {
	beforeEach(() => {
		Object.assign(mockState, { track: music, status: 'playing', volume: 1, muted: false, inCall: false });
		Object.values(mockPlayer).forEach((action) => action.mockClear());
		mockRoom.mockClear();
		mockPanel.mockClear();
	});

	afterEach(cleanup);

	it('is not there while nothing is in the player', () => {
		mockState.track = null;
		expect(icons(<AudioPlayerBar sidePanel="none" />).container.innerHTML).toBe('');
		expect(mockRoom).not.toHaveBeenCalled();
	});

	it('shows the file, its channel and its length, and controls the player', () => {
		render(<AudioPlayerBar sidePanel="none" />);
		expect(screen.getByText('song.mp3')).toBeTruthy();
		expect(screen.getByText('# music-room')).toBeTruthy();
		expect(screen.getByText('0:00 / 3:50')).toBeTruthy();
		fireEvent.click(screen.getByLabelText('audioPlayer.pause: song.mp3'));
		expect(mockPlayer.toggleAudioTrack).toHaveBeenCalledWith(music);
		fireEvent.click(screen.getByLabelText('common:close'));
		expect(mockPlayer.stopAudioPlayer).toHaveBeenCalledTimes(1);
		fireEvent.keyDown(screen.getByLabelText('audioPlayer.seek'), { key: 'ArrowRight' });
		expect(mockPlayer.seekAudioTrack).toHaveBeenCalledWith(music.id, 5);
	});

	it('names a voice message by its sender', () => {
		mockState.track = voice;
		render(<AudioPlayerBar sidePanel="none" />);
		expect(screen.getByText('audioPlayer.voiceMessage')).toBeTruthy();
		expect(screen.getByText('Alice')).toBeTruthy();
		expect(screen.queryByText('# general')).toBeNull();
	});

	it('names a sound effect by its sender, not by its number', () => {
		mockState.track = { ...voice, filename: '2136457727671537664' };
		render(<AudioPlayerBar sidePanel="none" />);
		expect(screen.getByText('clanSettings:sidebar.items.voiceStickers')).toBeTruthy();
		expect(screen.getByText('Alice')).toBeTruthy();
		expect(screen.queryByText('2136457727671537664')).toBeNull();
	});

	it('offers another try for a file that cannot be played', () => {
		mockState.status = 'error';
		render(<AudioPlayerBar sidePanel="none" />);
		expect(screen.getByText('audioPlayer.cantPlayShort')).toBeTruthy();
		expect(screen.queryByLabelText('audioPlayer.seek')).toBeNull();
		fireEvent.click(screen.getByLabelText('audioPlayer.retry: song.mp3'));
		expect(mockPlayer.toggleAudioTrack).toHaveBeenCalledWith(music);
	});

	it('makes room once, and gives it back when the player closes', () => {
		const { rerender } = render(<AudioPlayerBar sidePanel="none" />);
		mockState.track = voice;
		rerender(<AudioPlayerBar sidePanel="thread" />);
		expect(mockRoom.mock.calls).toEqual([[true]]);
		mockState.track = null;
		rerender(<AudioPlayerBar sidePanel="none" />);
		expect(mockRoom.mock.calls).toEqual([[true], [false]]);
	});

	it('leaves the system media panel during a call unless the person plays the file', () => {
		const shown = (status: string, inCall: boolean) => {
			Object.assign(mockState, { status, inCall });
			render(<AudioPlayerBar sidePanel="none" />);
			return (mockPanel.mock.calls.at(-1)?.[0] as { shown: boolean }).shown;
		};
		expect(shown('playing', false)).toBe(true);
		expect(shown('paused', false)).toBe(true);
		expect(shown('paused', true)).toBe(false);
		expect(shown('playing', true)).toBe(true);
		expect(shown('error', false)).toBe(false);
	});

	it('mutes, and changes the volume', () => {
		const { list, rerender } = icons(<AudioPlayerBar sidePanel="none" />);
		expect(list()).toContain('mzSpeaker');
		fireEvent.click(screen.getByLabelText('mute'));
		expect(mockPlayer.toggleAudioMuted).toHaveBeenCalledTimes(1);
		fireEvent.change(screen.getByLabelText('volume'), { target: { value: '0.3' } });
		expect(mockPlayer.setAudioVolume).toHaveBeenCalledWith(0.3, false);
		Object.assign(mockState, { volume: 0.3 });
		rerender(<AudioPlayerBar sidePanel="none" />);
		expect(list()).toContain('mzSpeakerLow');
		Object.assign(mockState, { muted: true });
		rerender(<AudioPlayerBar sidePanel="none" />);
		expect(list()).toContain('mzSpeakerOff');
		expect((screen.getByLabelText('volume') as HTMLInputElement).value).toBe('0');
	});

	it('mutes at the end of the slider and keeps the volume from before the drag', () => {
		const { rerender } = render(<AudioPlayerBar sidePanel="none" />);
		const slider = screen.getByLabelText('volume');
		const move = (value: number) => {
			fireEvent.change(slider, { target: { value: String(value) } });
			const [volume, muted] = mockPlayer.setAudioVolume.mock.calls.at(-1) as [number, boolean];
			Object.assign(mockState, { volume, muted });
			rerender(<AudioPlayerBar sidePanel="none" />);
		};
		move(0.6);
		fireEvent.pointerDown(slider);
		move(0.2);
		move(0);
		expect(mockPlayer.setAudioVolume).toHaveBeenLastCalledWith(0.6, true);
		fireEvent.keyDown(slider, { key: 'ArrowRight' });
		move(0.5);
		fireEvent.keyDown(slider, { key: 'ArrowLeft' });
		move(0.4);
		fireEvent.keyDown(slider, { key: 'ArrowLeft', repeat: true });
		move(0);
		expect(mockPlayer.setAudioVolume).toHaveBeenLastCalledWith(0.5, true);
	});

	it('shows an icon when there is no cover or it cannot be loaded', () => {
		mockState.track = { ...music, cover: 'cover.jpg' };
		const { list, container } = icons(<AudioPlayerBar sidePanel="none" />);
		expect(list()).not.toContain('mzMusic');
		fireEvent.error(container.querySelector('img') as HTMLImageElement);
		expect(container.querySelector('img')).toBeNull();
		expect(list()).toContain('mzMusic');
	});
});
