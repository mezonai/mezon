export const COOKIE_CONSENT_NAME = 'mezon_cookie_consent';
export const COOKIE_CONSENT_EVENT = 'mezon-cookie-consent-change';
export const GA_MEASUREMENT_ID = 'G-9SD8R7Z8TJ';
export const GTAG_SCRIPT_SRC = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;

export type CookieConsent = {
	statistics: boolean;
	marketing: boolean;
};

export function parseCookieConsent(raw: string | null | undefined): CookieConsent | null {
	if (typeof raw !== 'string') return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(raw.trim());
	} catch {
		return null;
	}
	if (decoded === 'accepted') {
		return { statistics: true, marketing: true };
	}
	if (decoded === 'rejected') {
		return { statistics: false, marketing: false };
	}
	try {
		const parsed: unknown = JSON.parse(decoded);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
		const candidate = parsed as Record<string, unknown>;
		if (typeof candidate.statistics !== 'boolean' || typeof candidate.marketing !== 'boolean') return null;
		return { statistics: candidate.statistics, marketing: candidate.marketing };
	} catch {
		return null;
	}
}

export function readCookieConsent(): CookieConsent | null {
	if (typeof document === 'undefined') return null;
	const prefix = `${COOKIE_CONSENT_NAME}=`;
	const entry = document.cookie
		.split(';')
		.map((part) => part.trim())
		.find((part) => part.startsWith(prefix));
	if (!entry) return null;
	return parseCookieConsent(entry.slice(prefix.length));
}

function getExpiryDomains(): string[] {
	const domains: string[] = [''];
	if (typeof window === 'undefined') return domains;
	const hostname = window.location.hostname;
	if (!hostname || hostname === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
		return domains;
	}
	const parts = hostname.split('.');
	for (let i = 0; i <= parts.length - 2; i++) {
		const suffix = parts.slice(i).join('.');
		domains.push(suffix, `.${suffix}`);
	}
	return domains;
}

export function clearAnalyticsCookiesAndStorage(): void {
	if (typeof document !== 'undefined') {
		const names = document.cookie
			.split(';')
			.map((part) => part.trim().split('=')[0])
			.filter((name) => /^_(ga|gcl)/.test(name));
		const domains = getExpiryDomains();
		for (const name of names) {
			for (const domain of domains) {
				const domainAttr = domain ? `; domain=${domain}` : '';
				document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/${domainAttr}`;
			}
		}
	}
	if (typeof window !== 'undefined') {
		try {
			window.localStorage.removeItem('_gcl_ls');
		} catch {
			void 0;
		}
	}
}

export function saveCookieConsent(value: 'accepted' | 'rejected' | CookieConsent, days = 365): CookieConsent {
	const consent: CookieConsent =
		value === 'accepted'
			? { statistics: true, marketing: true }
			: value === 'rejected'
				? { statistics: false, marketing: false }
				: { statistics: Boolean(value.statistics), marketing: Boolean(value.marketing) };
	const stored = value === 'accepted' || value === 'rejected' ? value : JSON.stringify(consent);
	if (typeof document !== 'undefined') {
		const expires = new Date(Date.now() + days * 864e5).toUTCString();
		document.cookie = `${COOKIE_CONSENT_NAME}=${encodeURIComponent(stored)}; expires=${expires}; path=/; SameSite=Lax`;
	}
	if (!consent.statistics) {
		clearAnalyticsCookiesAndStorage();
	}
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent<CookieConsent>(COOKIE_CONSENT_EVENT, { detail: consent }));
	}
	return consent;
}
