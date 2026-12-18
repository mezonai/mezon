import { describe, expect, it } from '@jest/globals';
import { parsePipSize } from './pipWindowSize';

describe('parsePipSize', () => {
	it('opens at the default size until one is saved', () => {
		expect(parsePipSize(null)).toEqual({ width: 520, height: 480 });
	});

	it('reopens at the size it was closed at', () => {
		expect(parsePipSize('{"width":700,"height":400}')).toEqual({ width: 700, height: 400 });
	});

	it('never opens below the minimum size', () => {
		expect(parsePipSize('{"width":100,"height":600}')).toEqual({ width: 320, height: 600 });
	});

	it('ignores a damaged value', () => {
		expect(parsePipSize('{oops')).toEqual({ width: 520, height: 480 });
		expect(parsePipSize('{"width":"a"}')).toEqual({ width: 520, height: 480 });
	});
});
