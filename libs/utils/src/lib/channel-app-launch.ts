import { isHttpOrHttpsUrl } from './utils/urlSanitization';

export type ChannelAppLaunchParams = {
	webAppData: string;
	clanId: string;
	clanName: string;
	params?: string;
};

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
