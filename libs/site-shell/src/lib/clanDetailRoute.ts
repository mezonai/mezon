export const CLAN_DETAIL_PATH_REGEX = /^\/clans\/[^/]+/;

export function isClanDetailPathname(pathname: string): boolean {
	return CLAN_DETAIL_PATH_REGEX.test(pathname);
}
