/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react';
import type * as NodeUtil from 'node:util';
import { BrowserRouter } from 'react-router-dom';
import DeferredTalkToUsWidget from './DeferredTalkToUsWidget';
import ScrollToTop from './ScrollToTop';
import { useCanonicalHeadTags } from './useCanonicalHeadTags';
import { useDiscoverAnalytics } from './useDiscoverAnalytics';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});

jest.mock('./TalkToUsWidget', () => ({
	__esModule: true,
	default: ({ peerId }: { peerId?: string }) => <div data-testid="loaded-talk-to-us">{peerId}</div>
}));

function CanonicalHarness() {
	useCanonicalHeadTags();
	return null;
}

function AnalyticsHarness() {
	useDiscoverAnalytics();
	return null;
}

describe('site-shell', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		document.head.innerHTML = '';
		delete (window as Window & { gtag?: unknown; dataLayer?: unknown }).gtag;
		delete (window as Window & { gtag?: unknown; dataLayer?: unknown }).dataLayer;
	});

	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it('creates and updates canonical, og:url, and twitter:url in place', () => {
		window.history.replaceState(null, '', '/');
		const { unmount } = render(
			<BrowserRouter>
				<CanonicalHarness />
			</BrowserRouter>
		);

		const assertUrls = (expected: string) => {
			expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
			expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(expected);
			expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(expected);
			expect(document.head.querySelector('meta[name="twitter:url"]')?.getAttribute('content')).toBe(expected);
		};

		assertUrls('https://mezon.ai/');

		act(() => {
			window.history.pushState(null, '', '/about/');
			window.dispatchEvent(new PopStateEvent('popstate'));
		});
		assertUrls('https://mezon.ai/about');

		act(() => {
			window.history.pushState(null, '', '/clans/test-clan');
			window.dispatchEvent(new PopStateEvent('popstate'));
		});
		assertUrls('https://mezon.ai/clans/test-clan');

		unmount();
	});

	it('scrolls to top on route change and scrolls to hash targets when present', () => {
		const scrollToSpy = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
		const scrollIntoViewSpy = jest.fn();
		const section = document.createElement('div');
		section.id = 'cookies';
		section.scrollIntoView = scrollIntoViewSpy;
		document.body.appendChild(section);

		window.history.replaceState(null, '', '/about');
		const { unmount } = render(
			<BrowserRouter>
				<ScrollToTop />
			</BrowserRouter>
		);
		expect(scrollToSpy).toHaveBeenCalledWith(0, 0);

		act(() => {
			window.history.pushState(null, '', '/privacy-policy#cookies');
			window.dispatchEvent(new PopStateEvent('popstate'));
		});
		expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);

		unmount();
		section.remove();
	});

	it('injects gtag once and skips reinjection when already defined', () => {
		document.cookie = 'mezon_cookie_consent=accepted; path=/';
		const { unmount } = render(<AnalyticsHarness />);
		expect(document.head.querySelectorAll('script[src*="googletagmanager.com/gtag/js?id=G-9SD8R7Z8TJ"]')).toHaveLength(1);
		expect(typeof (window as Window & { gtag?: unknown }).gtag).toBe('function');
		unmount();

		const second = render(<AnalyticsHarness />);
		expect(document.head.querySelectorAll('script[src*="googletagmanager.com/gtag/js?id=G-9SD8R7Z8TJ"]')).toHaveLength(1);
		second.unmount();
		document.cookie = 'mezon_cookie_consent=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
	});

	it('does not load TalkToUsWidget on desktop viewports or empty peerId and loads lazily on mobile after page ready', async () => {
		let viewportWidth = 1440;
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			writable: true,
			value: jest.fn().mockImplementation((query: string) => {
				const match = /min-width:\s*(\d+)px/.exec(query);
				const minWidth = match ? Number(match[1]) : 0;
				return {
					matches: viewportWidth >= minWidth,
					media: query,
					addEventListener: jest.fn(),
					removeEventListener: jest.fn(),
					addListener: jest.fn(),
					removeListener: jest.fn()
				};
			})
		});

		const desktop = render(<DeferredTalkToUsWidget peerId="12345" />);
		await act(async () => {
			jest.advanceTimersByTime(500);
			await Promise.resolve();
		});
		expect(screen.queryByTestId('loaded-talk-to-us')).toBeNull();
		desktop.unmount();

		viewportWidth = 390;
		const emptyPeer = render(<DeferredTalkToUsWidget peerId="" />);
		await act(async () => {
			jest.advanceTimersByTime(500);
			await Promise.resolve();
		});
		expect(screen.queryByTestId('loaded-talk-to-us')).toBeNull();
		emptyPeer.unmount();

		const mobile = render(<DeferredTalkToUsWidget peerId="12345" />);
		expect(screen.queryByTestId('loaded-talk-to-us')).toBeNull();
		await act(async () => {
			jest.advanceTimersByTime(200);
			await Promise.resolve();
		});
		expect(screen.getByTestId('loaded-talk-to-us').textContent).toBe('12345');
		mobile.unmount();
	});
});
