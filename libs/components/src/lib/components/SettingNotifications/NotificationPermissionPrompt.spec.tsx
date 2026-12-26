/** @jest-environment jsdom */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NotificationPermissionPrompt } from './NotificationPermissionPrompt';
import SettingNotifications from './index';

const mockDispatch = jest.fn();
const requestPermission = jest.fn<() => Promise<NotificationPermission>>();
const notifications = { permission: 'default' as NotificationPermission, requestPermission };

jest.mock(
	'@mezon/store',
	() => ({
		useAppDispatch: () => mockDispatch,
		fcmActions: { connectNotificationService: () => 'connect' }
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { focus: 'focus' } }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('@mezon/utils', () => ({ generateE2eId: (id: string) => id }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

beforeEach(() => {
	notifications.permission = 'default';
	Object.defineProperty(window, 'Notification', { configurable: true, value: notifications });
});

afterEach(() => {
	cleanup();
	sessionStorage.clear();
	Reflect.deleteProperty(window, 'Notification');
	Reflect.deleteProperty(navigator, 'userActivation');
	jest.resetAllMocks();
});

it('waits for Enable and connects once after the browser grants permission', async () => {
	requestPermission.mockImplementation(async () => (notifications.permission = 'granted'));
	render(<NotificationPermissionPrompt />);
	const enable = screen.getByRole('button', { name: 'enable' });
	expect(requestPermission).not.toHaveBeenCalled();
	fireEvent.click(enable);
	fireEvent.click(enable);
	expect(requestPermission).toHaveBeenCalledTimes(1);
	expect(mockDispatch).not.toHaveBeenCalled();
	await waitFor(() => expect(mockDispatch).toHaveBeenCalledWith('connect'));
	expect(mockDispatch).toHaveBeenCalledTimes(1);
	expect(screen.queryByRole('complementary')).toBeNull();
});

it.each(['granted', 'denied'] as const)('skips the prompt when permission is %s', (permission) => {
	notifications.permission = permission;
	render(<NotificationPermissionPrompt />);
	expect(screen.queryByRole('button')).toBeNull();
	expect(requestPermission).not.toHaveBeenCalled();
});

it('skips browsers without notification support', () => {
	Reflect.deleteProperty(window, 'Notification');
	render(<NotificationPermissionPrompt />);
	expect(screen.queryByRole('button')).toBeNull();
});

it('rechecks permission when the user returns from another tab', () => {
	render(<NotificationPermissionPrompt />);
	notifications.permission = 'denied';
	fireEvent.focus(window);
	expect(screen.queryByRole('button')).toBeNull();
	expect(requestPermission).not.toHaveBeenCalled();
});

it('connects without asking again if permission changed just before the click', () => {
	render(<NotificationPermissionPrompt />);
	notifications.permission = 'granted';
	fireEvent.click(screen.getByRole('button', { name: 'enable' }));
	expect(requestPermission).not.toHaveBeenCalled();
	expect(mockDispatch).toHaveBeenCalledWith('connect');
	expect(screen.queryByRole('button')).toBeNull();
});

it('remembers dismissal in this tab without blocking the Settings button', async () => {
	const view = render(<NotificationPermissionPrompt />);
	fireEvent.click(screen.getByRole('button', { name: 'close' }));
	view.unmount();
	render(<NotificationPermissionPrompt />);
	expect(screen.queryByRole('button')).toBeNull();
	expect(requestPermission).not.toHaveBeenCalled();
	render(<SettingNotifications menuIsOpen={false} />);
	requestPermission.mockImplementation(async () => (notifications.permission = 'granted'));
	fireEvent.click(screen.getByRole('button', { name: 'notification:enablePushNotifications' }));
	await waitFor(() => expect(mockDispatch).toHaveBeenCalledWith('connect'));
});

it('hides both actions when the user blocks notifications in Settings', async () => {
	requestPermission.mockImplementation(async () => (notifications.permission = 'denied'));
	render(
		<>
			<NotificationPermissionPrompt />
			<SettingNotifications menuIsOpen={false} />
		</>
	);
	fireEvent.click(screen.getByRole('button', { name: 'notification:enablePushNotifications' }));
	await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
	expect(mockDispatch).not.toHaveBeenCalled();
});

it('allows retry after the browser prompt is dismissed without connecting', async () => {
	requestPermission.mockResolvedValue('default');
	render(<NotificationPermissionPrompt />);
	const enable = screen.getByRole('button', { name: 'enable' });
	fireEvent.click(enable);
	await waitFor(() => expect(enable.hasAttribute('disabled')).toBe(false));
	expect(requestPermission).toHaveBeenCalledTimes(1);
	expect(mockDispatch).not.toHaveBeenCalled();
});

it('does not ask without an active user gesture', () => {
	Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { isActive: false } });
	render(<NotificationPermissionPrompt />);
	fireEvent.click(screen.getByRole('button', { name: 'enable' }));
	expect(requestPermission).not.toHaveBeenCalled();
});
