import { describe, expect, it } from '@jest/globals';
import { foldTools, recordingNeedsOwnRow, toolbarWidth, type FoldableTool } from './toolbarFold';

const SPEAKER_BUTTONS = 5;
const LISTENER_BUTTONS = 3;
const IDLE_TOOLS: FoldableTool[] = ['reactions', 'comment', 'agent', 'raiseHand', 'popout', 'fullscreen'];
const ALL_TOOLS: FoldableTool[] = [...IDLE_TOOLS, 'draw'];

describe('foldTools', () => {
	it('keeps every tool on the bar when there is room', () => {
		expect(toolbarWidth(SPEAKER_BUTTONS, IDLE_TOOLS)).toBe(532);
		expect(foldTools(532, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual([]);
	});

	it('folds one tool at a time as the bar gets narrower', () => {
		expect(foldTools(531, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent']);
		expect(foldTools(475, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent', 'fullscreen']);
		expect(foldTools(435, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent', 'fullscreen', 'popout']);
		expect(foldTools(399, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent', 'fullscreen', 'popout', 'comment']);
		expect(foldTools(367, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent', 'fullscreen', 'popout', 'comment', 'reactions']);
		expect(foldTools(323, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual(['agent', 'fullscreen', 'popout', 'comment', 'reactions', 'raiseHand']);
	});

	it('folds reactions and raise hand before drawing', () => {
		expect(foldTools(328, SPEAKER_BUTTONS, ALL_TOOLS)).toEqual(['agent', 'fullscreen', 'popout', 'comment', 'reactions', 'raiseHand']);
	});

	it('only folds tools that are available', () => {
		expect(foldTools(0, LISTENER_BUTTONS, ['agent', 'popout'])).toEqual(['agent', 'popout']);
	});

	it.each([326, 358, 380, 392, 408, 423, 436, 458, 488, 564, 648, 720, 758, 1064])('never needs more than a bar of %i px', (barWidth) => {
		for (const fixedButtonCount of [LISTENER_BUTTONS, SPEAKER_BUTTONS, SPEAKER_BUTTONS + 1]) {
			const folded = foldTools(barWidth, fixedButtonCount, ALL_TOOLS);
			const visible = ALL_TOOLS.filter((tool) => !folded.includes(tool));
			expect(toolbarWidth(fixedButtonCount, visible)).toBeLessThanOrEqual(barWidth);
		}
	});
});

describe('recordingNeedsOwnRow', () => {
	it('keeps the clock beside the buttons while every button still fits', () => {
		expect(recordingNeedsOwnRow(704, SPEAKER_BUTTONS, IDLE_TOOLS)).toBe(false);
	});

	it('moves the clock to its own row instead of folding a button for it', () => {
		expect(recordingNeedsOwnRow(703, SPEAKER_BUTTONS, IDLE_TOOLS)).toBe(true);
		expect(foldTools(703, SPEAKER_BUTTONS, IDLE_TOOLS)).toEqual([]);
	});

	it('needs less room when fewer buttons are shown', () => {
		expect(recordingNeedsOwnRow(500, SPEAKER_BUTTONS, [])).toBe(false);
		expect(recordingNeedsOwnRow(500, SPEAKER_BUTTONS + 1, [])).toBe(true);
	});
});
