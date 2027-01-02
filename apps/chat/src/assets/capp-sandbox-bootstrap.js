/* global globalThis */
(function () {
	const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d]; // "\0asm"
	const WASM_PAGE_BYTES = 65_536;
	const DEFAULT_MAX_WASM_BYTES = 4 * 1024 * 1024;
	const DEFAULT_MAX_HEAP_BYTES = 32 * 1024 * 1024;
	const CURRENT_HOST_VERSION = '2.5.0';
	const MAX_COMMIT_BYTES = 1024 * 1024;
	const MAX_CAP_CALL_BYTES = 2 * 1024 * 1024;
	const MAX_SURFACE2D_BYTES = 256 * 1024;
	const MAX_LOG_BYTES = 4096;
	const MAX_RANDOM_BYTES = 65_536;
	const MAX_BRIDGE_CALLS_PER_TICK = 128;
	const MAX_BRIDGE_BYTES_PER_TICK = 8 * 1024 * 1024;
	const MAX_LOGS_PER_TICK = 128;
	const MAX_TIMERS = 64;
	const MAX_DELAY_MS = 3_600_000;
	const MIN_INTERVAL_MS = 50;
	const MAX_PENDING_HOST_MSGS = 256;

	const selfPostMessage = globalThis.postMessage.bind(globalThis);
	const selfAddEventListener = globalThis.addEventListener.bind(globalThis);

	const blockedGlobals = [
		'fetch',
		'XMLHttpRequest',
		'WebSocket',
		'EventSource',
		'WebTransport',
		'indexedDB',
		'caches',
		'importScripts',
		'BroadcastChannel',
		'Worker',
		'SharedWorker',
		'navigator'
	];
	for (let i = 0; i < blockedGlobals.length; i++) {
		const name = blockedGlobals[i];
		try {
			Object.defineProperty(globalThis, name, {
				value: undefined,
				writable: false,
				configurable: false
			});
		} catch {
			// Ignore globals that the runtime marks non-configurable.
		}
	}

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
	let bridgeCallsThisTick = 0;
	let bridgeBytesThisTick = 0;
	let logsThisTick = 0;

	function resetTickBudgets() {
		bridgeCallsThisTick = 0;
		bridgeBytesThisTick = 0;
		logsThisTick = 0;
	}

	function consumeBridgeBudget(byteLength) {
		if (bridgeCallsThisTick >= MAX_BRIDGE_CALLS_PER_TICK || byteLength > MAX_BRIDGE_BYTES_PER_TICK - bridgeBytesThisTick) {
			return false;
		}
		bridgeCallsThisTick += 1;
		bridgeBytesThisTick += byteLength;
		return true;
	}

	function toU8(v) {
		if (v instanceof Uint8Array) return v;
		if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
		return new Uint8Array(v);
	}

	function post(type, payload, transferables) {
		if (transferables && transferables.length > 0) {
			try {
				selfPostMessage({ type, payload }, transferables);
				return;
			} catch {
				// Fallback for environments/mocks that do not accept transfer lists.
			}
		}
		selfPostMessage({ type, payload });
	}

	function postOwnedBytes(type, bytes) {
		if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
			post(type, bytes, [bytes.buffer]);
		} else {
			post(type, bytes);
		}
	}

	function reportError(err, fallback) {
		const message = err && err.message ? String(err.message) : String(err || fallback || 'Wasm runtime error');
		post('mezon:capp:runtime-error', { message, mounted });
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

	function encodeUleb32(n) {
		const out = [];
		let v = n >>> 0;
		do {
			let b = v & 0x7f;
			v >>>= 7;
			if (v !== 0) b |= 0x80;
			out.push(b);
		} while (v !== 0);
		return out;
	}

	function validateAndClampWasmBinary(bytes, maxPages) {
		const MAX_TABLES = 4;
		const MAX_TABLE_ELEMENTS = 65_536;
		const chunks = [bytes.slice(0, 8)];
		const seenSections = new Uint8Array(13);
		let totalTableEntries = 0;
		const state = { pos: 8 };
		while (state.pos < bytes.byteLength) {
			const secStart = state.pos;
			const secId = bytes[state.pos++];
			const secLen = readUleb32(bytes, bytes.byteLength, state);
			if (secLen > bytes.byteLength - state.pos) {
				throw new Error('Wasm section length exceeds binary size');
			}
			const bodyStart = state.pos;
			const secEnd = bodyStart + secLen;
			if (secId >= 1 && secId <= 12) {
				if (seenSections[secId]) {
					throw new Error(`Duplicate Wasm section ${secId}`);
				}
				seenSections[secId] = 1;
			}
			if (secId === 8) {
				throw new Error('Wasm start section (section 8) is forbidden; use capp_mount');
			}
			if (secId === 2) {
				const impState = { pos: bodyStart };
				const count = readUleb32(bytes, secEnd, impState);
				for (let i = 0; i < count; i++) {
					const modLen = readUleb32(bytes, secEnd, impState);
					if (modLen > secEnd - impState.pos) {
						throw new Error('Truncated Wasm import module name');
					}
					const modName = utf8Decoder.decode(bytes.subarray(impState.pos, impState.pos + modLen));
					impState.pos += modLen;
					const fieldLen = readUleb32(bytes, secEnd, impState);
					if (fieldLen > secEnd - impState.pos) {
						throw new Error('Truncated Wasm import field name');
					}
					impState.pos += fieldLen;
					if (impState.pos >= secEnd) {
						throw new Error('Truncated Wasm import kind');
					}
					const kind = bytes[impState.pos++];
					if (modName !== 'mezon') {
						throw new Error(`Forbidden Wasm import module '${modName}'`);
					}
					if (kind === 0) {
						readUleb32(bytes, secEnd, impState);
					} else if (kind === 1 || kind === 2) {
						throw new Error('Imported Wasm tables/memories are forbidden');
					} else if (kind === 3) {
						if (secEnd - impState.pos < 2) {
							throw new Error('Truncated Wasm global import');
						}
						impState.pos += 2;
					} else if (kind === 4) {
						if (impState.pos >= secEnd) {
							throw new Error('Truncated Wasm tag import');
						}
						impState.pos += 1;
						readUleb32(bytes, secEnd, impState);
					} else {
						throw new Error(`Unsupported Wasm import kind ${kind}`);
					}
				}
				if (impState.pos !== secEnd) {
					throw new Error('Trailing bytes in Wasm import section');
				}
				chunks.push(bytes.subarray(secStart, secEnd));
			} else if (secId === 4) {
				const tblState = { pos: bodyStart };
				const count = readUleb32(bytes, secEnd, tblState);
				if (count > MAX_TABLES) {
					throw new Error(`Wasm table count (${count}) exceeds ceiling (${MAX_TABLES})`);
				}
				const newBody = encodeUleb32(count);
				for (let i = 0; i < count; i++) {
					if (tblState.pos >= secEnd) {
						throw new Error('Truncated Wasm table reftype');
					}
					const reftype = bytes[tblState.pos++];
					if (reftype !== 0x70 && reftype !== 0x6f) {
						throw new Error(`Unsupported Wasm table reftype 0x${reftype.toString(16)}`);
					}
					if (tblState.pos >= secEnd) {
						throw new Error('Truncated Wasm table limits');
					}
					const flags = bytes[tblState.pos++];
					if ((flags & ~0x01) !== 0) {
						throw new Error('Unsupported Wasm table flags');
					}
					const initEntries = readUleb32(bytes, secEnd, tblState);
					let maxDecl = MAX_TABLE_ELEMENTS;
					if ((flags & 0x01) !== 0) {
						maxDecl = readUleb32(bytes, secEnd, tblState);
						if (maxDecl < initEntries) {
							throw new Error('Wasm table max entries < initial entries');
						}
					}
					if (initEntries > MAX_TABLE_ELEMENTS) {
						throw new Error(`Wasm table initial entries (${initEntries}) exceeds ceiling (${MAX_TABLE_ELEMENTS})`);
					}
					totalTableEntries += initEntries;
					if (totalTableEntries > MAX_TABLE_ELEMENTS) {
						throw new Error('Cumulative Wasm table initial entries exceed ceiling');
					}
					const clampedMax = Math.min(maxDecl, MAX_TABLE_ELEMENTS);
					newBody.push(reftype, 0x01, ...encodeUleb32(initEntries), ...encodeUleb32(clampedMax));
				}
				if (tblState.pos !== secEnd) {
					throw new Error('Trailing bytes in Wasm table section');
				}
				const secLenEnc = encodeUleb32(newBody.length);
				chunks.push(new Uint8Array([4, ...secLenEnc, ...newBody]));
			} else if (secId === 5) {
				const memState = { pos: bodyStart };
				const count = readUleb32(bytes, secEnd, memState);
				if (count > 1) {
					throw new Error('Multiple Wasm memories are not supported');
				}
				const newBody = encodeUleb32(count);
				for (let i = 0; i < count; i++) {
					if (memState.pos >= secEnd) {
						throw new Error('Truncated Wasm memory limits');
					}
					const flags = bytes[memState.pos++];
					if ((flags & ~0x01) !== 0) {
						throw new Error('Unsupported Wasm memory flags');
					}
					const initPages = readUleb32(bytes, secEnd, memState);
					let maxDecl = maxPages;
					if ((flags & 0x01) !== 0) {
						maxDecl = readUleb32(bytes, secEnd, memState);
						if (maxDecl < initPages) {
							throw new Error('Wasm memory max pages < initial pages');
						}
					}
					if (initPages > maxPages) {
						throw new Error(`Wasm initial memory (${initPages} pages) exceeds ceiling (${maxPages} pages)`);
					}
					const clampedMax = Math.min(maxDecl, maxPages);
					newBody.push(0x01, ...encodeUleb32(initPages), ...encodeUleb32(clampedMax));
				}
				const secLenEnc = encodeUleb32(newBody.length);
				chunks.push(new Uint8Array([5, ...secLenEnc, ...newBody]));
			} else {
				chunks.push(bytes.subarray(secStart, secEnd));
			}
			state.pos = secEnd;
		}
		let total = 0;
		for (let i = 0; i < chunks.length; i++) total += chunks[i].byteLength;
		const out = new Uint8Array(total);
		let off = 0;
		for (let i = 0; i < chunks.length; i++) {
			out.set(chunks[i], off);
			off += chunks[i].byteLength;
		}
		return out;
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
		if (!Number.isInteger(ptr) || ptr <= 0 || ptr + bytes.byteLength > buf.byteLength) {
			throw new Error(`capp_alloc returned invalid pointer ${ptr}`);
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
					resetTickBudgets();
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
		resetTickBudgets();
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
		const clampedBytes = validateAndClampWasmBinary(rawBytes, maxPages);

		const mod = await WebAssembly.compile(clampedBytes);
		if (disposed) return;

		for (const imp of WebAssembly.Module.imports(mod)) {
			if (imp.module !== 'mezon' || imp.kind === 'memory' || imp.kind === 'table') {
				throw new Error(`Forbidden Wasm import '${imp.module}.${imp.name}' (only module 'mezon' non-memory/non-table imports are allowed)`);
			}
		}

		const imports = {
			mezon: {
				send_commit: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_COMMIT_BYTES);
					if (!bytes || !consumeBridgeBudget(bytes.byteLength)) return -1;
					postOwnedBytes('mezon:capp:commit', bytes);
					return 0;
				},
				send_cap_call: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_CAP_CALL_BYTES);
					if (!bytes || !consumeBridgeBudget(bytes.byteLength)) return -1;
					postOwnedBytes('mezon:capp:cap-call', bytes);
					return 0;
				},
				send_surface_frame: (ptr, len) => {
					const bytes = readGuestBytes(ptr, len, MAX_SURFACE2D_BYTES);
					if (!bytes || !consumeBridgeBudget(bytes.byteLength)) return -1;
					postOwnedBytes('mezon:capp:surface2d', bytes);
					return 0;
				},
				log: (level, ptr, len) => {
					if (logsThisTick >= MAX_LOGS_PER_TICK) return;
					logsThisTick += 1;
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
			hostVersion: String(init.hostVersion || CURRENT_HOST_VERSION),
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
		resetTickBudgets();
		const cfgPtr = allocAndCopy(cfgBytes);
		try {
			exportsObj.capp_mount(cfgPtr, cfgBytes.byteLength);
			checkMemoryCeiling();
		} finally {
			dealloc(cfgPtr, cfgBytes.byteLength);
		}

		mounted = true;
		post('mezon:capp:mounted', { ok: true });
		while (!disposed && pendingMsgs.length > 0) {
			const nextMsg = pendingMsgs.shift();
			deliverHostMessage(nextMsg);
		}
	}

	selfAddEventListener('error', (ev) => {
		reportError(ev && ev.message ? { message: ev.message } : null, 'Script error');
	});

	selfAddEventListener('unhandledrejection', (ev) => {
		reportError(ev && ev.reason, 'Unhandled rejection');
	});

	selfAddEventListener('message', (ev) => {
		if (!ev || !ev.data) return;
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
				post('mezon:capp:unmounted', { ok: true });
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
