import { describe, expect, it } from '@jest/globals';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { CappIsolatedKvStore, clearInMemoryCappKvForTests, resolveCappStorageNamespace } from './cappKvStore';
import type { CappComputeWorkerLike } from './cappProtocol';
import {
	COMMIT_MAGIC,
	CONTROL_MAGIC,
	CapStatus,
	CappGestureTokenRegistry,
	CappHostTree,
	CappPaymentPolicyGuard,
	CappWasmComputeRunner,
	CappWebViewStageManager,
	ControlMsgType,
	MZA_MAGIC,
	MZA_TRAILER_MAGIC,
	NodeKind,
	Opcode,
	PROTOCOL_VERSION,
	PathVerb,
	PropId,
	SANDBOX_CSP,
	SANDBOX_IFRAME_ATTRS,
	Surface2dOp,
	TypeTag,
	buildRetainedSandboxSrcDoc,
	buildSandboxCsp,
	canonicalizeBundlePath,
	decodeSurface2dFrame,
	encodeSurface2dFrame,
	isCappBundleUrl,
	loadAndValidateMzaBundle,
	parseMzaArchive,
	resolveCappFetchUrl
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

function buildMinimalXorWasm(): Uint8Array {
	const sec = (id: number, body: number[]): number[] => {
		const out = [id];
		let n = body.length;
		do {
			let b = n & 0x7f;
			n >>>= 7;
			if (n > 0) b |= 0x80;
			out.push(b);
		} while (n > 0);
		out.push(...body);
		return out;
	};
	const str = (s: string) => {
		const b = Array.from(Buffer.from(s, 'utf8'));
		return [b.length, ...b];
	};
	const vec = (items: number[][]) => [items.length, ...items.flat()];

	const types = sec(
		1,
		vec([
			[0x60, 0x01, 0x7f, 0x01, 0x7f],
			[0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x01, 0x7f]
		])
	);
	const funcs = sec(3, [0x02, 0x00, 0x01]);
	const memory = sec(5, [0x01, 0x00, 0x01]);
	const globals = sec(6, [0x01, 0x7f, 0x01, 0x41, 0x80, 0x08, 0x0b]);
	const exports = sec(
		7,
		vec([
			[...str('memory'), 0x02, 0x00],
			[...str('alloc'), 0x00, 0x00],
			[...str('transform_xor'), 0x00, 0x01]
		])
	);
	const allocBody = [0x00, 0x23, 0x00, 0x23, 0x00, 0x20, 0x00, 0x6a, 0x24, 0x00, 0x0b];
	const xorBody = [
		0x01, 0x01, 0x7f, 0x02, 0x40, 0x03, 0x40, 0x20, 0x04, 0x20, 0x01, 0x4f, 0x0d, 0x01, 0x20, 0x02, 0x20, 0x04, 0x6a, 0x20, 0x00, 0x20, 0x04,
		0x6a, 0x2d, 0x00, 0x00, 0x41, 0x2a, 0x73, 0x3a, 0x00, 0x00, 0x20, 0x04, 0x41, 0x01, 0x6a, 0x21, 0x04, 0x0c, 0x00, 0x0b, 0x0b, 0x20, 0x01, 0x0b
	];
	const code = sec(
		10,
		vec([
			[allocBody.length, ...allocBody],
			[xorBody.length, ...xorBody]
		])
	);
	return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...types, ...funcs, ...memory, ...globals, ...exports, ...code]);
}

function buildCommitPacket(commitSeq: number, ops: Array<{ op: number; payload: Uint8Array }>, strings: string[] = []): Uint8Array {
	const enc = new TextEncoder();
	const opBytes = ops.reduce((sum, o) => sum + 3 + o.payload.byteLength, 0);
	const strChunks = strings.map((s) => enc.encode(s));
	const strBytes = strChunks.length > 0 ? 4 + strChunks.reduce((sum, b) => sum + 4 + b.byteLength, 0) : 0;
	const strOffset = 24 + opBytes;
	const buf = new Uint8Array(strOffset + strBytes);
	const view = new DataView(buf.buffer);
	view.setUint32(0, COMMIT_MAGIC, true);
	view.setUint16(4, PROTOCOL_VERSION, true);
	view.setUint16(6, strings.length > 0 ? 1 : 0, true);
	view.setUint32(8, commitSeq, true);
	view.setUint32(12, 0, true);
	view.setUint32(16, strOffset, true);
	view.setUint32(20, ops.length, true);
	let pos = 24;
	for (const o of ops) {
		view.setUint8(pos, o.op);
		view.setUint16(pos + 1, o.payload.byteLength, true);
		buf.set(o.payload, pos + 3);
		pos += 3 + o.payload.byteLength;
	}
	if (strings.length > 0) {
		view.setUint32(pos, strings.length, true);
		pos += 4;
		for (const b of strChunks) {
			view.setUint32(pos, b.byteLength, true);
			buf.set(b, pos + 4);
			pos += 4 + b.byteLength;
		}
	}
	return buf;
}

describe('mezon-capp Web host protocol', () => {
	it('classifies Capp bundle URLs and enforces strict sandbox iframe CSP', () => {
		expect(isCappBundleUrl('https://cdn.mezon.ai/apps/standup.mza')).toBe(true);
		expect(isCappBundleUrl('capp://apps.mezon.ai/standup')).toBe(true);
		expect(isCappBundleUrl('https://app.mezon.ai/run?ui_mode=retained')).toBe(true);
		expect(isCappBundleUrl('https://games.example.com/index.html')).toBe(false);
		expect(resolveCappFetchUrl('capp://apps.mezon.ai/standup')).toBe('https://apps.mezon.ai/standup');
		expect(SANDBOX_CSP).toContain("connect-src 'none'");
		expect(SANDBOX_IFRAME_ATTRS.sandbox).toBe('allow-scripts');
	});

	it('skips unknown TLV props, enforces atomic cycle rollback, and guards host-owned IME input', () => {
		const tree = new CappHostTree();

		const pCreate = (nodeId: number, kind: number, parentId: number, index: number) => {
			const b = new Uint8Array(14);
			const v = new DataView(b.buffer);
			v.setUint32(0, nodeId, true);
			v.setUint16(4, kind, true);
			v.setUint32(6, parentId, true);
			v.setUint32(10, index, true);
			return { op: Opcode.CREATE_NODE, payload: b };
		};
		const pPatch = (nodeId: number, propId: number, tag: number, valBytes: Uint8Array) => {
			const b = new Uint8Array(6 + 5 + valBytes.byteLength);
			const v = new DataView(b.buffer);
			v.setUint32(0, nodeId, true);
			v.setUint16(4, 1, true);
			v.setUint16(6, propId, true);
			v.setUint8(8, tag);
			v.setUint16(9, valBytes.byteLength, true);
			b.set(valBytes, 11);
			return { op: Opcode.PATCH_PROPS, payload: b };
		};
		const pSetText = (nodeId: number, strIdx: number, expectedRev: number) => {
			const b = new Uint8Array(12);
			const v = new DataView(b.buffer);
			v.setUint32(0, nodeId, true);
			v.setUint32(4, strIdx, true);
			v.setUint32(8, expectedRev, true);
			return { op: Opcode.SET_TEXT, payload: b };
		};
		const pMove = (nodeId: number, newParentId: number, newIndex: number) => {
			const b = new Uint8Array(12);
			const v = new DataView(b.buffer);
			v.setUint32(0, nodeId, true);
			v.setUint32(4, newParentId, true);
			v.setUint32(8, newIndex, true);
			return { op: Opcode.MOVE_NODE, payload: b };
		};

		const u32 = (n: number) => {
			const b = new Uint8Array(4);
			new DataView(b.buffer).setUint32(0, n, true);
			return b;
		};

		tree.applyCommitBytes(
			buildCommitPacket(
				1,
				[
					pCreate(1, NodeKind.COLUMN, 0, 0),
					pCreate(2, NodeKind.INPUT, 1, 0),
					pPatch(2, 9999, TypeTag.I32, u32(123)), // Unknown future TLV prop skipped cleanly
					pPatch(2, PropId.PLACEHOLDER, TypeTag.STRING_REF, u32(0))
				],
				['Type here']
			)
		);
		expect(tree.nodeCount).toBe(3);
		expect(tree.getNode(2)?.props.has(9999)).toBe(false);

		// Atomic rollback on DAG cycle
		expect(() => tree.applyCommitBytes(buildCommitPacket(2, [pCreate(3, NodeKind.TEXT, 0, 1), pMove(1, 2, 0)]))).toThrow(/cycle/);
		expect(tree.getNode(3)).toBeUndefined();
		expect(tree.commitSeq).toBe(1);

		// IME composition protects host-owned INPUT from stale SET_TEXT
		tree.setInputState(2, 'tieng', 3, true);
		tree.applyCommitBytes(buildCommitPacket(2, [pSetText(2, 0, 2)], ['stale']));
		expect(tree.getNode(2)?.text).toBe('tieng');
		tree.setInputState(2, 'tieng', 3, false);
		tree.applyCommitBytes(buildCommitPacket(3, [pSetText(2, 0, 3)], ['cleared']));
		expect(tree.getNode(2)?.text).toBe('cleared');
	});

	it('parses MZA1 indexed archive, rejects path traversal, and enforces single-use gesture tokens', () => {
		const enc = new TextEncoder();
		const manifestBytes = enc.encode(
			JSON.stringify({
				id: 'ai.mezon.web-poll',
				version: '1.0.0',
				version_code: 1,
				sdk_api_version: 1,
				min_host_version: '2.4.0',
				ui_mode: 'retained',
				entry: 'dist/logic.bundle.js',
				requested_tier: 'standard',
				capabilities: {
					kv_local_quota_mb: 4,
					auth_audiences: [],
					network_allowlist: [],
					image_proxy_allowlist: [],
					chat_card_post: true,
					sfu_audio_meter: false,
					payments: false
				}
			})
		);
		const entryBytes = enc.encode('console.log("capp");');
		const pathBytes = enc.encode('dist/logic.bundle.js');
		const sha = new Uint8Array(crypto.createHash('sha256').update(entryBytes).digest());
		const tocOffset = 24 + 4 + manifestBytes.byteLength;
		const tocSize = 4 + 2 + pathBytes.byteLength + 49;
		const chunksStart = tocOffset + tocSize;
		const totalSize = chunksStart + entryBytes.byteLength + 196;
		const mza = new Uint8Array(totalSize);
		const view = new DataView(mza.buffer);
		view.setUint32(0, MZA_MAGIC, true);
		view.setUint16(4, 1, true);
		view.setBigUint64(8, 24n, true);
		view.setBigUint64(16, BigInt(tocOffset), true);
		view.setUint32(24, manifestBytes.byteLength, true);
		mza.set(manifestBytes, 28);
		let pos = tocOffset;
		view.setUint32(pos, 1, true);
		pos += 4;
		view.setUint16(pos, pathBytes.byteLength, true);
		pos += 2;
		mza.set(pathBytes, pos);
		pos += pathBytes.byteLength;
		view.setBigUint64(pos, BigInt(chunksStart), true);
		pos += 8;
		view.setUint32(pos, entryBytes.byteLength, true);
		pos += 4;
		view.setUint32(pos, entryBytes.byteLength, true);
		pos += 4;
		mza[pos++] = 0; // RAW
		mza.set(sha, pos);
		mza.set(entryBytes, chunksStart);
		const trailerOffset = totalSize - 196;
		view.setUint32(trailerOffset, MZA_TRAILER_MAGIC, true);

		const parsed = parseMzaArchive(mza);
		expect(parsed.manifest.id).toBe('ai.mezon.web-poll');
		expect(parsed.readText('dist/logic.bundle.js')).toBe('console.log("capp");');

		expect(() => canonicalizeBundlePath('../evil.js')).toThrow(/Illegal/);
		expect(() => canonicalizeBundlePath('dist\\evil.js')).toThrow(/Illegal/);

		const gestures = new CappGestureTokenRegistry();
		const tok = gestures.mint(1000);
		expect(gestures.consume(tok, 1500)).toBe(true);
		expect(gestures.consume(tok, 1600)).toBe(false);
	});

	it('supports surface2d MZ2D canvas, Core Wasm compute, payment policy, and WebView stage ceiling', async () => {
		const encoded = encodeSurface2dFrame({
			nodeId: 2,
			frameSeq: 1,
			commands: [
				{ op: Surface2dOp.CLEAR, colorRgba: 0x101820ff },
				{ op: Surface2dOp.SAVE },
				{ op: Surface2dOp.FILL_RECT, x: 4, y: 6, w: 64, h: 32, radius: 4, colorRgba: 0x5865f2ff },
				{
					op: Surface2dOp.STROKE_PATH,
					strokeWidth: 2,
					capJoin: 1,
					colorRgba: 0xffffffff,
					verbs: [PathVerb.MOVE_TO, PathVerb.LINE_TO],
					points: [0, 0, 10, 10]
				},
				{ op: Surface2dOp.DRAW_TEXT, x: 8, y: 20, sizeDp: 14, colorRgba: 0xffffffff, text: 'MZ2D Web' },
				{ op: Surface2dOp.RESTORE }
			]
		});
		const decoded = decodeSurface2dFrame(encoded);
		expect(decoded.nodeId).toBe(2);
		expect(decoded.commands.length).toBe(6);
		expect(() => encodeSurface2dFrame({ nodeId: 2, frameSeq: 2, commands: [{ op: Surface2dOp.RESTORE }] })).toThrow(/underflow/);

		const paintedOps: string[] = [];
		const makeMockEl = (tag: string): Record<string, any> => {
			const attrs: Record<string, string> = {};
			const childNodes: Array<Record<string, any>> = [];
			const el: Record<string, any> = {
				tagName: tag.toUpperCase(),
				className: '',
				style: {},
				dataset: {},
				textContent: '',
				dir: '',
				width: 0,
				height: 0,
				children: {
					item: (idx: number) => childNodes[idx] ?? null
				},
				setAttribute: (k: string, v: string) => {
					attrs[k] = v;
				},
				getAttribute: (k: string) => attrs[k] ?? null,
				appendChild: (child: Record<string, any>) => {
					childNodes.push(child);
					return child;
				},
				insertBefore: (child: Record<string, any>, ref: Record<string, any> | null) => {
					const idx = ref ? childNodes.indexOf(ref) : -1;
					if (idx >= 0) childNodes.splice(idx, 0, child);
					else childNodes.push(child);
					return child;
				},
				remove: () => undefined
			};
			if (tag.toLowerCase() === 'canvas') {
				el.getContext = () => ({
					save: () => paintedOps.push('save'),
					restore: () => paintedOps.push('restore'),
					setTransform: () => undefined,
					transform: () => paintedOps.push('transform'),
					beginPath: () => undefined,
					rect: () => undefined,
					clip: () => undefined,
					moveTo: () => undefined,
					lineTo: () => undefined,
					quadraticCurveTo: () => undefined,
					bezierCurveTo: () => undefined,
					closePath: () => undefined,
					stroke: () => paintedOps.push('stroke'),
					fillRect: (_x: number, _y: number, w: number, h: number) => paintedOps.push(`fillRect:${w}x${h}`),
					fillText: (text: string) => paintedOps.push(`fillText:${text}`),
					fillStyle: '',
					strokeStyle: '',
					lineWidth: 1,
					font: '',
					globalAlpha: 1
				});
			}
			return el;
		};
		const mockDoc = { createElement: (tag: string) => makeMockEl(tag) };
		const hostEl = makeMockEl('div');
		hostEl.ownerDocument = mockDoc;
		hostEl.attachShadow = () => makeMockEl('shadow-root');

		const sentControl: Uint8Array[] = [];
		const renderer = new CappShadowRenderer(hostEl as unknown as HTMLElement, {
			sendControlMessage: (b) => sentControl.push(b)
		});
		const pCreate = (nodeId: number, kind: number, parentId: number, index: number) => {
			const b = new Uint8Array(14);
			const v = new DataView(b.buffer);
			v.setUint32(0, nodeId, true);
			v.setUint16(4, kind, true);
			v.setUint32(6, parentId, true);
			v.setUint32(10, index, true);
			return { op: Opcode.CREATE_NODE, payload: b };
		};
		renderer.applyCommit(buildCommitPacket(1, [pCreate(2, NodeKind.SURFACE_2D, 0, 0)]));
		const canvas = renderer.getElement(2);
		expect(canvas?.tagName.toLowerCase()).toBe('canvas');
		renderer.applySurface2dPacket(encoded);
		expect(renderer.getLastSurface2dFrame(2)?.commands.length).toBe(6);
		expect(paintedOps).toContain('fillRect:64x32');
		expect(paintedOps).toContain('stroke');
		expect(paintedOps).toContain('fillText:MZ2D Web');
		expect(renderer.dispatchSurfaceFrameTick(2, 16.6, 320, 200)).toBe(true);
		const lastCtrl = sentControl[sentControl.length - 1]!;
		const ctrlView = new DataView(lastCtrl.buffer, lastCtrl.byteOffset, lastCtrl.byteLength);
		expect(ctrlView.getUint32(0, true)).toBe(CONTROL_MAGIC);
		expect(lastCtrl[4]).toBe(ControlMsgType.SURFACE_FRAME_TICK);

		expect(buildSandboxCsp({ enableWasm: true })).toContain("'wasm-unsafe-eval'");
		const wasmRunner = new CappWasmComputeRunner({ loadBytes: () => buildMinimalXorWasm() });
		expect(wasmRunner.isLoaded).toBe(false);
		const wasmOut = await wasmRunner.invoke('transform_xor', new Uint8Array([1, 2, 3]));
		expect(Array.from(wasmOut)).toEqual([1 ^ 0x2a, 2 ^ 0x2a, 3 ^ 0x2a]);
		expect(wasmRunner.isLoaded).toBe(true);

		const manifest = {
			id: 'ai.mezon.stage-game',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: '2.5.0',
			ui_mode: 'webview' as const,
			entry: 'dist/index.html',
			requested_tier: 'standard' as const,
			capabilities: {
				kv_local_quota_mb: 4,
				auth_audiences: [],
				network_allowlist: [],
				image_proxy_allowlist: [],
				chat_card_post: false,
				sfu_audio_meter: true,
				payments: true
			},
			webview: { presentation: 'stage' as const, webgl: true }
		};

		const stageMgr = new CappWebViewStageManager();
		const s1 = stageMgr.open({ instanceId: 'i-1', manifest });
		expect(() => stageMgr.open({ instanceId: 'i-2', manifest })).toThrow(/Single-active/);
		expect(() => stageMgr.open({ instanceId: 'i-3', manifest, placement: 'inline', replaceExisting: true })).toThrow(/inline/);
		s1.close();

		let confirmCalls = 0;
		const payGuard = new CappPaymentPolicyGuard({
			manifest,
			gestures: renderer.gestures,
			platform: 'ios',
			onConfirmPayment: () => {
				confirmCalls += 1;
				return { approved: true, transactionId: 'tx-ios-1' };
			}
		});
		await expect(
			payGuard.handlePurchase(renderer.gestures.mint(), {
				productId: 'pro',
				amountMinor: 199,
				currency: 'USD',
				kind: 'digital_good',
				provider: 'stripe_external',
				idempotencyKey: 'k-bad'
			})
		).rejects.toThrow(/apple_iap/);

		const r1 = await payGuard.handlePurchase(renderer.gestures.mint(), {
			productId: 'pro',
			amountMinor: 199,
			currency: 'USD',
			kind: 'digital_good',
			provider: 'apple_iap',
			idempotencyKey: 'k-1'
		});
		const r2 = await payGuard.handlePurchase(renderer.gestures.mint(), {
			productId: 'pro',
			amountMinor: 199,
			currency: 'USD',
			kind: 'digital_good',
			provider: 'apple_iap',
			idempotencyKey: 'k-1'
		});
		expect(r1.transactionId).toBe('tx-ios-1');
		expect(r2.transactionId).toBe('tx-ios-1');
		expect(confirmCalls).toBe(1);
	});

	it('builds retained sandbox srcDoc with matching nonce, strict CSP, and escaped manifest entry script', () => {
		const srcDoc = buildRetainedSandboxSrcDoc({
			appId: 'ai.mezon.test',
			entryPath: 'dist/entry.js',
			entrySource: 'const s = "</script>"; globalThis.__MEZON_CAPP__.postCommit(new Uint8Array([1]));',
			enableWasm: true,
			nonce: 'abc123'
		});
		expect(srcDoc).toContain("connect-src 'none'");
		expect(srcDoc).toContain("'wasm-unsafe-eval'");
		expect(srcDoc).toContain("'nonce-abc123'");
		expect(srcDoc).toContain('<script nonce="abc123">');
		expect(srcDoc).toContain('\\u003c/script\\u003e');
		expect(srcDoc).toContain('__MEZON_CAPP__');
		expect(srcDoc).toContain('URL.createObjectURL(blob)');
	});

	it('eagerly reads and validates bundle entry and wasm inside loadAndValidateMzaBundle', () => {
		const enc = new TextEncoder();
		const buildMza = (opts: { entryCodec?: number; includeEntry?: boolean; wasmBytes?: Uint8Array; wasmCodec?: number }) => {
			const manifest = enc.encode(
				JSON.stringify({
					id: 'ai.mezon.validate',
					version: '1.0.0',
					version_code: 1,
					sdk_api_version: 1,
					min_host_version: '2.4.0',
					ui_mode: 'retained',
					entry: 'dist/app.js',
					requested_tier: 'standard',
					capabilities: {
						kv_local_quota_mb: 1,
						auth_audiences: [],
						network_allowlist: [],
						image_proxy_allowlist: [],
						chat_card_post: false,
						sfu_audio_meter: false,
						payments: false
					},
					...(opts.wasmBytes ? { integrity: { hash_algorithm: 'sha256', wasm_compute: 'wasm/mod.wasm' } } : {})
				})
			);
			const files: Array<{ path: string; data: Uint8Array; codec: number }> = [];
			if (opts.includeEntry !== false) {
				files.push({ path: 'dist/app.js', data: enc.encode('console.log("ok");'), codec: opts.entryCodec ?? 0 });
			}
			if (opts.wasmBytes) {
				files.push({ path: 'wasm/mod.wasm', data: opts.wasmBytes, codec: opts.wasmCodec ?? 0 });
			}
			const tocOffset = 24 + 4 + manifest.byteLength;
			const tocSize = 4 + files.reduce((s, f) => s + 2 + enc.encode(f.path).byteLength + 49, 0);
			const chunksStart = tocOffset + tocSize;
			const chunksTotal = files.reduce((s, f) => s + f.data.byteLength, 0);
			const total = chunksStart + chunksTotal + 196;
			const buf = new Uint8Array(total);
			const v = new DataView(buf.buffer);
			v.setUint32(0, MZA_MAGIC, true);
			v.setUint16(4, 1, true);
			v.setBigUint64(8, 24n, true);
			v.setBigUint64(16, BigInt(tocOffset), true);
			v.setUint32(24, manifest.byteLength, true);
			buf.set(manifest, 28);
			let tpos = tocOffset;
			v.setUint32(tpos, files.length, true);
			tpos += 4;
			let cpos = chunksStart;
			for (const f of files) {
				const pb = enc.encode(f.path);
				v.setUint16(tpos, pb.byteLength, true);
				tpos += 2;
				buf.set(pb, tpos);
				tpos += pb.byteLength;
				v.setBigUint64(tpos, BigInt(cpos), true);
				tpos += 8;
				v.setUint32(tpos, f.data.byteLength, true);
				tpos += 4;
				v.setUint32(tpos, f.data.byteLength, true);
				tpos += 4;
				buf[tpos++] = f.codec;
				buf.set(new Uint8Array(crypto.createHash('sha256').update(f.data).digest()), tpos);
				tpos += 32;
				buf.set(f.data, cpos);
				cpos += f.data.byteLength;
			}
			v.setUint32(total - 196, MZA_TRAILER_MAGIC, true);
			return buf;
		};

		const valid = loadAndValidateMzaBundle(buildMza({ wasmBytes: buildMinimalXorWasm() }));
		expect(valid.entryText).toBe('console.log("ok");');
		expect(valid.wasmBytes?.byteLength).toBeGreaterThan(8);

		expect(() => loadAndValidateMzaBundle(buildMza({ entryCodec: 1 }))).toThrow(/Zstd/);
		expect(() => loadAndValidateMzaBundle(buildMza({ includeEntry: false }))).toThrow(/not found/);
		expect(() => loadAndValidateMzaBundle(buildMza({ wasmBytes: buildMinimalXorWasm(), wasmCodec: 1 }))).toThrow(/Zstd/);
	});

	it('reuses an existing shadowRoot across repeated renderer construction and destroys cleanly', () => {
		const children: Array<Record<string, unknown>> = [];
		const shadowRoot: Record<string, any> = {
			appendChild: (node: Record<string, unknown>) => {
				children.push(node);
				return node;
			},
			replaceChildren: () => {
				children.length = 0;
			}
		};
		let attachCalls = 0;
		const hostEl: Record<string, any> = {
			shadowRoot: null,
			ownerDocument: {
				createElement: (tag: string) => ({
					tagName: tag.toUpperCase(),
					className: '',
					style: {},
					dataset: {},
					textContent: '',
					dir: ''
				})
			},
			setAttribute: () => undefined,
			attachShadow: () => {
				attachCalls += 1;
				hostEl.shadowRoot = shadowRoot;
				return shadowRoot;
			}
		};

		const r1 = new CappShadowRenderer(hostEl as unknown as HTMLElement, { sendControlMessage: () => undefined });
		expect(attachCalls).toBe(1);
		expect(children).toHaveLength(2);
		const r2 = new CappShadowRenderer(hostEl as unknown as HTMLElement, { sendControlMessage: () => undefined });
		expect(attachCalls).toBe(1);
		expect(children).toHaveLength(2);
		r2.destroy();
		expect(children).toHaveLength(0);
		r1.destroy();
	});

	it('isolates KV per host-verified identity without localStorage and enforces total namespace quota', async () => {
		clearInMemoryCappKvForTests();
		expect(resolveCappStorageNamespace({ hostAppId: 'host-app-1', bundleUrl: 'https://cdn.mezon.ai/a.mza' })).toBe('app:host-app-1');
		expect(resolveCappStorageNamespace({ hostAppId: undefined, bundleUrl: 'capp://apps.mezon.ai/poll?code=1' })).toBe(
			'url:https://apps.mezon.ai/poll'
		);

		const storeA = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ hostAppId: 'host-a', bundleUrl: 'https://cdn.mezon.ai/a.mza' }),
			quotaBytes: 20
		});
		const storeB = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ hostAppId: 'host-b', bundleUrl: 'https://cdn.mezon.ai/b.mza' }),
			quotaBytes: 20
		});

		await storeA.set('k1', '123456'); // 2 + 6 = 8 bytes
		expect(await storeA.get('k1')).toBe('123456');
		expect(await storeB.get('k1')).toBeNull();

		await storeA.set('k2', 'abcdef'); // 8 + 8 = 16 bytes
		await expect(storeA.set('k3', 'zzzzzz')).rejects.toMatchObject({ code: CapStatus.QUOTA_EXCEEDED });

		await storeA.delete('k1');
		await expect(storeA.set('k3', 'zzzzzz')).resolves.toBe(true);
		expect(await storeA.get('k3')).toBe('zzzzzz');
	});

	it('runs Core Wasm in a killable worker, kills runaway loops on timeout, and requires worker when configured', async () => {
		const buildInfiniteLoopWasm = (): Uint8Array => {
			const sec = (id: number, body: number[]): number[] => {
				const out = [id];
				let n = body.length;
				do {
					let b = n & 0x7f;
					n >>>= 7;
					if (n > 0) b |= 0x80;
					out.push(b);
				} while (n > 0);
				out.push(...body);
				return out;
			};
			const str = (s: string) => {
				const b = Array.from(Buffer.from(s, 'utf8'));
				return [b.length, ...b];
			};
			const vec = (items: number[][]) => [items.length, ...items.flat()];
			const types = sec(
				1,
				vec([
					[0x60, 0x01, 0x7f, 0x01, 0x7f],
					[0x60, 0x04, 0x7f, 0x7f, 0x7f, 0x7f, 0x01, 0x7f]
				])
			);
			const funcs = sec(3, [0x02, 0x00, 0x01]);
			const memory = sec(5, [0x01, 0x00, 0x01]);
			const globals = sec(6, [0x01, 0x7f, 0x01, 0x41, 0x80, 0x08, 0x0b]);
			const exports = sec(
				7,
				vec([
					[...str('memory'), 0x02, 0x00],
					[...str('alloc'), 0x00, 0x00],
					[...str('spin'), 0x00, 0x01]
				])
			);
			const allocBody = [0x00, 0x23, 0x00, 0x23, 0x00, 0x20, 0x00, 0x6a, 0x24, 0x00, 0x0b];
			const spinBody = [0x00, 0x03, 0x40, 0x0c, 0x00, 0x0b, 0x41, 0x00, 0x0b];
			const code = sec(
				10,
				vec([
					[allocBody.length, ...allocBody],
					[spinBody.length, ...spinBody]
				])
			);
			return new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, ...types, ...funcs, ...memory, ...globals, ...exports, ...code]);
		};

		const createNodeWorker = (scriptSource: string): CappComputeWorkerLike => {
			const bootstrap = [
				"const { parentPort } = require('node:worker_threads');",
				'const self = { onmessage: null, postMessage: (msg, transfer) => parentPort.postMessage(msg, transfer) };',
				"parentPort.on('message', (data) => { if (self.onmessage) void self.onmessage({ data }); });",
				scriptSource
			].join('\n');
			const w = new Worker(bootstrap, { eval: true });
			const adapter: CappComputeWorkerLike = {
				onmessage: null,
				onerror: null,
				postMessage: (msg, transfer) => w.postMessage(msg, transfer as never),
				terminate: () => w.terminate()
			};
			w.on('message', (data) => adapter.onmessage?.({ data }));
			w.on('error', (err) => adapter.onerror?.(err));
			return adapter;
		};

		const xorRunner = new CappWasmComputeRunner({
			loadBytes: () => buildMinimalXorWasm(),
			timeoutMs: 2000,
			createWorker: createNodeWorker
		});
		const xorOut = await xorRunner.invoke('transform_xor', new Uint8Array([5, 6]));
		expect(Array.from(xorOut)).toEqual([5 ^ 0x2a, 6 ^ 0x2a]);
		xorRunner.terminate();

		const spinRunner = new CappWasmComputeRunner({
			loadBytes: () => buildInfiniteLoopWasm(),
			timeoutMs: 50,
			createWorker: createNodeWorker
		});
		await expect(spinRunner.invoke('spin', new Uint8Array([1]))).rejects.toThrow(/timed out/);
		spinRunner.terminate();

		const noWorkerRunner = new CappWasmComputeRunner({
			loadBytes: () => buildMinimalXorWasm(),
			requireWorker: true
		});
		await expect(noWorkerRunner.invoke('transform_xor', new Uint8Array([1]))).rejects.toThrow(/Worker runtime required/);
	});
});
