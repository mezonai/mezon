/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AudioSeekLine } from './AudioSeekLine';

class FakeAudio extends EventTarget {
	currentTime = 0;
	duration = 100;
	at(seconds: number) {
		this.currentTime = seconds;
		this.dispatchEvent(new Event('timeupdate'));
	}
}

let mockAudio: FakeAudio;
const mockBeginDrag = jest.fn();

jest.mock('../../AudioPlayer/audioPlayer', () => ({
	getAudioElement: () => mockAudio,
	getAudioPosition: () => mockAudio.currentTime,
	beginAudioDrag: () => mockBeginDrag()
}));
jest.mock('@mezon/utils', () => ({ formatAudioTime: (seconds: number) => String(Math.floor(seconds)) }), { virtual: true });

const onSeek = jest.fn();

const line = (duration?: number) => {
	render(<AudioSeekLine active duration={duration} label="Seek" onSeek={onSeek} />);
	return screen.getByRole('slider') as HTMLInputElement;
};

const drag = (input: HTMLInputElement, seconds: number) => {
	input.value = String(seconds);
	fireEvent.input(input);
};

describe('AudioSeekLine', () => {
	beforeEach(() => {
		mockAudio = new FakeAudio();
		onSeek.mockClear();
		mockBeginDrag.mockClear();
		(window as unknown as { PointerEvent: unknown }).PointerEvent = MouseEvent;
	});

	afterEach(cleanup);

	it('moves only the line while dragging and seeks once on release', () => {
		const input = line();
		fireEvent.pointerDown(input, { button: 0 });
		drag(input, 40);
		mockAudio.at(5);
		drag(input, 70);
		expect(input.getAttribute('aria-valuetext')).toBe('70 / 100');
		expect(onSeek).not.toHaveBeenCalled();
		expect(mockBeginDrag).toHaveBeenCalledTimes(1);
		fireEvent.pointerUp(input, { button: 0 });
		expect(onSeek.mock.calls).toEqual([[70]]);
	});

	it.each([
		['a right-click', { button: 2 }],
		['a Control-click, which opens the menu on macOS', { button: 0, ctrlKey: true }]
	])('keeps following the sound after %s, and does not seek', (_, init) => {
		const input = line();
		fireEvent.pointerDown(input, init);
		fireEvent.contextMenu(input, init);
		mockAudio.at(12);
		expect(input.getAttribute('aria-valuetext')).toBe('12 / 100');
		fireEvent.pointerUp(input, init);
		expect(onSeek).not.toHaveBeenCalled();
	});

	it('does not restart a file without a known length when its line is clicked', () => {
		mockAudio.duration = Infinity;
		const input = line();
		mockAudio.at(8);
		fireEvent.pointerDown(input, { button: 0 });
		fireEvent.pointerUp(input, { button: 0 });
		expect(onSeek).not.toHaveBeenCalled();
	});

	it('can be used once the length has been read', () => {
		mockAudio.duration = Infinity;
		const input = line(20);
		fireEvent.pointerDown(input, { button: 0 });
		drag(input, 15);
		fireEvent.pointerUp(input, { button: 0 });
		expect(onSeek.mock.calls).toEqual([[15]]);
	});

	it('shows the time under the pointer, the same one a click there seeks to', () => {
		const { container } = render(<AudioSeekLine active label="Seek" onSeek={onSeek} showTimeAtPointer />);
		const input = screen.getByRole('slider') as HTMLInputElement;
		input.getBoundingClientRect = () => ({ left: 100, width: 216 }) as DOMRect;
		const label = container.querySelector('[aria-hidden]') as HTMLElement;
		const moveTo = (clientX: number) => {
			fireEvent.pointerMove(input, { clientX });
			return [label.textContent, label.style.left];
		};
		expect(moveTo(208)).toEqual(['50', '108px']);
		expect(moveTo(90)).toEqual(['0', '0px']);
		expect(moveTo(500)).toEqual(['100', '216px']);
	});
});
