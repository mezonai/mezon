export type ChannelAppLaunchParams = {
	webAppData: string;
	clanId: string;
	clanName: string;
	params?: string;
};

export function buildChannelAppLaunchUrl(appUrl: string, payload: ChannelAppLaunchParams): string {
	try {
		const url = new URL(appUrl);
		if (url.protocol !== 'https:' && url.protocol !== 'http:') {
			return '';
		}
		url.searchParams.set('data', payload.webAppData);
		url.searchParams.set('clanId', payload.clanId);
		if (payload.clanName) {
			url.searchParams.set('clanName', payload.clanName);
		}
		return payload.params ? `${url.toString()}&${payload.params}` : url.toString();
	} catch {
		return '';
	}
}
