/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import { ChannelApps, buildAppUrl, isCappChannelApp, openCappDeepLink } from './ChannelApp';

const mockCappHostView = jest.fn((_props: Record<string, unknown>) => null);

const mockStoreDispatch = jest.fn();
let mockStoreState: Record<string, unknown> = {};
const mockRemoveAppPopup = jest.fn((payload: unknown) => ({ type: 'channels/removeAppChannelsListShowOnPopUp', payload }));

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { setJoinChannelAppData: jest.fn(), setRoomId: jest.fn(), setChannelId: jest.fn(), setClanId: jest.fn() },
		channelsActions: { removeAppChannelsListShowOnPopUp: (payload: unknown) => mockRemoveAppPopup(payload) },
		getStore: () => ({ getState: () => mockStoreState, dispatch: mockStoreDispatch }),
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
jest.mock('./capp/CappHostView', () => ({
	CappHostView: (props: Record<string, unknown>) => {
		mockCappHostView(props);
		return null;
	}
}));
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
	it('routes .mza bundles, capp:// URLs, and ui_mode=retained to CappHostView even when ui_mode=webview is set', () => {
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/standup.mza' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'capp://apps.mezon.ai/poll' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com/run', ui_mode: 'retained' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://app.example.com', bundle_url: 'https://cdn.mezon.ai/a.mza' })).toBe(true);
		expect(isCappChannelApp({ app_url: 'https://cdn.mezon.ai/apps/standup.mza', ui_mode: 'webview' } as any)).toBe(true);
	});

	it('falls back to legacy webview only for plain HTML5 URLs without Capp markers', () => {
		expect(isCappChannelApp({ app_url: 'https://games.example.com/index.html' })).toBe(false);
		expect(isCappChannelApp({ app_url: 'https://games.example.com/index.html', ui_mode: 'webview' } as any)).toBe(false);
		expect(isCappChannelApp(undefined)).toBe(false);
	});

	it('lazy-loads CappHostView without a fallbackWebView delegate and passes onOpenDeepLink', async () => {
		mockCappHostView.mockClear();
		await act(async () => {
			render(
				React.createElement(ChannelApps, {
					appChannel: {
						app_id: 'app-c4',
						channel_id: 'chan-c4',
						clan_id: 'clan-c4',
						app_url: 'https://cdn.mezon.ai/apps/standup.mza',
						ui_mode: 'webview'
					} as any
				})
			);
		});
		await waitFor(() => expect(mockCappHostView).toHaveBeenCalledTimes(1));
		const passedProps = mockCappHostView.mock.calls[0]?.[0] ?? {};
		expect(passedProps).not.toHaveProperty('fallbackWebView');
		expect(passedProps.bundleUrl).toBe('https://cdn.mezon.ai/apps/standup.mza');
		expect(passedProps.onOpenDeepLink).toBe(openCappDeepLink);
	});
});

describe('openCappDeepLink', () => {
	it('opens external https links in a new tab, dispatches mezon:navigate for internal routes, closes focused app, and blocks unsafe targets', () => {
		mockStoreDispatch.mockClear();
		mockRemoveAppPopup.mockClear();
		mockStoreState = {
			channels: {
				byClans: {
					'clan-1': {
						appFocused: { 'chan-app-1': { app_id: 'app-1', channel_id: 'chan-app-1', clan_id: 'clan-1' } }
					}
				}
			}
		};
		const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
		const navEvents: string[] = [];
		const listener = (event: Event) => {
			navEvents.push((event as CustomEvent<{ url: string }>).detail.url);
		};
		window.addEventListener('mezon:navigate', listener);
		try {
			openCappDeepLink('https://example.com/docs');
			expect(openSpy).toHaveBeenCalledWith('https://example.com/docs', '_blank', 'noopener,noreferrer');
			expect(mockStoreDispatch).not.toHaveBeenCalled();

			openCappDeepLink('mezon://channel/11/22');
			openCappDeepLink('mezon.ai://chat/clans/1/channels/2?messageId=9');
			expect(navEvents).toEqual(['/chat/clans/11/channels/22', '/chat/clans/1/channels/2?messageId=9']);
			expect(mockRemoveAppPopup).toHaveBeenCalledWith({ clanId: 'clan-1', channelId: 'chan-app-1' });
			expect(mockStoreDispatch).toHaveBeenCalledWith({
				type: 'channels/removeAppChannelsListShowOnPopUp',
				payload: { clanId: 'clan-1', channelId: 'chan-app-1' }
			});

			// Traversal, logout, invalid internal paths, and real install routes must be refused (never opened or navigated)
			const blocked = [
				'mezon://invite/../logout/callback',
				'mezon://invite/%2e%2e/logout/callback',
				'mezon://invite/x/y?redirect=%2Fa%2F..%2Flogout%2Fcallback',
				'mezon://invite/x/y?redirect=%2Fdevelopers%2Fbot%2Finstall%2F123',
				'mezon://invite/x/y',
				'mezon://logout/callback',
				'mezon.ai://bot/install/123',
				'mezon://developers/app/install/123',
				'mezon://developers/bot/install/123',
				'https://mezon.ai/logout/callback',
				'https://mezon.ai/developers/app/install/123',
				'https://mezon.ai/developers/bot/install/123',
				'https://www.mezon.ai/developer/bot/install/1',
				'https://mezon.ai/developer/app/install/1',
				'https://www.mezon.ai/?redirect=%2Fa%2F..%2Flogout%2Fcallback',
				`${window.location.origin.replace(/^http:/, 'https:')}/logout/callback`
			];
			for (const bad of blocked) {
				expect(() => openCappDeepLink(bad)).toThrow();
			}
			expect(navEvents).toHaveLength(2);
			expect(openSpy).toHaveBeenCalledTimes(1);
		} finally {
			window.removeEventListener('mezon:navigate', listener);
			openSpy.mockRestore();
			mockStoreState = {};
		}
	});
});
