import { buildChannelAppLaunchUrl } from './channel-app-launch';

describe('buildChannelAppLaunchUrl', () => {
	const payload = { webAppData: 'd', clanId: '1', clanName: 'c' };

	it('keeps http and https app urls', () => {
		expect(buildChannelAppLaunchUrl('https://app.example.com/x', payload)).toBe('https://app.example.com/x?data=d&clanId=1&clanName=c');
		expect(buildChannelAppLaunchUrl('http://localhost:3000/', payload)).toBe('http://localhost:3000/?data=d&clanId=1&clanName=c');
	});

	it.each([
		'javascript://x/%0aalert(document.domain)',
		'JavaScript:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:x',
		'//evil.example/x',
		'/relative',
		'not a url'
	])('refuses %s', (appUrl) => {
		expect(buildChannelAppLaunchUrl(appUrl, payload)).toBe('');
	});
});
