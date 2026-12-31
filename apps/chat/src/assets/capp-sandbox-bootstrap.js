/* global globalThis */
(function () {
	let initialized = false;
	let mountedInstance = null;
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
				post('mezon:capp:sandbox-ready', { ok: true, pong: true });
			}
			return;
		}
		if (ev.data.type === 'mezon:capp:heartbeat') {
			post('mezon:capp:heartbeat-ack', ev.data.payload ?? { ok: true });
			return;
		}
		if (ev.data.type === 'mezon:capp:lifecycle' && ev.data.payload && typeof ev.data.payload === 'object') {
			const action = ev.data.payload.action;
			const rt = mountedInstance && mountedInstance.runtime;
			if (action === 'suspend' && rt && typeof rt.triggerSuspend === 'function') {
				Promise.resolve(rt.triggerSuspend()).catch(() => undefined);
			} else if (action === 'resume' && rt) {
				if (typeof rt.triggerResume === 'function') rt.triggerResume();
				if (typeof rt.flushNow === 'function') rt.flushNow();
			} else if (action === 'unmount') {
				if (rt && typeof rt.triggerUnmount === 'function') {
					Promise.resolve(rt.triggerUnmount()).catch(() => undefined);
				}
				if (mountedInstance && typeof mountedInstance.dispose === 'function') {
					try {
						mountedInstance.dispose();
					} catch {
						// ignore dispose errors
					}
				}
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

			const rawSource = String(init.entrySource || '');
			const runnableSource = init.isModule ? rawSource : `(function () {\n${rawSource}\n})();`;
			const blob = new Blob([runnableSource], { type: 'text/javascript' });
			const blobUrl = URL.createObjectURL(blob);
			const script = document.createElement('script');
			if (init.isModule) {
				script.type = 'module';
			}
			script.onload = () => {
				URL.revokeObjectURL(blobUrl);
				if (typeof globalThis.__MEZON_MOUNT__ === 'function') {
					try {
						const mounted = globalThis.__MEZON_MOUNT__({
							instanceId: String(init.instanceId || init.appId || 'web-instance'),
							platform: 'web',
							hostVersion: String(init.hostVersion || '2.4.0'),
							supportedFeatures: Array.isArray(init.supportedFeatures) ? init.supportedFeatures : [],
							user: {
								scopedId: String(init.userId || '0'),
								displayName: String(init.displayName || 'Mezon User')
							},
							channel: {
								scopedId: String(init.channelId || ''),
								type: 'channel'
							},
							...(init.initialHost && typeof init.initialHost === 'object' ? { initialHost: init.initialHost } : {}),
							bridge: {
								sendCommit: (b) => bridge.postCommit(b),
								sendCapCall: (b) => bridge.postCapCall(b),
								sendSurfaceFrame: (b) => bridge.postSurface2d(b)
							}
						});
						mountedInstance = mounted || null;
						bridge.onHostMessage((bytes) => {
							if (mounted && mounted.runtime && typeof mounted.runtime.receiveHostMessage === 'function') {
								mounted.runtime.receiveHostMessage(bytes);
							}
						});
						if (mounted && mounted.runtime) {
							if (typeof mounted.runtime.triggerMount === 'function') {
								Promise.resolve(mounted.runtime.triggerMount()).catch((err) => {
									post('mezon:capp:runtime-error', {
										message: err && err.message ? String(err.message) : String(err || 'Mount error')
									});
								});
							}
							if (typeof mounted.runtime.flushNow === 'function') {
								mounted.runtime.flushNow();
							}
						}
					} catch (err) {
						post('mezon:capp:runtime-error', {
							message: err && err.message ? String(err.message) : String(err || 'Mount error')
						});
					}
				}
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
