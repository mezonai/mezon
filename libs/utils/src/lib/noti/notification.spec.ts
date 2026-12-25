import type { PublicKeyMaterial } from '../e2ee';
import { MessageCrypt } from '../e2ee';
import { MezonNotificationService } from './notification';

let mockIsBackground = false;

jest.mock('mezon-js', () => ({ safeJSONParse: JSON.parse }));
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { mezonNavigate: 'mezon:navigate' } }), { virtual: true });
jest.mock('../e2ee', () => ({ MessageCrypt: { mapE2EEcontent: jest.fn() } }));
jest.mock('../hooks/useBackgroundMode', () => ({ isBackgroundModeActive: () => mockIsBackground }));
jest.mock('../types', () => ({ EUserStatus: { DO_NOT_DISTURB: 'dnd' } }));

type TestSocket = {
	url: string;
	onopen: (() => void) | null;
	onerror: (() => void) | null;
	onclose: (() => void) | null;
	onmessage: ((event: { data: string }) => Promise<void>) | null;
	close: jest.Mock;
	send: jest.Mock;
};

describe('Gotify reconnect lifecycle', () => {
	let service: MezonNotificationService;
	let sockets: TestSocket[];
	let fetchMock: jest.Mock;
	let notificationMock: jest.Mock & { permission?: string; requestPermission?: jest.Mock };
	const originalFetch = globalThis.fetch;
	const originalNotification = globalThis.Notification;
	const originalWebSocket = globalThis.WebSocket;
	const originalWsUrl = process.env.NX_CHAT_APP_NOTIFICATION_WS_URL;
	const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
	const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

	beforeEach(() => {
		jest.useFakeTimers();
		mockIsBackground = false;
		jest.mocked(MessageCrypt.mapE2EEcontent).mockReset();
		jest.spyOn(Math, 'random').mockReturnValue(0);
		process.env.NX_CHAT_APP_NOTIFICATION_WS_URL = 'wss://notify.example.test/gotify';
		sockets = [];
		globalThis.WebSocket = jest.fn((url: string | URL) => {
			const socket: TestSocket = {
				url: String(url),
				onopen: null,
				onerror: null,
				onclose: null,
				onmessage: null,
				close: jest.fn(),
				send: jest.fn()
			};
			sockets.push(socket);
			return socket as unknown as WebSocket;
		}) as unknown as typeof WebSocket;
		fetchMock = jest.fn().mockResolvedValue({ status: 200 });
		globalThis.fetch = fetchMock;
		notificationMock = Object.assign(
			jest.fn(() => ({ close: jest.fn() })),
			{
				permission: 'granted',
				requestPermission: jest.fn().mockResolvedValue('granted')
			}
		);
		globalThis.Notification = notificationMock as unknown as typeof Notification;
		Object.defineProperty(globalThis, 'window', {
			configurable: true,
			value: { Notification: notificationMock, location: { pathname: '/chat/direct/friends' } }
		});
		const storage = new Map<string, string>();
		Object.defineProperty(globalThis, 'localStorage', {
			configurable: true,
			value: {
				getItem: (key: string) => storage.get(key) ?? null,
				setItem: (key: string, value: string) => storage.set(key, value),
				clear: () => storage.clear()
			}
		});
		service = new MezonNotificationService();
		service.setOnScreenResolver(() => true);
		localStorage.clear();
	});

	afterEach(() => {
		service.disconnectAll();
		jest.restoreAllMocks();
		jest.useRealTimers();
		globalThis.fetch = originalFetch;
		globalThis.Notification = originalNotification;
		globalThis.WebSocket = originalWebSocket;
		if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
		else Reflect.deleteProperty(globalThis, 'window');
		if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
		else Reflect.deleteProperty(globalThis, 'localStorage');
		if (originalWsUrl === undefined) delete process.env.NX_CHAT_APP_NOTIFICATION_WS_URL;
		else process.env.NX_CHAT_APP_NOTIFICATION_WS_URL = originalWsUrl;
	});

	it('keeps retrying at the capped backoff through a long outage and recovers with the same token', async () => {
		await service.connect('token', 'user');
		// With minimum jitter, the 32s cap gives a 16s delay.
		const delays = [500, 1000, 2000, 4000, 8000, ...Array(12).fill(16000)];
		for (let attempt = 0; attempt < delays.length; attempt++) {
			sockets[attempt].onerror?.();
			await jest.advanceTimersByTimeAsync(delays[attempt] - 1);
			expect(sockets).toHaveLength(attempt + 1);
			await jest.advanceTimersByTimeAsync(1);
			expect(sockets).toHaveLength(attempt + 2);
		}
		expect(fetchMock).toHaveBeenCalledTimes(delays.length);
		const recovered = sockets[delays.length];
		expect(recovered.url).toBe(sockets[0].url);
		recovered.onopen?.();
		await recovered.onmessage?.({ data: JSON.stringify('ping') });
		await recovered.onmessage?.({ data: JSON.stringify({ title: 'Back online', message: 'hello' }) });
		expect(notificationMock).toHaveBeenCalledTimes(1);
	});

	it('adds jitter to the retry delay', async () => {
		jest.spyOn(Math, 'random').mockReturnValue(0.5);
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(749);
		expect(sockets).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(sockets).toHaveLength(2);
	});

	it('backs off across sockets that open and drop before the first ping', async () => {
		await service.connect('token', 'user');
		for (const [index, delay] of [500, 1000, 2000].entries()) {
			sockets[index].onopen?.();
			sockets[index].onclose?.();
			await jest.advanceTimersByTimeAsync(delay - 1);
			expect(sockets).toHaveLength(index + 1);
			await jest.advanceTimersByTimeAsync(1);
			expect(sockets).toHaveLength(index + 2);
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each(['ping', JSON.stringify('ping')])('resets the backoff after receiving %s', async (ping) => {
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		sockets[1].onopen?.();
		await sockets[1].onmessage?.({ data: ping });
		expect(sockets[1].send).toHaveBeenCalledWith('pong');
		sockets[1].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(3);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('does not duplicate a connection or a retry when connect is called again', async () => {
		await Promise.all([service.connect('token', 'user'), service.connect('token', 'user')]);
		expect(sockets).toHaveLength(1);
		const onerror = sockets[0].onerror;
		const onclose = sockets[0].onclose;
		onerror?.();
		onclose?.();
		onerror?.();
		await service.connect('token', 'user');
		expect(jest.getTimerCount()).toBe(1);
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(2);
	});

	it('skips the token probe after an open socket closes but probes if the next handshake fails', async () => {
		fetchMock.mockResolvedValue({ status: 401 });
		await service.connect('token', 'user');
		sockets[0].onopen?.();
		sockets[0].onclose?.();
		expect(service.isActive).toBe(false);
		await jest.advanceTimersByTimeAsync(500);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(sockets).toHaveLength(2);
		sockets[1].onclose?.();
		await jest.advanceTimersByTimeAsync(1000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(sockets).toHaveLength(2);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('cancels pending retries on disconnect and ignores queued events from the old socket', async () => {
		await service.connect('token', 'user');
		const onopen = sockets[0].onopen;
		const onerror = sockets[0].onerror;
		onerror?.();
		service.disconnect('user');
		onopen?.();
		onerror?.();
		await jest.advanceTimersByTimeAsync(300000);
		expect(sockets).toHaveLength(1);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(service.isActive).toBe(false);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('disconnectAll cancels timers for every user, including inactive sockets', async () => {
		await service.connect('token-a', 'a');
		await service.connect('token-b', 'b');
		sockets[0].onerror?.();
		sockets[1].onopen?.();
		service.disconnectAll();
		await jest.advanceTimersByTimeAsync(300000);
		expect(sockets).toHaveLength(2);
		expect(service.getActiveConnections()).toEqual([]);
		expect(service.getCurrentActiveUserId()).toBeNull();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('does not resurrect a connection after the permission check following logout', async () => {
		const connecting = service.connect('token', 'user');
		service.disconnectAll();
		await connecting;
		expect(sockets).toHaveLength(0);
		expect(jest.getTimerCount()).toBe(0);
	});

	it.each(['default', 'denied'])('does not request permission in the background when permission is %s', async (permission) => {
		notificationMock.permission = permission;
		await service.connect('token', 'user');
		expect(sockets).toHaveLength(0);
		expect(notificationMock.requestPermission).not.toHaveBeenCalled();
		expect(jest.getTimerCount()).toBe(0);
	});

	it('allows another connection attempt after permission is granted in Settings', async () => {
		notificationMock.permission = 'default';
		await service.connect('token', 'user');
		expect(sockets).toHaveLength(0);
		notificationMock.permission = 'granted';
		await service.connect('token', 'user');
		expect(sockets).toHaveLength(1);
		expect(notificationMock.requestPermission).not.toHaveBeenCalled();
	});

	it('ignores a replaced connection when its old permission check resolves', async () => {
		const oldConnection = service.connect('old-token', 'user');
		await service.connect('new-token', 'user');
		await oldConnection;
		expect(sockets).toHaveLength(1);
		expect(sockets[0].url).toContain('token=new-token');
	});

	it('does not resurrect a connection when an auth check completes after logout', async () => {
		let answer!: (response: { status: number }) => void;
		fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
		service.disconnectAll();
		expect(signal.aborted).toBe(true);
		answer({ status: 200 });
		await jest.advanceTimersByTimeAsync(0);
		expect(sockets).toHaveLength(1);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('stops on an HTTP 401 and probes the same client token over HTTPS', async () => {
		fetchMock.mockResolvedValue({ status: 401 });
		await service.connect('token/with?symbols&', 'user');
		expect(sockets[0].url).toBe('wss://notify.example.test/gotify/stream?token=token%2Fwith%3Fsymbols%26');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(300000);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			'https://notify.example.test/gotify/current/user?token=token%2Fwith%3Fsymbols%26',
			expect.objectContaining({ credentials: 'omit', cache: 'no-store' })
		);
		await service.connect('token/with?symbols&', 'user');
		expect(sockets).toHaveLength(1);
		expect(jest.getTimerCount()).toBe(0);
	});

	it.each([403, 404, 429, 500, 502])('keeps retrying on HTTP %s without treating it as a revoked token', async (status) => {
		fetchMock.mockResolvedValue({ status });
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(2);
	});

	it.each([
		['ws://notify.example.test', 'http://notify.example.test/current/user?token=token'],
		['https://notify.example.test', 'https://notify.example.test/current/user?token=token']
	])('preserves the transport security of %s when checking the token', async (wsUrl, probeUrl) => {
		process.env.NX_CHAT_APP_NOTIFICATION_WS_URL = wsUrl;
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(fetchMock).toHaveBeenCalledWith(probeUrl, expect.any(Object));
	});

	it('keeps retrying after a network or CORS error', async () => {
		fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(2);
	});

	it('times out an unresponsive auth check so reconnect cannot deadlock', async () => {
		fetchMock.mockImplementation(
			(_url, { signal }: RequestInit) =>
				new Promise((_resolve, reject) => {
					signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
				})
		);
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(5499);
		expect(sockets).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(1);
		expect(sockets).toHaveLength(2);
		expect(jest.getTimerCount()).toBe(0);
	});

	it('replaces an old token without letting its late auth result affect the new socket', async () => {
		let answer!: (response: { status: number }) => void;
		fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		await service.connect('old-token', 'user');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		await service.connect('new-token', 'user');
		sockets[1].onopen?.();
		answer({ status: 401 });
		await jest.advanceTimersByTimeAsync(0);
		expect(sockets).toHaveLength(2);
		expect(service.isUserConnected('user')).toBe(true);
		expect(sockets[1].close).not.toHaveBeenCalled();
	});

	it('allows logging back in with the same token after explicit disconnect', async () => {
		await service.connect('token', 'user');
		sockets[0].onerror?.();
		service.disconnectAll();
		await service.connect('token', 'user');
		sockets[1].onopen?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(2);
		expect(service.isUserConnected('user')).toBe(true);
	});

	it('keeps retry delays independent and preserves the active user during background reconnect', async () => {
		await service.connect('token-a', 'a');
		await service.connect('token-b', 'b');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		sockets[2].onerror?.();
		sockets[1].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(4);
		expect(sockets[3].url).toContain('token-b');
		await jest.advanceTimersByTimeAsync(500);
		expect(sockets).toHaveLength(5);
		expect(sockets[4].url).toContain('token-a');
		expect(service.getCurrentActiveUserId()).toBe('b');
	});

	it('preserves channel filtering and notifications across reconnect', async () => {
		await service.connect('token', 'user');
		window.location.pathname = '/chat/clans/1/channels/current';
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		sockets[1].onopen?.();
		await sockets[1].onmessage?.({ data: JSON.stringify({ channel_id: 'current', title: 'Here', message: 'hello' }) });
		expect(notificationMock).not.toHaveBeenCalled();
		await sockets[1].onmessage?.({ data: JSON.stringify({ channel_id: 'other', title: 'Elsewhere', message: 'hello' }) });
		expect(notificationMock).toHaveBeenCalledTimes(1);
		service.disconnectAll();
		expect(notificationMock.mock.results[0].value.close).toHaveBeenCalledTimes(1);
	});

	describe('with the payload format sent by Gotify', () => {
		const DM_ID = '2048775833006379008';
		const CHANNEL_ID = '1840651254099873793';
		const SENDER_ID = '1840651254099873795';
		const USER_ID = '1840651254099873797';
		const DM_PATH = `/chat/direct/message/${DM_ID}/3`;
		const CHANNEL_PATH = `/chat/clans/1840651254099873799/channels/${CHANNEL_ID}`;

		const directFrame = (channelId: string, senderId = SENDER_ID, message = 'hello') =>
			`{"id":0,"channel_id":${channelId},"message":${JSON.stringify(message)},"title":"Peer","sender_id":${senderId},"extras":{"channel":"${channelId}","topic":"0","sender":"${senderId}"}}`;
		const mentionFrame = (channelId: string, topicId = '0') =>
			`{"id":0,"appid":20318,"message":"hi","title":"Peer","extras":{"channel":"${channelId}","topic":"${topicId}","sender":"${SENDER_ID}"}}`;

		const receive = async (pathname: string, data: string) => {
			window.location.pathname = pathname;
			await service.connect('token', USER_ID);
			sockets[0].onopen?.();
			await sockets[0].onmessage?.({ data });
		};

		it.each([
			['a direct message', DM_PATH, directFrame(DM_ID)],
			['a channel message', CHANNEL_PATH, directFrame(CHANNEL_ID)],
			['a mention without channel_id', CHANNEL_PATH, mentionFrame(CHANNEL_ID)],
			['a mention with channel_id 0', CHANNEL_PATH, mentionFrame(CHANNEL_ID).replace('"id":0', '"channel_id":0')],
			['our own message', '/chat/direct/friends', directFrame(DM_ID, USER_ID)]
		])('stays silent for %s', async (_name, pathname, frame) => {
			await receive(pathname, frame);
			expect(notificationMock).not.toHaveBeenCalled();
		});

		it.each([
			['a direct message after leaving for the friends page', '/chat/direct/friends', directFrame(DM_ID)],
			['a channel whose id rounds to the same number', CHANNEL_PATH, directFrame('1840651254099873794')],
			['a mention in another channel', CHANNEL_PATH, mentionFrame(DM_ID)],
			['a mention while a canvas covers the channel', `${CHANNEL_PATH}/canvas/5`, mentionFrame(CHANNEL_ID)]
		])('notifies for %s', async (_name, pathname, frame) => {
			await receive(pathname, frame);
			expect(notificationMock).toHaveBeenCalledTimes(1);
		});

		it.each([
			['a channel mention', mentionFrame(CHANNEL_ID), '0'],
			['a topic mention', mentionFrame(CHANNEL_ID, '2088098374732484608'), '2088098374732484608']
		])('asks the app whether %s is visible', async (_name, frame, topicId) => {
			const resolver = jest.fn(() => false);
			service.setOnScreenResolver(resolver);
			await receive(CHANNEL_PATH, frame);
			expect(resolver).toHaveBeenCalledWith(CHANNEL_ID, topicId);
			expect(notificationMock).toHaveBeenCalledTimes(1);
			resolver.mockReturnValue(true);
			await sockets[0].onmessage?.({ data: frame });
			expect(notificationMock).toHaveBeenCalledTimes(1);
		});

		it('notifies when the chat is not mounted', async () => {
			service.setOnScreenResolver(null);
			await receive(DM_PATH, directFrame(DM_ID));
			expect(notificationMock).toHaveBeenCalledTimes(1);
		});

		it('notifies when the window is not focused', async () => {
			mockIsBackground = true;
			await receive(DM_PATH, directFrame(DM_ID));
			expect(notificationMock).toHaveBeenCalledTimes(1);
		});

		it('keeps the full channel id and leaves the message text untouched', async () => {
			const message = `{"channel_id":${CHANNEL_ID}}`;
			await receive('/chat/direct/friends', directFrame(DM_ID, SENDER_ID, message));
			expect(notificationMock).toHaveBeenCalledWith('Peer', expect.objectContaining({ body: message, tag: DM_ID }));
		});
	});

	it('uses the sender public key and connection user to decrypt after reconnect', async () => {
		const senderPublicKey = {} as PublicKeyMaterial;
		const resolvePublicKey = jest.fn().mockResolvedValue(senderPublicKey);
		service.setE2eeSenderPublicKeyResolver(resolvePublicKey);
		jest.mocked(MessageCrypt.mapE2EEcontent).mockResolvedValue('decrypted message');
		await service.connect('token', 'receiver');
		sockets[0].onerror?.();
		await jest.advanceTimersByTimeAsync(500);
		sockets[1].onopen?.();
		await sockets[1].onmessage?.({
			data: JSON.stringify({ title: 'Message', message: 'encrypted', sender_id: 'sender', extras: { e2eemess: 'true' } })
		});

		expect(resolvePublicKey).toHaveBeenCalledWith('sender');
		expect(MessageCrypt.mapE2EEcontent).toHaveBeenCalledWith('encrypted', 'receiver', true, senderPublicKey, 'sender');
		expect(notificationMock).toHaveBeenCalledWith('Message', expect.objectContaining({ body: 'decrypted message' }));
	});

	it('ignores a sender public key that arrives after logout', async () => {
		let resolvePublicKey!: (key: PublicKeyMaterial) => void;
		service.setE2eeSenderPublicKeyResolver(() => new Promise((resolve) => (resolvePublicKey = resolve)));
		await service.connect('token', 'receiver');
		sockets[0].onopen?.();
		const message = sockets[0].onmessage?.({
			data: JSON.stringify({ message: 'encrypted', sender_id: 'sender', extras: { e2eemess: 'true' } })
		});
		service.disconnectAll();
		resolvePublicKey({} as PublicKeyMaterial);
		await message;

		expect(MessageCrypt.mapE2EEcontent).not.toHaveBeenCalled();
		expect(notificationMock).not.toHaveBeenCalled();
	});

	it('does not show a decrypted message after logout', async () => {
		let decrypt!: (message: string) => void;
		jest.mocked(MessageCrypt.mapE2EEcontent).mockReturnValue(new Promise((resolve) => (decrypt = resolve)));
		await service.connect('token', 'user');
		sockets[0].onopen?.();
		const message = sockets[0].onmessage?.({ data: JSON.stringify({ message: 'encrypted', extras: { e2eemess: 'true' } }) });
		service.disconnectAll();
		decrypt('secret');
		await message;
		expect(notificationMock).not.toHaveBeenCalled();
	});

	it('keeps the ping watchdog alive on ping and reconnects once when it expires', async () => {
		await service.connect('token', 'user');
		sockets[0].onopen?.();
		await jest.advanceTimersByTimeAsync(59000);
		await sockets[0].onmessage?.({ data: JSON.stringify('ping') });
		expect(sockets[0].send).toHaveBeenCalledWith('pong');
		await jest.advanceTimersByTimeAsync(59999);
		expect(sockets).toHaveLength(1);
		await jest.advanceTimersByTimeAsync(501);
		expect(sockets).toHaveLength(2);
		expect(sockets[0].close).toHaveBeenCalledTimes(1);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

type MockNotificationInstance = {
	close: jest.Mock;
	onclick: ((event: { preventDefault: () => void }) => void) | null;
};

type GlobalWithBrowser = {
	window?: unknown;
	Notification?: unknown;
	WebSocket?: unknown;
	localStorage?: unknown;
};

describe('MezonNotificationService pushNotification fallback', () => {
	const globalObj = globalThis as unknown as GlobalWithBrowser;
	let originalWindow: unknown;
	let originalNotification: unknown;
	let originalLocalStorage: unknown;
	let createdNotifications: MockNotificationInstance[];
	let mockWindow: {
		Notification: unknown;
		focus: jest.Mock;
		open: jest.Mock;
		location: { origin: string; href: string };
	};

	beforeEach(() => {
		originalWindow = globalObj.window;
		originalNotification = globalObj.Notification;
		originalLocalStorage = globalObj.localStorage;
		createdNotifications = [];

		class MockNotification {
			close = jest.fn();
			onclick: ((event: { preventDefault: () => void }) => void) | null = null;
			constructor(_title: string, _options?: unknown) {
				createdNotifications.push(this);
			}
		}

		mockWindow = {
			Notification: MockNotification,
			focus: jest.fn(),
			open: jest.fn(() => null),
			location: {
				origin: 'https://mezon.ai',
				href: 'https://mezon.ai/'
			}
		};

		globalObj.window = mockWindow;
		globalObj.Notification = MockNotification;
		globalObj.localStorage = {
			getItem: () => null
		};
	});

	afterEach(() => {
		if (originalWindow === undefined) {
			delete globalObj.window;
		} else {
			globalObj.window = originalWindow;
		}
		if (originalNotification === undefined) {
			delete globalObj.Notification;
		} else {
			globalObj.Notification = originalNotification;
		}
		if (originalLocalStorage === undefined) {
			delete globalObj.localStorage;
		} else {
			globalObj.localStorage = originalLocalStorage;
		}
	});

	const triggerFallbackClick = (link: string) => {
		const service = new MezonNotificationService();
		service.pushNotification('Title', 'Body', '', link);
		expect(createdNotifications).toHaveLength(1);
		const event = { preventDefault: jest.fn() };
		createdNotifications[0].onclick?.(event);
		expect(event.preventDefault).toHaveBeenCalled();
		expect(mockWindow.open).toHaveBeenCalledWith('', '_self');
	};

	it('navigates on current origin with path, search, and hash for cross-origin links', () => {
		triggerFallbackClick('https://evil.example/chat/clans/1?tab=2#msg-9');
		expect(mockWindow.location.href).toBe('https://mezon.ai/chat/clans/1?tab=2#msg-9');
	});

	it('preserves same-origin URL when navigating in fallback', () => {
		triggerFallbackClick('https://mezon.ai/chat/direct/42?a=1#b');
		expect(mockWindow.location.href).toBe('https://mezon.ai/chat/direct/42?a=1#b');
	});

	it('keeps current origin when link has a protocol-relative path', () => {
		triggerFallbackClick('https://evil.example//other.example/path');
		expect(mockWindow.location.href).toBe('https://mezon.ai//other.example/path');
	});

	it.each([['javascript', 'alert(1)'].join(':'), 'not-a-url'])('ignores unsafe or invalid link %p', (link) => {
		triggerFallbackClick(link);
		expect(mockWindow.location.href).toBe('https://mezon.ai/');
	});
});
