/* global */
(function () {
	const inner = document.getElementById('capp-sandbox-inner');
	const HOST_TO_INNER = new Set(['mezon:capp:ping', 'mezon:capp:heartbeat', 'mezon:capp:lifecycle', 'mezon:capp:init', 'mezon:capp:host-msg']);
	const INNER_TO_HOST = new Set([
		'mezon:capp:sandbox-ready',
		'mezon:capp:mounted',
		'mezon:capp:unmounted',
		'mezon:capp:heartbeat-ack',
		'mezon:capp:runtime-error',
		'mezon:capp:commit',
		'mezon:capp:surface2d',
		'mezon:capp:cap-call',
		'mezon:capp:cap-cancel',
		'mezon:capp:log'
	]);

	let innerLoadCount = 0;
	let innerReady = false;
	let initForwarded = false;
	let closed = false;

	function closeRelay(notifyHost) {
		if (closed) return;
		closed = true;
		if (inner && inner.parentNode) {
			try {
				inner.parentNode.removeChild(inner);
			} catch {
				// ignore teardown errors
			}
		}
		if (notifyHost) {
			try {
				window.parent.postMessage({ type: 'mezon:capp:sandbox-navigated', payload: { reason: 'inner-reload' } }, '*');
			} catch {
				// ignore postMessage errors during teardown
			}
		}
	}

	if (!inner) {
		closeRelay(true);
		return;
	}

	inner.addEventListener('load', () => {
		innerLoadCount += 1;
		if (innerLoadCount > 1) {
			closeRelay(true);
			return;
		}
		if (!closed && !innerReady && !initForwarded && inner.contentWindow) {
			try {
				inner.contentWindow.postMessage({ type: 'mezon:capp:ping' }, '*');
			} catch {
				// ignore startup ping errors
			}
		}
	});

	window.addEventListener('message', (ev) => {
		if (closed || !ev.data || typeof ev.data !== 'object' || typeof ev.data.type !== 'string') {
			return;
		}
		const msgType = ev.data.type;

		if (ev.source === window.parent) {
			if (!HOST_TO_INNER.has(msgType)) return;
			if (msgType === 'mezon:capp:ping') {
				if (initForwarded) return;
				if (innerReady) {
					window.parent.postMessage({ type: 'mezon:capp:sandbox-ready', payload: { ok: true, pong: true } }, '*');
					return;
				}
			}
			if (msgType === 'mezon:capp:init') {
				if (initForwarded) return;
				initForwarded = true;
			}
			if (inner.contentWindow) {
				inner.contentWindow.postMessage({ type: msgType, payload: ev.data.payload }, '*');
			}
			return;
		}

		if (inner.contentWindow && ev.source === inner.contentWindow) {
			if (ev.origin !== 'null' && ev.origin !== '') {
				closeRelay(true);
				return;
			}
			if (!INNER_TO_HOST.has(msgType)) return;
			if (msgType === 'mezon:capp:sandbox-ready') {
				if (initForwarded) {
					closeRelay(true);
					return;
				}
				if (innerReady) {
					return;
				}
				innerReady = true;
			}
			const payload = ev.data.payload;
			if (payload instanceof Uint8Array && payload.byteOffset === 0 && payload.byteLength === payload.buffer.byteLength) {
				try {
					window.parent.postMessage({ type: msgType, payload }, '*', [payload.buffer]);
					return;
				} catch {
					// Fallback for mocks that do not accept transfer lists.
				}
			}
			window.parent.postMessage({ type: msgType, payload }, '*');
		}
	});

	if (inner.contentWindow) {
		try {
			inner.contentWindow.postMessage({ type: 'mezon:capp:ping' }, '*');
		} catch {
			// ignore initial ping errors before inner frame is ready
		}
	}
})();
