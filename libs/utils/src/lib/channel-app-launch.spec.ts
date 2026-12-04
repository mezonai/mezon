import { buildChannelAppLaunchUrl } from './channel-app-launch';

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
