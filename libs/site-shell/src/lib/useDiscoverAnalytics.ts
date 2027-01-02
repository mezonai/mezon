import { useEffect } from 'react';
import {
	COOKIE_CONSENT_EVENT,
	GA_MEASUREMENT_ID,
	GTAG_SCRIPT_SRC,
	clearAnalyticsCookiesAndStorage,
	readCookieConsent,
	type CookieConsent
} from './cookieConsent';

const GA_DISABLE_KEY = `ga-disable-${GA_MEASUREMENT_ID}` as const;

type GtagWindow = Window & {
	dataLayer?: unknown[];
	gtag?: (...args: unknown[]) => void;
	[GA_DISABLE_KEY]?: boolean;
};

export function applyAnalyticsConsent(consent: CookieConsent | null): void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;
	const win = window as GtagWindow;

	if (!consent || !consent.statistics) {
		win[GA_DISABLE_KEY] = true;
		document.querySelectorAll(`script[src="${GTAG_SCRIPT_SRC}"]`).forEach((node) => node.remove());
		delete win.gtag;
		if (consent !== null) {
			clearAnalyticsCookiesAndStorage();
		}
		return;
	}

	win[GA_DISABLE_KEY] = false;
	const existingScript = document.querySelector(`script[src="${GTAG_SCRIPT_SRC}"]`);
	if (typeof win.gtag === 'function' && existingScript) return;

	if (typeof win.gtag !== 'function') {
		win.dataLayer = win.dataLayer || [];
		win.gtag = function gtag() {
			// eslint-disable-next-line prefer-rest-params
			win.dataLayer?.push(arguments);
		};
		if (!consent.marketing) {
			win.gtag('consent', 'default', {
				ad_storage: 'denied',
				ad_user_data: 'denied',
				ad_personalization: 'denied'
			});
		}
		win.gtag('js', new Date());
		win.gtag('config', GA_MEASUREMENT_ID);
	}

	if (!existingScript) {
		const externalScript = document.createElement('script');
		externalScript.async = true;
		externalScript.src = GTAG_SCRIPT_SRC;
		document.head.appendChild(externalScript);
	}
}

export function useDiscoverAnalytics(): void {
	useEffect(() => {
		if (typeof window === 'undefined') return;
		applyAnalyticsConsent(readCookieConsent());

		const handleConsentChange = (event: Event) => {
			const detail = (event as CustomEvent<CookieConsent>).detail;
			applyAnalyticsConsent(detail ?? readCookieConsent());
		};

		window.addEventListener(COOKIE_CONSENT_EVENT, handleConsentChange);
		return () => {
			window.removeEventListener(COOKIE_CONSENT_EVENT, handleConsentChange);
		};
	}, []);
}
