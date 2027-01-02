/** @jest-environment jsdom */
import { afterAll, beforeAll, expect, it, jest } from '@jest/globals';
import type * as SiteShell from '@mezon/site-shell';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type * as NodeUtil from 'node:util';
import { BrowserRouter } from 'react-router-dom';
import App, { externalRedirect } from './app';
import { BOTS_APPS_URL } from './pages/mezonpage/icons';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});
jest.mock('@mezon/assets', () => ({ mezonLogoOnDark: 'logo-dark.svg', mezonLogoOnLight: 'logo-light.svg', mezonMarkOnDark: 'mark.svg' }), {
	virtual: true
});
jest.mock('@mezon/translations', () => ({}), { virtual: true });
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { scroll: 'scroll', resize: 'resize' } }), { virtual: true });
jest.mock('@mezon/utils', () => ({ generateE2eId: (id: string) => id, getPlatform: () => 'web', Platform: {} }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		Button: 'button',
		Icons: { Apple: () => null, Linux: () => null, Windows: () => null },
		Image: 'img',
		MezonIcon: () => null,
		MzIcons16: {},
		MzIcons20: {}
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/site-shell',
	() => {
		const actual = jest.requireActual<typeof SiteShell>('../../../../libs/site-shell/src/index');
		return {
			...actual,
			TalkToUsWidget: () => null,
			useDiscoverAnalytics: jest.fn()
		};
	},
	{ virtual: true }
);
jest.mock('react-i18next', () => ({
	I18nextProvider: ({ children }: React.PropsWithChildren) => children,
	useTranslation: (ns?: string) => ({
		t: (key: string, opts?: { returnObjects?: boolean }) => {
			if (opts?.returnObjects) return [];
			return ns && ns !== 'homepage' ? `${ns}:${key}` : key;
		}
	})
}));
jest.mock('./pages/mezonpage', () => () => <h1>Homepage home</h1>);
jest.mock('./pages/mezonpage/footer', () => () => null);
jest.mock('./pages/mezonpage/components/ContactUs', () => ({ ContactUs: () => null }));
jest.mock('./hooks/useDesktopDownload', () => ({ useDesktopDownload: () => ({ downloadUrl: '', onDownloadClick: jest.fn(), downloadLinks: {} }) }));

const chatOrigin = 'https://chat.example.test';
const previousChatOrigin = process.env.NX_CHAT_APP_REDIRECT_URI;
beforeAll(() => {
	process.env.NX_CHAT_APP_REDIRECT_URI = chatOrigin;
	Object.assign(globalThis, { IntersectionObserver: jest.fn(() => ({ observe: jest.fn(), disconnect: jest.fn() })) });
	jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterAll(() => {
	if (previousChatOrigin === undefined) delete process.env.NX_CHAT_APP_REDIRECT_URI;
	else process.env.NX_CHAT_APP_REDIRECT_URI = previousChatOrigin;
	jest.restoreAllMocks();
});

function visit(path: string) {
	window.history.replaceState(null, '', path);
	return render(
		<BrowserRouter>
			<App />
		</BrowserRouter>
	);
}

it.each([
	['/', /Homepage home/],
	['/about', /What is/],
	['/contact-us', /Contact Mezon/],
	['/terms-of-service', /Mezon Terms of Service/],
	['/privacy-policy', /Privacy Policy/],
	['/integrations', /integrationspage:sections\.section1\.title/],
	['/clanworld', /clandetail:features\.0\.title/],
	['/organize', /Keep your workspace/],
	['/customize', /Make Mezon truly/],
	['/aigeneration', /Supercharge with/],
	['/aiagent', /aiagent:sections\.section1\.title/],
	['/fastmessage', /textchannel:sections\.section1\.title/],
	['/mezondong', /mezondong:sections\.section1\.title/],
	['/mobile-download', /common:mobileDownload\.title/],
	['/brand-center', /Mezon Brand Center/]
])('renders %s directly', async (path, expectedText) => {
	const { unmount } = visit(path);
	expect((await screen.findAllByText(expectedText)).length).toBeGreaterThan(0);
	expect(window.location.pathname).toBe(path);
	unmount();
});

it.each(['/apps', '/apps/', '/APPS', '/Apps/'])('replaces %s with the Bots/Apps directory without rendering sample content', (path) => {
	const replaceSpy = jest.spyOn(externalRedirect, 'replace').mockImplementation(() => undefined);
	const { container, unmount } = visit(path);
	expect(replaceSpy).toHaveBeenCalledTimes(1);
	expect(replaceSpy).toHaveBeenCalledWith(BOTS_APPS_URL);
	expect(container.textContent).toBe('');
	unmount();
	replaceSpy.mockRestore();
});

it.each([
	['/terms', '/terms-of-service', /Mezon Terms of Service/],
	['/privacy', '/privacy-policy', /Privacy Policy/]
])('redirects %s to %s with replace', async (fromPath, targetPath, expectedText) => {
	const historyLength = window.history.length;
	const { unmount } = visit(fromPath);
	expect((await screen.findAllByText(expectedText)).length).toBeGreaterThan(0);
	expect(window.location.pathname).toBe(targetPath);
	expect(window.history.length).toBe(historyLength);
	unmount();
});

it.each(['/mezon', '/appsx', '/nonexistent', '/unknown/nested/path'])('returns %s to the home page', (path) => {
	const replaceSpy = jest.spyOn(externalRedirect, 'replace').mockImplementation(() => undefined);
	const historyLength = window.history.length;
	const { unmount } = visit(path);
	expect(window.location.pathname).toBe('/');
	expect(window.history.length).toBe(historyLength);
	expect(replaceSpy).not.toHaveBeenCalled();
	expect(screen.getByRole('heading', { name: 'Homepage home' })).toBeTruthy();
	unmount();
	replaceSpy.mockRestore();
});

it('omits /apps from the chat sitemap', () => {
	const sitemap = readFileSync(resolve(__dirname, '../../../chat/src/sitemap.xml'), 'utf8');
	expect(sitemap).not.toContain('<loc>https://mezon.ai/apps</loc>');
});

it.each(['/about', '/aigeneration', '/contact-us', '/customize', '/organize'])('opens and closes the mobile menu on %s', async (path) => {
	const { unmount } = visit(path);
	const menu = await screen.findByRole('button', { name: 'Menu' });
	expect(menu.getAttribute('aria-expanded')).toBe('false');
	fireEvent.click(menu);
	expect(menu.getAttribute('aria-expanded')).toBe('true');
	const navigation = () => screen.getByRole('navigation', { name: 'Menu' });
	expect(within(navigation()).getByRole('link', { name: 'header.home' }).getAttribute('href')).toBe('/');
	fireEvent.click(menu);
	expect(menu.getAttribute('aria-expanded')).toBe('false');
	expect(screen.queryByRole('navigation', { name: 'Menu' })).toBeNull();

	fireEvent.click(menu);
	fireEvent.click(within(navigation()).getByRole('link', { name: 'header.home' }));
	expect(window.location.pathname).toBe('/');
	unmount();
});

it.each(['/aigeneration', '/customize', '/organize'])('links to the configured chat app from Get Started on %s', async (path) => {
	const { unmount } = visit(path);
	expect((await screen.findByRole('link', { name: 'Get Started' })).getAttribute('href')).toBe(`${chatOrigin}/mezon`);
	unmount();
});

it('creates and updates canonical, og:url, and twitter:url in place across homepage routes', async () => {
	document.head.querySelectorAll('link[rel="canonical"], meta[property="og:url"], meta[name="twitter:url"]').forEach((el) => el.remove());

	const assertHeadUrls = (expected: string) => {
		const canonicals = document.head.querySelectorAll('link[rel="canonical"]');
		const ogUrls = document.head.querySelectorAll('meta[property="og:url"]');
		const twitterUrls = document.head.querySelectorAll('meta[name="twitter:url"]');
		expect(canonicals).toHaveLength(1);
		expect(ogUrls).toHaveLength(1);
		expect(twitterUrls).toHaveLength(1);
		expect(canonicals[0].getAttribute('href')).toBe(expected);
		expect(ogUrls[0].getAttribute('content')).toBe(expected);
		expect(twitterUrls[0].getAttribute('content')).toBe(expected);
	};

	const { unmount } = visit('/');
	assertHeadUrls('https://mezon.ai/');

	await act(async () => {
		window.history.pushState(null, '', '/about/');
		window.dispatchEvent(new PopStateEvent('popstate'));
	});
	assertHeadUrls('https://mezon.ai/about');

	await act(async () => {
		window.history.pushState(null, '', '/privacy-policy');
		window.dispatchEvent(new PopStateEvent('popstate'));
	});
	assertHeadUrls('https://mezon.ai/privacy-policy');

	unmount();
});
