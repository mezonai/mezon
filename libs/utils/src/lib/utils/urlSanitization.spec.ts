import { describe, expect, it } from '@jest/globals';
import { isHttpOrHttpsUrl, sanitizeHref } from './urlSanitization';

describe('urlSanitization', () => {
	describe('isHttpOrHttpsUrl', () => {
		it('accepts http and https URLs with non-empty host', () => {
			expect(isHttpOrHttpsUrl('https://app.example.com/path?a=1')).toBe(true);
			expect(isHttpOrHttpsUrl('http://localhost:3000/app')).toBe(true);
			expect(isHttpOrHttpsUrl('  HTTPS://EXAMPLE.COM/  ')).toBe(true);
		});

		it('rejects non-http(s), scheme-without-slashes, hostless, and unparsable URLs', () => {
			expect(isHttpOrHttpsUrl('mailto:user@example.com')).toBe(false);
			expect(isHttpOrHttpsUrl('javascript:alert(1)')).toBe(false);
			expect(isHttpOrHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
			expect(isHttpOrHttpsUrl('file:///etc/passwd')).toBe(false);
			expect(isHttpOrHttpsUrl('ftp://example.com')).toBe(false);
			expect(isHttpOrHttpsUrl('http:example.com')).toBe(false);
			expect(isHttpOrHttpsUrl('http://')).toBe(false);
			expect(isHttpOrHttpsUrl('not a url')).toBe(false);
			expect(isHttpOrHttpsUrl('')).toBe(false);
			expect(isHttpOrHttpsUrl('   ')).toBe(false);
			expect(isHttpOrHttpsUrl(undefined)).toBe(false);
		});
	});

	describe('sanitizeHref', () => {
		it('returns undefined for dangerous schemes and preserves safe URLs', () => {
			expect(sanitizeHref('javascript:alert(1)')).toBeUndefined();
			expect(sanitizeHref('  JaVaScRiPt:alert(1)')).toBeUndefined();
			expect(sanitizeHref('data:text/html,<script>alert(1)</script>')).toBeUndefined();
			expect(sanitizeHref('vbscript:msgbox(1)')).toBeUndefined();
			expect(sanitizeHref('file:///etc/passwd')).toBeUndefined();
			expect(sanitizeHref('https://mezon.ai/docs')).toBe('https://mezon.ai/docs');
			expect(sanitizeHref('mailto:user@example.com')).toBe('mailto:user@example.com');
		});
	});
});
