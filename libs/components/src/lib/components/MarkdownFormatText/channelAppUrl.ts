export type ChannelAppUrlCandidate = {
	app_id?: string;
	app_url?: string;
};

const parseSafeHttpUrl = (value?: string): URL | undefined => {
	if (!value) return undefined;

	try {
		const url = new URL(value.trim());
		if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname || url.username || url.password) return undefined;
		return url;
	} catch {
		return undefined;
	}
};

const normalizedPathSegments = (path: string): string[] | undefined => {
	const normalizedSegments: string[] = [];
	for (const pathSegment of path.split('/')) {
		let decodedSegment = pathSegment;
		for (let depth = 0; depth < 4 && decodedSegment.includes('%'); depth++) {
			try {
				decodedSegment = decodeURIComponent(decodedSegment);
			} catch {
				return undefined;
			}
		}
		if (decodedSegment.includes('%')) return undefined;

		for (const segment of decodedSegment.replace(/\\/g, '/').split('/')) {
			if (!segment || segment === '.') continue;
			if (segment === '..') {
				normalizedSegments.pop();
				continue;
			}
			normalizedSegments.push(segment);
		}
	}
	return normalizedSegments;
};

export const findMatchingChannelApp = <T extends ChannelAppUrlCandidate>(link: string, apps: T[]): T | undefined => {
	const linkUrl = parseSafeHttpUrl(link);
	if (!linkUrl) return undefined;

	return apps
		.flatMap((app) => {
			if (!app.app_id) return [];

			const appUrl = parseSafeHttpUrl(app.app_url);
			if (!appUrl || appUrl.origin !== linkUrl.origin) return [];

			const appPath = normalizedPathSegments(appUrl.pathname);
			const linkPath = normalizedPathSegments(linkUrl.pathname);
			if (!appPath || !linkPath) return [];
			const isWithinAppPath = appPath.every((segment, index) => linkPath[index] === segment);
			return isWithinAppPath ? [{ app, appPathLength: appPath.length }] : [];
		})
		.sort((a, b) => b.appPathLength - a.appPathLength)[0]?.app;
};
