export interface SecureURLOptions {
	allowedProtocols?: string[];
	allowedDomains?: string[];
	maxLength?: number;
}

const ALLOWED_ORIGIN_CACHE_LIMIT = 256;
const allowedOriginCache = new Map<string, string | null>();

function getAllowedOrigin(domain: string): string | null {
	const trimmedDomain = domain.trim();
	if (!trimmedDomain) return null;

	if (allowedOriginCache.has(trimmedDomain)) {
		return allowedOriginCache.get(trimmedDomain) ?? null;
	}

	let origin: string | null = null;
	try {
		const allowedUrl = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmedDomain) ? trimmedDomain : `https://${trimmedDomain}`);
		if (
			(allowedUrl.protocol === 'http:' || allowedUrl.protocol === 'https:') &&
			!allowedUrl.username &&
			!allowedUrl.password &&
			allowedUrl.hostname
		) {
			origin = allowedUrl.origin;
		}
	} catch {
		origin = null;
	}

	if (allowedOriginCache.size >= ALLOWED_ORIGIN_CACHE_LIMIT) {
		const oldestEntry = allowedOriginCache.keys().next().value;
		if (oldestEntry !== undefined) allowedOriginCache.delete(oldestEntry);
	}
	allowedOriginCache.set(trimmedDomain, origin);
	return origin;
}

export function isFromAllowedDomain(url: string | undefined, allowedDomains: string[]): boolean {
	if (!url || !allowedDomains.length) {
		return false;
	}

	try {
		const parsedUrl = new URL(url);
		if ((parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') || parsedUrl.username || parsedUrl.password) return false;
		const origin = parsedUrl.origin;

		return allowedDomains.some((domain) => getAllowedOrigin(domain) === origin);
	} catch {
		return false;
	}
}

export function isTenorUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, ['https://static.klipy.com']);
}

export const MEZON_CDN_DOMAINS = [...(process.env.NX_MEZON_CDN_URL ? [process.env.NX_MEZON_CDN_URL] : ['https://cdn.mezon.ai'])];

export const CLOUDFLARE_CDN_DOMAINS = [...(process.env.NX_CLOUDFLARE_CDN_URL ? [process.env.NX_CLOUDFLARE_CDN_URL] : ['https://cdn.komu.vn'])];

export const US_CDN_DOMAINS = [process.env.NX_US_CDN_URL, process.env.NX_US_SEAWEEDFS_CDN_URL]
	.filter((cdn): cdn is string => Boolean(cdn))
	.map((cdn) => cdn.replace(/\/+$/, ''));

export function isMezonCdnUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, MEZON_CDN_DOMAINS) || isCloudflareCdnUrl(url) || isUsCdnUrl(url);
}

export function isUsCdnUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, US_CDN_DOMAINS);
}

export function isCloudflareCdnUrl(url: string | undefined): boolean {
	return isFromAllowedDomain(url, CLOUDFLARE_CDN_DOMAINS);
}

const MEZON_MEDIA_ORIGINS = ['https://cdn.mezon.ai', 'https://cdn.mezon.vn', 'https://cdn.komu.ai', 'https://cdn.komu.vn'];

export function isMezonMediaUrl(url: string | undefined): boolean {
	return isMezonCdnUrl(url) || isFromAllowedDomain(url, MEZON_MEDIA_ORIGINS);
}

export function isUsProfileImageUrl(url: string | undefined): boolean {
	const configured = [process.env.NX_US_PROFILE_IMG_URL, process.env.NX_US_SEAWEEDFS_PROFILE_IMG_URL]
		.filter((origin): origin is string => Boolean(origin))
		.map((origin) => origin.replace(/\/+$/, ''));
	return isFromAllowedDomain(url, ['https://profile.bwl.vn', 'https://profile-us.bwl.vn', ...configured]);
}

export function isProfileImageUrl(url: string): boolean {
	const profileOrigin = process.env.NX_PROFILE_IMG_URL?.replace(/\/+$/, '');
	return isFromAllowedDomain(url, ['https://profile.mezon.ai', ...(profileOrigin ? [profileOrigin] : [])]) || isUsProfileImageUrl(url);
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
		const parsed = new URL(url);

		if (!allowedProtocols.includes(parsed.protocol)) {
			return '';
		}
		if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && (parsed.username || parsed.password)) {
			return '';
		}

		if (parsed.protocol === 'data:') {
			return /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(parsed.href) ? parsed.href : '';
		}

		if (parsed.protocol === 'blob:') {
			return parsed.href;
		}

		if (
			(parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
			allowedDomains.length > 0 &&
			!isFromAllowedDomain(parsed.href, allowedDomains)
		) {
			return '';
		}

		return parsed.href;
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
		return Boolean(parsed.hostname) && !parsed.username && !parsed.password;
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
	if (/^[\\/]{2}/.test(trimmed)) return undefined;
	if (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('?')) return trimmed;
	const lower = trimmed.toLowerCase();
	if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:') || lower.startsWith('file:')) {
		return undefined;
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.username || parsed.password) return undefined;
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
