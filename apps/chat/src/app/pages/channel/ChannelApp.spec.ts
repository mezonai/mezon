import { describe, expect, it, jest } from '@jest/globals';
import { buildAppUrl, isCappChannelApp } from './ChannelApp';

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { setJoinChannelAppData: jest.fn(), setRoomId: jest.fn(), setChannelId: jest.fn(), setClanId: jest.fn() },
		getStore: () => ({ getState: () => ({}) }),
		giveCoffeeActions: { setSendTokenEvent: jest.fn(), setInfoSendToken: jest.fn() },
		selectChannelAppChannelId: () => null,
		selectChannelAppClanId: () => null,
		selectSendTokenEvent: () => null,
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Loading: () => null }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/urlSanitization'),
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/channel-app-launch')
	}),
	{ virtual: true }
);
jest.mock('./capp/CappHostView', () => ({ CappHostView: () => null }));
jest.mock('react-redux', () => ({ useSelector: jest.fn() }));

describe('buildAppUrl', () => {
	it('keeps valid subpaths under the app base path and attaches code', () => {
		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart/',
				subpath: '/level/2',
				code: 'abc'
			})
		).toBe('https://app.example/games/kart/level/2?code=abc');
	});

	it('rejects dot-segment traversal subpaths that escape the app base path', () => {
		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart/',
				subpath: '/../../admin',
				code: 'abc'
			})
		).toBe('https://app.example/games/kart/?code=abc');
	});

	it('rejects percent-encoded traversal subpaths that escape the app base path', () => {
		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart/',
				subpath: '/%2e%2e/%2e%2e/admin',
				code: 'abc'
			})
		).toBe('https://app.example/games/kart/?code=abc');
	});

	it('drops subpaths with encoded separators, backslashes, semicolons or dot segments', () => {
		const base = { app_url: 'https://app.example/games/kart/', code: 'abc' };
		for (const subpath of ['/..%2f..%2fadmin', '/..%5c..%5cadmin', '/..;/..;/admin', '/\\evil.example/x', '/./level', '/a/../b']) {
			expect(buildAppUrl({ ...base, subpath })).toBe('https://app.example/games/kart/?code=abc');
		}
	});

	it('enforces boundary slash when app_url has no trailing slash', () => {
		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart',
				subpath: '2'
			})
		).toBe('https://app.example/games/kart');

		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart',
				subpath: '/../admin'
			})
		).toBe('https://app.example/games/kart');

		expect(
			buildAppUrl({
				app_url: 'https://app.example/games/kart',
				subpath: '/level/2'
			})
		).toBe('https://app.example/games/kart/level/2');
	});

	it('keeps safe subpaths and drops dot segments when app_url base path is /', () => {
		expect(
			buildAppUrl({
				app_url: 'https://app.example/',
				subpath: '/a/b'
			})
		).toBe('https://app.example/a/b');

		const result = buildAppUrl({
			app_url: 'https://app.example/',
			subpath: '/../../admin'
		});
		expect(new URL(result).pathname).toBe('/');
	});

	it('returns empty string for non-http(s) or missing app_url', () => {
		expect(buildAppUrl({ app_url: 'javascript:alert(1)', subpath: '/x', code: 'abc' })).toBe('');
		expect(buildAppUrl({ app_url: 'data:text/html,hi', subpath: '/x' })).toBe('');
		expect(buildAppUrl({ app_url: undefined, subpath: '/x' })).toBe('');
		expect(buildAppUrl(undefined)).toBe('');
	});
});

describe('isCappChannelApp', () => {
	it('routes .mza bundles, capp:// URLs, and ui_mode=retained to CappHostView', () => {
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/standup.mza' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'capp://apps.mezon.ai/poll' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com/run', ui_mode: 'retained' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com', bundle_url: 'https://cdn.mezon.ai/a.mza' })).toBe(true);
	});

	it('falls back to legacy webview for explicit ui_mode=webview or plain HTML5 URLs', () => {
		expect(isCappChannelApp({ app_url: 'https://games.example.com/index.html' })).toBe(false);
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/standup.mza', ui_mode: 'webview' })).toBe(false);
		expect(isCappChannelApp(undefined)).toBe(false);
	});
});
