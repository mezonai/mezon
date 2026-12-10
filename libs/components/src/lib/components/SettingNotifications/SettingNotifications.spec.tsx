/** @jest-environment jsdom */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SettingNotifications from './index';

const mockDispatch = jest.fn();

jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		fcmActions: { connectNotificationService: () => ({ type: 'test/connectNotifications' }) }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../utils/src/lib/noti/notificationPermission'),
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const originalNotification = Object.getOwnPropertyDescriptor(window, 'Notification');
const requestPermission = jest.fn<() => Promise<NotificationPermission>>();
const enableButton = () => screen.getByRole('button', { name: 'notification:enablePushNotifications' }) as HTMLButtonElement;

beforeEach(() => {
	mockDispatch.mockClear();
	requestPermission.mockReset().mockResolvedValue('granted');
	Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'default', requestPermission } });
});

afterEach(() => {
	if (originalNotification) Object.defineProperty(window, 'Notification', originalNotification);
	else Reflect.deleteProperty(window, 'Notification');
});

it.each(['granted', 'denied'] as const)('handles a %s click result in browsers without userActivation', async (permission) => {
	expect(navigator.userActivation).toBeUndefined();
	requestPermission.mockResolvedValue(permission);
	render(<SettingNotifications menuIsOpen={false} />);
	expect(requestPermission).not.toHaveBeenCalled();
	expect(mockDispatch).not.toHaveBeenCalled();
	fireEvent.click(enableButton());
	expect(requestPermission).toHaveBeenCalledTimes(1);
	await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
	if (permission === 'denied') expect(screen.getByRole('status').textContent).toBe('notification:permissionRequest.permissionDenied');
	expect(mockDispatch.mock.calls).toEqual(permission === 'granted' ? [[{ type: 'test/connectNotifications' }]] : []);
});

it('allows retrying if the browser dismisses or rejects the permission prompt', async () => {
	requestPermission.mockRejectedValueOnce(new Error('Permission dismissed'));
	render(<SettingNotifications menuIsOpen={false} />);
	fireEvent.click(enableButton());
	expect(enableButton().disabled).toBe(true);
	await waitFor(() => expect(enableButton().disabled).toBe(false));
	expect(mockDispatch).not.toHaveBeenCalled();
	fireEvent.click(enableButton());
	await waitFor(() => expect(mockDispatch).toHaveBeenCalledTimes(1));
});

it('does not offer a permission prompt in a browser without Notifications', () => {
	Reflect.deleteProperty(window, 'Notification');
	render(<SettingNotifications menuIsOpen={false} />);
	expect(screen.queryByRole('button')).toBeNull();
	expect(screen.getByRole('checkbox')).toBeTruthy();
});
