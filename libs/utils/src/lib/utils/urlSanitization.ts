export interface SecureURLOptions {
	allowedProtocols?: string[];
	allowedDomains?: string[];
	maxLength?: number;
}

export function isFromAllowedDomain(url: string | undefined, allowedDomains: string[]): boolean {
	if (!url || !allowedDomains.length) {
		return false;
	}

	try {
		const parsedUrl = new URL(url);
		const hostname = parsedUrl.origin.toLowerCase();

		return allowedDomains.some((domain) => {
			const normalizedDomain = domain.toLowerCase();
			return hostname === normalizedDomain || hostname.endsWith(`.${normalizedDomain}`);
		});
	} catch (error) {
		return false;
	}
}

export function isTenorUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, ['https://static.klipy.com']);
}

export const MEZON_CDN_DOMAINS = [...(process.env.NX_MEZON_CDN_URL ? [process.env.NX_MEZON_CDN_URL] : ['https://cdn.mezon.ai'])];

export const CLOUDFLARE_CDN_DOMAINS = [...(process.env.NX_CLOUDFLARE_CDN_URL ? [process.env.NX_CLOUDFLARE_CDN_URL] : ['https://cdn.komu.vn'])];

export function isMezonCdnUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, MEZON_CDN_DOMAINS) || isCloudflareCdnUrl(url);
}

export function isCloudflareCdnUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, CLOUDFLARE_CDN_DOMAINS);
}

const MEZON_MEDIA_ORIGINS = ['https://cdn.mezon.ai', 'https://cdn.mezon.vn', 'https://cdn.komu.ai', 'https://cdn.komu.vn'];

export function isMezonMediaUrl(url: string | undefined): boolean {
	return isMezonCdnUrl(url) || isFromAllowedDomain(url, MEZON_MEDIA_ORIGINS);
}

export function isProfileImageUrl(url: string): boolean {
	const profileOrigin = process.env.NX_PROFILE_IMG_URL?.replace(/\/+$/, '');
	return isFromAllowedDomain(url, ['https://profile.mezon.ai', ...(profileOrigin ? [profileOrigin] : [])]);
}

export function safeQrAvatarUrl(value?: string): string {
	const url = safeShareUrl(value);
	return url && (isMezonMediaUrl(url) || isProfileImageUrl(url)) ? url : '';
}

export function sanitizeUrl(url: string | undefined, options: SecureURLOptions = {}): string {
	if (!url) return '';

	const { allowedProtocols = ['http:', 'https:', 'data:', 'blob:'], allowedDomains = [], maxLength = 2048 } = options;

	if (url.length > maxLength) {
		return '';
	}

	try {
		const decodedUrl = decodeURIComponent(url);
		const encodedUrl = encodeURI(decodedUrl);
		const parsed = new URL(encodedUrl);

		if (!allowedProtocols.includes(parsed.protocol)) {
			return '';
		}

		if (parsed.protocol === 'data:' && encodedUrl.startsWith('data:image/')) {
			return encodedUrl;
		}

		if (parsed.protocol === 'blob:') {
			return encodedUrl;
		}

		if (
			(parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
			allowedDomains.length > 0 &&
			!isFromAllowedDomain(encodedUrl, allowedDomains)
		) {
			return '';
		}

		return encodedUrl;
	} catch (error) {
		return '';
	}
}

export function isHttpOrHttpsUrl(url: string | undefined): url is string {
	if (!url) return false;
	const trimmed = url.trim();
	if (!/^https?:\/\//i.test(trimmed)) return false;
	try {
		const parsed = new URL(trimmed);
		return Boolean(parsed.hostname);
	} catch {
		return false;
	}
}

const MEZON_SHORT_LINK_HOST = /^(https?:\/\/)(?:s\.mezon\.ai|mzlk\.me)(?=[/?#]|$)/i;

export function safeShareUrl(value?: string): string {
	if (!isHttpOrHttpsUrl(value) || /[\r\n\t]/.test(value)) return '';
	const url = new URL(value);
	if (url.username || url.password) return '';
	return value.trim().replace(MEZON_SHORT_LINK_HOST, '$1s.mezon.ai');
}

export function toQrUrl(url: string): string {
	return url.replace(MEZON_SHORT_LINK_HOST, '$1mzlk.me');
}

export function meetingShareUrl(room?: { short_url?: string; external_link?: string } | null, origin?: string): string {
	const shortUrl = safeShareUrl(room?.short_url);
	if (shortUrl) return shortUrl;
	const link = room?.external_link?.trim();
	if (!link) return '';
	if (/^\/?meeting\/[^/]/.test(link)) return safeShareUrl(`${(origin || window.location.origin).replace(/\/$/, '')}/${link.replace(/^\//, '')}`);
	return safeShareUrl(link);
}

export function toCssUrl(url: string | undefined): string {
	if (!isHttpOrHttpsUrl(url)) {
		return 'none';
	}
	const href = new URL(url.trim()).href;
	let escaped = '';
	for (let i = 0; i < href.length; i++) {
		const code = href.charCodeAt(i);
		if (code === 0x22 || code === 0x5c || code < 0x20 || code === 0x7f) {
			escaped += `\\${code.toString(16)} `;
		} else {
			escaped += href[i];
		}
	}
	return `url("${escaped}")`;
}

export function sanitizeHref(url: string | undefined): string | undefined {
	if (!url) return undefined;
	const trimmed = url.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('?')) return trimmed;
	const lower = trimmed.toLowerCase();
	if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:') || lower.startsWith('file:')) {
		return undefined;
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
			return parsed.toString();
		}
		return undefined;
	} catch {
		if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined;
		return trimmed;
	}
}

export function isSecureAttachmentUrl(attachment: { url?: string; filetype?: string }): boolean {
	if (!attachment.url) {
		return false;
	}

	const isTenor = isTenorUrl(attachment.url);
	const isMezonCdn = isMezonCdnUrl(attachment.url);

	if (isTenor || isMezonCdn) {
		return true;
	}

	if (attachment.url.startsWith('blob:')) {
		return true;
	}

	const sanitized = sanitizeUrl(attachment.url, {
		allowedProtocols: ['https:'],
		maxLength: 512
	});

	return sanitized !== '';
}
