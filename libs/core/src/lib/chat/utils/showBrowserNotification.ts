export async function showBrowserNotification(title: string, options: NotificationOptions): Promise<boolean> {
	if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
		return false;
	}

	try {
		// Unlike getRegistration(), serviceWorker.ready can wait forever when no worker is installed.
		const registration = typeof navigator !== 'undefined' ? await navigator.serviceWorker?.getRegistration() : undefined;
		if (registration?.active && typeof registration.showNotification === 'function') {
			await registration.showNotification(title, options);
			return true;
		}
	} catch {
		// Desktop notifications can still work when the service worker is unavailable.
	}

	try {
		// Mobile browsers may expose Notification but reject its constructor.
		new Notification(title, options);
		return true;
	} catch {
		return false;
	}
}
