import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { notificationService } from '@mezon/utils';
import type { ReactElement } from 'react';
import { useNotificationDisconnect } from './useNotificationManagement';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock('mezon-js', () => ({ safeJSONParse: jest.fn((v: string) => JSON.parse(v)) }), { virtual: true });
jest.mock('../../../../../libs/utils/src/lib/e2ee', () => ({ MessageCrypt: { mapE2EEcontent: jest.fn() } }));
jest.mock('../../../../../libs/utils/src/lib/hooks/useBackgroundMode', () => ({ isBackgroundModeActive: jest.fn(() => false) }));
jest.mock('../../../../../libs/utils/src/lib/types', () => ({ EUserStatus: { DO_NOT_DISTURB: 'DO_NOT_DISTURB' } }));
jest.mock('@mezon/utils', () => jest.requireActual<object>('../../../../../libs/utils/src/lib/noti/notification'), { virtual: true });

type MockSocket = {
	url: string;
	onopen: ((event: unknown) => void) | null;
	onmessage: ((event: MessageEvent<string>) => void) | null;
	onerror: (() => void) | null;
	onclose: (() => void) | null;
	close: jest.Mock;
	send: jest.Mock;
};

type GlobalWithBrowser = {
	window?: unknown;
	Notification?: unknown;
	WebSocket?: unknown;
};

const TestHarness = ({ isLogin }: { isLogin: boolean }) => {
	useNotificationDisconnect(isLogin);
	return null;
};

describe('useNotificationDisconnect', () => {
	const globals = globalThis as unknown as GlobalWithBrowser;
	const savedWindow = globals.window;
	const savedNotification = globals.Notification;
	const savedWebSocket = globals.WebSocket;

	let sockets: MockSocket[];
	let wsCtor: jest.Mock;
	let notificationMock: jest.Mock & { permission: string; requestPermission: jest.Mock };
	let disconnectAllSpy: jest.SpiedFunction<typeof notificationService.disconnectAll>;

	beforeEach(() => {
		jest.useFakeTimers();
		sockets = [];
		notificationMock = Object.assign(jest.fn(), {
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
		disconnectAllSpy = jest.spyOn(notificationService, 'disconnectAll');
	});

	afterEach(() => {
		jest.restoreAllMocks();
		notificationService.disconnectAll();
		if (savedWindow === undefined) {
			delete globals.window;
		} else {
			globals.window = savedWindow;
		}
		if (savedNotification === undefined) {
			delete globals.Notification;
		} else {
			globals.Notification = savedNotification;
		}
		if (savedWebSocket === undefined) {
			delete globals.WebSocket;
		} else {
			globals.WebSocket = savedWebSocket;
		}
		jest.useRealTimers();
	});

	it('disconnects and cancels scheduled reconnect on logout when connection is in error state', async () => {
		await notificationService.connect('token-1', 'user-1');
		expect(wsCtor).toHaveBeenCalledTimes(1);

		sockets[0].onopen?.({});
		expect(notificationService.isActive).toBe(true);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TestHarness isLogin={true} />);
		});
		expect(disconnectAllSpy).not.toHaveBeenCalled();

		sockets[0].onerror?.();
		expect(notificationService.isActive).toBe(false);

		act(() => {
			renderer.update(<TestHarness isLogin={false} />);
		});
		expect(disconnectAllSpy).toHaveBeenCalledTimes(1);

		jest.advanceTimersByTime(60000);
		await Promise.resolve();

		expect(wsCtor).toHaveBeenCalledTimes(1);
		expect(sockets[0].close).toHaveBeenCalledTimes(1);

		act(() => {
			renderer.unmount();
		});
	});

	it('disconnects and aborts pending connect on logout while awaiting notification permission', async () => {
		let resolvePermission: ((value: string) => void) | undefined;
		const pendingPermission = new Promise<string>((resolve) => {
			resolvePermission = resolve;
		});
		notificationMock.permission = 'default';
		notificationMock.requestPermission.mockReturnValueOnce(pendingPermission);

		const connectPromise = notificationService.connect('token-1', 'user-1');
		expect(notificationService.isActive).toBe(false);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TestHarness isLogin={false} />);
		});
		expect(disconnectAllSpy).toHaveBeenCalledTimes(1);

		resolvePermission?.('granted');
		await connectPromise;

		expect(wsCtor).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
	});
});
