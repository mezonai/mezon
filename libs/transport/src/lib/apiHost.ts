import type { ApiSession } from 'mezon-js';

const PUBLIC_MULTI_LABEL_SUFFIXES = new Set([
	'ac.uk',
	'co.in',
	'co.jp',
	'co.kr',
	'co.uk',
	'com.au',
	'com.br',
	'com.cn',
	'com.sg',
	'com.vn',
	'edu.vn',
	'gov.vn',
	'net.vn',
	'org.uk',
	'org.vn'
]);

const getAllowedHostSuffixes = (): string[] => {
	const configured = [process.env.NX_CHAT_APP_API_GW_HOST, process.env.NX_CHAT_APP_API_HOST]
		.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
		.map((h) => h.trim().toLowerCase());
	const suffixes = new Set<string>(['mezon.ai', 'mezon.vn']);
	for (const host of configured) {
		suffixes.add(host);
		const parts = host.split('.');
		if (parts.length >= 3 && !/^\d+(\.\d+){3}$/.test(host)) {
			const parent = parts.slice(1).join('.');
			if (parent.includes('.') && !PUBLIC_MULTI_LABEL_SUFFIXES.has(parent)) {
				suffixes.add(parent);
			}
		}
	}
	return Array.from(suffixes);
};

export const isAllowedHost = (host: string | undefined): boolean => {
	if (!host || typeof host !== 'string') return false;
	const lower = host.trim().toLowerCase();
	if (!lower) return false;
	return getAllowedHostSuffixes().some((suffix) => lower === suffix || lower.endsWith(`.${suffix}`));
};

const parseWsHost = (wsUrl: string | undefined): string | null => {
	if (!wsUrl || typeof wsUrl !== 'string') return null;
	const trimmed = wsUrl.trim();
	if (!trimmed || /[\s/@?#\\]/.test(trimmed)) return null;
	try {
		const parsed = new URL(`wss://${trimmed}`);
		if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
			return null;
		}
		return parsed.hostname.toLowerCase();
	} catch {
		return null;
	}
};

export const isAllowedWsUrl = (wsUrl: string | undefined): boolean => {
	const host = parseWsHost(wsUrl);
	return host !== null && isAllowedHost(host);
};

// The session's api host, as long as it is one we talk to; otherwise the configured host, the way
// desktop falls back.
export const allowedApiUrl = (session: Pick<ApiSession, 'api_url'>): string | null => {
	const configuredHost = process.env.NX_CHAT_APP_API_HOST?.trim();
	const configuredPort = process.env.NX_CHAT_APP_API_PORT?.trim();
	const scheme = process.env.NX_CHAT_APP_API_SECURE === 'true' ? 'https' : 'http';
	const configured = configuredHost ? `${scheme}://${configuredHost}${configuredPort ? `:${configuredPort}` : ''}` : '';
	for (const apiUrl of [session.api_url?.trim(), configured]) {
		if (!apiUrl) continue;
		let host = '';
		try {
			host = new URL(apiUrl).hostname;
		} catch {
			host = '';
		}
		if (isAllowedHost(host)) return apiUrl;
		console.error('[sessionRefresh] skipping an api host we do not talk to:', apiUrl);
	}
	return null;
};
