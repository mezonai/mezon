import { isHttpOrHttpsUrl } from './utils/urlSanitization';

export type ChannelAppLaunchParams = {
	webAppData: string;
	clanId: string;
	clanName: string;
	params?: string;
};

export type CappChannelAppDescriptor = {
	app_url?: string;
	bundle_url?: string;
	ui_mode?: 'retained' | 'webview';
};

export function isCappBundleUrl(rawUrl?: string | null): boolean {
	if (typeof rawUrl !== 'string') return false;
	const trimmed = rawUrl.trim();
	if (!trimmed) return false;
	if (/^capp:\/\//i.test(trimmed)) return true;
	try {
		const normalized = trimmed.replace(/^capp:\/\//i, 'https://');
		const u = new URL(normalized, 'https://placeholder.local');
		if (u.pathname.toLowerCase().endsWith('.mza')) return true;
		const uiMode = u.searchParams.get('ui_mode')?.toLowerCase();
		const format = u.searchParams.get('format')?.toLowerCase();
		return uiMode === 'retained' || format === 'mza';
	} catch {
		return trimmed.toLowerCase().endsWith('.mza');
	}
}

export function isCappChannelApp(appChannel?: CappChannelAppDescriptor | null): boolean {
	if (!appChannel) return false;
	if (appChannel.ui_mode === 'webview') return false;
	if (appChannel.ui_mode === 'retained') return true;
	if (appChannel.bundle_url && isCappBundleUrl(appChannel.bundle_url)) return true;
	return isCappBundleUrl(appChannel.app_url || '');
}

export function buildChannelAppLaunchUrl(appUrl: string, payload: ChannelAppLaunchParams): string {
	if (!isHttpOrHttpsUrl(appUrl)) {
		return '';
	}
	const url = new URL(appUrl.trim());
	url.searchParams.set('data', payload.webAppData);
	url.searchParams.set('clanId', payload.clanId);
	if (payload.clanName) {
		url.searchParams.set('clanName', payload.clanName);
	}
	return payload.params ? `${url.toString()}&${payload.params}` : url.toString();
}
