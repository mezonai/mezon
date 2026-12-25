import { fcmActions, useAppDispatch } from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import { useSyncExternalStore } from 'react';

// The chat prompt and Settings can be mounted at the same time.
const listeners = new Set<() => void>();
let requesting = false;

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	window.addEventListener(WINDOW_EVENTS.focus, listener);
	return () => {
		listeners.delete(listener);
		window.removeEventListener(WINDOW_EVENTS.focus, listener);
	};
};

const getPermission = () => {
	if (requesting) return 'requesting';
	if (typeof window.Notification?.requestPermission === 'function') return window.Notification.permission;
};

const setRequesting = (value: boolean) => {
	requesting = value;
	listeners.forEach((listener) => listener());
};

export const useNotificationPermission = () => {
	const dispatch = useAppDispatch();
	const permission = useSyncExternalStore(subscribe, getPermission);

	const enableNotifications = async () => {
		if (permission !== 'default' || requesting || navigator.userActivation?.isActive === false) return;
		let current = window.Notification?.permission;
		setRequesting(true);
		try {
			if (current === 'default') current = await window.Notification.requestPermission();
		} catch {
			current = window.Notification?.permission;
		} finally {
			setRequesting(false);
		}
		if (current === 'granted') void dispatch(fcmActions.connectNotificationService());
	};

	return { canRequest: permission === 'default' || permission === 'requesting', requesting: permission === 'requesting', enableNotifications };
};
