/** @jest-environment jsdom */
import { afterAll, beforeAll, expect, it, jest } from '@jest/globals';
import type * as SiteShell from '@mezon/site-shell';
import { render, screen } from '@testing-library/react';
import type * as NodeUtil from 'node:util';
import { BrowserRouter } from 'react-router-dom';
import App from './app';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});
jest.mock('@mezon/assets', () => ({ appDirectoryBanner: 'banner.svg', mezonLogoOnDark: 'logo.svg', mezonMarkOnDark: 'mark.svg' }), {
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
	useTranslation: () => ({
		t: (key: string) => key
	})
}));
jest.mock('./pages/mezonpage', () => () => <h1>Homepage home</h1>);
jest.mock('./pages/privacymezon', () => () => (
	<div>
		<h1>Privacy Policy</h1>
		<section id="cookies">Cookies section</section>
	</div>
));

let scrollToSpy: jest.SpiedFunction<typeof window.scrollTo>;
let scrollIntoViewSpy: jest.Mock;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeAll(() => {
	scrollToSpy = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
	scrollIntoViewSpy = jest.fn();
	HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy as unknown as typeof HTMLElement.prototype.scrollIntoView;
});

afterAll(() => {
	HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
	jest.restoreAllMocks();
});

it('scrolls to #cookies after the lazy privacy policy page mounts and again when fonts finish loading', async () => {
	scrollToSpy.mockClear();
	scrollIntoViewSpy.mockClear();
	let resolveFonts!: () => void;
	const fontsReady = new Promise<void>((resolve) => {
		resolveFonts = resolve;
	});
	const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
	Object.defineProperty(document, 'fonts', {
		configurable: true,
		value: { ready: fontsReady }
	});
	window.history.replaceState(null, '', '/privacy-policy#cookies');

	const { unmount } = render(
		<BrowserRouter>
			<App />
		</BrowserRouter>
	);

	expect(scrollIntoViewSpy).not.toHaveBeenCalled();
	expect(scrollToSpy).not.toHaveBeenCalled();

	const cookiesSection = await screen.findByText('Cookies section');
	expect(cookiesSection.id).toBe('cookies');
	expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
	expect(scrollIntoViewSpy.mock.instances[0]).toBe(cookiesSection);

	resolveFonts();
	await fontsReady;
	await Promise.resolve();
	expect(scrollIntoViewSpy).toHaveBeenCalledTimes(2);
	expect(scrollIntoViewSpy.mock.instances[1]).toBe(cookiesSection);
	expect(scrollToSpy).not.toHaveBeenCalled();

	unmount();
	if (originalFonts) {
		Object.defineProperty(document, 'fonts', originalFonts);
	} else {
		Reflect.deleteProperty(document, 'fonts');
	}
});

it('does not jump back to #cookies when fonts finish loading after the user has scrolled', async () => {
	scrollToSpy.mockClear();
	scrollIntoViewSpy.mockClear();
	let resolveFonts!: () => void;
	const fontsReady = new Promise<void>((resolve) => {
		resolveFonts = resolve;
	});
	const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
	const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
	Object.defineProperty(document, 'fonts', {
		configurable: true,
		value: { ready: fontsReady }
	});
	Object.defineProperty(window, 'scrollY', {
		configurable: true,
		value: 1500
	});
	window.history.replaceState(null, '', '/privacy-policy#cookies');

	const { unmount } = render(
		<BrowserRouter>
			<App />
		</BrowserRouter>
	);

	const cookiesSection = await screen.findByText('Cookies section');
	expect(cookiesSection.id).toBe('cookies');
	expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);

	Object.defineProperty(window, 'scrollY', {
		configurable: true,
		value: 2100
	});

	resolveFonts();
	await fontsReady;
	await Promise.resolve();
	expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
	expect(scrollToSpy).not.toHaveBeenCalled();

	unmount();
	if (originalFonts) {
		Object.defineProperty(document, 'fonts', originalFonts);
	} else {
		Reflect.deleteProperty(document, 'fonts');
	}
	if (originalScrollY) {
		Object.defineProperty(window, 'scrollY', originalScrollY);
	} else {
		Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
	}
});
