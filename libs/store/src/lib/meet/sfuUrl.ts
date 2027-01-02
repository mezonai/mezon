export const normalizeSfuWsUrl = (raw?: string): string => {
	const value = raw?.trim() ?? '';
	if (!value) return '';
	try {
		const url = new URL(value.includes('://') ? value : `wss://${value}`);
		if (url.protocol === 'https:') url.protocol = 'wss:';
		if (url.protocol === 'http:') url.protocol = 'ws:';
		if ((url.protocol !== 'wss:' && url.protocol !== 'ws:') || !url.hostname) return '';
		if (url.pathname === '' || url.pathname === '/') url.pathname = '/ws';
		return url.toString();
	} catch {
		return '';
	}
};
