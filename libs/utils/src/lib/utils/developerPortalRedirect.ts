export const POST_LOGIN_REDIRECT_STORAGE_KEY = 'mezon_post_login_redirect';
export const QUICK_CHAT_AUTH_POPUP_PARAM = 'chatAuthPopup';
export const QUICK_CHAT_RETURN_PARAM = 'quickChatReturn';
export const QUICK_CHAT_POPUP_QUERY_PARAM = 'quickChatPopup';
export const QUICK_CHAT_RETURN_STORAGE_KEY = 'mezon_quick_chat_return';
export const QUICK_CHAT_POPUP_STORAGE_KEY = 'mezon_quick_chat_popup';
export const QUICK_CHAT_AUTH_COMPLETE_MESSAGE = 'mezon:quick-chat-auth-complete';

const DEVELOPER_SINGULAR_PREFIX_RE = /^\/developer(\/.*)?$/i;
const DEVELOPERS_PREFIX_RE = /^\/developers(\/.*)?$/i;
const DISCOVER_QUICK_CHAT_PATH_RE =
	/^\/(?:|(?:clans(?:\/.*)?|about|contact-us|terms-of-service|integrations|clanworld|organize|customize|aigeneration|mobile-download|apps|fastmessage|privacy-policy|brand-center|mezondong|aiagent)\/?)$/i;
const AUTH_FLOW_PATH_RE = /^\/(?:login|logout|mezon)(?:\/|$)/i;
const UNSAFE_REDIRECT_CHARS_RE = /[\t\r\n\\]/;

function splitPathParts(url: string): { pathname: string; search: string; hash: string } {
	const hashIndex = url.indexOf('#');
	const beforeHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
	const hash = hashIndex === -1 ? '' : url.slice(hashIndex);
	const queryIndex = beforeHash.indexOf('?');
	const pathname = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
	const search = queryIndex === -1 ? '' : beforeHash.slice(queryIndex);
	return { pathname, search, hash };
}

export function getDeveloperPortalRedirect(pathname: string, search = '', hash = ''): string | null {
	const match = DEVELOPER_SINGULAR_PREFIX_RE.exec(pathname);
	if (!match) return null;
	const suffix = match[1] || '/';
	return `/developers${suffix}${search}${hash}`;
}

export function isDeveloperPortalPath(path?: string | null): boolean {
	if (!path) return false;
	const trimmed = path.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || UNSAFE_REDIRECT_CHARS_RE.test(trimmed)) return false;
	const { pathname } = splitPathParts(trimmed);
	return DEVELOPERS_PREFIX_RE.test(pathname);
}

export function isDiscoverQuickChatPath(path?: string | null): boolean {
	if (!path) return false;
	const trimmed = path.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || UNSAFE_REDIRECT_CHARS_RE.test(trimmed)) return false;
	const { pathname, search } = splitPathParts(trimmed);
	if (!DISCOVER_QUICK_CHAT_PATH_RE.test(pathname)) return false;
	try {
		return new URLSearchParams(search).get('openChat') === '1';
	} catch {
		return false;
	}
}

export function isDiscoverQuickChatPopupPath(path?: string | null): boolean {
	if (!isDiscoverQuickChatPath(path) || !path) return false;
	const { search } = splitPathParts(path.trim());
	try {
		return new URLSearchParams(search).get(QUICK_CHAT_AUTH_POPUP_PARAM) === '1';
	} catch {
		return false;
	}
}

export function stripQuickChatPopupParam(path: string): string {
	const { pathname, search, hash } = splitPathParts(path.trim());
	const params = new URLSearchParams(search);
	params.delete(QUICK_CHAT_AUTH_POPUP_PARAM);
	const nextSearch = params.toString();
	return `${pathname || '/'}${nextSearch ? `?${nextSearch}` : ''}${hash}`;
}

export function isExternalPostLoginPath(path?: string | null): boolean {
	return isDeveloperPortalPath(path) || isDiscoverQuickChatPath(path);
}

export function sanitizePostLoginRedirect(path?: string | null): string | null {
	if (!path) return null;
	const trimmed = path.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || UNSAFE_REDIRECT_CHARS_RE.test(trimmed)) return null;
	const { pathname, search, hash } = splitPathParts(trimmed);
	if (AUTH_FLOW_PATH_RE.test(pathname)) return null;
	return getDeveloperPortalRedirect(pathname, search, hash) ?? trimmed;
}

export function savePostLoginRedirect(path?: string | null): void {
	const safe = sanitizePostLoginRedirect(path);
	if (!safe) return;
	try {
		if (typeof sessionStorage === 'undefined') return;
		sessionStorage.setItem(POST_LOGIN_REDIRECT_STORAGE_KEY, safe);
	} catch {
		return;
	}
}

export function consumePostLoginRedirect(): string | null {
	try {
		if (typeof sessionStorage === 'undefined') return null;
		const raw = sessionStorage.getItem(POST_LOGIN_REDIRECT_STORAGE_KEY);
		sessionStorage.removeItem(POST_LOGIN_REDIRECT_STORAGE_KEY);
		return sanitizePostLoginRedirect(raw);
	} catch {
		return null;
	}
}

export function buildLoginPath(target?: string | null, loginPath = '/mezon'): string {
	const safe = sanitizePostLoginRedirect(target);
	return safe ? `${loginPath}?redirect=${encodeURIComponent(safe)}` : loginPath;
}

export function getLoginRetryPath(): string {
	try {
		return buildLoginPath(sessionStorage.getItem(POST_LOGIN_REDIRECT_STORAGE_KEY), '/login');
	} catch {
		return '/login';
	}
}

export function saveQuickChatAuthFlow(returnPath?: string | null, popup = false): void {
	const safe = returnPath && isDiscoverQuickChatPath(returnPath) ? stripQuickChatPopupParam(returnPath.trim()) : null;
	if (!safe && !popup) return;
	try {
		if (typeof sessionStorage === 'undefined') return;
		if (safe) {
			sessionStorage.setItem(QUICK_CHAT_RETURN_STORAGE_KEY, safe);
		}
		if (popup) {
			sessionStorage.setItem(QUICK_CHAT_POPUP_STORAGE_KEY, '1');
		} else {
			sessionStorage.removeItem(QUICK_CHAT_POPUP_STORAGE_KEY);
		}
	} catch {
		return;
	}
}

export function consumeQuickChatAuthFlow(): { returnPath: string | null; popup: boolean } {
	try {
		if (typeof sessionStorage === 'undefined') {
			return { returnPath: null, popup: false };
		}
		const rawReturn = sessionStorage.getItem(QUICK_CHAT_RETURN_STORAGE_KEY);
		const rawPopup = sessionStorage.getItem(QUICK_CHAT_POPUP_STORAGE_KEY);
		sessionStorage.removeItem(QUICK_CHAT_RETURN_STORAGE_KEY);
		sessionStorage.removeItem(QUICK_CHAT_POPUP_STORAGE_KEY);
		const returnPath = rawReturn && isDiscoverQuickChatPath(rawReturn) ? stripQuickChatPopupParam(rawReturn.trim()) : null;
		return { returnPath, popup: rawPopup === '1' };
	} catch {
		return { returnPath: null, popup: false };
	}
}
