/** @jest-environment jsdom */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type * as NodeUtil from 'node:util';
import { BrowserRouter } from 'react-router-dom';
import CustomCookieConsent from './CustomCookieConsent';
import { isClanDetailPathname } from './clanDetailRoute';
import {
	COOKIE_CONSENT_NAME,
	GA_MEASUREMENT_ID,
	GTAG_SCRIPT_SRC,
	clearAnalyticsCookiesAndStorage,
	parseCookieConsent,
	readCookieConsent,
	saveCookieConsent
} from './cookieConsent';
import { applyAnalyticsConsent, useDiscoverAnalytics } from './useDiscoverAnalytics';

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<typeof NodeUtil>('node:util');
	Object.assign(globalThis, { TextEncoder });
	return jest.requireActual('react-router-dom');
});

type GtagWin = Window & {
	dataLayer?: unknown[];
	gtag?: (...args: unknown[]) => void;
	[key: string]: unknown;
};

function clearAllCookies() {
	for (const part of document.cookie.split(';')) {
		const name = part.trim().split('=')[0];
		if (name) {
			document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
		}
	}
}

function getGtagScripts() {
	return document.head.querySelectorAll(`script[src="${GTAG_SCRIPT_SRC}"]`);
}

function AnalyticsHarness() {
	useDiscoverAnalytics();
	return null;
}

describe('cookie consent and analytics gating', () => {
	beforeEach(() => {
		clearAllCookies();
		window.localStorage.clear();
		document.head.innerHTML = '';
		const win = window as GtagWin;
		delete win.gtag;
		delete win.dataLayer;
		delete win[`ga-disable-${GA_MEASUREMENT_ID}`];
	});

	it('parses all valid and damaged cookie values', () => {
		expect(parseCookieConsent(undefined)).toBeNull();
		expect(parseCookieConsent(null)).toBeNull();
		expect(parseCookieConsent('')).toBeNull();
		expect(parseCookieConsent('accepted')).toEqual({ statistics: true, marketing: true });
		expect(parseCookieConsent('rejected')).toEqual({ statistics: false, marketing: false });
		expect(parseCookieConsent(encodeURIComponent(JSON.stringify({ statistics: true, marketing: false })))).toEqual({
			statistics: true,
			marketing: false
		});
		expect(parseCookieConsent(encodeURIComponent(JSON.stringify({ statistics: false, marketing: true })))).toEqual({
			statistics: false,
			marketing: true
		});
		expect(parseCookieConsent(encodeURIComponent(JSON.stringify({ statistics: true, marketing: true })))).toEqual({
			statistics: true,
			marketing: true
		});
		expect(parseCookieConsent('not-json')).toBeNull();
		expect(parseCookieConsent('%E0%A4%A')).toBeNull();
		expect(parseCookieConsent(encodeURIComponent('{"statistics":"yes","marketing":true}'))).toBeNull();
		expect(parseCookieConsent(encodeURIComponent('{}'))).toBeNull();
		expect(parseCookieConsent(encodeURIComponent('[]'))).toBeNull();
	});

	it('does not load gtag before a choice, on rejected, on marketing-only, or on damaged cookies', () => {
		const win = window as GtagWin;

		for (const raw of [
			'',
			'rejected',
			encodeURIComponent(JSON.stringify({ statistics: false, marketing: true })),
			'not-json',
			'%E0%A4%A',
			encodeURIComponent('{"statistics":"yes","marketing":true}'),
			encodeURIComponent('{}')
		]) {
			clearAllCookies();
			document.head.innerHTML = '';
			delete win.gtag;
			delete win.dataLayer;
			if (raw) {
				document.cookie = `${COOKIE_CONSENT_NAME}=${raw}; path=/`;
			}
			const view = render(<AnalyticsHarness />);
			expect(getGtagScripts()).toHaveLength(0);
			expect(win.gtag).toBeUndefined();
			expect(win[`ga-disable-${GA_MEASUREMENT_ID}`]).toBe(true);
			view.unmount();
		}
	});

	it('loads gtag without ad denial when accepted or both switches are on', () => {
		const win = window as GtagWin;
		for (const raw of ['accepted', encodeURIComponent(JSON.stringify({ statistics: true, marketing: true }))]) {
			clearAllCookies();
			document.head.innerHTML = '';
			delete win.gtag;
			delete win.dataLayer;
			document.cookie = `${COOKIE_CONSENT_NAME}=${raw}; path=/`;
			const view = render(<AnalyticsHarness />);
			expect(getGtagScripts()).toHaveLength(1);
			expect(typeof win.gtag).toBe('function');
			expect(win[`ga-disable-${GA_MEASUREMENT_ID}`]).toBe(false);
			const calls = (win.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
			expect(calls.some((call) => call[0] === 'consent')).toBe(false);
			expect(calls.some((call) => call[0] === 'config' && call[1] === GA_MEASUREMENT_ID)).toBe(true);
			view.unmount();
		}
	});

	it('denies ad consent before config when statistics is on and marketing is off', () => {
		const win = window as GtagWin;
		document.cookie = `${COOKIE_CONSENT_NAME}=${encodeURIComponent(JSON.stringify({ statistics: true, marketing: false }))}; path=/`;
		const view = render(<AnalyticsHarness />);
		expect(getGtagScripts()).toHaveLength(1);
		const calls = (win.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
		const consentIdx = calls.findIndex((call) => call[0] === 'consent' && call[1] === 'default');
		const configIdx = calls.findIndex((call) => call[0] === 'config' && call[1] === GA_MEASUREMENT_ID);
		expect(consentIdx).toBeGreaterThanOrEqual(0);
		expect(configIdx).toBeGreaterThan(consentIdx);
		expect(calls[consentIdx][2]).toEqual({
			ad_storage: 'denied',
			ad_user_data: 'denied',
			ad_personalization: 'denied'
		});
		view.unmount();
	});

	it('injects only one gtag script across multiple mounts and mezonpage has no second loader', () => {
		saveCookieConsent('accepted');
		const first = render(<AnalyticsHarness />);
		const second = render(<AnalyticsHarness />);
		expect(getGtagScripts()).toHaveLength(1);
		first.unmount();
		second.unmount();

		const mezonPageSrc = readFileSync(resolve(__dirname, '../../../../apps/homepage/src/app/pages/mezonpage/index.tsx'), 'utf8');
		expect(mezonPageSrc.includes('googletagmanager')).toBe(false);
	});

	it('activates gtag immediately on Accept all without reload and clears state on Reject all', () => {
		const win = window as GtagWin;
		const view = render(
			<BrowserRouter>
				<AnalyticsHarness />
				<CustomCookieConsent />
			</BrowserRouter>
		);
		expect(screen.getByTestId('cookie-consent-box')).toBeTruthy();
		expect(getGtagScripts()).toHaveLength(0);

		fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
		expect(screen.queryByTestId('cookie-consent-box')).toBeNull();
		expect(readCookieConsent()).toEqual({ statistics: true, marketing: true });
		expect(getGtagScripts()).toHaveLength(1);
		expect(typeof win.gtag).toBe('function');

		document.cookie = '_ga=GA1.1.123; path=/';
		document.cookie = '_ga_9SD8R7Z8TJ=GS1.1.456; path=/';
		document.cookie = '_gcl_au=1.1.789; path=/';
		window.localStorage.setItem('_gcl_ls', '{"schema":"gcl"}');

		saveCookieConsent('rejected');
		expect(getGtagScripts()).toHaveLength(0);
		expect(win.gtag).toBeUndefined();
		expect(win[`ga-disable-${GA_MEASUREMENT_ID}`]).toBe(true);
		expect(document.cookie).not.toContain('_ga=');
		expect(document.cookie).not.toContain('_ga_9SD8R7Z8TJ=');
		expect(document.cookie).not.toContain('_gcl_au=');
		expect(window.localStorage.getItem('_gcl_ls')).toBeNull();
		view.unmount();
	});

	it('honors switches in Save settings for statistics-only and marketing-only choices', () => {
		const win = window as GtagWin;
		const view = render(
			<BrowserRouter>
				<AnalyticsHarness />
				<CustomCookieConsent />
			</BrowserRouter>
		);

		fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
		fireEvent.click(screen.getByRole('checkbox', { name: 'Statistics' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
		expect(readCookieConsent()).toEqual({ statistics: true, marketing: false });
		expect(getGtagScripts()).toHaveLength(1);
		const calls = (win.dataLayer || []).map((entry) => Array.from(entry as ArrayLike<unknown>));
		expect(calls[0][0]).toBe('consent');
		expect(calls[0][2]).toEqual({
			ad_storage: 'denied',
			ad_user_data: 'denied',
			ad_personalization: 'denied'
		});
		view.unmount();

		clearAllCookies();
		document.head.innerHTML = '';
		delete win.gtag;
		delete win.dataLayer;

		const second = render(
			<BrowserRouter>
				<AnalyticsHarness />
				<CustomCookieConsent />
			</BrowserRouter>
		);
		fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
		fireEvent.click(screen.getByRole('checkbox', { name: 'Marketing/Tracking' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
		expect(readCookieConsent()).toEqual({ statistics: false, marketing: true });
		expect(getGtagScripts()).toHaveLength(0);
		expect(win.gtag).toBeUndefined();
		second.unmount();
	});

	it('expires analytics cookies across host-only and dot-prefixed parent domains on reject', () => {
		const cookieSetter = jest.spyOn(document, 'cookie', 'set');
		const originalLocation = window.location;
		Object.defineProperty(window, 'location', {
			configurable: true,
			value: { ...originalLocation, hostname: 'www.mezon.ai' }
		});
		document.cookie = '_ga=GA1.1.1; path=/';
		document.cookie = '_gcl_au=1.1.2; path=/';
		window.localStorage.setItem('_gcl_ls', 'value');

		cookieSetter.mockClear();
		clearAnalyticsCookiesAndStorage();
		const writes = cookieSetter.mock.calls.map(([val]) => val);
		expect(writes.some((v) => v.includes('_ga=;') && v.includes('domain=.mezon.ai'))).toBe(true);
		expect(writes.some((v) => v.includes('_ga=;') && v.includes('domain=mezon.ai'))).toBe(true);
		expect(writes.some((v) => v.includes('_gcl_au=;') && v.includes('domain=.mezon.ai'))).toBe(true);
		expect(window.localStorage.getItem('_gcl_ls')).toBeNull();

		Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
		cookieSetter.mockRestore();
	});

	it('shows the banner again on damaged cookie and renders native anchor when useNativePolicyLink is set', () => {
		document.cookie = `${COOKIE_CONSENT_NAME}=corrupted; path=/`;
		const view = render(
			<BrowserRouter>
				<CustomCookieConsent useNativePolicyLink />
			</BrowserRouter>
		);
		expect(screen.getByTestId('cookie-consent-box')).toBeTruthy();
		const link = screen.getByRole('link', { name: 'Cookie Policy' });
		expect(link.getAttribute('href')).toBe('/privacy-policy#cookies');
		view.unmount();

		applyAnalyticsConsent(null);
		expect(getGtagScripts()).toHaveLength(0);
	});

	it('marks clan detail routes on the cookie box without relying on data-offset or static positioning', () => {
		expect(isClanDetailPathname('/clans/12345')).toBe(true);
		expect(isClanDetailPathname('/clans/my-clan/extra')).toBe(true);
		expect(isClanDetailPathname('/clans')).toBe(false);
		expect(isClanDetailPathname('/clans/')).toBe(false);
		expect(isClanDetailPathname('/')).toBe(false);

		for (const [pathname, expected] of [
			['/clans/12345', 'clan-detail'],
			['/clans/my-clan/extra', 'clan-detail'],
			['/clans/', null],
			['/', null]
		] as const) {
			window.history.replaceState(null, '', pathname);
			const view = render(
				<BrowserRouter>
					<CustomCookieConsent />
				</BrowserRouter>
			);
			expect(screen.getByTestId('cookie-consent-box').getAttribute('data-page')).toBe(expected);
			view.unmount();
		}
		window.history.replaceState(null, '', '/');

		const css = readFileSync(resolve(__dirname, './CustomCookieConsent/cookieConsent.css'), 'utf8');
		expect(css).not.toContain('data-offset');
		expect(css).not.toContain('position: static');
	});

	it.each([false, true])(
		'closes Settings and preserves toggle switches when Cookie Policy is clicked (useNativePolicyLink=%s)',
		(useNativePolicyLink) => {
			window.history.replaceState(null, '', '/');
			const view = render(
				<BrowserRouter>
					<CustomCookieConsent useNativePolicyLink={useNativePolicyLink} />
				</BrowserRouter>
			);

			fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
			const marketing = screen.getByRole('checkbox', { name: 'Marketing/Tracking' }) as HTMLInputElement;
			const statistics = screen.getByRole('checkbox', { name: 'Statistics' }) as HTMLInputElement;
			fireEvent.click(marketing);
			fireEvent.click(statistics);
			expect(marketing.checked).toBe(true);
			expect(statistics.checked).toBe(true);

			const policyLink = screen.getAllByRole('link', { name: 'Cookie Policy' })[0];
			if (useNativePolicyLink) {
				policyLink.addEventListener('click', (event) => event.preventDefault());
			}
			fireEvent.click(policyLink);

			expect(screen.queryByText('Cookies settings')).toBeNull();
			expect(screen.getByRole('button', { name: 'Accept all' })).toBeTruthy();
			expect(readCookieConsent()).toBeNull();

			fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
			expect((screen.getByRole('checkbox', { name: 'Marketing/Tracking' }) as HTMLInputElement).checked).toBe(true);
			expect((screen.getByRole('checkbox', { name: 'Statistics' }) as HTMLInputElement).checked).toBe(true);
			view.unmount();
		}
	);

	it('guards low-viewport max-height rules against collapsing the cookie box', () => {
		const css = readFileSync(resolve(__dirname, './CustomCookieConsent/cookieConsent.css'), 'utf8');
		expect(css).toMatch(
			/@media \(max-width: 767px\) and \(min-height: 540px\) and \(max-height: 600px\)\s*\{[^}]*calc\(var\(--mz-cookie-vh\) - 402px\)/
		);
		expect(css).toMatch(
			/@media \(min-width: 1024px\) and \(max-height: 449px\)\s*\{[\s\S]*right:\s*292px;[\s\S]*max-height:\s*calc\(var\(--mz-cookie-vh\) - 112px\)/
		);
	});

	it('uses 100dvh with 100vh fallback and applies compact layout at max-height 422px', () => {
		const css = readFileSync(resolve(__dirname, './CustomCookieConsent/cookieConsent.css'), 'utf8');
		expect(css).toContain('--mz-cookie-vh: 100vh;');
		expect(css).toMatch(/@supports \(height:\s*100dvh\)\s*\{[^}]*--mz-cookie-vh:\s*100dvh;/);
		const maxHeightDecls = css.match(/^\s*max-height:[^;]+;/gm) || [];
		expect(maxHeightDecls.length).toBeGreaterThanOrEqual(8);
		for (const decl of maxHeightDecls) {
			expect(decl).toContain('var(--mz-cookie-vh)');
			expect(decl).not.toMatch(/\b(100|50)vh\b/);
		}
		expect(css).toMatch(/@media \(min-width: 640px\) and \(max-width: 1023px\)[\s\S]*?calc\(var\(--mz-cookie-vh\) - 236px\)/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*padding:\s*10px 10px 0;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*font-size:\s*12px;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*line-height:\s*16px;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*gap:\s*6px;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*font-size:\s*13px;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*padding:\s*2px 10px 10px;/);
		expect(css).toMatch(/@media \(max-height: 422px\)[\s\S]*padding:\s*6px 12px;/);
	});

	it('hides the cookie box while the contact modal is open and defines scroll-padding-bottom', () => {
		const css = readFileSync(resolve(__dirname, './CustomCookieConsent/cookieConsent.css'), 'utf8');
		expect(css).toContain("body:has([data-testid='contact-us-modal']) .mz-hp-cookie-box");
		expect(css).toContain('scroll-padding-bottom: 60px;');
		expect(css).toMatch(/@media \(min-width: 640px\)\s*\{[^}]*scroll-padding-bottom:\s*84px;/);
	});

	it('keeps button rows sticky with white background and matching bottom padding in small and settings views', () => {
		const view = render(
			<BrowserRouter>
				<CustomCookieConsent />
			</BrowserRouter>
		);
		const box = screen.getByTestId('cookie-consent-box');
		expect(box.className).toContain('pb-0');
		expect(box.className).toContain('sm:pb-0');

		const smallRow = screen.getByRole('button', { name: 'Accept all' }).parentElement as HTMLElement;
		for (const cls of ['sticky', 'bottom-0', 'bg-[#FFFFFF]', 'pb-2.5', 'sm:pb-6']) {
			expect(smallRow.className.split(/\s+/)).toContain(cls);
		}

		fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
		const settingsRow = screen.getByRole('button', { name: 'Save settings' }).parentElement as HTMLElement;
		for (const cls of ['sticky', 'bottom-0', 'bg-[#FFFFFF]', 'pb-2.5', 'sm:pb-6']) {
			expect(settingsRow.className.split(/\s+/)).toContain(cls);
		}
		view.unmount();
	});
});
