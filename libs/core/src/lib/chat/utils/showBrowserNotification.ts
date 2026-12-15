function waitForActiveWorker(registration: ServiceWorkerRegistration): Promise<boolean> {
	if (registration.active) return Promise.resolve(true);

	const worker = registration.installing ?? registration.waiting;
	if (!worker) return Promise.resolve(false);

	return new Promise((resolve) => {
		const finish = (active: boolean) => {
			clearTimeout(timeout);
			worker.removeEventListener('statechange', onStateChange);
			resolve(active);
		};
		const onStateChange = () => {
			if (worker.state === 'activated') finish(true);
			if (worker.state === 'redundant') finish(false);
		};
		// A failed installation must not prevent the caller from showing its fallback toast.
		const timeout = setTimeout(() => finish(false), 5000);
		worker.addEventListener('statechange', onStateChange);
		onStateChange();
	});
}

export async function showBrowserNotification(title: string, options: NotificationOptions): Promise<boolean> {
	if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
		return false;
	}

	try {
		const serviceWorker = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
		if (serviceWorker) {
			const registration =
				(await serviceWorker.getRegistration('/chat/')) ?? (await serviceWorker.register('/chat/notification-sw.js', { scope: '/chat/' }));
			if (typeof registration.showNotification === 'function' && (await waitForActiveWorker(registration))) {
				await registration.showNotification(title, options);
				return true;
			}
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
