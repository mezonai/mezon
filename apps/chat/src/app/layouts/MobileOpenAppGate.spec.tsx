import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { OpenChannelInAppButton } from '../pages/channel/OpenChannelInAppButton';
import MobileOpenAppGate, {
	MOBILE_OPEN_APP_BANNER_ROOT_CLASS,
	MOBILE_OPEN_APP_DISMISSED_KEY,
	getMobileBrowserPlatform,
	isEmbeddedWebView,
	isIOSSafari,
	isMobileOpenAppEligiblePath,
	mobileAppPathFor,
	shouldShowMobileOpenAppPrompt,
	smartBannerContentFor
} from './MobileOpenAppGate';
import { MOBILE_DOWNLOAD_URLS, MOBILE_LAUNCH_TIMEOUT_MS, buildMobileAppLink } from './OpenInMobileAppPrompt';

type TestInstance = {
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	toJSON: () => unknown;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockLocation = { pathname: '/chat/direct/friends', search: '' };

jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'mezon-app-icon.png', mezonMarkOnDark: 'mezon-mark.svg' }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => <span data-icon="close" />, MzIcons16: { mzClose: 'close' } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ IS_IOS: false, IS_ANDROID: false }), { virtual: true });
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('react-router-dom', () => ({
	useLocation: () => mockLocation
}));
jest.mock('react-dom', () => ({
	...jest.requireActual<Record<string, unknown>>('react-dom'),
	createPortal: (node: unknown) => node
}));

const IPHONE_SAFARI =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const IPHONE_WKWEBVIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_WEBVIEW =
	'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_FACEBOOK =
	'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0.0.0;]';
const ANDROID_ZALO =
	'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 ZaloTheme/dark ZaloLanguage/vn';
const IPAD_DESKTOP_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15';
const IPAD_DESKTOP_WKWEBVIEW = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const DESKTOP_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const env = (userAgent: string, overrides: Partial<{ platform: string; maxTouchPoints: number; isTopLevel: boolean }> = {}) => ({
	userAgent,
	platform: overrides.platform,
	maxTouchPoints: overrides.maxTouchPoints,
	isTopLevel: overrides.isTopLevel ?? true
});

describe('MobileOpenAppGate helpers', () => {
	it('detects iOS and Android mobile browsers but not desktop', () => {
		expect(getMobileBrowserPlatform(env(IPHONE_SAFARI))).toBe('ios');
		expect(getMobileBrowserPlatform(env(ANDROID_CHROME))).toBe('android');
		expect(getMobileBrowserPlatform(env(DESKTOP_CHROME))).toBeNull();
		expect(
			getMobileBrowserPlatform(
				env('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', { platform: 'MacIntel', maxTouchPoints: 5 })
			)
		).toBe('ios');
	});

	it('flags embedded WebViews and in-app browsers', () => {
		expect(isEmbeddedWebView(env(ANDROID_WEBVIEW))).toBe(true);
		expect(isEmbeddedWebView(env(IPHONE_WKWEBVIEW))).toBe(true);
		expect(isEmbeddedWebView(env(IPAD_DESKTOP_WKWEBVIEW, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
		expect(isEmbeddedWebView(env(ANDROID_FACEBOOK))).toBe(true);
		expect(isEmbeddedWebView(env(IPHONE_SAFARI))).toBe(false);
		expect(isEmbeddedWebView(env(IPAD_DESKTOP_SAFARI, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(false);
		expect(isEmbeddedWebView(env(IPHONE_CHROME))).toBe(false);
		expect(isEmbeddedWebView(env(ANDROID_CHROME))).toBe(false);
	});

	it('only treats Safari on iOS as the native Smart App Banner browser', () => {
		expect(isIOSSafari(env(IPHONE_SAFARI))).toBe(true);
		expect(isIOSSafari(env(IPAD_DESKTOP_SAFARI, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(true);
		expect(isIOSSafari(env(IPHONE_CHROME))).toBe(false);
		expect(isIOSSafari(env(ANDROID_CHROME))).toBe(false);
	});

	it('only allows authenticated chat direct and clan routes', () => {
		for (const path of [
			'/',
			'/mezon',
			'/login',
			'/login/callback',
			'/login/abc',
			'/logout/callback',
			'/desktop/mezon',
			'/developers/apps',
			'/mobile-download',
			'/embed/youtube',
			'/meeting/abc',
			'/meet',
			'/invite/123',
			'/chat/alice',
			'/chat/canvas-mobile/1/2/3',
			'/chat/apps-mobile/1/2',
			'/unknown-route'
		]) {
			expect(isMobileOpenAppEligiblePath(path)).toBe(false);
		}
		for (const path of ['/chat/direct/friends', '/chat/clans/1/channels/2', '/chat/direct/message/3/3', '/chat/clans/1/member-safety']) {
			expect(isMobileOpenAppEligiblePath(path)).toBe(true);
		}
	});

	it('requires a top-level mobile browser on an eligible route', () => {
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(ANDROID_CHROME))).toBe(true);
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(IPHONE_SAFARI))).toBe(true);
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(DESKTOP_CHROME))).toBe(false);
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(ANDROID_WEBVIEW))).toBe(false);
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(IPAD_DESKTOP_WKWEBVIEW, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(
			false
		);
		expect(shouldShowMobileOpenAppPrompt('/chat/direct/friends', env(ANDROID_CHROME, { isTopLevel: false }))).toBe(false);
		expect(shouldShowMobileOpenAppPrompt('/', env(ANDROID_CHROME))).toBe(false);
		expect(shouldShowMobileOpenAppPrompt('/chat/alice', env(ANDROID_CHROME))).toBe(false);
		expect(shouldShowMobileOpenAppPrompt('/login/callback', env(ANDROID_CHROME))).toBe(false);
	});

	it('maps the current route to iOS scheme and Android intent deep links', () => {
		expect(mobileAppPathFor('/chat/clans/1/channels/2/')).toBe('chat/clans/1/channels/2');
		expect(mobileAppPathFor('/chat/clans/0/channels/2')).toBe('');
		expect(mobileAppPathFor('/chat/clans/1/channels/0')).toBe('');
		expect(mobileAppPathFor('/chat/direct/friends')).toBe('');
		expect(mobileAppPathFor('/chat/direct/message/3/3')).toBe('');
		expect(mobileAppPathFor('/chat/clans/1/member-safety')).toBe('');
		expect(buildMobileAppLink('', 'ios')).toBe('mezon.ai://');
		expect(buildMobileAppLink('', 'android')).toBe('intent://#Intent;scheme=mezon.ai;package=com.mezon.mobile;end');
		expect(buildMobileAppLink('/chat/direct/message/3/3', 'ios')).toBe('mezon.ai://chat/direct/message/3/3');
		expect(buildMobileAppLink('/chat/direct/message/3/3', 'android')).toBe(
			'intent://chat/direct/message/3/3#Intent;scheme=mezon.ai;package=com.mezon.mobile;end'
		);
		expect(buildMobileAppLink('invite/abc', 'android')).toBe('intent://invite/abc#Intent;scheme=mezon.ai;package=com.mezon.mobile;end');
		expect(buildMobileAppLink('meeting/xyz', 'ios')).toBe('mezon.ai://meeting/xyz');
	});

	it('builds Smart App Banner content with app-argument only for valid channel routes', () => {
		expect(smartBannerContentFor('/chat/clans/1/channels/2')).toBe('app-id=6502750046, app-argument=mezon.ai://chat/clans/1/channels/2');
		expect(smartBannerContentFor('/chat/clans/0/channels/2')).toBe('app-id=6502750046');
		expect(smartBannerContentFor('/mezon')).toBe('app-id=6502750046');
		expect(smartBannerContentFor('/login/callback')).toBe('app-id=6502750046');
		expect(smartBannerContentFor('/chat/apps-mobile/1/2')).toBe('app-id=6502750046');
		expect(smartBannerContentFor('/chat/direct/friends')).toBe('app-id=6502750046');
	});
});

describe('MobileOpenAppGate component', () => {
	let session: Map<string, string>;
	let windowListeners: Record<string, Array<(event?: { key: string }) => void>>;
	let docListeners: Record<string, Array<() => void>>;
	let visibilityState: 'visible' | 'hidden';
	let locationState: { href: string };
	let rootElement: {
		classes: Set<string>;
		classList: {
			add: (name: string) => void;
			remove: (name: string) => void;
			contains: (name: string) => boolean;
		};
	};
	let smartBannerMeta: { content: string; setAttribute: (name: string, value: string) => void };
	let renderer: TestRenderer | null;

	const setupBrowser = (userAgent: string, { isTopLevel = true }: { isTopLevel?: boolean } = {}) => {
		const self = {};
		Object.defineProperty(globalThis, 'navigator', {
			value: { userAgent, platform: /iPhone/.test(userAgent) ? 'iPhone' : 'Linux armv8l', maxTouchPoints: 5 },
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'window', {
			value: {
				self,
				top: isTopLevel ? self : {},
				location: locationState,
				addEventListener: (event: string, handler: (event?: { key: string }) => void) => {
					windowListeners[event] = [...(windowListeners[event] ?? []), handler];
				},
				removeEventListener: (event: string, handler: (event?: { key: string }) => void) => {
					windowListeners[event] = (windowListeners[event] ?? []).filter((item) => item !== handler);
				}
			},
			configurable: true,
			writable: true
		});
	};

	const render = () => {
		act(() => {
			renderer = create(<MobileOpenAppGate />);
		});
		return renderer as TestRenderer;
	};

	const press = (r: TestRenderer, testId: string) => {
		act(() => {
			(r.root.findByProps({ 'data-testid': testId }).props.onClick as () => void)();
		});
	};

	beforeEach(() => {
		jest.useFakeTimers();
		mockLocation = { pathname: '/chat/direct/friends', search: '' };
		session = new Map();
		windowListeners = {};
		docListeners = {};
		visibilityState = 'visible';
		locationState = { href: 'https://mezon.ai/chat/direct/friends' };
		const classes = new Set<string>();
		rootElement = {
			classes,
			classList: {
				add: (name: string) => classes.add(name),
				remove: (name: string) => classes.delete(name),
				contains: (name: string) => classes.has(name)
			}
		};
		smartBannerMeta = {
			content: 'app-id=6502750046',
			setAttribute(name: string, value: string) {
				if (name === 'content') this.content = value;
			}
		};
		renderer = null;
		Object.defineProperty(globalThis, 'sessionStorage', {
			value: {
				getItem: (key: string) => session.get(key) ?? null,
				setItem: (key: string, value: string) => session.set(key, value)
			},
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'document', {
			value: {
				body: {},
				documentElement: rootElement,
				get visibilityState() {
					return visibilityState;
				},
				querySelector: (selector: string) => (selector === 'meta[name="apple-itunes-app"]' ? smartBannerMeta : null),
				addEventListener: (event: string, handler: () => void) => {
					docListeners[event] = [...(docListeners[event] ?? []), handler];
				},
				removeEventListener: (event: string, handler: () => void) => {
					docListeners[event] = (docListeners[event] ?? []).filter((item) => item !== handler);
				}
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		if (renderer) {
			act(() => renderer?.unmount());
		}
		jest.useRealTimers();
	});

	it('renders nothing on desktop, WebViews, iframes and excluded routes', () => {
		setupBrowser(DESKTOP_CHROME);
		expect(render().toJSON()).toBeNull();
		act(() => renderer?.unmount());

		setupBrowser(ANDROID_WEBVIEW);
		expect(render().toJSON()).toBeNull();
		act(() => renderer?.unmount());

		setupBrowser(ANDROID_CHROME, { isTopLevel: false });
		expect(render().toJSON()).toBeNull();
		act(() => renderer?.unmount());

		setupBrowser(ANDROID_CHROME);
		mockLocation = { pathname: '/login/callback', search: '?code=1' };
		expect(render().toJSON()).toBeNull();
	});

	it('shows the modal first on iOS Safari, then only the fade gate after closing, and updates the Smart App Banner argument', () => {
		setupBrowser(IPHONE_SAFARI);
		mockLocation = { pathname: '/chat/clans/1/channels/2', search: '' };
		const r = render();

		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-modal' })).toHaveLength(1);
		expect(r.root.findAllByProps({ src: 'mezon-app-icon.png' })).toHaveLength(1);
		expect(smartBannerMeta.content).toBe('app-id=6502750046, app-argument=mezon.ai://chat/clans/1/channels/2');

		press(r, 'mobile-open-app-close');

		expect(session.get(MOBILE_OPEN_APP_DISMISSED_KEY)).toBe('1');
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-modal' })).toHaveLength(0);
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-gate' })).toHaveLength(1);
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-banner' })).toHaveLength(0);
		expect(rootElement.classList.contains(MOBILE_OPEN_APP_BANNER_ROOT_CLASS)).toBe(false);
	});

	it('closes the modal with Escape', () => {
		setupBrowser(ANDROID_CHROME);
		const r = render();
		act(() => {
			for (const handler of windowListeners['keydown'] ?? []) handler({ key: 'Escape' });
		});
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-modal' })).toHaveLength(0);
		expect(session.get(MOBILE_OPEN_APP_DISMISSED_KEY)).toBe('1');
	});

	it('shows the sticky banner and fade gate on Android after dismissal and falls back to Google Play when the app does not open', () => {
		session.set(MOBILE_OPEN_APP_DISMISSED_KEY, '1');
		setupBrowser(ANDROID_CHROME);
		mockLocation = { pathname: '/chat/direct/message/3/3', search: '' };
		const r = render();

		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-modal' })).toHaveLength(0);
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-banner' })).toHaveLength(1);
		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-gate' })).toHaveLength(1);
		expect(rootElement.classList.contains(MOBILE_OPEN_APP_BANNER_ROOT_CLASS)).toBe(true);

		press(r, 'mobile-open-app-gate-cta');
		expect(locationState.href).toBe('intent://#Intent;scheme=mezon.ai;package=com.mezon.mobile;end');

		act(() => {
			jest.advanceTimersByTime(MOBILE_LAUNCH_TIMEOUT_MS);
		});

		const gateCta = r.root.findByProps({ 'data-testid': 'mobile-open-app-gate-cta' });
		expect(gateCta.props.href).toBe(MOBILE_DOWNLOAD_URLS.android);
		const bannerCta = r.root.findByProps({ 'data-testid': 'mobile-open-app-banner-cta' });
		expect(bannerCta.props.href).toBe(MOBILE_DOWNLOAD_URLS.android);
		expect(windowListeners['pagehide']).toHaveLength(0);
		expect(docListeners['visibilitychange']).toHaveLength(0);

		visibilityState = 'hidden';
		act(() => {
			for (const handler of docListeners['visibilitychange'] ?? []) handler();
		});
		expect(r.root.findByProps({ 'data-testid': 'mobile-open-app-gate-cta' }).props.href).toBe(MOBILE_DOWNLOAD_URLS.android);

		act(() => renderer?.unmount());
		renderer = null;
		expect(rootElement.classList.contains(MOBILE_OPEN_APP_BANNER_ROOT_CLASS)).toBe(false);
	});

	it('keeps the open CTA when the page is hidden because the app launched', () => {
		setupBrowser(IPHONE_CHROME);
		const r = render();

		press(r, 'mobile-open-app-modal-cta');
		expect(locationState.href).toBe('mezon.ai://');

		visibilityState = 'hidden';
		act(() => {
			for (const handler of docListeners['visibilitychange'] ?? []) handler();
		});
		act(() => {
			jest.advanceTimersByTime(MOBILE_LAUNCH_TIMEOUT_MS);
		});

		const modalCta = r.root.findByProps({ 'data-testid': 'mobile-open-app-modal-cta' });
		expect(modalCta.props.href).toBeUndefined();
		expect(modalCta.props.disabled).toBe(false);
	});

	it('uses the App Store fallback on iOS when the app does not open', () => {
		session.set(MOBILE_OPEN_APP_DISMISSED_KEY, '1');
		setupBrowser(IPHONE_CHROME);
		const r = render();

		expect(r.root.findAllByProps({ 'data-testid': 'mobile-open-app-banner' })).toHaveLength(1);
		press(r, 'mobile-open-app-banner-cta');
		act(() => {
			jest.advanceTimersByTime(MOBILE_LAUNCH_TIMEOUT_MS);
		});
		expect(r.root.findByProps({ 'data-testid': 'mobile-open-app-banner-cta' }).props.href).toBe(MOBILE_DOWNLOAD_URLS.ios);
	});

	it('renders OpenChannelInAppButton on iOS Safari and in-app browsers without duplicating the sticky banner', () => {
		mockLocation = { pathname: '/chat/clans/1/channels/2', search: '' };
		setupBrowser(ANDROID_CHROME);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		expect((renderer as TestRenderer).toJSON()).toBeNull();
		act(() => renderer?.unmount());

		setupBrowser(IPHONE_CHROME);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		expect((renderer as TestRenderer).toJSON()).toBeNull();
		act(() => renderer?.unmount());

		setupBrowser(IPHONE_SAFARI);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		const iosSafari = renderer as TestRenderer;
		press(iosSafari, 'open-channel-in-app-cta');
		expect(locationState.href).toBe('mezon.ai://chat/clans/1/channels/2');
		act(() => {
			jest.advanceTimersByTime(MOBILE_LAUNCH_TIMEOUT_MS);
		});
		expect(iosSafari.root.findByProps({ 'data-testid': 'open-channel-in-app-cta' }).props.href).toBe(MOBILE_DOWNLOAD_URLS.ios);
		act(() => renderer?.unmount());

		setupBrowser(ANDROID_ZALO);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		const zalo = renderer as TestRenderer;
		press(zalo, 'open-channel-in-app-cta');
		expect(locationState.href).toBe('intent://chat/clans/1/channels/2#Intent;scheme=mezon.ai;package=com.mezon.mobile;end');
		act(() => {
			jest.advanceTimersByTime(MOBILE_LAUNCH_TIMEOUT_MS);
		});
		expect(zalo.root.findByProps({ 'data-testid': 'open-channel-in-app-cta' }).props.href).toBe(MOBILE_DOWNLOAD_URLS.android);
		act(() => renderer?.unmount());

		setupBrowser(ANDROID_FACEBOOK);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		expect((renderer as TestRenderer).root.findAllByProps({ 'data-testid': 'open-channel-in-app-cta' })).toHaveLength(1);
		act(() => renderer?.unmount());

		setupBrowser(IPHONE_WKWEBVIEW);
		act(() => {
			renderer = create(<OpenChannelInAppButton />);
		});
		const wk = renderer as TestRenderer;
		press(wk, 'open-channel-in-app-cta');
		expect(locationState.href).toBe('mezon.ai://chat/clans/1/channels/2');
	});
});
