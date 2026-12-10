/** Call from the click handler before its first await. Older browsers do not expose userActivation. */
export const requestNotificationPermission = async (): Promise<NotificationPermission | undefined> => {
	if (typeof window === 'undefined' || !window.Notification) return undefined;
	if (Notification.permission !== 'default' || navigator.userActivation?.isActive === false) return Notification.permission;

	try {
		return await Notification.requestPermission();
	} catch {
		return Notification.permission;
	}
};
