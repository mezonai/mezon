import type { CappLiveRemoteVideoState } from '@mezon/utils';
import { Decompress } from 'fzstd';

export const CURRENT_HOST_VERSION = '2.5.0';
export const MAX_ZSTD_WINDOW_BYTES = 8 * 1024 * 1024;
export const COMMIT_MAGIC = 0x4d5a5549; // "MZUI"
export const CONTROL_MAGIC = 0x4d5a4d53; // "MZMS"
export const SURFACE2D_MAGIC = 0x4d5a3244; // "MZ2D"
export const MZA_MAGIC = 0x31415a4d; // "MZA1"
export const MZA_TRAILER_MAGIC = 0x53415a4d; // "MZAS"
export const PROTOCOL_VERSION = 1;
export const COMMIT_HEADER_SIZE = 24;
export const SURFACE2D_HEADER_SIZE = 24;
export const MZA_HEADER_SIZE = 24;
export const MZA_TRAILER_SIZE = 196;
export const FLAG_HAS_STRING_TABLE = 0x0001;
export const MAX_SURFACE2D_STACK_DEPTH = 32;
export const MAX_SURFACE2D_COMMANDS = 4096;
export const MAX_SURFACE2D_BYTES = 256 * 1024;
export const MAX_TLV_DEPTH = 32;
export const MAX_MZA_DOWNLOAD_BYTES = 48 * 1024 * 1024;
export const MAX_WASM_MEMORY_PAGES = 256;
export const MAX_WASM_QUEUE_DEPTH = 32;
export const MAX_WASM_INPUT_BYTES = 1024 * 1024;

export const RETAINED_SANDBOX_BOOTSTRAP_PATH = '/assets/capp-sandbox-bootstrap.js';

export function resolveRetainedSandboxBootstrapUrl(origin?: string): string {
	const basePrefix = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production' ? '/chat' : '';
	const pathname = `${basePrefix}${RETAINED_SANDBOX_BOOTSTRAP_PATH}`;
	const explicitOrigin = typeof origin === 'string' ? origin.trim() : '';
	if (explicitOrigin && explicitOrigin !== 'null') {
		return `${explicitOrigin.replace(/\/+$/, '')}${pathname}`;
	}
	if (typeof window !== 'undefined') {
		const winOrigin = window.location?.origin;
		if (winOrigin && winOrigin !== 'null') {
			return `${winOrigin.replace(/\/+$/, '')}${pathname}`;
		}
		const href = window.location?.href;
		if (href) {
			try {
				const parsed = new URL(href);
				if (parsed.protocol === 'file:') {
					const dir = parsed.pathname.slice(0, parsed.pathname.lastIndexOf('/') + 1);
					return `file://${dir}${RETAINED_SANDBOX_BOOTSTRAP_PATH.replace(/^\/+/, '')}`;
				}
				if (parsed.protocol !== 'about:' && parsed.protocol !== 'blob:' && parsed.protocol !== 'data:' && parsed.host) {
					return `${parsed.protocol}//${parsed.host}${pathname}`;
				}
			} catch {
				// Fall through to root-relative path
			}
		}
	}
	return pathname;
}

export class SandboxWatchdog {
	private timer: ReturnType<typeof setInterval> | null = null;
	private lastPongAt = Date.now();
	private paused = false;

	constructor(
		private readonly timeoutMs: number,
		private readonly ping: () => void,
		private readonly onTimeout: () => void
	) {}

	start(): void {
		if (this.timer) return;
		this.lastPongAt = Date.now();
		const interval = Math.max(10, Math.floor(this.timeoutMs / 2));
		this.timer = setInterval(() => {
			if (this.paused) {
				this.lastPongAt = Date.now();
				return;
			}
			if (Date.now() - this.lastPongAt > this.timeoutMs) {
				this.stop();
				this.onTimeout();
				return;
			}
			this.ping();
		}, interval);
	}

	setPaused(paused: boolean): void {
		this.paused = paused;
		if (!paused) {
			this.lastPongAt = Date.now();
		}
	}

	pong(): void {
		this.lastPongAt = Date.now();
	}

	stop(): void {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}
}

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
	SURFACE_FRAME_TICK: 0x13,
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
	POPOVER: 15,
	SURFACE_2D: 16,
	VIDEO_TILE: 17
} as const;

export const Surface2dOp = {
	CLEAR: 1,
	SAVE: 2,
	RESTORE: 3,
	TRANSFORM: 4,
	CLIP_RECT: 5,
	FILL_RECT: 6,
	STROKE_PATH: 7,
	DRAW_TEXT: 8,
	BLIT_ASSET: 9
} as const;

export const PathVerb = {
	MOVE_TO: 0,
	LINE_TO: 1,
	QUAD_TO: 2,
	CUBIC_TO: 3,
	CLOSE: 4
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

export const VideoFit = {
	COVER: 0,
	CONTAIN: 1
} as const;

export const VideoQuality = {
	AUTO: 0,
	LOW: 1,
	MEDIUM: 2,
	HIGH: 3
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
	TRACK_ID: 42,
	VIDEO_FIT: 43,
	MIRROR: 44,
	VIDEO_QUALITY: 45,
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
	LOG: 7,
	COMPUTE: 8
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
	maxVideoTiles: number;
}

export const STANDARD_CAPP_LIMITS: CappWireLimits = {
	maxNodes: 3000,
	maxTreeDepth: 64,
	maxPatchBytesPerCommit: 256 * 1024,
	maxStringBytes: 64 * 1024,
	maxStringTableBytes: 128 * 1024,
	maxHandlers: 4096,
	maxVideoTiles: 4
};

export const ViewportClass = {
	COMPACT: 0,
	REGULAR: 1
} as const;

export const ThemeTokenSet = {
	LIGHT: 0,
	DARK: 1,
	HIGH_CONTRAST: 2
} as const;

export const Direction = {
	LTR: 0,
	RTL: 1
} as const;

export const VisibilityState = {
	VISIBLE: 0,
	HIDDEN: 1,
	SUSPENDED: 2
} as const;

export const ELEVATED_CAPP_LIMITS: CappWireLimits = {
	maxNodes: 8000,
	maxTreeDepth: 96,
	maxPatchBytesPerCommit: 512 * 1024,
	maxStringBytes: 64 * 1024,
	maxStringTableBytes: 256 * 1024,
	maxHandlers: 8192,
	maxVideoTiles: 9
};

export function resolveCappWireLimits(manifest: CappManifest): CappWireLimits {
	const base = manifest.requested_tier === 'elevated' ? ELEVATED_CAPP_LIMITS : STANDARD_CAPP_LIMITS;
	return {
		...base,
		maxVideoTiles: manifest.capabilities.sfu_remote_video || manifest.capabilities.sfu_voice_room ? base.maxVideoTiles : 0
	};
}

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
	ui_mode: 'retained';
	entry: string;
	requested_tier: 'standard' | 'elevated';
	capabilities: {
		kv_local_quota_mb: number;
		auth_audiences: string[];
		network_allowlist: string[];
		image_proxy_allowlist: string[];
		chat_card_post: boolean;
		sfu_audio_meter: boolean;
		sfu_remote_video?: boolean;
		sfu_voice_room?: boolean;
		payments: boolean;
	};
	assets?: { icon?: string; preload?: string[] };
	integrity?: {
		hash_algorithm: 'sha256';
		wasm_compute: string | null;
	};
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
}

export function resolveCappFetchUrl(rawUrl: string): string {
	const trimmed = rawUrl.trim();
	return /^capp:\/\//i.test(trimmed) ? `https://${trimmed.slice('capp://'.length)}` : trimmed;
}

export function validateBundleFetchUrl(rawUrl: string): string {
	const resolved = resolveCappFetchUrl(rawUrl);
	if (!resolved || resolved.length > MAX_NET_URL_BYTES || hasCtlChars(resolved)) {
		throw new Error('Invalid or oversized Capp bundle URL');
	}
	let parsed: URL;
	try {
		parsed = new URL(resolved);
	} catch {
		throw new Error('Malformed Capp bundle URL');
	}
	if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || !parsed.hostname) {
		throw new Error('Capp bundle URL must be a credential-free https:// URL');
	}
	if (isBlockedIpLiteral(parsed.hostname)) {
		throw new Error('Blocked Capp bundle URL host by SSRF policy');
	}
	return parsed.toString();
}

export function hasMzaMagic(bytes: Uint8Array): boolean {
	return bytes.byteLength >= 4 && bytes[0] === 0x4d && bytes[1] === 0x5a && bytes[2] === 0x41 && bytes[3] === 0x31;
}

export function canonicalizeBundlePath(rawPath: string): string {
	if (
		!rawPath ||
		typeof rawPath !== 'string' ||
		rawPath.includes('\0') ||
		rawPath.startsWith('/') ||
		rawPath.includes('\\') ||
		rawPath.includes('//')
	) {
		throw new Error(`Illegal bundle path: ${rawPath}`);
	}
	for (let i = 0; i < rawPath.length; i++) {
		const code = rawPath.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) {
			throw new Error(`Illegal control character in bundle path: ${rawPath}`);
		}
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

const APP_ID_RE = /^[a-z0-9-]+(\.[a-z0-9_-]+)+$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/;
const SPKI_ED25519_PREFIX = new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

function validateManifestOriginAllowlist(list: unknown, fieldName: string): string[] {
	if (!Array.isArray(list)) {
		throw new Error(`Manifest ${fieldName} must be an array`);
	}
	const out: string[] = [];
	for (const item of list) {
		if (typeof item !== 'string') {
			throw new Error(`Manifest ${fieldName} entries must be strings`);
		}
		let u: URL;
		try {
			u = new URL(item);
		} catch {
			throw new Error(`Invalid URL in manifest ${fieldName}: ${item}`);
		}
		if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.pathname !== '/' || u.search || u.hash) {
			throw new Error(`Manifest ${fieldName} entries must be credential-free https:// origins without path/query (${item})`);
		}
		out.push(u.origin);
	}
	return out;
}

export function compareSemver(a: string, b: string): number {
	const parseTriple = (s: string): [number, number, number] => {
		const core = s.split('-')[0] ?? '';
		const parts = core.split('.');
		return [Number(parts[0] ?? 0) || 0, Number(parts[1] ?? 0) || 0, Number(parts[2] ?? 0) || 0];
	};
	const pa = parseTriple(a);
	const pb = parseTriple(b);
	for (let i = 0; i < 3; i++) {
		if (pa[i]! < pb[i]!) return -1;
		if (pa[i]! > pb[i]!) return 1;
	}
	return 0;
}

export function validateManifest(raw: unknown): CappManifest {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error('Manifest must be a JSON object');
	}
	const m = raw as Record<string, unknown>;
	if (typeof m.id !== 'string' || m.id.length > 128 || !APP_ID_RE.test(m.id)) {
		throw new Error(`Invalid reverse-DNS app id: ${String(m.id)}`);
	}
	if (typeof m.version !== 'string' || !SEMVER_RE.test(m.version)) {
		throw new Error(`Invalid SemVer version: ${String(m.version)}`);
	}
	if (typeof m.version_code !== 'number' || !Number.isInteger(m.version_code) || m.version_code < 1) {
		throw new Error(`Invalid version_code: ${String(m.version_code)}`);
	}
	if (m.sdk_api_version !== 1) {
		throw new Error(`Unsupported sdk_api_version: ${String(m.sdk_api_version)}`);
	}
	if (typeof m.min_host_version !== 'string' || !SEMVER_RE.test(m.min_host_version)) {
		throw new Error(`Invalid min_host_version: ${String(m.min_host_version)}`);
	}
	if (compareSemver(CURRENT_HOST_VERSION, m.min_host_version) < 0) {
		throw new Error(`App requires host version ${m.min_host_version} (current ${CURRENT_HOST_VERSION})`);
	}
	if (m.ui_mode !== 'retained') {
		throw new Error(`Invalid ui_mode: ${String(m.ui_mode)} (only 'retained' Core Wasm mode is supported)`);
	}
	if (typeof m.entry !== 'string') {
		throw new Error('Manifest missing string entry path');
	}
	const entry = canonicalizeBundlePath(m.entry);
	if (!entry.toLowerCase().endsWith('.wasm')) {
		throw new Error(`Manifest entry must end with .wasm (got '${entry}')`);
	}
	if (m.requested_tier !== 'standard' && m.requested_tier !== 'elevated') {
		throw new Error(`Invalid requested_tier: ${String(m.requested_tier)}`);
	}
	if (!m.capabilities || typeof m.capabilities !== 'object' || Array.isArray(m.capabilities)) {
		throw new Error('Manifest missing capabilities object');
	}
	const c = m.capabilities as Record<string, unknown>;
	if (typeof c.kv_local_quota_mb !== 'number' || !Number.isFinite(c.kv_local_quota_mb) || c.kv_local_quota_mb < 0) {
		throw new Error('Manifest capabilities.kv_local_quota_mb must be a non-negative finite number');
	}
	if (!Array.isArray(c.auth_audiences) || c.auth_audiences.some((a) => typeof a !== 'string' || !a.trim())) {
		throw new Error('Manifest capabilities.auth_audiences must be non-empty string[]');
	}
	const network_allowlist = validateManifestOriginAllowlist(c.network_allowlist, 'network_allowlist');
	const image_proxy_allowlist = validateManifestOriginAllowlist(c.image_proxy_allowlist, 'image_proxy_allowlist');
	if (typeof c.chat_card_post !== 'boolean' || typeof c.sfu_audio_meter !== 'boolean' || typeof c.payments !== 'boolean') {
		throw new Error('Manifest capabilities booleans missing');
	}
	if (c.sfu_remote_video !== undefined && typeof c.sfu_remote_video !== 'boolean') {
		throw new Error('Manifest capabilities.sfu_remote_video must be boolean');
	}
	if (c.sfu_voice_room !== undefined && typeof c.sfu_voice_room !== 'boolean') {
		throw new Error('Manifest capabilities.sfu_voice_room must be boolean');
	}

	let assets: CappManifest['assets'];
	if (m.assets !== undefined) {
		if (!m.assets || typeof m.assets !== 'object' || Array.isArray(m.assets)) {
			throw new Error('Manifest assets must be an object');
		}
		const a = m.assets as Record<string, unknown>;
		assets = {};
		if (a.icon !== undefined) {
			if (typeof a.icon !== 'string') throw new Error('Manifest assets.icon must be a string');
			assets.icon = canonicalizeBundlePath(a.icon);
		}
		if (a.preload !== undefined) {
			if (!Array.isArray(a.preload) || a.preload.some((x) => typeof x !== 'string')) {
				throw new Error('Manifest assets.preload must be string[]');
			}
			assets.preload = (a.preload as string[]).map(canonicalizeBundlePath);
		}
	}

	let integrity: CappManifest['integrity'];
	if (m.integrity !== undefined) {
		if (!m.integrity || typeof m.integrity !== 'object' || Array.isArray(m.integrity)) {
			throw new Error('Manifest integrity must be an object');
		}
		const integ = m.integrity as Record<string, unknown>;
		if (integ.hash_algorithm !== 'sha256') {
			throw new Error('Manifest integrity.hash_algorithm must be sha256');
		}
		if (integ.wasm_compute !== null && typeof integ.wasm_compute !== 'string') {
			throw new Error('Manifest integrity.wasm_compute must be string or null');
		}
		integrity = {
			hash_algorithm: 'sha256',
			wasm_compute: integ.wasm_compute === null ? null : canonicalizeBundlePath(integ.wasm_compute)
		};
	}

	if (m.webview !== undefined) {
		throw new Error('webview mode is not supported');
	}

	return {
		id: m.id,
		version: m.version,
		version_code: m.version_code,
		sdk_api_version: 1,
		min_host_version: m.min_host_version,
		ui_mode: m.ui_mode,
		entry,
		requested_tier: m.requested_tier,
		capabilities: {
			kv_local_quota_mb: c.kv_local_quota_mb,
			auth_audiences: [...(c.auth_audiences as string[])],
			network_allowlist,
			image_proxy_allowlist,
			chat_card_post: c.chat_card_post,
			sfu_audio_meter: c.sfu_audio_meter,
			sfu_remote_video: Boolean(c.sfu_remote_video),
			sfu_voice_room: Boolean(c.sfu_voice_room),
			payments: c.payments
		},
		...(assets ? { assets } : {}),
		...(integrity ? { integrity } : {})
	};
}

function validateZstdFrameHeaders(compressed: Uint8Array, expectedBytes: number, path: string): void {
	const len = compressed.byteLength;
	if (len < 4) {
		throw new Error(`Zstd decompression failed for '${path}': truncated frame header`);
	}
	const view = new DataView(compressed.buffer, compressed.byteOffset, len);
	const maxWindow = BigInt(MAX_ZSTD_WINDOW_BYTES);
	const maxExpected = BigInt(expectedBytes);
	let pos = 0;

	while (pos < len) {
		if (pos + 4 > len) {
			throw new Error(`Zstd decompression failed for '${path}': truncated frame magic`);
		}
		const magic = view.getUint32(pos, true);
		if (magic >>> 4 === 0x0184d2a5) {
			if (pos + 8 > len) {
				throw new Error(`Zstd decompression failed for '${path}': truncated skippable frame header`);
			}
			const skipLen = view.getUint32(pos + 4, true);
			if (skipLen > len - (pos + 8)) {
				throw new Error(`Zstd decompression failed for '${path}': skippable frame exceeds input size`);
			}
			pos += 8 + skipLen;
			continue;
		}
		if (magic !== 0xfd2fb528) {
			throw new Error(`Zstd decompression failed for '${path}': invalid zstd frame magic`);
		}
		if (pos + 5 > len) {
			throw new Error(`Zstd decompression failed for '${path}': truncated frame header descriptor`);
		}
		const flg = compressed[pos + 4]!;
		if ((flg & 0x08) !== 0) {
			throw new Error(`Zstd decompression failed for '${path}': reserved frame header bit set`);
		}
		const singleSegment = (flg >> 5) & 1;
		const contentChecksum = (flg >> 2) & 1;
		const dictIdFlag = flg & 3;
		const dictBytes = dictIdFlag === 3 ? 4 : dictIdFlag;
		const fcsFlag = flg >> 6;
		const fcsBytes = fcsFlag ? 1 << fcsFlag : singleSegment;
		const winDescBytes = singleSegment ? 0 : 1;
		const headerEnd = pos + 5 + winDescBytes + dictBytes + fcsBytes;
		if (headerEnd > len) {
			throw new Error(`Zstd decompression failed for '${path}': truncated frame header`);
		}

		let frameContentSize = BigInt(0);
		if (fcsBytes > 0) {
			const fcsOffset = pos + 5 + winDescBytes + dictBytes;
			if (fcsBytes === 1) {
				frameContentSize = BigInt(compressed[fcsOffset]!);
			} else if (fcsBytes === 2) {
				frameContentSize = BigInt(view.getUint16(fcsOffset, true)) + BigInt(256);
			} else if (fcsBytes === 4) {
				frameContentSize = BigInt(view.getUint32(fcsOffset, true));
			} else {
				frameContentSize = view.getBigUint64(fcsOffset, true);
			}
			if (frameContentSize > maxExpected || frameContentSize > maxWindow) {
				throw new Error(`Zstd frame content size (${frameContentSize} bytes) exceeds limit for '${path}'`);
			}
		}

		let windowSize: bigint;
		if (singleSegment === 1) {
			windowSize = frameContentSize;
		} else {
			const wd = compressed[pos + 5]!;
			const wb = BigInt(1) << BigInt(10 + (wd >> 3));
			windowSize = wb + (wb >> BigInt(3)) * BigInt(wd & 7);
		}
		if (windowSize > maxWindow) {
			throw new Error(`Zstd frame window size (${windowSize} bytes) exceeds ${MAX_ZSTD_WINDOW_BYTES} byte limit for '${path}'`);
		}

		let cur = headerEnd;
		let lastBlock = 0;
		while (lastBlock === 0) {
			if (cur + 3 > len) {
				throw new Error(`Zstd decompression failed for '${path}': truncated block header`);
			}
			const bh = compressed[cur]! | (compressed[cur + 1]! << 8) | (compressed[cur + 2]! << 16);
			lastBlock = bh & 1;
			const blockType = (bh >> 1) & 3;
			if (blockType === 3) {
				throw new Error(`Zstd decompression failed for '${path}': invalid block type`);
			}
			const payloadLen = blockType === 1 ? 1 : bh >>> 3;
			if (payloadLen > len - (cur + 3)) {
				throw new Error(`Zstd decompression failed for '${path}': truncated block payload`);
			}
			cur += 3 + payloadLen;
		}
		if (contentChecksum === 1) {
			if (cur + 4 > len) {
				throw new Error(`Zstd decompression failed for '${path}': truncated frame checksum`);
			}
			cur += 4;
		}
		pos = cur;
	}
}

function decompressZstdBounded(compressed: Uint8Array, expectedBytes: number, path: string): Uint8Array {
	validateZstdFrameHeaders(compressed, expectedBytes, path);
	const out = new Uint8Array(expectedBytes);
	let offset = 0;
	try {
		const dec = new Decompress((chunk) => {
			if (offset + chunk.byteLength > expectedBytes) {
				throw new Error(`Zstd zip-bomb: decompressed output exceeds declared size ${expectedBytes} for '${path}'`);
			}
			out.set(chunk, offset);
			offset += chunk.byteLength;
		});
		dec.push(compressed, true);
	} catch (err) {
		throw new Error(`Zstd decompression failed for '${path}': ${err instanceof Error ? err.message : String(err)}`);
	}
	if (offset !== expectedBytes) {
		throw new Error(`Zstd size mismatch for '${path}': got ${offset}, expected ${expectedBytes}`);
	}
	return out;
}

function parsePublicKeyToHex32(rawKey: string, label: string): string {
	let cleaned = rawKey.trim();
	if (cleaned.startsWith('-----BEGIN')) {
		cleaned = cleaned
			.replace(/-----BEGIN [^-]+-----/g, '')
			.replace(/-----END [^-]+-----/g, '')
			.replace(/\s+/g, '');
	}
	const maybeHex = cleaned.toLowerCase().replace(/^0x/, '');
	if (/^[0-9a-f]+$/.test(maybeHex)) {
		if (maybeHex.length === 64) {
			return maybeHex;
		}
		if (maybeHex.length === 88 && maybeHex.startsWith(toHex(SPKI_ED25519_PREFIX))) {
			return maybeHex.slice(24);
		}
		throw new Error(`Invalid ${label} Ed25519 hex public key length (expected 32-byte raw or 44-byte SPKI)`);
	}
	const normalizedB64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
	const padded = normalizedB64.padEnd(Math.ceil(normalizedB64.length / 4) * 4, '=');
	let decoded: Uint8Array;
	try {
		const bin = atob(padded);
		decoded = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) decoded[i] = bin.charCodeAt(i);
	} catch {
		throw new Error(`Invalid ${label} Ed25519 public key encoding`);
	}
	if (decoded.byteLength === 32) {
		return toHex(decoded);
	}
	if (decoded.byteLength === 44 && decoded.subarray(0, 12).every((b, idx) => b === SPKI_ED25519_PREFIX[idx])) {
		return toHex(decoded.subarray(12));
	}
	throw new Error(`Invalid ${label} Ed25519 public key byte length (${decoded.byteLength})`);
}

function hexToBytes(hex: string): Uint8Array {
	const clean = hex.trim().toLowerCase();
	if (!/^[0-9a-f]+$/.test(clean) || clean.length % 2 !== 0) {
		throw new Error('Invalid hex string');
	}
	const out = new Uint8Array(clean.length / 2);
	for (let i = 0; i < out.length; i++) {
		out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
	}
	return out;
}

export function deriveEd25519KeyIdHex(publicKeyHex: string): string {
	const normHex = parsePublicKeyToHex32(publicKeyHex, 'public');
	return toHex(sha256Bytes(hexToBytes(normHex)).subarray(0, 16));
}

export function parseEd25519KeyMap(raw: unknown, label: string): Map<string, string> {
	const out = new Map<string, string>();
	if (raw === undefined || raw === null || raw === '') return out;

	const addEntry = (rawKeyId: string | undefined, rawPub: string) => {
		const pubHex = parsePublicKeyToHex32(rawPub, label);
		const keyIdHex = rawKeyId !== undefined ? rawKeyId.trim().toLowerCase().replace(/^0x/, '') : deriveEd25519KeyIdHex(pubHex);
		if (!/^[0-9a-f]{32}$/.test(keyIdHex)) {
			throw new Error(`Invalid ${label} keyId '${String(rawKeyId)}': expected 32 hex chars (16 bytes)`);
		}
		out.set(keyIdHex, pubHex);
	};

	if (raw instanceof Map) {
		for (const [k, v] of raw.entries()) {
			if (typeof k !== 'string' || typeof v !== 'string') {
				throw new Error(`Invalid ${label} map entry`);
			}
			addEntry(k, v);
		}
		return out;
	}

	let value: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) return out;
		if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
			try {
				value = JSON.parse(trimmed);
			} catch (err) {
				throw new Error(`Invalid ${label} JSON configuration: ${err instanceof Error ? err.message : String(err)}`);
			}
		} else {
			for (const token of trimmed.split(/[\s,;]+/)) {
				const part = token.trim();
				if (!part) continue;
				const sepIdx = part.indexOf(':') >= 0 ? part.indexOf(':') : part.indexOf('=');
				if (sepIdx > 0) {
					addEntry(part.slice(0, sepIdx), part.slice(sepIdx + 1));
				} else {
					addEntry(undefined, part);
				}
			}
			return out;
		}
	}

	if (Array.isArray(value)) {
		for (const item of value) {
			if (typeof item === 'string') {
				addEntry(undefined, item);
			} else if (item && typeof item === 'object' && !Array.isArray(item)) {
				const rec = item as Record<string, unknown>;
				const pub = rec.publicKeyHex ?? rec.public_key_hex ?? rec.publicKey ?? rec.public_key;
				const kid = rec.keyIdHex ?? rec.key_id_hex ?? rec.keyId ?? rec.key_id;
				if (typeof pub !== 'string') {
					throw new Error(`Invalid ${label} array entry: missing publicKeyHex`);
				}
				addEntry(typeof kid === 'string' ? kid : undefined, pub);
			} else {
				throw new Error(`Invalid ${label} array item`);
			}
		}
		return out;
	}

	if (value && typeof value === 'object') {
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (typeof v !== 'string') {
				throw new Error(`Invalid ${label} public key value for keyId '${k}'`);
			}
			addEntry(k, v);
		}
		return out;
	}

	throw new Error(`Unsupported ${label} configuration format`);
}

export class CappVersionCodeStore {
	private readonly highest = new Map<string, number>();

	constructor(private readonly storageKey: string | null = 'mezon:capp:version_codes:v1') {
		this.loadFromStorage();
	}

	private loadFromStorage(): void {
		if (!this.storageKey || typeof localStorage === 'undefined') return;
		try {
			const raw = localStorage.getItem(this.storageKey);
			if (!raw) return;
			const parsed = JSON.parse(raw) as Record<string, unknown>;
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
			for (const [appId, code] of Object.entries(parsed)) {
				if (typeof code === 'number' && Number.isInteger(code) && code >= 1) {
					this.highest.set(appId, code);
				}
			}
		} catch {
			// ignore corrupt localStorage state
		}
	}

	private saveToStorage(): void {
		if (!this.storageKey || typeof localStorage === 'undefined') return;
		try {
			const obj: Record<string, number> = {};
			for (const [k, v] of this.highest.entries()) {
				obj[k] = v;
			}
			localStorage.setItem(this.storageKey, JSON.stringify(obj));
		} catch {
			// ignore storage quota errors
		}
	}

	checkAndRecord(appId: string, versionCode: number): void {
		const prev = this.highest.get(appId);
		if (prev !== undefined && versionCode < prev) {
			throw new Error(`Anti-downgrade violation for ${appId}: version_code ${versionCode} < seen ${prev}`);
		}
		if (prev === undefined || versionCode > prev) {
			this.highest.set(appId, versionCode);
			this.saveToStorage();
		}
	}

	getHighest(appId: string): number | undefined {
		return this.highest.get(appId);
	}

	clear(): void {
		this.highest.clear();
		if (this.storageKey && typeof localStorage !== 'undefined') {
			try {
				localStorage.removeItem(this.storageKey);
			} catch {
				// ignore storage errors
			}
		}
	}
}

const defaultVersionCodeStore = new CappVersionCodeStore();

export function clearCappVersionCodeStoreForTests(): void {
	defaultVersionCodeStore.clear();
}

export interface CappRevocationEntry {
	app_id: string;
	max_revoked_version_code?: number;
	exact_version_code?: number;
	reason: string;
}

export interface CappBundleTrustConfig {
	trustedDeveloperKeys?: Map<string, string> | Record<string, string> | string;
	trustedRegistryKeys?: Map<string, string> | Record<string, string> | string;
	requireDeveloperSig?: boolean;
	requireRegistrySig?: boolean;
	revocations?: CappRevocationEntry[];
	versionStore?: CappVersionCodeStore;
}

interface GlobalCappHostConfig {
	trustedDeveloperKeys?: unknown;
	developerKeys?: unknown;
	developerPublicKeys?: unknown;
	trustedRegistryKeys?: unknown;
	registryKeys?: unknown;
	registryPublicKeys?: unknown;
	requireDeveloperSig?: boolean;
	requireRegistrySig?: boolean;
	revocations?: CappRevocationEntry[];
}

export function resolveCappBundleTrustConfig(overrides?: CappBundleTrustConfig): {
	trustedDeveloperKeys: Map<string, string>;
	trustedRegistryKeys: Map<string, string>;
	requireDeveloperSig: boolean;
	requireRegistrySig: boolean;
	revocations: CappRevocationEntry[];
	versionStore: CappVersionCodeStore;
} {
	const g = globalThis as { __MEZON_CAPP_HOST_CONFIG__?: GlobalCappHostConfig; __MEZON_CAPP_TRUST_CONFIG__?: GlobalCappHostConfig };
	const runtimeCfg = g.__MEZON_CAPP_HOST_CONFIG__ ?? g.__MEZON_CAPP_TRUST_CONFIG__;

	const devMap = new Map<string, string>();
	const regMap = new Map<string, string>();

	const mergeInto = (target: Map<string, string>, raw: unknown, label: string) => {
		for (const [k, v] of parseEd25519KeyMap(raw, label).entries()) {
			target.set(k, v);
		}
	};

	const envDevKeys = typeof process !== 'undefined' ? process.env?.NX_CAPP_TRUSTED_DEVELOPER_KEYS : undefined;
	const envDevSingle = typeof process !== 'undefined' ? process.env?.NX_CAPP_DEVELOPER_PUBLIC_KEY : undefined;
	const envRegKeys = typeof process !== 'undefined' ? process.env?.NX_CAPP_TRUSTED_REGISTRY_KEYS : undefined;
	const envRegSingle = typeof process !== 'undefined' ? process.env?.NX_CAPP_REGISTRY_PUBLIC_KEY : undefined;

	mergeInto(devMap, envDevKeys, 'NX_CAPP_TRUSTED_DEVELOPER_KEYS');
	mergeInto(devMap, envDevSingle, 'NX_CAPP_DEVELOPER_PUBLIC_KEY');
	mergeInto(devMap, runtimeCfg?.trustedDeveloperKeys ?? runtimeCfg?.developerKeys ?? runtimeCfg?.developerPublicKeys, 'runtime developer keys');
	mergeInto(devMap, overrides?.trustedDeveloperKeys, 'trustedDeveloperKeys');

	mergeInto(regMap, envRegKeys, 'NX_CAPP_TRUSTED_REGISTRY_KEYS');
	mergeInto(regMap, envRegSingle, 'NX_CAPP_REGISTRY_PUBLIC_KEY');
	mergeInto(regMap, runtimeCfg?.trustedRegistryKeys ?? runtimeCfg?.registryKeys ?? runtimeCfg?.registryPublicKeys, 'runtime registry keys');
	mergeInto(regMap, overrides?.trustedRegistryKeys, 'trustedRegistryKeys');

	return {
		trustedDeveloperKeys: devMap,
		trustedRegistryKeys: regMap,
		requireDeveloperSig: overrides?.requireDeveloperSig ?? runtimeCfg?.requireDeveloperSig ?? true,
		requireRegistrySig: overrides?.requireRegistrySig ?? runtimeCfg?.requireRegistrySig ?? true,
		revocations: overrides?.revocations ?? runtimeCfg?.revocations ?? [],
		versionStore: overrides?.versionStore ?? defaultVersionCodeStore
	};
}

function parseMzaStructure(bytes: Uint8Array) {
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
	if (pos + 4 > trailerOffset) {
		throw new Error('Truncated MZA TOC header');
	}
	const entryCount = view.getUint32(pos, true);
	pos += 4;
	const entries: ParsedMzaBundle['entries'] = [];
	const seen = new Set<string>();
	for (let i = 0; i < entryCount; i++) {
		if (pos + 2 > trailerOffset) {
			throw new Error('Truncated MZA TOC entry');
		}
		const plen = view.getUint16(pos, true);
		pos += 2;
		if (pos + plen + 49 > trailerOffset) {
			throw new Error('Truncated MZA TOC entry body');
		}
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
		if (codec !== 0 && codec !== 1) {
			throw new Error(`Unknown compression codec ${codec} for '${path}'`);
		}
		const sha256Hex = toHex(bytes.subarray(pos, pos + 32));
		pos += 32;
		entries.push({ path, chunkOffset, compressedSize, uncompressedSize, codec, sha256Hex });
	}
	const tocEndOffset = pos;

	const manifestJson = JSON.parse(dec.decode(bytes.subarray(manifestOffset + 4, tocOffset))) as unknown;
	const manifest = validateManifest(manifestJson);

	const maxBundleBytes = (manifest.requested_tier === 'elevated' ? 40 : 20) * 1024 * 1024;
	let totalUncompressed = 0;
	for (const e of entries) {
		if (e.chunkOffset < tocEndOffset || e.chunkOffset > trailerOffset || e.compressedSize > trailerOffset - e.chunkOffset) {
			throw new Error(`Chunk out of bounds: ${e.path}`);
		}
		if (e.uncompressedSize > 4 * 1024 * 1024) {
			throw new Error(`Asset exceeds 4 MB cap: ${e.path}`);
		}
		totalUncompressed += e.uncompressedSize;
		if (totalUncompressed > maxBundleBytes) {
			throw new Error(`Total uncompressed bundle size exceeds ${manifest.requested_tier === 'elevated' ? 40 : 20} MB cap`);
		}
	}
	if (!seen.has(manifest.entry)) {
		throw new Error(`Manifest entry '${manifest.entry}' not found in bundle`);
	}

	const devKeyIdHex = toHex(bytes.subarray(trailerOffset + 4, trailerOffset + 20));
	const devSig = bytes.subarray(trailerOffset + 20, trailerOffset + 84);
	const regKeyIdHex = toHex(bytes.subarray(trailerOffset + 84, trailerOffset + 100));
	const regSig = bytes.subarray(trailerOffset + 100, trailerOffset + 164);
	const signedDigest = bytes.subarray(trailerOffset + 164, trailerOffset + 196);
	const signedDigestHex = toHex(signedDigest);

	return {
		manifest,
		entries,
		tocEndOffset,
		devKeyIdHex,
		devSig,
		regKeyIdHex,
		regSig,
		signedDigest,
		signedDigestHex
	};
}

export function parseMzaArchive(bytes: Uint8Array): ParsedMzaBundle {
	const parsed = parseMzaStructure(bytes);
	const actualDigestHex = toHex(sha256Bytes(bytes.subarray(0, parsed.tocEndOffset)));
	if (actualDigestHex !== parsed.signedDigestHex) {
		throw new Error('Bundle header/manifest/TOC SHA-256 digest mismatch');
	}
	const byPath = new Map(parsed.entries.map((e) => [e.path, e]));

	const readFile = (rawPath: string): Uint8Array => {
		const path = canonicalizeBundlePath(rawPath);
		const entry = byPath.get(path);
		if (!entry) throw new Error(`Missing bundle entry: ${path}`);
		const slice = bytes.subarray(entry.chunkOffset, entry.chunkOffset + entry.compressedSize);
		let out: Uint8Array;
		if (entry.codec === 0) {
			if (slice.byteLength !== entry.uncompressedSize) {
				throw new Error(`Size mismatch for '${path}'`);
			}
			out = new Uint8Array(slice);
		} else {
			out = decompressZstdBounded(slice, entry.uncompressedSize, path);
		}
		if (toHex(sha256Bytes(out)) !== entry.sha256Hex) {
			throw new Error(`Chunk SHA-256 verification failed for '${path}'`);
		}
		return out;
	};

	return {
		manifest: parsed.manifest,
		entries: parsed.entries,
		tocEndOffset: parsed.tocEndOffset,
		signedDigestHex: parsed.signedDigestHex,
		hasFile: (p: string) => byPath.has(canonicalizeBundlePath(p)),
		readFile
	};
}

export interface ValidatedMzaBundle {
	bundle: ParsedMzaBundle;
	entryBytes: Uint8Array;
	wasmBytes: Uint8Array | null;
}

async function verifyEd25519WebCrypto(message: Uint8Array, signature: Uint8Array, publicKeyHex: string): Promise<boolean> {
	if (signature.byteLength !== 64) return false;
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) {
		throw new Error('WebCrypto SubtleCrypto is required for Ed25519 bundle signature verification');
	}
	let rawPub: Uint8Array;
	try {
		rawPub = hexToBytes(parsePublicKeyToHex32(publicKeyHex, 'trusted'));
	} catch {
		return false;
	}
	if (rawPub.byteLength !== 32) return false;
	const spki = new Uint8Array(SPKI_ED25519_PREFIX.byteLength + 32);
	spki.set(SPKI_ED25519_PREFIX, 0);
	spki.set(rawPub, SPKI_ED25519_PREFIX.byteLength);
	try {
		const key = await subtle.importKey('spki', spki, { name: 'Ed25519' }, false, ['verify']);
		return await subtle.verify({ name: 'Ed25519' }, key, new Uint8Array(signature), new Uint8Array(message));
	} catch {
		return false;
	}
}

export async function loadAndValidateMzaBundle(bytes: Uint8Array, trustOverrides?: CappBundleTrustConfig): Promise<ValidatedMzaBundle> {
	const subtle = globalThis.crypto?.subtle;
	if (!subtle) {
		throw new Error('WebCrypto SubtleCrypto is required to verify .mza bundle signatures and SHA-256 digests');
	}

	const parsed = parseMzaStructure(bytes);
	const digestBuf = await subtle.digest('SHA-256', new Uint8Array(bytes.subarray(0, parsed.tocEndOffset)));
	const actualDigest = new Uint8Array(digestBuf);
	if (toHex(actualDigest) !== parsed.signedDigestHex) {
		throw new Error('MZA header/manifest/TOC signed digest mismatch');
	}

	const trust = resolveCappBundleTrustConfig(trustOverrides);
	if (trust.requireDeveloperSig) {
		if (trust.trustedDeveloperKeys.size === 0) {
			throw new Error(
				'Capp bundle verification failed: no trusted developer Ed25519 keys configured (set NX_CAPP_TRUSTED_DEVELOPER_KEYS or runtime trust config)'
			);
		}
		const devPub = trust.trustedDeveloperKeys.get(parsed.devKeyIdHex);
		if (!devPub || !(await verifyEd25519WebCrypto(actualDigest, parsed.devSig, devPub))) {
			throw new Error(`Developer Ed25519 signature verification failed (keyId=${parsed.devKeyIdHex})`);
		}
	}
	if (trust.requireRegistrySig) {
		if (trust.trustedRegistryKeys.size === 0) {
			throw new Error(
				'Capp bundle verification failed: no trusted registry Ed25519 keys configured (set NX_CAPP_TRUSTED_REGISTRY_KEYS or runtime trust config)'
			);
		}
		const regPub = trust.trustedRegistryKeys.get(parsed.regKeyIdHex);
		if (!regPub || !(await verifyEd25519WebCrypto(actualDigest, parsed.regSig, regPub))) {
			throw new Error(`Registry Ed25519 countersignature verification failed (keyId=${parsed.regKeyIdHex})`);
		}
	}

	for (const rev of trust.revocations) {
		if (rev.app_id !== parsed.manifest.id) continue;
		if (
			(rev.exact_version_code !== undefined && rev.exact_version_code === parsed.manifest.version_code) ||
			(rev.max_revoked_version_code !== undefined && parsed.manifest.version_code <= rev.max_revoked_version_code)
		) {
			throw new Error(`App ${parsed.manifest.id}@${parsed.manifest.version_code} is revoked: ${rev.reason}`);
		}
	}

	const verifiedFiles = new Map<string, Uint8Array>();
	for (const entry of parsed.entries) {
		const slice = bytes.subarray(entry.chunkOffset, entry.chunkOffset + entry.compressedSize);
		let out: Uint8Array;
		if (entry.codec === 0) {
			if (slice.byteLength !== entry.uncompressedSize) {
				throw new Error(`Size mismatch for '${entry.path}'`);
			}
			out = new Uint8Array(slice);
		} else {
			out = decompressZstdBounded(slice, entry.uncompressedSize, entry.path);
		}
		const chunkHashBuf = await subtle.digest('SHA-256', new Uint8Array(out));
		if (toHex(new Uint8Array(chunkHashBuf)) !== entry.sha256Hex) {
			throw new Error(`Chunk SHA-256 verification failed for '${entry.path}'`);
		}
		verifiedFiles.set(entry.path, out);
	}

	trust.versionStore.checkAndRecord(parsed.manifest.id, parsed.manifest.version_code);

	const readFile = (rawPath: string): Uint8Array => {
		const path = canonicalizeBundlePath(rawPath);
		const hit = verifiedFiles.get(path);
		if (!hit) throw new Error(`Missing bundle entry: ${path}`);
		return new Uint8Array(hit);
	};

	const bundle: ParsedMzaBundle = {
		manifest: parsed.manifest,
		entries: parsed.entries,
		tocEndOffset: parsed.tocEndOffset,
		signedDigestHex: parsed.signedDigestHex,
		hasFile: (p: string) => verifiedFiles.has(canonicalizeBundlePath(p)),
		readFile
	};

	const entryBytes = bundle.readFile(parsed.manifest.entry);
	const wasmPath = parsed.manifest.integrity?.wasm_compute ?? null;
	const wasmBytes = wasmPath ? bundle.readFile(wasmPath) : null;
	return { bundle, entryBytes, wasmBytes };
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

function decodeTlvList(r: ByteReader, count: number, strings: string[], depth = 0): DecodedTlv[] {
	if (depth > MAX_TLV_DEPTH) {
		throw new Error(`TLV struct nesting depth exceeds ${MAX_TLV_DEPTH}`);
	}
	const out: DecodedTlv[] = [];
	for (let i = 0; i < count; i++) {
		const propId = r.readU16();
		const typeTag = r.readU8();
		const byteLen = r.readU16();
		const sub = new ByteReader(r.readSlice(byteLen));
		let value: DecodedTlv['value'];
		switch (typeTag) {
			case TypeTag.UNSET:
				if (byteLen !== 0) throw new Error('UNSET TLV must have byte_len 0');
				value = { tag: TypeTag.UNSET };
				break;
			case TypeTag.BOOL:
				if (byteLen !== 1) throw new Error('BOOL TLV must be 1 byte');
				value = { tag: TypeTag.BOOL, value: sub.readU8() !== 0 };
				break;
			case TypeTag.I32:
				if (byteLen !== 4) throw new Error('I32 TLV must be 4 bytes');
				value = { tag: TypeTag.I32, value: sub.readI32() };
				break;
			case TypeTag.U32:
				if (byteLen !== 4) throw new Error('U32 TLV must be 4 bytes');
				value = { tag: TypeTag.U32, value: sub.readU32() };
				break;
			case TypeTag.F32:
				if (byteLen !== 4) throw new Error('F32 TLV must be 4 bytes');
				value = { tag: TypeTag.F32, value: sub.readF32() };
				break;
			case TypeTag.STRING_REF: {
				if (byteLen !== 4) throw new Error('STRING_REF TLV must be 4 bytes');
				const idx = sub.readU32();
				const text = strings[idx];
				if (text === undefined) throw new Error(`String ref ${idx} out of bounds`);
				value = { tag: TypeTag.STRING_REF, index: idx, text };
				break;
			}
			case TypeTag.TOKEN_ID:
				if (byteLen !== 2) throw new Error('TOKEN_ID TLV must be 2 bytes');
				value = { tag: TypeTag.TOKEN_ID, value: sub.readU16() };
				break;
			case TypeTag.SIZE_SPEC: {
				if (byteLen < 1) throw new Error('SIZE_SPEC TLV truncated');
				const mode = sub.readU8();
				if (mode === 2) {
					if (byteLen !== 5) throw new Error('SIZE_SPEC dp mode must be 5 bytes');
					value = { tag: TypeTag.SIZE_SPEC, mode, dp: sub.readF32() };
				} else if (mode === 0 || mode === 1) {
					if (byteLen !== 1) throw new Error('SIZE_SPEC hug/fill mode must be 1 byte');
					value = { tag: TypeTag.SIZE_SPEC, mode };
				} else {
					throw new Error(`Invalid SIZE_SPEC mode: ${mode}`);
				}
				break;
			}
			case TypeTag.INLINE_UTF8:
				value = { tag: TypeTag.INLINE_UTF8, value: sub.readUtf8(byteLen) };
				break;
			case TypeTag.TLV_STRUCT: {
				const nested = sub.readU16();
				const fields = decodeTlvList(sub, nested, strings, depth + 1);
				if (sub.remaining !== 0) throw new Error('Trailing bytes in TLV_STRUCT');
				value = { tag: TypeTag.TLV_STRUCT, fields };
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
		if (sr.remaining !== 0) throw new Error('Trailing bytes after string table');
	} else if (stringTableOffset !== bytes.byteLength) {
		throw new Error('Expected string_table_offset == packet length when flag unset');
	}

	const opEnd = stringTableOffset;
	const ops: DecodedPatchOp[] = [];
	for (let i = 0; i < opCount; i++) {
		if (r.offset >= opEnd) throw new Error('op_count exceeds opcode section length');
		const opCode = r.readU8();
		const opLen = r.readU16();
		if (r.offset + opLen > opEnd) throw new Error('Opcode payload crosses string_table_offset');
		const sub = new ByteReader(r.readSlice(opLen));
		switch (opCode) {
			case Opcode.CREATE_NODE:
				if (opLen !== 14) throw new Error('Invalid CREATE_NODE length');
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
				const props = decodeTlvList(sub, count, strings);
				if (sub.remaining !== 0) throw new Error('Trailing bytes in PATCH_PROPS');
				ops.push({ op: Opcode.PATCH_PROPS, nodeId, props });
				break;
			}
			case Opcode.SET_TEXT: {
				if (opLen !== 12) throw new Error('Invalid SET_TEXT length');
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
				if (sub.remaining !== count * 4) throw new Error('REORDER_CHILDREN count does not match byte length');
				const childIds: number[] = [];
				for (let c = 0; c < count; c++) childIds.push(sub.readU32());
				ops.push({ op: Opcode.REORDER_CHILDREN, parentId, childIds });
				break;
			}
			case Opcode.MOVE_NODE:
				if (opLen !== 12) throw new Error('Invalid MOVE_NODE length');
				ops.push({
					op: Opcode.MOVE_NODE,
					nodeId: sub.readU32(),
					newParentId: sub.readU32(),
					newIndex: sub.readU32()
				});
				break;
			case Opcode.DESTROY_SUBTREE:
				if (opLen !== 4) throw new Error('Invalid DESTROY_SUBTREE length');
				ops.push({ op: Opcode.DESTROY_SUBTREE, nodeId: sub.readU32() });
				break;
			case Opcode.BIND_HANDLER:
				if (opLen !== 10) throw new Error('Invalid BIND_HANDLER length');
				ops.push({
					op: Opcode.BIND_HANDLER,
					nodeId: sub.readU32(),
					eventKind: sub.readU16(),
					handlerId: sub.readU32()
				});
				break;
			case Opcode.UNBIND_HANDLER:
				if (opLen !== 6) throw new Error('Invalid UNBIND_HANDLER length');
				ops.push({ op: Opcode.UNBIND_HANDLER, nodeId: sub.readU32(), eventKind: sub.readU16() });
				break;
			default:
				throw new Error(`Unknown opcode: ${opCode}`);
		}
	}
	if (r.offset !== opEnd) throw new Error('Opcode section has unconsumed trailing bytes');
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
const NON_NEGATIVE_FLOAT_PROPS = new Set<number>([
	PropId.WEIGHT,
	PropId.GAP,
	PropId.PADDING,
	PropId.PADDING_X,
	PropId.PADDING_Y,
	PropId.PADDING_START,
	PropId.PADDING_END,
	PropId.PADDING_TOP,
	PropId.PADDING_BOTTOM,
	PropId.MIN_WIDTH,
	PropId.MAX_WIDTH,
	PropId.MIN_HEIGHT,
	PropId.MAX_HEIGHT,
	PropId.RADIUS,
	PropId.ESTIMATED_ITEM_SIZE
]);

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

	private countHandlers(map: Map<number, HostNode>): number {
		let total = 0;
		for (const n of map.values()) total += n.handlers.size;
		return total;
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

	private validateSubtreeDepths(map: Map<number, HostNode>, nodeId: number, baseDepth: number): void {
		if (baseDepth > this.limits.maxTreeDepth) {
			throw new Error(`Tree depth exceeds ${this.limits.maxTreeDepth}`);
		}
		const n = map.get(nodeId);
		if (!n) return;
		for (const cid of n.children) {
			this.validateSubtreeDepths(map, cid, baseDepth + 1);
		}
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

			let handlerCount = this.countHandlers(staged);

			for (const op of packet.ops) {
				switch (op.op) {
					case Opcode.CREATE_NODE: {
						if (op.nodeId === 0 || staged.has(op.nodeId)) throw new Error(`Invalid nodeId ${op.nodeId}`);
						if (op.kind < NodeKind.COLUMN || op.kind > NodeKind.VIDEO_TILE) throw new Error(`Invalid kind ${op.kind}`);
						if (staged.size >= this.limits.maxNodes) throw new Error('maxNodes exceeded');
						if (op.kind === NodeKind.VIDEO_TILE) {
							let tileCount = 0;
							for (const existing of staged.values()) {
								if (existing.kind === NodeKind.VIDEO_TILE) tileCount += 1;
							}
							if (tileCount >= this.limits.maxVideoTiles) {
								throw new Error(`maxVideoTiles (${this.limits.maxVideoTiles}) exceeded`);
							}
						}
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
							if (prop.value?.tag === TypeTag.F32) {
								if (!Number.isFinite(prop.value.value)) {
									throw new Error(`Non-finite float in prop ${prop.propId}`);
								}
								if (NON_NEGATIVE_FLOAT_PROPS.has(prop.propId) && prop.value.value < 0) {
									throw new Error(`Negative float in prop ${prop.propId}: ${prop.value.value}`);
								}
							}
							if (prop.value?.tag === TypeTag.SIZE_SPEC && prop.value.mode === 2) {
								const dp = prop.value.dp ?? NaN;
								if (!Number.isFinite(dp) || dp < 0) {
									throw new Error(`Invalid SIZE_SPEC dp in prop ${prop.propId}: ${dp}`);
								}
							}
							if (
								prop.value?.tag === TypeTag.I32 &&
								(prop.propId === PropId.ITEM_COUNT ||
									prop.propId === PropId.OVERSCAN_COUNT ||
									prop.propId === PropId.MAX_LENGTH ||
									prop.propId === PropId.VIDEO_FIT ||
									prop.propId === PropId.VIDEO_QUALITY) &&
								prop.value.value < 0
							) {
								throw new Error(`Negative count in prop ${prop.propId}: ${prop.value.value}`);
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
						const newDepth = this.depthOf(staged, op.nodeId);
						this.validateSubtreeDepths(staged, op.nodeId, newDepth);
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
							handlerCount -= cur.handlers.size;
							staged.delete(id);
							diff.destroyed.push(id);
						}
						break;
					}
					case Opcode.BIND_HANDLER: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`BIND_HANDLER missing node ${op.nodeId}`);
						if (!node.handlers.has(op.eventKind)) {
							if (handlerCount >= this.limits.maxHandlers) {
								throw new Error(`maxHandlers (${this.limits.maxHandlers}) exceeded`);
							}
							handlerCount += 1;
						}
						node.handlers.set(op.eventKind, op.handlerId);
						break;
					}
					case Opcode.UNBIND_HANDLER: {
						const node = staged.get(op.nodeId);
						if (!node) throw new Error(`UNBIND_HANDLER missing node ${op.nodeId}`);
						if (node.handlers.delete(op.eventKind)) {
							handlerCount = Math.max(0, handlerCount - 1);
						}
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

	private pruneExpired(nowMs: number): void {
		for (const [tok, issuedAt] of this.tokens.entries()) {
			if (nowMs - issuedAt > this.ttlMs) {
				this.tokens.delete(tok);
			}
		}
	}

	mint(nowMs = Date.now()): bigint {
		this.pruneExpired(nowMs);
		let raw: bigint;
		const gCrypto = globalThis.crypto;
		if (gCrypto && typeof gCrypto.getRandomValues === 'function') {
			const words = gCrypto.getRandomValues(new Uint32Array(2));
			raw = (BigInt(words[1]!) << 32n) | BigInt(words[0]!) || 1n;
		} else {
			raw = BigInt(Math.floor(Math.random() * 0x7fffffff) + 1);
		}
		this.tokens.set(raw, nowMs);
		return raw;
	}

	consume(token: bigint, nowMs = Date.now()): boolean {
		this.pruneExpired(nowMs);
		if (token === 0n) return false;
		const issuedAt = this.tokens.get(token);
		if (issuedAt === undefined) return false;
		this.tokens.delete(token);
		return nowMs - issuedAt <= this.ttlMs;
	}
}

export function encodeControlHostUpdate(opts: {
	viewportClass: number;
	widthDp: number;
	heightDp: number;
	safeTop?: number;
	safeRight?: number;
	safeBottom?: number;
	safeLeft?: number;
	themeTokenSet: number;
	dir?: number;
	visibilityState: number;
	locale?: string;
}): Uint8Array {
	const localeBytes = new TextEncoder().encode(opts.locale ?? 'en-US');
	const buf = new Uint8Array(35 + localeBytes.byteLength);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.HOST_UPDATE);
	view.setUint8(5, opts.viewportClass & 0xff);
	view.setFloat32(6, opts.widthDp, true);
	view.setFloat32(10, opts.heightDp, true);
	view.setFloat32(14, opts.safeTop ?? 0, true);
	view.setFloat32(18, opts.safeRight ?? 0, true);
	view.setFloat32(22, opts.safeBottom ?? 0, true);
	view.setFloat32(26, opts.safeLeft ?? 0, true);
	view.setUint8(30, opts.themeTokenSet & 0xff);
	view.setUint8(31, (opts.dir ?? Direction.LTR) & 0xff);
	view.setUint8(32, opts.visibilityState & 0xff);
	view.setUint16(33, localeBytes.byteLength, true);
	buf.set(localeBytes, 35);
	return buf;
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
): { reqId: number; capId: number; methodId: number; gestureToken: bigint; payload: Record<string, unknown>; payloadError?: string } | null {
	if (bytes.byteLength < 25) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== CONTROL_MAGIC || view.getUint8(4) !== ControlMsgType.CAP_CALL) return null;
	const reqId = view.getUint32(5, true);
	const capId = view.getUint16(9, true);
	const methodId = view.getUint16(11, true);
	const gestureToken = view.getBigUint64(13, true);
	const len = view.getUint32(21, true);
	if (len > bytes.byteLength - 25 || 25 + len !== bytes.byteLength) {
		return { reqId, capId, methodId, gestureToken, payload: {}, payloadError: 'Truncated or trailing bytes in CAP_CALL payload' };
	}
	let raw: string;
	try {
		raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(25, 25 + len));
	} catch {
		return { reqId, capId, methodId, gestureToken, payload: {}, payloadError: 'Invalid UTF-8 in CAP_CALL payload' };
	}
	if (!raw) {
		return { reqId, capId, methodId, gestureToken, payload: {} };
	}
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return { reqId, capId, methodId, gestureToken, payload: {}, payloadError: 'CAP_CALL payload must be a JSON object' };
		}
		return { reqId, capId, methodId, gestureToken, payload: parsed as Record<string, unknown> };
	} catch {
		return { reqId, capId, methodId, gestureToken, payload: {}, payloadError: 'Invalid JSON in CAP_CALL payload' };
	}
}

export function decodeControlCapCancel(bytes: Uint8Array): { reqId: number } | null {
	if (bytes.byteLength < 9) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== CONTROL_MAGIC || view.getUint8(4) !== ControlMsgType.CAP_CANCEL) return null;
	return { reqId: view.getUint32(5, true) };
}

export function encodeControlCapStreamChunk(reqId: number, seq: number, isFinal: boolean, payload: unknown): Uint8Array {
	const payloadBytes = new TextEncoder().encode(JSON.stringify(payload ?? null));
	const buf = new Uint8Array(18 + payloadBytes.byteLength);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.CAP_STREAM_CHUNK);
	view.setUint32(5, reqId, true);
	view.setUint32(9, seq, true);
	view.setUint8(13, isFinal ? 1 : 0);
	view.setUint32(14, payloadBytes.byteLength, true);
	buf.set(payloadBytes, 18);
	return buf;
}

export function encodeControlSurfaceFrameTick(nodeId: number, frameSeq: number, timestampMs: number, widthDp: number, heightDp: number): Uint8Array {
	const buf = new Uint8Array(29);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.SURFACE_FRAME_TICK);
	view.setUint32(5, nodeId, true);
	view.setUint32(9, frameSeq, true);
	view.setFloat64(13, timestampMs, true);
	view.setFloat32(21, widthDp, true);
	view.setFloat32(25, heightDp, true);
	return buf;
}

// ============================================================================
// Surface2D Binary Ring ("MZ2D")
// ============================================================================

export type Surface2dCommand =
	| { op: typeof Surface2dOp.CLEAR; colorRgba: number }
	| { op: typeof Surface2dOp.SAVE }
	| { op: typeof Surface2dOp.RESTORE }
	| { op: typeof Surface2dOp.TRANSFORM; a: number; b: number; c: number; d: number; tx: number; ty: number }
	| { op: typeof Surface2dOp.CLIP_RECT; x: number; y: number; w: number; h: number }
	| { op: typeof Surface2dOp.FILL_RECT; x: number; y: number; w: number; h: number; radius: number; colorRgba: number }
	| { op: typeof Surface2dOp.STROKE_PATH; strokeWidth: number; capJoin: number; colorRgba: number; verbs: number[]; points: number[] }
	| { op: typeof Surface2dOp.DRAW_TEXT; x: number; y: number; sizeDp: number; colorRgba: number; text: string }
	| {
			op: typeof Surface2dOp.BLIT_ASSET;
			assetId: number;
			sx: number;
			sy: number;
			sw: number;
			sh: number;
			dx: number;
			dy: number;
			dw: number;
			dh: number;
			alpha: number;
	  };

export interface Surface2dFrame {
	nodeId: number;
	frameSeq: number;
	commands: Surface2dCommand[];
}

function assertFiniteSurface2d(vals: number[], ctx: string): void {
	for (const v of vals) {
		if (!Number.isFinite(v)) {
			throw new Error(`Non-finite float in surface2d ${ctx}`);
		}
	}
}

export function validateSurface2dCommands(commands: Surface2dCommand[]): void {
	if (commands.length > MAX_SURFACE2D_COMMANDS) {
		throw new Error(`surface2d command count ${commands.length} exceeds ${MAX_SURFACE2D_COMMANDS}`);
	}
	let stackDepth = 0;
	for (const cmd of commands) {
		switch (cmd.op) {
			case Surface2dOp.CLEAR:
				break;
			case Surface2dOp.SAVE:
				stackDepth += 1;
				if (stackDepth > MAX_SURFACE2D_STACK_DEPTH) {
					throw new Error(`surface2d stack depth exceeds ${MAX_SURFACE2D_STACK_DEPTH}`);
				}
				break;
			case Surface2dOp.RESTORE:
				if (stackDepth === 0) throw new Error('surface2d RESTORE underflow');
				stackDepth -= 1;
				break;
			case Surface2dOp.TRANSFORM:
				assertFiniteSurface2d([cmd.a, cmd.b, cmd.c, cmd.d, cmd.tx, cmd.ty], 'TRANSFORM');
				break;
			case Surface2dOp.CLIP_RECT:
				assertFiniteSurface2d([cmd.x, cmd.y, cmd.w, cmd.h], 'CLIP_RECT');
				if (cmd.w < 0 || cmd.h < 0) throw new Error('surface2d CLIP_RECT negative dimension');
				break;
			case Surface2dOp.FILL_RECT:
				assertFiniteSurface2d([cmd.x, cmd.y, cmd.w, cmd.h, cmd.radius], 'FILL_RECT');
				if (cmd.w < 0 || cmd.h < 0 || cmd.radius < 0) throw new Error('surface2d FILL_RECT negative dimension');
				break;
			case Surface2dOp.STROKE_PATH:
				assertFiniteSurface2d([cmd.strokeWidth, ...cmd.points], 'STROKE_PATH');
				if (cmd.strokeWidth < 0 || cmd.points.length % 2 !== 0) {
					throw new Error('Invalid surface2d STROKE_PATH geometry');
				}
				break;
			case Surface2dOp.DRAW_TEXT:
				assertFiniteSurface2d([cmd.x, cmd.y, cmd.sizeDp], 'DRAW_TEXT');
				if (cmd.sizeDp <= 0) throw new Error('surface2d DRAW_TEXT sizeDp must be > 0');
				break;
			case Surface2dOp.BLIT_ASSET:
				assertFiniteSurface2d([cmd.sx, cmd.sy, cmd.sw, cmd.sh, cmd.dx, cmd.dy, cmd.dw, cmd.dh, cmd.alpha], 'BLIT_ASSET');
				if (cmd.sw < 0 || cmd.sh < 0 || cmd.dw < 0 || cmd.dh < 0) {
					throw new Error('surface2d BLIT_ASSET negative rect dimension');
				}
				break;
			default:
				throw new Error(`Unknown surface2d op ${(cmd as { op: number }).op}`);
		}
	}
}

class Surface2dWriter {
	private buf: Uint8Array;
	private view: DataView;
	private pos = 0;

	constructor(initial = 256) {
		this.buf = new Uint8Array(initial);
		this.view = new DataView(this.buf.buffer);
	}

	get length(): number {
		return this.pos;
	}

	private ensure(n: number): void {
		if (this.pos + n <= this.buf.byteLength) return;
		let next = this.buf.byteLength * 2;
		while (next < this.pos + n) next *= 2;
		const copy = new Uint8Array(next);
		copy.set(this.buf);
		this.buf = copy;
		this.view = new DataView(this.buf.buffer);
	}

	writeU8(v: number): void {
		this.ensure(1);
		this.buf[this.pos++] = v & 0xff;
	}
	writeU16(v: number): void {
		this.ensure(2);
		this.view.setUint16(this.pos, v & 0xffff, true);
		this.pos += 2;
	}
	writeU32(v: number): void {
		this.ensure(4);
		this.view.setUint32(this.pos, v >>> 0, true);
		this.pos += 4;
	}
	writeF32(v: number): void {
		this.ensure(4);
		this.view.setFloat32(this.pos, v, true);
		this.pos += 4;
	}
	writeBytes(b: Uint8Array): void {
		this.ensure(b.byteLength);
		this.buf.set(b, this.pos);
		this.pos += b.byteLength;
	}
	writeRawAtU16(offset: number, v: number): void {
		this.view.setUint16(offset, v & 0xffff, true);
	}
	writeRawAtU32(offset: number, v: number): void {
		this.view.setUint32(offset, v >>> 0, true);
	}
	toUint8Array(): Uint8Array {
		return this.buf.slice(0, this.pos);
	}
}

let s2dEnc: TextEncoder | null = null;
let s2dDec: TextDecoder | null = null;
const getS2dEnc = (): TextEncoder => (s2dEnc ??= new TextEncoder());
const getS2dDec = (): TextDecoder => (s2dDec ??= new TextDecoder('utf-8', { fatal: true }));

export function encodeSurface2dFrame(frame: Surface2dFrame): Uint8Array {
	validateSurface2dCommands(frame.commands);
	const w = new Surface2dWriter(256);
	const strings: string[] = [];
	const strMap = new Map<string, number>();
	const intern = (s: string): number => {
		const existing = strMap.get(s);
		if (existing !== undefined) return existing;
		const idx = strings.length;
		strings.push(s);
		strMap.set(s, idx);
		return idx;
	};

	w.writeU32(SURFACE2D_MAGIC);
	w.writeU16(PROTOCOL_VERSION);
	const flagsOffset = w.length;
	w.writeU16(0);
	w.writeU32(frame.nodeId);
	w.writeU32(frame.frameSeq);
	w.writeU32(frame.commands.length);
	const strOffsetPos = w.length;
	w.writeU32(0);

	for (const cmd of frame.commands) {
		w.writeU8(cmd.op);
		switch (cmd.op) {
			case Surface2dOp.CLEAR:
				w.writeU32(cmd.colorRgba >>> 0);
				break;
			case Surface2dOp.SAVE:
			case Surface2dOp.RESTORE:
				break;
			case Surface2dOp.TRANSFORM:
				w.writeF32(cmd.a);
				w.writeF32(cmd.b);
				w.writeF32(cmd.c);
				w.writeF32(cmd.d);
				w.writeF32(cmd.tx);
				w.writeF32(cmd.ty);
				break;
			case Surface2dOp.CLIP_RECT:
				w.writeF32(cmd.x);
				w.writeF32(cmd.y);
				w.writeF32(cmd.w);
				w.writeF32(cmd.h);
				break;
			case Surface2dOp.FILL_RECT:
				w.writeF32(cmd.x);
				w.writeF32(cmd.y);
				w.writeF32(cmd.w);
				w.writeF32(cmd.h);
				w.writeF32(cmd.radius);
				w.writeU32(cmd.colorRgba >>> 0);
				break;
			case Surface2dOp.STROKE_PATH:
				w.writeF32(cmd.strokeWidth);
				w.writeU8(cmd.capJoin & 0xff);
				w.writeU32(cmd.colorRgba >>> 0);
				w.writeU16(cmd.verbs.length);
				for (const v of cmd.verbs) w.writeU8(v);
				w.writeU16(cmd.points.length);
				for (const p of cmd.points) w.writeF32(p);
				break;
			case Surface2dOp.DRAW_TEXT:
				w.writeF32(cmd.x);
				w.writeF32(cmd.y);
				w.writeF32(cmd.sizeDp);
				w.writeU32(cmd.colorRgba >>> 0);
				w.writeU32(intern(cmd.text));
				break;
			case Surface2dOp.BLIT_ASSET:
				w.writeU16(cmd.assetId);
				w.writeF32(cmd.sx);
				w.writeF32(cmd.sy);
				w.writeF32(cmd.sw);
				w.writeF32(cmd.sh);
				w.writeF32(cmd.dx);
				w.writeF32(cmd.dy);
				w.writeF32(cmd.dw);
				w.writeF32(cmd.dh);
				w.writeF32(cmd.alpha);
				break;
		}
	}

	if (strings.length > 0) {
		w.writeRawAtU16(flagsOffset, FLAG_HAS_STRING_TABLE);
		w.writeRawAtU32(strOffsetPos, w.length);
		w.writeU32(strings.length);
		for (const s of strings) {
			const encoded = getS2dEnc().encode(s);
			w.writeU32(encoded.byteLength);
			w.writeBytes(encoded);
		}
	} else {
		w.writeRawAtU32(strOffsetPos, w.length);
	}

	const out = w.toUint8Array();
	if (out.byteLength > MAX_SURFACE2D_BYTES) {
		throw new Error(`surface2d frame exceeds ${MAX_SURFACE2D_BYTES} bytes`);
	}
	return out;
}

export function decodeSurface2dFrame(bytes: Uint8Array): Surface2dFrame {
	if (bytes.byteLength < SURFACE2D_HEADER_SIZE || bytes.byteLength > MAX_SURFACE2D_BYTES) {
		throw new Error(`Invalid surface2d frame size ${bytes.byteLength}`);
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let pos = 0;
	const need = (n: number) => {
		if (pos + n > bytes.byteLength) throw new Error(`Unexpected EOF reading surface2d (${n}B at ${pos})`);
	};
	const readU8 = () => {
		need(1);
		return view.getUint8(pos++);
	};
	const readU16 = () => {
		need(2);
		const v = view.getUint16(pos, true);
		pos += 2;
		return v;
	};
	const readU32 = () => {
		need(4);
		const v = view.getUint32(pos, true);
		pos += 4;
		return v;
	};
	const readF32 = () => {
		need(4);
		const v = view.getFloat32(pos, true);
		pos += 4;
		return v;
	};

	const magic = readU32();
	if (magic !== SURFACE2D_MAGIC) throw new Error(`Invalid surface2d magic: 0x${magic.toString(16)}`);
	const version = readU16();
	if (version !== PROTOCOL_VERSION) throw new Error(`Unsupported surface2d version ${version}`);
	const flags = readU16();
	const nodeId = readU32();
	const frameSeq = readU32();
	const cmdCount = readU32();
	const strOffset = readU32();
	if (cmdCount > MAX_SURFACE2D_COMMANDS) throw new Error(`surface2d command count ${cmdCount} exceeds limit`);
	if (strOffset < SURFACE2D_HEADER_SIZE || strOffset > bytes.byteLength) {
		throw new Error(`Invalid surface2d string offset ${strOffset}`);
	}

	const strings: string[] = [];
	if ((flags & FLAG_HAS_STRING_TABLE) !== 0) {
		let sPos = strOffset;
		const sNeed = (n: number) => {
			if (sPos + n > bytes.byteLength) throw new Error('Truncated surface2d string table');
		};
		const sU32 = () => {
			sNeed(4);
			const v = view.getUint32(sPos, true);
			sPos += 4;
			return v;
		};
		const count = sU32();
		for (let i = 0; i < count; i++) {
			const len = sU32();
			sNeed(len);
			strings.push(getS2dDec().decode(bytes.subarray(sPos, sPos + len)));
			sPos += len;
		}
		if (sPos !== bytes.byteLength) throw new Error('Trailing bytes in surface2d string table');
	} else if (strOffset !== bytes.byteLength) {
		throw new Error('Unexpected trailing bytes without surface2d string table');
	}

	const commands: Surface2dCommand[] = [];
	for (let i = 0; i < cmdCount; i++) {
		if (pos >= strOffset) throw new Error('surface2d command stream truncated');
		const op = readU8();
		switch (op) {
			case Surface2dOp.CLEAR:
				commands.push({ op, colorRgba: readU32() });
				break;
			case Surface2dOp.SAVE:
				commands.push({ op });
				break;
			case Surface2dOp.RESTORE:
				commands.push({ op });
				break;
			case Surface2dOp.TRANSFORM:
				commands.push({ op, a: readF32(), b: readF32(), c: readF32(), d: readF32(), tx: readF32(), ty: readF32() });
				break;
			case Surface2dOp.CLIP_RECT:
				commands.push({ op, x: readF32(), y: readF32(), w: readF32(), h: readF32() });
				break;
			case Surface2dOp.FILL_RECT:
				commands.push({ op, x: readF32(), y: readF32(), w: readF32(), h: readF32(), radius: readF32(), colorRgba: readU32() });
				break;
			case Surface2dOp.STROKE_PATH: {
				const strokeWidth = readF32();
				const capJoin = readU8();
				const colorRgba = readU32();
				const verbCount = readU16();
				const verbs: number[] = [];
				for (let v = 0; v < verbCount; v++) verbs.push(readU8());
				const ptCount = readU16();
				const points: number[] = [];
				for (let p = 0; p < ptCount; p++) points.push(readF32());
				commands.push({ op, strokeWidth, capJoin, colorRgba, verbs, points });
				break;
			}
			case Surface2dOp.DRAW_TEXT: {
				const x = readF32();
				const y = readF32();
				const sizeDp = readF32();
				const colorRgba = readU32();
				const strRef = readU32();
				const text = strings[strRef];
				if (text === undefined) throw new Error(`surface2d DRAW_TEXT string ref OOB: ${strRef}`);
				commands.push({ op, x, y, sizeDp, colorRgba, text });
				break;
			}
			case Surface2dOp.BLIT_ASSET:
				commands.push({
					op,
					assetId: readU16(),
					sx: readF32(),
					sy: readF32(),
					sw: readF32(),
					sh: readF32(),
					dx: readF32(),
					dy: readF32(),
					dw: readF32(),
					dh: readF32(),
					alpha: readF32()
				});
				break;
			default:
				throw new Error(`Unknown surface2d op: ${op}`);
		}
	}

	if (pos !== strOffset) throw new Error('Unconsumed bytes in surface2d command stream');
	validateSurface2dCommands(commands);
	return { nodeId, frameSeq, commands };
}

// ============================================================================
// Core Wasm Compute Runner + WebView Stage Manager + Payment Policy Guard
// ============================================================================

const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];
const DEFAULT_WASM_TIMEOUT_MS = 5000;

export class CappWasmComputeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CappWasmComputeError';
	}
}

interface CoreWasmExports {
	memory: WebAssembly.Memory;
	alloc?: (byteLength: number) => number;
	dealloc?: (ptr: number, byteLength: number) => void;
	[fnName: string]: unknown;
}

export interface CappComputeWorkerResponse {
	id: number;
	ok: boolean;
	output?: ArrayBuffer | Uint8Array;
	error?: string;
}

export interface CappComputeWorkerLike {
	postMessage(message: unknown, transfer?: ArrayBuffer[]): void;
	terminate(): unknown;
	onmessage: ((ev: { data: CappComputeWorkerResponse }) => void) | null;
	onerror: ((err: { message?: string } | Error) => void) | null;
}

export const WASM_COMPUTE_WORKER_SCRIPT = [
	'const MAX_WASM_BYTES_LIMIT = 4 * 1024 * 1024;',
	`const MAX_WASM_PAGES = ${MAX_WASM_MEMORY_PAGES};`,
	'const MAX_WASM_MEM_BYTES = MAX_WASM_PAGES * 65536;',
	'const MAX_WASM_TABLES = 4;',
	'const MAX_WASM_TABLE_ELEMENTS = 65536;',
	'function encodeUleb32(n) {',
	'  const out = []; let v = n >>> 0;',
	'  do { let b = v & 0x7f; v >>>= 7; if (v !== 0) b |= 0x80; out.push(b); } while (v !== 0);',
	'  return out;',
	'}',
	'function validateAndClampComputeWasm(bytes) {',
	'  const chunks = [bytes.slice(0, 8)];',
	'  const seen = new Uint8Array(13);',
	'  let totalTableEntries = 0;',
	'  let pos = 8;',
	'  const readU32 = (end) => {',
	'    let res = 0, shift = 0;',
	'    while (pos < end) {',
	'      const b = bytes[pos++];',
	'      if (shift >= 35) throw new Error("Malformed Wasm LEB128");',
	'      res |= (b & 0x7f) << shift;',
	'      if ((b & 0x80) === 0) return res >>> 0;',
	'      shift += 7;',
	'    }',
	'    throw new Error("Truncated Wasm binary");',
	'  };',
	'  while (pos < bytes.byteLength) {',
	'    const secStart = pos;',
	'    const secId = bytes[pos++];',
	'    const secLen = readU32(bytes.byteLength);',
	'    const bodyStart = pos;',
	'    const secEnd = bodyStart + secLen;',
	'    if (secEnd > bytes.byteLength) throw new Error("Truncated Wasm section");',
	'    if (secId >= 1 && secId <= 12) { if (seen[secId]) throw new Error("Duplicate Wasm section"); seen[secId] = 1; }',
	'    if (secId === 8) throw new Error("Wasm start section (section 8) is forbidden");',
	'    if (secId === 2) {',
	'      const count = readU32(secEnd);',
	'      if (count > 0) throw new Error("Ambient Wasm imports are forbidden in wasm_compute modules");',
	'      chunks.push(bytes.subarray(secStart, secEnd));',
	'    } else if (secId === 4) {',
	'      const count = readU32(secEnd);',
	'      if (count > MAX_WASM_TABLES) throw new Error("Wasm table count exceeds ceiling");',
	'      const newBody = encodeUleb32(count);',
	'      for (let i = 0; i < count; i++) {',
	'        if (pos >= secEnd) throw new Error("Truncated Wasm table reftype");',
	'        const rt = bytes[pos++];',
	'        if (rt !== 0x70 && rt !== 0x6f) throw new Error("Unsupported Wasm table reftype");',
	'        if (pos >= secEnd) throw new Error("Truncated Wasm table limits");',
	'        const fl = bytes[pos++];',
	'        if ((fl & ~0x01) !== 0) throw new Error("Unsupported Wasm table flags");',
	'        const init = readU32(secEnd);',
	'        let maxDecl = MAX_WASM_TABLE_ELEMENTS;',
	'        if ((fl & 0x01) !== 0) { maxDecl = readU32(secEnd); if (maxDecl < init) throw new Error("Wasm table max < init"); }',
	'        if (init > MAX_WASM_TABLE_ELEMENTS) throw new Error("Wasm table exceeds ceiling");',
	'        totalTableEntries += init;',
	'        if (totalTableEntries > MAX_WASM_TABLE_ELEMENTS) throw new Error("Cumulative Wasm table entries exceed ceiling");',
	'        newBody.push(rt, 0x01, ...encodeUleb32(init), ...encodeUleb32(Math.min(maxDecl, MAX_WASM_TABLE_ELEMENTS)));',
	'      }',
	'      if (pos !== secEnd) throw new Error("Trailing bytes in Wasm table section");',
	'      chunks.push(new Uint8Array([4, ...encodeUleb32(newBody.length), ...newBody]));',
	'    } else if (secId === 5) {',
	'      const count = readU32(secEnd);',
	'      if (count > 1) throw new Error("Multiple Wasm memories are not supported");',
	'      const newBody = encodeUleb32(count);',
	'      for (let i = 0; i < count; i++) {',
	'        if (pos >= secEnd) throw new Error("Truncated Wasm memory limits");',
	'        const flags = bytes[pos++];',
	'        if ((flags & ~0x01) !== 0) throw new Error("Unsupported Wasm memory flags");',
	'        const initial = readU32(secEnd);',
	'        let maxDecl = MAX_WASM_PAGES;',
	'        if ((flags & 0x01) !== 0) { maxDecl = readU32(secEnd); if (maxDecl < initial) throw new Error("Wasm memory max < initial"); }',
	'        if (initial > MAX_WASM_PAGES) throw new Error("Wasm initial memory exceeds 16 MiB limit");',
	'        newBody.push(0x01, ...encodeUleb32(initial), ...encodeUleb32(Math.min(maxDecl, MAX_WASM_PAGES)));',
	'      }',
	'      if (pos !== secEnd) throw new Error("Trailing bytes in Wasm memory section");',
	'      chunks.push(new Uint8Array([5, ...encodeUleb32(newBody.length), ...newBody]));',
	'    } else {',
	'      chunks.push(bytes.subarray(secStart, secEnd));',
	'    }',
	'    pos = secEnd;',
	'  }',
	'  let total = 0; for (const c of chunks) total += c.byteLength;',
	'  const out = new Uint8Array(total); let off = 0;',
	'  for (const c of chunks) { out.set(c, off); off += c.byteLength; }',
	'  return out;',
	'}',
	'let exportsPromise = null;',
	'self.onmessage = async (ev) => {',
	'  const msg = ev.data;',
	'  if (!msg) return;',
	'  try {',
	'    if (!exportsPromise) {',
	'      if (!msg.wasmBytes) throw new Error("Missing Wasm module bytes");',
	'      const wasmBytes = new Uint8Array(msg.wasmBytes);',
	'      if (wasmBytes.byteLength > MAX_WASM_BYTES_LIMIT) throw new Error("Wasm module exceeds size limit");',
	'      const clamped = validateAndClampComputeWasm(wasmBytes);',
	'      exportsPromise = WebAssembly.compile(clamped)',
	'        .then((mod) => {',
	'          if (WebAssembly.Module.imports(mod).length > 0) throw new Error("Ambient Wasm imports are forbidden");',
	'          return WebAssembly.instantiate(mod, {});',
	'        })',
	'        .then((inst) => {',
	'          const exp = inst.exports;',
	'          if (!(exp.memory instanceof WebAssembly.Memory)) {',
	'            throw new Error("Core Wasm module must export WebAssembly.Memory \'memory\'");',
	'          }',
	'          if (exp.memory.buffer.byteLength > MAX_WASM_MEM_BYTES) {',
	'            throw new Error("Core Wasm initial memory exceeds 16 MiB limit");',
	'          }',
	'          return exp;',
	'        });',
	'    }',
	'    const exports = await exportsPromise;',
	'    const fn = exports[msg.fnName];',
	'    if (typeof fn !== "function") throw new Error("Exported Core Wasm function \'" + msg.fnName + "\' not found");',
	'    if (typeof exports.alloc !== "function") throw new Error("Core Wasm module must export alloc(byteLength) -> ptr");',
	'    const input = new Uint8Array(msg.input);',
	'    const inLen = input.byteLength;',
	'    const outCap = Math.min(msg.maxOutputBytes, Math.max(64 * 1024, inLen * 2));',
	'    let inPtr = 0; let inAllocated = false; let outPtr = 0; let outAllocated = false;',
	'    try {',
	'      if (inLen > 0) {',
	'        inPtr = exports.alloc(inLen); inAllocated = true;',
	'        if (!Number.isInteger(inPtr) || inPtr <= 0 || inPtr + inLen > exports.memory.buffer.byteLength) {',
	'          throw new Error("Core Wasm alloc returned out-of-bounds inPtr=" + inPtr);',
	'        }',
	'      }',
	'      outPtr = exports.alloc(outCap); outAllocated = true;',
	'      const memLenBefore = exports.memory.buffer.byteLength;',
	'      if (memLenBefore > MAX_WASM_MEM_BYTES) throw new Error("Core Wasm exceeded 16 MiB linear memory limit");',
	'      if (!Number.isInteger(outPtr) || outPtr <= 0 || outPtr >= memLenBefore) {',
	'        throw new Error("Core Wasm alloc returned out-of-bounds outPtr=" + outPtr);',
	'      }',
	'      const boundedOutCap = Math.min(outCap, memLenBefore - outPtr);',
	'      if (inLen > 0 && inPtr < outPtr + boundedOutCap && outPtr < inPtr + inLen) {',
	'        throw new Error("Core Wasm alloc returned overlapping input/output buffers");',
	'      }',
	'      if (inLen > 0) new Uint8Array(exports.memory.buffer, inPtr, inLen).set(input);',
	'      const written = Number(fn(inPtr, inLen, outPtr, boundedOutCap));',
	'      if (exports.memory.buffer.byteLength > MAX_WASM_MEM_BYTES) {',
	'        throw new Error("Core Wasm exceeded 16 MiB linear memory limit");',
	'      }',
	'      if (!Number.isInteger(written) || written < 0 || written > boundedOutCap) {',
	'        throw new Error("Core Wasm \'" + msg.fnName + "\' returned invalid byte count " + written);',
	'      }',
	'      if (outPtr + written > exports.memory.buffer.byteLength) {',
	'        throw new Error("Core Wasm output range out of bounds after execution");',
	'      }',
	'      const out = new Uint8Array(new Uint8Array(exports.memory.buffer, outPtr, written));',
	'      self.postMessage({ id: msg.id, ok: true, output: out.buffer }, [out.buffer]);',
	'    } finally {',
	'      if (typeof exports.dealloc === "function") {',
	'        if (inAllocated && inLen > 0) exports.dealloc(inPtr, inLen);',
	'        if (outAllocated) exports.dealloc(outPtr, outCap);',
	'      }',
	'    }',
	'  } catch (err) {',
	'    self.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });',
	'  }',
	'};'
].join('\n');

function validateWasmInitialMemory(bytes: Uint8Array): void {
	const seen = new Uint8Array(13);
	let totalTableEntries = 0;
	let pos = 8;
	const readU32 = (end: number): number => {
		let res = 0;
		let shift = 0;
		while (pos < end) {
			const b = bytes[pos++]!;
			if (shift >= 35) throw new CappWasmComputeError('Malformed Wasm LEB128');
			res |= (b & 0x7f) << shift;
			if ((b & 0x80) === 0) return res >>> 0;
			shift += 7;
		}
		throw new CappWasmComputeError('Truncated Wasm binary');
	};
	while (pos < bytes.byteLength) {
		const secId = bytes[pos++]!;
		const secLen = readU32(bytes.byteLength);
		const secEnd = pos + secLen;
		if (secEnd > bytes.byteLength) throw new CappWasmComputeError('Truncated Wasm section');
		if (secId >= 1 && secId <= 12) {
			if (seen[secId]) throw new CappWasmComputeError(`Duplicate Wasm section ${secId}`);
			seen[secId] = 1;
		}
		if (secId === 8) {
			throw new CappWasmComputeError('Wasm start section (section 8) is forbidden');
		}
		if (secId === 2) {
			const count = readU32(secEnd);
			if (count > 0) throw new CappWasmComputeError('Ambient Wasm imports are forbidden in wasm_compute modules');
		} else if (secId === 4) {
			const count = readU32(secEnd);
			if (count > 4) throw new CappWasmComputeError(`Wasm table count (${count}) exceeds limit`);
			for (let i = 0; i < count; i++) {
				if (pos >= secEnd) throw new CappWasmComputeError('Truncated Wasm table reftype');
				const rt = bytes[pos++]!;
				if (rt !== 0x70 && rt !== 0x6f) throw new CappWasmComputeError('Unsupported Wasm table reftype');
				if (pos >= secEnd) throw new CappWasmComputeError('Truncated Wasm table limits');
				const fl = bytes[pos++]!;
				if ((fl & ~0x01) !== 0) throw new CappWasmComputeError('Unsupported Wasm table flags');
				const init = readU32(secEnd);
				if ((fl & 0x01) !== 0) {
					const maxDecl = readU32(secEnd);
					if (maxDecl < init) throw new CappWasmComputeError('Wasm table max < initial');
					if (maxDecl > 65_536) throw new CappWasmComputeError('Wasm table max entries exceed ceiling');
				}
				if (init > 65_536) throw new CappWasmComputeError('Wasm table initial entries exceed ceiling');
				totalTableEntries += init;
				if (totalTableEntries > 65_536) throw new CappWasmComputeError('Cumulative Wasm table entries exceed ceiling');
			}
		} else if (secId === 5) {
			const count = readU32(secEnd);
			if (count > 1) throw new CappWasmComputeError('Multiple Wasm memories are not supported');
			for (let i = 0; i < count; i++) {
				if (pos >= secEnd) throw new CappWasmComputeError('Truncated Wasm memory limits');
				const flags = bytes[pos++]!;
				if ((flags & ~0x01) !== 0) throw new CappWasmComputeError('Unsupported Wasm memory flags');
				const initial = readU32(secEnd);
				if (initial > MAX_WASM_MEMORY_PAGES) {
					throw new CappWasmComputeError(`Wasm initial memory (${initial} pages) exceeds ${MAX_WASM_MEMORY_PAGES}-page limit`);
				}
				if ((flags & 0x01) !== 0) {
					const maxDecl = readU32(secEnd);
					if (maxDecl < initial) throw new CappWasmComputeError('Wasm memory max < initial');
				}
			}
		}
		pos = secEnd;
	}
}

interface QueuedComputeTask {
	reqId: number;
	fnName: string;
	input: Uint8Array;
	resolve: (out: Uint8Array) => void;
	reject: (err: Error) => void;
}

interface ActiveComputeTask {
	reqId: number;
	cancelled: boolean;
	cancelReason: Error | null;
	cancel: ((reason: Error) => void) | null;
}

export class CappWasmComputeRunner {
	private readonly maxWasmBytes: number;
	private readonly maxOutputBytes: number;
	private readonly maxInputBytes: number;
	private readonly maxQueueDepth: number;
	private readonly timeoutMs: number;
	private readonly requireWorker: boolean;
	private wasmBytesPromise: Promise<Uint8Array> | null = null;
	private instancePromise: Promise<CoreWasmExports> | null = null;
	private worker: CappComputeWorkerLike | null = null;
	private workerBlobUrl: string | null = null;
	private workerNeedsInit = true;
	private nextWorkerMsgId = 1;
	private nextAutoReqId = -1;
	private pendingQueue: QueuedComputeTask[] = [];
	private activeTask: ActiveComputeTask | null = null;
	private isDraining = false;
	private loaded = false;
	private terminated = false;

	constructor(
		private readonly opts: {
			loadBytes: () => Uint8Array | Promise<Uint8Array>;
			maxWasmBytes?: number;
			maxOutputBytes?: number;
			maxInputBytes?: number;
			maxQueueDepth?: number;
			timeoutMs?: number;
			requireWorker?: boolean;
			createWorker?: (scriptSource: string) => CappComputeWorkerLike;
		}
	) {
		this.maxWasmBytes = opts.maxWasmBytes ?? 4 * 1024 * 1024;
		this.maxOutputBytes = opts.maxOutputBytes ?? 1024 * 1024;
		this.maxInputBytes = opts.maxInputBytes ?? MAX_WASM_INPUT_BYTES;
		this.maxQueueDepth = opts.maxQueueDepth ?? MAX_WASM_QUEUE_DEPTH;
		this.timeoutMs = opts.timeoutMs ?? DEFAULT_WASM_TIMEOUT_MS;
		this.requireWorker = opts.requireWorker ?? false;
	}

	get isLoaded(): boolean {
		return this.loaded;
	}

	private async loadValidatedBytes(): Promise<Uint8Array> {
		if (!this.wasmBytesPromise) {
			this.wasmBytesPromise = (async () => {
				const raw = await this.opts.loadBytes();
				if (raw.byteLength < 8 || raw.byteLength > this.maxWasmBytes) {
					throw new CappWasmComputeError(`Wasm module size invalid (${raw.byteLength} bytes)`);
				}
				for (let i = 0; i < WASM_MAGIC.length; i++) {
					if (raw[i] !== WASM_MAGIC[i]) {
						throw new CappWasmComputeError('Invalid Core Wasm magic bytes (expected \\0asm)');
					}
				}
				validateWasmInitialMemory(raw);
				const copy = new Uint8Array(raw.byteLength);
				copy.set(raw);
				this.loaded = true;
				return copy;
			})();
		}
		return this.wasmBytesPromise;
	}

	private hasWorkerRuntime(): boolean {
		return Boolean(
			this.opts.createWorker ||
				(typeof Worker !== 'undefined' &&
					typeof Blob !== 'undefined' &&
					typeof URL !== 'undefined' &&
					typeof URL.createObjectURL === 'function')
		);
	}

	private acquireWorker(): CappComputeWorkerLike {
		if (this.worker) return this.worker;
		if (this.opts.createWorker) {
			this.worker = this.opts.createWorker(WASM_COMPUTE_WORKER_SCRIPT);
		} else {
			const blob = new Blob([WASM_COMPUTE_WORKER_SCRIPT], { type: 'text/javascript' });
			this.workerBlobUrl = URL.createObjectURL(blob);
			this.worker = new Worker(this.workerBlobUrl) as unknown as CappComputeWorkerLike;
		}
		this.workerNeedsInit = true;
		return this.worker;
	}

	private killActiveWorker(reason?: Error): void {
		if (this.worker) {
			try {
				this.worker.onmessage = null;
				this.worker.onerror = null;
				void this.worker.terminate();
			} catch {
				// ignore termination errors
			}
			this.worker = null;
		}
		if (this.workerBlobUrl) {
			try {
				URL.revokeObjectURL(this.workerBlobUrl);
			} catch {
				// ignore revoke errors
			}
			this.workerBlobUrl = null;
		}
		this.workerNeedsInit = true;
		if (reason && this.activeTask?.cancel) {
			const cancel = this.activeTask.cancel;
			this.activeTask.cancel = null;
			cancel(reason);
		}
	}

	cancel(reqId: number, message = 'Wasm compute cancelled'): boolean {
		const err = Object.assign(new CappWasmComputeError(message), { code: CapStatus.HOST_ERROR });
		let cancelled = false;

		for (let i = this.pendingQueue.length - 1; i >= 0; i--) {
			const queued = this.pendingQueue[i]!;
			if (queued.reqId === reqId) {
				this.pendingQueue.splice(i, 1);
				cancelled = true;
				queued.reject(err);
			}
		}

		if (this.activeTask && this.activeTask.reqId === reqId) {
			cancelled = true;
			this.killActiveWorker(err);
		}

		return cancelled;
	}

	terminate(): void {
		this.terminated = true;
		const err = Object.assign(new CappWasmComputeError('Wasm compute runner terminated'), { code: CapStatus.HOST_ERROR });
		const queued = this.pendingQueue.splice(0);
		for (const task of queued) {
			task.reject(err);
		}
		this.killActiveWorker(err);
	}

	async ensureLoaded(): Promise<CoreWasmExports> {
		if (!this.instancePromise) {
			this.instancePromise = (async () => {
				const copy = await this.loadValidatedBytes();
				const mod = await WebAssembly.compile(copy);
				const instance = await WebAssembly.instantiate(mod, {});
				const exports = instance.exports as unknown as CoreWasmExports;
				if (!(exports.memory instanceof WebAssembly.Memory)) {
					throw new CappWasmComputeError("Core Wasm module must export WebAssembly.Memory 'memory'");
				}
				return exports;
			})();
		}
		return this.instancePromise;
	}

	private async invokeInWorker(wasmBytes: Uint8Array, fnName: string, input: Uint8Array, active: ActiveComputeTask): Promise<Uint8Array> {
		if (this.terminated) {
			throw Object.assign(new CappWasmComputeError('Wasm compute runner terminated'), { code: CapStatus.HOST_ERROR });
		}
		if (active.cancelled) {
			throw active.cancelReason ?? Object.assign(new CappWasmComputeError('Wasm compute cancelled'), { code: CapStatus.HOST_ERROR });
		}
		const worker = this.acquireWorker();
		const workerMsgId = this.nextWorkerMsgId++;
		const includeWasm = this.workerNeedsInit;
		this.workerNeedsInit = false;

		return new Promise<Uint8Array>((resolve, reject) => {
			let settled = false;
			const finish = (err: Error | null, out?: Uint8Array) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				if (active.cancel === onCancel) {
					active.cancel = null;
				}
				if (worker.onmessage === onMessage) worker.onmessage = null;
				if (worker.onerror === onError) worker.onerror = null;
				if (err) reject(err);
				else resolve(out ?? new Uint8Array(0));
			};

			const onCancel = (reason: Error) => {
				active.cancelled = true;
				active.cancelReason = reason;
				finish(reason);
			};
			active.cancel = onCancel;

			const timer = setTimeout(() => {
				const timeoutErr = Object.assign(new CappWasmComputeError(`Core Wasm '${fnName}' timed out after ${this.timeoutMs}ms`), {
					code: CapStatus.HOST_ERROR
				});
				if (this.activeTask === active) {
					this.killActiveWorker(timeoutErr);
				} else {
					finish(timeoutErr);
				}
			}, this.timeoutMs);

			const onMessage = (ev: { data: CappComputeWorkerResponse }) => {
				const res = ev?.data;
				if (!res || res.id !== workerMsgId) return;
				if (res.ok && res.output !== undefined) {
					const bytes = res.output instanceof Uint8Array ? res.output : new Uint8Array(res.output);
					finish(null, new Uint8Array(bytes));
				} else {
					finish(Object.assign(new CappWasmComputeError(res.error ?? 'Wasm worker execution failed'), { code: CapStatus.HOST_ERROR }));
				}
			};

			const onError = (err: { message?: string } | Error) => {
				const msg = err && 'message' in err && err.message ? err.message : 'Wasm worker error';
				const workerErr = Object.assign(new CappWasmComputeError(msg), { code: CapStatus.HOST_ERROR });
				if (this.activeTask === active) {
					this.killActiveWorker(workerErr);
				} else {
					finish(workerErr);
				}
			};

			worker.onmessage = onMessage;
			worker.onerror = onError;

			const inputCopy = new Uint8Array(input.byteLength);
			inputCopy.set(input);
			const transfer: ArrayBuffer[] = [inputCopy.buffer];
			const msg: Record<string, unknown> = {
				id: workerMsgId,
				fnName,
				input: inputCopy.buffer,
				maxOutputBytes: this.maxOutputBytes
			};
			if (includeWasm) {
				const wasmCopy = new Uint8Array(wasmBytes.byteLength);
				wasmCopy.set(wasmBytes);
				msg.wasmBytes = wasmCopy.buffer;
				transfer.push(wasmCopy.buffer);
			}
			worker.postMessage(msg, transfer);
		});
	}

	private async executeTask(task: QueuedComputeTask, active: ActiveComputeTask): Promise<Uint8Array> {
		let rejectPreWorker: ((reason: Error) => void) | null = null;
		active.cancel = (reason: Error) => {
			active.cancelled = true;
			active.cancelReason = reason;
			rejectPreWorker?.(reason);
		};

		const racePreWorkerCancel = <T>(promise: Promise<T>): Promise<T> =>
			new Promise<T>((resolve, reject) => {
				if (active.cancelled) {
					reject(active.cancelReason ?? Object.assign(new CappWasmComputeError('Wasm compute cancelled'), { code: CapStatus.HOST_ERROR }));
					return;
				}
				rejectPreWorker = reject;
				promise.then(
					(val) => {
						if (rejectPreWorker === reject) rejectPreWorker = null;
						if (active.cancelled) {
							reject(
								active.cancelReason ??
									Object.assign(new CappWasmComputeError('Wasm compute cancelled'), { code: CapStatus.HOST_ERROR })
							);
						} else {
							resolve(val);
						}
					},
					(err) => {
						if (rejectPreWorker === reject) rejectPreWorker = null;
						reject(err);
					}
				);
			});

		if (this.terminated) {
			throw Object.assign(new CappWasmComputeError('Wasm compute runner terminated'), { code: CapStatus.HOST_ERROR });
		}
		if (this.hasWorkerRuntime()) {
			const wasmBytes = await racePreWorkerCancel(this.loadValidatedBytes());
			return this.invokeInWorker(wasmBytes, task.fnName, task.input, active);
		}
		if (this.requireWorker) {
			throw Object.assign(new CappWasmComputeError('Web Worker runtime required for Wasm compute'), {
				code: CapStatus.HOST_ERROR
			});
		}

		const exports = await racePreWorkerCancel(this.ensureLoaded());
		const fn = exports[task.fnName];
		if (typeof fn !== 'function') throw new CappWasmComputeError(`Exported Core Wasm function '${task.fnName}' not found`);
		if (typeof exports.alloc !== 'function') throw new CappWasmComputeError('Core Wasm module must export alloc(byteLength) -> ptr');

		const inLen = task.input.byteLength;
		const outCap = Math.min(this.maxOutputBytes, Math.max(64 * 1024, inLen * 2));
		const inPtr = inLen > 0 ? exports.alloc(inLen) : 0;
		const outPtr = exports.alloc(outCap);

		try {
			if (inLen > 0) new Uint8Array(exports.memory.buffer, inPtr, inLen).set(task.input);
			const written = Number((fn as (a: number, b: number, c: number, d: number) => number)(inPtr, inLen, outPtr, outCap));
			if (!Number.isInteger(written) || written < 0 || written > outCap) {
				throw new CappWasmComputeError(`Core Wasm '${task.fnName}' returned invalid byte count ${written}`);
			}
			return new Uint8Array(new Uint8Array(exports.memory.buffer, outPtr, written));
		} finally {
			if (typeof exports.dealloc === 'function') {
				if (inLen > 0) exports.dealloc(inPtr, inLen);
				exports.dealloc(outPtr, outCap);
			}
		}
	}

	private async drainQueue(): Promise<void> {
		if (this.isDraining) return;
		this.isDraining = true;
		try {
			while (this.pendingQueue.length > 0) {
				const task = this.pendingQueue.shift()!;
				if (this.terminated) {
					task.reject(Object.assign(new CappWasmComputeError('Wasm compute runner terminated'), { code: CapStatus.HOST_ERROR }));
					continue;
				}
				const active: ActiveComputeTask = {
					reqId: task.reqId,
					cancelled: false,
					cancelReason: null,
					cancel: null
				};
				this.activeTask = active;
				try {
					const out = await this.executeTask(task, active);
					task.resolve(out);
				} catch (err) {
					task.reject(err as Error);
				} finally {
					if (this.activeTask === active) {
						this.activeTask = null;
					}
				}
			}
		} finally {
			this.isDraining = false;
		}
	}

	invoke(fnName: string, input: Uint8Array, opts?: { reqId?: number }): Promise<Uint8Array> {
		if (this.terminated) {
			return Promise.reject(Object.assign(new CappWasmComputeError('Wasm compute runner terminated'), { code: CapStatus.HOST_ERROR }));
		}
		if (input.byteLength > this.maxInputBytes) {
			return Promise.reject(
				Object.assign(new CappWasmComputeError(`Wasm compute input exceeds ${this.maxInputBytes} bytes`), {
					code: CapStatus.INVALID_ARGS,
					isCappCapError: true
				})
			);
		}
		if (this.pendingQueue.length >= this.maxQueueDepth) {
			return Promise.reject(
				Object.assign(new CappWasmComputeError('Too many queued Wasm compute requests'), {
					code: CapStatus.RATE_LIMITED,
					isCappCapError: true
				})
			);
		}
		const reqId = typeof opts?.reqId === 'number' ? opts.reqId : this.nextAutoReqId--;
		return new Promise<Uint8Array>((resolve, reject) => {
			this.pendingQueue.push({ reqId, fnName, input, resolve, reject });
			void this.drainQueue();
		});
	}
}

export interface CappPurchaseReceipt {
	transactionId: string;
	provider: string;
	productId: string;
	amountMinor: number;
	currency: string;
	verified: boolean;
}

export class CappPaymentPolicyGuard {
	private readonly receipts = new Map<string, { fingerprint: string; receipt: CappPurchaseReceipt }>();
	private readonly inFlight = new Map<string, { fingerprint: string; promise: Promise<CappPurchaseReceipt> }>();

	constructor(
		private readonly opts: {
			manifest: CappManifest;
			gestures: CappGestureTokenRegistry;
			platform?: 'web' | 'desktop' | 'ios' | 'android';
			onConfirmPayment?: (req: {
				provider: string;
				productId: string;
				amountMinor: number;
				currency: string;
				kind: string;
				idempotencyKey: string;
			}) => Promise<{ approved: boolean; transactionId?: string }> | { approved: boolean; transactionId?: string };
		}
	) {}

	async handlePurchase(gestureToken: bigint, payload: Record<string, unknown>): Promise<CappPurchaseReceipt> {
		if (!this.opts.manifest.capabilities.payments) {
			throw Object.assign(new Error('payments disabled in manifest'), { code: CapStatus.PERMISSION_DENIED, isCappCapError: true });
		}
		if (!this.opts.gestures.consume(gestureToken)) {
			throw Object.assign(new Error('Valid user_gesture_token required for payment'), {
				code: CapStatus.GESTURE_REQUIRED,
				isCappCapError: true
			});
		}
		const productId = String(payload.productId ?? '');
		const amountMinor = Number(payload.amountMinor ?? 0);
		const currency = String(payload.currency ?? 'USD');
		const kind = String(payload.kind ?? 'digital_good');
		const idempotencyKey = String(payload.idempotencyKey ?? '');
		if (!productId || !Number.isInteger(amountMinor) || amountMinor <= 0 || !idempotencyKey) {
			throw Object.assign(new Error('Invalid purchase request parameters'), { code: CapStatus.INVALID_ARGS, isCappCapError: true });
		}

		const platform = this.opts.platform ?? 'web';
		const requiredProvider = platform === 'ios' ? 'apple_iap' : platform === 'android' ? 'google_play_billing' : 'mezon_web_checkout';
		const requestedProvider = typeof payload.provider === 'string' ? payload.provider : requiredProvider;
		const fingerprint = `${productId}|${amountMinor}|${currency}|${kind}|${requestedProvider}`;

		const existing = this.receipts.get(idempotencyKey);
		if (existing) {
			if (existing.fingerprint !== fingerprint) {
				throw Object.assign(new Error('Idempotency key reused with mismatched payment parameters'), {
					code: CapStatus.INVALID_ARGS,
					isCappCapError: true
				});
			}
			return existing.receipt;
		}
		const pending = this.inFlight.get(idempotencyKey);
		if (pending) {
			if (pending.fingerprint !== fingerprint) {
				throw Object.assign(new Error('Idempotency key reused concurrently with mismatched parameters'), {
					code: CapStatus.INVALID_ARGS,
					isCappCapError: true
				});
			}
			return pending.promise;
		}
		if (
			(platform === 'ios' || platform === 'android') &&
			(kind === 'digital_good' || kind === 'subscription') &&
			requestedProvider !== requiredProvider
		) {
			throw Object.assign(new Error(`Platform '${platform}' requires '${requiredProvider}' for ${kind}`), {
				code: CapStatus.PERMISSION_DENIED,
				isCappCapError: true
			});
		}
		if (!this.opts.onConfirmPayment) {
			throw Object.assign(new Error('Host payment confirmation UI is required'), { code: CapStatus.PERMISSION_DENIED, isCappCapError: true });
		}
		const confirmPromise = (async (): Promise<CappPurchaseReceipt> => {
			const confirm = await this.opts.onConfirmPayment!({
				provider: requestedProvider,
				productId,
				amountMinor,
				currency,
				kind,
				idempotencyKey
			});
			if (!confirm.approved) {
				throw Object.assign(new Error('User cancelled payment confirmation'), { code: CapStatus.PERMISSION_DENIED, isCappCapError: true });
			}
			const fallbackId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
			const receipt: CappPurchaseReceipt = {
				transactionId: confirm.transactionId ?? globalThis.crypto?.randomUUID?.() ?? fallbackId,
				provider: requestedProvider,
				productId,
				amountMinor,
				currency,
				verified: true
			};
			this.receipts.set(idempotencyKey, { fingerprint, receipt });
			return receipt;
		})();
		this.inFlight.set(idempotencyKey, { fingerprint, promise: confirmPromise });
		try {
			return await confirmPromise;
		} finally {
			if (this.inFlight.get(idempotencyKey)?.promise === confirmPromise) {
				this.inFlight.delete(idempotencyKey);
			}
		}
	}
}

// ============================================================================
// Remote Video Track Authorization & Scoped IDs
// ============================================================================

export type RemoteVideoTrackSource = 'camera' | 'screen';
export type VideoFitName = 'cover' | 'contain';
export type VideoQualityName = 'auto' | 'low' | 'medium' | 'high';

export interface RemoteVideoTrackDescriptor {
	trackId: string;
	participantScopedId: string;
	displayName: string;
	source: RemoteVideoTrackSource;
	enabled: boolean;
	muted: boolean;
	width?: number;
	height?: number;
}

export interface RemoteVideoTracksSnapshot {
	callActive: boolean;
	tracks: RemoteVideoTrackDescriptor[];
}

export interface BoundVideoTileInfo {
	nodeId: number;
	trackId: string | null;
	fit: VideoFitName;
	mirror: boolean;
	quality: VideoQualityName;
	state: 'idle' | 'bound' | 'active' | 'unavailable' | 'denied';
}

export interface RemoteVideoAttachBinding {
	nodeId: number;
	trackId: string | null;
	fit: VideoFitName;
	mirror: boolean;
	quality: VideoQualityName;
}

const SHA256_K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
	0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
	0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr(x: number, n: number): number {
	return (x >>> n) | (x << (32 - n));
}

export function sha256Bytes(input: string | Uint8Array): Uint8Array {
	const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
	const bitLen = bytes.byteLength * 8;
	const paddedLen = Math.ceil((bytes.byteLength + 9) / 64) * 64;
	const padded = new Uint8Array(paddedLen);
	padded.set(bytes);
	padded[bytes.byteLength] = 0x80;
	const dv = new DataView(padded.buffer);
	dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
	dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

	const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
	const w = new Uint32Array(64);
	for (let off = 0; off < paddedLen; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
			const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
			w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const temp1 = (hh + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
			const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (S0 + maj) >>> 0;
			hh = g;
			g = f;
			f = e;
			e = (d + temp1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) >>> 0;
		}
		h[0] = (h[0]! + a) >>> 0;
		h[1] = (h[1]! + b) >>> 0;
		h[2] = (h[2]! + c) >>> 0;
		h[3] = (h[3]! + d) >>> 0;
		h[4] = (h[4]! + e) >>> 0;
		h[5] = (h[5]! + f) >>> 0;
		h[6] = (h[6]! + g) >>> 0;
		h[7] = (h[7]! + hh) >>> 0;
	}
	const out = new Uint8Array(32);
	const outView = new DataView(out.buffer);
	for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i]!, false);
	return out;
}

export function sha256Hex(input: string | Uint8Array): string {
	return toHex(sha256Bytes(input));
}

export function deriveScopedVideoParticipantId(appId: string, channelId: string, peerKey: string): string {
	return sha256Hex(`${appId}:${channelId}:${peerKey}`).slice(0, 32);
}

export function isRemoteVideoTrackAuthorized(snapshot: RemoteVideoTracksSnapshot, trackId: string, sfuRemoteVideoEnabled: boolean): boolean {
	if (!sfuRemoteVideoEnabled || !snapshot.callActive || !trackId) {
		return false;
	}
	return snapshot.tracks.some((track) => track.enabled && !track.muted && track.trackId === trackId);
}

export function buildScopedRemoteVideoState(
	liveState: CappLiveRemoteVideoState,
	scope: { appId: string; channelId: string }
): { snapshot: RemoteVideoTracksSnapshot; tracksById: Map<string, MediaStreamTrack> } {
	const tracks: RemoteVideoTrackDescriptor[] = [];
	const tracksById = new Map<string, MediaStreamTrack>();
	const seen = new Set<string>();
	const callActive = Boolean(liveState.callActive);

	for (const entry of liveState.entries) {
		if (!entry.peerKey) continue;
		const scopedId = deriveScopedVideoParticipantId(scope.appId, scope.channelId, entry.peerKey);
		const prefix = entry.source === 'screen' ? 'screen' : 'cam';
		const trackId = `${prefix}-${scopedId}`;
		if (seen.has(trackId)) continue;
		seen.add(trackId);

		const desc: RemoteVideoTrackDescriptor = {
			trackId,
			participantScopedId: scopedId,
			displayName: entry.displayName || 'Participant',
			source: entry.source,
			enabled: Boolean(entry.enabled),
			muted: Boolean(entry.muted)
		};
		if (typeof entry.width === 'number') desc.width = entry.width;
		if (typeof entry.height === 'number') desc.height = entry.height;
		tracks.push(desc);

		if (callActive && desc.enabled && !desc.muted && entry.track) {
			tracksById.set(trackId, entry.track);
		}
	}

	return {
		snapshot: { callActive, tracks },
		tracksById
	};
}

export function areRemoteVideoSnapshotsEqual(a: RemoteVideoTracksSnapshot, b: RemoteVideoTracksSnapshot): boolean {
	if (a.callActive !== b.callActive || a.tracks.length !== b.tracks.length) return false;
	for (let i = 0; i < a.tracks.length; i++) {
		const x = a.tracks[i]!;
		const y = b.tracks[i]!;
		if (
			x.trackId !== y.trackId ||
			x.participantScopedId !== y.participantScopedId ||
			x.displayName !== y.displayName ||
			x.source !== y.source ||
			x.enabled !== y.enabled ||
			x.muted !== y.muted ||
			x.width !== y.width ||
			x.height !== y.height
		) {
			return false;
		}
	}
	return true;
}

// ============================================================================
// Private Capp Voice Room (sfu_voice_room)
// ============================================================================

export type VoiceRoomState = 'disconnected' | 'connecting' | 'connected';

export interface VoiceRoomParticipant {
	participantScopedId: string;
	displayName: string;
	micEnabled: boolean;
	cameraEnabled: boolean;
	screenEnabled: boolean;
}

export interface VoiceSessionSnapshot {
	state: VoiceRoomState;
	roomKey: string | null;
	localMicEnabled: boolean;
	localCameraEnabled: boolean;
	localScreenEnabled: boolean;
	participants: VoiceRoomParticipant[];
}

export interface VoiceRoomJoinOptions {
	roomKey: string;
	audio?: boolean;
	video?: boolean;
}

export const EMPTY_VOICE_SESSION_SNAPSHOT: VoiceSessionSnapshot = {
	state: 'disconnected',
	roomKey: null,
	localMicEnabled: false,
	localCameraEnabled: false,
	localScreenEnabled: false,
	participants: []
};

const VOICE_ROOM_KEY_RE = /^[a-zA-Z0-9._:-]{1,64}$/;

export function normalizeVoiceRoomKey(raw: string): string {
	const trimmed = typeof raw === 'string' ? raw.trim() : '';
	if (!VOICE_ROOM_KEY_RE.test(trimmed) || trimmed.includes('..')) {
		throw new Error(`Invalid private voice roomKey '${String(raw)}'`);
	}
	return trimmed;
}

export function cloneVoiceSessionSnapshot(snap: VoiceSessionSnapshot): VoiceSessionSnapshot {
	return {
		...snap,
		participants: snap.participants.map((p) => ({ ...p }))
	};
}

export function areVoiceSessionSnapshotsEqual(a: VoiceSessionSnapshot, b: VoiceSessionSnapshot): boolean {
	if (
		a.state !== b.state ||
		a.roomKey !== b.roomKey ||
		a.localMicEnabled !== b.localMicEnabled ||
		a.localCameraEnabled !== b.localCameraEnabled ||
		a.localScreenEnabled !== b.localScreenEnabled ||
		a.participants.length !== b.participants.length
	) {
		return false;
	}
	for (let i = 0; i < a.participants.length; i++) {
		const x = a.participants[i]!;
		const y = b.participants[i]!;
		if (
			x.participantScopedId !== y.participantScopedId ||
			x.displayName !== y.displayName ||
			x.micEnabled !== y.micEnabled ||
			x.cameraEnabled !== y.cameraEnabled ||
			x.screenEnabled !== y.screenEnabled
		) {
			return false;
		}
	}
	return true;
}

// ============================================================================
// Hardened CapId.NET Helper
// ============================================================================

export const MAX_NET_URL_BYTES = 4096;
export const MAX_NET_HEADER_COUNT = 32;
export const MAX_NET_HEADER_TOTAL_BYTES = 16_384;
export const MAX_NET_BODY_BYTES = 1024 * 1024;
export const MAX_NET_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_IN_FLIGHT_NET_REQS = 16;

const MAX_NET_RESP_HEADERS = 64;
const MAX_NET_RESP_HEADER_BYTES = 16_384;
const ALLOWED_NET_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
const BLOCKED_NET_HEADERS = new Set([
	'host',
	'connection',
	'content-length',
	'transfer-encoding',
	'cookie',
	'proxy-authorization',
	'proxy-connection',
	'keep-alive',
	'te',
	'trailer',
	'upgrade',
	'expect',
	'origin',
	'referer'
]);

function hasCtlChars(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		const code = s.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

export function normalizeHttpsOrigin(rawUrl: string): { origin: string; hostname: string } | null {
	const trimmed = rawUrl.trim();
	if (!trimmed || trimmed.length > MAX_NET_URL_BYTES) return null;
	try {
		const u = new URL(trimmed);
		if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || !u.hostname) {
			return null;
		}
		return { origin: u.origin, hostname: u.hostname };
	} catch {
		return null;
	}
}

function parseIpv4Octets(hostname: string): [number, number, number, number] | null {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
	if (!m) return null;
	const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
	if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
	return [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
}

function isBlockedIpv4Octets(a: number, b: number, c: number, _d: number): boolean {
	if (a === 0 || a === 10 || a === 127) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 192 && b === 0 && c === 0) return true;
	if (a >= 224) return true;
	return false;
}

function parseIpv6Words(hostname: string): number[] | null {
	if (!hostname.includes(':')) return null;
	const dbl = hostname.indexOf('::');
	if (dbl !== -1 && hostname.indexOf('::', dbl + 2) !== -1) return null;

	const parseHalf = (part: string): number[] | null => {
		if (!part) return [];
		const segs = part.split(':');
		const out: number[] = [];
		for (let i = 0; i < segs.length; i++) {
			const seg = segs[i]!;
			if (seg.includes('.')) {
				if (i !== segs.length - 1) return null;
				const oct = parseIpv4Octets(seg);
				if (!oct) return null;
				out.push(((oct[0] << 8) | oct[1]) >>> 0, ((oct[2] << 8) | oct[3]) >>> 0);
			} else {
				if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
				out.push(Number.parseInt(seg, 16));
			}
		}
		return out;
	};

	if (dbl === -1) {
		const words = parseHalf(hostname);
		return words && words.length === 8 ? words : null;
	}
	const left = parseHalf(hostname.slice(0, dbl));
	const right = parseHalf(hostname.slice(dbl + 2));
	if (!left || !right || left.length + right.length >= 8) return null;
	const zeros = new Array<number>(8 - left.length - right.length).fill(0);
	return [...left, ...zeros, ...right];
}

export function isBlockedIpLiteral(rawHostname: string): boolean {
	let h = rawHostname.trim().toLowerCase();
	if (!h) return true;
	if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
	const zoneIdx = h.indexOf('%');
	if (zoneIdx !== -1) h = h.slice(0, zoneIdx);
	if (h.endsWith('.')) h = h.slice(0, -1);
	if (!h) return true;

	if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) {
		return true;
	}

	const ipv4 = parseIpv4Octets(h);
	if (ipv4) {
		return isBlockedIpv4Octets(ipv4[0], ipv4[1], ipv4[2], ipv4[3]);
	}

	const words = parseIpv6Words(h);
	if (words) {
		const allZeroExceptLast = words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0;
		if (allZeroExceptLast && (words[6] === 0 || words[6] !== undefined)) {
			if (words[6] === 0 && (words[7] === 0 || words[7] === 1)) return true;
			if (allZeroExceptLast && words[6] !== 0) {
				return isBlockedIpv4Octets((words[6]! >> 8) & 0xff, words[6]! & 0xff, (words[7]! >> 8) & 0xff, words[7]! & 0xff);
			}
		}
		if ((words[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
		if ((words[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
		if ((words[0]! & 0xff00) === 0xff00) return true; // ff00::/8 multicast
		const isV4Mapped = words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0xffff;
		if (isV4Mapped) {
			return isBlockedIpv4Octets((words[6]! >> 8) & 0xff, words[6]! & 0xff, (words[7]! >> 8) & 0xff, words[7]! & 0xff);
		}
	}

	return false;
}

function collectSafeResponseHeaders(rawHeaders: unknown): Record<string, string> {
	const out: Record<string, string> = {};
	if (!rawHeaders || typeof rawHeaders !== 'object') return out;
	let count = 0;
	let totalBytes = 0;

	const addEntry = (rawKey: string, rawVal: string) => {
		const k = rawKey.toLowerCase();
		if (k === 'set-cookie' || k === 'set-cookie2') return;
		if (count >= MAX_NET_RESP_HEADERS || totalBytes + k.length + rawVal.length > MAX_NET_RESP_HEADER_BYTES) return;
		totalBytes += k.length + rawVal.length;
		count += 1;
		out[k] = rawVal;
	};

	const maybeHeaders = rawHeaders as { forEach?: (cb: (val: string, key: string) => void) => void };
	if (typeof maybeHeaders.forEach === 'function') {
		maybeHeaders.forEach((val, key) => addEntry(String(key), String(val)));
	} else {
		for (const [key, val] of Object.entries(rawHeaders as Record<string, unknown>)) {
			if (typeof val === 'string') addEntry(key, val);
		}
	}
	return out;
}

function capError(message: string, code: number): Error & { code: number; isCappCapError: true } {
	return Object.assign(new Error(message), { code, isCappCapError: true as const });
}

export async function executeCappNetFetch(
	payload: Record<string, unknown>,
	opts: { allowlist: string[]; signal?: AbortSignal; fetchImpl?: typeof fetch }
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
	const rawUrl = typeof payload.url === 'string' ? payload.url : '';
	if (!rawUrl || rawUrl.length > MAX_NET_URL_BYTES || hasCtlChars(rawUrl)) {
		throw capError('Invalid or oversized request URL', CapStatus.INVALID_ARGS);
	}
	const parsed = normalizeHttpsOrigin(rawUrl);
	if (!parsed) {
		throw capError('Only credential-free HTTPS URLs are allowed', CapStatus.INVALID_ARGS);
	}
	if (isBlockedIpLiteral(parsed.hostname)) {
		throw capError('Blocked by network SSRF policy', CapStatus.SSRF_BLOCKED);
	}
	const allowedOrigins = new Set<string>();
	for (const entry of opts.allowlist) {
		const normalized = normalizeHttpsOrigin(entry);
		if (normalized) allowedOrigins.add(normalized.origin);
	}
	if (!allowedOrigins.has(parsed.origin)) {
		throw capError('Origin not in network_allowlist', CapStatus.PERMISSION_DENIED);
	}

	const rawInit = payload.init;
	if (rawInit !== undefined && (typeof rawInit !== 'object' || rawInit === null || Array.isArray(rawInit))) {
		throw capError('Invalid request init object', CapStatus.INVALID_ARGS);
	}
	const init = (rawInit as Record<string, unknown> | undefined) ?? {};
	const method = typeof init.method === 'string' ? init.method.toUpperCase() : 'GET';
	if (!ALLOWED_NET_METHODS.has(method)) {
		throw capError('Unsupported HTTP method', CapStatus.INVALID_ARGS);
	}

	const safeHeaders: Record<string, string> = {};
	if (init.headers !== undefined) {
		if (typeof init.headers !== 'object' || init.headers === null || Array.isArray(init.headers)) {
			throw capError('Request headers must be an object', CapStatus.INVALID_ARGS);
		}
		let headerBytes = 0;
		let headerCount = 0;
		for (const [k, v] of Object.entries(init.headers as Record<string, unknown>)) {
			if (typeof v !== 'string') continue;
			if (headerCount >= MAX_NET_HEADER_COUNT) {
				throw capError('Too many request headers', CapStatus.INVALID_ARGS);
			}
			const kLow = k.toLowerCase();
			if (BLOCKED_NET_HEADERS.has(kLow)) continue;
			if (!k || k.includes(':') || hasCtlChars(k) || hasCtlChars(v)) continue;
			headerBytes += new TextEncoder().encode(k).byteLength + new TextEncoder().encode(v).byteLength;
			if (headerBytes > MAX_NET_HEADER_TOTAL_BYTES) {
				throw capError('Request headers exceed 16 KiB limit', CapStatus.INVALID_ARGS);
			}
			headerCount += 1;
			safeHeaders[k] = v;
		}
	}

	let body: string | undefined;
	if (init.body !== undefined && init.body !== null) {
		if (typeof init.body !== 'string') {
			throw capError('Request body must be a string', CapStatus.INVALID_ARGS);
		}
		if (new TextEncoder().encode(init.body).byteLength > MAX_NET_BODY_BYTES) {
			throw capError('Request body exceeds 1 MiB limit', CapStatus.INVALID_ARGS);
		}
		if (method !== 'GET' && method !== 'HEAD') {
			body = init.body;
		}
	}

	const rawTimeout = typeof init.timeoutMs === 'number' && Number.isFinite(init.timeoutMs) ? init.timeoutMs : 15_000;
	const timeoutMs = Math.min(30_000, Math.max(100, Math.floor(rawTimeout)));

	if (opts.signal?.aborted) {
		throw capError('Network request cancelled', CapStatus.HOST_ERROR);
	}

	const timeoutController = new AbortController();
	let timedOut = false;
	const timeoutId = setTimeout(() => {
		timedOut = true;
		timeoutController.abort();
	}, timeoutMs);
	const onExternalAbort = () => {
		timeoutController.abort();
	};
	opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

	try {
		const fetchFn = opts.fetchImpl ?? fetch;
		const resp = await fetchFn(rawUrl, {
			method,
			headers: safeHeaders,
			body,
			credentials: 'omit',
			redirect: 'manual',
			signal: timeoutController.signal
		});

		if (resp.type === 'opaqueredirect' || (resp.status >= 300 && resp.status < 400)) {
			throw capError('HTTP redirects are blocked by Capp network policy', CapStatus.SSRF_BLOCKED);
		}

		const contentLenRaw = typeof resp.headers?.get === 'function' ? resp.headers.get('content-length') : null;
		if (contentLenRaw) {
			const parsedLen = Number(contentLenRaw);
			if (Number.isFinite(parsedLen) && parsedLen > MAX_NET_RESPONSE_BYTES) {
				throw capError('Response body exceeds 2 MiB limit', CapStatus.QUOTA_EXCEEDED);
			}
		}

		const respHeaders = collectSafeResponseHeaders(resp.headers);
		let respBody = '';
		const reader =
			resp.body && typeof (resp.body as ReadableStream<Uint8Array>).getReader === 'function'
				? (resp.body as ReadableStream<Uint8Array>).getReader()
				: null;

		if (reader) {
			const chunks: Uint8Array[] = [];
			let totalBytes = 0;
			let doneReading = false;
			while (!doneReading) {
				const { done, value } = await reader.read();
				if (done) {
					doneReading = true;
					continue;
				}
				if (value) {
					totalBytes += value.byteLength;
					if (totalBytes > MAX_NET_RESPONSE_BYTES) {
						await reader.cancel().catch(() => undefined);
						throw capError('Response body exceeds 2 MiB limit', CapStatus.QUOTA_EXCEEDED);
					}
					chunks.push(value);
				}
			}
			const combined = new Uint8Array(totalBytes);
			let offset = 0;
			for (const chunk of chunks) {
				combined.set(chunk, offset);
				offset += chunk.byteLength;
			}
			respBody = new TextDecoder().decode(combined);
		} else {
			respBody = await resp.text();
			if (new TextEncoder().encode(respBody).byteLength > MAX_NET_RESPONSE_BYTES) {
				throw capError('Response body exceeds 2 MiB limit', CapStatus.QUOTA_EXCEEDED);
			}
		}

		return {
			status: resp.status,
			headers: respHeaders,
			body: respBody
		};
	} catch (err: unknown) {
		if (timedOut) {
			throw capError('Network request timed out', CapStatus.HOST_ERROR);
		}
		if (opts.signal?.aborted) {
			throw capError('Network request cancelled', CapStatus.HOST_ERROR);
		}
		if (typeof err === 'object' && err !== null && 'isCappCapError' in err && (err as { isCappCapError?: boolean }).isCappCapError) {
			throw err;
		}
		throw capError('Network request failed', CapStatus.HOST_ERROR);
	} finally {
		clearTimeout(timeoutId);
		opts.signal?.removeEventListener('abort', onExternalAbort);
	}
}

export interface HostSessionUser {
	id: string;
	username: string;
	displayName: string;
	avatarUrl?: string;
}

export interface HostSessionAssertion {
	webAppData: string;
	queryId: string;
	authDate: number;
	expiresAtMs: number;
	user: HostSessionUser;
}

function decodeFormComponent(raw: string): string {
	try {
		return decodeURIComponent(raw.replace(/\+/g, ' '));
	} catch {
		return raw;
	}
}

export function parseMezonWebAppDataAssertion(
	webAppData: string,
	fallbackUser?: { id?: string; username?: string; displayName?: string; avatarUrl?: string },
	ttlMs = 240_000,
	nowMs = Date.now()
): HostSessionAssertion {
	if (typeof webAppData !== 'string' || !webAppData.trim()) {
		throw new Error('webAppData must be a non-empty string');
	}
	let queryId = '';
	let authDate = 0;
	let parsedUser: Partial<HostSessionUser> = {};

	for (const rawPart of webAppData.split('&')) {
		if (!rawPart) continue;
		const eqIdx = rawPart.indexOf('=');
		const key = decodeFormComponent(eqIdx >= 0 ? rawPart.slice(0, eqIdx) : rawPart);
		const val = decodeFormComponent(eqIdx >= 0 ? rawPart.slice(eqIdx + 1) : '');
		if (key === 'query_id') {
			queryId = val;
		} else if (key === 'auth_date') {
			const parsed = Number.parseInt(val, 10);
			authDate = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
		} else if (key === 'user') {
			try {
				const safeUserJson = val.replace(/("id"\s*:\s*)(-?\d{16,})(?=[,\s}])/g, '$1"$2"');
				const obj = JSON.parse(safeUserJson) as Record<string, unknown>;
				if (obj && typeof obj === 'object') {
					const id = typeof obj.id === 'number' || typeof obj.id === 'string' ? String(obj.id) : '';
					const username = typeof obj.username === 'string' ? obj.username : '';
					const displayName =
						typeof obj.display_name === 'string' ? obj.display_name : typeof obj.displayName === 'string' ? obj.displayName : '';
					const avatarUrl = typeof obj.avatar_url === 'string' ? obj.avatar_url : typeof obj.avatarUrl === 'string' ? obj.avatarUrl : '';
					parsedUser = {
						id,
						username,
						displayName,
						...(avatarUrl ? { avatarUrl } : {})
					};
				}
			} catch {
				// Ignore malformed user JSON; backend HMAC check validates integrity.
			}
		}
	}

	const fallbackId = typeof fallbackUser?.id === 'string' ? fallbackUser.id.trim() : '';
	const id = fallbackId || parsedUser.id || '';
	const username = parsedUser.username || fallbackUser?.username || '';
	const displayName = parsedUser.displayName || fallbackUser?.displayName || username || id || 'Mezon User';
	const avatarUrl = parsedUser.avatarUrl || fallbackUser?.avatarUrl;
	const expiresAtMs = authDate > 0 ? authDate * 1000 + ttlMs : nowMs + ttlMs;

	return {
		webAppData,
		queryId,
		authDate,
		expiresAtMs,
		user: {
			id,
			username,
			displayName,
			...(avatarUrl ? { avatarUrl } : {})
		}
	};
}

export type ResolvedCappDeepLink = { kind: 'internal'; url: string } | { kind: 'external'; url: string };

const BLOCKED_DEEP_LINK_PREFIXES: ReadonlyArray<ReadonlyArray<string>> = [
	['developers', 'app', 'install'],
	['developers', 'bot', 'install'],
	['developers', 'capp', 'install'],
	['developer', 'app', 'install'],
	['developer', 'bot', 'install'],
	['developer', 'capp', 'install'],
	['bot', 'install'],
	['app', 'install'],
	['capp', 'install']
];

const INTERNAL_CHAT_PATH_RE =
	/^\/(?:invite\/[\w-]+|chat\/direct\/(?:friends|message\/\d+\/\d+)|chat\/clans\/\d+(?:\/channels\/\d+(?:\/(?:threads|canvas)\/\d+)?)?)$/;
const CHANNEL_SHORTHAND_PATH_RE = /^\/channels?\/(\d+)\/(\d+)$/i;
const DOT_SEGMENT_PATH_RE = /\/\.(\/|\.|$)/;
const MAX_DEEP_LINK_REDIRECT_DEPTH = 6;

function hasPathPrefix(segments: ReadonlyArray<string>, prefix: ReadonlyArray<string>): boolean {
	if (segments.length < prefix.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (segments[i] !== prefix[i]) return false;
	}
	return true;
}

function decodeDeepLinkOnce(raw: string, plusAsSpace: boolean): string {
	try {
		return decodeURIComponent(plusAsSpace ? raw.replace(/\+/g, ' ') : raw);
	} catch {
		return raw;
	}
}

function normalizeDeepLinkSegments(rawPath: string): string[] | null {
	if (/%2f|%5c|%00/i.test(rawPath)) return null;
	const segments: string[] = [];
	for (const rawSeg of rawPath.split('/')) {
		if (!rawSeg) continue;
		let decoded: string;
		try {
			decoded = decodeURIComponent(rawSeg);
		} catch {
			return null;
		}
		if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) return null;
		if (decoded === '.') continue;
		if (decoded === '..') {
			segments.pop();
			continue;
		}
		segments.push(decoded.toLowerCase());
	}
	return segments;
}

function isBlockedInstallOrLogout(segments: ReadonlyArray<string>, checkLogout: boolean): boolean {
	if (BLOCKED_DEEP_LINK_PREFIXES.some((prefix) => hasPathPrefix(segments, prefix))) {
		return true;
	}
	return checkLogout && segments[0] === 'logout';
}

function isMezonHostName(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/\.$/, '');
	return host === 'mezon.ai' || host.endsWith('.mezon.ai');
}

function pathSegmentsLoose(rawPath: string): string[] {
	let cur = rawPath;
	for (let i = 0; i < 4; i++) {
		const next = decodeDeepLinkOnce(cur, false);
		if (next === cur) break;
		cur = next;
	}
	const noFrag = cur.split('#')[0] ?? cur;
	const noQuery = noFrag.split('?')[0] ?? noFrag;
	const segments: string[] = [];
	for (const seg of noQuery.split(/[/\\]/)) {
		if (!seg || seg === '.') continue;
		if (seg === '..') {
			segments.pop();
			continue;
		}
		segments.push(seg.toLowerCase());
	}
	return segments;
}

function candidateTargetsBlockedRoute(raw: string, checkLogout: boolean, depth: number): boolean {
	if (depth >= MAX_DEEP_LINK_REDIRECT_DEPTH) return false;
	const trimmed = raw.trim();
	if (!trimmed) return false;
	const hashIdx = trimmed.indexOf('#');
	const withoutFrag = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
	const frag = hashIdx >= 0 ? trimmed.slice(hashIdx + 1) : '';
	const qIdx = withoutFrag.indexOf('?');
	const basePart = qIdx >= 0 ? withoutFrag.slice(0, qIdx) : withoutFrag;
	const query = qIdx >= 0 ? withoutFrag.slice(qIdx + 1) : '';
	const baseLower = basePart.toLowerCase();

	let pathToCheck = basePart;
	let candidateCheckLogout = checkLogout;
	if (baseLower.startsWith('https://') || baseLower.startsWith('http://') || basePart.startsWith('//')) {
		const afterSlashes = baseLower.startsWith('https://')
			? basePart.slice('https://'.length)
			: baseLower.startsWith('http://')
				? basePart.slice('http://'.length)
				: basePart.slice(2);
		const slashIdx = afterSlashes.indexOf('/');
		const hostPart = (slashIdx >= 0 ? afterSlashes.slice(0, slashIdx) : afterSlashes).split(':')[0] ?? '';
		pathToCheck = slashIdx >= 0 ? afterSlashes.slice(slashIdx + 1) : '';
		candidateCheckLogout = checkLogout || isMezonHostName(hostPart);
	} else if (baseLower.startsWith('mezon://') || baseLower.startsWith('mezon.ai://') || baseLower.startsWith('mezonapp://')) {
		const schemeLen = baseLower.startsWith('mezon://')
			? 'mezon://'.length
			: baseLower.startsWith('mezon.ai://')
				? 'mezon.ai://'.length
				: 'mezonapp://'.length;
		pathToCheck = basePart.slice(schemeLen);
		candidateCheckLogout = true;
	}

	const segs = pathSegmentsLoose(pathToCheck);
	if (isBlockedInstallOrLogout(segs, candidateCheckLogout)) {
		return true;
	}
	if (segs.length > 1 && (segs[0] === 'mezon' || segs[0] === 'localhost' || segs[0]!.includes('.') || segs[0]!.includes(':'))) {
		if (isBlockedInstallOrLogout(segs.slice(1), candidateCheckLogout)) {
			return true;
		}
	}
	if (queryOrFragmentTargetsBlockedRoute(query, frag, candidateCheckLogout, depth)) {
		return true;
	}
	const decoded = decodeDeepLinkOnce(trimmed, false);
	return decoded !== trimmed && candidateTargetsBlockedRoute(decoded, checkLogout, depth + 1);
}

function queryOrFragmentTargetsBlockedRoute(query: string, fragment: string, checkLogout: boolean, depth: number): boolean {
	if (depth >= MAX_DEEP_LINK_REDIRECT_DEPTH) return false;
	if (query) {
		const q = query.startsWith('?') ? query.slice(1) : query;
		const qLower = q.toLowerCase();
		const needle = 'redirect=';
		let fromIdx = 0;
		while (fromIdx < qLower.length) {
			const pos = qLower.indexOf(needle, fromIdx);
			if (pos < 0) break;
			if (pos === 0 || q[pos - 1] === '&' || q[pos - 1] === ';') {
				if (candidateTargetsBlockedRoute(q.slice(pos + needle.length), checkLogout, depth + 1)) {
					return true;
				}
			}
			fromIdx = pos + needle.length;
		}
		for (const part of q.split(/[&;]/)) {
			if (!part) continue;
			const eqIdx = part.indexOf('=');
			const rawVal = eqIdx >= 0 ? part.slice(eqIdx + 1) : part;
			const decoded = decodeDeepLinkOnce(rawVal, true);
			if (decoded && candidateTargetsBlockedRoute(decoded, checkLogout, depth + 1)) {
				return true;
			}
		}
	}
	if (fragment) {
		const f = fragment.startsWith('#') ? fragment.slice(1) : fragment;
		const decoded = decodeDeepLinkOnce(f, false);
		if (candidateTargetsBlockedRoute(f, checkLogout, depth + 1)) return true;
		if (decoded !== f && candidateTargetsBlockedRoute(decoded, checkLogout, depth + 1)) return true;
	}
	return false;
}

export function resolveCappDeepLink(rawTarget: string, currentOrigin?: string): ResolvedCappDeepLink | null {
	const target = rawTarget.trim();
	if (!target || target.length > 2048) return null;
	for (let i = 0; i < target.length; i++) {
		const code = target.charCodeAt(i);
		if (code <= 0x20 || code === 0x7f || code === 0x5c) return null;
	}

	const ownOrigin = currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);

	if (target.startsWith('https://')) {
		let parsed: URL;
		try {
			parsed = new URL(target);
		} catch {
			return null;
		}
		if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
			return null;
		}
		const normalized = normalizeDeepLinkSegments(parsed.pathname);
		if (!normalized) return null;
		const isOwnOrigin = Boolean(ownOrigin && parsed.origin === ownOrigin);
		const isMezonHost = isMezonHostName(parsed.hostname);
		const checkLogout = isOwnOrigin || isMezonHost;
		if (isBlockedInstallOrLogout(normalized, checkLogout)) {
			return null;
		}
		if (queryOrFragmentTargetsBlockedRoute(parsed.search, parsed.hash, checkLogout, 0)) {
			return null;
		}
		if (isOwnOrigin) {
			if (!INTERNAL_CHAT_PATH_RE.test(parsed.pathname)) {
				return null;
			}
			return { kind: 'internal', url: `${parsed.pathname}${parsed.search}${parsed.hash}` };
		}
		if (isBlockedIpLiteral(parsed.hostname)) {
			return null;
		}
		return { kind: 'external', url: parsed.toString() };
	}

	if (target.startsWith('mezon://') || target.startsWith('mezon.ai://')) {
		const rest = target.startsWith('mezon://') ? target.slice('mezon://'.length) : target.slice('mezon.ai://'.length);
		if (!rest || rest.includes('@')) return null;
		const trimmed = rest.replace(/^\/+/, '');
		if (!trimmed) return null;
		const qIdx = trimmed.search(/[?#]/);
		const rawPath = qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed;
		if (/%2f|%5c|%00/i.test(rawPath) || DOT_SEGMENT_PATH_RE.test(`/${rawPath}`)) return null;
		let parsed: URL;
		try {
			parsed = new URL(`https://mezon.internal/${trimmed}`);
		} catch {
			return null;
		}
		const normalized = normalizeDeepLinkSegments(parsed.pathname);
		if (!normalized || isBlockedInstallOrLogout(normalized, true)) {
			return null;
		}
		if (queryOrFragmentTargetsBlockedRoute(parsed.search, parsed.hash, true, 0)) {
			return null;
		}
		const channelMatch = CHANNEL_SHORTHAND_PATH_RE.exec(parsed.pathname);
		if (channelMatch) {
			return { kind: 'internal', url: `/chat/clans/${channelMatch[1]}/channels/${channelMatch[2]}${parsed.search}${parsed.hash}` };
		}
		if (INTERNAL_CHAT_PATH_RE.test(parsed.pathname)) {
			return { kind: 'internal', url: `${parsed.pathname}${parsed.search}${parsed.hash}` };
		}
		return null;
	}

	return null;
}

export function isSafeDeepLinkTarget(target: string, currentOrigin?: string): boolean {
	return resolveCappDeepLink(target, currentOrigin) !== null;
}
