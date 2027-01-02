import { describe, expect, it, jest } from '@jest/globals';
import { CAPP_KV_DB_NAME, isCappBundleUrl } from '@mezon/utils';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Worker } from 'node:worker_threads';
import zlib from 'node:zlib';
import { CappIsolatedKvStore, clearCappKvStorage, clearInMemoryCappKvForTests, resolveCappStorageNamespace } from './cappKvStore';
import { CappPrivateVoiceController } from './cappPrivateVoice';
import type { CappComputeWorkerLike } from './cappProtocol';
import {
	COMMIT_MAGIC,
	CONTROL_MAGIC,
	CURRENT_HOST_VERSION,
	CapStatus,
	CappGestureTokenRegistry,
	CappHostTree,
	CappPaymentPolicyGuard,
	CappVersionCodeStore,
	CappWasmComputeRunner,
	ControlMsgType,
	Direction,
	ELEVATED_CAPP_LIMITS,
	MAX_WASM_INPUT_BYTES,
	MAX_WASM_MEMORY_PAGES,
	MAX_WASM_QUEUE_DEPTH,
	MAX_ZSTD_WINDOW_BYTES,
	MZA_MAGIC,
	MZA_TRAILER_MAGIC,
	NodeKind,
	Opcode,
	PROTOCOL_VERSION,
	PathVerb,
	PropId,
	SANDBOX_IFRAME_ATTRS,
	STANDARD_CAPP_LIMITS,
	SandboxWatchdog,
	Surface2dOp,
	ThemeTokenSet,
	TokenId,
	TypeTag,
	VideoFit,
	VideoQuality,
	ViewportClass,
	VisibilityState,
	buildRetainedSandboxSrcDoc,
	buildSandboxCsp,
	buildSandboxRelayCsp,
	buildScopedRemoteVideoState,
	canonicalizeBundlePath,
	clearCappVersionCodeStoreForTests,
	decodeControlCapCall,
	decodeSurface2dFrame,
	deriveEd25519KeyIdHex,
	encodeControlHostUpdate,
	encodeSurface2dFrame,
	executeCappNetFetch,
	isBlockedIpLiteral,
	loadAndValidateMzaBundle,
	normalizeHttpsOrigin,
	normalizeVoiceRoomKey,
	parseEd25519KeyMap,
	parseMezonWebAppDataAssertion,
	parseMzaArchive,
	resolveCappFetchUrl,
	resolveCappWireLimits,
	resolveRetainedSandboxBootstrapUrl,
	resolveRetainedSandboxRelayUrl,
	sha256Hex,
	validateBundleFetchUrl,
	validateManifest
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/capp-kv-storage'),
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/capp-remote-video'),
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/channel-app-launch')
	}),
	{ virtual: true }
);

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

interface EphemeralTestKeyPair {
	privateKey: crypto.KeyObject;
	publicKey: crypto.KeyObject;
	publicKeyHex: string;
	keyIdBytes: Buffer;
	keyIdHex: string;
}

function generateEphemeralTestEd25519Key(): EphemeralTestKeyPair {
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
	const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
	const rawPub = spkiDer.subarray(spkiDer.byteLength - 32);
	const publicKeyHex = Buffer.from(rawPub).toString('hex');
	const keyIdBytes = crypto.createHash('sha256').update(rawPub).digest().subarray(0, 16);
	return {
		privateKey,
		publicKey,
		publicKeyHex,
		keyIdBytes,
		keyIdHex: Buffer.from(keyIdBytes).toString('hex')
	};
}

function compressZstdTestBytes(data: Uint8Array): Uint8Array {
	return new Uint8Array((zlib as unknown as { zstdCompressSync: (input: Uint8Array) => Uint8Array }).zstdCompressSync(data));
}

function buildMinimalCappWasm(
	opts: { forbiddenImport?: boolean; initPages?: number; emitCommitOnMount?: boolean; scheduleTimer?: boolean } = {}
): Uint8Array {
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
	const uleb = (n: number): number[] => {
		const out: number[] = [];
		do {
			let b = n & 0x7f;
			n >>>= 7;
			if (n > 0) b |= 0x80;
			out.push(b);
		} while (n > 0);
		return out;
	};
	const str = (s: string) => {
		const b = Array.from(Buffer.from(s, 'utf8'));
		return [...uleb(b.length), ...b];
	};
	const vec = (items: number[][]) => [...uleb(items.length), ...items.flat()];

	const types = sec(
		1,
		vec([
			[0x60, 0x01, 0x7f, 0x01, 0x7f], // 0: (i32) -> i32 (capp_alloc)
			[0x60, 0x02, 0x7f, 0x7f, 0x00], // 1: (i32, i32) -> () (capp_mount, capp_on_host_message, capp_dealloc)
			[0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f], // 2: (i32, i32) -> i32 (send_commit)
			[0x60, 0x03, 0x7f, 0x7f, 0x7f, 0x01, 0x7f], // 3: (i32, i32, i32) -> i32 (schedule_timer)
			[0x60, 0x01, 0x7f, 0x00], // 4: (i32) -> () (capp_on_timer)
			[0x60, 0x00, 0x00] // 5: () -> () (capp_unmount)
		])
	);

	const importMod = opts.forbiddenImport ? 'env' : 'mezon';
	const importEntries: number[][] = [
		[...str(importMod), ...str('send_commit'), 0x00, 0x02],
		[...str('mezon'), ...str('schedule_timer'), 0x00, 0x03]
	];
	const imports = sec(2, vec(importEntries));

	// Local funcs: 2=capp_alloc, 3=capp_mount, 4=capp_on_host_message, 5=capp_dealloc, 6=capp_on_timer, 7=capp_unmount
	const funcs = sec(3, [0x06, 0x00, 0x01, 0x01, 0x01, 0x04, 0x05]);
	const memory = sec(5, [0x01, 0x00, ...uleb(opts.initPages ?? 1)]);
	// global 0: bump ptr (starts at 1024), global 1: host_msg_count, global 2: timer_count, global 3: unmounted_flag
	const globals = sec(
		6,
		vec([
			[0x7f, 0x01, 0x41, 0x80, 0x08, 0x0b],
			[0x7f, 0x01, 0x41, 0x00, 0x0b],
			[0x7f, 0x01, 0x41, 0x00, 0x0b],
			[0x7f, 0x01, 0x41, 0x00, 0x0b]
		])
	);
	const exports = sec(
		7,
		vec([
			[...str('memory'), 0x02, 0x00],
			[...str('capp_alloc'), 0x00, 0x02],
			[...str('capp_mount'), 0x00, 0x03],
			[...str('capp_on_host_message'), 0x00, 0x04],
			[...str('capp_dealloc'), 0x00, 0x05],
			[...str('capp_on_timer'), 0x00, 0x06],
			[...str('capp_unmount'), 0x00, 0x07],
			[...str('host_msg_count'), 0x03, 0x01],
			[...str('timer_count'), 0x03, 0x02],
			[...str('unmounted_flag'), 0x03, 0x03]
		])
	);

	// capp_alloc: bump allocator returning old global 0
	const allocBody = [0x00, 0x23, 0x00, 0x23, 0x00, 0x20, 0x00, 0x6a, 0x24, 0x00, 0x0b];
	// capp_mount: optionally calls send_commit(0, 3) and schedule_timer(1, 0, 0)
	const mountOps: number[] = [0x00];
	if (opts.emitCommitOnMount) {
		mountOps.push(0x41, 0x00, 0x41, 0x03, 0x10, 0x00, 0x1a);
	}
	if (opts.scheduleTimer) {
		mountOps.push(0x41, 0x01, 0x41, 0x00, 0x41, 0x00, 0x10, 0x01, 0x1a);
	}
	mountOps.push(0x0b);
	// capp_on_host_message: increments global 1
	const hostMsgBody = [0x00, 0x23, 0x01, 0x41, 0x01, 0x6a, 0x24, 0x01, 0x0b];
	const deallocBody = [0x00, 0x0b];
	// capp_on_timer: increments global 2 and emits commit(0, 3)
	const timerBody = [0x00, 0x23, 0x02, 0x41, 0x01, 0x6a, 0x24, 0x02, 0x41, 0x00, 0x41, 0x03, 0x10, 0x00, 0x1a, 0x0b];
	// capp_unmount: sets global 3 = 1
	const unmountBody = [0x00, 0x41, 0x01, 0x24, 0x03, 0x0b];
	const code = sec(
		10,
		vec([
			[...uleb(allocBody.length), ...allocBody],
			[...uleb(mountOps.length), ...mountOps],
			[...uleb(hostMsgBody.length), ...hostMsgBody],
			[...uleb(deallocBody.length), ...deallocBody],
			[...uleb(timerBody.length), ...timerBody],
			[...uleb(unmountBody.length), ...unmountBody]
		])
	);
	const data = sec(11, [0x01, 0x00, 0x41, 0x00, 0x0b, 0x03, 0x01, 0x02, 0x03]);
	return new Uint8Array([
		0x00,
		0x61,
		0x73,
		0x6d,
		0x01,
		0x00,
		0x00,
		0x00,
		...types,
		...imports,
		...funcs,
		...memory,
		...globals,
		...exports,
		...code,
		...data
	]);
}

function buildSignedTestMza(opts: {
	manifest?: Record<string, unknown>;
	files?: Array<{ path: string; data: Uint8Array; codec?: number; uncompressedSize?: number }>;
	devKey?: EphemeralTestKeyPair;
	regKey?: EphemeralTestKeyPair;
}): Uint8Array {
	const enc = new TextEncoder();
	const manifest = enc.encode(
		JSON.stringify({
			id: 'ai.mezon.validate',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: '2.4.0',
			ui_mode: 'retained',
			entry: 'dist/app.wasm',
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
			...opts.manifest
		})
	);
	const files = (opts.files ?? [{ path: 'dist/app.wasm', data: buildMinimalCappWasm(), codec: 0 }]).map((f) => {
		const codec = f.codec ?? 0;
		const payload = codec === 1 ? compressZstdTestBytes(f.data) : f.data;
		const sha = new Uint8Array(crypto.createHash('sha256').update(f.data).digest());
		return {
			path: f.path,
			codec,
			uncompressedSize: f.uncompressedSize ?? f.data.byteLength,
			payload,
			sha
		};
	});
	const tocOffset = 24 + 4 + manifest.byteLength;
	const tocSize = 4 + files.reduce((s, f) => s + 2 + enc.encode(f.path).byteLength + 49, 0);
	const chunksStart = tocOffset + tocSize;
	const chunksTotal = files.reduce((s, f) => s + f.payload.byteLength, 0);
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
		v.setUint32(tpos, f.payload.byteLength, true);
		tpos += 4;
		v.setUint32(tpos, f.uncompressedSize, true);
		tpos += 4;
		buf[tpos++] = f.codec;
		buf.set(f.sha, tpos);
		tpos += 32;
		buf.set(f.payload, cpos);
		cpos += f.payload.byteLength;
	}
	const trailerOffset = total - 196;
	v.setUint32(trailerOffset, MZA_TRAILER_MAGIC, true);
	const signedDigest = crypto.createHash('sha256').update(buf.subarray(0, chunksStart)).digest();
	if (opts.devKey) {
		buf.set(opts.devKey.keyIdBytes, trailerOffset + 4);
		buf.set(crypto.sign(null, signedDigest, opts.devKey.privateKey), trailerOffset + 20);
	}
	if (opts.regKey) {
		buf.set(opts.regKey.keyIdBytes, trailerOffset + 84);
		buf.set(crypto.sign(null, signedDigest, opts.regKey.privateKey), trailerOffset + 100);
	}
	buf.set(signedDigest, trailerOffset + 164);
	return buf;
}

describe('mezon-capp Web host protocol', () => {
	it('classifies Capp bundle URLs and enforces strict sandbox iframe CSP', () => {
		expect(isCappBundleUrl('https://cdn.mezon.ai/apps/standup.mza')).toBe(true);
		expect(isCappBundleUrl('capp://apps.mezon.ai/standup')).toBe(true);
		expect(isCappBundleUrl('https://app.mezon.ai/run?ui_mode=retained')).toBe(true);
		expect(isCappBundleUrl('https://games.example.com/index.html')).toBe(false);
		expect(resolveCappFetchUrl('capp://apps.mezon.ai/standup')).toBe('https://apps.mezon.ai/standup');
		expect(buildSandboxCsp()).toContain("connect-src 'none'");
		expect(buildSandboxCsp()).not.toContain('blob:');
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

		const u16 = (n: number) => {
			const b = new Uint8Array(2);
			new DataView(b.buffer).setUint16(0, n, true);
			return b;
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
				entry: 'dist/app.wasm',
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
		const entryBytes = buildMinimalCappWasm();
		const pathBytes = enc.encode('dist/app.wasm');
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
		mza.set(crypto.createHash('sha256').update(mza.subarray(0, chunksStart)).digest(), trailerOffset + 164);

		const parsed = parseMzaArchive(mza);
		expect(parsed.manifest.id).toBe('ai.mezon.web-poll');
		expect(Array.from(parsed.readFile('dist/app.wasm').subarray(0, 4))).toEqual([0x00, 0x61, 0x73, 0x6d]);

		expect(() => canonicalizeBundlePath('../evil.js')).toThrow(/Illegal/);
		expect(() => canonicalizeBundlePath('dist\\evil.js')).toThrow(/Illegal/);

		const gestures = new CappGestureTokenRegistry();
		const tok = gestures.mint(1000);
		expect(gestures.consume(tok, 1500)).toBe(true);
		expect(gestures.consume(tok, 1600)).toBe(false);
	});

	it('supports surface2d MZ2D canvas, Core Wasm compute, payment policy, and rejects webview manifests', async () => {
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
			ui_mode: 'retained' as const,
			entry: 'dist/app.wasm',
			requested_tier: 'standard' as const,
			capabilities: {
				kv_local_quota_mb: 4,
				auth_audiences: [],
				network_allowlist: [],
				image_proxy_allowlist: [],
				chat_card_post: false,
				sfu_audio_meter: true,
				payments: true
			}
		};

		expect(() => validateManifest({ ...manifest, ui_mode: 'webview', entry: 'dist/index.html' })).toThrow(/ui_mode/i);
		expect(() => validateManifest({ ...manifest, webview: { presentation: 'stage' } })).toThrow(/webview mode is not supported/i);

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

	it('builds retained sandbox srcDoc with outer frame-src none relay and executes Wasm entries inside bootstrap runtime', async () => {
		const bootstrapUrl = 'https://mezon.ai/chat/assets/capp-sandbox-bootstrap.js';
		const relayUrl = 'https://mezon.ai/chat/assets/capp-sandbox-relay.js';
		const srcDoc = buildRetainedSandboxSrcDoc({
			enableWasm: true,
			bootstrapUrl,
			relayUrl
		});
		const innerCsp = buildSandboxCsp({ enableWasm: true, bootstrapScriptUrl: bootstrapUrl });
		expect(innerCsp).toContain("frame-src 'none'");
		expect(innerCsp).toContain("connect-src 'none'");
		expect(innerCsp).not.toContain('blob:');
		const relayCsp = buildSandboxRelayCsp({ enableWasm: true, relayScriptUrl: relayUrl, bootstrapScriptUrl: bootstrapUrl });
		expect(relayCsp).toContain("frame-src 'none'");
		expect(relayCsp).not.toContain('blob:');
		expect(relayCsp).toContain(relayUrl);
		expect(relayCsp).toContain(bootstrapUrl);
		expect(srcDoc).toContain('frame-src &#39;none&#39;');
		expect(srcDoc).toContain('connect-src &#39;none&#39;');
		expect(srcDoc).toContain('&#39;wasm-unsafe-eval&#39;');
		expect(srcDoc).toContain(`<script src="${relayUrl}"></script>`);
		expect(srcDoc).toContain('<iframe id="capp-sandbox-inner" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="');
		expect(srcDoc).not.toContain('nonce-');
		expect(srcDoc).not.toContain('__MEZON_CAPP__');

		const innerSrcDocMatch = srcDoc.match(/srcdoc="([^"]+)"/);
		expect(innerSrcDocMatch).not.toBeNull();
		const innerSrcDoc = innerSrcDocMatch![1]!
			.replace(/&quot;/g, '"')
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&amp;/g, '&');
		expect(innerSrcDoc).toContain('frame-src &#39;none&#39;');
		expect(innerSrcDoc).toContain('connect-src &#39;none&#39;');
		expect(innerSrcDoc).toContain('&#39;wasm-unsafe-eval&#39;');
		expect(innerSrcDoc).toContain(`<script src="${bootstrapUrl}"></script>`);

		const srcDocNoWasm = buildRetainedSandboxSrcDoc({ enableWasm: false, bootstrapUrl, relayUrl });
		expect(srcDocNoWasm).not.toContain("'wasm-unsafe-eval'");
		expect(srcDocNoWasm).not.toContain('wasm-unsafe-eval');

		const bootstrapSource = fs.readFileSync(path.resolve(__dirname, '../../../../assets/capp-sandbox-bootstrap.js'), 'utf8');
		const createSandboxHost = () => {
			const parentMessages: Array<{ type: string; payload: unknown }> = [];
			const sandboxListeners = new Map<string, Array<(ev: unknown) => void>>();
			const parentWin = {
				postMessage: (msg: { type: string; payload: unknown }) => {
					parentMessages.push(msg);
				}
			};
			const sandboxGlobal: Record<string, any> = {
				Uint8Array,
				ArrayBuffer,
				DataView,
				Promise,
				Map,
				BigInt,
				Date,
				Math,
				JSON,
				TextEncoder,
				TextDecoder,
				WebAssembly,
				crypto: crypto.webcrypto,
				setTimeout,
				clearTimeout,
				setInterval,
				clearInterval,
				window: {
					parent: parentWin,
					addEventListener: (event: string, fn: (ev: unknown) => void) => {
						const list = sandboxListeners.get(event) ?? [];
						list.push(fn);
						sandboxListeners.set(event, list);
					}
				}
			};
			sandboxGlobal.globalThis = sandboxGlobal;
			vm.runInNewContext(bootstrapSource, sandboxGlobal);
			const dispatch = (data: unknown) => {
				(sandboxListeners.get('message') ?? []).forEach((fn) => fn({ source: parentWin, data }));
			};
			return { parentMessages, dispatch };
		};

		// Valid Wasm guest: mounts, emits commit, drains queued host-msg, fires timer, handles unmount
		const host = createSandboxHost();
		expect(host.parentMessages).toEqual([{ type: 'mezon:capp:sandbox-ready', payload: { ok: true } }]);
		host.dispatch({ type: 'mezon:capp:ping' });
		expect(host.parentMessages).toHaveLength(2);

		const wasmBytes = buildMinimalCappWasm({ emitCommitOnMount: true, scheduleTimer: true });
		host.dispatch({
			type: 'mezon:capp:init',
			payload: {
				appId: 'ai.mezon.test',
				instanceId: 'web-test',
				hostVersion: '2.4.0',
				userId: 'u1',
				displayName: 'Alice',
				channelId: 'c1',
				supportedFeatures: ['surface2d'],
				entryWasmBytes: wasmBytes,
				maxHeapBytes: 32 * 1024 * 1024,
				maxWasmBytes: 4 * 1024 * 1024
			}
		});
		// Queue a host message while async WebAssembly.compile is in flight
		host.dispatch({ type: 'mezon:capp:host-msg', payload: new Uint8Array([9, 8]) });
		// Duplicate init and post-init ping must be ignored
		host.dispatch({ type: 'mezon:capp:init', payload: { appId: 'ai.mezon.evil', entryWasmBytes: wasmBytes } });
		host.dispatch({ type: 'mezon:capp:ping' });
		expect(host.parentMessages.filter((m) => m.type === 'mezon:capp:sandbox-ready')).toHaveLength(2);

		await new Promise((r) => setTimeout(r, 80));
		const commits = host.parentMessages.filter((m) => m.type === 'mezon:capp:commit');
		// At least 2 commits: 1 from capp_mount + 1 from capp_on_timer
		expect(commits.length).toBeGreaterThanOrEqual(2);
		expect(Array.from(commits[0]!.payload as Uint8Array)).toEqual([1, 2, 3]);
		expect(host.parentMessages.filter((m) => m.type === 'mezon:capp:runtime-error')).toHaveLength(0);

		host.dispatch({ type: 'mezon:capp:lifecycle', payload: { action: 'unmount' } });

		// Forbidden non-"mezon" import module is rejected
		const badImportHost = createSandboxHost();
		badImportHost.dispatch({
			type: 'mezon:capp:init',
			payload: {
				appId: 'ai.mezon.bad-import',
				entryWasmBytes: buildMinimalCappWasm({ forbiddenImport: true }),
				maxHeapBytes: 32 * 1024 * 1024
			}
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(
			badImportHost.parentMessages.some(
				(m) => m.type === 'mezon:capp:runtime-error' && String((m.payload as { message?: string }).message).includes('Forbidden Wasm import')
			)
		).toBe(true);

		// Excessive initial memory ceiling is rejected before instantiation
		const oomHost = createSandboxHost();
		oomHost.dispatch({
			type: 'mezon:capp:init',
			payload: {
				appId: 'ai.mezon.oom',
				entryWasmBytes: buildMinimalCappWasm({ initPages: 4 }),
				maxHeapBytes: 2 * 65_536
			}
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(
			oomHost.parentMessages.some(
				(m) => m.type === 'mezon:capp:runtime-error' && String((m.payload as { message?: string }).message).includes('exceeds ceiling')
			)
		).toBe(true);

		// Section 8 (start section) is rejected before instantiation
		const startHost = createSandboxHost();
		const startWasm = new Uint8Array([
			0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 8, 1, 0, 10, 4, 1, 2, 0, 0x0b
		]);
		startHost.dispatch({
			type: 'mezon:capp:init',
			payload: { appId: 'ai.mezon.start', entryWasmBytes: startWasm, maxHeapBytes: 32 * 1024 * 1024 }
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(
			startHost.parentMessages.some(
				(m) => m.type === 'mezon:capp:runtime-error' && String((m.payload as { message?: string }).message).includes('start section')
			)
		).toBe(true);

		// Unbounded (memory 1) is synchronously clamped to maxHeapBytes so memory.grow past ceiling returns -1
		const encName = (s: string) => {
			const b = Array.from(new TextEncoder().encode(s));
			return [b.length, ...b];
		};
		const sec = (id: number, body: number[]) => [id, body.length, ...body];
		const growMountBody = [0, 0x41, 0x80, 0x08, 0x40, 0x00, 0x41, 0x7f, 0x47, 0x04, 0x40, 0x00, 0x0b, 0x0b];
		const growWasm = new Uint8Array([
			0x00,
			0x61,
			0x73,
			0x6d,
			0x01,
			0x00,
			0x00,
			0x00,
			...sec(1, [2, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 0]),
			...sec(3, [3, 0, 1, 1]),
			...sec(5, [1, 0, 1]),
			...sec(7, [
				4,
				...encName('memory'),
				2,
				0,
				...encName('capp_alloc'),
				0,
				0,
				...encName('capp_mount'),
				0,
				1,
				...encName('capp_on_host_message'),
				0,
				2
			]),
			...sec(10, [3, 5, 0, 0x41, 0x80, 0x08, 0x0b, growMountBody.length, ...growMountBody, 2, 0, 0x0b])
		]);
		const growHost = createSandboxHost();
		growHost.dispatch({
			type: 'mezon:capp:init',
			payload: { appId: 'ai.mezon.grow-clamped', entryWasmBytes: growWasm, maxHeapBytes: 2 * 1024 * 1024 }
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(growHost.parentMessages.filter((m) => m.type === 'mezon:capp:runtime-error')).toHaveLength(0);

		// capp_alloc returning 0 (null) is rejected
		const nullAllocWasm = new Uint8Array([
			0x00,
			0x61,
			0x73,
			0x6d,
			0x01,
			0x00,
			0x00,
			0x00,
			...sec(1, [2, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 0]),
			...sec(3, [3, 0, 1, 1]),
			...sec(5, [1, 0, 1]),
			...sec(7, [
				4,
				...encName('memory'),
				2,
				0,
				...encName('capp_alloc'),
				0,
				0,
				...encName('capp_mount'),
				0,
				1,
				...encName('capp_on_host_message'),
				0,
				2
			]),
			...sec(10, [3, 4, 0, 0x41, 0x00, 0x0b, 2, 0, 0x0b, 2, 0, 0x0b])
		]);
		const nullHost = createSandboxHost();
		nullHost.dispatch({
			type: 'mezon:capp:init',
			payload: { appId: 'ai.mezon.null-alloc', entryWasmBytes: nullAllocWasm, maxHeapBytes: 32 * 1024 * 1024 }
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(
			nullHost.parentMessages.some(
				(m) => m.type === 'mezon:capp:runtime-error' && String((m.payload as { message?: string }).message).includes('invalid pointer 0')
			)
		).toBe(true);

		// Per-tick outbound call cap (128 calls max; 129th returns -1)
		const floodMountBody = [
			1,
			1,
			0x7f, // local 2: i32 counter
			0x03,
			0x40,
			0x41,
			0x00,
			0x41,
			0x01,
			0x10,
			0x00, // send_commit(0, 1)
			0x41,
			0x7f,
			0x46,
			0x04,
			0x40,
			0x00,
			0x0b, // trap if -1
			0x20,
			0x02,
			0x41,
			0x01,
			0x6a,
			0x22,
			0x02,
			0x41,
			0x81,
			0x01,
			0x48,
			0x0d,
			0x00, // loop while i < 129
			0x0b,
			0x0b
		];
		const floodWasm = new Uint8Array([
			0x00,
			0x61,
			0x73,
			0x6d,
			0x01,
			0x00,
			0x00,
			0x00,
			...sec(1, [3, 0x60, 2, 0x7f, 0x7f, 1, 0x7f, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 0]),
			...sec(2, [1, ...encName('mezon'), ...encName('send_commit'), 0, 0]),
			...sec(3, [3, 1, 2, 2]),
			...sec(5, [1, 0, 1]),
			...sec(7, [
				4,
				...encName('memory'),
				2,
				0,
				...encName('capp_alloc'),
				0,
				1,
				...encName('capp_mount'),
				0,
				2,
				...encName('capp_on_host_message'),
				0,
				3
			]),
			...sec(10, [3, 5, 0, 0x41, 0x80, 0x08, 0x0b, floodMountBody.length, ...floodMountBody, 2, 0, 0x0b])
		]);
		const floodHost = createSandboxHost();
		floodHost.dispatch({
			type: 'mezon:capp:init',
			payload: { appId: 'ai.mezon.flood', entryWasmBytes: floodWasm, maxHeapBytes: 32 * 1024 * 1024 }
		});
		await new Promise((r) => setTimeout(r, 30));
		expect(floodHost.parentMessages.filter((m) => m.type === 'mezon:capp:commit')).toHaveLength(128);
		expect(floodHost.parentMessages.some((m) => m.type === 'mezon:capp:runtime-error')).toBe(true);

		// Outer relay forwards allowlisted messages bidirectionally (including log) and kills inner sandbox on second load or post-init ready
		const relaySource = fs.readFileSync(path.resolve(__dirname, '../../../../assets/capp-sandbox-relay.js'), 'utf8');
		const relayHostMessages: Array<{ type: string; payload: unknown }> = [];
		const relayInnerMessages: Array<{ type: string; payload: unknown }> = [];
		const relayListeners = new Map<string, Array<(ev: unknown) => void>>();
		const innerListeners = new Map<string, Array<(ev: unknown) => void>>();
		const relayParentWin = {
			postMessage: (msg: { type: string; payload: unknown }) => {
				relayHostMessages.push(msg);
			}
		};
		const innerWin = {
			postMessage: (msg: { type: string; payload: unknown }) => {
				relayInnerMessages.push(msg);
			}
		};
		let innerRemoved = false;
		const innerEl = {
			contentWindow: innerWin,
			parentNode: {
				removeChild: (node: unknown) => {
					if (node === innerEl) innerRemoved = true;
				}
			},
			addEventListener: (event: string, fn: (ev: unknown) => void) => {
				const list = innerListeners.get(event) ?? [];
				list.push(fn);
				innerListeners.set(event, list);
			}
		};
		const relayGlobal: Record<string, any> = {
			Set,
			document: {
				getElementById: (id: string) => (id === 'capp-sandbox-inner' ? innerEl : null)
			},
			window: {
				parent: relayParentWin,
				addEventListener: (event: string, fn: (ev: unknown) => void) => {
					const list = relayListeners.get(event) ?? [];
					list.push(fn);
					relayListeners.set(event, list);
				}
			}
		};
		vm.runInNewContext(relaySource, relayGlobal);
		const relayMsgHandlers = relayListeners.get('message') ?? [];
		const innerLoadHandlers = innerListeners.get('load') ?? [];

		innerLoadHandlers.forEach((fn) => fn({}));
		relayMsgHandlers.forEach((fn) => fn({ source: innerWin, origin: 'null', data: { type: 'mezon:capp:sandbox-ready', payload: { ok: true } } }));
		expect(relayHostMessages).toEqual([{ type: 'mezon:capp:sandbox-ready', payload: { ok: true } }]);

		// Host init and commit round-trip; unknown message type is dropped; non-opaque inner origin terminates relay
		relayMsgHandlers.forEach((fn) => fn({ source: relayParentWin, data: { type: 'mezon:capp:init', payload: { appId: 'ai.mezon.test' } } }));
		relayMsgHandlers.forEach((fn) => fn({ source: relayParentWin, data: { type: 'mezon:capp:unknown', payload: { nope: true } } }));
		expect(relayInnerMessages.some((m) => m.type === 'mezon:capp:init')).toBe(true);
		expect(relayInnerMessages.some((m) => m.type === 'mezon:capp:unknown')).toBe(false);

		relayMsgHandlers.forEach((fn) => fn({ source: innerWin, origin: 'null', data: { type: 'mezon:capp:commit', payload: new Uint8Array([7]) } }));
		relayMsgHandlers.forEach((fn) =>
			fn({ source: innerWin, origin: 'null', data: { type: 'mezon:capp:log', payload: { level: 'info', message: 'hi' } } })
		);
		expect(relayHostMessages.some((m) => m.type === 'mezon:capp:commit')).toBe(true);
		expect(relayHostMessages.some((m) => m.type === 'mezon:capp:log')).toBe(true);

		innerLoadHandlers.forEach((fn) => fn({}));
		expect(innerRemoved).toBe(true);
		expect(relayHostMessages[relayHostMessages.length - 1]).toEqual({
			type: 'mezon:capp:sandbox-navigated',
			payload: { reason: 'inner-reload' }
		});
	});

	it('eagerly reads, verifies Ed25519 signatures, decompresses zstd, and validates wasm inside loadAndValidateMzaBundle', async () => {
		clearCappVersionCodeStoreForTests();
		const enc = new TextEncoder();
		const devKey = generateEphemeralTestEd25519Key();
		const regKey = generateEphemeralTestEd25519Key();
		const trust = {
			trustedDeveloperKeys: devKey.publicKeyHex,
			trustedRegistryKeys: regKey.publicKeyHex
		};
		const buildMza = (opts: { entryCodec?: number; includeEntry?: boolean; wasmBytes?: Uint8Array; wasmCodec?: number }) => {
			const files: Array<{ path: string; data: Uint8Array; codec?: number }> = [];
			if (opts.includeEntry !== false) {
				files.push({ path: 'dist/app.wasm', data: buildMinimalCappWasm(), codec: opts.entryCodec ?? 0 });
			}
			if (opts.wasmBytes) {
				files.push({ path: 'wasm/mod.wasm', data: opts.wasmBytes, codec: opts.wasmCodec ?? 0 });
			}
			return buildSignedTestMza({
				manifest: opts.wasmBytes ? { integrity: { hash_algorithm: 'sha256', wasm_compute: 'wasm/mod.wasm' } } : undefined,
				files,
				devKey,
				regKey
			});
		};

		const valid = await loadAndValidateMzaBundle(buildMza({ wasmBytes: buildMinimalXorWasm() }), trust);
		expect(Array.from(valid.entryBytes.subarray(0, 4))).toEqual([0x00, 0x61, 0x73, 0x6d]);
		expect(valid.wasmBytes?.byteLength).toBeGreaterThan(8);

		clearCappVersionCodeStoreForTests();
		const compressed = await loadAndValidateMzaBundle(buildMza({ entryCodec: 1, wasmBytes: buildMinimalXorWasm(), wasmCodec: 1 }), trust);
		expect(Array.from(compressed.entryBytes)).toEqual(Array.from(buildMinimalCappWasm()));
		expect(Array.from(compressed.wasmBytes ?? [])).toEqual(Array.from(buildMinimalXorWasm()));

		clearCappVersionCodeStoreForTests();
		await expect(loadAndValidateMzaBundle(buildMza({ includeEntry: false }), trust)).rejects.toThrow(/not found/);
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

	it('isolates KV per user and host-verified identity without localStorage, enforces quota, and deletes DB on logout', async () => {
		clearInMemoryCappKvForTests();
		expect(() => resolveCappStorageNamespace({ userId: '', hostAppId: 'host-app-1', bundleUrl: 'https://cdn.mezon.ai/a.mza' })).toThrow(
			/Authenticated user ID/
		);
		expect(resolveCappStorageNamespace({ userId: 'user-1', hostAppId: 'host-app-1', bundleUrl: 'https://cdn.mezon.ai/a.mza' })).toBe(
			'user:user-1:app:host-app-1'
		);
		expect(resolveCappStorageNamespace({ userId: 'user-2', hostAppId: 'host-app-1', bundleUrl: 'https://cdn.mezon.ai/a.mza' })).toBe(
			'user:user-2:app:host-app-1'
		);
		expect(resolveCappStorageNamespace({ userId: 'user-1', hostAppId: undefined, bundleUrl: 'capp://apps.mezon.ai/poll?code=1' })).toBe(
			'user:user-1:url:https://apps.mezon.ai/poll'
		);

		const storeUser1AppA = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ userId: 'user-1', hostAppId: 'host-a', bundleUrl: 'https://cdn.mezon.ai/a.mza' }),
			quotaBytes: 20
		});
		const storeUser2AppA = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ userId: 'user-2', hostAppId: 'host-a', bundleUrl: 'https://cdn.mezon.ai/a.mza' }),
			quotaBytes: 20
		});
		const storeUser1AppB = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ userId: 'user-1', hostAppId: 'host-b', bundleUrl: 'https://cdn.mezon.ai/b.mza' }),
			quotaBytes: 20
		});

		await storeUser1AppA.set('k1', '123456'); // 2 + 6 = 8 bytes
		expect(await storeUser1AppA.get('k1')).toBe('123456');
		expect(await storeUser2AppA.get('k1')).toBeNull();
		expect(await storeUser1AppB.get('k1')).toBeNull();

		await storeUser1AppA.set('k2', 'abcdef'); // 8 + 8 = 16 bytes
		await expect(storeUser1AppA.set('k3', 'zzzzzz')).rejects.toMatchObject({ code: CapStatus.QUOTA_EXCEEDED });

		await storeUser1AppA.delete('k1');
		await expect(storeUser1AppA.set('k3', 'zzzzzz')).resolves.toBe(true);
		expect(await storeUser1AppA.get('k3')).toBe('zzzzzz');

		await clearCappKvStorage();
		await expect(storeUser1AppA.get('k3')).rejects.toThrow(/closed/);
		const freshAfterLogout = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ userId: 'user-1', hostAppId: 'host-a', bundleUrl: 'https://cdn.mezon.ai/a.mza' }),
			quotaBytes: 20
		});
		expect(await freshAfterLogout.get('k3')).toBeNull();

		// Verify in-memory byte cache avoids O(N) decryptions on subsequent set() / usageBytes() calls
		const cachedQuotaStore = new CappIsolatedKvStore({
			namespace: resolveCappStorageNamespace({ userId: 'user-cache', hostAppId: 'host-c', bundleUrl: 'https://cdn.mezon.ai/c.mza' }),
			quotaBytes: 64
		});
		const decryptSpy = jest.spyOn(globalThis.crypto.subtle, 'decrypt');
		await cachedQuotaStore.set('a', '1111'); // 5 bytes
		await cachedQuotaStore.set('b', '2222'); // 5 bytes (total 10)
		await cachedQuotaStore.set('c', '3333'); // 5 bytes (total 15)
		await cachedQuotaStore.set('b', '222222'); // overwrite (+2 bytes = 17)
		expect(await cachedQuotaStore.usageBytes()).toBe(17);
		await cachedQuotaStore.delete('a'); // -5 bytes = 12
		expect(await cachedQuotaStore.usageBytes()).toBe(12);
		expect(decryptSpy).not.toHaveBeenCalled();
		decryptSpy.mockRestore();

		// Verify open IndexedDB connection is closed before deleteDatabase runs
		const originalIndexedDb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
		const idbEvents: string[] = [];
		const rows = new Map<string, { namespace: string; key: string; value: string }>();
		const fakeDb = {
			objectStoreNames: { contains: () => true },
			onversionchange: null as ((ev: Event) => void) | null,
			close: jest.fn(() => {
				idbEvents.push('db.close');
			}),
			transaction: () => {
				const tx: Record<string, any> = {
					oncomplete: null,
					onerror: null,
					onabort: null,
					objectStore: () => ({
						get: ([ns, key]: [string, string]) => {
							const req: Record<string, any> = { result: rows.get(`${ns}\0${key}`) };
							queueMicrotask(() => {
								req.onsuccess?.();
								queueMicrotask(() => tx.oncomplete?.());
							});
							return req;
						},
						put: (rec: { namespace: string; key: string; value: string }) => {
							rows.set(`${rec.namespace}\0${rec.key}`, rec);
							const req: Record<string, any> = { result: undefined };
							queueMicrotask(() => {
								req.onsuccess?.();
								queueMicrotask(() => tx.oncomplete?.());
							});
							return req;
						},
						index: () => ({
							getAll: (ns: string) => {
								const req: Record<string, any> = {
									result: Array.from(rows.values()).filter((r) => r.namespace === ns)
								};
								queueMicrotask(() => req.onsuccess?.());
								return req;
							}
						})
					})
				};
				return tx;
			}
		};
		Object.defineProperty(globalThis, 'indexedDB', {
			value: {
				open: () => {
					idbEvents.push('idb.open');
					const req: Record<string, any> = { result: fakeDb };
					queueMicrotask(() => req.onsuccess?.());
					return req;
				},
				deleteDatabase: (name: string) => {
					idbEvents.push(`idb.delete:${name}`);
					rows.clear();
					const req: Record<string, any> = {};
					queueMicrotask(() => req.onsuccess?.());
					return req;
				}
			},
			configurable: true,
			writable: true
		});

		try {
			const idbStore = new CappIsolatedKvStore({
				namespace: resolveCappStorageNamespace({ userId: 'user-idb', hostAppId: 'host-a', bundleUrl: 'https://cdn.mezon.ai/a.mza' }),
				quotaBytes: 200
			});
			await idbStore.set('token', 'secret-1');
			expect(await idbStore.get('token')).toBe('secret-1');

			await clearCappKvStorage();
			expect(fakeDb.close).toHaveBeenCalledTimes(1);
			expect(idbEvents).toEqual(['idb.open', 'db.close', `idb.delete:${CAPP_KV_DB_NAME}`]);
			expect(rows.size).toBe(0);
		} finally {
			if (originalIndexedDb !== undefined) {
				Object.defineProperty(globalThis, 'indexedDB', { value: originalIndexedDb, configurable: true, writable: true });
			} else {
				delete (globalThis as Record<string, unknown>).indexedDB;
			}
		}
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

	it('cancels queued compute calls by reqId without stopping the active call and drops cancelled items from queue', async () => {
		interface FakeWorker extends CappComputeWorkerLike {
			posted: Array<{ id: number; fnName: string; input: ArrayBuffer; wasmBytes?: ArrayBuffer }>;
			terminated: boolean;
		}
		const workers: FakeWorker[] = [];
		const createFakeWorker = (): CappComputeWorkerLike => {
			const w: FakeWorker = {
				onmessage: null,
				onerror: null,
				posted: [],
				terminated: false,
				postMessage: (msg: unknown) => {
					w.posted.push(msg as FakeWorker['posted'][number]);
				},
				terminate: () => {
					w.terminated = true;
				}
			};
			workers.push(w);
			return w;
		};

		const runner = new CappWasmComputeRunner({
			loadBytes: () => buildMinimalXorWasm(),
			timeoutMs: 5000,
			createWorker: createFakeWorker
		});

		const flushMicrotasks = async (steps = 10) => {
			for (let i = 0; i < steps; i++) {
				await Promise.resolve();
			}
		};

		const p1 = runner.invoke('fn1', new Uint8Array([1]), { reqId: 1 });
		const p2 = runner.invoke('fn2', new Uint8Array([2]), { reqId: 2 });
		const p3 = runner.invoke('fn3', new Uint8Array([3]), { reqId: 3 });

		// Wait for drainQueue microtasks to post task 1 to worker 0
		await flushMicrotasks();
		expect(workers).toHaveLength(1);
		expect(workers[0].posted.map((m) => m.fnName)).toEqual(['fn1']);

		// Cancel queued reqId 2: must reject p2 immediately without killing worker 0
		expect(runner.cancel(2, 'Cancelled queued 2')).toBe(true);
		await expect(p2).rejects.toThrow('Cancelled queued 2');
		expect(workers[0].terminated).toBe(false);
		expect(runner.cancel(999)).toBe(false);

		// Complete active reqId 1
		workers[0].onmessage?.({ data: { id: workers[0].posted[0].id, ok: true, output: new Uint8Array([10]) } });
		expect(Array.from(await p1)).toEqual([10]);

		// Queued reqId 3 must now run on worker 0; reqId 2 was dropped and never posted
		await flushMicrotasks();
		expect(workers[0].posted.map((m) => m.fnName)).toEqual(['fn1', 'fn3']);
		workers[0].onmessage?.({ data: { id: workers[0].posted[1].id, ok: true, output: new Uint8Array([30]) } });
		expect(Array.from(await p3)).toEqual([30]);

		// Now cancel active reqId 10 while reqId 11 is queued
		const p10 = runner.invoke('fn10', new Uint8Array([10]), { reqId: 10 });
		const p11 = runner.invoke('fn11', new Uint8Array([11]), { reqId: 11 });
		await flushMicrotasks();
		expect(workers[0].posted).toHaveLength(3);

		expect(runner.cancel(10, 'Cancelled active 10')).toBe(true);
		expect(workers[0].terminated).toBe(true);
		await expect(p10).rejects.toThrow('Cancelled active 10');

		// New worker 1 must spin up for reqId 11 with wasmBytes re-sent
		await flushMicrotasks();
		expect(workers).toHaveLength(2);
		expect(workers[1].posted[0]?.fnName).toBe('fn11');
		expect(workers[1].posted[0]?.wasmBytes).toBeDefined();
		workers[1].onmessage?.({ data: { id: workers[1].posted[0].id, ok: true, output: new Uint8Array([110]) } });
		expect(Array.from(await p11)).toEqual([110]);

		// terminate() rejects both active and queued tasks
		const p20 = runner.invoke('fn20', new Uint8Array([20]), { reqId: 20 });
		const p21 = runner.invoke('fn21', new Uint8Array([21]), { reqId: 21 });
		await flushMicrotasks();
		runner.terminate();
		expect(workers[1].terminated).toBe(true);
		await expect(p20).rejects.toThrow(/terminated/);
		await expect(p21).rejects.toThrow(/terminated/);
	});

	it('computes RFC SHA-256, scopes remote video tracks, and enforces video tile limits & TLV depth', () => {
		const expectedHash = crypto.createHash('sha256').update('chess:chan-1:peer-7').digest('hex');
		expect(sha256Hex('chess:chan-1:peer-7')).toBe(expectedHash);

		const scoped = buildScopedRemoteVideoState(
			{
				callActive: true,
				roomId: 'room-1',
				entries: [
					{
						peerKey: 'peer-7',
						displayName: 'Bob',
						source: 'camera',
						enabled: true,
						muted: false,
						track: { id: 'cam-t1' } as unknown as MediaStreamTrack
					}
				]
			},
			{ appId: 'chess', channelId: 'chan-1' }
		);
		expect(scoped.snapshot.callActive).toBe(true);
		expect(scoped.snapshot.tracks).toEqual([
			{
				trackId: `cam-${expectedHash.slice(0, 32)}`,
				participantScopedId: expectedHash.slice(0, 32),
				displayName: 'Bob',
				source: 'camera',
				enabled: true,
				muted: false
			}
		]);
		expect(scoped.tracksById.has(`cam-${expectedHash.slice(0, 32)}`)).toBe(true);

		const mkHeader = (commitSeq: number, flags: number, strOff: number, opCount: number) => {
			const b = new Uint8Array(24);
			const dv = new DataView(b.buffer);
			dv.setUint32(0, COMMIT_MAGIC, true);
			dv.setUint16(4, PROTOCOL_VERSION, true);
			dv.setUint16(6, flags, true);
			dv.setUint32(8, commitSeq, true);
			dv.setUint32(12, 0, true);
			dv.setUint32(16, strOff, true);
			dv.setUint32(20, opCount, true);
			return b;
		};
		const mkCreate = (nodeId: number, kind: number, index: number) => {
			const b = new Uint8Array(17);
			const dv = new DataView(b.buffer);
			b[0] = Opcode.CREATE_NODE;
			dv.setUint16(1, 14, true);
			dv.setUint32(3, nodeId, true);
			dv.setUint16(7, kind, true);
			dv.setUint32(9, 0, true);
			dv.setUint32(13, index, true);
			return b;
		};
		const mkDestroy = (nodeId: number) => {
			const b = new Uint8Array(7);
			const dv = new DataView(b.buffer);
			b[0] = Opcode.DESTROY_SUBTREE;
			dv.setUint16(1, 4, true);
			dv.setUint32(3, nodeId, true);
			return b;
		};
		const concat = (...parts: Uint8Array[]) => {
			const out = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
			let off = 0;
			for (const p of parts) {
				out.set(p, off);
				off += p.byteLength;
			}
			return out;
		};
		const commitOps = (commitSeq: number, ops: Uint8Array[]) => {
			const body = concat(...ops);
			return concat(mkHeader(commitSeq, 0, 24 + body.byteLength, ops.length), body);
		};

		// Limits resolve to 0 when sfu_remote_video is disabled, 4 standard, 6 elevated.
		expect(
			resolveCappWireLimits({
				id: 'x',
				version: '1.0.0',
				version_code: 1,
				sdk_api_version: 1,
				min_host_version: '2.5.0',
				ui_mode: 'retained',
				entry: 'app.js',
				requested_tier: 'elevated',
				capabilities: {
					kv_local_quota_mb: 1,
					auth_audiences: [],
					network_allowlist: [],
					image_proxy_allowlist: [],
					chat_card_post: false,
					sfu_audio_meter: false,
					sfu_remote_video: false,
					payments: false
				}
			}).maxVideoTiles
		).toBe(0);
		expect(STANDARD_CAPP_LIMITS.maxVideoTiles).toBe(4);
		expect(ELEVATED_CAPP_LIMITS.maxVideoTiles).toBe(9);

		const tree = new CappHostTree(STANDARD_CAPP_LIMITS);
		for (let i = 1; i <= 4; i++) {
			tree.applyCommitBytes(commitOps(i, [mkCreate(i, NodeKind.VIDEO_TILE, i - 1)]));
		}
		expect(() => tree.applyCommitBytes(commitOps(5, [mkCreate(5, NodeKind.VIDEO_TILE, 4)]))).toThrow(/maxVideoTiles/);
		tree.applyCommitBytes(commitOps(5, [mkDestroy(1)]));
		expect(() => tree.applyCommitBytes(commitOps(6, [mkCreate(6, NodeKind.VIDEO_TILE, 3)]))).not.toThrow();

		// Deeply nested TLV_STRUCT (> 32) is rejected.
		let nestedTlv = new Uint8Array([0, 0, TypeTag.BOOL, 1, 0, 1]);
		for (let d = 0; d < 35; d++) {
			const hdr = new Uint8Array(7);
			const dv = new DataView(hdr.buffer);
			dv.setUint16(0, PropId.VARIANT, true);
			hdr[2] = TypeTag.TLV_STRUCT;
			dv.setUint16(3, 2 + nestedTlv.byteLength, true);
			dv.setUint16(5, 1, true);
			nestedTlv = concat(hdr, nestedTlv);
		}
		const patchHeader = new Uint8Array(9);
		const pdv = new DataView(patchHeader.buffer);
		patchHeader[0] = Opcode.PATCH_PROPS;
		pdv.setUint16(1, 6 + nestedTlv.byteLength, true);
		pdv.setUint32(3, 2, true);
		pdv.setUint16(7, 1, true);
		expect(() => tree.applyCommitBytes(commitOps(7, [concat(patchHeader, nestedTlv)]))).toThrow(/nesting depth/);
	});

	it('renders VIDEO_TILE <video> elements with fit/mirror/muted/state transitions and cleanup', () => {
		const makeMockEl = (tag: string): Record<string, any> => {
			const attrs: Record<string, string> = {};
			const childNodes: Array<Record<string, any>> = [];
			return {
				tagName: tag.toUpperCase(),
				className: '',
				style: {},
				dataset: {},
				textContent: '',
				dir: '',
				muted: false,
				controls: true,
				autoplay: false,
				playsInline: false,
				disablePictureInPicture: false,
				srcObject: null,
				children: { item: (idx: number) => childNodes[idx] ?? null },
				addEventListener: () => undefined,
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
		};
		const mockDoc = { createElement: (tag: string) => makeMockEl(tag) };
		const hostEl = makeMockEl('div');
		hostEl.ownerDocument = mockDoc;
		hostEl.attachShadow = () => makeMockEl('shadow-root');

		const mockStream = { id: 'stream-peer', getTracks: () => [{ id: 'trk-1' }] } as unknown as MediaStream;
		const renderer = new CappShadowRenderer(hostEl as unknown as HTMLElement, {
			sendControlMessage: () => undefined,
			limits: STANDARD_CAPP_LIMITS,
			sfuRemoteVideoEnabled: true,
			resolveRemoteVideoStream: (tid) => (tid === 'cam-peer' ? mockStream : null)
		});
		renderer.setAuthorizedRemoteVideoTracks([]);

		const strings = ['cam-peer'];
		const strTable = (() => {
			const sBytes = new TextEncoder().encode(strings[0]!);
			const out = new Uint8Array(8 + sBytes.byteLength);
			const dv = new DataView(out.buffer);
			dv.setUint32(0, 1, true);
			dv.setUint32(4, sBytes.byteLength, true);
			out.set(sBytes, 8);
			return out;
		})();

		const buildOpsCommit = (seq: number, withStrings: boolean, ops: Uint8Array[]) => {
			const bodyLen = ops.reduce((s, o) => s + o.byteLength, 0);
			const st = withStrings ? strTable : new Uint8Array(0);
			const out = new Uint8Array(24 + bodyLen + st.byteLength);
			const dv = new DataView(out.buffer);
			dv.setUint32(0, COMMIT_MAGIC, true);
			dv.setUint16(4, PROTOCOL_VERSION, true);
			dv.setUint16(6, withStrings ? 1 : 0, true);
			dv.setUint32(8, seq, true);
			dv.setUint32(12, 0, true);
			dv.setUint32(16, 24 + bodyLen, true);
			dv.setUint32(20, ops.length, true);
			let off = 24;
			for (const op of ops) {
				out.set(op, off);
				off += op.byteLength;
			}
			out.set(st, off);
			return out;
		};

		const opCreate = new Uint8Array(17);
		{
			const dv = new DataView(opCreate.buffer);
			opCreate[0] = Opcode.CREATE_NODE;
			dv.setUint16(1, 14, true);
			dv.setUint32(3, 10, true);
			dv.setUint16(7, NodeKind.VIDEO_TILE, true);
			dv.setUint32(9, 0, true);
			dv.setUint32(13, 0, true);
		}
		const opPatch = new Uint8Array(3 + 4 + 2 + 9 + 9 + 6 + 9);
		{
			const dv = new DataView(opPatch.buffer);
			opPatch[0] = Opcode.PATCH_PROPS;
			dv.setUint16(1, opPatch.byteLength - 3, true);
			dv.setUint32(3, 10, true);
			dv.setUint16(7, 4, true);
			// TRACK_ID = STRING_REF 0
			dv.setUint16(9, PropId.TRACK_ID, true);
			opPatch[11] = TypeTag.STRING_REF;
			dv.setUint16(12, 4, true);
			dv.setUint32(14, 0, true);
			// VIDEO_FIT = CONTAIN (1)
			dv.setUint16(18, PropId.VIDEO_FIT, true);
			opPatch[20] = TypeTag.I32;
			dv.setUint16(21, 4, true);
			dv.setInt32(23, VideoFit.CONTAIN, true);
			// MIRROR = true
			dv.setUint16(27, PropId.MIRROR, true);
			opPatch[29] = TypeTag.BOOL;
			dv.setUint16(30, 1, true);
			opPatch[32] = 1;
			// VIDEO_QUALITY = HIGH (3)
			dv.setUint16(33, PropId.VIDEO_QUALITY, true);
			opPatch[35] = TypeTag.I32;
			dv.setUint16(36, 4, true);
			dv.setInt32(38, VideoQuality.HIGH, true);
		}

		renderer.applyCommit(buildOpsCommit(1, true, [opCreate, opPatch]));
		const videoEl = renderer.getElement(10) as unknown as Record<string, any>;
		expect(videoEl.tagName).toBe('VIDEO');
		expect(videoEl.muted).toBe(true);
		expect(videoEl.controls).toBe(false);
		expect(videoEl.playsInline).toBe(true);
		expect(videoEl.style.objectFit).toBe('contain');
		expect(videoEl.style.transform).toBe('scaleX(-1)');
		expect(videoEl.dataset.videoQuality).toBe('high');
		expect(videoEl.dataset.videoState).toBe('unavailable');
		expect(videoEl.srcObject).toBeNull();

		renderer.setAuthorizedRemoteVideoTracks(['cam-peer']);
		expect(videoEl.dataset.videoState).toBe('active');
		expect(videoEl.srcObject).toBe(mockStream);
		expect(renderer.getBoundVideoTiles()).toEqual([
			{ nodeId: 10, trackId: 'cam-peer', fit: 'contain', mirror: true, quality: 'high', state: 'active' }
		]);

		renderer.destroy();
		expect(videoEl.srcObject).toBeNull();
	});

	it('hardens NET URLs, IP literals, headers, redirects, sizes, and AbortSignal cancellation', async () => {
		expect(normalizeHttpsOrigin('https://Api.Example.com:443/v1/move')).toEqual({
			origin: 'https://api.example.com',
			hostname: 'api.example.com'
		});
		expect(normalizeHttpsOrigin('https://user:pass@api.example.com/v1')).toBeNull();
		expect(isBlockedIpLiteral('127.0.0.1')).toBe(true);
		expect(isBlockedIpLiteral('169.254.169.254')).toBe(true);
		expect(isBlockedIpLiteral('[::ffff:7f00:1]')).toBe(true);
		expect(isBlockedIpLiteral('[::1]')).toBe(true);
		expect(isBlockedIpLiteral('93.184.216.34')).toBe(false);

		await expect(executeCappNetFetch({ url: 'https://127.0.0.1/secret' }, { allowlist: ['https://127.0.0.1'] })).rejects.toMatchObject({
			code: CapStatus.SSRF_BLOCKED
		});

		await expect(
			executeCappNetFetch(
				{ url: 'https://api.example.com/redirect' },
				{
					allowlist: ['https://api.example.com'],
					fetchImpl: (async () => ({ status: 302, type: 'basic', headers: new Headers(), text: async () => '' })) as unknown as typeof fetch
				}
			)
		).rejects.toMatchObject({ code: CapStatus.SSRF_BLOCKED });

		let seenInit: RequestInit | undefined;
		const okRes = await executeCappNetFetch(
			{
				url: 'https://api.example.com/move',
				init: {
					method: 'POST',
					headers: { Authorization: 'Bearer tok', Cookie: 'secret=1', 'X-Ctl': 'a\nb' },
					body: '{"move":"e2e4"}'
				}
			},
			{
				allowlist: ['https://api.example.com/'],
				fetchImpl: (async (_u: RequestInfo | URL, init?: RequestInit) => {
					seenInit = init;
					return {
						status: 200,
						type: 'basic',
						headers: new Headers({ 'content-type': 'application/json', 'set-cookie': 'a=b' }),
						text: async () => '{"ok":true}'
					} as unknown as Response;
				}) as typeof fetch
			}
		);
		expect(seenInit?.credentials).toBe('omit');
		expect(seenInit?.redirect).toBe('manual');
		expect(seenInit?.headers).toEqual({ Authorization: 'Bearer tok' });
		expect(okRes).toEqual({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' });

		const parsedAssertion = parseMezonWebAppDataAssertion(
			'query_id=q-web&user=%7B%22id%22%3A%2242%22%2C%22username%22%3A%22alice%22%2C%22display_name%22%3A%22Alice+W%22%7D&auth_date=1767000000&signature=c2ln&hash=abcd',
			{ id: '42' },
			240_000,
			1_767_000_000_000
		);
		expect(parsedAssertion).toEqual({
			webAppData:
				'query_id=q-web&user=%7B%22id%22%3A%2242%22%2C%22username%22%3A%22alice%22%2C%22display_name%22%3A%22Alice+W%22%7D&auth_date=1767000000&signature=c2ln&hash=abcd',
			queryId: 'q-web',
			authDate: 1767000000,
			expiresAtMs: 1767000240000,
			user: {
				id: '42',
				username: 'alice',
				displayName: 'Alice W'
			}
		});

		const bigIntWebAppData =
			'query_id=q-big&user=%7B%22id%22%3A1840662021050208256%2C%22username%22%3A%22big%22%7D&auth_date=1767000000&hash=abcd';
		expect(parseMezonWebAppDataAssertion(bigIntWebAppData, { id: '1840662021050208256' }, 240_000, 1_767_000_000_000).user.id).toBe(
			'1840662021050208256'
		);
		expect(parseMezonWebAppDataAssertion(bigIntWebAppData, undefined, 240_000, 1_767_000_000_000).user.id).toBe('1840662021050208256');

		await expect(
			executeCappNetFetch(
				{ url: 'https://api.example.com/big-resp' },
				{
					allowlist: ['https://api.example.com'],
					fetchImpl: (async () => ({
						status: 200,
						type: 'basic',
						headers: new Headers({ 'content-length': String(3 * 1024 * 1024) }),
						text: async () => ''
					})) as unknown as typeof fetch
				}
			)
		).rejects.toMatchObject({ code: CapStatus.QUOTA_EXCEEDED });
	});

	it('normalizes private voice room keys and enables maxVideoTiles for sfu_voice_room', () => {
		expect(normalizeVoiceRoomKey('  match-42:board_1.a  ')).toBe('match-42:board_1.a');
		expect(() => normalizeVoiceRoomKey('')).toThrow();
		expect(() => normalizeVoiceRoomKey('../escape')).toThrow();
		expect(() => normalizeVoiceRoomKey('bad room')).toThrow();
		expect(
			resolveCappWireLimits({
				id: 'ai.mezon.voice-test',
				version: '1.0.0',
				version_code: 1,
				sdk_api_version: 1,
				min_host_version: '2.4.0',
				ui_mode: 'retained',
				entry: 'dist/app.wasm',
				requested_tier: 'standard',
				capabilities: {
					kv_local_quota_mb: 1,
					auth_audiences: [],
					network_allowlist: [],
					image_proxy_allowlist: [],
					chat_card_post: false,
					sfu_audio_meter: false,
					sfu_remote_video: false,
					sfu_voice_room: true,
					payments: false
				}
			}).maxVideoTiles
		).toBe(STANDARD_CAPP_LIMITS.maxVideoTiles);
	});

	it('rejects tampered digests, bad Ed25519 signatures, revocations, downgrades, zstd zip bombs, and invalid manifests', async () => {
		clearCappVersionCodeStoreForTests();
		const devKey = generateEphemeralTestEd25519Key();
		const regKey = generateEphemeralTestEd25519Key();
		const otherKey = generateEphemeralTestEd25519Key();
		const trust = {
			trustedDeveloperKeys: devKey.publicKeyHex,
			trustedRegistryKeys: regKey.publicKeyHex
		};
		expect(parseEd25519KeyMap(devKey.publicKeyHex, 'dev').get(devKey.keyIdHex)).toBe(devKey.publicKeyHex);
		expect(deriveEd25519KeyIdHex(devKey.publicKeyHex)).toBe(devKey.keyIdHex);

		const validBytes = buildSignedTestMza({ manifest: { version_code: 5 }, devKey, regKey });
		await expect(loadAndValidateMzaBundle(validBytes, {})).rejects.toThrow(/NX_CAPP_TRUSTED_DEVELOPER_KEYS/);
		await expect(
			loadAndValidateMzaBundle(validBytes, { trustedDeveloperKeys: otherKey.publicKeyHex, trustedRegistryKeys: regKey.publicKeyHex })
		).rejects.toThrow(/Developer Ed25519/i);
		await expect(
			loadAndValidateMzaBundle(validBytes, { trustedDeveloperKeys: devKey.publicKeyHex, trustedRegistryKeys: otherKey.publicKeyHex })
		).rejects.toThrow(/Registry Ed25519/i);

		// Tampered chunk bytes
		const tamperedChunk = new Uint8Array(validBytes);
		tamperedChunk[tamperedChunk.byteLength - 200] ^= 0xff;
		await expect(loadAndValidateMzaBundle(tamperedChunk, trust)).rejects.toThrow(/Chunk SHA-256 verification failed/i);

		// Tampered signature
		const tamperedSig = new Uint8Array(validBytes);
		tamperedSig[tamperedSig.byteLength - 196 + 24] ^= 0x01;
		await expect(loadAndValidateMzaBundle(tamperedSig, trust)).rejects.toThrow(/signature verification failed/i);

		// Revocation enforcement
		await expect(
			loadAndValidateMzaBundle(validBytes, {
				...trust,
				revocations: [{ app_id: 'ai.mezon.validate', max_revoked_version_code: 5, reason: 'revoked in test' }]
			})
		).rejects.toThrow(/revoked/);

		// Anti-downgrade version store enforcement
		const versionStore = new CappVersionCodeStore();
		const v5 = await loadAndValidateMzaBundle(validBytes, { ...trust, versionStore });
		expect(v5.bundle.manifest.version_code).toBe(5);
		const downgradeBytes = buildSignedTestMza({ manifest: { version_code: 4 }, devKey, regKey });
		await expect(loadAndValidateMzaBundle(downgradeBytes, { ...trust, versionStore })).rejects.toThrow(/downgrade/i);

		// Zstd uncompressed size mismatch / zip-bomb guard
		const zipBombBytes = buildSignedTestMza({
			files: [{ path: 'dist/app.wasm', data: buildMinimalCappWasm(), codec: 1, uncompressedSize: 999 }],
			devKey,
			regKey
		});
		await expect(loadAndValidateMzaBundle(zipBombBytes, trust)).rejects.toThrow(/Zstd size mismatch/i);

		// Manifest validation rejects bad id / missing fields / invalid UI mode / retained .js entry
		expect(() => validateManifest({ id: 'invalid', version: '1.0.0' })).toThrow(/Invalid reverse-DNS app id/i);
		const baseManifest = {
			id: 'ai.mezon.validate',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: '2.4.0',
			requested_tier: 'standard',
			capabilities: {
				kv_local_quota_mb: 1,
				auth_audiences: [],
				network_allowlist: [],
				image_proxy_allowlist: [],
				chat_card_post: false,
				sfu_audio_meter: false,
				payments: false
			}
		};
		expect(() => validateManifest({ ...baseManifest, ui_mode: 'retained', entry: 'dist/app.js' })).toThrow(/\.wasm/i);
		expect(validateManifest({ ...baseManifest, ui_mode: 'retained', entry: 'dist/app.wasm' }).entry).toBe('dist/app.wasm');
		expect(() => validateManifest({ ...baseManifest, ui_mode: 'webview', entry: 'dist/index.html' })).toThrow(/ui_mode/i);
		expect(() => validateManifest({ ...baseManifest, ui_mode: 'retained', entry: 'dist/index.html' })).toThrow(/\.wasm/i);
		expect(() => validateManifest({ ...baseManifest, ui_mode: 'retained', entry: 'dist/app.wasm', webview: { presentation: 'stage' } })).toThrow(
			/webview mode is not supported/i
		);
	});

	it('hardens sandbox CSP, SandboxWatchdog, bootstrap origin, bundle URLs, and auth_date TTL', async () => {
		const csp = buildSandboxCsp({ enableWasm: true });
		expect(csp).toContain("worker-src 'none'");
		expect(csp).toContain("child-src 'none'");
		expect(csp).toContain("object-src 'none'");
		expect(csp).toContain("img-src 'none'; style-src 'none';");
		expect(csp).toContain("'wasm-unsafe-eval'");

		expect(resolveRetainedSandboxBootstrapUrl('null')).toBe('/assets/capp-sandbox-bootstrap.js');
		expect(resolveRetainedSandboxRelayUrl('null')).toBe('/assets/capp-sandbox-relay.js');
		expect(() => validateBundleFetchUrl('http://cdn.mezon.ai/app.mza')).toThrow(/https/);
		expect(() => validateBundleFetchUrl('https://127.0.0.1/app.mza')).toThrow(/SSRF/);

		let timedOut = false;
		const watchdog = new SandboxWatchdog(
			20,
			() => undefined,
			() => {
				timedOut = true;
			}
		);
		watchdog.start();
		await new Promise((r) => setTimeout(r, 45));
		watchdog.stop();
		expect(timedOut).toBe(true);

		const parsedExpired = parseMezonWebAppDataAssertion(
			'query_id=q-exp&user=%7B%22id%22%3A%2242%22%7D&auth_date=1767000000&hash=abcd',
			{ id: '42' },
			240_000,
			1_767_001_000_000
		);
		expect(parsedExpired.expiresAtMs).toBeLessThan(1_767_001_000_000);
	});

	it('supports ShadowRenderer variant tokens, UNSET clearing, destroy-before-create ordering, Surface2D save/restore/radius, wire caps, and Wasm/gesture caps', async () => {
		const canvasOps: string[] = [];
		const ctxStateStack: Array<{ fillStyle: string; globalAlpha: number }> = [];
		const mockCtx = {
			fillStyle: '#000',
			strokeStyle: '#000',
			lineWidth: 1,
			lineCap: 'butt',
			lineJoin: 'miter',
			font: '12px sans-serif',
			globalAlpha: 1,
			save: () => {
				canvasOps.push('save');
				ctxStateStack.push({ fillStyle: mockCtx.fillStyle, globalAlpha: mockCtx.globalAlpha });
			},
			restore: () => {
				canvasOps.push('restore');
				const prev = ctxStateStack.pop();
				if (prev) {
					mockCtx.fillStyle = prev.fillStyle;
					mockCtx.globalAlpha = prev.globalAlpha;
				}
			},
			transform: () => canvasOps.push('transform'),
			fillRect: () => canvasOps.push('fillRect'),
			beginPath: () => undefined,
			roundRect: () => canvasOps.push('roundRect'),
			fill: () => canvasOps.push(`fill:${mockCtx.fillStyle}:alpha=${mockCtx.globalAlpha}`),
			moveTo: () => undefined,
			lineTo: () => undefined,
			stroke: () => canvasOps.push(`stroke:${mockCtx.lineCap}:${mockCtx.lineJoin}`),
			fillText: () => undefined,
			arc: () => undefined,
			closePath: () => undefined,
			clip: () => undefined,
			quadraticCurveTo: () => undefined,
			bezierCurveTo: () => undefined,
			rect: () => undefined
		};
		const mkDom = (tag: string): Record<string, any> => {
			const attrs: Record<string, string> = {};
			const childNodes: Array<Record<string, any>> = [];
			const el: Record<string, any> = {
				tagName: tag.toUpperCase(),
				className: '',
				style: {},
				dataset: {},
				textContent: '',
				dir: '',
				disabled: false,
				width: 0,
				height: 0,
				childNodes,
				children: { item: (idx: number) => childNodes[idx] ?? null },
				addEventListener: () => undefined,
				removeEventListener: () => undefined,
				setAttribute: (k: string, v: string) => {
					attrs[k] = v;
				},
				removeAttribute: (k: string) => {
					delete attrs[k];
				},
				getAttribute: (k: string) => attrs[k] ?? null,
				appendChild: (c: Record<string, any>) => {
					childNodes.push(c);
					return c;
				},
				insertBefore: (c: Record<string, any>, ref: Record<string, any> | null) => {
					const idx = ref ? childNodes.indexOf(ref) : -1;
					if (idx >= 0) childNodes.splice(idx, 0, c);
					else childNodes.push(c);
					return c;
				},
				remove: () => undefined,
				getContext: (kind: string) => (kind === '2d' ? mockCtx : null)
			};
			return el;
		};
		const hostEl = mkDom('div');
		hostEl.ownerDocument = { createElement: (t: string) => mkDom(t) };
		hostEl.attachShadow = () => mkDom('shadow-root');

		const renderer = new CappShadowRenderer(hostEl as unknown as HTMLElement, { sendControlMessage: () => undefined });
		const u16 = (n: number) => {
			const b = new Uint8Array(2);
			new DataView(b.buffer).setUint16(0, n, true);
			return b;
		};
		const u32 = (n: number) => {
			const b = new Uint8Array(4);
			new DataView(b.buffer).setUint32(0, n, true);
			return b;
		};
		const mkCreate = (id: number, kind: number, parentId = 0, index = 0) => {
			const b = new Uint8Array(14);
			const dv = new DataView(b.buffer);
			dv.setUint32(0, id, true);
			dv.setUint16(4, kind, true);
			dv.setUint32(6, parentId, true);
			dv.setUint32(10, index, true);
			return { op: Opcode.CREATE_NODE, payload: b };
		};
		const mkDestroy = (id: number) => ({ op: Opcode.DESTROY_SUBTREE, payload: u32(id) });
		const mkPatch = (nodeId: number, propId: number, tag: number, val: Uint8Array) => {
			const b = new Uint8Array(9 + val.byteLength);
			const dv = new DataView(b.buffer);
			dv.setUint32(0, nodeId, true);
			dv.setUint16(4, 1, true);
			dv.setUint16(6, propId, true);
			b[8] = tag;
			// Need full prop len encoded in TLV list
			const full = new Uint8Array(11 + val.byteLength);
			const fdv = new DataView(full.buffer);
			fdv.setUint32(0, nodeId, true);
			fdv.setUint16(4, 1, true);
			fdv.setUint16(6, propId, true);
			full[8] = tag;
			fdv.setUint16(9, val.byteLength, true);
			full.set(val, 11);
			return { op: Opcode.PATCH_PROPS, payload: full };
		};

		// Render button with TokenId.TEXT_DANGER -> 'danger', then update with STRING_REF 'secondary', then UNSET
		renderer.applyCommit(
			buildCommitPacket(1, [
				mkCreate(2, NodeKind.BUTTON, 0, 0),
				mkPatch(2, PropId.VARIANT, TypeTag.TOKEN_ID, u16(TokenId.TEXT_DANGER)),
				mkCreate(3, NodeKind.SURFACE_2D, 0, 1)
			])
		);
		expect(renderer.getElement(2)?.getAttribute('data-variant')).toBe('danger');
		renderer.applyCommit(buildCommitPacket(2, [mkPatch(2, PropId.VARIANT, TypeTag.STRING_REF, u32(0))], ['secondary']));
		expect(renderer.getElement(2)?.getAttribute('data-variant')).toBe('secondary');
		renderer.applyCommit(buildCommitPacket(3, [mkPatch(2, PropId.VARIANT, TypeTag.UNSET, new Uint8Array(0))]));
		expect(renderer.getElement(2)?.getAttribute('data-variant')).toBeNull();

		// Destroy node 2 and recreate node 2 in the SAME commit (destroy-before-create DOM ordering M3)
		const oldBtn = renderer.getElement(2);
		renderer.applyCommit(buildCommitPacket(4, [mkDestroy(2), mkCreate(2, NodeKind.BUTTON, 0, 0)]));
		const newBtn = renderer.getElement(2);
		expect(newBtn).not.toBe(oldBtn);
		expect(newBtn?.tagName).toBe('BUTTON');

		// Surface2D roundRect + stroke + state save/restore
		renderer.applySurface2dPacket(
			encodeSurface2dFrame({
				nodeId: 3,
				frameSeq: 1,
				commands: [
					{ op: Surface2dOp.SAVE },
					{ op: Surface2dOp.TRANSFORM, a: 2, b: 0, c: 0, d: 2, tx: 10, ty: 20 },
					{ op: Surface2dOp.CLIP_RECT, x: 0, y: 0, w: 50, h: 50 },
					{ op: Surface2dOp.FILL_RECT, x: 1, y: 2, w: 20, h: 10, radius: 6, colorRgba: 0xff0000ff },
					{ op: Surface2dOp.RESTORE },
					{
						op: Surface2dOp.STROKE_PATH,
						strokeWidth: 2,
						capJoin: 0x11,
						colorRgba: 0x00ff00ff,
						verbs: [PathVerb.MOVE_TO, PathVerb.LINE_TO],
						points: [0, 0, 8, 8]
					}
				]
			})
		);
		expect(canvasOps).toContain('save');
		expect(canvasOps).toContain('transform');
		expect(canvasOps).toContain('roundRect');
		expect(canvasOps).toContain('restore');
		expect(canvasOps.some((s) => s.startsWith('stroke:round:round'))).toBe(true);

		// Control & HOST_UPDATE encoding
		expect(decodeControlCapCall(new Uint8Array(10))).toBeNull();
		const invalidJsonCap = new Uint8Array(27);
		const idv = new DataView(invalidJsonCap.buffer);
		idv.setUint32(0, CONTROL_MAGIC, true);
		invalidJsonCap[4] = ControlMsgType.CAP_CALL;
		idv.setUint32(5, 1, true);
		idv.setUint16(9, 1, true);
		idv.setUint16(11, 1, true);
		idv.setUint32(21, 2, true);
		invalidJsonCap[25] = 0x7b; // '{'
		invalidJsonCap[26] = 0x20;
		expect(decodeControlCapCall(invalidJsonCap)?.payloadError).toMatch(/JSON/);

		const hostUpdate = encodeControlHostUpdate({
			widthDp: 400,
			heightDp: 600,
			viewportClass: ViewportClass.COMPACT,
			themeTokenSet: ThemeTokenSet.DARK,
			dir: Direction.LTR,
			visibilityState: VisibilityState.VISIBLE
		});
		const hostView = new DataView(hostUpdate.buffer, hostUpdate.byteOffset, hostUpdate.byteLength);
		expect(hostUpdate[4]).toBe(ControlMsgType.HOST_UPDATE);
		expect(hostView.getFloat32(6, true)).toBe(400);
		expect(hostUpdate[30]).toBe(ThemeTokenSet.DARK);
		expect(hostUpdate[32]).toBe(VisibilityState.VISIBLE);

		// Gesture CSPRNG & TTL pruning
		const gestures = new CappGestureTokenRegistry();
		const t1 = gestures.mint(1000);
		const t2 = gestures.mint(1000);
		expect(t2 - t1).not.toBe(1n);
		expect(gestures.consume(t1, 15_000)).toBe(false);

		// Wasm compute caps
		const wasmBadMem = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x05, 0x04, 0x01, 0x00, 0x80, 0x04]); // initial 512 > 256
		const badRunner = new CappWasmComputeRunner({ loadBytes: () => wasmBadMem });
		await expect(badRunner.invoke('fn', new Uint8Array([1]))).rejects.toThrow(new RegExp(String(MAX_WASM_MEMORY_PAGES)));
		const oversizedRunner = new CappWasmComputeRunner({ loadBytes: () => buildMinimalXorWasm() });
		await expect(oversizedRunner.invoke('fn', new Uint8Array(MAX_WASM_INPUT_BYTES + 1))).rejects.toThrow(/1024 KB|exceeds/);
		expect(MAX_WASM_QUEUE_DEPTH).toBe(32);
		renderer.destroy();
	});

	it('encrypts KV records with AES-GCM AAD, guards NaN quota & UTF-8 bytes, and rejects post-close ops', async () => {
		clearInMemoryCappKvForTests();
		expect(() => new CappIsolatedKvStore({ namespace: 'user:u:app:a', quotaBytes: Number.NaN })).toThrow(/quotaBytes/);

		const rows = new Map<string, { namespace: string; key: string; value: string }>();
		const originalIndexedDb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
		const fakeDb = {
			objectStoreNames: { contains: (name: string) => name === 'records' },
			onversionchange: null,
			close: () => undefined,
			transaction: () => {
				const tx: Record<string, any> = {
					oncomplete: null,
					objectStore: () => ({
						get: ([ns, key]: [string, string]) => {
							const req: Record<string, any> = { result: rows.get(`${ns}\0${key}`) };
							queueMicrotask(() => {
								req.onsuccess?.();
								queueMicrotask(() => tx.oncomplete?.());
							});
							return req;
						},
						put: (rec: { namespace: string; key: string; value: string }) => {
							rows.set(`${rec.namespace}\0${rec.key}`, rec);
							const req: Record<string, any> = { result: undefined };
							queueMicrotask(() => {
								req.onsuccess?.();
								queueMicrotask(() => tx.oncomplete?.());
							});
							return req;
						},
						index: () => ({
							getAll: (ns: string) => {
								const req: Record<string, any> = { result: Array.from(rows.values()).filter((r) => r.namespace === ns) };
								queueMicrotask(() => req.onsuccess?.());
								return req;
							}
						})
					})
				};
				return tx;
			}
		};
		Object.defineProperty(globalThis, 'indexedDB', {
			value: {
				open: () => {
					const req: Record<string, any> = { result: fakeDb };
					queueMicrotask(() => req.onsuccess?.());
					return req;
				},
				deleteDatabase: () => {
					const req: Record<string, any> = {};
					queueMicrotask(() => req.onsuccess?.());
					return req;
				}
			},
			configurable: true,
			writable: true
		});

		try {
			const kv = new CappIsolatedKvStore({ namespace: 'user:enc:app:1', quotaBytes: 20 });
			await kv.set('emoji', '😀'); // 5 + 4 = 9 UTF-8 bytes
			expect(await kv.usageBytes()).toBe(9);
			expect(await kv.listKeys('em')).toEqual(['emoji']);
			expect(await kv.get('emoji')).toBe('😀');
			const rawStored = rows.get('user:enc:app:1\0emoji')?.value ?? '';
			expect(rawStored).toContain('v1:');
			expect(rawStored).not.toContain('😀');

			// Copying ciphertext to another key fails AAD check and throws authentication error
			rows.set('user:enc:app:1\0forged', { namespace: 'user:enc:app:1', key: 'forged', value: rawStored });
			await expect(kv.get('forged')).rejects.toThrow(/authentication failed/i);
		} finally {
			if (originalIndexedDb !== undefined) {
				Object.defineProperty(globalThis, 'indexedDB', { value: originalIndexedDb, configurable: true, writable: true });
			} else {
				delete (globalThis as Record<string, unknown>).indexedDB;
			}
		}
	});

	it('wires CappPrivateVoiceController SFU signaling, remote audio playback, and clean disposal of pending tracks', async () => {
		const originalWs = globalThis.WebSocket;
		const originalRtc = globalThis.RTCPeerConnection;
		const originalDoc = (globalThis as { document?: unknown }).document;
		const originalMediaStream = (globalThis as { MediaStream?: unknown }).MediaStream;

		const createdAudios: Array<{
			autoplay: boolean;
			playsInline: boolean;
			srcObject: unknown;
			play: jest.Mock;
			pause: jest.Mock;
			remove: jest.Mock;
		}> = [];
		const mockSockets: Array<{ sent: string[]; onopen?: () => void; onmessage?: (ev: { data: string }) => void; close: jest.Mock }> = [];
		const stoppedTracks: string[] = [];

		class MockWs {
			static OPEN = 1;
			readyState = 1;
			sent: string[] = [];
			onopen?: () => void;
			onmessage?: (ev: { data: string }) => void;
			onerror?: () => void;
			onclose?: () => void;
			close = jest.fn();
			constructor(_url: string) {
				mockSockets.push(this);
				queueMicrotask(() => this.onopen?.());
			}
			send(data: string) {
				this.sent.push(data);
			}
		}
		class MockRtc {
			connectionState = 'connected';
			ontrack?: (ev: { track: MediaStreamTrack; transceiver?: { mid?: string | null }; streams?: MediaStream[] }) => void;
			onicecandidate?: (ev: { candidate: RTCIceCandidate | null }) => void;
			onconnectionstatechange?: () => void;
			getTransceivers() {
				return [];
			}
			addTransceiver() {
				return { sender: { replaceTrack: async () => undefined }, setDirection: () => undefined };
			}
			async setRemoteDescription() {
				return undefined;
			}
			async createAnswer() {
				return { sdp: 'v=0', type: 'answer' as const };
			}
			async setLocalDescription() {
				return undefined;
			}
			async addIceCandidate() {
				return undefined;
			}
			close() {
				return undefined;
			}
		}
		class MockMediaStream {
			constructor(public readonly tracks: MediaStreamTrack[] = []) {}
			getTracks() {
				return this.tracks;
			}
			getAudioTracks() {
				return this.tracks;
			}
		}

		Object.defineProperty(globalThis, 'WebSocket', { value: MockWs, configurable: true, writable: true });
		Object.defineProperty(globalThis, 'RTCPeerConnection', { value: MockRtc, configurable: true, writable: true });
		Object.defineProperty(globalThis, 'MediaStream', { value: MockMediaStream, configurable: true, writable: true });
		Object.defineProperty(globalThis, 'document', {
			value: {
				createElement: (tag: string) => {
					if (tag === 'audio') {
						const el = {
							autoplay: false,
							muted: false,
							playsInline: false,
							srcObject: null,
							setAttribute: jest.fn(),
							play: jest.fn(async () => undefined),
							pause: jest.fn(),
							remove: jest.fn()
						};
						createdAudios.push(el);
						return el;
					}
					return {};
				},
				body: null
			},
			configurable: true,
			writable: true
		});

		try {
			// Reject JWT scoped to normal channelId rather than private Capp room
			const normalRoomToken = `h.${Buffer.from(JSON.stringify({ room: 'ch-main' })).toString('base64url')}.s`;
			const guardCtrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: 'ch-main',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: normalRoomToken, url: 'wss://sfu.example.com' }),
				mediaDevices: { getUserMedia: async () => new MockMediaStream([]) as unknown as MediaStream }
			});
			await expect(guardCtrl.join({ roomKey: 'm1', audio: false, video: false })).rejects.toThrow(/Private Capp voice token/);
			guardCtrl.dispose();

			// Dispose during pending getUserMedia stops acquired track immediately
			let resolveGum!: (s: MediaStream) => void;
			let notifyGumCalled!: () => void;
			const gumCalled = new Promise<void>((r) => {
				notifyGumCalled = r;
			});
			const pendingTrack = { id: 'mic-1', kind: 'audio', stop: () => stoppedTracks.push('mic-1') } as unknown as MediaStreamTrack;
			const pendingCtrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: 'ch-main',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: 'tok', url: 'https://sfu.example.com' }),
				mediaDevices: {
					getUserMedia: () => {
						notifyGumCalled();
						return new Promise<MediaStream>((resolve) => {
							resolveGum = resolve;
						});
					}
				}
			});
			const joinProm = pendingCtrl.join({ roomKey: 'm1', audio: true, video: false });
			await gumCalled;
			pendingCtrl.dispose();
			resolveGum(new MockMediaStream([pendingTrack]) as unknown as MediaStream);
			await expect(joinProm).rejects.toThrow(/cancelled|disposed|destroyed/i);
			expect(stoppedTracks).toContain('mic-1');

			// Full SFU joined + room_snapshot + ping->pong + audio attachment + peer_left cleanup
			const ctrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: 'ch-main',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: 'tok', url: 'https://sfu.example.com' }),
				mediaDevices: { getUserMedia: async () => new MockMediaStream([]) as unknown as MediaStream }
			});
			const activeJoin = ctrl.join({ roomKey: 'm2', audio: false, video: false });
			await new Promise((r) => setTimeout(r, 10));
			const ws = mockSockets[mockSockets.length - 1]!;
			ws.onmessage?.({ data: JSON.stringify({ type: 'joined', peer_id: 'p-self' }) });
			ws.onmessage?.({
				data: JSON.stringify({
					type: 'room_snapshot',
					self_peer_id: 'p-self',
					members: [{ peer_id: 'p-2', user_id: 'u2', display_name: 'Bob', audio: true }]
				})
			});
			await activeJoin;

			ws.onmessage?.({ data: JSON.stringify({ type: 'ping', timestamp: 12345 }) });
			expect(ws.sent.some((s) => JSON.parse(s).type === 'pong' && JSON.parse(s).timestamp === 12345)).toBe(true);

			// Server offer with offer_generation propagates generation cleanly into answer
			ws.onmessage?.({ data: JSON.stringify({ type: 'offer', sdp: 'v=0', offer_generation: 7 }) });
			await new Promise((r) => setTimeout(r, 10));
			expect(ws.sent.some((s) => JSON.parse(s).type === 'answer' && JSON.parse(s).offer_generation === 7)).toBe(true);

			// Simulate remote audio track for peer p-2 -> creates & plays <audio> element, then peer_left cleans it up
			const remoteAudio = {
				id: 'rem-aud-1',
				kind: 'audio',
				label: '',
				enabled: true,
				readyState: 'live',
				stop: jest.fn()
			} as unknown as MediaStreamTrack;
			const pc = (ctrl as unknown as { pc: MockRtc }).pc;
			pc.ontrack?.({ track: remoteAudio, streams: [{ id: 'p-2' }] as unknown as MediaStream[] });
			expect(createdAudios).toHaveLength(1);
			expect(createdAudios[0]!.play).toHaveBeenCalledTimes(1);

			ws.onmessage?.({ data: JSON.stringify({ type: 'peer_left', peer_id: 'p-2' }) });
			expect(createdAudios[0]!.remove).toHaveBeenCalledTimes(1);
			ctrl.dispose();

			// Reject JWT with missing/empty room, channelId match, or malformed claims; accept numeric hashed room & scoped room
			const emptyRoomToken = `h.${Buffer.from(JSON.stringify({ room: '   ' })).toString('base64url')}.s`;
			const missingRoomToken = `h.${Buffer.from(JSON.stringify({ sub: 'u1' })).toString('base64url')}.s`;
			const malformedJwt = 'h.not-valid-json!.s';
			const exactRoomToken = `h.${Buffer.from(JSON.stringify({ room: 'capp:app-v:m1' })).toString('base64url')}.s`;
			const hashedNumRoomToken = `h.${Buffer.from(JSON.stringify({ room: 9876543210123 })).toString('base64url')}.s`;
			const largeHashRawPayload = '{"room":1840662021050208999,"sub":"u1"}';
			const largeHashedRoomToken = `h.${Buffer.from(largeHashRawPayload).toString('base64url')}.s`;
			const sameChannelNumericToken = `h.${Buffer.from('{"room":1840662021050208256}').toString('base64url')}.s`;

			for (const badToken of [emptyRoomToken, missingRoomToken, malformedJwt]) {
				const badJwtCtrl = new CappPrivateVoiceController({
					appId: 'app-v',
					channelId: 'ch-main',
					userId: 'u1',
					displayName: 'Alice',
					requestMeetToken: async () => ({ token: badToken, url: '' })
				});
				await expect(badJwtCtrl.join({ roomKey: 'm1', audio: false, video: false })).rejects.toThrow(
					/Private Capp voice token must be scoped to an isolated Capp room/
				);
				badJwtCtrl.dispose();
			}
			const sameChannelCtrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: '1840662021050208256',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: sameChannelNumericToken, url: '' })
			});
			await expect(sameChannelCtrl.join({ roomKey: 'm1', audio: false, video: false })).rejects.toThrow(
				/Private Capp voice token must be scoped to an isolated Capp room/
			);
			sameChannelCtrl.dispose();

			for (const [label, tok, expectedJoinRoom] of [
				['string scoped', exactRoomToken, 'capp:app-v:m1'],
				['numeric hash', hashedNumRoomToken, 9876543210123],
				['19-digit hash', largeHashedRoomToken, '1840662021050208999']
			] as const) {
				const okCtrl = new CappPrivateVoiceController({
					appId: 'app-v',
					channelId: label === '19-digit hash' ? '1840662021050208256' : 'ch-main',
					userId: 'u1',
					displayName: 'Alice',
					requestMeetToken: async () => ({ token: tok, url: 'wss://sfu.example.com' })
				});
				const okJoin = okCtrl.join({ roomKey: 'm1', audio: false, video: false });
				await new Promise((r) => setTimeout(r, 10));
				const wsOk = mockSockets[mockSockets.length - 1]!;
				const joinMsg = JSON.parse(wsOk.sent[0] ?? '{}') as { type?: string; room?: unknown };
				expect(joinMsg.type).toBe('join');
				expect(joinMsg.room).toBe(expectedJoinRoom);
				wsOk.onmessage?.({ data: JSON.stringify({ type: 'joined', peer_id: 'p-self' }) });
				wsOk.onmessage?.({ data: JSON.stringify({ type: 'room_snapshot', self_peer_id: 'p-self', members: [] }) });
				const snap = await okJoin;
				expect(snap.state).toBe('connected');
				expect(snap.roomKey).toBe('m1');
				okCtrl.dispose();
			}

			// #9: leave() / dispose() during pending setCameraEnabled(true) & setScreenShareEnabled(true) stops tracks and rejects
			let resolveCamGum!: (s: MediaStream) => void;
			let notifyCamGum!: () => void;
			const camGumCalled = new Promise<void>((r) => {
				notifyCamGum = r;
			});
			const camTrack = { id: 'cam-1', kind: 'video', stop: () => stoppedTracks.push('cam-1') } as unknown as MediaStreamTrack;
			const camCtrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: 'ch-main',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: 'tok', url: '' }),
				mediaDevices: {
					getUserMedia: () => {
						notifyCamGum();
						return new Promise<MediaStream>((resolve) => {
							resolveCamGum = resolve;
						});
					}
				}
			});
			await camCtrl.join({ roomKey: 'm-cam', audio: false, video: false });
			const camEnableProm = camCtrl.setCameraEnabled(true);
			await camGumCalled;
			await camCtrl.leave();
			resolveCamGum({ getVideoTracks: () => [camTrack], getTracks: () => [camTrack] } as unknown as MediaStream);
			await expect(camEnableProm).rejects.toThrow(/Private voice session no longer active/);
			expect(stoppedTracks).toContain('cam-1');
			camCtrl.dispose();

			let resolveScreenGdm!: (s: MediaStream) => void;
			let notifyScreenGdm!: () => void;
			const screenGdmCalled = new Promise<void>((r) => {
				notifyScreenGdm = r;
			});
			const screenTrack = { id: 'scr-1', kind: 'video', stop: () => stoppedTracks.push('scr-1') } as unknown as MediaStreamTrack;
			const scrCtrl = new CappPrivateVoiceController({
				appId: 'app-v',
				channelId: 'ch-main',
				userId: 'u1',
				displayName: 'Alice',
				requestMeetToken: async () => ({ token: 'tok', url: '' }),
				mediaDevices: {
					getDisplayMedia: () => {
						notifyScreenGdm();
						return new Promise<MediaStream>((resolve) => {
							resolveScreenGdm = resolve;
						});
					}
				}
			});
			await scrCtrl.join({ roomKey: 'm-scr', audio: false, video: false });
			const scrEnableProm = scrCtrl.setScreenShareEnabled(true);
			await screenGdmCalled;
			scrCtrl.dispose();
			resolveScreenGdm({ getVideoTracks: () => [screenTrack], getTracks: () => [screenTrack] } as unknown as MediaStream);
			await expect(scrEnableProm).rejects.toThrow(/Private voice session no longer active/);
			expect(stoppedTracks).toContain('scr-1');
		} finally {
			if (originalWs !== undefined) Object.defineProperty(globalThis, 'WebSocket', { value: originalWs, configurable: true, writable: true });
			else delete (globalThis as Record<string, unknown>).WebSocket;
			if (originalRtc !== undefined)
				Object.defineProperty(globalThis, 'RTCPeerConnection', { value: originalRtc, configurable: true, writable: true });
			else delete (globalThis as Record<string, unknown>).RTCPeerConnection;
			if (originalMediaStream !== undefined)
				Object.defineProperty(globalThis, 'MediaStream', { value: originalMediaStream, configurable: true, writable: true });
			else delete (globalThis as Record<string, unknown>).MediaStream;
			if (originalDoc !== undefined) Object.defineProperty(globalThis, 'document', { value: originalDoc, configurable: true, writable: true });
			else delete (globalThis as Record<string, unknown>).document;
		}
	});

	it('enforces min_host_version comparison against CURRENT_HOST_VERSION', () => {
		const baseManifest = {
			id: 'ai.mezon.version-check',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: CURRENT_HOST_VERSION,
			ui_mode: 'retained' as const,
			entry: 'dist/app.wasm',
			requested_tier: 'standard' as const,
			capabilities: {
				kv_local_quota_mb: 1,
				auth_audiences: [],
				network_allowlist: [],
				image_proxy_allowlist: [],
				chat_card_post: false,
				sfu_audio_meter: false,
				payments: false
			}
		};

		expect(validateManifest(baseManifest).min_host_version).toBe('2.5.0');
		expect(validateManifest({ ...baseManifest, min_host_version: '2.4.9' }).min_host_version).toBe('2.4.9');
		expect(validateManifest({ ...baseManifest, min_host_version: '2.5.0-beta.1' }).min_host_version).toBe('2.5.0-beta.1');
		expect(() => validateManifest({ ...baseManifest, min_host_version: '2.5.1' })).toThrow(
			/App requires host version 2\.5\.1 \(current 2\.5\.0\)/
		);
		expect(() => validateManifest({ ...baseManifest, min_host_version: '3.0.0' })).toThrow(
			/App requires host version 3\.0\.0 \(current 2\.5\.0\)/
		);
	});

	it('rejects zstd entries whose frame header declares an oversized window or content size before fzstd allocates', async () => {
		const buildSignedSingleEntryMza = (entryBytes: Uint8Array, declaredUncompressedSize: number, codec: number) => {
			const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
			const pubDer = publicKey.export({ format: 'der', type: 'spki' });
			const pubHex = pubDer.subarray(pubDer.length - 32).toString('hex');
			const keyId = crypto.createHash('sha256').update(Buffer.from(pubHex, 'hex')).digest().subarray(0, 16);
			const manifestObj = {
				id: 'ai.mezon.zstd-window',
				version: '1.0.0',
				version_code: 1,
				sdk_api_version: 1,
				min_host_version: '2.5.0',
				ui_mode: 'retained',
				entry: 'dist/app.wasm',
				requested_tier: 'standard',
				capabilities: {
					kv_local_quota_mb: 1,
					auth_audiences: [],
					network_allowlist: [],
					image_proxy_allowlist: [],
					chat_card_post: false,
					sfu_audio_meter: false,
					payments: false
				}
			};
			const manifestBuf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
			const entryPathBuf = Buffer.from('dist/app.wasm', 'utf8');
			const manifestOffset = 24;
			const tocOffset = manifestOffset + 4 + manifestBuf.length;
			const tocLen = 4 + 2 + entryPathBuf.length + 8 + 4 + 4 + 1 + 32;
			const chunkOffset = tocOffset + tocLen;
			const trailerOffset = chunkOffset + entryBytes.byteLength;
			const buf = Buffer.alloc(trailerOffset + 196);
			buf.writeUInt32LE(MZA_MAGIC, 0);
			buf.writeUInt16LE(1, 4);
			buf.writeBigUInt64LE(BigInt(manifestOffset), 8);
			buf.writeBigUInt64LE(BigInt(tocOffset), 16);
			buf.writeUInt32LE(manifestBuf.length, manifestOffset);
			manifestBuf.copy(buf, manifestOffset + 4);
			buf.writeUInt32LE(1, tocOffset);
			buf.writeUInt16LE(entryPathBuf.length, tocOffset + 4);
			entryPathBuf.copy(buf, tocOffset + 6);
			const metaPos = tocOffset + 6 + entryPathBuf.length;
			buf.writeBigUInt64LE(BigInt(chunkOffset), metaPos);
			buf.writeUInt32LE(entryBytes.byteLength, metaPos + 8);
			buf.writeUInt32LE(declaredUncompressedSize, metaPos + 12);
			buf.writeUInt8(codec, metaPos + 16);
			crypto
				.createHash('sha256')
				.update(Buffer.alloc(declaredUncompressedSize))
				.digest()
				.copy(buf, metaPos + 17);
			Buffer.from(entryBytes).copy(buf, chunkOffset);
			const digest = crypto.createHash('sha256').update(buf.subarray(0, chunkOffset)).digest();
			const sig = crypto.sign(null, digest, privateKey);
			buf.writeUInt32LE(MZA_TRAILER_MAGIC, trailerOffset);
			keyId.copy(buf, trailerOffset + 4);
			sig.copy(buf, trailerOffset + 20);
			keyId.copy(buf, trailerOffset + 84);
			sig.copy(buf, trailerOffset + 100);
			digest.copy(buf, trailerOffset + 164);
			const trust = {
				trustedDeveloperKeys: { [keyId.toString('hex')]: pubHex },
				trustedRegistryKeys: { [keyId.toString('hex')]: pubHex },
				versionStore: new CappVersionCodeStore(null)
			};
			return { bytes: new Uint8Array(buf), trust };
		};

		// 9-byte zstd frame with Window_Descriptor = 0xa7 (~1.9 GB window)
		const hugeWindowFrame = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0xa7, 0x01, 0x00, 0x00]);
		const hugeWindow = buildSignedSingleEntryMza(hugeWindowFrame, 8, 1);
		expect(() => parseMzaArchive(hugeWindow.bytes).readFile('dist/app.wasm')).toThrow(
			new RegExp(`Zstd frame window size .* exceeds ${MAX_ZSTD_WINDOW_BYTES}`)
		);
		await expect(loadAndValidateMzaBundle(hugeWindow.bytes, hugeWindow.trust)).rejects.toThrow(/Zstd frame window size .* exceeds/);

		// Skippable frame followed by a huge-window zstd frame
		const skippablePrefixed = new Uint8Array([0x50, 0x2a, 0x4d, 0x18, 0x02, 0x00, 0x00, 0x00, 0xaa, 0xbb, ...hugeWindowFrame]);
		const prefixedBundle = buildSignedSingleEntryMza(skippablePrefixed, 8, 1);
		expect(() => parseMzaArchive(prefixedBundle.bytes).readFile('dist/app.wasm')).toThrow(/Zstd frame window size .* exceeds/);

		// Single-segment frame claiming Frame_Content_Size larger than MAX_ZSTD_WINDOW_BYTES / declared uncompressed size
		const hugeFcsFrame = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0xe0, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00]);
		const hugeFcsBundle = buildSignedSingleEntryMza(hugeFcsFrame, 8, 1);
		expect(() => parseMzaArchive(hugeFcsBundle.bytes).readFile('dist/app.wasm')).toThrow(/Zstd frame content size .* exceeds/);
	});

	it('runs retained Wasm bootstrap inside a killable Worker, locks ambient globals, and terminates infinite loops without blocking host', async () => {
		const bootstrapSource = fs.readFileSync(path.resolve(__dirname, '../../../../assets/capp-sandbox-bootstrap.js'), 'utf8');
		const createBootstrapWorker = () => {
			const wrapper = [
				"const { parentPort } = require('node:worker_threads');",
				'globalThis.postMessage = (msg, transfer) => parentPort.postMessage(msg, transfer);',
				'const __listeners = new Map();',
				'globalThis.addEventListener = (type, fn) => { const list = __listeners.get(type) ?? []; list.push(fn); __listeners.set(type, list); };',
				"parentPort.on('message', (data) => { for (const fn of (__listeners.get('message') ?? [])) fn({ data }); });",
				// Provide ambient globals before bootstrap locks them down
				"globalThis.fetch = () => { throw new Error('should be blocked'); };",
				'globalThis.indexedDB = { open: () => {} };',
				'globalThis.WebSocket = function FakeWs() {};',
				'globalThis.XMLHttpRequest = function FakeXhr() {};',
				'globalThis.importScripts = () => {};',
				bootstrapSource,
				'globalThis.__cappAmbientCheck = {',
				'  fetch: typeof globalThis.fetch,',
				'  indexedDB: typeof globalThis.indexedDB,',
				'  WebSocket: typeof globalThis.WebSocket,',
				'  XMLHttpRequest: typeof globalThis.XMLHttpRequest,',
				'  importScripts: typeof globalThis.importScripts',
				'};',
				"parentPort.postMessage({ type: '__ambient__', payload: globalThis.__cappAmbientCheck });"
			].join('\n');
			const w = new Worker(wrapper, { eval: true });
			const messages: Array<{ type: string; payload?: unknown }> = [];
			w.on('message', (msg) => messages.push(msg));
			return { worker: w, messages };
		};

		const encodeSec = (id: number, body: number[]) => [id, body.length, ...body];
		const encName = (s: string) => {
			const b = Array.from(new TextEncoder().encode(s));
			return [b.length, ...b];
		};
		const buildLoopWasm = (loopInMount: boolean) =>
			new Uint8Array([
				0x00,
				0x61,
				0x73,
				0x6d,
				0x01,
				0x00,
				0x00,
				0x00,
				...encodeSec(1, [2, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 0]),
				...encodeSec(3, [3, 0, 1, 1]),
				...encodeSec(5, [1, 0x00, 0x01]),
				...encodeSec(7, [
					4,
					...encName('memory'),
					2,
					0,
					...encName('capp_alloc'),
					0,
					0,
					...encName('capp_mount'),
					0,
					1,
					...encName('capp_on_host_message'),
					0,
					2
				]),
				...encodeSec(10, [
					3,
					4,
					0,
					0x41,
					0x08,
					0x0b, // capp_alloc -> 8
					...(loopInMount ? [7, 0, 0x03, 0x40, 0x0c, 0x00, 0x0b, 0x0b, 2, 0, 0x0b] : [2, 0, 0x0b, 7, 0, 0x03, 0x40, 0x0c, 0x00, 0x0b, 0x0b])
				])
			]);

		for (const loopInMount of [true, false]) {
			const { worker, messages } = createBootstrapWorker();
			await new Promise((r) => setTimeout(r, 80));
			const ambient = messages.find((m) => m.type === '__ambient__')?.payload as Record<string, string> | undefined;
			expect(ambient).toEqual({
				fetch: 'undefined',
				indexedDB: 'undefined',
				WebSocket: 'undefined',
				XMLHttpRequest: 'undefined',
				importScripts: 'undefined'
			});
			expect(messages.some((m) => m.type === 'mezon:capp:sandbox-ready')).toBe(true);

			worker.postMessage({
				type: 'mezon:capp:init',
				payload: { appId: 'ai.mezon.loop', entryWasmBytes: buildLoopWasm(loopInMount), maxHeapBytes: 2 * 1024 * 1024 }
			});
			if (!loopInMount) {
				await new Promise((r) => setTimeout(r, 40));
				expect(messages.some((m) => m.type === 'mezon:capp:mounted')).toBe(true);
				worker.postMessage({ type: 'mezon:capp:host-msg', payload: new Uint8Array([1, 2, 3]) });
			}
			// Give WebAssembly.compile/instantiate a moment to enter the infinite loop before sending the heartbeat probe
			await new Promise((r) => setTimeout(r, 30));

			// Host event loop stays responsive while worker spins forever, and heartbeat gets no ack.
			const before = messages.filter((m) => m.type === 'mezon:capp:heartbeat-ack').length;
			let ticks = 0;
			const timer = setInterval(() => {
				ticks += 1;
			}, 10);
			worker.postMessage({ type: 'mezon:capp:heartbeat', payload: { ts: Date.now() } });
			await new Promise((r) => setTimeout(r, 80));
			clearInterval(timer);
			expect(ticks).toBeGreaterThanOrEqual(3);
			expect(messages.filter((m) => m.type === 'mezon:capp:heartbeat-ack').length).toBe(before);

			const exitCode = await worker.terminate();
			expect(typeof exitCode).toBe('number');
		}
	});
});
