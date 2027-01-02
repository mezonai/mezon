import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ChannelMessage } from 'mezon-js';
import type { ReactElement } from 'react';
import TalkToUsWidget from './index';
import {
	buildQuickChatLoginUrl,
	clearPersistedQuickChatSession,
	extractMessageText,
	hasOpenChatQueryParam,
	isMobileMenuViewport,
	mergeQuickChatMessages,
	normalizeChannelMessage,
	readPersistedQuickChatSession,
	shouldUsePopupQuickChatLogin,
	stripOpenChatQueryParam
} from './quickChatHelpers';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: Array<TestInstance | string>;
	findByProps: (props: Record<string, unknown>) => TestInstance;
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
};

type TestRenderer = {
	toJSON: () => unknown;
	root: TestInstance;
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockLocation = { pathname: '/', search: '', hash: '' };
let mockLanguage = 'en';
const mockConnect = jest.fn(async () => undefined);
const mockDisconnect = jest.fn();
const mockIsOpen = jest.fn(() => true);
const mockCreateChannelDesc = jest.fn();
const mockJoinChat = jest.fn(async () => ({}));
const mockListChannelMessages = jest.fn();
const mockWriteChatMessage = jest.fn();
const mockFetchHealthyEndpoint = jest.fn(async () => ({ status: 200, payload: null }));
const mockFetchSessionRefresh = jest.fn(async () => ({ status: 200, tokens: null }));
const mockIsJwtExpired = jest.fn(() => false);
const mockPersistSessionTokens = jest.fn();
const mockReadStoredSession = jest.fn<() => unknown>(() => null);
let latestClientInstance: {
	onchannelmessage?: (msg: ChannelMessage) => void;
	ondisconnect?: () => void;
} | null = null;

jest.mock('react-i18next', () => {
	const fs = jest.requireActual<{ readFileSync: (p: string, enc: string) => string }>('fs');
	const path = jest.requireActual<{ resolve: (...parts: string[]) => string }>('path');
	const dicts = new Map<string, Record<string, unknown>>();
	const loadDict = (lang: string) => {
		if (!dicts.has(lang)) {
			dicts.set(
				lang,
				JSON.parse(
					fs.readFileSync(path.resolve(__dirname, `../../../../translations/src/languages/${lang}/discover.json`), 'utf8')
				) as Record<string, unknown>
			);
		}
		return dicts.get(lang) as Record<string, unknown>;
	};
	return {
		useTranslation: () => ({
			t: (key: string) => {
				const dict = loadDict(mockLanguage);
				const value = key.split('.').reduce<unknown>((acc, part) => {
					if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
						return (acc as Record<string, unknown>)[part];
					}
					return undefined;
				}, dict);
				return typeof value === 'string' ? value : key;
			}
		})
	};
});
jest.mock('@mezon/assets', () => ({ mezonMarkOnDark: 'mezon-mark-on-dark.svg' }), { virtual: true });
jest.mock('../supportConstants', () => ({ SUPPORT_PEER_ID: '1783755414765047808', SUPPORT_DISPLAY_NAME: '' }));
jest.mock('react-router-dom', () => ({
	useLocation: () => mockLocation
}));
jest.mock(
	'mezon-js',
	() => ({
		ChannelType: { CHANNEL_TYPE_DM: 3 },
		ChannelStreamMode: { STREAM_MODE_DM: 4 },
		safeJSONParse: (raw: string) => {
			try {
				return JSON.parse(raw);
			} catch {
				return { t: raw };
			}
		},
		Client: jest.fn().mockImplementation(() => {
			const instance = {
				connect: mockConnect,
				disconnect: mockDisconnect,
				isOpen: mockIsOpen,
				createChannelDesc: mockCreateChannelDesc,
				joinChat: mockJoinChat,
				listChannelMessages: mockListChannelMessages,
				writeChatMessage: mockWriteChatMessage,
				onchannelmessage: undefined,
				ondisconnect: undefined
			};
			latestClientInstance = instance;
			return instance;
		})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		fetchHealthyEndpoint: (...args: unknown[]) => mockFetchHealthyEndpoint(...args),
		fetchSessionRefresh: (...args: unknown[]) => mockFetchSessionRefresh(...args),
		getSessionUserId: (session: { token?: string }) => {
			if (!session?.token) return null;
			try {
				const payload = JSON.parse(Buffer.from(session.token.split('.')[1], 'base64').toString('utf8'));
				return payload?.uid ? String(payload.uid) : null;
			} catch {
				return null;
			}
		},
		isAllowedHost: () => true,
		isAllowedWsUrl: () => true,
		isJwtExpired: (...args: unknown[]) => mockIsJwtExpired(...args),
		isRefreshRefused: (status: number) => status === 401 || status === 403,
		isSameSessionAccount: (current: unknown) => Boolean(current),
		persistSessionTokens: (...args: unknown[]) => mockPersistSessionTokens(...args),
		readStoredSession: () => mockReadStoredSession(),
		resolveSessionWsUrl: (session: { ws_url?: string }) => session.ws_url || 'dev-sock.nccsoft.vn',
		withSessionRecoveryLock: <T,>(work: () => Promise<T>) => work()
	}),
	{ virtual: true }
);

function createFakeJwt(payload: Record<string, unknown>): string {
	const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64');
	const body = Buffer.from(JSON.stringify(payload)).toString('base64');
	return `${header}.${body}.sig`;
}

function collectText(node: unknown): string {
	if (typeof node === 'string' || typeof node === 'number') return String(node);
	if (!node || typeof node !== 'object') return '';
	if (Array.isArray(node)) return node.map(collectText).join(' ');
	const typed = node as { children?: unknown[] };
	return typed.children ? collectText(typed.children) : '';
}

let localStore: Map<string, string>;
let assignMock: jest.Mock;
let openMock: jest.Mock;
let popupWindowMock: { closed: boolean; close: jest.Mock; focus: jest.Mock };
let replaceStateMock: jest.Mock;
let messageListeners: Array<(event: MessageEvent) => void>;
let storageListeners: Array<(event: StorageEvent) => void>;
let onlineListeners: Array<() => void>;
let intervalCallbacks: Array<() => void>;

function setupBrowserEnv(width: number, pathname = '/', search = '', hash = '') {
	mockLocation = { pathname, search, hash };
	assignMock = jest.fn();
	popupWindowMock = { closed: false, close: jest.fn(), focus: jest.fn() };
	openMock = jest.fn(() => popupWindowMock);
	replaceStateMock = jest.fn();
	messageListeners = [];
	storageListeners = [];
	onlineListeners = [];
	intervalCallbacks = [];
	Object.defineProperty(globalThis, 'window', {
		configurable: true,
		writable: true,
		value: {
			innerWidth: width,
			outerWidth: width,
			outerHeight: 900,
			screenX: 0,
			screenY: 0,
			location: {
				origin: 'https://mezon.ai',
				pathname,
				search,
				hash,
				assign: assignMock
			},
			open: openMock,
			history: {
				state: null,
				replaceState: replaceStateMock
			},
			setInterval: jest.fn((cb: () => void) => {
				intervalCallbacks.push(cb);
				return intervalCallbacks.length;
			}),
			clearInterval: jest.fn(),
			addEventListener: jest.fn((event: string, cb: (ev: MessageEvent) => void) => {
				if (event === 'message') {
					messageListeners.push(cb);
				} else if (event === 'storage') {
					storageListeners.push(cb as unknown as (ev: StorageEvent) => void);
				} else if (event === 'online') {
					onlineListeners.push(cb as unknown as () => void);
				}
			}),
			removeEventListener: jest.fn((event: string, cb: (ev: MessageEvent) => void) => {
				if (event === 'message') {
					messageListeners = messageListeners.filter((item) => item !== cb);
				} else if (event === 'storage') {
					storageListeners = storageListeners.filter((item) => item !== (cb as unknown as (ev: StorageEvent) => void));
				} else if (event === 'online') {
					onlineListeners = onlineListeners.filter((item) => item !== (cb as unknown as () => void));
				}
			}),
			matchMedia: jest.fn().mockImplementation((query: string) => {
				const match = /min-width:\s*(\d+)px/.exec(query);
				const minWidth = match ? Number(match[1]) : 0;
				return {
					matches: width >= minWidth,
					media: query,
					addEventListener: jest.fn(),
					removeEventListener: jest.fn(),
					addListener: jest.fn(),
					removeListener: jest.fn()
				};
			})
		}
	});
}

beforeEach(() => {
	jest.clearAllMocks();
	mockLanguage = 'en';
	localStore = new Map();
	latestClientInstance = null;
	mockConnect.mockReset();
	mockConnect.mockResolvedValue(undefined);
	mockIsOpen.mockReturnValue(true);
	mockIsJwtExpired.mockReturnValue(false);
	mockReadStoredSession.mockImplementation(() => readPersistedQuickChatSession(localStorage).session);
	mockFetchHealthyEndpoint.mockResolvedValue({ status: 200, payload: null });
	mockFetchSessionRefresh.mockResolvedValue({ status: 200, tokens: null });
	process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai';
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		writable: true,
		value: {
			getItem: (key: string) => localStore.get(key) ?? null,
			setItem: (key: string, value: string) => localStore.set(key, value),
			removeItem: (key: string) => localStore.delete(key),
			clear: () => localStore.clear()
		}
	});
	mockCreateChannelDesc.mockResolvedValue({
		channel_id: 'dm-100',
		user_ids: ['1783755414765047808'],
		display_names: ['Huy Support']
	});
	mockListChannelMessages.mockResolvedValue({
		messages: [
			{
				id: 'msg-1',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Welcome to Mezon support!' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000001
			}
		]
	});
	mockWriteChatMessage.mockResolvedValue({ message_id: 'msg-2' });
});

describe('quickChatHelpers', () => {
	it('evaluates header menu visibility threshold at 1024px and popup login threshold at 768px', () => {
		expect(isMobileMenuViewport(360)).toBe(true);
		expect(isMobileMenuViewport(375)).toBe(true);
		expect(isMobileMenuViewport(768)).toBe(true);
		expect(isMobileMenuViewport(1023)).toBe(true);
		expect(isMobileMenuViewport(1024)).toBe(false);
		expect(isMobileMenuViewport(1440)).toBe(false);

		expect(shouldUsePopupQuickChatLogin(360)).toBe(false);
		expect(shouldUsePopupQuickChatLogin(375)).toBe(false);
		expect(shouldUsePopupQuickChatLogin(390)).toBe(false);
		expect(shouldUsePopupQuickChatLogin(767)).toBe(false);
		expect(shouldUsePopupQuickChatLogin(768)).toBe(true);
		expect(shouldUsePopupQuickChatLogin(1023)).toBe(true);
	});

	it('reads persisted Mezon auth state safely from persist:auth', () => {
		const token = createFakeJwt({ uid: '2080990409206534144', exp: 9999999999 });
		const store = new Map<string, string>();
		const mockStorage = { getItem: (k: string) => store.get(k) ?? null };

		expect(readPersistedQuickChatSession(mockStorage)).toEqual({ isLoggedIn: false, session: null, userId: null });

		store.set('persist:auth', JSON.stringify({ isLogin: 'true', session: JSON.stringify({ token, ws_url: 'dev-sock.nccsoft.vn' }) }));
		const restored = readPersistedQuickChatSession(mockStorage);
		expect(restored.isLoggedIn).toBe(true);
		expect(restored.userId).toBe('2080990409206534144');
		expect(restored.session?.ws_url).toBe('dev-sock.nccsoft.vn');

		store.set('persist:auth', '{bad-json');
		expect(readPersistedQuickChatSession(mockStorage).isLoggedIn).toBe(false);
	});

	it('builds same-origin login URLs with quickChatReturn and never passes ?redirect=', () => {
		expect(buildQuickChatLoginUrl('/', '', '', 'https://mezon.ai', 'https://mezon.ai')).toBe('/mezon?quickChatReturn=%2F%3FopenChat%3D1');
		expect(buildQuickChatLoginUrl('/clans', '?sort=largest', '#list', 'https://mezon.ai', 'https://mezon.ai', true)).toBe(
			'/mezon?quickChatReturn=%2Fclans%3Fsort%3Dlargest%26openChat%3D1%23list&quickChatPopup=1'
		);
		expect(buildQuickChatLoginUrl('/about', '?ref=nav', '', 'https://dev-mezon.nccsoft.vn', 'http://127.0.0.1:4200')).toBe(
			'https://dev-mezon.nccsoft.vn/mezon?quickChatReturn=%2F%3FopenChat%3D1'
		);
		expect(hasOpenChatQueryParam('?foo=1&openChat=1')).toBe(true);
		expect(hasOpenChatQueryParam('?foo=1')).toBe(false);
		expect(stripOpenChatQueryParam('/about', '?foo=1&openChat=1', '#team')).toBe('/about?foo=1#team');
		expect(stripOpenChatQueryParam('/', '?openChat=1', '')).toBe('/');
	});

	it('extracts plain text safely and merges messages chronologically without duplicates', () => {
		expect(extractMessageText(JSON.stringify({ t: '<img src=x onerror=alert(1)>' }))).toBe('<img src=x onerror=alert(1)>');
		expect(extractMessageText('')).toBe('');
		expect(extractMessageText(null)).toBe('');

		const attachmentOnly = normalizeChannelMessage(
			{
				id: '15',
				channel_id: 'ch-1',
				channel_label: '',
				code: 0,
				content: '{}',
				attachments: [{ url: 'https://cdn.mezon.ai/file.png' }],
				sender_id: 'peer',
				create_time_seconds: 150
			},
			'me'
		);
		expect(attachmentOnly).toMatchObject({ id: '15', text: '', hasAttachment: true, senderName: '', isOwn: false });

		const emptyWithoutAttachment = normalizeChannelMessage(
			{ id: '16', channel_id: 'ch-1', channel_label: '', code: 0, content: '{}', sender_id: 'peer', create_time_seconds: 160 },
			'me'
		);
		expect(emptyWithoutAttachment).toBeNull();

		const m1 = normalizeChannelMessage(
			{ id: '20', channel_id: 'ch-1', channel_label: '', code: 0, content: '{"t":"second"}', sender_id: 'peer', create_time_seconds: 200 },
			'me'
		);
		const m2 = normalizeChannelMessage(
			{ id: '10', channel_id: 'ch-1', channel_label: '', code: 0, content: '{"t":"first"}', sender_id: 'me', create_time_seconds: 100 },
			'me'
		);
		const deleted = normalizeChannelMessage(
			{ id: '30', channel_id: 'ch-1', channel_label: '', code: 2, content: '{"t":"gone"}', sender_id: 'me', create_time_seconds: 300 },
			'me'
		);

		expect(deleted).toBeNull();
		expect(m1).not.toBeNull();
		expect(m2).not.toBeNull();
		const merged = m1 && m2 ? mergeQuickChatMessages([m1], [m2, m1]) : [];
		expect(merged.map((m) => m.id)).toEqual(['10', '20']);
		expect(merged[0].isOwn).toBe(true);
		expect(merged[1].isOwn).toBe(false);
	});
});

describe('TalkToUsWidget', () => {
	it.each([360, 375, 390, 768, 1023])('mounts launcher and opens panel when mobile menu is visible at %ipx', (width) => {
		setupBrowserEnv(width);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
		});
		const launcher = renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' });
		expect(launcher).toBeTruthy();
		act(() => {
			(launcher.props.onClick as () => void)();
		});
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-panel' })).toHaveLength(1);
		act(() => {
			renderer.unmount();
		});
	});

	it.each([1024, 1280, 1440])('does not mount when header Open Mezon / Login CTA is visible at %ipx', (width) => {
		setupBrowserEnv(width);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
		});
		expect(renderer.toJSON()).toBeNull();
		renderer.unmount();
	});

	it('opens a new auth tab without popup feature flags on mobile viewports and clears clan detail mobile CTA bar', () => {
		setupBrowserEnv(375, '/clans/12345', '?ref=mobile', '');
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
		});
		const wrapper = renderer.root.findByProps({ 'data-testid': 'talk-to-us-widget' });
		expect(String(wrapper.props.className)).toContain('bottom-[84px]');
		expect(wrapper.props['data-offset']).toBeUndefined();

		const launcher = renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' });
		act(() => {
			(launcher.props.onClick as () => void)();
		});
		const loginBtn = renderer.root.findByProps({ 'data-testid': 'talk-to-us-login-btn' });
		act(() => {
			(loginBtn.props.onClick as () => void)();
		});

		expect(openMock).toHaveBeenCalledWith(
			'/mezon?quickChatReturn=%2Fclans%2F12345%3Fref%3Dmobile%26openChat%3D1&quickChatPopup=1',
			'mezon-quick-chat-login'
		);
		expect(assignMock).not.toHaveBeenCalled();
		act(() => {
			renderer.unmount();
		});
	});

	it('does not mount when peerId is empty', () => {
		setupBrowserEnv(900);
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="" />);
		});
		expect(renderer.toJSON()).toBeNull();
		renderer.unmount();
	});

	it('renders launcher on desktop, opens centered login popup, and connects DM after same-origin auth message', async () => {
		setupBrowserEnv(900, '/about', '?ref=nav', '');
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
		});

		const launcher = renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' });
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-panel' })).toHaveLength(0);

		act(() => {
			(launcher.props.onClick as () => void)();
		});

		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-guest-view' })).toHaveLength(1);
		const loginBtn = renderer.root.findByProps({ 'data-testid': 'talk-to-us-login-btn' });
		act(() => {
			(loginBtn.props.onClick as () => void)();
		});

		expect(openMock).toHaveBeenCalledWith(
			'/mezon?quickChatReturn=%2F%3FopenChat%3D1&quickChatPopup=1',
			'mezon-quick-chat-login',
			expect.stringContaining('popup=yes')
		);
		expect(assignMock).not.toHaveBeenCalled();
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-auth-waiting' })).toHaveLength(1);

		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		act(() => {
			for (const listener of messageListeners) {
				listener({ origin: 'https://evil.example', data: { type: 'mezon:quick-chat-auth-complete' } } as MessageEvent);
			}
		});
		expect(mockConnect).not.toHaveBeenCalled();

		await act(async () => {
			for (const listener of messageListeners) {
				listener({ origin: 'https://mezon.ai', data: { type: 'mezon:quick-chat-auth-complete' } } as MessageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(popupWindowMock.close).toHaveBeenCalledTimes(1);
		expect(mockConnect).toHaveBeenCalledTimes(1);
		expect(collectText(renderer.toJSON())).toContain('Welcome to Mezon support!');
		act(() => {
			renderer.unmount();
		});
	});

	it('falls back to same-tab redirect when popup window is blocked', () => {
		setupBrowserEnv(900, '/about', '?ref=nav', '');
		openMock.mockReturnValueOnce(null);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
		});

		const launcher = renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' });
		act(() => {
			(launcher.props.onClick as () => void)();
		});
		const loginBtn = renderer.root.findByProps({ 'data-testid': 'talk-to-us-login-btn' });
		act(() => {
			(loginBtn.props.onClick as () => void)();
		});

		expect(assignMock).toHaveBeenCalledWith('/mezon?quickChatReturn=%2F%3FopenChat%3D1');
		act(() => {
			renderer.unmount();
		});
	});

	it('auto-opens via ?openChat=1, connects DM, sends message, and receives realtime reply when authenticated', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(replaceStateMock).toHaveBeenCalledWith(null, '', '/');
		expect(mockCreateChannelDesc).toHaveBeenCalledWith(expect.anything(), {
			clan_id: '0',
			type: 3,
			channel_private: 1,
			user_ids: ['1783755414765047808']
		});
		expect(mockJoinChat).toHaveBeenCalledWith(expect.anything(), '0', 'dm-100', 3, false);
		const renderedText = collectText(renderer.toJSON());
		expect(renderedText).toContain('Mezon Support');
		expect(renderedText).toContain('Welcome to Mezon support!');
		expect(renderedText).not.toContain('Powered by Mezon');
		expect(renderedText).not.toContain('Huy Support');

		const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
		const form = renderer.root.findByProps({ 'data-testid': 'talk-to-us-panel' }).findAllByProps({ type: 'submit' })[0];
		expect(form).toBeTruthy();

		act(() => {
			(input.props.onChange as (e: { target: { value: string } }) => void)({
				target: { value: 'Hello support <script>alert(1)</script>' }
			});
		});

		await act(async () => {
			const updatedInput = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(updatedInput.props.onKeyDown as (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => void)({
				key: 'Enter',
				shiftKey: false,
				preventDefault: jest.fn()
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockWriteChatMessage).toHaveBeenCalledWith(
			expect.anything(),
			'0',
			'dm-100',
			4,
			false,
			{ t: 'Hello support <script>alert(1)</script>' },
			[],
			[],
			[],
			false,
			false,
			'',
			0
		);
		expect(collectText(renderer.toJSON())).toContain('Hello support <script>alert(1)</script>');

		await act(async () => {
			latestClientInstance?.onchannelmessage?.({
				id: 'msg-3',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Reply from Huy' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000010
			});
		});

		expect(collectText(renderer.toJSON())).toContain('Reply from Huy');
		act(() => {
			renderer.unmount();
		});
		expect(mockDisconnect).toHaveBeenCalledWith(false);
	});

	it('keeps input enabled and preserves focus while sending a message', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		let resolveSend!: (value: { message_id: string }) => void;
		mockWriteChatMessage.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSend = resolve;
				})
		);

		const focusMock = jest.fn();
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = (create as unknown as (el: ReactElement, opts?: { createNodeMock?: (el: { type: string }) => unknown }) => TestRenderer)(
				<TalkToUsWidget peerId="1783755414765047808" />,
				{
					createNodeMock: (el) => (el.type === 'textarea' ? { focus: focusMock } : null)
				}
			);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		focusMock.mockClear();
		act(() => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Keep focus' } });
		});

		act(() => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onKeyDown as (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => void)({
				key: 'Enter',
				shiftKey: false,
				preventDefault: jest.fn()
			});
		});

		expect(renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' }).props.disabled).toBe(false);
		expect(renderer.root.findByProps({ 'data-testid': 'talk-to-us-send-btn' }).props.disabled).toBe(true);
		expect(focusMock).toHaveBeenCalled();

		await act(async () => {
			resolveSend({ message_id: 'msg-focus-1' });
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' }).props.disabled).toBe(false);
		expect(focusMock.mock.calls.length).toBeGreaterThanOrEqual(2);
		act(() => {
			renderer.unmount();
		});
	});

	it('continues receiving messages and unread counts after closing and reopening the panel', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		const launcher = renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' });
		act(() => {
			(launcher.props.onClick as () => void)();
		});
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-panel' })).toHaveLength(0);

		await act(async () => {
			latestClientInstance?.onchannelmessage?.({
				id: 'msg-while-closed',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Reply while closed' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000020
			});
		});

		expect(collectText(renderer.root.findByProps({ 'data-testid': 'talk-to-us-unread' }))).toContain('1');

		act(() => {
			(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
		});
		expect(collectText(renderer.toJSON())).toContain('Reply while closed');

		await act(async () => {
			latestClientInstance?.onchannelmessage?.({
				id: 'msg-after-reopen',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Reply after reopen' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000030
			});
		});
		expect(collectText(renderer.toJSON())).toContain('Reply after reopen');
		act(() => {
			renderer.unmount();
		});
	});

	it('clears persisted dead session on refused refresh so re-login popup is not closed immediately', async () => {
		setupBrowserEnv(900, '/about', '?openChat=1', '');
		const expiredToken = createFakeJwt({ uid: '999', exp: 1 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token: expiredToken,
					refresh_token: 'dead-refresh',
					session_id: 'sid-dead',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);
		mockIsJwtExpired.mockReturnValue(true);
		mockFetchSessionRefresh.mockResolvedValueOnce({ status: 401, tokens: null });

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		const cleared = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(cleared.isLogin).toBe('false');
		expect(cleared.session).toBe('null');
		expect(readPersistedQuickChatSession().isLoggedIn).toBe(false);
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-guest-view' })).toHaveLength(1);

		const loginBtn = renderer.root.findByProps({ 'data-testid': 'talk-to-us-login-btn' });
		act(() => {
			(loginBtn.props.onClick as () => void)();
		});
		act(() => {
			for (const cb of intervalCallbacks) {
				cb();
			}
		});

		expect(popupWindowMock.close).not.toHaveBeenCalled();
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-auth-waiting' })).toHaveLength(1);
		act(() => {
			renderer.unmount();
		});
	});

	it('surfaces disconnect error on socket drop and reconnects on online event or retry', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(collectText(renderer.toJSON())).toContain('Online');

		act(() => {
			latestClientInstance?.ondisconnect?.();
		});

		const disconnectedText = collectText(renderer.toJSON());
		expect(disconnectedText).toContain('Unable to connect');
		expect(disconnectedText).toContain('Connection lost. Please try again.');
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-retry-btn' })).toHaveLength(1);
		expect(renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' }).props.disabled).toBe(true);

		await act(async () => {
			for (const cb of onlineListeners) {
				cb();
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockConnect).toHaveBeenCalledTimes(2);
		expect(collectText(renderer.toJSON())).toContain('Online');
		act(() => {
			renderer.unmount();
		});
	});

	it('backs off before retrying socket handshake and falls back to JWT token when session_id stays rejected', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(900, '/', '?openChat=1', '');
			const token = createFakeJwt({ uid: '999', exp: 9999999999 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: 'rejected-sid',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
			mockConnect
				.mockRejectedValueOnce(new Error('HTTP Authentication failed'))
				.mockRejectedValueOnce(new Error('HTTP Authentication failed'))
				.mockResolvedValueOnce(undefined);

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
			});

			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});

			expect(mockConnect).toHaveBeenNthCalledWith(1, 'rejected-sid', 'dev-sock.nccsoft.vn', true);
			expect(mockConnect).toHaveBeenNthCalledWith(2, 'rejected-sid', 'dev-sock.nccsoft.vn', true);
			expect(mockConnect).toHaveBeenNthCalledWith(3, token, 'dev-sock.nccsoft.vn', true);
			expect(collectText(renderer.toJSON())).toContain('Online');
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('keeps persisted auth intact when refresh fails transiently with 5xx instead of being refused', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(900, '/about', '?openChat=1', '');
			const expiredToken = createFakeJwt({ uid: '999', exp: 1 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token: expiredToken,
						refresh_token: 'valid-refresh',
						session_id: 'sid-stale',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
			mockIsJwtExpired.mockReturnValue(true);
			mockConnect.mockRejectedValue(new Error('HTTP Authentication failed'));
			mockFetchSessionRefresh.mockResolvedValue({ status: 500, tokens: null });
			mockFetchHealthyEndpoint.mockResolvedValue({ status: 401, payload: null });

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
			});

			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});

			const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
			expect(persisted.isLogin).toBe('true');
			expect(persisted.session).not.toBe('null');
			expect(readPersistedQuickChatSession().isLoggedIn).toBe(true);
			expect(mockFetchHealthyEndpoint).not.toHaveBeenCalled();
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-guest-view' })).toHaveLength(0);
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-retry-btn' })).toHaveLength(1);
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('keeps persisted auth intact when healthy endpoint returns 401 after non-refused refresh', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(900, '/about', '?openChat=1', '');
			const validToken = createFakeJwt({ uid: '999', exp: 9999999999 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token: validToken,
						refresh_token: 'valid-refresh',
						session_id: 'sid-stale',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
			mockIsJwtExpired.mockReturnValue(false);
			mockConnect.mockRejectedValue(new Error('HTTP Authentication failed'));
			mockFetchSessionRefresh.mockResolvedValue({ status: 503, tokens: null });
			mockFetchHealthyEndpoint.mockResolvedValue({ status: 401, payload: null });

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
			});

			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});

			const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
			expect(persisted.isLogin).toBe('true');
			expect(readPersistedQuickChatSession().isLoggedIn).toBe(true);
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-guest-view' })).toHaveLength(0);
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-retry-btn' })).toHaveLength(1);
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('does not dial a new Client when closing the panel while connecting or after an error', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(900, '/', '?openChat=1', '');
			const token = createFakeJwt({ uid: '999', exp: 9999999999 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: 'sid-1',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);

			let resolvePendingConnect!: () => void;
			mockConnect.mockImplementationOnce(
				() =>
					new Promise<void>((resolve) => {
						resolvePendingConnect = resolve;
					})
			);

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
			});
			expect(mockConnect).toHaveBeenCalledTimes(1);

			act(() => {
				(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
			});
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-panel' })).toHaveLength(0);
			expect(mockConnect).toHaveBeenCalledTimes(1);
			expect(mockDisconnect).toHaveBeenCalledTimes(1);

			await act(async () => {
				resolvePendingConnect();
				await Promise.resolve();
			});
			expect(mockConnect).toHaveBeenCalledTimes(1);

			mockConnect
				.mockRejectedValueOnce(new Error('network'))
				.mockRejectedValueOnce(new Error('network'))
				.mockRejectedValueOnce(new Error('network'));
			mockFetchSessionRefresh.mockResolvedValue({ status: 500, tokens: null });

			await act(async () => {
				(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
				await Promise.resolve();
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-retry-btn' })).toHaveLength(1);
			const connectCallsBeforeErrorClose = mockConnect.mock.calls.length;

			act(() => {
				(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
			});
			expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-panel' })).toHaveLength(0);
			expect(mockConnect).toHaveBeenCalledTimes(connectCallsBeforeErrorClose);

			mockConnect.mockResolvedValueOnce(undefined);
			await act(async () => {
				(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
				await Promise.resolve();
				await Promise.resolve();
				await Promise.resolve();
			});
			expect(mockConnect).toHaveBeenCalledTimes(connectCallsBeforeErrorClose + 1);
			expect(collectText(renderer.toJSON())).toContain('Online');
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('renders localized attachment placeholder for attachment-only messages across locales', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);
		mockListChannelMessages.mockResolvedValue({
			messages: [
				{
					id: 'msg-att-1',
					channel_id: 'dm-100',
					channel_label: '',
					code: 0,
					content: '{}',
					attachments: [{ url: 'https://cdn.mezon.ai/image.png' }],
					sender_id: '1783755414765047808',
					create_time_seconds: 1700000005
				}
			]
		});

		let enRenderer!: TestRenderer;
		await act(async () => {
			enRenderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(enRenderer.toJSON())).toContain('[Attachment]');
		act(() => {
			enRenderer.unmount();
		});

		mockLanguage = 'vi';
		let viRenderer!: TestRenderer;
		await act(async () => {
			viRenderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(viRenderer.toJSON())).toContain('[Tệp đính kèm]');
		expect(collectText(viRenderer.toJSON())).not.toContain('[Attachment]');
		act(() => {
			viRenderer.unmount();
		});
	});

	it('clears persisted session helper safely', () => {
		const store = new Map<string, string>();
		const mockStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => store.set(k, v)
		};
		store.set('persist:auth', JSON.stringify({ isLogin: 'true', session: '{"token":"abc"}', _persist: '{"version":-1,"rehydrated":true}' }));
		clearPersistedQuickChatSession(mockStorage);
		const parsed = JSON.parse(store.get('persist:auth') ?? '{}');
		expect(parsed.isLogin).toBe('false');
		expect(parsed.session).toBe('null');
		expect(parsed._persist).toBe('{"version":-1,"rehydrated":true}');
	});

	it('retries automatically when server drops socket right after connect resolves during bootstrap', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(390, '/', '?openChat=1', '');
			const token = createFakeJwt({ uid: '999', exp: 9999999999 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: 'sid-1',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);

			mockCreateChannelDesc.mockImplementationOnce(
				() =>
					new Promise(() => {
						void Promise.resolve().then(() => {
							latestClientInstance?.ondisconnect?.();
						});
					})
			);

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
				await Promise.resolve();
				await Promise.resolve();
			});

			expect(mockConnect).toHaveBeenCalledTimes(1);

			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});

			expect(mockConnect).toHaveBeenCalledTimes(2);
			expect(collectText(renderer.toJSON())).toContain('Online');
			expect(collectText(renderer.toJSON())).toContain('Welcome to Mezon support!');
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('recovers stale session_id using fresh JWT without calling SessionRefresh or clearing persisted auth', async () => {
		jest.useFakeTimers();
		try {
			setupBrowserEnv(390, '/', '?openChat=1', '');
			const token = createFakeJwt({ uid: '999', exp: 9999999999 });
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'rotated-refresh-tok',
						session_id: 'stale-sid',
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
			mockConnect
				.mockRejectedValueOnce(new Error('HTTP Authentication failed'))
				.mockRejectedValueOnce(new Error('HTTP Authentication failed'))
				.mockResolvedValueOnce(undefined);
			mockFetchSessionRefresh.mockResolvedValue({ status: 401, tokens: null });
			mockFetchHealthyEndpoint.mockResolvedValueOnce({
				status: 200,
				payload: { ws_url: 'dev-sock.nccsoft.vn', session_id: 'fresh-sid' }
			});

			let renderer!: TestRenderer;
			await act(async () => {
				renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
				await Promise.resolve();
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});
			await act(async () => {
				await jest.advanceTimersByTimeAsync(1100);
			});

			expect(mockFetchSessionRefresh).not.toHaveBeenCalled();
			expect(mockFetchHealthyEndpoint).toHaveBeenCalledTimes(1);
			expect(mockConnect).toHaveBeenNthCalledWith(3, token, 'dev-sock.nccsoft.vn', true);
			expect(collectText(renderer.toJSON())).toContain('Online');
			expect(readPersistedQuickChatSession().isLoggedIn).toBe(true);
			act(() => {
				renderer.unmount();
			});
		} finally {
			jest.useRealTimers();
		}
	});

	it('shows unable-to-connect placeholder instead of connecting when status is error', async () => {
		setupBrowserEnv(390, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '999', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-1',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			latestClientInstance?.ondisconnect?.();
		});

		const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
		expect(input.props.disabled).toBe(true);
		expect(input.props.placeholder).toBe('Unable to connect');
		act(() => {
			renderer.unmount();
		});
	});

	it('closes the old socket and clears messages when the persisted account changes while open', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const tokenB = createFakeJwt({ uid: '222', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');
		mockListChannelMessages.mockResolvedValueOnce({
			messages: [
				{
					id: 'msg-a',
					channel_id: 'dm-100',
					channel_label: '',
					code: 0,
					content: JSON.stringify({ t: 'History for user A' }),
					sender_id: '1783755414765047808',
					display_name: 'Huy Support',
					create_time_seconds: 1700000001
				}
			]
		});

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		const oldClient = latestClientInstance;
		expect(collectText(renderer.toJSON())).toContain('History for user A');

		writeAuth(tokenB, 'sid-b');
		await act(async () => {
			for (const listener of storageListeners) {
				listener({ key: 'persist:auth' } as StorageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).toHaveBeenCalled();
		expect(mockConnect).toHaveBeenCalledTimes(2);
		expect(mockConnect).toHaveBeenNthCalledWith(2, 'sid-b', 'dev-sock.nccsoft.vn', true);
		expect(collectText(renderer.toJSON())).not.toContain('History for user A');

		await act(async () => {
			oldClient?.onchannelmessage?.({
				id: 'msg-a-late',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Late message from old socket' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000002
			});
		});
		expect(collectText(renderer.toJSON())).not.toContain('Late message from old socket');
		act(() => {
			renderer.unmount();
		});
	});

	it('drops an in-flight send from the previous user after the account changes', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const tokenB = createFakeJwt({ uid: '222', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');
		let resolveSend!: (value: { message_id: string }) => void;
		mockWriteChatMessage.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveSend = resolve;
				})
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Pending message from A' } });
		});
		await act(async () => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onKeyDown as (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => void)({
				key: 'Enter',
				shiftKey: false,
				preventDefault: jest.fn()
			});
			await Promise.resolve();
		});
		expect(collectText(renderer.toJSON())).toContain('Pending message from A');

		writeAuth(tokenB, 'sid-b');
		await act(async () => {
			for (const listener of storageListeners) {
				listener({ key: 'persist:auth' } as StorageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(renderer.toJSON())).not.toContain('Pending message from A');

		await act(async () => {
			resolveSend({ message_id: 'msg-from-a' });
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(renderer.toJSON())).not.toContain('Pending message from A');
		act(() => {
			renderer.unmount();
		});
	});

	it('clears unread and discards old messages when the account changes while the panel is closed', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const tokenB = createFakeJwt({ uid: '222', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => {
			(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
		});
		await act(async () => {
			latestClientInstance?.onchannelmessage?.({
				id: 'msg-closed-a',
				channel_id: 'dm-100',
				channel_label: '',
				code: 0,
				content: JSON.stringify({ t: 'Message for closed user A' }),
				sender_id: '1783755414765047808',
				display_name: 'Huy Support',
				create_time_seconds: 1700000005
			});
		});
		expect(collectText(renderer.root.findByProps({ 'data-testid': 'talk-to-us-unread' }))).toContain('1');

		writeAuth(tokenB, 'sid-b');
		await act(async () => {
			for (const listener of storageListeners) {
				listener({ key: 'persist:auth' } as StorageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).toHaveBeenCalled();
		expect(renderer.root.findAllByProps({ 'data-testid': 'talk-to-us-unread' })).toHaveLength(0);
		await act(async () => {
			(renderer.root.findByProps({ 'data-testid': 'talk-to-us-launcher' }).props.onClick as () => void)();
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(renderer.toJSON())).not.toContain('Message for closed user A');
		act(() => {
			renderer.unmount();
		});
	});

	it('keeps the socket and messages when the same user refreshes tokens or gets a new session id', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const refreshedTokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		writeAuth(refreshedTokenA, 'sid-a-refreshed');
		await act(async () => {
			for (const listener of storageListeners) {
				listener({ key: 'persist:auth' } as StorageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).not.toHaveBeenCalled();
		expect(mockConnect).toHaveBeenCalledTimes(1);
		expect(collectText(renderer.toJSON())).toContain('Welcome to Mezon support!');
		act(() => {
			renderer.unmount();
		});
	});

	it.each([
		{ name: 'stores refreshed tokens while the account is still signed in', logout: false, persisted: 1 },
		{ name: 'does not store refreshed tokens after a logout', logout: true, persisted: 0 }
	])('$name', async ({ logout, persisted }) => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const session = { token: createFakeJwt({ uid: '111' }), refresh_token: 'refresh-a', session_id: 'sid-a', ws_url: 'dev-sock.nccsoft.vn' };
		localStore.set('persist:auth', JSON.stringify({ isLogin: 'true', session: JSON.stringify(session) }));
		mockIsJwtExpired.mockReturnValue(true);
		let answer!: (value: unknown) => void;
		mockFetchSessionRefresh.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)) as never);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(mockFetchSessionRefresh).toHaveBeenCalledTimes(1);
		if (logout) localStore.clear();
		await act(async () => {
			answer({ status: 200, tokens: { token: createFakeJwt({ uid: '111', iat: 2 }), refresh_token: 'refresh-a2' } });
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockPersistSessionTokens).toHaveBeenCalledTimes(persisted);
		act(() => {
			renderer.unmount();
		});
	});

	it('closes the old socket and clears messages when peerId changes', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const token = createFakeJwt({ uid: '111', exp: 9999999999 });
		localStore.set(
			'persist:auth',
			JSON.stringify({
				isLogin: 'true',
				session: JSON.stringify({
					token,
					refresh_token: 'refresh-tok',
					session_id: 'sid-a',
					ws_url: 'dev-sock.nccsoft.vn'
				})
			})
		);
		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(collectText(renderer.toJSON())).toContain('Welcome to Mezon support!');

		mockCreateChannelDesc.mockResolvedValueOnce({
			channel_id: 'dm-other',
			user_ids: ['555'],
			display_names: ['Other Support']
		});
		mockListChannelMessages.mockResolvedValueOnce({
			messages: [
				{
					id: 'msg-other',
					channel_id: 'dm-other',
					channel_label: '',
					code: 0,
					content: JSON.stringify({ t: 'History for the other peer' }),
					sender_id: '555',
					display_name: 'Other Support',
					create_time_seconds: 1700000010
				}
			]
		});

		await act(async () => {
			renderer.update(<TalkToUsWidget peerId="555" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).toHaveBeenCalled();
		expect(mockConnect).toHaveBeenCalledTimes(2);
		expect(mockCreateChannelDesc).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ user_ids: ['555'] }));
		const rendered = collectText(renderer.toJSON());
		expect(rendered).not.toContain('Welcome to Mezon support!');
		expect(rendered).toContain('History for the other peer');
		act(() => {
			renderer.unmount();
		});
	});

	it('discards an in-flight bootstrap for the previous user when the account changes before history resolves', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const tokenB = createFakeJwt({ uid: '222', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');

		let resolveHistoryA!: (value: { messages: ChannelMessage[] }) => void;
		mockListChannelMessages
			.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						resolveHistoryA = resolve;
					})
			)
			.mockResolvedValueOnce({
				messages: [
					{
						id: 'msg-b-1',
						channel_id: 'dm-100',
						channel_label: '',
						code: 0,
						content: JSON.stringify({ t: 'History for user B' }),
						sender_id: '1783755414765047808',
						display_name: 'Huy Support',
						create_time_seconds: 1700000010
					}
				]
			});

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
		});

		writeAuth(tokenB, 'sid-b');
		await act(async () => {
			for (const listener of storageListeners) {
				listener({ key: 'persist:auth' } as StorageEvent);
			}
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		await act(async () => {
			resolveHistoryA({
				messages: [
					{
						id: 'msg-a-late',
						channel_id: 'dm-100',
						channel_label: '',
						code: 0,
						content: JSON.stringify({ t: 'Stale history for user A' }),
						sender_id: '1783755414765047808',
						display_name: 'Huy Support',
						create_time_seconds: 1700000001
					}
				]
			});
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).toHaveBeenCalled();
		const rendered = collectText(renderer.toJSON());
		expect(rendered).not.toContain('Stale history for user A');
		expect(rendered).toContain('History for user B');
		act(() => {
			renderer.unmount();
		});
	});

	it('refuses to send on the old socket and disconnects if persist:auth changed without a storage event', async () => {
		setupBrowserEnv(900, '/', '?openChat=1', '');
		const tokenA = createFakeJwt({ uid: '111', exp: 9999999999 });
		const tokenB = createFakeJwt({ uid: '222', exp: 9999999999 });
		const writeAuth = (token: string, sessionId: string) =>
			localStore.set(
				'persist:auth',
				JSON.stringify({
					isLogin: 'true',
					session: JSON.stringify({
						token,
						refresh_token: 'refresh-tok',
						session_id: sessionId,
						ws_url: 'dev-sock.nccsoft.vn'
					})
				})
			);
		writeAuth(tokenA, 'sid-a');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<TalkToUsWidget peerId="1783755414765047808" />);
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'Must not send as A' } });
		});

		writeAuth(tokenB, 'sid-b');
		await act(async () => {
			const input = renderer.root.findByProps({ 'data-testid': 'talk-to-us-input' });
			(input.props.onKeyDown as (e: { key: string; shiftKey: boolean; preventDefault: () => void }) => void)({
				key: 'Enter',
				shiftKey: false,
				preventDefault: jest.fn()
			});
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockDisconnect).toHaveBeenCalled();
		expect(mockWriteChatMessage).not.toHaveBeenCalled();
		expect(mockConnect).toHaveBeenCalledTimes(2);
		expect(mockConnect).toHaveBeenNthCalledWith(2, 'sid-b', 'dev-sock.nccsoft.vn', true);
		act(() => {
			renderer.unmount();
		});
	});

	it('falls back safely when localStorage getter throws in quick chat helpers', () => {
		const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
		Object.defineProperty(globalThis, 'localStorage', {
			configurable: true,
			get() {
				throw new DOMException('Blocked', 'SecurityError');
			}
		});
		try {
			expect(readPersistedQuickChatSession()).toEqual({ isLoggedIn: false, session: null, userId: null });
			expect(() => clearPersistedQuickChatSession()).not.toThrow();
		} finally {
			if (original) {
				Object.defineProperty(globalThis, 'localStorage', original);
			} else {
				delete (globalThis as { localStorage?: unknown }).localStorage;
			}
		}
	});
});
