import { MezonNotificationService } from './notification';

jest.mock('mezon-js', () => ({ safeJSONParse: jest.fn((v: string) => JSON.parse(v)) }), { virtual: true });
jest.mock('../e2ee', () => ({ MessageCrypt: { mapE2EEcontent: jest.fn() } }));
jest.mock('../hooks/useBackgroundMode', () => ({ isBackgroundModeActive: jest.fn(() => false) }));
jest.mock('../types', () => ({ EUserStatus: { DO_NOT_DISTURB: 'DO_NOT_DISTURB' } }));

type MockSocket = {
	url: string;
	onopen: ((event: unknown) => void) | null;
	onmessage: ((event: MessageEvent<string>) => void) | null;
	onerror: (() => void) | null;
	onclose: (() => void) | null;
	close: jest.Mock;
	send: jest.Mock;
};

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

describe('MezonNotificationService reconnect after logout', () => {
	const globals = globalThis as unknown as GlobalWithBrowser;
	const savedWindow = globals.window;
	const savedNotification = globals.Notification;
	const savedWebSocket = globals.WebSocket;

	let service: MezonNotificationService;
	let sockets: MockSocket[];
	let wsCtor: jest.Mock;

	beforeEach(() => {
		jest.useFakeTimers();
		sockets = [];
		const notificationMock = Object.assign(jest.fn(), {
			permission: 'granted',
			requestPermission: jest.fn(async () => 'granted')
		});
		globals.Notification = notificationMock;
		globals.window = { Notification: notificationMock };
		wsCtor = jest.fn((url: string) => {
			const sock: MockSocket = {
				url,
				onopen: null,
				onmessage: null,
				onerror: null,
				onclose: null,
				close: jest.fn(),
				send: jest.fn()
			};
			sockets.push(sock);
			return sock;
		});
		globals.WebSocket = wsCtor;
		service = new MezonNotificationService();
	});

	afterEach(() => {
		service.disconnectAll();
		globals.window = savedWindow;
		globals.Notification = savedNotification;
		globals.WebSocket = savedWebSocket;
		jest.useRealTimers();
	});

	it('does not reconnect after disconnectAll when an error scheduled a reconnect', async () => {
		await service.connect('token-1', 'user-1');
		expect(wsCtor).toHaveBeenCalledTimes(1);

		sockets[0].onerror?.();
		service.disconnectAll();

		jest.advanceTimersByTime(60000);
		await Promise.resolve();

		expect(wsCtor).toHaveBeenCalledTimes(1);
	});

	it('does not reconnect after disconnect when an error scheduled a reconnect', async () => {
		await service.connect('token-1', 'user-1');
		expect(wsCtor).toHaveBeenCalledTimes(1);

		sockets[0].onerror?.();
		service.disconnect('user-1');

		jest.advanceTimersByTime(60000);
		await Promise.resolve();

		expect(wsCtor).toHaveBeenCalledTimes(1);
	});

	it('reconnects after onerror when still connected', async () => {
		await service.connect('token-1', 'user-1');
		expect(wsCtor).toHaveBeenCalledTimes(1);

		sockets[0].onerror?.();

		jest.advanceTimersByTime(1000);
		await Promise.resolve();

		expect(wsCtor).toHaveBeenCalledTimes(2);
	});

	it('does not open a WebSocket if disconnectAll is called while awaiting notification permission', async () => {
		let resolvePermission: ((value: string) => void) | undefined;
		const pendingPermission = new Promise<string>((resolve) => {
			resolvePermission = resolve;
		});
		const notificationMock = globals.Notification as {
			permission: string;
			requestPermission: jest.Mock;
		};
		notificationMock.permission = 'default';
		notificationMock.requestPermission.mockReturnValueOnce(pendingPermission);

		const connectPromise = service.connect('token-1', 'user-1');
		service.disconnectAll();
		resolvePermission?.('granted');
		await connectPromise;

		expect(wsCtor).not.toHaveBeenCalled();
	});
});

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
