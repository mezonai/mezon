/* eslint-env serviceworker, es2020 */

globalThis.addEventListener('install', (event) => {
	event.waitUntil(globalThis.skipWaiting());
});

globalThis.addEventListener('activate', (event) => {
	event.waitUntil(globalThis.clients.claim());
});

globalThis.addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(
		globalThis.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
			const chatWindow = clients.find((client) => client.url.startsWith(globalThis.registration.scope));
			return chatWindow ? chatWindow.focus() : globalThis.clients.openWindow(globalThis.registration.scope);
		})
	);
});
