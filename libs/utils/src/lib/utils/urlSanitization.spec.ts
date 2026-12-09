import { describe, expect, it } from '@jest/globals';
import { isHttpOrHttpsUrl, sanitizeHref, toCssUrl } from './urlSanitization';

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

	describe('toCssUrl', () => {
		it('formats valid https URLs as CSS url()', () => {
			expect(toCssUrl('https://cdn.mezon.ai/a.png')).toBe('url("https://cdn.mezon.ai/a.png")');
		});

		it('escapes quotes, backslashes, and control characters to prevent CSS breakout', () => {
			const out = toCssUrl('https://cdn.mezon.ai/a"b)c;d}e\\f g\nh\ti?q=")\\};\n\t');
			expect(out.startsWith('url("')).toBe(true);
			expect(out.endsWith('")')).toBe(true);
			const inner = out.slice(5, -2);
			expect(inner).not.toContain('"');
			for (let i = 0; i < inner.length; i++) {
				const code = inner.charCodeAt(i);
				expect(code >= 0x20 && code !== 0x7f).toBe(true);
			}
			expect(inner.replace(/\\[0-9a-f]+ /g, '')).not.toContain('\\');
			const css = `.a{background-image:${out}}`;
			expect(css).toMatch(/^\.a\{background-image:url\("[^"]*"\)\}$/);
			expect(css.match(/"/g)).toEqual(['"', '"']);
			expect(toCssUrl('https://cdn.mezon.ai/a?q=\\')).toBe('url("https://cdn.mezon.ai/a?q=\\5c ")');
		});

		it('returns none for non-http(s), relative, empty, or undefined URLs', () => {
			expect(toCssUrl('javascript:alert(1)')).toBe('none');
			expect(toCssUrl('data:image/png;base64,AA')).toBe('none');
			expect(toCssUrl('/relative.png')).toBe('none');
			expect(toCssUrl('')).toBe('none');
			expect(toCssUrl(undefined)).toBe('none');
		});
	});
});
