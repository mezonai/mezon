import { sanitizePostLoginRedirect, savePostLoginRedirect } from '@mezon/utils';

function readAllowedOrigins(): Set<string> {
	const origins = new Set<string>();
	if (typeof window !== 'undefined' && window.location?.origin) {
		origins.add(window.location.origin);
	}
	const configured = process.env.NX_CHAT_APP_REDIRECT_URI?.trim();
	if (configured) {
		try {
			origins.add(new URL(configured).origin);
		} catch {
			// Ignore invalid configured redirect URI.
		}
	}
	return origins;
}

function normalizeSameOriginUrlToPath(candidate: string): string {
	const trimmed = candidate.trim();
	if (!/^https?:\/\//i.test(trimmed)) {
		return trimmed;
	}
	try {
		const parsed = new URL(trimmed);
		if (readAllowedOrigins().has(parsed.origin)) {
			return `${parsed.pathname || '/'}${parsed.search}${parsed.hash}`;
		}
	} catch {
		return trimmed;
	}
	return trimmed;
}

export function resolveReturnToFromRedirectUrl(redirect?: string): string | undefined {
	if (!redirect) return undefined;
	try {
		const queryIndex = redirect.indexOf('?');
		if (queryIndex !== -1) {
			const rawQuery = redirect.slice(queryIndex + 1);
			// authLoader may interpolate an unencoded full URL (`?redirect=https://mezon.ai/developers/...?a=1&b=2`).
			if (rawQuery.startsWith('redirect=http://') || rawQuery.startsWith('redirect=https://')) {
				const rawTarget = rawQuery.slice('redirect='.length);
				return rawTarget ? normalizeSameOriginUrlToPath(rawTarget) : undefined;
			}
			const target = new URLSearchParams(redirect.slice(queryIndex)).get('redirect');
			if (target) return normalizeSameOriginUrlToPath(target);
		}
	} catch {
		return undefined;
	}
	return undefined;
}

export function redirectToChatLogin(explicitReturnTo?: string): void {
	if (typeof window === 'undefined') return;
	const rawReturnTo =
		explicitReturnTo !== undefined
			? normalizeSameOriginUrlToPath(explicitReturnTo)
			: `${window.location.pathname}${window.location.search}${window.location.hash}`;
	const returnTo = sanitizePostLoginRedirect(rawReturnTo);
	savePostLoginRedirect(returnTo);
	const redirectOrigin = (process.env.NX_CHAT_APP_REDIRECT_URI || window.location.origin).replace(/\/+$/, '');
	const loginUrl = returnTo ? `${redirectOrigin}/login?redirect=${encodeURIComponent(returnTo)}` : `${redirectOrigin}/login`;
	window.location.replace(loginUrl);
}
