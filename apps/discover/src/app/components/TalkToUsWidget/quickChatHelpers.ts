import { getSessionUserId } from '@mezon/transport';
import type { ApiSession, ChannelMessage } from 'mezon-js';
import { safeJSONParse } from 'mezon-js';

export const QUICK_CHAT_HEADER_MENU_BREAKPOINT = 1024;
export const QUICK_CHAT_POPUP_MIN_WIDTH = 768;
export const QUICK_CHAT_OPEN_PARAM = 'openChat';
export const QUICK_CHAT_POPUP_PARAM = 'chatAuthPopup';
export const QUICK_CHAT_RETURN_QUERY_PARAM = 'quickChatReturn';
export const QUICK_CHAT_POPUP_QUERY_PARAM = 'quickChatPopup';
export const QUICK_CHAT_AUTH_STORAGE_KEY = 'persist:auth';
export const QUICK_CHAT_AUTH_COMPLETE_MESSAGE = 'mezon:quick-chat-auth-complete';

export interface QuickChatAuthState {
	isLoggedIn: boolean;
	session: ApiSession | null;
	userId: string | null;
}

export interface QuickChatMessage {
	id: string;
	senderId: string;
	senderName: string;
	text: string;
	hasAttachment?: boolean;
	timestampSeconds: number;
	isOwn: boolean;
	pending?: boolean;
}

const CHAT_MESSAGE_CODE_DELETE = 2;

export function isMobileMenuViewport(width: number): boolean {
	return Number.isFinite(width) && width < QUICK_CHAT_HEADER_MENU_BREAKPOINT;
}

export function shouldUsePopupQuickChatLogin(width: number): boolean {
	return Number.isFinite(width) && width >= QUICK_CHAT_POPUP_MIN_WIDTH;
}

export function readPersistedQuickChatSession(storage?: Pick<Storage, 'getItem'> | null): QuickChatAuthState {
	try {
		const targetStorage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
		if (!targetStorage) {
			return { isLoggedIn: false, session: null, userId: null };
		}

		const raw = targetStorage.getItem(QUICK_CHAT_AUTH_STORAGE_KEY);
		if (!raw) {
			return { isLoggedIn: false, session: null, userId: null };
		}
		const firstParse = JSON.parse(raw);
		const outer = typeof firstParse === 'string' ? JSON.parse(firstParse) : firstParse;
		if (!outer || typeof outer !== 'object' || Array.isArray(outer)) {
			return { isLoggedIn: false, session: null, userId: null };
		}

		const isLoginFlag = outer.isLogin === true || outer.isLogin === 'true';
		const rawSession = outer.session;
		const parsedSession = typeof rawSession === 'string' ? JSON.parse(rawSession) : rawSession;
		if (!isLoginFlag || !parsedSession || typeof parsedSession !== 'object' || Array.isArray(parsedSession)) {
			return { isLoggedIn: false, session: null, userId: null };
		}

		const session = parsedSession as ApiSession;
		const hasCredential = Boolean(session.token?.trim() || session.refresh_token?.trim() || session.session_id?.trim());
		if (!hasCredential) {
			return { isLoggedIn: false, session: null, userId: null };
		}

		return {
			isLoggedIn: true,
			session,
			userId: getSessionUserId(session)
		};
	} catch {
		return { isLoggedIn: false, session: null, userId: null };
	}
}

export function hasOpenChatQueryParam(search: string): boolean {
	try {
		return new URLSearchParams(search).get(QUICK_CHAT_OPEN_PARAM) === '1';
	} catch {
		return false;
	}
}

export function stripOpenChatQueryParam(pathname: string, search: string, hash: string): string {
	const safePathname = pathname.startsWith('/') ? pathname : `/${pathname}`;
	const params = new URLSearchParams(search);
	params.delete(QUICK_CHAT_OPEN_PARAM);
	params.delete(QUICK_CHAT_POPUP_PARAM);
	const nextSearch = params.toString();
	return `${safePathname}${nextSearch ? `?${nextSearch}` : ''}${hash || ''}`;
}

export function buildQuickChatReturnPath(pathname: string, search: string, hash: string): string {
	const normalizedPath = pathname && pathname.startsWith('/') ? pathname : '/';
	const isDirectDiscoverRoute = normalizedPath === '/' || /^\/clans(?:\/.*)?$/i.test(normalizedPath);
	const safePathname = isDirectDiscoverRoute ? normalizedPath : '/';
	const params = new URLSearchParams(isDirectDiscoverRoute ? search : '');
	params.set(QUICK_CHAT_OPEN_PARAM, '1');
	params.delete(QUICK_CHAT_POPUP_PARAM);
	return `${safePathname}?${params.toString()}${isDirectDiscoverRoute ? hash || '' : ''}`;
}

export function buildQuickChatLoginUrl(
	pathname: string,
	search: string,
	hash: string,
	redirectBaseUri?: string,
	currentOrigin?: string,
	popup = false
): string {
	const returnPath = buildQuickChatReturnPath(pathname, search, hash);
	const query = `${QUICK_CHAT_RETURN_QUERY_PARAM}=${encodeURIComponent(returnPath)}${popup ? `&${QUICK_CHAT_POPUP_QUERY_PARAM}=1` : ''}`;
	const normalizedBase = (redirectBaseUri || '').trim().replace(/\/+$/, '');
	if (!normalizedBase) {
		return `/mezon?${query}`;
	}
	try {
		const parsedBase = new URL(normalizedBase);
		if (currentOrigin && parsedBase.origin === currentOrigin) {
			return `/mezon?${query}`;
		}
		return `${parsedBase.origin}/mezon?${query}`;
	} catch {
		return `/mezon?${query}`;
	}
}

export function clearPersistedQuickChatSession(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): void {
	try {
		const targetStorage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
		if (!targetStorage) return;
		const raw = targetStorage.getItem(QUICK_CHAT_AUTH_STORAGE_KEY);
		if (!raw) return;
		const firstParse = JSON.parse(raw);
		const outer = typeof firstParse === 'string' ? JSON.parse(firstParse) : firstParse;
		if (!outer || typeof outer !== 'object' || Array.isArray(outer)) return;
		outer.session = 'null';
		outer.isLogin = 'false';
		targetStorage.setItem(QUICK_CHAT_AUTH_STORAGE_KEY, JSON.stringify(outer));
	} catch {
		return;
	}
}

export function buildCenteredPopupFeatures(width = 520, height = 680): string {
	if (typeof window === 'undefined') {
		return `popup=yes,width=${width},height=${height},resizable=yes,scrollbars=yes`;
	}
	const screenLeft = typeof window.screenX === 'number' ? window.screenX : 0;
	const screenTop = typeof window.screenY === 'number' ? window.screenY : 0;
	const outerWidth = typeof window.outerWidth === 'number' && window.outerWidth > 0 ? window.outerWidth : 1280;
	const outerHeight = typeof window.outerHeight === 'number' && window.outerHeight > 0 ? window.outerHeight : 800;
	const left = Math.max(0, Math.round(screenLeft + (outerWidth - width) / 2));
	const top = Math.max(0, Math.round(screenTop + (outerHeight - height) / 2));
	return `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
}

export function extractMessageText(content: unknown): string {
	if (content === null || content === undefined) {
		return '';
	}

	let parsed: unknown = content;
	if (typeof content === 'string') {
		const trimmed = content.trim();
		if (!trimmed) {
			return '';
		}
		if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
			parsed = safeJSONParse(trimmed);
		} else {
			return trimmed;
		}
	}

	if (parsed && typeof parsed === 'object' && 't' in parsed) {
		const textValue = (parsed as { t?: unknown }).t;
		if (typeof textValue === 'string' && textValue.trim()) {
			return textValue;
		}
	}

	if (typeof parsed === 'string' && parsed.trim()) {
		return parsed;
	}

	return '';
}

export function normalizeChannelMessage(message: ChannelMessage, currentUserId: string | null): QuickChatMessage | null {
	if (!message || message.code === CHAT_MESSAGE_CODE_DELETE) {
		return null;
	}

	const id = String(message.message_id || message.id || '').trim();
	if (!id) {
		return null;
	}

	const attachmentCount = Array.isArray(message.attachments) ? message.attachments.length : 0;
	const text = extractMessageText(message.content);
	if (!text && attachmentCount === 0) {
		return null;
	}

	const senderId = String(message.sender_id || '');
	const timestampSeconds =
		typeof message.create_time_seconds === 'number' && message.create_time_seconds > 0
			? message.create_time_seconds
			: Math.floor(Date.now() / 1000);

	return {
		id,
		senderId,
		senderName: message.display_name || message.username || '',
		text,
		hasAttachment: attachmentCount > 0,
		timestampSeconds,
		isOwn: Boolean(currentUserId && senderId === currentUserId)
	};
}

function compareSnowflakeIds(a: string, b: string): number {
	try {
		const bigA = BigInt(a);
		const bigB = BigInt(b);
		if (bigA < bigB) return -1;
		if (bigA > bigB) return 1;
		return 0;
	} catch {
		return a.localeCompare(b);
	}
}

export function mergeQuickChatMessages(existing: QuickChatMessage[], incoming: QuickChatMessage[]): QuickChatMessage[] {
	const byId = new Map<string, QuickChatMessage>();
	for (const item of existing) {
		byId.set(item.id, item);
	}
	for (const item of incoming) {
		byId.set(item.id, item);
	}
	return Array.from(byId.values()).sort((a, b) => {
		if (a.timestampSeconds !== b.timestampSeconds) {
			return a.timestampSeconds - b.timestampSeconds;
		}
		return compareSnowflakeIds(a.id, b.id);
	});
}

export function formatQuickChatTime(timestampSeconds: number): string {
	if (!timestampSeconds) return '';
	try {
		return new Date(timestampSeconds * 1000).toLocaleTimeString([], {
			hour: '2-digit',
			minute: '2-digit'
		});
	} catch {
		return '';
	}
}
