import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('apps/discover/src/index.html Open Graph metadata', () => {
	const html = readFileSync(resolve(__dirname, 'index.html'), 'utf8');

	it('does not hardcode canonical, og:url, or twitter:url for SPA deep links', () => {
		expect(html).not.toMatch(/rel=["']canonical["']/i);
		expect(html).not.toMatch(/property=["']og:url["']/i);
		expect(html).not.toMatch(/name=["']twitter:url["']/i);
	});

	it('retains fallback Open Graph and Twitter Card tags', () => {
		expect(html).toMatch(/property=["']og:site_name["']/i);
		expect(html).toMatch(/property=["']og:title["']/i);
		expect(html).toMatch(/property=["']og:description["']/i);
		expect(html).toMatch(/property=["']og:image["']/i);
		expect(html).toMatch(/name=["']twitter:card["']/i);
		expect(html).toMatch(/name=["']twitter:title["']/i);
		expect(html).toMatch(/name=["']twitter:description["']/i);
		expect(html).toMatch(/name=["']twitter:image["']/i);
	});
});
