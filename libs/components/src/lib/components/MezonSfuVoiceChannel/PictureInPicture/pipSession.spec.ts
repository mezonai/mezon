import { describe, expect, it } from '@jest/globals';
import { CallSight, capturesFullDisplay, dismissalInApp, dismissalOnWindowClosed } from './pipSession';

const screenTrack = (displaySurface?: string) => ({ getSettings: () => ({ displaySurface }) }) as unknown as MediaStreamTrack;

describe('CallSight', () => {
	it('regains the call once when the user returns to it', () => {
		const sight = new CallSight();
		expect(sight.regains(true, true)).toBe(true);
		expect(sight.regains(false, true)).toBe(false);
	});

	it('waits until the call is opened when the user returns to another channel', () => {
		const sight = new CallSight();
		expect(sight.regains(true, false)).toBe(false);
		expect(sight.regains(false, false)).toBe(false);
		expect(sight.regains(false, true)).toBe(true);
		expect(sight.regains(false, true)).toBe(false);
	});

	it('never regains a call that stayed in view', () => {
		const sight = new CallSight();
		expect(sight.regains(false, true)).toBe(false);
		expect(sight.regains(false, true)).toBe(false);
	});
});

describe('PiP dismissal', () => {
	it('keeps a PiP closed while sharing closed until the share ends', () => {
		const dismissal = dismissalOnWindowClosed(true, false);
		expect(dismissalInApp(dismissal, true)).toBe('until-share-ends');
		expect(dismissalInApp(dismissal, false)).toBeNull();
	});

	it('forgets a PiP closed without sharing on the next return', () => {
		expect(dismissalInApp(dismissalOnWindowClosed(false, false), false)).toBeNull();
	});

	it('forgets a PiP closed by going back to the call, even while sharing', () => {
		expect(dismissalInApp(dismissalOnWindowClosed(true, true), true)).toBeNull();
	});
});

describe('capturesFullDisplay', () => {
	it('is true only when the whole display, or an unknown surface, is shared', () => {
		expect(capturesFullDisplay(undefined)).toBe(false);
		expect(capturesFullDisplay(screenTrack('window'))).toBe(false);
		expect(capturesFullDisplay(screenTrack('browser'))).toBe(false);
		expect(capturesFullDisplay(screenTrack('monitor'))).toBe(true);
		expect(capturesFullDisplay(screenTrack())).toBe(true);
	});
});
