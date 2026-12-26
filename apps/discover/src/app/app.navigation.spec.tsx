/** @jest-environment jsdom */
import { afterAll, beforeAll, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import App from './app';
import { TextChannelSection } from './pages/mezonpage/sections/TextChannelSection';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof import('node:util')>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});
jest.mock('@mezon/assets', () => ({}), { virtual: true });
jest.mock('@mezon/translations', () => ({}), { virtual: true });
jest.mock('@mezon/utils', () => ({ generateE2eId: (id: string) => id, getPlatform: () => 'web', Platform: {} }), { virtual: true });
jest.mock('@mezon/ui', () => ({ Button: 'button', Image: 'img', MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock('react-i18next', () => ({
	I18nextProvider: ({ children }: React.PropsWithChildren) => children,
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('./context/DiscoverContext', () => ({ DiscoverProvider: ({ children }: React.PropsWithChildren) => children }));
jest.mock('./components/TalkToUsWidget', () => () => null);
jest.mock('./pages/AppDirectory', () => () => null);
jest.mock('./pages/dicoverpage/ClanDetailPage', () => () => null);
jest.mock('./pages/mezonpage', () => () => <h1>Discover home</h1>);
jest.mock('./pages/mezonpage/footer', () => () => null);
jest.mock('./pages/mezonpage/components/ContactUs', () => ({ ContactUs: () => null }));
jest.mock('./hooks/useDesktopDownload', () => ({ useDesktopDownload: () => ({ downloadLinks: {} }) }));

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

it.each(['/mezon', '/nonexistent', '/unknown/nested/path'])('returns %s to the home page', (path) => {
	const historyLength = window.history.length;
	visit(path);
	expect(window.location.pathname).toBe('/');
	expect(window.history.length).toBe(historyLength);
	expect(screen.getByRole('heading', { name: 'Discover home' })).toBeTruthy();
});

it.each(['/about', '/aigeneration', '/contact-us', '/customize', '/organize'])('opens and closes the mobile menu on %s', (path) => {
	visit(path);
	const menu = screen.getByRole('button', { name: 'Menu' });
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
});

it.each(['/aigeneration', '/customize', '/organize'])('links to the configured chat app from Get Started on %s', (path) => {
	visit(path);
	expect(screen.getByRole('link', { name: 'Get Started' }).getAttribute('href')).toBe(`${chatOrigin}/mezon`);
});

it('renders the text channel descriptions as sibling paragraphs', () => {
	render(
		<BrowserRouter>
			<TextChannelSection />
		</BrowserRouter>
	);
	const first = screen.getByText('sections.textChannel.description');
	const second = screen.getByText('sections.textChannel.description2');
	expect(first.tagName).toBe('P');
	expect(second.tagName).toBe('P');
	expect(first.nextElementSibling).toBe(second);
});

it('creates and updates canonical, og:url, and twitter:url in place across SPA routes', () => {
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

	act(() => {
		window.history.pushState(null, '', '/clans/test-clan');
		window.dispatchEvent(new PopStateEvent('popstate'));
	});
	assertHeadUrls('https://mezon.ai/clans/test-clan');

	act(() => {
		window.history.pushState(null, '', '/about/');
		window.dispatchEvent(new PopStateEvent('popstate'));
	});
	assertHeadUrls('https://mezon.ai/about');

	unmount();
});
