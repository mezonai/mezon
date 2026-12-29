/* global globalThis */
(function () {
	let initialized = false;
	const listeners = [];

	function toU8(v) {
		return v instanceof Uint8Array ? v : new Uint8Array(v);
	}

	function post(type, payload) {
		window.parent.postMessage({ type, payload }, '*');
	}

	window.addEventListener('error', (ev) => {
		post('mezon:capp:runtime-error', {
			message: ev && ev.message ? String(ev.message) : 'Script error'
		});
	});

	window.addEventListener('unhandledrejection', (ev) => {
		const r = ev && ev.reason;
		post('mezon:capp:runtime-error', {
			message: r && r.message ? String(r.message) : String(r || 'Unhandled rejection')
		});
	});

	window.addEventListener('message', (ev) => {
		if (ev.source !== window.parent || !ev.data) return;
		if (ev.data.type === 'mezon:capp:ping') {
			if (!initialized) {
				post('mezon:capp:sandbox-ready', { ok: true });
			}
			return;
		}
		if (ev.data.type === 'mezon:capp:init' && !initialized && ev.data.payload && typeof ev.data.payload === 'object') {
			initialized = true;
			const init = ev.data.payload;
			const bridge = Object.freeze({
				appId: String(init.appId || ''),
				postCommit: (b) => post('mezon:capp:commit', toU8(b)),
				postSurface2d: (b) => post('mezon:capp:surface2d', toU8(b)),
				postCapCall: (b) => post('mezon:capp:cap-call', toU8(b)),
				postCapCancel: (b) => post('mezon:capp:cap-cancel', toU8(b)),
				onHostMessage: (fn) => {
					if (typeof fn !== 'function') {
						return () => undefined;
					}
					listeners.push(fn);
					return () => {
						const idx = listeners.indexOf(fn);
						if (idx >= 0) listeners.splice(idx, 1);
					};
				}
			});
			Object.defineProperty(globalThis, '__MEZON_CAPP__', {
				value: bridge,
				writable: false,
				configurable: false
			});

			const blob = new Blob([String(init.entrySource || '')], { type: 'text/javascript' });
			const blobUrl = URL.createObjectURL(blob);
			const script = document.createElement('script');
			if (init.isModule) {
				script.type = 'module';
			}
			script.onload = () => {
				URL.revokeObjectURL(blobUrl);
			};
			script.onerror = () => {
				URL.revokeObjectURL(blobUrl);
				post('mezon:capp:runtime-error', { message: 'Failed to execute app entry script' });
			};
			script.src = blobUrl;
			document.body.appendChild(script);
			return;
		}
		if (ev.data.type === 'mezon:capp:host-msg' && ev.data.payload) {
			const bytes = toU8(ev.data.payload);
			for (let i = 0; i < listeners.length; i++) {
				try {
					listeners[i](bytes);
				} catch {
					// ignore sandbox listener errors
				}
			}
		}
	});

	post('mezon:capp:sandbox-ready', { ok: true });
})();
