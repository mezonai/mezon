import { describe, expect, it } from '@jest/globals';
import crypto from 'node:crypto';
import {
	COMMIT_MAGIC,
	CappGestureTokenRegistry,
	CappHostTree,
	MZA_MAGIC,
	MZA_TRAILER_MAGIC,
	NodeKind,
	Opcode,
	PROTOCOL_VERSION,
	PropId,
	SANDBOX_CSP,
	SANDBOX_IFRAME_ATTRS,
	TypeTag,
	canonicalizeBundlePath,
	isCappBundleUrl,
	parseMzaArchive,
	resolveCappFetchUrl
} from './cappProtocol';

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
});
