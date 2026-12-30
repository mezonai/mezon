import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('apps/homepage/src/index.html Open Graph metadata', () => {
	const html = readFileSync(resolve(__dirname, 'index.html'), 'utf8');

	it('does not hardcode canonical, og:url, or twitter:url for SPA deep links', () => {
		expect(html).not.toMatch(/rel=["']canonical["']/i);
		expect(html).not.toMatch(/property=["']og:url["']/i);
		expect(html).not.toMatch(/name=["']twitter:url["']/i);
	});

	it('retains fallback Open Graph, Twitter Card, and base-prefixed icon tags', () => {
		expect(html).toMatch(/property=["']og:site_name["']/i);
		expect(html).toMatch(/property=["']og:title["']/i);
		expect(html).toMatch(/property=["']og:description["']/i);
		expect(html).toContain('content="https://mezon.ai/assets/images/preview.png?v=20261201"');
		expect(html).toMatch(/name=["']twitter:card["']/i);
		expect(html).toMatch(/name=["']twitter:title["']/i);
		expect(html).toMatch(/name=["']twitter:description["']/i);
		expect(html).toMatch(/name=["']twitter:image["']/i);
		expect(html).toContain('href="%BASE_URL%assets/favicon.ico?v=20261112"');
		expect(html).toContain('href="%BASE_URL%assets/site.webmanifest?v=20261112"');
		expect(html).toContain('content="%BASE_URL%assets/browserconfig.xml?v=20261112"');
	});
});
