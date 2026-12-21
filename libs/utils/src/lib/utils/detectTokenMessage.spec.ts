import { EBacktickType } from '../types/messageLine';
import { findPreviewLinkIndex, processText } from './detectTokenMessage';

jest.mock('../types', () => jest.requireActual('../types/messageLine'));

describe('findPreviewLinkIndex', () => {
	it('matches the entire link including its query string and handles URL normalization at index zero', () => {
		const t = 'https://example.org';
		const mk = [{ type: EBacktickType.LINK, s: 0, e: t.length }];
		expect(findPreviewLinkIndex({ t, mk }, `${t}/`)).toBe(0);
		expect(findPreviewLinkIndex({ t, mk }, `${t}/?qr=1`)).toBeUndefined();
	});

	it('matches a normalized link followed by sentence punctuation at its current position', () => {
		const t = 'see https://example.org/,';
		const mk = [{ type: EBacktickType.LINK, s: 4, e: t.length }];
		expect(findPreviewLinkIndex({ t, mk }, 'https://example.org')).toBe(4);
	});

	it('does not treat formatted text or a malformed range as a preview link', () => {
		const t = 'https://example.org/invite/1234567890123456789';
		expect(findPreviewLinkIndex({ t, mk: [{ type: EBacktickType.BOLD, s: 0, e: t.length }] }, t)).toBeUndefined();
		expect(findPreviewLinkIndex({ t, mk: [{ type: EBacktickType.LINK, s: 0, e: t.length + 1 }] }, t)).toBeUndefined();
	});
});

describe('processText links', () => {
	it('leaves out the close paren that wraps a link', () => {
		expect(processText('(https://www.youtube.com/)').links).toEqual([{ s: 1, e: 25 }]);
		expect(processText('(see https://a.com))').links).toEqual([{ s: 5, e: 18 }]);
		expect(processText('(https://www.youtube.com/).').links).toEqual([{ s: 1, e: 25 }]);
		expect(processText('((https://www.youtube.com/))').links).toEqual([{ s: 2, e: 26 }]);
	});

	it('keeps a close paren the link opened itself', () => {
		const url = 'https://en.wikipedia.org/wiki/Rust_(programming_language)';
		expect(processText(url).links).toEqual([{ s: 0, e: 57 }]);
		expect(processText(`(${url})`).links).toEqual([{ s: 1, e: 58 }]);
	});
});
