/** @jest-environment jsdom */
import { afterAll, beforeAll, expect, it, jest } from '@jest/globals';
import type * as SiteShell from '@mezon/site-shell';
import { act, render, screen } from '@testing-library/react';
import type * as NodeUtil from 'node:util';
import { BrowserRouter } from 'react-router-dom';
import App from './app';
import Footer from './pages/dicoverpage/Footer';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});
jest.mock('@mezon/assets', () => ({ mezonAppIcon: 'app.png', mezonLogoOnDark: 'dark.svg', mezonLogoOnLight: 'light.svg' }), { virtual: true });
jest.mock('@mezon/translations', () => ({}), { virtual: true });
jest.mock('@mezon/utils', () => ({}), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons24: {} }), { virtual: true });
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
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('./context/DiscoverContext', () => ({ DiscoverProvider: ({ children }: React.PropsWithChildren) => children }));
jest.mock('./pages/dicoverpage/DiscoverPage', () => () => <h1>Discover clans</h1>);
jest.mock('./pages/dicoverpage/ClanDetailPage', () => () => <h1>Clan detail</h1>);
jest.mock('./constants/constants', () => ({
	MEZON_LOGO: { ON_DARK: 'dark.svg', ON_LIGHT: 'light.svg' }
}));

beforeAll(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterAll(() => {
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

it('renders /clans, /clans/:id, and /clans/clan/:id directly', async () => {
	const clansView = visit('/clans');
	expect(await screen.findByRole('heading', { name: 'Discover clans' })).toBeTruthy();
	expect(window.location.pathname).toBe('/clans');
	clansView.unmount();

	const shortDetail = visit('/clans/test-clan');
	expect(await screen.findByRole('heading', { name: 'Clan detail' })).toBeTruthy();
	expect(window.location.pathname).toBe('/clans/test-clan');
	shortDetail.unmount();

	const clanDetail = visit('/clans/clan/12345');
	expect(await screen.findByRole('heading', { name: 'Clan detail' })).toBeTruthy();
	expect(window.location.pathname).toBe('/clans/clan/12345');
	clanDetail.unmount();
});

it.each(['/', '/about', '/nonexistent', '/unknown/nested/path'])('redirects unknown path %s to /clans with replace', async (path) => {
	const historyLength = window.history.length;
	const { unmount } = visit(path);
	expect(await screen.findByRole('heading', { name: 'Discover clans' })).toBeTruthy();
	expect(window.location.pathname).toBe('/clans');
	expect(window.history.length).toBe(historyLength);
	unmount();
});

it('creates and updates canonical, og:url, and twitter:url in place across discover routes', async () => {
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

	const { unmount } = visit('/clans');
	await screen.findByRole('heading', { name: 'Discover clans' });
	assertHeadUrls('https://mezon.ai/clans');

	await act(async () => {
		window.history.pushState(null, '', '/clans/test-clan/');
		window.dispatchEvent(new PopStateEvent('popstate'));
	});
	assertHeadUrls('https://mezon.ai/clans/test-clan');

	unmount();
});

it('uses plain anchor links in discover footer for homepage routes', () => {
	render(<Footer />);
	for (const [label, href] of [
		['About', '/about'],
		['Brand', '/brand-center'],
		['Contact', '/contact-us'],
		['Privacy', '/privacy-policy'],
		['Terms', '/terms-of-service']
	]) {
		expect(screen.getByRole('link', { name: label }).getAttribute('href')).toBe(href);
	}
});
