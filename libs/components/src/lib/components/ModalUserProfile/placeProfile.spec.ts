import { beforeEach, describe, expect, it } from '@jest/globals';
import { placeProfile } from './placeProfile';

describe('placeProfile', () => {
	beforeEach(() => {
		Object.assign(globalThis, { window: { innerHeight: 700 } });
	});

	it('opens at the click and moves up when the window becomes lower', () => {
		const top = 'clamp(0px, calc(100dvh - 420px), 200px)';
		expect(placeProfile(200, 420)).toEqual({ top, maxHeight: `calc(100dvh - ${top})` });
	});

	it('stands on the bottom edge when there is no room below the click', () => {
		expect(placeProfile(300, 420)).toEqual({ bottom: 0, maxHeight: 'calc(100dvh - 0px)' });
	});

	it('keeps the edge it is given on both sides', () => {
		const top = 'clamp(50px, calc(100dvh - 550px), 50px)';
		expect(placeProfile(10, 500, 50)).toEqual({ top, maxHeight: `calc(100dvh - ${top})` });
		expect(placeProfile(300, 500, 50)).toEqual({ bottom: 50, maxHeight: 'calc(100dvh - 50px)' });
	});
});
