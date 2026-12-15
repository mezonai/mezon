import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { notificationService } from '@mezon/utils';
import type { ReactElement } from 'react';
import { useNotificationDisconnect } from './useNotificationManagement';

jest.mock('@mezon/utils', () => ({ notificationService: { isActive: false, disconnectAll: jest.fn() } }), { virtual: true });

type TestRenderer = { update: (element: ReactElement) => void; unmount: () => void };
const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

function NotificationLifecycle({ isLogin }: { isLogin: boolean }) {
	useNotificationDisconnect(isLogin);
	return null;
}

describe('notification cleanup on logout', () => {
	let renderer: TestRenderer | undefined;

	beforeEach(() => {
		jest.clearAllMocks();
	});

	afterEach(() => {
		act(() => renderer?.unmount());
	});

	it('cleans up reconnecting connections even when no socket is active', () => {
		act(() => {
			renderer = create(<NotificationLifecycle isLogin />);
		});
		expect(notificationService.disconnectAll).not.toHaveBeenCalled();

		act(() => {
			renderer?.update(<NotificationLifecycle isLogin={false} />);
		});
		expect(notificationService.disconnectAll).toHaveBeenCalledTimes(1);
	});

	it('cleans up pending connections when mounted while logged out', () => {
		act(() => {
			renderer = create(<NotificationLifecycle isLogin={false} />);
		});
		expect(notificationService.disconnectAll).toHaveBeenCalledTimes(1);

		act(() => {
			renderer?.update(<NotificationLifecycle isLogin />);
		});
		expect(notificationService.disconnectAll).toHaveBeenCalledTimes(1);
	});
});
