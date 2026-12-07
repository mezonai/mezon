import { getSessionUserId } from '@mezon/transport';
import type { ApiSession, ChannelMessage } from 'mezon-js';
import { safeJSONParse } from 'mezon-js';

export const QUICK_CHAT_MIN_DESKTOP_WIDTH = 1024;
export const QUICK_CHAT_OPEN_PARAM = 'openChat';
export const QUICK_CHAT_AUTH_STORAGE_KEY = 'persist:auth';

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
	timestampSeconds: number;
	isOwn: boolean;
	pending?: boolean;
}

const CHAT_MESSAGE_CODE_DELETE = 2;

export function isDesktopQuickChatViewport(width: number): boolean {
	return Number.isFinite(width) && width >= QUICK_CHAT_MIN_DESKTOP_WIDTH;
}

export function readPersistedQuickChatSession(storage?: Pick<Storage, 'getItem'> | null): QuickChatAuthState {
	const targetStorage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
	if (!targetStorage) {
		return { isLoggedIn: false, session: null, userId: null };
	}

	try {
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
	const nextSearch = params.toString();
	return `${safePathname}${nextSearch ? `?${nextSearch}` : ''}${hash || ''}`;
}

export function buildQuickChatReturnPath(pathname: string, search: string, hash: string): string {
	const safePathname = pathname && pathname.startsWith('/') ? pathname : '/';
	const params = new URLSearchParams(search);
	params.set(QUICK_CHAT_OPEN_PARAM, '1');
	return `${safePathname}?${params.toString()}${hash || ''}`;
}

export function buildQuickChatLoginUrl(pathname: string, search: string, hash: string, redirectBaseUri?: string, currentOrigin?: string): string {
	const returnPath = buildQuickChatReturnPath(pathname, search, hash);
	const query = `redirect=${encodeURIComponent(returnPath)}`;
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

export function extractMessageText(content: unknown, attachmentCount = 0): string {
	if (content === null || content === undefined) {
		return attachmentCount > 0 ? '[Attachment]' : '';
	}

	let parsed: unknown = content;
	if (typeof content === 'string') {
		const trimmed = content.trim();
		if (!trimmed) {
			return attachmentCount > 0 ? '[Attachment]' : '';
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

	return attachmentCount > 0 ? '[Attachment]' : '';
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
	const text = extractMessageText(message.content, attachmentCount);
	if (!text) {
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
		senderName: message.display_name || message.username || (senderId && senderId === currentUserId ? 'You' : 'Mezon Support'),
		text,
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
