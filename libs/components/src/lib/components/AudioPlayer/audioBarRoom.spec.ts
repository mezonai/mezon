/** @jest-environment jsdom */
import { afterEach, describe, expect, it } from '@jest/globals';
import { setAudioBarRoom } from './audioBarRoom';

const addList = (withEnd = true) => {
	const scroller = document.createElement('div');
	scroller.className = 'messages-scroll';
	scroller.scrollTop = 500;
	document.body.appendChild(scroller);
	if (!withEnd) return scroller;
	const end = document.createElement('div');
	end.className = 'mz-messages-bottom-spacer';
	end.getBoundingClientRect = () => {
		const shift = document.documentElement.classList.contains('mz-audio-bar-open') ? 44 : 0;
		return { top: 900 + shift - scroller.scrollTop } as DOMRect;
	};
	scroller.appendChild(end);
	return scroller;
};

describe('setAudioBarRoom', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		document.documentElement.className = '';
	});

	it('keeps every message list where it was when the bar opens and closes', () => {
		const lists = [addList(), addList()];
		const skeleton = addList(false);
		setAudioBarRoom(true);
		expect(document.documentElement.classList.contains('mz-audio-bar-open')).toBe(true);
		expect(lists.map((list) => list.scrollTop)).toEqual([544, 544]);
		setAudioBarRoom(false);
		expect(document.documentElement.classList.contains('mz-audio-bar-open')).toBe(false);
		expect(lists.map((list) => list.scrollTop)).toEqual([500, 500]);
		expect(skeleton.scrollTop).toBe(500);
	});
});
