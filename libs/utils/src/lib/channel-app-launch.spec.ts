import { buildChannelAppLaunchUrl, isCappBundleUrl, isCappChannelApp } from './channel-app-launch';

describe('buildChannelAppLaunchUrl', () => {
	const payload = { webAppData: 'd', clanId: '1', clanName: 'c' };

	it('keeps http and https app urls', () => {
		expect(buildChannelAppLaunchUrl('https://app.example.com/x', payload)).toBe('https://app.example.com/x?data=d&clanId=1&clanName=c');
		expect(buildChannelAppLaunchUrl('http://localhost:3000/', payload)).toBe('http://localhost:3000/?data=d&clanId=1&clanName=c');
	});

	it.each(['https://app.example.com/x\u00a0', '\ufeffhttps://app.example.com/x', '\u3000https://app.example.com/x '])(
		'builds a url instead of throwing for surrounding unicode whitespace in %j',
		(appUrl) => {
			expect(buildChannelAppLaunchUrl(appUrl, payload)).toBe('https://app.example.com/x?data=d&clanId=1&clanName=c');
		}
	);

	it.each([
		'javascript://x/%0aalert(document.domain)',
		'JavaScript:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:x',
		'http:example.com',
		'https://',
		'//evil.example/x',
		'/relative',
		'not a url'
	])('refuses %s', (appUrl) => {
		expect(buildChannelAppLaunchUrl(appUrl, payload)).toBe('');
	});
});

describe('isCappBundleUrl and isCappChannelApp', () => {
	it('classifies .mza, capp://, ui_mode=retained, and format=mza URLs', () => {
		expect(isCappBundleUrl('https://cdn.mezon.ai/apps/standup.mza')).toBe(true);
		expect(isCappBundleUrl('capp://apps.mezon.ai/standup')).toBe(true);
		expect(isCappBundleUrl('https://app.mezon.ai/run?ui_mode=retained')).toBe(true);
		expect(isCappBundleUrl('https://app.mezon.ai/run?format=mza')).toBe(true);
		expect(isCappBundleUrl('https://games.example.com/index.html')).toBe(false);
		expect(isCappBundleUrl('')).toBe(false);
		expect(isCappBundleUrl(undefined)).toBe(false);
	});

	it('detects Capp channel apps including .mza bundles with ui_mode=webview and only excludes plain HTML5 URLs', () => {
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/poll.mza' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'capp://apps.mezon.ai/poll' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com/run', ui_mode: 'retained' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com', bundle_url: 'https://cdn.mezon.ai/a.mza' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/poll.mza', ui_mode: 'webview' } as any)).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://games.example.com/index.html' })).toBe(false);
		expect(isCappChannelApp({ app_url: 'https://games.example.com/index.html', ui_mode: 'webview' } as any)).toBe(false);
		expect(isCappChannelApp(undefined)).toBe(false);
	});
});
