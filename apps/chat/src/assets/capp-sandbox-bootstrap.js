/* global globalThis */
(function () {
	const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d]; // "\0asm"
	const WASM_PAGE_BYTES = 65_536;
	const DEFAULT_MAX_WASM_BYTES = 4 * 1024 * 1024;
	const DEFAULT_MAX_HEAP_BYTES = 32 * 1024 * 1024;
	const MAX_COMMIT_BYTES = 1024 * 1024;
	const MAX_CAP_CALL_BYTES = 2 * 1024 * 1024;
	const MAX_SURFACE2D_BYTES = 256 * 1024;
	const MAX_LOG_BYTES = 4096;
	const MAX_RANDOM_BYTES = 65_536;
	const MAX_TIMERS = 64;
	const MAX_DELAY_MS = 3_600_000;
	const MIN_INTERVAL_MS = 50;
	const MAX_PENDING_HOST_MSGS = 256;

	const utf8Encoder = new TextEncoder();
	const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
	const startMs = Date.now();
	const timers = new Map();
	const pendingMsgs = [];

	let initialized = false;
	let mounted = false;
	let disposed = false;
	let exportsObj = null;
	let maxHeapBytes = DEFAULT_MAX_HEAP_BYTES;

	function toU8(v) {
		if (v instanceof Uint8Array) return v;
		if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
		return new Uint8Array(v);
	}

	function post(type, payload) {
		window.parent.postMessage({ type, payload }, '*');
	}

	function reportError(err, fallback) {
		const message = err && err.message ? String(err.message) : String(err || fallback || 'Wasm runtime error');
		post('mezon:capp:runtime-error', { message });
	}

	function logLevelName(level) {
		if (level === 0) return 'debug';
		if (level === 2) return 'warn';
		if (level === 3) return 'error';
		return 'info';
	}

	function readUleb32(bytes, end, state) {
		let res = 0;
		let shift = 0;
		while (state.pos < end) {
			const b = bytes[state.pos++];
			if (shift >= 35) {
				throw new Error('Wasm LEB128 overflow');
			}
			res |= (b & 0x7f) << shift;
			if ((b & 0x80) === 0) return res >>> 0;
			shift += 7;
		}
		throw new Error('Unexpected EOF while parsing Wasm LEB128');
	}

	function validateInitialMemoryPages(bytes, maxPages) {
		const state = { pos: 8 };
		while (state.pos < bytes.byteLength) {
			const secId = bytes[state.pos++];
			const secLen = readUleb32(bytes, bytes.byteLength, state);
			if (secLen > bytes.byteLength - state.pos) {
				throw new Error('Wasm section length exceeds binary size');
			}
			const secEnd = state.pos + secLen;
			if (secId === 5) {
				const memState = { pos: state.pos };
				const count = readUleb32(bytes, secEnd, memState);
				if (count > 1) {
					throw new Error('Multiple Wasm memories are not supported');
				}
				for (let i = 0; i < count; i++) {
					if (memState.pos >= secEnd) {
						throw new Error('Truncated Wasm memory limits');
					}
					const flags = bytes[memState.pos++];
					const initPages = readUleb32(bytes, secEnd, memState);
					if ((flags & 0x01) !== 0) {
						const maxDecl = readUleb32(bytes, secEnd, memState);
						if (maxDecl < initPages) {
							throw new Error('Wasm memory max pages < initial pages');
						}
					}
					if (initPages > maxPages) {
						throw new Error(`Wasm initial memory (${initPages} pages) exceeds ceiling (${maxPages} pages)`);
					}
				}
			}
			state.pos = secEnd;
		}
	}

	function readGuestBytes(ptr, len, maxLen) {
		if (disposed || !exportsObj || !exportsObj.memory) return null;
		if (ptr < 0 || len < 0 || len > maxLen) return null;
		if (len === 0) return new Uint8Array(0);
		const buf = exportsObj.memory.buffer;
		if (ptr + len > buf.byteLength) return null;
		return new Uint8Array(buf.slice(ptr, ptr + len));
	}

	function checkMemoryCeiling() {
		if (!exportsObj || !exportsObj.memory) return;
		const size = exportsObj.memory.buffer.byteLength;
		if (size > maxHeapBytes) {
			throw new Error(`Wasm linear memory (${size} bytes) exceeded cap (${maxHeapBytes} bytes)`);
		}
	}

	function allocAndCopy(bytes) {
		if (bytes.byteLength === 0) return 0;
		const ptr = exportsObj.capp_alloc(bytes.byteLength);
		checkMemoryCeiling();
		const buf = exportsObj.memory.buffer;
		if (!Number.isInteger(ptr) || ptr < 0 || ptr + bytes.byteLength > buf.byteLength) {
			throw new Error(`capp_alloc returned out-of-bounds pointer ${ptr}`);
		}
		new Uint8Array(buf, ptr, bytes.byteLength).set(bytes);
		return ptr;
	}

	function dealloc(ptr, len) {
		if (exportsObj && typeof exportsObj.capp_dealloc === 'function' && len > 0) {
			exportsObj.capp_dealloc(ptr, len);
		}
	}

	function clearAllTimers() {
		for (const entry of timers.values()) {
			if (entry.repeat) clearInterval(entry.handle);
			else clearTimeout(entry.handle);
		}
		timers.clear();
	}

	function scheduleTimer(timerId, delayMs, repeat) {
		if (disposed) return false;
		const existing = timers.get(timerId);
		if (existing) {
			if (existing.repeat) clearInterval(existing.handle);
			else clearTimeout(existing.handle);
			timers.delete(timerId);
		} else if (timers.size >= MAX_TIMERS) {
			return false;
		}
		let clamped = Math.min(Math.max(0, delayMs | 0), MAX_DELAY_MS);
		if (repeat) clamped = Math.max(clamped, MIN_INTERVAL_MS);
		const fire = () => {
			if (disposed || !exportsObj) return;
			if (!repeat) timers.delete(timerId);
			try {
				if (typeof exportsObj.capp_on_timer === 'function') {
					exportsObj.capp_on_timer(timerId);
					checkMemoryCeiling();
				}
			} catch (err) {
				reportError(err, 'Wasm timer error');
			}
		};
		const handle = repeat ? setInterval(fire, clamped) : setTimeout(fire, clamped);
		timers.set(timerId, { repeat, handle });
		return true;
	}

	function cancelTimer(timerId) {
		const entry = timers.get(timerId);
		if (!entry) return;
		if (entry.repeat) clearInterval(entry.handle);
		else clearTimeout(entry.handle);
		timers.delete(timerId);
	}

	function deliverHostMessage(bytes) {
		if (disposed || !exportsObj) return;
		const ptr = allocAndCopy(bytes);
		try {
			exportsObj.capp_on_host_message(ptr, bytes.byteLength);
			checkMemoryCeiling();
		} finally {
			dealloc(ptr, bytes.byteLength);
		}
	}

	async function bootWasm(init) {
		if (!init.entryWasmBytes || !(init.entryWasmBytes instanceof Uint8Array || ArrayBuffer.isView(init.entryWasmBytes))) {
			throw new Error('Missing entryWasmBytes for retained Wasm Capp');
		}
		const maxWasmBytes =
			typeof init.maxWasmBytes === 'number' && Number.isFinite(init.maxWasmBytes) && init.maxWasmBytes > 0
				? Math.floor(init.maxWasmBytes)
				: DEFAULT_MAX_WASM_BYTES;
		maxHeapBytes =
			typeof init.maxHeapBytes === 'number' && Number.isFinite(init.maxHeapBytes) && init.maxHeapBytes > 0
				? Math.floor(init.maxHeapBytes)
				: DEFAULT_MAX_HEAP_BYTES;

		const rawBytes = toU8(init.entryWasmBytes);
		if (rawBytes.byteLength < 8 || rawBytes.byteLength > maxWasmBytes) {
			throw new Error(`Invalid Wasm module size (${rawBytes.byteLength} bytes)`);
		}
		for (let i = 0; i < WASM_MAGIC.length; i++) {
			if (rawBytes[i] !== WASM_MAGIC[i]) {
				throw new Error('Missing Core Wasm \\0asm magic header');
			}
		}
		const version = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength).getUint32(4, true);
		if (version !== 1) {
			throw new Error(`Unsupported Core Wasm version: ${version}`);
		}

		const maxPages = Math.max(1, Math.floor(maxHeapBytes / WASM_PAGE_BYTES));
		validateInitialMemoryPages(rawBytes, maxPages);

		const copy = new Uint8Array(rawBytes.byteLength);
		copy.set(rawBytes);
		const mod = await WebAssembly.compile(copy);
		if (disposed) return;

		for (const imp of WebAssembly.Module.imports(mod)) {
			if (imp.module !== 'mezon') {
				throw new Error(`Forbidden Wasm import module '${imp.module}' (only 'mezon' is allowed)`);
			}
		}

		const imports = {
			mezon: {
				send_commit: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_COMMIT_BYTES);
					if (!bytes) return -1;
					post('mezon:capp:commit', bytes);
					return 0;
				},
				send_cap_call: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_CAP_CALL_BYTES);
					if (!bytes) return -1;
					post('mezon:capp:cap-call', bytes);
					return 0;
				},
				send_surface_frame: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_SURFACE2D_BYTES);
					if (!bytes) return -1;
					post('mezon:capp:surface2d', bytes);
					return 0;
				},
				log: (level, ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_LOG_BYTES);
					if (!bytes) return;
					post('mezon:capp:log', {
						level: logLevelName(level),
						message: utf8Decoder.decode(bytes)
					});
				},
				schedule_timer: (timerId, delayMs, repeat) => {
					return scheduleTimer(timerId >>> 0, delayMs, repeat !== 0) ? 1 : 0;
				},
				cancel_timer: (timerId) => {
					cancelTimer(timerId >>> 0);
				},
				random_bytes: (ptr, len) => {
					if (disposed || !exportsObj || !exportsObj.memory) return -1;
					if (ptr < 0 || len < 0 || len > MAX_RANDOM_BYTES) return -1;
					if (len === 0) return 0;
					const buf = exportsObj.memory.buffer;
					if (ptr + len > buf.byteLength) return -1;
					if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== 'function') {
						throw new Error('CSPRNG unavailable');
					}
					globalThis.crypto.getRandomValues(new Uint8Array(buf, ptr, len));
					return len;
				},
				now_ms: () => BigInt(Math.max(0, Date.now() - startMs))
			}
		};

		const instance = await WebAssembly.instantiate(mod, imports);
		if (disposed) return;

		const exp = instance.exports;
		if (!exp || !exp.memory || !exp.memory.buffer || typeof exp.memory.buffer.byteLength !== 'number') {
			throw new Error("Wasm module missing exported 'memory'");
		}
		if (exp.memory.buffer.byteLength > maxHeapBytes) {
			throw new Error('Wasm initial memory exceeds maxHeapBytes ceiling');
		}
		if (typeof exp.capp_alloc !== 'function') {
			throw new Error("Wasm module missing required export 'capp_alloc'");
		}
		if (typeof exp.capp_mount !== 'function') {
			throw new Error("Wasm module missing required export 'capp_mount'");
		}
		if (typeof exp.capp_on_host_message !== 'function') {
			throw new Error("Wasm module missing required export 'capp_on_host_message'");
		}

		exportsObj = exp;
		const mountConfig = {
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
			}
		};
		const cfgBytes = utf8Encoder.encode(JSON.stringify(mountConfig));
		const cfgPtr = allocAndCopy(cfgBytes);
		try {
			exportsObj.capp_mount(cfgPtr, cfgBytes.byteLength);
			checkMemoryCeiling();
		} finally {
			dealloc(cfgPtr, cfgBytes.byteLength);
		}

		mounted = true;
		while (!disposed && pendingMsgs.length > 0) {
			const nextMsg = pendingMsgs.shift();
			deliverHostMessage(nextMsg);
		}
	}

	window.addEventListener('error', (ev) => {
		reportError(ev && ev.message ? { message: ev.message } : null, 'Script error');
	});

	window.addEventListener('unhandledrejection', (ev) => {
		reportError(ev && ev.reason, 'Unhandled rejection');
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
			if (action === 'unmount' && !disposed) {
				disposed = true;
				clearAllTimers();
				pendingMsgs.length = 0;
				if (exportsObj && typeof exportsObj.capp_unmount === 'function') {
					try {
						exportsObj.capp_unmount();
					} catch {
						// ignore unmount errors during teardown
					}
				}
			} else if (action === 'suspend' && !disposed && exportsObj && typeof exportsObj.capp_suspend === 'function') {
				try {
					exportsObj.capp_suspend();
				} catch (err) {
					reportError(err, 'Wasm suspend error');
				}
			} else if (action === 'resume' && !disposed && exportsObj && typeof exportsObj.capp_resume === 'function') {
				try {
					exportsObj.capp_resume();
				} catch (err) {
					reportError(err, 'Wasm resume error');
				}
			}
			return;
		}
		if (ev.data.type === 'mezon:capp:init' && !initialized && ev.data.payload && typeof ev.data.payload === 'object') {
			initialized = true;
			bootWasm(ev.data.payload).catch((err) => {
				if (!disposed) {
					reportError(err, 'Failed to initialize Wasm Capp');
				}
			});
			return;
		}
		if (ev.data.type === 'mezon:capp:host-msg' && ev.data.payload && !disposed) {
			const raw = toU8(ev.data.payload);
			const copy = new Uint8Array(raw.byteLength);
			copy.set(raw);
			if (!mounted) {
				if (pendingMsgs.length < MAX_PENDING_HOST_MSGS) {
					pendingMsgs.push(copy);
				}
				return;
			}
			try {
				deliverHostMessage(copy);
			} catch (err) {
				reportError(err, 'Wasm host message error');
			}
		}
	});

	post('mezon:capp:sandbox-ready', { ok: true });
})();
