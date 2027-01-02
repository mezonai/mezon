import { describe, expect, it } from '@jest/globals';
import { isHttpOrHttpsUrl, meetingShareUrl, safeQrAvatarUrl, safeShareUrl, sanitizeHref, toCssUrl, toQrUrl } from './urlSanitization';

describe('urlSanitization', () => {
	it.each(['s.mezon.ai', 'mzlk.me'])('uses the text and QR hosts consistently for links from %s', (host) => {
		const suffix = '/Ab%2Fc?ref=s.mezon.ai/path#mzlk.me';
		const link = safeShareUrl(`https://${host}${suffix}`);
		expect(link).toBe(`https://s.mezon.ai${suffix}`);
		expect(toQrUrl(link)).toBe(`https://mzlk.me${suffix}`);
	});

	it('only rewrites exact Mezon short-link hosts', () => {
		for (const other of ['https://s.mezon.ai.example.org/x', 'https://mzlk.me.example.org/x', 'https://mezon.ai/mzlk.me/s.mezon.ai/x']) {
			expect(safeShareUrl(other)).toBe(other);
			expect(toQrUrl(other)).toBe(other);
		}
		expect(safeShareUrl('https://user@mzlk.me/x')).toBe('');
	});

	it('only allows QR images on known media and profile origins', () => {
		for (const url of [
			'https://cdn.mezon.ai/a.png',
			'https://profile.mezon.ai/avatar.jpg',
			'https://profile.bwl.vn/avatar.jpg',
			'https://profile-us.bwl.vn/avatar.jpg',
			'https://cdn.komu.vn/a.png'
		]) {
			expect(safeQrAvatarUrl(url)).toBe(url);
		}
		for (const url of [
			'https://profile.mezon.ai.external.test/a',
			'https://profile.bwl.vn.external.test/a',
			'https://user@profile.bwl.vn/a',
			'https://profile-us.bwl.vn.external.test/a',
			'https://user@profile-us.bwl.vn/a',
			'https://user@cdn.mezon.ai/a',
			'https://outside.test/a',
			'data:image/png,b',
			'/a'
		]) {
			expect(safeQrAvatarUrl(url)).toBe('');
		}
	});

	it('shares the returned URL and keeps the meeting origin only for legacy paths', () => {
		const origin = 'https://mezon.ai';
		const room = { short_url: 'https://shorten-dev.nccsoft.vn/abc', external_link: '/meeting/long' };
		expect(meetingShareUrl(room, origin)).toBe(room.short_url);
		expect(meetingShareUrl({ short_url: 'https://mzlk.me/abc' }, origin)).toBe('https://s.mezon.ai/abc');
		expect(meetingShareUrl({ ...room, short_url: '  ' }, origin)).toBe(origin + room.external_link);
		expect(meetingShareUrl({ external_link: origin + room.external_link }, origin)).toBe(origin + room.external_link);
		expect(meetingShareUrl({ external_link: '//other.test' }, origin)).toBe('');
		expect(safeShareUrl('https://user@host/path')).toBe('');
		expect(safeShareUrl('https://s.mezon.ai/a\nb')).toBe('');
		expect(safeShareUrl(' https://s.mezon.ai/Ab ')).toBe('https://s.mezon.ai/Ab');
	});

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
