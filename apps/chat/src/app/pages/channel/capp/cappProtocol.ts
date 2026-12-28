export const COMMIT_MAGIC = 0x4d5a5549; // "MZUI"
export const CONTROL_MAGIC = 0x4d5a4d53; // "MZMS"
export const MZA_MAGIC = 0x31415a4d; // "MZA1"
export const MZA_TRAILER_MAGIC = 0x53415a4d; // "MZAS"
export const PROTOCOL_VERSION = 1;
export const COMMIT_HEADER_SIZE = 24;
export const MZA_HEADER_SIZE = 24;
export const MZA_TRAILER_SIZE = 196;
export const FLAG_HAS_STRING_TABLE = 0x0001;

export const SANDBOX_CSP =
	"default-src 'none'; script-src 'self' blob:; connect-src 'none'; img-src 'none'; style-src 'none'; base-uri 'none'; form-action 'none';";

export const SANDBOX_IFRAME_ATTRS = {
	sandbox: 'allow-scripts'
} as const;

export const Opcode = {
	CREATE_NODE: 0x01,
	PATCH_PROPS: 0x02,
	SET_TEXT: 0x03,
	REORDER_CHILDREN: 0x04,
	MOVE_NODE: 0x05,
	DESTROY_SUBTREE: 0x06,
	BIND_HANDLER: 0x07,
	UNBIND_HANDLER: 0x08
} as const;

export const ControlMsgType = {
	UI_EVENT: 0x10,
	HOST_UPDATE: 0x11,
	ACK_COMMIT: 0x12,
	CAP_CALL: 0x20,
	CAP_RESULT: 0x21,
	CAP_STREAM_CHUNK: 0x22,
	CAP_CANCEL: 0x23
} as const;

export const NodeKind = {
	ROOT: 0,
	COLUMN: 1,
	ROW: 2,
	STACK: 3,
	SPACER: 4,
	DIVIDER: 5,
	SCROLL_LIST: 6,
	TEXT: 7,
	RICH_TEXT: 8,
	IMAGE: 9,
	ICON: 10,
	BUTTON: 11,
	INPUT: 12,
	SWITCH: 13,
	MODAL: 14,
	POPOVER: 15
} as const;

export const TypeTag = {
	UNSET: 0x00,
	BOOL: 0x01,
	I32: 0x02,
	F32: 0x03,
	STRING_REF: 0x04,
	TOKEN_ID: 0x05,
	SIZE_SPEC: 0x06,
	TLV_STRUCT: 0x07,
	INLINE_UTF8: 0x08,
	U32: 0x09
} as const;

export const SizeMode = {
	HUG: 0,
	FILL: 1,
	DP: 2
} as const;

export const PropId = {
	WIDTH: 1,
	HEIGHT: 2,
	WEIGHT: 3,
	GAP: 4,
	PADDING: 5,
	PADDING_X: 6,
	PADDING_Y: 7,
	PADDING_START: 8,
	PADDING_END: 9,
	PADDING_TOP: 10,
	PADDING_BOTTOM: 11,
	ALIGN: 12,
	JUSTIFY: 13,
	OVERFLOW: 14,
	MIN_WIDTH: 15,
	MAX_WIDTH: 16,
	MIN_HEIGHT: 17,
	MAX_HEIGHT: 18,
	SURFACE: 20,
	TONE: 21,
	BORDER: 22,
	RADIUS: 23,
	VARIANT: 24,
	LABEL: 30,
	PLACEHOLDER: 31,
	DISABLED: 32,
	CHECKED: 33,
	MAX_LENGTH: 34,
	SRC: 35,
	ICON_NAME: 36,
	OPEN: 37,
	ITEM_COUNT: 38,
	ESTIMATED_ITEM_SIZE: 39,
	OVERSCAN_COUNT: 40,
	INCLUDE_COMPOSING: 41,
	ROLE: 50,
	ACCESSIBILITY_LABEL: 51,
	ACCESSIBILITY_HINT: 52,
	LIVE_REGION: 53,
	FOCUS_ORDER: 54,
	ENTER_MOTION: 55,
	TRANSITION_MOTION: 56
} as const;

export const TokenId = {
	SURFACE_CANVAS: 1,
	SURFACE_CARD: 2,
	SURFACE_ELEVATED: 3,
	SURFACE_SUBTLE: 4,
	TEXT_PRIMARY: 10,
	TEXT_SECONDARY: 11,
	TEXT_MUTED: 12,
	TEXT_ON_ACCENT: 13,
	TEXT_DANGER: 14,
	BORDER_SUBTLE: 20,
	BORDER_STRONG: 21,
	BORDER_FOCUS: 22,
	ACCENT_PRIMARY: 30,
	ACCENT_SECONDARY: 31,
	ACCENT_SOFT: 32,
	STATUS_SUCCESS: 40,
	STATUS_WARNING: 41,
	STATUS_DANGER: 42,
	STATUS_INFO: 43,
	SPACE_XS: 50,
	SPACE_SM: 51,
	SPACE_MD: 52,
	SPACE_LG: 53,
	SPACE_XL: 54,
	RADIUS_XS: 60,
	RADIUS_SM: 61,
	RADIUS_MD: 62,
	RADIUS_LG: 63,
	RADIUS_XL: 64,
	TYPE_TITLE: 70,
	TYPE_SUBTITLE: 71,
	TYPE_BODY: 72,
	TYPE_CAPTION: 73,
	TYPE_MONO: 74
} as const;

export const EventKind = {
	PRESS: 1,
	CHANGE: 2,
	SUBMIT: 3,
	VISIBLE_RANGE_CHANGE: 4,
	FOCUS: 5,
	BLUR: 6,
	KEY: 7,
	DISMISS: 8
} as const;

export const EventFieldId = {
	VALUE: 1,
	REVISION: 2,
	CHECKED: 3,
	START_INDEX: 4,
	END_INDEX: 5,
	ANCHOR_KEY: 6,
	KEY: 7
} as const;

export const CapId = {
	KV: 1,
	AUTH: 2,
	NET: 3,
	CHAT: 4,
	MEDIA: 5,
	PAYMENTS: 6,
	LOG: 7
} as const;

export const CapStatus = {
	OK: 0,
	PERMISSION_DENIED: 1,
	GESTURE_REQUIRED: 2,
	QUOTA_EXCEEDED: 3,
	RATE_LIMITED: 4,
	SSRF_BLOCKED: 5,
	INVALID_ARGS: 6,
	HOST_ERROR: 7
} as const;

export interface CappWireLimits {
	maxNodes: number;
	maxTreeDepth: number;
	maxPatchBytesPerCommit: number;
	maxStringBytes: number;
	maxStringTableBytes: number;
	maxHandlers: number;
}

export const STANDARD_CAPP_LIMITS: CappWireLimits = {
	maxNodes: 3000,
	maxTreeDepth: 64,
	maxPatchBytesPerCommit: 256 * 1024,
	maxStringBytes: 64 * 1024,
	maxStringTableBytes: 128 * 1024,
	maxHandlers: 4096
};

export type DecodedTlv = {
	propId: number;
	typeTag: number;
	value?:
		| { tag: typeof TypeTag.UNSET }
		| { tag: typeof TypeTag.BOOL; value: boolean }
		| { tag: typeof TypeTag.I32; value: number }
		| { tag: typeof TypeTag.U32; value: number }
		| { tag: typeof TypeTag.F32; value: number }
		| { tag: typeof TypeTag.STRING_REF; index: number; text: string }
		| { tag: typeof TypeTag.TOKEN_ID; value: number }
		| { tag: typeof TypeTag.SIZE_SPEC; mode: number; dp?: number }
		| { tag: typeof TypeTag.INLINE_UTF8; value: string }
		| { tag: typeof TypeTag.TLV_STRUCT; fields: DecodedTlv[] };
};

export type DecodedPatchOp =
	| { op: typeof Opcode.CREATE_NODE; nodeId: number; kind: number; parentId: number; index: number }
	| { op: typeof Opcode.PATCH_PROPS; nodeId: number; props: DecodedTlv[] }
	| { op: typeof Opcode.SET_TEXT; nodeId: number; runTableRef: number; text: string; expectedRevision: number }
	| { op: typeof Opcode.REORDER_CHILDREN; parentId: number; childIds: number[] }
	| { op: typeof Opcode.MOVE_NODE; nodeId: number; newParentId: number; newIndex: number }
	| { op: typeof Opcode.DESTROY_SUBTREE; nodeId: number }
	| { op: typeof Opcode.BIND_HANDLER; nodeId: number; eventKind: number; handlerId: number }
	| { op: typeof Opcode.UNBIND_HANDLER; nodeId: number; eventKind: number };

export interface CappManifest {
	id: string;
	version: string;
	version_code: number;
	sdk_api_version: number;
	min_host_version: string;
	ui_mode: 'retained' | 'webview';
	entry: string;
	requested_tier: 'standard' | 'elevated';
	capabilities: {
		kv_local_quota_mb: number;
		auth_audiences: string[];
		network_allowlist: string[];
		image_proxy_allowlist: string[];
		chat_card_post: boolean;
		sfu_audio_meter: boolean;
		payments: boolean;
	};
	assets?: { icon?: string; preload?: string[] };
}

export interface ParsedMzaBundle {
	manifest: CappManifest;
	entries: Array<{
		path: string;
		chunkOffset: number;
		compressedSize: number;
		uncompressedSize: number;
		codec: number;
		sha256Hex: string;
	}>;
	tocEndOffset: number;
	signedDigestHex: string;
	hasFile(path: string): boolean;
	readFile(path: string): Uint8Array;
	readText(path: string): string;
}

export function isCappBundleUrl(rawUrl: string): boolean {
	const trimmed = rawUrl.trim();
	if (!trimmed) return false;
	if (/^capp:\/\//i.test(trimmed)) return true;
	try {
		const normalized = trimmed.replace(/^capp:\/\//i, 'https://');
		const u = new URL(normalized, 'https://placeholder.local');
		if (u.pathname.toLowerCase().endsWith('.mza')) return true;
		const uiMode = u.searchParams.get('ui_mode')?.toLowerCase();
		const format = u.searchParams.get('format')?.toLowerCase();
		return uiMode === 'retained' || format === 'mza';
	} catch {
		return trimmed.toLowerCase().endsWith('.mza');
	}
}

export function resolveCappFetchUrl(rawUrl: string): string {
	const trimmed = rawUrl.trim();
	return /^capp:\/\//i.test(trimmed) ? `https://${trimmed.slice('capp://'.length)}` : trimmed;
}

export function hasMzaMagic(bytes: Uint8Array): boolean {
	return bytes.byteLength >= 4 && bytes[0] === 0x4d && bytes[1] === 0x5a && bytes[2] === 0x41 && bytes[3] === 0x31;
}

export function canonicalizeBundlePath(rawPath: string): string {
	if (!rawPath || rawPath.includes('\0') || rawPath.startsWith('/') || rawPath.includes('\\') || rawPath.includes('//')) {
		throw new Error(`Illegal bundle path: ${rawPath}`);
	}
	const parts = rawPath.split('/');
	for (const p of parts) {
		if (!p || p === '.' || p === '..') {
			throw new Error(`Illegal path segment '${p}' in ${rawPath}`);
		}
	}
	return parts.join('/');
}

function toHex(bytes: Uint8Array): string {
	let out = '';
	for (let i = 0; i < bytes.byteLength; i++) {
		out += bytes[i]!.toString(16).padStart(2, '0');
	}
	return out;
}

export function parseMzaArchive(bytes: Uint8Array): ParsedMzaBundle {
	if (bytes.byteLength < MZA_HEADER_SIZE + MZA_TRAILER_SIZE) {
		throw new Error('MZA bundle too short');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== MZA_MAGIC) {
		throw new Error('Invalid MZA1 magic');
	}
	if (view.getUint16(4, true) !== 1) {
		throw new Error('Unsupported MZA format version');
	}
	const manifestOffset = Number(view.getBigUint64(8, true));
	const tocOffset = Number(view.getBigUint64(16, true));
	const trailerOffset = bytes.byteLength - MZA_TRAILER_SIZE;
	if (manifestOffset !== MZA_HEADER_SIZE || tocOffset <= manifestOffset + 4 || tocOffset > trailerOffset) {
		throw new Error('Corrupt MZA header offsets');
	}
	const manifestLen = view.getUint32(manifestOffset, true);
	if (manifestOffset + 4 + manifestLen !== tocOffset) {
		throw new Error('Manifest length mismatch');
	}
	if (view.getUint32(trailerOffset, true) !== MZA_TRAILER_MAGIC) {
		throw new Error('Missing MZAS signature trailer');
	}

	const dec = new TextDecoder('utf-8', { fatal: true });
	let pos = tocOffset;
	const entryCount = view.getUint32(pos, true);
	pos += 4;
	const entries: ParsedMzaBundle['entries'] = [];
	const seen = new Set<string>();
	for (let i = 0; i < entryCount; i++) {
		const plen = view.getUint16(pos, true);
		pos += 2;
		const path = canonicalizeBundlePath(dec.decode(bytes.subarray(pos, pos + plen)));
		pos += plen;
		if (seen.has(path)) throw new Error(`Duplicate TOC path: ${path}`);
		seen.add(path);
		const chunkOffset = Number(view.getBigUint64(pos, true));
		pos += 8;
		const compressedSize = view.getUint32(pos, true);
		pos += 4;
		const uncompressedSize = view.getUint32(pos, true);
		pos += 4;
		const codec = bytes[pos]!;
		pos += 1;
		const sha256Hex = toHex(bytes.subarray(pos, pos + 32));
		pos += 32;
		entries.push({ path, chunkOffset, compressedSize, uncompressedSize, codec, sha256Hex });
	}
	const tocEndOffset = pos;
	for (const e of entries) {
		if (e.chunkOffset < tocEndOffset || e.chunkOffset + e.compressedSize > trailerOffset) {
			throw new Error(`Chunk out of bounds: ${e.path}`);
		}
		if (e.uncompressedSize > 4 * 1024 * 1024) {
			throw new Error(`Asset exceeds 4 MB cap: ${e.path}`);
		}
	}
	const manifest = JSON.parse(dec.decode(bytes.subarray(manifestOffset + 4, tocOffset))) as CappManifest;
	const signedDigestHex = toHex(bytes.subarray(trailerOffset + 164, trailerOffset + 196));
	const byPath = new Map(entries.map((e) => [e.path, e]));

	const readFile = (rawPath: string): Uint8Array => {
		const path = canonicalizeBundlePath(rawPath);
		const entry = byPath.get(path);
		if (!entry) throw new Error(`Missing bundle entry: ${path}`);
		if (entry.codec !== 0) {
			throw new Error(`Entry '${path}' requires Zstd decompression`);
		}
		const slice = bytes.subarray(entry.chunkOffset, entry.chunkOffset + entry.compressedSize);
		if (slice.byteLength !== entry.uncompressedSize) {
			throw new Error(`Size mismatch for '${path}'`);
		}
		return new Uint8Array(slice);
	};

	return {
		manifest,
		entries,
		tocEndOffset,
		signedDigestHex,
		hasFile: (p: string) => byPath.has(canonicalizeBundlePath(p)),
		readFile,
		readText: (p: string) => dec.decode(readFile(p))
	};
}

class ByteReader {
	private readonly view: DataView;
	private pos = 0;

	constructor(private readonly bytes: Uint8Array) {
		this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	}

	get offset(): number {
		return this.pos;
	}

	get remaining(): number {
		return this.bytes.byteLength - this.pos;
	}

	seek(pos: number): void {
		if (pos < 0 || pos > this.bytes.byteLength) throw new Error(`Seek out of bounds: ${pos}`);
		this.pos = pos;
	}

	private need(n: number): void {
		if (this.pos + n > this.bytes.byteLength) throw new Error(`Unexpected EOF reading ${n} bytes`);
	}

	readU8(): number {
		this.need(1);
		return this.bytes[this.pos++]!;
	}

	readU16(): number {
		this.need(2);
		const v = this.view.getUint16(this.pos, true);
		this.pos += 2;
		return v;
	}

	readU32(): number {
		this.need(4);
		const v = this.view.getUint32(this.pos, true);
		this.pos += 4;
		return v;
	}

	readI32(): number {
		this.need(4);
		const v = this.view.getInt32(this.pos, true);
		this.pos += 4;
		return v;
	}

	readF32(): number {
		this.need(4);
		const v = this.view.getFloat32(this.pos, true);
		this.pos += 4;
		return v;
	}

	readSlice(n: number): Uint8Array {
		this.need(n);
		const out = this.bytes.subarray(this.pos, this.pos + n);
		this.pos += n;
		return out;
	}

	readUtf8(n: number): string {
		return new TextDecoder('utf-8', { fatal: true }).decode(this.readSlice(n));
	}
}

function decodeTlvList(r: ByteReader, count: number, strings: string[]): DecodedTlv[] {
	const out: DecodedTlv[] = [];
	for (let i = 0; i < count; i++) {
		const propId = r.readU16();
		const typeTag = r.readU8();
		const byteLen = r.readU16();
		const sub = new ByteReader(r.readSlice(byteLen));
		let value: DecodedTlv['value'];
		switch (typeTag) {
			case TypeTag.UNSET:
				value = { tag: TypeTag.UNSET };
				break;
			case TypeTag.BOOL:
				value = { tag: TypeTag.BOOL, value: sub.readU8() !== 0 };
				break;
			case TypeTag.I32:
				value = { tag: TypeTag.I32, value: sub.readI32() };
				break;
			case TypeTag.U32:
				value = { tag: TypeTag.U32, value: sub.readU32() };
				break;
			case TypeTag.F32:
				value = { tag: TypeTag.F32, value: sub.readF32() };
				break;
			case TypeTag.STRING_REF: {
				const idx = sub.readU32();
				const text = strings[idx];
				if (text === undefined) throw new Error(`String ref ${idx} out of bounds`);
				value = { tag: TypeTag.STRING_REF, index: idx, text };
				break;
			}
			case TypeTag.TOKEN_ID:
				value = { tag: TypeTag.TOKEN_ID, value: sub.readU16() };
				break;
			case TypeTag.SIZE_SPEC: {
				const mode = sub.readU8();
				value = mode === 2 ? { tag: TypeTag.SIZE_SPEC, mode, dp: sub.readF32() } : { tag: TypeTag.SIZE_SPEC, mode };
				break;
			}
			case TypeTag.INLINE_UTF8:
				value = { tag: TypeTag.INLINE_UTF8, value: sub.readUtf8(byteLen) };
				break;
			case TypeTag.TLV_STRUCT: {
				const nested = sub.readU16();
				value = { tag: TypeTag.TLV_STRUCT, fields: decodeTlvList(sub, nested, strings) };
				break;
			}
			default:
				value = undefined;
				break;
		}
		out.push({ propId, typeTag, value });
	}
	return out;
}

export function decodeCommit(bytes: Uint8Array, limits: CappWireLimits = STANDARD_CAPP_LIMITS) {
	if (bytes.byteLength > limits.maxPatchBytesPerCommit) {
		throw new Error(`Commit exceeds max size ${limits.maxPatchBytesPerCommit}`);
	}
	if (bytes.byteLength < COMMIT_HEADER_SIZE) throw new Error('Commit shorter than 24-byte header');
	const r = new ByteReader(bytes);
	if (r.readU32() !== COMMIT_MAGIC) throw new Error('Invalid commit magic');
	if (r.readU16() !== PROTOCOL_VERSION) throw new Error('Unsupported protocol version');
	const flags = r.readU16();
	const commitSeq = r.readU32();
	const ackEventSeq = r.readU32();
	const stringTableOffset = r.readU32();
	const opCount = r.readU32();
	if (stringTableOffset < COMMIT_HEADER_SIZE || stringTableOffset > bytes.byteLength) {
		throw new Error('Invalid string_table_offset');
	}

	const strings: string[] = [];
	if ((flags & FLAG_HAS_STRING_TABLE) !== 0) {
		if (bytes.byteLength - stringTableOffset > limits.maxStringTableBytes) {
			throw new Error('String table exceeds limit');
		}
		const sr = new ByteReader(bytes);
		sr.seek(stringTableOffset);
		const entryCount = sr.readU32();
		for (let i = 0; i < entryCount; i++) {
			const slen = sr.readU32();
			if (slen > limits.maxStringBytes) throw new Error('String entry exceeds limit');
			strings.push(sr.readUtf8(slen));
		}
	}

	const ops: DecodedPatchOp[] = [];
	for (let i = 0; i < opCount; i++) {
		const opCode = r.readU8();
		const opLen = r.readU16();
		const sub = new ByteReader(r.readSlice(opLen));
		switch (opCode) {
			case Opcode.CREATE_NODE:
				ops.push({
					op: Opcode.CREATE_NODE,
					nodeId: sub.readU32(),
					kind: sub.readU16(),
					parentId: sub.readU32(),
					index: sub.readU32()
				});
				break;
			case Opcode.PATCH_PROPS: {
				const nodeId = sub.readU32();
				const count = sub.readU16();
				ops.push({ op: Opcode.PATCH_PROPS, nodeId, props: decodeTlvList(sub, count, strings) });
				break;
			}
			case Opcode.SET_TEXT: {
				const nodeId = sub.readU32();
				const ref = sub.readU32();
				const expectedRevision = sub.readU32();
				const text = strings[ref];
				if (text === undefined) throw new Error(`SET_TEXT string ref ${ref} out of bounds`);
				ops.push({ op: Opcode.SET_TEXT, nodeId, runTableRef: ref, text, expectedRevision });
				break;
			}
			case Opcode.REORDER_CHILDREN: {
				const parentId = sub.readU32();
				const count = sub.readU32();
				const childIds: number[] = [];
				for (let c = 0; c < count; c++) childIds.push(sub.readU32());
				ops.push({ op: Opcode.REORDER_CHILDREN, parentId, childIds });
				break;
			}
			case Opcode.MOVE_NODE:
				ops.push({
					op: Opcode.MOVE_NODE,
					nodeId: sub.readU32(),
					newParentId: sub.readU32(),
					newIndex: sub.readU32()
				});
				break;
			case Opcode.DESTROY_SUBTREE:
				ops.push({ op: Opcode.DESTROY_SUBTREE, nodeId: sub.readU32() });
				break;
			case Opcode.BIND_HANDLER:
				ops.push({
					op: Opcode.BIND_HANDLER,
					nodeId: sub.readU32(),
					eventKind: sub.readU16(),
					handlerId: sub.readU32()
				});
				break;
			case Opcode.UNBIND_HANDLER:
				ops.push({ op: Opcode.UNBIND_HANDLER, nodeId: sub.readU32(), eventKind: sub.readU16() });
				break;
			default:
				throw new Error(`Unknown opcode: ${opCode}`);
		}
	}
	return { commitSeq, ackEventSeq, ops, strings };
}

export interface HostNode {
	id: number;
	kind: number;
	parentId: number | null;
	children: number[];
	props: Map<number, DecodedTlv>;
	text: string;
	inputRevision: number;
	imeComposing: boolean;
	handlers: Map<number, number>;
}

export interface CommitDiff {
	created: number[];
	updatedProps: number[];
	updatedText: number[];
	reorderedParents: number[];
	moved: Array<{ nodeId: number; newParentId: number }>;
	destroyed: number[];
}

const KNOWN_PROP_IDS = new Set<number>(Object.values(PropId));

export class CappHostTree {
	private nodes = new Map<number, HostNode>();
	private lastCommitSeq = 0;
	private consecutiveFailures = 0;
	private quarantined = false;

	constructor(public readonly limits: CappWireLimits = STANDARD_CAPP_LIMITS) {
		this.nodes.set(0, {
			id: 0,
			kind: NodeKind.ROOT,
			parentId: null,
			children: [],
			props: new Map(),
			text: '',
			inputRevision: 0,
			imeComposing: false,
			handlers: new Map()
		});
	}

	get commitSeq(): number {
		return this.lastCommitSeq;
	}

	get nodeCount(): number {
		return this.nodes.size;
	}

	get isQuarantined(): boolean {
		return this.quarantined;
	}

	getNode(id: number): HostNode | undefined {
		return this.nodes.get(id);
	}

	setInputState(nodeId: number, text: string, revision: number, imeComposing: boolean): void {
		const n = this.nodes.get(nodeId);
		if (n && n.kind === NodeKind.INPUT) {
			n.text = text;
			n.inputRevision = revision;
			n.imeComposing = imeComposing;
		}
	}

	private depthOf(map: Map<number, HostNode>, nodeId: number): number {
		let d = 0;
		let cur: number | null = nodeId;
		while (cur !== null && cur !== 0) {
			d += 1;
			if (d > this.limits.maxTreeDepth) throw new Error(`Tree depth exceeds ${this.limits.maxTreeDepth}`);
			cur = map.get(cur)?.parentId ?? null;
		}
		return d;
	}

	applyCommitBytes(bytes: Uint8Array): CommitDiff {
		if (this.quarantined) throw new Error('CappHostTree quarantined after repeated invalid commits');
		try {
			const packet = decodeCommit(bytes, this.limits);
			if (packet.commitSeq !== this.lastCommitSeq + 1) {
				throw new Error(`Expected commit_seq ${this.lastCommitSeq + 1}, got ${packet.commitSeq}`);
			}

			const staged = new Map<number, HostNode>();
			for (const [id, n] of this.nodes) {
				staged.set(id, {
					...n,
					children: [...n.children],
					props: new Map(n.props),
					handlers: new Map(n.handlers)
				});
			}

			const diff: CommitDiff = {
				created: [],
				updatedProps: [],
				updatedText: [],
				reorderedParents: [],
				moved: [],
				destroyed: []
			};

			for (const op of packet.ops) {
				switch (op.op) {
					case Opcode.CREATE_NODE: {
						if (op.nodeId === 0 || staged.has(op.nodeId)) throw new Error(`Invalid nodeId ${op.nodeId}`);
						if (op.kind < NodeKind.COLUMN || op.kind > NodeKind.POPOVER) throw new Error(`Invalid kind ${op.kind}`);
						if (staged.size >= this.limits.maxNodes) throw new Error('maxNodes exceeded');
						const parent = staged.get(op.parentId);
						if (!parent || op.index > parent.children.length) throw new Error('Invalid parent/index');
						if (this.depthOf(staged, op.parentId) + 1 > this.limits.maxTreeDepth) throw new Error('maxTreeDepth exceeded');
						staged.set(op.nodeId, {
							id: op.nodeId,
							kind: op.kind,
							parentId: op.parentId,
							children: [],
							props: new Map(),
							text: '',
							inputRevision: 0,
							imeComposing: false,
							handlers: new Map()
						});
						parent.children.splice(op.index, 0, op.nodeId);
						diff.created.push(op.nodeId);
						break;
					}
					case Opcode.PATCH_PROPS: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`PATCH_PROPS missing node ${op.nodeId}`);
						for (const prop of op.props) {
							if (!KNOWN_PROP_IDS.has(prop.propId)) continue;
							if (prop.value?.tag === TypeTag.F32 && !Number.isFinite(prop.value.value)) {
								throw new Error(`Non-finite float in prop ${prop.propId}`);
							}
							if (prop.value?.tag === TypeTag.SIZE_SPEC && prop.value.mode === 2 && !Number.isFinite(prop.value.dp ?? NaN)) {
								throw new Error(`Non-finite dp in prop ${prop.propId}`);
							}
							if (prop.value?.tag === TypeTag.UNSET) node.props.delete(prop.propId);
							else node.props.set(prop.propId, prop);
						}
						diff.updatedProps.push(op.nodeId);
						break;
					}
					case Opcode.SET_TEXT: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`SET_TEXT missing node ${op.nodeId}`);
						if (node.kind === NodeKind.INPUT && (node.imeComposing || node.inputRevision !== op.expectedRevision)) {
							break;
						}
						node.text = op.text;
						diff.updatedText.push(op.nodeId);
						break;
					}
					case Opcode.REORDER_CHILDREN: {
						const parent = staged.get(op.parentId);
						if (!parent || op.childIds.length !== parent.children.length) throw new Error('REORDER_CHILDREN mismatch');
						const set = new Set(parent.children);
						const seen = new Set<number>();
						for (const cid of op.childIds) {
							if (!set.has(cid) || seen.has(cid)) throw new Error('REORDER_CHILDREN not a permutation');
							seen.add(cid);
						}
						parent.children = [...op.childIds];
						diff.reorderedParents.push(op.parentId);
						break;
					}
					case Opcode.MOVE_NODE: {
						const node = staged.get(op.nodeId);
						const nextParent = staged.get(op.newParentId);
						if (!node || !nextParent || op.nodeId === 0 || node.parentId === null) throw new Error('Invalid MOVE_NODE');
						let walk: number | null = op.newParentId;
						while (walk !== null) {
							if (walk === op.nodeId) throw new Error('MOVE_NODE cycle detected');
							walk = staged.get(walk)?.parentId ?? null;
						}
						const oldParent = staged.get(node.parentId)!;
						oldParent.children = oldParent.children.filter((c) => c !== op.nodeId);
						if (op.newIndex > nextParent.children.length) throw new Error('MOVE_NODE index out of bounds');
						nextParent.children.splice(op.newIndex, 0, op.nodeId);
						node.parentId = op.newParentId;
						this.depthOf(staged, op.nodeId);
						diff.moved.push({ nodeId: op.nodeId, newParentId: op.newParentId });
						break;
					}
					case Opcode.DESTROY_SUBTREE: {
						if (op.nodeId === 0) throw new Error('Cannot destroy root node 0');
						const target = staged.get(op.nodeId);
						if (!target) throw new Error(`DESTROY_SUBTREE missing node ${op.nodeId}`);
						if (target.parentId !== null) {
							const p = staged.get(target.parentId);
							if (p) p.children = p.children.filter((c) => c !== op.nodeId);
						}
						const stack = [op.nodeId];
						while (stack.length > 0) {
							const id = stack.pop()!;
							const cur = staged.get(id);
							if (!cur) continue;
							for (const cid of cur.children) stack.push(cid);
							staged.delete(id);
							diff.destroyed.push(id);
						}
						break;
					}
					case Opcode.BIND_HANDLER: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`BIND_HANDLER missing node ${op.nodeId}`);
						node.handlers.set(op.eventKind, op.handlerId);
						break;
					}
					case Opcode.UNBIND_HANDLER: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`UNBIND_HANDLER missing node ${op.nodeId}`);
						node.handlers.delete(op.eventKind);
						break;
					}
				}
			}

			this.nodes = staged;
			this.lastCommitSeq = packet.commitSeq;
			this.consecutiveFailures = 0;
			return diff;
		} catch (err) {
			this.consecutiveFailures += 1;
			if (this.consecutiveFailures >= 3) this.quarantined = true;
			throw err;
		}
	}
}

export class CappGestureTokenRegistry {
	private readonly tokens = new Map<bigint, number>();

	constructor(private readonly ttlMs = 5000) {}

	mint(nowMs = Date.now()): bigint {
		const raw = BigInt(Math.floor(Math.random() * 0x7fffffff) + 1);
		this.tokens.set(raw, nowMs);
		return raw;
	}

	consume(token: bigint, nowMs = Date.now()): boolean {
		if (token === 0n) return false;
		const issuedAt = this.tokens.get(token);
		if (issuedAt === undefined) return false;
		this.tokens.delete(token);
		return nowMs - issuedAt <= this.ttlMs;
	}
}

export function encodeControlAckCommit(commitSeq: number, grantedCredits: number, applyDurationUs: number): Uint8Array {
	const buf = new Uint8Array(14);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.ACK_COMMIT);
	view.setUint32(5, commitSeq, true);
	view.setUint8(9, grantedCredits);
	view.setUint32(10, applyDurationUs, true);
	return buf;
}

export function encodeControlCapResult(reqId: number, status: number, payload: unknown): Uint8Array {
	const payloadBytes = new TextEncoder().encode(JSON.stringify(payload ?? null));
	const buf = new Uint8Array(15 + payloadBytes.byteLength);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.CAP_RESULT);
	view.setUint32(5, reqId, true);
	view.setUint16(9, status, true);
	view.setUint32(11, payloadBytes.byteLength, true);
	buf.set(payloadBytes, 15);
	return buf;
}

export function encodeControlUiEvent(
	handlerId: number,
	nodeId: number,
	eventKind: number,
	eventSeq: number,
	gestureToken: bigint,
	fields: Array<{
		propId: number;
		value:
			| { tag: typeof TypeTag.INLINE_UTF8; value: string }
			| { tag: typeof TypeTag.U32; value: number }
			| { tag: typeof TypeTag.BOOL; value: boolean }
			| { tag: typeof TypeTag.I32; value: number };
	}>
): Uint8Array {
	const enc = new TextEncoder();
	const encodedFields: Array<{ propId: number; tag: number; payload: Uint8Array }> = fields.map((f) => {
		if (f.value.tag === TypeTag.INLINE_UTF8) {
			return { propId: f.propId, tag: TypeTag.INLINE_UTF8, payload: enc.encode(f.value.value) };
		}
		if (f.value.tag === TypeTag.BOOL) {
			return { propId: f.propId, tag: TypeTag.BOOL, payload: new Uint8Array([f.value.value ? 1 : 0]) };
		}
		const b = new Uint8Array(4);
		const v = new DataView(b.buffer);
		if (f.value.tag === TypeTag.U32) v.setUint32(0, f.value.value, true);
		else v.setInt32(0, f.value.value, true);
		return { propId: f.propId, tag: f.value.tag, payload: b };
	});
	const totalFieldBytes = encodedFields.reduce((sum, f) => sum + 5 + f.payload.byteLength, 0);
	const buf = new Uint8Array(29 + totalFieldBytes);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.UI_EVENT);
	view.setUint32(5, handlerId, true);
	view.setUint32(9, nodeId, true);
	view.setUint16(13, eventKind, true);
	view.setUint32(15, eventSeq, true);
	view.setBigUint64(19, gestureToken, true);
	view.setUint16(27, encodedFields.length, true);
	let pos = 29;
	for (const f of encodedFields) {
		view.setUint16(pos, f.propId, true);
		view.setUint8(pos + 2, f.tag);
		view.setUint16(pos + 3, f.payload.byteLength, true);
		buf.set(f.payload, pos + 5);
		pos += 5 + f.payload.byteLength;
	}
	return buf;
}

export function decodeControlCapCall(
	bytes: Uint8Array
): { reqId: number; capId: number; methodId: number; gestureToken: bigint; payload: Record<string, unknown> } | null {
	if (bytes.byteLength < 21) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== CONTROL_MAGIC || view.getUint8(4) !== ControlMsgType.CAP_CALL) return null;
	const reqId = view.getUint32(5, true);
	const capId = view.getUint16(9, true);
	const methodId = view.getUint16(11, true);
	const gestureToken = view.getBigUint64(13, true);
	const len = view.getUint32(21, true);
	const raw = new TextDecoder().decode(bytes.subarray(25, 25 + len));
	const payload = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
	return { reqId, capId, methodId, gestureToken, payload };
}
