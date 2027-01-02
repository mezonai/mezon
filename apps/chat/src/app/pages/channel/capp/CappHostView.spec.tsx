/** @jest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { clearCappRemoteVideoState, publishCappRemoteVideoState } from '@mezon/utils';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type * as NodeUtilModule from 'node:util';
import { Worker as NodeWorker } from 'node:worker_threads';
import zlib from 'node:zlib';
import type * as ReactModule from 'react';
import type { CappHostView as CappHostViewComponent } from './CappHostView';
import type {
	CapId as CapIdMap,
	CapStatus as CapStatusMap,
	ControlMsgType as ControlMsgTypeMap,
	ThemeTokenSet as ThemeTokenSetMap
} from './cappProtocol';
import type { CappShadowRenderer as CappShadowRendererClass } from './cappShadowRenderer';

let mockTheme = 'light';
let mockUserId = 'user-1';
let mockGenerateAppUserHash = jest.fn((..._args: unknown[]) => ({ type: 'channelApp/generateAppUserHash' }));
const mockGenerateMeetToken = jest.fn((..._args: unknown[]) => ({ type: 'meet/generateMeetToken' }));
let mockDispatchImpl = jest.fn((..._args: unknown[]): { unwrap: () => Promise<Record<string, unknown>> } => ({
	unwrap: async () => ({ web_app_data: '' })
}));
const mockStateListeners = new Set<() => void>();
const notifyStateListeners = () => {
	mockStateListeners.forEach((fn) => fn());
};
const setMockTheme = (next: string) => {
	mockTheme = next;
	notifyStateListeners();
};
const setMockUserId = (next: string) => {
	mockUserId = next;
	notifyStateListeners();
};

let CappHostView: typeof CappHostViewComponent;
let MZA_MAGIC: number;
let MZA_TRAILER_MAGIC: number;
let CONTROL_MAGIC: number;
let ControlMsgType: typeof ControlMsgTypeMap;
let CapId: typeof CapIdMap;
let CapStatus: typeof CapStatusMap;
let ThemeTokenSet: typeof ThemeTokenSetMap;
let clearInMemoryCappKvForTests: () => void;

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: (...args: unknown[]) => mockGenerateAppUserHash(...args) },
		generateMeetToken: (...args: unknown[]) => mockGenerateMeetToken(...args),
		selectAllAccount: () => (mockUserId ? { user: { id: mockUserId, username: 'alice', display_name: 'Alice' } } : undefined),
		selectCurrentUserId: () => mockUserId,
		selectSession: () => (mockUserId ? { user_id: mockUserId } : null),
		selectTheme: () => mockTheme,
		useAppDispatch: () => mockDispatchImpl
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Loading: () => <div data-testid="loading" /> }), { virtual: true });
const mockEnChannelVoice = JSON.parse(
	fs.readFileSync(path.resolve(__dirname, '../../../../../../../libs/translations/src/languages/en/channelVoice.json'), 'utf8')
) as Record<string, unknown>;
jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, vars?: Record<string, string | number>) => {
			const raw = key.split('.').reduce<unknown>((acc, part) => {
				if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
					return (acc as Record<string, unknown>)[part];
				}
				return undefined;
			}, mockEnChannelVoice);
			if (typeof raw !== 'string') return key;
			if (!vars) return raw;
			return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), raw);
		}
	})
}));
let clearCappVersionCodeStoreForTests: () => void;
let sha256Hex: (input: string | Uint8Array) => string;

interface TestEd25519Key {
	privateKey: crypto.KeyObject;
	publicKeyHex: string;
	keyIdBytes: Buffer;
}

function generateEphemeralTestEd25519Key(): TestEd25519Key {
	const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
	const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
	const rawPub = spkiDer.subarray(spkiDer.byteLength - 32);
	return {
		privateKey,
		publicKeyHex: Buffer.from(rawPub).toString('hex'),
		keyIdBytes: crypto.createHash('sha256').update(rawPub).digest().subarray(0, 16)
	};
}

const TEST_DEV_KEY = generateEphemeralTestEd25519Key();
const TEST_REG_KEY = generateEphemeralTestEd25519Key();
let CappShadowRenderer: typeof CappShadowRendererClass;
let NodeKind: { COLUMN: number; TEXT: number; INPUT: number; VIDEO_TILE: number };
let Opcode: { CREATE_NODE: number; PATCH_PROPS: number; REORDER_CHILDREN: number };
let PropId: { TRACK_ID: number };
let TypeTag: { STRING_REF: number };
let COMMIT_MAGIC: number;
let PROTOCOL_VERSION: number;
let deriveScopedVideoParticipantId: (appId: string, channelId: string, peerKey: string) => string;

function encodeCapCancel(reqId: number): Uint8Array {
	const buf = new Uint8Array(9);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.CAP_CANCEL);
	view.setUint32(5, reqId, true);
	return buf;
}

function isCapMsgPayload(msg: { type: string; payload: unknown }): msg is { type: string; payload: Uint8Array } {
	return (
		msg.type === 'mezon:capp:host-msg' &&
		msg.payload instanceof Uint8Array &&
		msg.payload.byteLength >= 15 &&
		(msg.payload[4] === ControlMsgType.CAP_RESULT || msg.payload[4] === ControlMsgType.CAP_STREAM_CHUNK)
	);
}

function decodeHostControlMessage(bytes: Uint8Array): { type: number; reqId: number; status?: number; seq?: number; payload: unknown } {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const type = view.getUint8(4);
	const reqId = view.getUint32(5, true);
	if (type === ControlMsgType.CAP_STREAM_CHUNK) {
		const seq = view.getUint32(9, true);
		const len = view.getUint32(14, true);
		const raw = new TextDecoder().decode(bytes.subarray(18, 18 + len));
		return { type, reqId, seq, payload: JSON.parse(raw) };
	}
	const status = view.getUint16(9, true);
	const len = view.getUint32(11, true);
	const raw = new TextDecoder().decode(bytes.subarray(15, 15 + len));
	return { type, reqId, status, payload: JSON.parse(raw) };
}

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/capp-kv-storage'),
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/capp-remote-video')
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => {
	const ReactActual = jest.requireActual<typeof ReactModule>('react');
	return {
		useSelector: (selector: (s: unknown) => unknown) => {
			const [, setTick] = ReactActual.useState(0);
			ReactActual.useEffect(() => {
				const cb = () => setTick((n) => n + 1);
				mockStateListeners.add(cb);
				return () => {
					mockStateListeners.delete(cb);
				};
			}, []);
			return selector({});
		}
	};
});

const TEST_MINIMAL_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

function makeTestMza(
	entrySource: string,
	codec = 0,
	extraCaps: Record<string, unknown> = {},
	extraManifest: Record<string, unknown> = {}
): Uint8Array {
	const enc = new TextEncoder();
	const uiMode = extraManifest.ui_mode === 'webview' ? 'webview' : 'retained';
	const entryRelPath = typeof extraManifest.entry === 'string' ? extraManifest.entry : uiMode === 'webview' ? 'dist/index.html' : 'dist/app.wasm';
	const manifest = enc.encode(
		JSON.stringify({
			id: 'ai.mezon.test-host',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: '2.4.0',
			ui_mode: uiMode,
			entry: entryRelPath,
			requested_tier: 'standard',
			...extraManifest,
			capabilities: {
				kv_local_quota_mb: 1,
				auth_audiences: [],
				network_allowlist: [],
				image_proxy_allowlist: [],
				chat_card_post: false,
				sfu_audio_meter: false,
				sfu_remote_video: false,
				payments: false,
				...extraCaps
			}
		})
	);
	const entryPath = enc.encode(entryRelPath);
	const rawEntryBytes = uiMode === 'retained' && entryRelPath.toLowerCase().endsWith('.wasm') ? TEST_MINIMAL_WASM : enc.encode(entrySource);
	const chunkBytes =
		codec === 1
			? new Uint8Array((zlib as unknown as { zstdCompressSync: (input: Uint8Array) => Uint8Array }).zstdCompressSync(rawEntryBytes))
			: rawEntryBytes;
	const tocOffset = 24 + 4 + manifest.byteLength;
	const tocSize = 4 + 2 + entryPath.byteLength + 49;
	const chunksStart = tocOffset + tocSize;
	const total = chunksStart + chunkBytes.byteLength + 196;
	const buf = new Uint8Array(total);
	const view = new DataView(buf.buffer);
	view.setUint32(0, MZA_MAGIC, true);
	view.setUint16(4, 1, true);
	view.setBigUint64(8, 24n, true);
	view.setBigUint64(16, BigInt(tocOffset), true);
	view.setUint32(24, manifest.byteLength, true);
	buf.set(manifest, 28);
	let pos = tocOffset;
	view.setUint32(pos, 1, true);
	pos += 4;
	view.setUint16(pos, entryPath.byteLength, true);
	pos += 2;
	buf.set(entryPath, pos);
	pos += entryPath.byteLength;
	view.setBigUint64(pos, BigInt(chunksStart), true);
	pos += 8;
	view.setUint32(pos, chunkBytes.byteLength, true);
	pos += 4;
	view.setUint32(pos, rawEntryBytes.byteLength, true);
	pos += 4;
	buf[pos++] = codec;
	buf.set(new Uint8Array(crypto.createHash('sha256').update(rawEntryBytes).digest()), pos);
	buf.set(chunkBytes, chunksStart);
	const trailerOffset = total - 196;
	view.setUint32(trailerOffset, MZA_TRAILER_MAGIC, true);
	const signedDigest = crypto.createHash('sha256').update(buf.subarray(0, chunksStart)).digest();
	buf.set(TEST_DEV_KEY.keyIdBytes, trailerOffset + 4);
	buf.set(crypto.sign(null, signedDigest, TEST_DEV_KEY.privateKey), trailerOffset + 20);
	buf.set(TEST_REG_KEY.keyIdBytes, trailerOffset + 84);
	buf.set(crypto.sign(null, signedDigest, TEST_REG_KEY.privateKey), trailerOffset + 100);
	buf.set(signedDigest, trailerOffset + 164);
	return buf;
}

function encodeCapCall(reqId: number, capId: number, methodId: number, payload: unknown, gestureToken = 0n): Uint8Array {
	const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
	const buf = new Uint8Array(25 + payloadBytes.byteLength);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.CAP_CALL);
	view.setUint32(5, reqId, true);
	view.setUint16(9, capId, true);
	view.setUint16(11, methodId, true);
	view.setBigUint64(13, gestureToken, true);
	view.setUint32(21, payloadBytes.byteLength, true);
	buf.set(payloadBytes, 25);
	return buf;
}

function decodeCapResult(bytes: Uint8Array): { reqId: number; status: number; payload: unknown } {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const reqId = view.getUint32(5, true);
	const status = view.getUint16(9, true);
	const len = view.getUint32(11, true);
	const raw = new TextDecoder().decode(bytes.subarray(15, 15 + len));
	return { reqId, status, payload: JSON.parse(raw) };
}

describe('CappHostView', () => {
	const originalFetch = global.fetch;
	const originalDevKeysEnv = process.env.NX_CAPP_TRUSTED_DEVELOPER_KEYS;
	const originalRegKeysEnv = process.env.NX_CAPP_TRUSTED_REGISTRY_KEYS;

	beforeAll(async () => {
		const { TextDecoder, TextEncoder } = jest.requireActual<typeof NodeUtilModule>('node:util');
		Object.assign(globalThis, { TextDecoder, TextEncoder });
		Object.defineProperty(globalThis, 'crypto', { value: crypto.webcrypto, configurable: true });
		({ CappHostView } = await import('./CappHostView'));
		({ CappShadowRenderer } = await import('./cappShadowRenderer'));
		({
			COMMIT_MAGIC,
			CONTROL_MAGIC,
			CapId,
			CapStatus,
			ControlMsgType,
			MZA_MAGIC,
			MZA_TRAILER_MAGIC,
			NodeKind,
			Opcode,
			PROTOCOL_VERSION,
			PropId,
			ThemeTokenSet,
			TypeTag,
			clearCappVersionCodeStoreForTests,
			deriveScopedVideoParticipantId,
			sha256Hex
		} = await import('./cappProtocol'));
		({ clearInMemoryCappKvForTests } = await import('./cappKvStore'));
	});

	beforeEach(() => {
		mockTheme = 'light';
		mockUserId = 'user-1';
		mockGenerateAppUserHash = jest.fn((..._args: unknown[]) => ({ type: 'channelApp/generateAppUserHash' }));
		mockGenerateMeetToken.mockClear();
		mockDispatchImpl = jest.fn((..._args: unknown[]) => ({
			unwrap: async () => ({ web_app_data: '' })
		}));
		mockStateListeners.clear();
		clearInMemoryCappKvForTests();
		clearCappVersionCodeStoreForTests();
		process.env.NX_CAPP_TRUSTED_DEVELOPER_KEYS = TEST_DEV_KEY.publicKeyHex;
		process.env.NX_CAPP_TRUSTED_REGISTRY_KEYS = TEST_REG_KEY.publicKeyHex;
	});

	afterEach(() => {
		global.fetch = originalFetch;
		if (originalDevKeysEnv !== undefined) process.env.NX_CAPP_TRUSTED_DEVELOPER_KEYS = originalDevKeysEnv;
		else delete process.env.NX_CAPP_TRUSTED_DEVELOPER_KEYS;
		if (originalRegKeysEnv !== undefined) process.env.NX_CAPP_TRUSTED_REGISTRY_KEYS = originalRegKeysEnv;
		else delete process.env.NX_CAPP_TRUSTED_REGISTRY_KEYS;
		jest.restoreAllMocks();
	});

	it('loads external sandbox bootstrap without inline script, dispatches init on sandbox-ready, and updates theme without reloading', async () => {
		const mzaBytes = makeTestMza('window.__ENTRY_RAN__ = true;');
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
		})) as unknown as typeof fetch;

		const attachShadowSpy = jest.spyOn(HTMLElement.prototype, 'attachShadow');
		const appChannel = { app_id: 'app-1', channel_id: 'chan-1', app_url: 'https://cdn.mezon.ai/apps/test.mza' };

		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/test.mza" />);

		await waitFor(() => {
			const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(iframe).not.toBeNull();
			expect(attachShadowSpy).toHaveBeenCalledTimes(1);
		});

		const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
		const initialSrcDoc = iframe.getAttribute('srcdoc') ?? iframe.srcdoc;
		expect(initialSrcDoc).toContain('capp-sandbox-relay.js');
		expect(initialSrcDoc).toContain('frame-src &#39;none&#39;');
		expect(initialSrcDoc).toContain('&#39;wasm-unsafe-eval&#39;');
		expect(initialSrcDoc).toContain('capp-sandbox-bootstrap.js');
		expect(initialSrcDoc).not.toContain('window.__ENTRY_RAN__');
		expect(initialSrcDoc).not.toContain('<body></body>');

		const postMessageSpy = jest.fn();
		Object.defineProperty(iframe.contentWindow, 'postMessage', { value: postMessageSpy, configurable: true });

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:sandbox-ready', payload: { ok: true } }
				})
			);
		});

		expect(postMessageSpy).toHaveBeenCalledWith(
			{
				type: 'mezon:capp:init',
				payload: {
					appId: 'ai.mezon.test-host',
					instanceId: 'web-app-1',
					hostVersion: '2.5.0',
					userId: sha256Hex('ai.mezon.test-host:user-1'),
					displayName: 'Alice',
					channelId: sha256Hex('ai.mezon.test-host:chan-1'),
					supportedFeatures: ['surface2d'],
					entryWasmBytes: TEST_MINIMAL_WASM,
					maxHeapBytes: 32 * 1024 * 1024,
					maxWasmBytes: 4 * 1024 * 1024
				}
			},
			'*'
		);

		const mountDiv = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		expect(mountDiv.getAttribute('data-theme')).toBe('light');

		await act(async () => {
			setMockTheme('dark');
		});

		expect(attachShadowSpy).toHaveBeenCalledTimes(1);
		expect(mountDiv.getAttribute('data-theme')).toBe('dark');
		expect(iframe.getAttribute('srcdoc') ?? iframe.srcdoc).toBe(initialSrcDoc);
	});

	it('maps sunrise and cisher themes via ThemeManager to light (ThemeTokenSet.LIGHT in HOST_UPDATE)', async () => {
		mockTheme = 'sunrise';
		const mzaBytes = makeTestMza('window.__THEME_TEST__ = true;');
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-theme', channel_id: 'chan-theme', app_url: 'https://cdn.mezon.ai/apps/theme.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/theme.mza" />);

		const iframe = await waitFor(() => {
			const el = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});

		const sent: Array<{ type: string; payload: unknown }> = [];
		Object.defineProperty(iframe.contentWindow, 'postMessage', {
			value: (msg: { type: string; payload: unknown }) => sent.push(msg),
			configurable: true
		});

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:sandbox-ready', payload: { ok: true } }
				})
			);
		});

		const mountDiv = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		expect(mountDiv.getAttribute('data-theme')).toBe('light');
		const hostUpdates = () =>
			sent.filter(
				(m): m is { type: string; payload: Uint8Array } =>
					m.type === 'mezon:capp:host-msg' && m.payload instanceof Uint8Array && m.payload[4] === ControlMsgType.HOST_UPDATE
			);
		expect(hostUpdates()).toHaveLength(1);
		expect(hostUpdates()[0]!.payload[30]).toBe(ThemeTokenSet.LIGHT);

		await act(async () => {
			setMockTheme('abyss_dark');
		});
		expect(mountDiv.getAttribute('data-theme')).toBe('dark');
		expect(hostUpdates()).toHaveLength(2);
		expect(hostUpdates()[1]!.payload[30]).toBe(ThemeTokenSet.DARK);

		await act(async () => {
			setMockTheme('cisher');
		});
		expect(mountDiv.getAttribute('data-theme')).toBe('light');
		expect(hostUpdates()).toHaveLength(3);
		expect(hostUpdates()[2]!.payload[30]).toBe(ThemeTokenSet.LIGHT);
	});

	it('isolates KV calls per userId and rejects KV access with PERMISSION_DENIED when unauthenticated', async () => {
		const mzaBytes = makeTestMza('console.log("kv-test");');
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-kv', channel_id: 'chan-1', app_url: 'https://cdn.mezon.ai/apps/kv.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/kv.mza" />);

		await waitFor(() => {
			expect(container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});

		const sendKvCall = async (reqId: number, methodId: number, payload: unknown) => {
			const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
			const sent: Array<{ type: string; payload: Uint8Array }> = [];
			Object.defineProperty(iframe.contentWindow, 'postMessage', {
				value: (msg: { type: string; payload: Uint8Array }) => {
					sent.push(msg);
				},
				configurable: true
			});

			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(reqId, CapId.KV, methodId, payload) }
					})
				);
				await Promise.resolve();
			});

			await waitFor(() => {
				expect(sent.some((m) => m.type === 'mezon:capp:host-msg')).toBe(true);
			});
			const hostMsg = sent.find((m) => m.type === 'mezon:capp:host-msg')!;
			return decodeCapResult(hostMsg.payload);
		};

		const setRes = await sendKvCall(1, 2, { key: 'secret', value: 'user1-value' });
		expect(setRes).toEqual({ reqId: 1, status: CapStatus.OK, payload: true });

		const getUser1Res = await sendKvCall(2, 1, { key: 'secret' });
		expect(getUser1Res).toEqual({ reqId: 2, status: CapStatus.OK, payload: 'user1-value' });

		await act(async () => {
			setMockUserId('user-2');
		});
		const getUser2Res = await sendKvCall(3, 1, { key: 'secret' });
		expect(getUser2Res).toEqual({ reqId: 3, status: CapStatus.OK, payload: null });

		await act(async () => {
			setMockUserId('');
		});
		const unauthRes = await sendKvCall(4, 1, { key: 'secret' });
		expect(unauthRes.reqId).toBe(4);
		expect(unauthRes.status).toBe(CapStatus.PERMISSION_DENIED);
	});

	it('decompresses fzstd bundles cleanly and catches corrupted bundle validation errors in load()', async () => {
		const compressedMza = makeTestMza('console.log("zstd");', 1);
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => compressedMza.buffer.slice(compressedMza.byteOffset, compressedMza.byteOffset + compressedMza.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-2', channel_id: 'chan-2', app_url: 'https://cdn.mezon.ai/apps/compressed.mza' };
		const okView = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/compressed.mza" />);

		await waitFor(() => {
			expect(okView.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});
		okView.unmount();

		// Tampering compressed chunk triggers integrity error UI instead of crashing render
		const corruptedMza = new Uint8Array(compressedMza);
		corruptedMza[corruptedMza.byteLength - 200] ^= 0xff;
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => corruptedMza.buffer.slice(corruptedMza.byteOffset, corruptedMza.byteOffset + corruptedMza.byteLength)
		})) as unknown as typeof fetch;

		const badView = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/corrupted.mza" />);
		await waitFor(() => {
			expect(badView.container.textContent).toContain('Failed to load Capp bundle:');
		});
	});

	it('hardens CapId.NET fetches (credentials:omit, redirects, headers) and supports CAP_CANCEL', async () => {
		const mzaBytes = makeTestMza('console.log("net");', 0, { network_allowlist: ['https://api.example.com'] });
		let abortSeen = false;
		global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input.toString();
			if (url.endsWith('.mza')) {
				return {
					ok: true,
					status: 200,
					arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
				};
			}
			if (url.endsWith('/ok')) {
				return {
					status: 200,
					type: 'basic',
					headers: new Headers({ 'x-turn': 'w', 'set-cookie': 'drop=me' }),
					text: async () => '{"ok":true}'
				};
			}
			if (url.endsWith('/redir')) {
				return { status: 302, type: 'basic', headers: new Headers({ location: 'https://169.254.169.254/' }), text: async () => '' };
			}
			return await new Promise((_, reject) => {
				init?.signal?.addEventListener('abort', () => {
					abortSeen = true;
					reject(new DOMException('Aborted', 'AbortError'));
				});
			});
		}) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-net', channel_id: 'chan-net', app_url: 'https://cdn.mezon.ai/apps/net.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/net.mza" />);

		await waitFor(() => {
			expect(container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});
		const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
		const sent: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe.contentWindow, 'postMessage', {
			value: (msg: { type: string; payload: Uint8Array }) => {
				sent.push(msg);
			},
			configurable: true
		});

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(1, CapId.NET, 1, {
							url: 'https://api.example.com/ok',
							init: { method: 'POST', headers: { Authorization: 'Bearer tok', Cookie: 'drop=1' }, body: '{}' }
						})
					}
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(2, CapId.NET, 1, { url: 'https://api.example.com/redir' })
					}
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(3, CapId.NET, 1, { url: 'https://api.example.com/slow' })
					}
				})
			);
			await Promise.resolve();
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-cancel', payload: encodeCapCancel(3) }
				})
			);
		});

		await waitFor(() => {
			expect(sent.filter(isCapMsgPayload).length).toBeGreaterThanOrEqual(3);
			expect(abortSeen).toBe(true);
		});
		const results = sent.filter(isCapMsgPayload).map((m) => decodeHostControlMessage(m.payload));
		expect(results.find((r) => r.reqId === 1)).toEqual({
			type: ControlMsgType.CAP_RESULT,
			reqId: 1,
			status: CapStatus.OK,
			payload: { status: 200, headers: { 'x-turn': 'w' }, body: '{"ok":true}' }
		});
		expect(results.find((r) => r.reqId === 2)?.status).toBe(CapStatus.SSRF_BLOCKED);
		expect(results.find((r) => r.reqId === 3)?.status).toBe(CapStatus.HOST_ERROR);
	});

	it('streams CapId.MEDIA remote video snapshots and attaches live tracks to VIDEO_TILE elements', async () => {
		clearCappRemoteVideoState();
		const originalMediaStream = (globalThis as { MediaStream?: unknown }).MediaStream;
		class FakeMediaStream {
			constructor(public readonly tracks: MediaStreamTrack[]) {}
			getTracks() {
				return this.tracks;
			}
		}
		Object.defineProperty(globalThis, 'MediaStream', { value: FakeMediaStream, configurable: true });

		try {
			const mzaBytes = makeTestMza('console.log("vid");', 0, { sfu_remote_video: true });
			global.fetch = jest.fn(async () => ({
				ok: true,
				status: 200,
				arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
			})) as unknown as typeof fetch;

			const appChannel = { app_id: 'app-vid', channel_id: 'chan-vid', app_url: 'https://cdn.mezon.ai/apps/vid.mza' };
			const scopedId = deriveScopedVideoParticipantId('app-vid', 'chan-vid', 'peer-9');
			const expectedTrackId = `cam-${scopedId}`;
			const trackObj = { id: 'live-cam-track' } as unknown as MediaStreamTrack;
			publishCappRemoteVideoState({
				callActive: true,
				roomId: 'chan-vid',
				entries: [
					{
						peerKey: 'peer-9',
						displayName: 'Bob',
						source: 'camera',
						enabled: true,
						muted: false,
						track: trackObj
					}
				]
			});

			const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/vid.mza" />);
			await waitFor(() => {
				expect(container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
			});
			const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
			const sent: Array<{ type: string; payload: Uint8Array }> = [];
			Object.defineProperty(iframe.contentWindow, 'postMessage', {
				value: (msg: { type: string; payload: Uint8Array }) => {
					sent.push(msg);
				},
				configurable: true
			});

			// Commit VIDEO_TILE node with TRACK_ID = expectedTrackId
			const trackBytes = new TextEncoder().encode(expectedTrackId);
			const strTable = new Uint8Array(8 + trackBytes.byteLength);
			const stView = new DataView(strTable.buffer);
			stView.setUint32(0, 1, true);
			stView.setUint32(4, trackBytes.byteLength, true);
			strTable.set(trackBytes, 8);
			const commit = new Uint8Array(24 + 17 + 18 + strTable.byteLength);
			const cdv = new DataView(commit.buffer);
			cdv.setUint32(0, COMMIT_MAGIC, true);
			cdv.setUint16(4, PROTOCOL_VERSION, true);
			cdv.setUint16(6, 1, true);
			cdv.setUint32(8, 1, true);
			cdv.setUint32(12, 0, true);
			cdv.setUint32(16, 24 + 17 + 18, true);
			cdv.setUint32(20, 2, true);
			commit[24] = Opcode.CREATE_NODE;
			cdv.setUint16(25, 14, true);
			cdv.setUint32(27, 7, true);
			cdv.setUint16(31, NodeKind.VIDEO_TILE, true);
			cdv.setUint32(33, 0, true);
			cdv.setUint32(37, 0, true);
			commit[41] = Opcode.PATCH_PROPS;
			cdv.setUint16(42, 15, true);
			cdv.setUint32(44, 7, true);
			cdv.setUint16(48, 1, true);
			cdv.setUint16(50, PropId.TRACK_ID, true);
			commit[52] = TypeTag.STRING_REF;
			cdv.setUint16(53, 4, true);
			cdv.setUint32(55, 0, true);
			commit.set(strTable, 59);

			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: commit } })
				);
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(41, CapId.MEDIA, 3, {}) }
					})
				);
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(42, CapId.MEDIA, 4, {}) }
					})
				);
			});

			await waitFor(() => {
				const msgs = sent.filter(isCapMsgPayload).map((m) => decodeHostControlMessage(m.payload));
				expect(msgs.some((m) => m.reqId === 42 && m.type === ControlMsgType.CAP_STREAM_CHUNK)).toBe(true);
			});

			const shadowHost = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
			const videoEl = shadowHost.shadowRoot?.querySelector('video.mz-video-tile') as HTMLVideoElement;
			expect(videoEl).not.toBeNull();
			expect(videoEl.dataset.videoState).toBe('active');
			expect((videoEl.srcObject as unknown as FakeMediaStream)?.tracks[0]).toBe(trackObj);

			// Clearing room pushes an update and detaches video srcObject.
			await act(async () => {
				clearCappRemoteVideoState('chan-vid');
			});
			await waitFor(() => {
				const chunks = sent
					.filter(isCapMsgPayload)
					.map((m) => decodeHostControlMessage(m.payload))
					.filter((m) => m.reqId === 42 && m.type === ControlMsgType.CAP_STREAM_CHUNK);
				expect(chunks.length).toBeGreaterThanOrEqual(2);
				expect(videoEl.srcObject).toBeNull();
			});
		} finally {
			clearCappRemoteVideoState();
			Object.defineProperty(globalThis, 'MediaStream', { value: originalMediaStream, configurable: true });
		}
	});

	it('serves CapId.AUTH method 2 HostSessionAssertion with cache + forceRefresh and enforces auth_audiences', async () => {
		let hashCallCount = 0;
		const freshAuthDate = Math.floor(Date.now() / 1000);
		mockDispatchImpl = jest.fn(() => ({
			unwrap: async () => {
				hashCallCount += 1;
				return {
					web_app_data: `query_id=q-${hashCallCount}&user=%7B%22id%22%3A%22user-1%22%2C%22username%22%3A%22alice%22%2C%22display_name%22%3A%22Alice%22%7D&auth_date=${freshAuthDate}&signature=c2ln&hash=h${hashCallCount}`
				};
			}
		}));

		const mzaAllowed = makeTestMza('console.log("auth-ok");', 0, {
			auth_audiences: ['https://chess.example.com']
		});
		const mzaDenied = makeTestMza('console.log("auth-denied");', 0, {
			auth_audiences: []
		});
		let currentMza = mzaAllowed;
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => currentMza.buffer.slice(currentMza.byteOffset, currentMza.byteOffset + currentMza.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-auth', channel_id: 'chan-auth', app_url: 'https://cdn.mezon.ai/apps/auth.mza' };
		const first = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/auth.mza" />);
		await waitFor(() => {
			expect(first.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});
		const iframe1 = first.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
		const sent1: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe1.contentWindow, 'postMessage', {
			value: (msg: { type: string; payload: Uint8Array }) => sent1.push(msg),
			configurable: true
		});

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(1, CapId.AUTH, 2, {}) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 1)).toBe(true);
		});
		const res1 = decodeCapResult(sent1.find((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 1)!.payload);
		expect(res1.status).toBe(CapStatus.OK);
		expect((res1.payload as { queryId: string; user: { id: string; displayName: string } }).queryId).toBe('q-1');
		expect((res1.payload as { user: { id: string; displayName: string } }).user).toEqual({
			id: 'user-1',
			username: 'alice',
			displayName: 'Alice'
		});
		expect(hashCallCount).toBe(1);

		// Subsequent call with forceRefresh=false hits the in-memory host cache without a second RPC.
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(2, CapId.AUTH, 2, { forceRefresh: false }) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 2)).toBe(true);
		});
		expect(hashCallCount).toBe(1);

		// forceRefresh=true bypasses cache and re-fetches via GenerateHashChannelApps.
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(3, CapId.AUTH, 2, { forceRefresh: true }) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 3)).toBe(true);
		});
		const res3 = decodeCapResult(sent1.find((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 3)!.payload);
		expect((res3.payload as { queryId: string }).queryId).toBe('q-2');
		expect(hashCallCount).toBe(2);

		// Immediate sequential forceRefresh=true within cooldown returns RATE_LIMITED without a second generateAppUserHash RPC.
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(31, CapId.AUTH, 2, { forceRefresh: true }) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 31)).toBe(true);
		});
		const resRateLimited = decodeCapResult(
			sent1.find((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 31)!.payload
		);
		expect(resRateLimited.status).toBe(CapStatus.RATE_LIMITED);
		expect(hashCallCount).toBe(2);
		first.unmount();

		// Empty auth_audiences rejects CapId.AUTH with PERMISSION_DENIED.
		currentMza = mzaDenied;
		const second = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/auth-denied.mza" />);
		await waitFor(() => {
			expect(second.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});
		const iframe2 = second.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
		const sent2: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe2.contentWindow, 'postMessage', {
			value: (msg: { type: string; payload: Uint8Array }) => sent2.push(msg),
			configurable: true
		});
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe2.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(4, CapId.AUTH, 2, {}) }
				})
			);
		});
		await waitFor(() => {
			expect(sent2.some((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 4)).toBe(true);
		});
		const res4 = decodeCapResult(sent2.find((m) => m.type === 'mezon:capp:host-msg' && decodeCapResult(m.payload).reqId === 4)!.payload);
		expect(res4.status).toBe(CapStatus.PERMISSION_DENIED);
	});

	it('executes Web host Chess flow: auto-login via CapId.AUTH(2) + CapId.NET move + Shadow DOM update', async () => {
		let chessSeq = 1;
		let chessTurn: 'white' | 'black' = 'white';
		let lastMove: string | null = null;
		let loginCount = 0;

		const freshChessAuthDate = Math.floor(Date.now() / 1000);
		mockDispatchImpl = jest.fn(() => ({
			unwrap: async () => ({
				web_app_data: `query_id=q-chess-web&user=%7B%22id%22%3A%22user-1%22%2C%22username%22%3A%22alice%22%2C%22display_name%22%3A%22Alice%22%7D&auth_date=${freshChessAuthDate}&signature=c2ln&hash=hchess`
			})
		}));

		const chessMza = makeTestMza('console.log("chess-host-test");', 0, {
			auth_audiences: ['https://chess.example.com'],
			network_allowlist: ['https://chess.example.com']
		});
		global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input.toString();
			if (url === 'https://cdn.mezon.ai/apps/chess.mza') {
				return {
					ok: true,
					status: 200,
					arrayBuffer: async () => chessMza.buffer.slice(chessMza.byteOffset, chessMza.byteOffset + chessMza.byteLength)
				} as unknown as Response;
			}
			if (url === 'https://chess.example.com/v1/auth/mezon') {
				const body = JSON.parse(String(init?.body ?? '{}')) as { webAppData?: string };
				expect(body.webAppData).toContain('query_id=q-chess-web');
				loginCount += 1;
				return {
					ok: true,
					status: 200,
					type: 'basic',
					headers: new Headers({ 'content-type': 'application/json' }),
					text: async () => JSON.stringify({ accessToken: 'sess-web-1', expiresInSec: 300 })
				} as unknown as Response;
			}
			if (url === 'https://chess.example.com/v1/games/chan-chess/move') {
				expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer sess-web-1');
				chessSeq = 2;
				chessTurn = 'black';
				lastMove = 'e2->e4';
				return {
					ok: true,
					status: 200,
					type: 'basic',
					headers: new Headers({ 'content-type': 'application/json' }),
					text: async () => JSON.stringify({ seq: chessSeq, turn: chessTurn, yourColor: 'white', lastMove })
				} as unknown as Response;
			}
			throw new Error(`Unexpected fetch URL: ${url}`);
		}) as unknown as typeof fetch;

		const appChannel = { app_id: 'chess-1', channel_id: 'chan-chess', app_url: 'https://cdn.mezon.ai/apps/chess.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/chess.mza" />);
		await waitFor(() => {
			expect(container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]')).not.toBeNull();
		});
		const iframe = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement;
		const sent: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe.contentWindow, 'postMessage', {
			value: (msg: { type: string; payload: Uint8Array }) => sent.push(msg),
			configurable: true
		});

		const encodeChessCommit = (commitSeq: number, labelText: string) => {
			const labelBytes = new TextEncoder().encode(labelText);
			const strTable = new Uint8Array(8 + labelBytes.byteLength);
			const stView = new DataView(strTable.buffer);
			stView.setUint32(0, 1, true);
			stView.setUint32(4, labelBytes.byteLength, true);
			strTable.set(labelBytes, 8);
			const createBtnLen = 17;
			const bindPressLen = 13;
			const patchLabelLen = 18;
			const opsEnd = 24 + (commitSeq === 1 ? createBtnLen + bindPressLen + patchLabelLen : patchLabelLen);
			const buf = new Uint8Array(opsEnd + strTable.byteLength);
			const dv = new DataView(buf.buffer);
			dv.setUint32(0, COMMIT_MAGIC, true);
			dv.setUint16(4, PROTOCOL_VERSION, true);
			dv.setUint16(6, 1, true);
			dv.setUint32(8, commitSeq, true);
			dv.setUint32(12, 0, true);
			dv.setUint32(16, opsEnd, true);
			dv.setUint32(20, commitSeq === 1 ? 3 : 1, true);
			let pos = 24;
			if (commitSeq === 1) {
				buf[pos] = Opcode.CREATE_NODE;
				dv.setUint16(pos + 1, 14, true);
				dv.setUint32(pos + 3, 12, true);
				dv.setUint16(pos + 7, 11, true); // NodeKind.BUTTON
				dv.setUint32(pos + 9, 0, true);
				dv.setUint32(pos + 13, 0, true);
				pos += createBtnLen;
				buf[pos] = 0x07; // Opcode.BIND_HANDLER
				dv.setUint16(pos + 1, 10, true);
				dv.setUint32(pos + 3, 12, true);
				dv.setUint16(pos + 7, 1, true); // EventKind.PRESS
				dv.setUint32(pos + 9, 9, true);
				pos += bindPressLen;
			}
			buf[pos] = Opcode.PATCH_PROPS;
			dv.setUint16(pos + 1, 15, true);
			dv.setUint32(pos + 3, 12, true);
			dv.setUint16(pos + 7, 1, true);
			dv.setUint16(pos + 9, 30, true); // PropId.LABEL
			buf[pos + 11] = TypeTag.STRING_REF;
			dv.setUint16(pos + 12, 4, true);
			dv.setUint32(pos + 14, 0, true);
			buf.set(strTable, opsEnd);
			return buf;
		};

		const findCapResult = (reqId: number) =>
			sent.find(
				(m) =>
					m.type === 'mezon:capp:host-msg' &&
					m.payload.byteLength >= 15 &&
					m.payload[4] === ControlMsgType.CAP_RESULT &&
					decodeCapResult(m.payload).reqId === reqId
			);

		// 1. CapId.AUTH(2) returns host-session assertion; 2. CapId.NET exchanges it at /v1/auth/mezon; 3. Commit initial button
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(10, CapId.AUTH, 2, {}) }
				})
			);
		});
		await waitFor(() => {
			expect(findCapResult(10)).toBeDefined();
		});
		const authRes = decodeCapResult(findCapResult(10)!.payload);
		const webAppData = (authRes.payload as { webAppData: string }).webAppData;

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(11, CapId.NET, 1, {
							url: 'https://chess.example.com/v1/auth/mezon',
							init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webAppData }) }
						})
					}
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:commit', payload: encodeChessCommit(1, 'e4') }
				})
			);
		});
		await waitFor(() => {
			expect(findCapResult(11)).toBeDefined();
		});
		expect(loginCount).toBe(1);

		const shadowHost = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		const moveBtn = shadowHost.shadowRoot?.querySelector('button') as HTMLButtonElement;
		expect(moveBtn.textContent).toBe('e4');

		// 4. User clicks square-e4 in Shadow DOM -> UI_EVENT sent to sandbox -> sandbox calls /v1/games/chan-chess/move -> updated button text
		await act(async () => {
			moveBtn.click();
		});
		expect(sent.some((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT)).toBe(true);

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(12, CapId.NET, 1, {
							url: 'https://chess.example.com/v1/games/chan-chess/move',
							init: {
								method: 'POST',
								headers: { Authorization: 'Bearer sess-web-1', 'Content-Type': 'application/json' },
								body: JSON.stringify({ from: 'e2', to: 'e4', expectedSeq: 1 })
							}
						})
					}
				})
			);
		});
		await waitFor(() => {
			expect(findCapResult(12)).toBeDefined();
		});

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:commit', payload: encodeChessCommit(2, 'e4:wP') }
				})
			);
		});
		expect(moveBtn.textContent).toBe('e4:wP');
		expect(chessSeq).toBe(2);
		expect(lastMove).toBe('e2->e4');
	});

	it('gates sfu_voice_room, validates gestures/roomKeys, streams session updates, and disposes on unmount', async () => {
		const mza = makeTestMza('console.log("voice");', 0, { sfu_voice_room: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		const requestedRooms: string[] = [];
		mockGenerateMeetToken.mockImplementation((arg: unknown) => {
			requestedRooms.push(String((arg as { roomName?: string })?.roomName ?? ''));
			return { type: 'meet/generateMeetToken' };
		});
		mockDispatchImpl.mockImplementation((action: unknown) => {
			const actObj = action as { type?: string };
			if (actObj.type === 'meet/generateMeetToken') {
				return { unwrap: async () => ({ token: 'jwt-private-capp-room', url: '' }) };
			}
			return { unwrap: async () => ({ web_app_data: '' }) };
		});

		const { container, unmount } = render(
			<CappHostView appChannel={{ app_id: 'app-voice', channel_id: 'ch-chess' }} bundleUrl="https://cdn.mezon.ai/apps/chess.mza" />
		);

		const iframe = await waitFor(() => {
			const el = container.querySelector('iframe');
			expect(el).not.toBeNull();
			return el as HTMLIFrameElement;
		});

		const sent: Array<{ type: string; payload: Uint8Array }> = [];
		const fakeWindow = { postMessage: (msg: { type: string; payload: Uint8Array }) => sent.push(msg) };
		Object.defineProperty(iframe, 'contentWindow', { value: fakeWindow, configurable: true });
		act(() => {
			window.dispatchEvent(new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
		});
		await waitFor(() => expect(sent.some((m) => m.type === 'mezon:capp:init')).toBe(true));

		// Subscribe to voice session stream (method 10)
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(50, CapId.MEDIA, 10, {}) }
				})
			);
		});
		const subRes = decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 50)!.payload);
		expect(subRes.status).toBe(CapStatus.OK);

		// Join without gesture -> GESTURE_REQUIRED
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(51, CapId.MEDIA, 5, { roomKey: 'match-1', audio: true, video: false }, 0n)
					}
				})
			);
		});
		const noGesture = decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 51)!.payload);
		expect(noGesture.status).toBe(CapStatus.GESTURE_REQUIRED);

		// Commit a clickable button to mint a real single-use gesture token via Shadow DOM click
		const enc = new TextEncoder();
		const lbl = enc.encode('Trigger');
		const strStart = 24 + 17 + 13 + 18;
		const fixedBuf = new Uint8Array(strStart + 8 + lbl.byteLength);
		const fv = new DataView(fixedBuf.buffer);
		fv.setUint32(0, COMMIT_MAGIC, true);
		fv.setUint16(4, PROTOCOL_VERSION, true);
		fv.setUint16(6, 1, true);
		fv.setUint32(8, 1, true);
		fv.setUint32(12, 0, true);
		fv.setUint32(16, strStart, true);
		fv.setUint32(20, 3, true);
		let fp = 24;
		fixedBuf[fp] = Opcode.CREATE_NODE;
		fv.setUint16(fp + 1, 14, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 11, true); // NodeKind.BUTTON
		fv.setUint32(fp + 9, 0, true);
		fv.setUint32(fp + 13, 0, true);
		fp += 17;
		fixedBuf[fp] = 0x07;
		fv.setUint16(fp + 1, 10, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 1, true);
		fv.setUint32(fp + 9, 1, true);
		fp += 13;
		fixedBuf[fp] = Opcode.PATCH_PROPS;
		fv.setUint16(fp + 1, 15, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 1, true);
		fv.setUint16(fp + 9, 30, true);
		fixedBuf[fp + 11] = TypeTag.STRING_REF;
		fv.setUint16(fp + 12, 4, true);
		fv.setUint32(fp + 14, 0, true);
		fv.setUint32(strStart, 1, true);
		fv.setUint32(strStart + 4, lbl.byteLength, true);
		fixedBuf.set(lbl, strStart + 8);

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: fixedBuf } })
			);
		});
		const shadowHost = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		const btn = shadowHost.shadowRoot?.querySelector('button') as HTMLButtonElement;
		await act(async () => {
			btn.click();
		});
		const uiEvt = sent.filter((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT).pop()!;
		const gestureTok = new DataView(uiEvt.payload.buffer, uiEvt.payload.byteOffset, uiEvt.payload.byteLength).getBigUint64(19, true);

		// Join with valid gesture -> prompts host consent dialog first (does not call generateMeetToken until approved)
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(52, CapId.MEDIA, 5, { roomKey: 'match-1', audio: true, video: false }, gestureTok)
					}
				})
			);
		});
		const consentDialog = await waitFor(() => {
			const dlg = container.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement | null;
			expect(dlg).not.toBeNull();
			return dlg!;
		});
		expect(consentDialog.getAttribute('role')).toBe('dialog');
		expect(consentDialog.getAttribute('aria-modal')).toBe('true');
		expect(consentDialog.textContent).toContain('match-1');
		expect(mockGenerateMeetToken).not.toHaveBeenCalled();

		const allowBtn = container.querySelector('[data-testid="capp-private-voice-consent-allow"]') as HTMLButtonElement;
		await act(async () => {
			allowBtn.click();
		});
		await waitFor(() => {
			const res = sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 52);
			expect(res).toBeDefined();
		});
		const joinRes = decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 52)!.payload);
		expect(joinRes.status).toBe(CapStatus.OK);
		expect(requestedRooms).toEqual(['capp:app-voice:match-1']);
		expect(container.querySelector('[data-testid="capp-private-voice-bar"]')).not.toBeNull();

		// Host-owned Leave button disconnects private voice bar cleanly
		const leaveBtn = container.querySelector('button[aria-label="Leave Private Voice"]') as HTMLButtonElement;
		await act(async () => {
			leaveBtn.click();
		});
		await waitFor(() => expect(container.querySelector('[data-testid="capp-private-voice-bar"]')).toBeNull());

		// Declining consent via Cancel rejects with PERMISSION_DENIED without calling generateMeetToken
		await act(async () => {
			btn.click();
		});
		const uiEvt2 = sent.filter((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT).pop()!;
		const gestureTok2 = new DataView(uiEvt2.payload.buffer, uiEvt2.payload.byteOffset, uiEvt2.payload.byteLength).getBigUint64(19, true);
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(53, CapId.MEDIA, 5, { roomKey: 'match-2', audio: true, video: true }, gestureTok2)
					}
				})
			);
		});
		await waitFor(() => expect(container.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
		const cancelBtn = container.querySelector('[data-testid="capp-private-voice-consent-cancel"]') as HTMLButtonElement;
		await act(async () => {
			cancelBtn.click();
		});
		await waitFor(() => {
			const res = sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 53);
			expect(res).toBeDefined();
		});
		const cancelRes = decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 53)!.payload);
		expect(cancelRes.status).toBe(CapStatus.PERMISSION_DENIED);
		expect(container.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
		expect(requestedRooms).toEqual(['capp:app-voice:match-1']);
		unmount();
	});

	it('re-prompts per device when microphone or camera is turned on after a listen-only join', async () => {
		const mza = makeTestMza('console.log("voice-listen-only");', 0, { sfu_voice_room: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		let snap = {
			state: 'disconnected' as 'disconnected' | 'connecting' | 'connected',
			roomKey: null as string | null,
			localMicEnabled: false,
			localCameraEnabled: false,
			localScreenEnabled: false,
			participants: [] as Array<{
				participantScopedId: string;
				displayName: string;
				micEnabled: boolean;
				cameraEnabled: boolean;
				screenEnabled: boolean;
			}>
		};
		const listeners = new Set<() => void>();
		const notify = () => listeners.forEach((fn) => fn());
		const mockBridge = {
			join: jest.fn(async ({ roomKey, audio, video }: { roomKey: string; audio: boolean; video: boolean }) => {
				snap = { ...snap, state: 'connected', roomKey, localMicEnabled: audio, localCameraEnabled: video };
				notify();
				return { ...snap };
			}),
			leave: jest.fn(async () => {
				snap = { ...snap, state: 'disconnected', roomKey: null, localMicEnabled: false, localCameraEnabled: false };
				notify();
				return { ...snap };
			}),
			setMicrophoneEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localMicEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setCameraEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localCameraEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setScreenShareEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localScreenEnabled: enabled };
				notify();
				return { ...snap };
			}),
			getSnapshot: () => ({ ...snap }),
			getRemoteVideoState: () => ({ callActive: false, roomId: null, entries: [] }),
			subscribe: (listener: () => void) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
			dispose: jest.fn()
		};

		const { container, unmount } = render(
			<CappHostView
				appChannel={{ app_id: 'app-voice', channel_id: 'ch-chess' }}
				bundleUrl="https://cdn.mezon.ai/apps/chess.mza"
				voiceBridge={mockBridge}
			/>
		);

		const iframe = await waitFor(() => {
			const el = container.querySelector('iframe');
			expect(el).not.toBeNull();
			return el as HTMLIFrameElement;
		});

		const sent: Array<{ type: string; payload: Uint8Array }> = [];
		const fakeWindow = { postMessage: (msg: { type: string; payload: Uint8Array }) => sent.push(msg) };
		Object.defineProperty(iframe, 'contentWindow', { value: fakeWindow, configurable: true });
		act(() => {
			window.dispatchEvent(new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
		});
		await waitFor(() => expect(sent.some((m) => m.type === 'mezon:capp:init')).toBe(true));

		// Commit a clickable button for real gesture tokens
		const enc = new TextEncoder();
		const lbl = enc.encode('Click');
		const strStart = 24 + 17 + 13 + 18;
		const fixedBuf = new Uint8Array(strStart + 8 + lbl.byteLength);
		const fv = new DataView(fixedBuf.buffer);
		fv.setUint32(0, COMMIT_MAGIC, true);
		fv.setUint16(4, PROTOCOL_VERSION, true);
		fv.setUint16(6, 1, true);
		fv.setUint32(8, 1, true);
		fv.setUint32(12, 0, true);
		fv.setUint32(16, strStart, true);
		fv.setUint32(20, 3, true);
		let fp = 24;
		fixedBuf[fp] = Opcode.CREATE_NODE;
		fv.setUint16(fp + 1, 14, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 11, true);
		fv.setUint32(fp + 9, 0, true);
		fv.setUint32(fp + 13, 0, true);
		fp += 17;
		fixedBuf[fp] = 0x07;
		fv.setUint16(fp + 1, 10, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 1, true);
		fv.setUint32(fp + 9, 1, true);
		fp += 13;
		fixedBuf[fp] = Opcode.PATCH_PROPS;
		fv.setUint16(fp + 1, 15, true);
		fv.setUint32(fp + 3, 20, true);
		fv.setUint16(fp + 7, 1, true);
		fv.setUint16(fp + 9, 30, true);
		fixedBuf[fp + 11] = TypeTag.STRING_REF;
		fv.setUint16(fp + 12, 4, true);
		fv.setUint32(fp + 14, 0, true);
		fv.setUint32(strStart, 1, true);
		fv.setUint32(strStart + 4, lbl.byteLength, true);
		fixedBuf.set(lbl, strStart + 8);
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: fixedBuf } })
			);
		});
		const shadowHost = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		const btn = shadowHost.shadowRoot?.querySelector('button') as HTMLButtonElement;
		const nextGesture = async () => {
			await act(async () => {
				btn.click();
			});
			const uiEvt = sent.filter((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT).pop()!;
			return new DataView(uiEvt.payload.buffer, uiEvt.payload.byteOffset, uiEvt.payload.byteLength).getBigUint64(19, true);
		};
		const expectCapRes = async (reqId: number) => {
			await waitFor(() => {
				expect(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === reqId)).toBeDefined();
			});
			return decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === reqId)!.payload);
		};

		// 1. Join listen-only -> Allow
		const g1 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: {
						type: 'mezon:capp:cap-call',
						payload: encodeCapCall(61, CapId.MEDIA, 5, { roomKey: 'listen-1', audio: false, video: false }, g1)
					}
				})
			);
		});
		const joinDlg = await waitFor(() => container.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement);
		expect(joinDlg.textContent).toContain('Listen only');
		await act(async () => {
			(container.querySelector('[data-testid="capp-private-voice-consent-allow"]') as HTMLButtonElement).click();
		});
		expect((await expectCapRes(61)).status).toBe(CapStatus.OK);
		expect(mockBridge.join).toHaveBeenCalledWith({ roomKey: 'listen-1', audio: false, video: false });

		// 2. First setMicrophoneEnabled(true) prompts again; Cancel declines without toggling mic
		const g2 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(62, CapId.MEDIA, 7, { enabled: true }, g2) }
				})
			);
		});
		const micDlg1 = await waitFor(() => container.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement);
		expect(micDlg1.textContent).toContain('Enable Microphone?');
		await act(async () => {
			(container.querySelector('[data-testid="capp-private-voice-consent-cancel"]') as HTMLButtonElement).click();
		});
		expect((await expectCapRes(62)).status).toBe(CapStatus.PERMISSION_DENIED);
		expect(mockBridge.setMicrophoneEnabled).not.toHaveBeenCalled();

		// 3. Allow Microphone -> succeeds; later disable + re-enable succeeds without re-prompting
		const g3 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(63, CapId.MEDIA, 7, { enabled: true }, g3) }
				})
			);
		});
		await waitFor(() => expect(container.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
		await act(async () => {
			(container.querySelector('[data-testid="capp-private-voice-consent-allow"]') as HTMLButtonElement).click();
		});
		expect((await expectCapRes(63)).status).toBe(CapStatus.OK);
		expect(mockBridge.setMicrophoneEnabled).toHaveBeenCalledTimes(1);

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(64, CapId.MEDIA, 7, { enabled: false }, 0n) }
				})
			);
		});
		expect((await expectCapRes(64)).status).toBe(CapStatus.OK);
		const g4 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(65, CapId.MEDIA, 7, { enabled: true }, g4) }
				})
			);
		});
		expect((await expectCapRes(65)).status).toBe(CapStatus.OK);
		expect(container.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();

		// 4. First setCameraEnabled(true) still prompts even though microphone was approved
		const g5 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(66, CapId.MEDIA, 8, { enabled: true }, g5) }
				})
			);
		});
		const camDlg = await waitFor(() => container.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement);
		expect(camDlg.textContent).toContain('Enable Camera?');
		expect(mockBridge.setCameraEnabled).not.toHaveBeenCalled();
		await act(async () => {
			(container.querySelector('[data-testid="capp-private-voice-consent-cancel"]') as HTMLButtonElement).click();
		});
		expect((await expectCapRes(66)).status).toBe(CapStatus.PERMISSION_DENIED);

		const g6 = await nextGesture();
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(67, CapId.MEDIA, 8, { enabled: true }, g6) }
				})
			);
		});
		await waitFor(() => expect(container.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
		await act(async () => {
			(container.querySelector('[data-testid="capp-private-voice-consent-allow"]') as HTMLButtonElement).click();
		});
		expect((await expectCapRes(67)).status).toBe(CapStatus.OK);
		expect(mockBridge.setCameraEnabled).toHaveBeenCalledWith(true);

		unmount();
	});

	it('renders private voice consent dialog outside scroll container and handles Escape before in-app overlays and outer modal', async () => {
		const mza = makeTestMza('console.log("voice-consent-overlay");', 0, { sfu_voice_room: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		let snap = {
			state: 'disconnected' as 'disconnected' | 'connecting' | 'connected',
			roomKey: null as string | null,
			localMicEnabled: false,
			localCameraEnabled: false,
			localScreenEnabled: false,
			participants: [] as Array<{
				participantScopedId: string;
				displayName: string;
				micEnabled: boolean;
				cameraEnabled: boolean;
				screenEnabled: boolean;
			}>
		};
		const listeners = new Set<() => void>();
		const notify = () => listeners.forEach((fn) => fn());
		const mockBridge = {
			join: jest.fn(async ({ roomKey, audio, video }: { roomKey: string; audio: boolean; video: boolean }) => {
				snap = { ...snap, state: 'connected', roomKey, localMicEnabled: audio, localCameraEnabled: video };
				notify();
				return { ...snap };
			}),
			leave: jest.fn(async () => {
				snap = { ...snap, state: 'disconnected', roomKey: null, localMicEnabled: false, localCameraEnabled: false };
				notify();
				return { ...snap };
			}),
			setMicrophoneEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localMicEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setCameraEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localCameraEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setScreenShareEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localScreenEnabled: enabled };
				notify();
				return { ...snap };
			}),
			getSnapshot: () => ({ ...snap }),
			getRemoteVideoState: () => ({ callActive: false, roomId: null, entries: [] }),
			subscribe: (listener: () => void) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
			dispose: jest.fn()
		};

		const modalRoot = document.createElement('div');
		document.body.appendChild(modalRoot);
		const onOuterModalClose = jest.fn();
		const outerModalKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			if (event.defaultPrevented) return;
			if (modalRoot.querySelector('[data-capp-overlay-open="true"]')) return;
			onOuterModalClose();
		};
		// Registered BEFORE mounting CappHostView to mirror ChannelAppModalHost.
		window.addEventListener('keydown', outerModalKeyDown);

		let unmount: (() => void) | undefined;
		try {
			const rendered = render(
				<CappHostView
					appChannel={{ app_id: 'app-voice', channel_id: 'ch-overlay' }}
					bundleUrl="https://cdn.mezon.ai/apps/overlay.mza"
					voiceBridge={mockBridge}
				/>,
				{ container: modalRoot }
			);
			unmount = rendered.unmount;

			const iframe = await waitFor(() => {
				const el = modalRoot.querySelector('iframe');
				expect(el).not.toBeNull();
				return el as HTMLIFrameElement;
			});

			const sent: Array<{ type: string; payload: Uint8Array }> = [];
			const fakeWindow = { postMessage: (msg: { type: string; payload: Uint8Array }) => sent.push(msg) };
			Object.defineProperty(iframe, 'contentWindow', { value: fakeWindow, configurable: true });
			act(() => {
				window.dispatchEvent(new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
			});
			await waitFor(() => expect(sent.some((m) => m.type === 'mezon:capp:init')).toBe(true));

			// Commit a clickable button (node 20).
			const enc = new TextEncoder();
			const lbl = enc.encode('Action');
			const strStart = 24 + 17 + 13 + 18;
			const fixedBuf = new Uint8Array(strStart + 8 + lbl.byteLength);
			const fv = new DataView(fixedBuf.buffer);
			fv.setUint32(0, COMMIT_MAGIC, true);
			fv.setUint16(4, PROTOCOL_VERSION, true);
			fv.setUint16(6, 1, true);
			fv.setUint32(8, 1, true);
			fv.setUint32(12, 0, true);
			fv.setUint32(16, strStart, true);
			fv.setUint32(20, 3, true);
			let fp = 24;
			fixedBuf[fp] = Opcode.CREATE_NODE;
			fv.setUint16(fp + 1, 14, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 11, true);
			fv.setUint32(fp + 9, 0, true);
			fv.setUint32(fp + 13, 0, true);
			fp += 17;
			fixedBuf[fp] = 0x07;
			fv.setUint16(fp + 1, 10, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 1, true);
			fv.setUint32(fp + 9, 1, true);
			fp += 13;
			fixedBuf[fp] = Opcode.PATCH_PROPS;
			fv.setUint16(fp + 1, 15, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 1, true);
			fv.setUint16(fp + 9, 30, true);
			fixedBuf[fp + 11] = TypeTag.STRING_REF;
			fv.setUint16(fp + 12, 4, true);
			fv.setUint32(fp + 14, 0, true);
			fv.setUint32(strStart, 1, true);
			fv.setUint32(strStart + 4, lbl.byteLength, true);
			fixedBuf.set(lbl, strStart + 8);
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: fixedBuf } })
				);
			});

			const shadowHost = modalRoot.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
			const btn = shadowHost.shadowRoot?.querySelector('button') as HTMLButtonElement;
			const nextGesture = async () => {
				await act(async () => {
					btn.click();
				});
				const uiEvt = sent.filter((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT).pop()!;
				return new DataView(uiEvt.payload.buffer, uiEvt.payload.byteOffset, uiEvt.payload.byteLength).getBigUint64(19, true);
			};
			const expectCapRes = async (reqId: number) => {
				await waitFor(() => {
					expect(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === reqId)).toBeDefined();
				});
				return decodeHostControlMessage(sent.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === reqId)!.payload);
			};
			const assertDialogOutsideScrollContainer = () => {
				const scrollBox = modalRoot.querySelector('[data-testid="capp-scroll-container"]') as HTMLElement;
				const dlg = modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement;
				expect(scrollBox).not.toBeNull();
				expect(dlg).not.toBeNull();
				expect(scrollBox.className).toContain('overflow-auto');
				expect(scrollBox.contains(dlg)).toBe(false);
				const sharedParent = dlg.parentElement as HTMLElement;
				expect(sharedParent).toBe(scrollBox.parentElement);
				expect(sharedParent.className).toContain('relative');
				expect(sharedParent.className).toContain('overflow-hidden');
				expect(sharedParent.className).not.toContain('overflow-auto');
				expect(dlg.className).toContain('absolute');
				expect(dlg.className).toContain('inset-0');
				expect(dlg.getAttribute('data-capp-overlay-open')).toBe('true');
			};

			// 1. Join consent dialog: Escape on document.body cancels only the consent prompt.
			const g1 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: {
							type: 'mezon:capp:cap-call',
							payload: encodeCapCall(71, CapId.MEDIA, 5, { roomKey: 'esc-room', audio: true, video: false }, g1)
						}
					})
				);
			});
			await waitFor(() => expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
			assertDialogOutsideScrollContainer();
			const bodyEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
			await act(async () => {
				document.body.dispatchEvent(bodyEscape);
			});
			expect(bodyEscape.defaultPrevented).toBe(true);
			expect((await expectCapRes(71)).status).toBe(CapStatus.PERMISSION_DENIED);
			expect(mockBridge.join).not.toHaveBeenCalled();
			expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
			expect(onOuterModalClose).not.toHaveBeenCalled();

			// 2. Listen-only join -> Allow -> microphone consent dialog: AT_TARGET Escape on window cancels only the consent prompt.
			const g2 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: {
							type: 'mezon:capp:cap-call',
							payload: encodeCapCall(72, CapId.MEDIA, 5, { roomKey: 'esc-room', audio: false, video: false }, g2)
						}
					})
				);
			});
			await waitFor(() => expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
			await act(async () => {
				(modalRoot.querySelector('[data-testid="capp-private-voice-consent-allow"]') as HTMLButtonElement).click();
			});
			expect((await expectCapRes(72)).status).toBe(CapStatus.OK);

			const g3 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(73, CapId.MEDIA, 7, { enabled: true }, g3) }
					})
				);
			});
			await waitFor(() => expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
			assertDialogOutsideScrollContainer();
			const winEscape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
			await act(async () => {
				window.dispatchEvent(winEscape);
			});
			expect(winEscape.defaultPrevented).toBe(true);
			expect((await expectCapRes(73)).status).toBe(CapStatus.PERMISSION_DENIED);
			expect(mockBridge.setMicrophoneEnabled).not.toHaveBeenCalled();
			expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
			expect(onOuterModalClose).not.toHaveBeenCalled();

			// 3. When both an in-app MODAL overlay and host voice consent dialog are open:
			//    1st Escape closes consent only, 2nd closes in-app modal, 3rd closes outer modal.
			const modalCommit = new Uint8Array(24 + 17 + 15);
			const mv = new DataView(modalCommit.buffer);
			mv.setUint32(0, COMMIT_MAGIC, true);
			mv.setUint16(4, PROTOCOL_VERSION, true);
			mv.setUint16(6, 0, true);
			mv.setUint32(8, 2, true);
			mv.setUint32(12, 0, true);
			mv.setUint32(16, modalCommit.byteLength, true);
			mv.setUint32(20, 2, true);
			let mp = 24;
			modalCommit[mp] = Opcode.CREATE_NODE;
			mv.setUint16(mp + 1, 14, true);
			mv.setUint32(mp + 3, 21, true);
			mv.setUint16(mp + 7, NodeKind.MODAL, true);
			mv.setUint32(mp + 9, 0, true);
			mv.setUint32(mp + 13, 1, true);
			mp += 17;
			modalCommit[mp] = Opcode.PATCH_PROPS;
			mv.setUint16(mp + 1, 12, true);
			mv.setUint32(mp + 3, 21, true);
			mv.setUint16(mp + 7, 1, true);
			mv.setUint16(mp + 9, PropId.OPEN, true);
			modalCommit[mp + 11] = TypeTag.BOOL;
			mv.setUint16(mp + 12, 1, true);
			modalCommit[mp + 14] = 1;
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: modalCommit } })
				);
			});
			expect(shadowHost.getAttribute('data-capp-overlay-open')).toBe('true');

			const g4 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(74, CapId.MEDIA, 7, { enabled: true }, g4) }
					})
				);
			});
			await waitFor(() => expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());

			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect((await expectCapRes(74)).status).toBe(CapStatus.PERMISSION_DENIED);
			expect(modalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
			expect(shadowHost.getAttribute('data-capp-overlay-open')).toBe('true');
			expect(onOuterModalClose).not.toHaveBeenCalled();

			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect(shadowHost.getAttribute('data-capp-overlay-open')).toBeNull();
			expect(onOuterModalClose).not.toHaveBeenCalled();

			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect(onOuterModalClose).toHaveBeenCalledTimes(1);
		} finally {
			unmount?.();
			window.removeEventListener('keydown', outerModalKeyDown);
			modalRoot.remove();
		}
	});

	it('wraps long consent room names and skips Escape when an external portal modal is open', async () => {
		const longRoomKey = 'r'.repeat(64);
		const mza = makeTestMza('console.log("voice-consent-external-modal");', 0, { sfu_voice_room: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		let snap = {
			state: 'disconnected' as 'disconnected' | 'connecting' | 'connected',
			roomKey: null as string | null,
			localMicEnabled: false,
			localCameraEnabled: false,
			localScreenEnabled: false,
			participants: [] as Array<{
				participantScopedId: string;
				displayName: string;
				micEnabled: boolean;
				cameraEnabled: boolean;
				screenEnabled: boolean;
			}>
		};
		const listeners = new Set<() => void>();
		const notify = () => listeners.forEach((fn) => fn());
		const mockBridge = {
			join: jest.fn(async ({ roomKey, audio, video }: { roomKey: string; audio: boolean; video: boolean }) => {
				snap = { ...snap, state: 'connected', roomKey, localMicEnabled: audio, localCameraEnabled: video };
				notify();
				return { ...snap };
			}),
			leave: jest.fn(async () => {
				snap = { ...snap, state: 'disconnected', roomKey: null, localMicEnabled: false, localCameraEnabled: false };
				notify();
				return { ...snap };
			}),
			setMicrophoneEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localMicEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setCameraEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localCameraEnabled: enabled };
				notify();
				return { ...snap };
			}),
			setScreenShareEnabled: jest.fn(async (enabled: boolean) => {
				snap = { ...snap, localScreenEnabled: enabled };
				notify();
				return { ...snap };
			}),
			getSnapshot: () => ({ ...snap }),
			getRemoteVideoState: () => ({ callActive: false, roomId: null, entries: [] }),
			subscribe: (listener: () => void) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
			dispose: jest.fn()
		};

		// Render inside an ancestor .mz-modal-root to ensure an enclosing modal does not block Escape handling.
		const ancestorModalRoot = document.createElement('div');
		ancestorModalRoot.className = 'mz-modal-root';
		document.body.appendChild(ancestorModalRoot);
		const onOuterModalClose = jest.fn();
		const outerModalKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			if (ancestorModalRoot.querySelector('[data-capp-overlay-open="true"]')) return;
			onOuterModalClose();
		};
		window.addEventListener('keydown', outerModalKeyDown);

		let unmount: (() => void) | undefined;
		try {
			const rendered = render(
				<CappHostView
					appChannel={{ app_id: 'app-voice', channel_id: 'ch-ext-modal' }}
					bundleUrl="https://cdn.mezon.ai/apps/ext-modal.mza"
					voiceBridge={mockBridge}
				/>,
				{ container: ancestorModalRoot }
			);
			unmount = rendered.unmount;

			const iframe = await waitFor(() => {
				const el = ancestorModalRoot.querySelector('iframe');
				expect(el).not.toBeNull();
				return el as HTMLIFrameElement;
			});

			const sent: Array<{ type: string; payload: Uint8Array }> = [];
			const fakeWindow = { postMessage: (msg: { type: string; payload: Uint8Array }) => sent.push(msg) };
			Object.defineProperty(iframe, 'contentWindow', { value: fakeWindow, configurable: true });
			act(() => {
				window.dispatchEvent(new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
			});
			await waitFor(() => expect(sent.some((m) => m.type === 'mezon:capp:init')).toBe(true));

			// Commit a clickable button (node 20).
			const enc = new TextEncoder();
			const lbl = enc.encode('Join');
			const strStart = 24 + 17 + 13 + 18;
			const fixedBuf = new Uint8Array(strStart + 8 + lbl.byteLength);
			const fv = new DataView(fixedBuf.buffer);
			fv.setUint32(0, COMMIT_MAGIC, true);
			fv.setUint16(4, PROTOCOL_VERSION, true);
			fv.setUint16(6, 1, true);
			fv.setUint32(8, 1, true);
			fv.setUint32(12, 0, true);
			fv.setUint32(16, strStart, true);
			fv.setUint32(20, 3, true);
			let fp = 24;
			fixedBuf[fp] = Opcode.CREATE_NODE;
			fv.setUint16(fp + 1, 14, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 11, true);
			fv.setUint32(fp + 9, 0, true);
			fv.setUint32(fp + 13, 0, true);
			fp += 17;
			fixedBuf[fp] = 0x07;
			fv.setUint16(fp + 1, 10, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 1, true);
			fv.setUint32(fp + 9, 1, true);
			fp += 13;
			fixedBuf[fp] = Opcode.PATCH_PROPS;
			fv.setUint16(fp + 1, 15, true);
			fv.setUint32(fp + 3, 20, true);
			fv.setUint16(fp + 7, 1, true);
			fv.setUint16(fp + 9, 30, true);
			fixedBuf[fp + 11] = TypeTag.STRING_REF;
			fv.setUint16(fp + 12, 4, true);
			fv.setUint32(fp + 14, 0, true);
			fv.setUint32(strStart, 1, true);
			fv.setUint32(strStart + 4, lbl.byteLength, true);
			fixedBuf.set(lbl, strStart + 8);
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: fixedBuf } })
				);
			});

			const shadowHost = ancestorModalRoot.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement | null;
			const btn = shadowHost?.shadowRoot?.querySelector('button') as HTMLButtonElement | null;
			expect(shadowHost).not.toBeNull();
			expect(btn).not.toBeNull();

			const nextGesture = async () => {
				await act(async () => {
					btn?.click();
				});
				const uiEvents = sent.filter((m) => m.type === 'mezon:capp:host-msg' && m.payload[4] === ControlMsgType.UI_EVENT);
				const uiEvt = uiEvents[uiEvents.length - 1];
				return new DataView(uiEvt.payload.buffer, uiEvt.payload.byteOffset, uiEvt.payload.byteLength).getBigUint64(19, true);
			};
			const findCapRes = (reqId: number) =>
				sent
					.filter(isCapMsgPayload)
					.map((m) => decodeHostControlMessage(m.payload))
					.find((m) => m.reqId === reqId);
			const expectCapRes = async (reqId: number) => {
				await waitFor(() => {
					expect(findCapRes(reqId)).toBeDefined();
				});
				const found = findCapRes(reqId);
				if (!found) {
					throw new Error(`Missing cap response for reqId ${reqId}`);
				}
				return found;
			};

			// 1. Verify long 64-char room name wrapping classes and ancestor .mz-modal-root does not block Escape.
			const g1 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: {
							type: 'mezon:capp:cap-call',
							payload: encodeCapCall(81, CapId.MEDIA, 5, { roomKey: longRoomKey, audio: true, video: false }, g1)
						}
					})
				);
			});
			await waitFor(() => expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());
			const dlg = ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]') as HTMLElement | null;
			const heading = dlg?.querySelector('h3');
			const bodyText = dlg?.querySelector('p');
			const card = heading?.parentElement;
			expect(bodyText?.textContent).toContain(longRoomKey);
			expect(bodyText?.className).toContain('break-words');
			expect(heading?.className).toContain('break-words');
			expect(card?.className).toContain('min-w-0');

			// Mount a sibling .mz-modal-root (like Ctrl+K SearchModal) on top of the consent dialog.
			const searchModal = document.createElement('div');
			searchModal.className = 'mz-modal-root';
			document.body.appendChild(searchModal);
			const closeSearchModal = jest.fn((event: KeyboardEvent) => {
				if (event.key !== 'Escape' || event.defaultPrevented) return;
				event.preventDefault();
				event.stopPropagation();
				searchModal.remove();
			});
			document.body.addEventListener('keydown', closeSearchModal);
			try {
				await act(async () => {
					document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
				});
				expect(closeSearchModal).toHaveBeenCalledTimes(1);
				expect(document.body.contains(searchModal)).toBe(false);
				expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull();
				expect(findCapRes(81)).toBeUndefined();
			} finally {
				document.body.removeEventListener('keydown', closeSearchModal);
				searchModal.remove();
			}

			// Next Escape (with only the ancestor .mz-modal-root present) cancels the consent dialog.
			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect((await expectCapRes(81)).status).toBe(CapStatus.PERMISSION_DENIED);
			expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
			expect(onOuterModalClose).not.toHaveBeenCalled();

			// 2. Sibling [data-mz-portal-modal="true"] over voice consent dialog and over in-app MODAL overlay.
			const modalCommit = new Uint8Array(24 + 17 + 15);
			const mv = new DataView(modalCommit.buffer);
			mv.setUint32(0, COMMIT_MAGIC, true);
			mv.setUint16(4, PROTOCOL_VERSION, true);
			mv.setUint16(6, 0, true);
			mv.setUint32(8, 2, true);
			mv.setUint32(12, 0, true);
			mv.setUint32(16, modalCommit.byteLength, true);
			mv.setUint32(20, 2, true);
			let mp = 24;
			modalCommit[mp] = Opcode.CREATE_NODE;
			mv.setUint16(mp + 1, 14, true);
			mv.setUint32(mp + 3, 21, true);
			mv.setUint16(mp + 7, NodeKind.MODAL, true);
			mv.setUint32(mp + 9, 0, true);
			mv.setUint32(mp + 13, 1, true);
			mp += 17;
			modalCommit[mp] = Opcode.PATCH_PROPS;
			mv.setUint16(mp + 1, 12, true);
			mv.setUint32(mp + 3, 21, true);
			mv.setUint16(mp + 7, 1, true);
			mv.setUint16(mp + 9, PropId.OPEN, true);
			modalCommit[mp + 11] = TypeTag.BOOL;
			mv.setUint16(mp + 12, 1, true);
			modalCommit[mp + 14] = 1;
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:commit', payload: modalCommit } })
				);
			});
			expect(shadowHost?.getAttribute('data-capp-overlay-open')).toBe('true');

			const g2 = await nextGesture();
			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: {
							type: 'mezon:capp:cap-call',
							payload: encodeCapCall(82, CapId.MEDIA, 5, { roomKey: 'portal-room', audio: true, video: false }, g2)
						}
					})
				);
			});
			await waitFor(() => expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull());

			const portalModal = document.createElement('div');
			portalModal.setAttribute('data-mz-portal-modal', 'true');
			document.body.appendChild(portalModal);
			try {
				await act(async () => {
					document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
				});
				expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).not.toBeNull();
				expect(shadowHost?.getAttribute('data-capp-overlay-open')).toBe('true');
				expect(findCapRes(82)).toBeUndefined();
			} finally {
				portalModal.remove();
			}

			// After portal modal closes: 1st Escape dismisses consent, 2nd (with portal modal open) is skipped, 3rd dismisses in-app modal.
			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect((await expectCapRes(82)).status).toBe(CapStatus.PERMISSION_DENIED);
			expect(ancestorModalRoot.querySelector('[data-testid="capp-private-voice-consent-dialog"]')).toBeNull();
			expect(shadowHost?.getAttribute('data-capp-overlay-open')).toBe('true');

			const portalModal2 = document.createElement('div');
			portalModal2.setAttribute('data-mz-portal-modal', 'true');
			document.body.appendChild(portalModal2);
			try {
				await act(async () => {
					document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
				});
				expect(shadowHost?.getAttribute('data-capp-overlay-open')).toBe('true');
			} finally {
				portalModal2.remove();
			}

			await act(async () => {
				document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
			});
			expect(shadowHost?.getAttribute('data-capp-overlay-open')).toBeNull();
			expect(onOuterModalClose).not.toHaveBeenCalled();
		} finally {
			unmount?.();
			window.removeEventListener('keydown', outerModalKeyDown);
			ancestorModalRoot.remove();
		}
	});

	it('isolates sfu_voice_room when sfu_remote_video is false: omits sfu_remote_video and ignores same-clan/same-channel normal calls', async () => {
		clearCappRemoteVideoState();
		try {
			const trackObj = { id: 'global-cam-track' } as unknown as MediaStreamTrack;
			publishCappRemoteVideoState({
				callActive: true,
				clanId: 'clan-1',
				roomId: 'chan-iso',
				entries: [
					{
						peerKey: 'peer-global',
						displayName: 'Global Caller',
						source: 'camera',
						enabled: true,
						muted: false,
						track: trackObj
					}
				]
			});

			const mza = makeTestMza('console.log("voice-only");', 0, {
				sfu_voice_room: true,
				sfu_remote_video: false
			});
			global.fetch = jest.fn(async () => ({
				ok: true,
				status: 200,
				arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
			})) as unknown as typeof fetch;

			const { container, unmount } = render(
				<CappHostView
					appChannel={{ app_id: 'app-iso', channel_id: 'chan-iso', clan_id: 'clan-1' }}
					bundleUrl="https://cdn.mezon.ai/apps/voice-only.mza"
				/>
			);
			const iframe = await waitFor(() => {
				const el = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
				expect(el).not.toBeNull();
				return el!;
			});
			const sent: Array<{ type: string; payload: Uint8Array }> = [];
			Object.defineProperty(iframe.contentWindow, 'postMessage', {
				value: (msg: { type: string; payload: Uint8Array }) => sent.push(msg),
				configurable: true
			});

			await act(async () => {
				window.dispatchEvent(new MessageEvent('message', { source: iframe.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
			});
			const initMsg = sent.find((m) => m.type === 'mezon:capp:init') as unknown as {
				type: string;
				payload: { supportedFeatures: string[] };
			};
			expect(initMsg.payload.supportedFeatures).toContain('sfu_voice_room');
			expect(initMsg.payload.supportedFeatures).not.toContain('sfu_remote_video');

			await act(async () => {
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(61, CapId.MEDIA, 3, {}) }
					})
				);
				window.dispatchEvent(
					new MessageEvent('message', {
						source: iframe.contentWindow,
						data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(62, CapId.MEDIA, 4, {}) }
					})
				);
			});

			const findCapRes = (reqId: number) =>
				sent
					.filter(isCapMsgPayload)
					.map((m) => decodeHostControlMessage(m.payload))
					.find((m) => m.reqId === reqId);

			await waitFor(() => {
				expect(findCapRes(61)).toBeDefined();
				expect(findCapRes(62)).toBeDefined();
			});

			expect(findCapRes(61)?.status).toBe(CapStatus.OK);
			expect(findCapRes(61)?.payload).toEqual({ callActive: false, tracks: [] });

			expect(findCapRes(62)?.status).toBe(CapStatus.OK);
			expect(findCapRes(62)?.payload).toEqual({ subscribed: true, snapshot: { callActive: false, tracks: [] } });
			unmount();
		} finally {
			clearCappRemoteVideoState();
		}
	});

	it('fails closed on non-MZA bundles or bad signatures, injects stage CSP without retained flash, and enforces channel reload & scoped IDs', async () => {
		// Non-MZA HTML response must fail closed (never downgrade to legacy webview)
		const htmlBytes = new TextEncoder().encode('<!doctype html><html><body>legacy</body></html>');
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => htmlBytes.buffer.slice(htmlBytes.byteOffset, htmlBytes.byteOffset + htmlBytes.byteLength)
		})) as unknown as typeof fetch;

		const nonMzaView = render(
			<CappHostView appChannel={{ app_id: 'app-bad', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/bad.mza" />
		);
		await waitFor(() => {
			expect(nonMzaView.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('missing MZA1 magic header');
			expect(nonMzaView.container.querySelector('iframe')).toBeNull();
		});
		nonMzaView.unmount();

		// Invalid Ed25519 signature must fail closed
		const mzaBadSig = makeTestMza('console.log("x");');
		mzaBadSig[mzaBadSig.byteLength - 196 + 25] ^= 0x55;
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaBadSig.buffer.slice(mzaBadSig.byteOffset, mzaBadSig.byteOffset + mzaBadSig.byteLength)
		})) as unknown as typeof fetch;

		const badSigView = render(
			<CappHostView appChannel={{ app_id: 'app-sig', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/bad-sig.mza" />
		);
		await waitFor(() => {
			expect(badSigView.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('signature verification failed');
			expect(badSigView.container.querySelector('iframe')).toBeNull();
		});
		badSigView.unmount();

		// WebView .mza bundles must fail closed and never mount an iframe
		const stageMza = makeTestMza(
			'<html><head><title>Stage</title></head><body><h1>Stage Game</h1></body></html>',
			0,
			{},
			{ ui_mode: 'webview', entry: 'dist/index.html', webview: { presentation: 'stage', webgl: false } }
		);
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => stageMza.buffer.slice(stageMza.byteOffset, stageMza.byteOffset + stageMza.byteLength)
		})) as unknown as typeof fetch;

		const stageView = render(
			<CappHostView appChannel={{ app_id: 'app-stage', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/stage.mza" />
		);
		await waitFor(() => {
			expect(stageView.container.querySelector('[data-testid="capp-error"]')?.textContent).toMatch(/ui_mode/i);
			expect(stageView.container.querySelector('iframe')).toBeNull();
		});
		stageView.unmount();

		// Channel switch with same bundleUrl & userId must issue fresh mezon:capp:init with updated channelId & chat_card_post feature
		const mzaChat = makeTestMza('console.log("chat");', 0, { chat_card_post: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaChat.buffer.slice(mzaChat.byteOffset, mzaChat.byteOffset + mzaChat.byteLength)
		})) as unknown as typeof fetch;

		const channelView = render(
			<CappHostView appChannel={{ app_id: 'app-chat', channel_id: 'chan-one' }} bundleUrl="https://cdn.mezon.ai/apps/chat.mza" />
		);
		const iframeA = (await waitFor(() => {
			const el = channelView.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		})) as HTMLIFrameElement;
		const postA = jest.fn();
		Object.defineProperty(iframeA.contentWindow, 'postMessage', { value: postA, configurable: true });
		act(() => {
			window.dispatchEvent(new MessageEvent('message', { source: iframeA.contentWindow, data: { type: 'mezon:capp:sandbox-ready' } }));
		});
		expect(postA).toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'mezon:capp:init',
				payload: expect.objectContaining({
					channelId: sha256Hex('ai.mezon.test-host:chan-one'),
					supportedFeatures: ['surface2d', 'chat_card_post']
				})
			}),
			'*'
		);

		channelView.rerender(
			<CappHostView appChannel={{ app_id: 'app-chat', channel_id: 'chan-two' }} bundleUrl="https://cdn.mezon.ai/apps/chat.mza" />
		);
		await waitFor(() => {
			const iframeB = channelView.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(iframeB).not.toBeNull();
			expect(iframeB).not.toBe(iframeA);
		});
	});

	it('hardens CapId.AUTH(1), expired auth_date, concurrent forceRefresh, CapId.NET duplicate reqId/cap-call cancel, CapId.KV listKeys/usageBytes, and scoped video isolation', async () => {
		clearCappRemoteVideoState();
		const mza = makeTestMza('console.log("sec");', 0, {
			auth_audiences: ['https://app.example.com'],
			network_allowlist: ['https://api.example.com'],
			sfu_remote_video: true
		});
		let pendingResolve!: (res: Response) => void;
		global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input.toString();
			if (url.endsWith('.mza')) {
				return {
					ok: true,
					status: 200,
					arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
				} as unknown as Response;
			}
			return await new Promise<Response>((resolve, reject) => {
				pendingResolve = resolve;
				init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
			});
		}) as unknown as typeof fetch;

		let authCalls = 0;
		const freshDate = Math.floor(Date.now() / 1000);
		let returnExpired = true;
		mockDispatchImpl = jest.fn(() => ({
			unwrap: async () => {
				authCalls += 1;
				return {
					web_app_data: `query_id=q-${authCalls}&user=%7B%22id%22%3A%22user-1%22%7D&auth_date=${returnExpired ? 1700000000 : freshDate}&hash=abc`
				};
			}
		}));

		// Publish remote video in clan-other -> MUST NOT leak into clan-1 CappHostView
		publishCappRemoteVideoState({
			callActive: true,
			clanId: 'clan-other',
			roomId: 'chan-sec',
			entries: [{ peerKey: 'peer-x', displayName: 'Mallory', source: 'camera', enabled: true, muted: false, track: null }]
		});

		const onGetAuthToken = jest.fn(async (_aud: string) => 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1MSJ9.sig');
		const first = render(
			<CappHostView
				appChannel={{ app_id: 'app-sec', channel_id: 'chan-sec', clan_id: 'clan-1' }}
				bundleUrl="https://cdn.mezon.ai/apps/sec.mza"
			/>
		);
		const iframe1 = await waitFor(() => {
			const el = first.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const sent1: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe1.contentWindow, 'postMessage', {
			value: (m: { type: string; payload: Uint8Array }) => sent1.push(m),
			configurable: true
		});

		// CapId.AUTH(1) without onGetAuthToken never returns raw web_app_data
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(1, CapId.AUTH, 1, { audience: 'https://app.example.com' }) }
				})
			);
			// Expired auth_date in CapId.AUTH(2) rejects cleanly
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(2, CapId.AUTH, 2, {}) }
				})
			);
		});
		await waitFor(() => expect(sent1.filter(isCapMsgPayload).length).toBeGreaterThanOrEqual(2));
		expect(
			decodeHostControlMessage(sent1.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 1)!.payload).status
		).toBe(CapStatus.HOST_ERROR);
		expect(
			decodeHostControlMessage(sent1.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 2)!.payload).status
		).toBe(CapStatus.HOST_ERROR);

		// Concurrent forceRefresh=true deduplicates into single RPC
		returnExpired = false;
		authCalls = 0;
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(3, CapId.AUTH, 2, { forceRefresh: true }) }
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(4, CapId.AUTH, 2, { forceRefresh: true }) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 3)).toBe(true);
			expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 4)).toBe(true);
		});
		expect(authCalls).toBe(1);

		// CapId.KV listKeys (method 4) & usageBytes (method 5)
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(5, CapId.KV, 2, { key: 'a', value: '123' }) }
				})
			);
		});
		await waitFor(() => expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 5)).toBe(true));
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(6, CapId.KV, 4, { prefix: 'a' }) }
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(7, CapId.KV, 5, {}) }
				})
			);
		});
		await waitFor(() => {
			expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 6)).toBe(true);
			expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 7)).toBe(true);
		});
		expect(
			decodeHostControlMessage(sent1.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 6)!.payload).payload
		).toEqual(['a']);
		expect(
			decodeHostControlMessage(sent1.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 7)!.payload).payload
		).toBe(4);

		// Remote video from clan-other is blocked from clan-1 CappHostView
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(8, CapId.MEDIA, 4, {}) }
				})
			);
		});
		await waitFor(() => expect(sent1.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 8)).toBe(true));
		expect(
			decodeHostControlMessage(sent1.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 8)!.payload).payload
		).toEqual({
			subscribed: true,
			snapshot: {
				callActive: false,
				tracks: []
			}
		});

		// Duplicate in-flight CapId.NET reqId rejected cleanly & CAP_CANCEL inside cap-call cancels active request
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(9, CapId.NET, 1, { url: 'https://api.example.com/slow' }) }
				})
			);
			await Promise.resolve();
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(9, CapId.NET, 1, { url: 'https://api.example.com/slow2' }) }
				})
			);
			await Promise.resolve();
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe1.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCancel(9) }
				})
			);
		});
		await waitFor(() =>
			expect(sent1.filter((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 9).length).toBeGreaterThanOrEqual(2)
		);
		const req9Results = sent1
			.filter((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 9)
			.map((m) => decodeHostControlMessage(m.payload));
		expect(req9Results.some((r) => r.status === CapStatus.INVALID_ARGS)).toBe(true);
		expect(req9Results.some((r) => r.status === CapStatus.HOST_ERROR)).toBe(true);
		pendingResolve?.({ status: 200, type: 'basic', headers: new Headers(), text: async () => '' } as unknown as Response);
		first.unmount();

		// CapId.AUTH(1) succeeds when onGetAuthToken delegate is supplied
		const second = render(
			<CappHostView
				appChannel={{ app_id: 'app-sec', channel_id: 'chan-sec', clan_id: 'clan-1' }}
				bundleUrl="https://cdn.mezon.ai/apps/sec.mza"
				onGetAuthToken={onGetAuthToken}
			/>
		);
		const iframe2 = await waitFor(() => {
			const el = second.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const sent2: Array<{ type: string; payload: Uint8Array }> = [];
		Object.defineProperty(iframe2.contentWindow, 'postMessage', {
			value: (m: { type: string; payload: Uint8Array }) => sent2.push(m),
			configurable: true
		});
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe2.contentWindow,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(10, CapId.AUTH, 1, { audience: 'https://app.example.com' }) }
				})
			);
		});
		await waitFor(() => expect(sent2.some((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 10)).toBe(true));
		expect(decodeHostControlMessage(sent2.find((m) => isCapMsgPayload(m) && decodeHostControlMessage(m.payload).reqId === 10)!.payload)).toEqual({
			type: ControlMsgType.CAP_RESULT,
			reqId: 10,
			status: CapStatus.OK,
			payload: 'eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1MSJ9.sig'
		});
		expect(onGetAuthToken).toHaveBeenCalledWith('https://app.example.com');
	});

	it('terminates sandbox on second frame load, duplicate sandbox-ready, or non-opaque message origin', async () => {
		const mza = makeTestMza('console.log("nav-guard");', 0, { chat_card_post: true });
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		// Case 1: 1st load succeeds, 2nd load terminates app & ignores subsequent messages
		const v1 = render(<CappHostView appChannel={{ app_id: 'app-nav-1', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/nav1.mza" />);
		const iframe1 = await waitFor(() => {
			const el = v1.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const sent1: Array<{ type: string; payload: Uint8Array }> = [];
		const win1 = { postMessage: (m: { type: string; payload: Uint8Array }) => sent1.push(m) };
		Object.defineProperty(iframe1, 'contentWindow', { value: win1, configurable: true });

		await act(async () => {
			window.dispatchEvent(new MessageEvent('message', { source: win1 as unknown as Window, data: { type: 'mezon:capp:sandbox-ready' } }));
			await new Promise((r) => setTimeout(r, 20));
		});
		expect(v1.container.querySelector('[data-testid="capp-error"]')).toBeNull();

		// Subsequent navigation triggers second frame load -> terminates app & disables bridge
		await act(async () => {
			fireEvent.load(iframe1);
		});
		await waitFor(() => {
			expect(v1.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('navigated unexpectedly');
		});
		const sentBefore = sent1.length;
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: win1 as unknown as Window,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(90, CapId.CHAT, 1, {}) }
				})
			);
		});
		expect(sent1.length).toBe(sentBefore);
		v1.unmount();

		// Case 2: duplicate sandbox-ready terminates sandbox
		const v2 = render(<CappHostView appChannel={{ app_id: 'app-nav-2', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/nav2.mza" />);
		const iframe2 = await waitFor(() => {
			const el = v2.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const win2 = { postMessage: jest.fn() };
		Object.defineProperty(iframe2, 'contentWindow', { value: win2, configurable: true });
		await act(async () => {
			window.dispatchEvent(new MessageEvent('message', { source: win2 as unknown as Window, data: { type: 'mezon:capp:sandbox-ready' } }));
			await new Promise((r) => setTimeout(r, 20));
		});
		expect(v2.container.querySelector('[data-testid="capp-error"]')).toBeNull();
		await act(async () => {
			window.dispatchEvent(new MessageEvent('message', { source: win2 as unknown as Window, data: { type: 'mezon:capp:sandbox-ready' } }));
		});
		await waitFor(() => {
			expect(v2.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('reloaded unexpectedly');
		});
		v2.unmount();

		// Case 3: non-opaque origin from sandbox frame terminates app
		const v3 = render(<CappHostView appChannel={{ app_id: 'app-nav-3', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/nav3.mza" />);
		const iframe3 = await waitFor(() => {
			const el = v3.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const win3 = { postMessage: jest.fn() };
		Object.defineProperty(iframe3, 'contentWindow', { value: win3, configurable: true });
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					origin: 'https://evil.example',
					source: win3 as unknown as Window,
					data: { type: 'mezon:capp:sandbox-ready' }
				})
			);
		});
		await waitFor(() => {
			expect(v3.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('unexpected origin');
		});
		v3.unmount();

		// Case 4: inner frame navigation/reload reported by outer relay terminates app & disables bridge
		const v4 = render(<CappHostView appChannel={{ app_id: 'app-nav-4', channel_id: 'chan-1' }} bundleUrl="https://cdn.mezon.ai/apps/nav4.mza" />);
		const iframe4 = await waitFor(() => {
			const el = v4.container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});
		const sent4: Array<{ type: string; payload: Uint8Array }> = [];
		const win4 = { postMessage: (m: { type: string; payload: Uint8Array }) => sent4.push(m) };
		Object.defineProperty(iframe4, 'contentWindow', { value: win4, configurable: true });
		await act(async () => {
			window.dispatchEvent(new MessageEvent('message', { source: win4 as unknown as Window, data: { type: 'mezon:capp:sandbox-ready' } }));
			await new Promise((r) => setTimeout(r, 20));
		});
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: win4 as unknown as Window,
					data: { type: 'mezon:capp:sandbox-navigated', payload: { reason: 'inner-reload' } }
				})
			);
		});
		await waitFor(() => {
			expect(v4.container.querySelector('[data-testid="capp-error"]')?.textContent).toContain('navigated unexpectedly');
		});
		const sent4Before = sent4.length;
		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: win4 as unknown as Window,
					data: { type: 'mezon:capp:cap-call', payload: encodeCapCall(91, CapId.CHAT, 1, {}) }
				})
			);
		});
		expect(sent4.length).toBe(sent4Before);
		v4.unmount();
	});

	it('syncOrder moves only out-of-place children, preserving input focus and DOM nodes when appending siblings', () => {
		const container = document.createElement('div');
		document.body.appendChild(container);
		try {
			const renderer = new CappShadowRenderer(container, { sendControlMessage: () => undefined });
			const buildPkt = (seq: number, ops: Uint8Array[]) => {
				const bodyLen = ops.reduce((s, o) => s + o.byteLength, 0);
				const out = new Uint8Array(24 + bodyLen);
				const dv = new DataView(out.buffer);
				dv.setUint32(0, COMMIT_MAGIC, true);
				dv.setUint16(4, PROTOCOL_VERSION, true);
				dv.setUint16(6, 0, true);
				dv.setUint32(8, seq, true);
				dv.setUint32(12, 0, true);
				dv.setUint32(16, 24 + bodyLen, true);
				dv.setUint32(20, ops.length, true);
				let off = 24;
				for (const op of ops) {
					out.set(op, off);
					off += op.byteLength;
				}
				return out;
			};
			const mkCreate = (nodeId: number, kind: number, parentId: number, index: number) => {
				const op = new Uint8Array(17);
				const dv = new DataView(op.buffer);
				op[0] = Opcode.CREATE_NODE;
				dv.setUint16(1, 14, true);
				dv.setUint32(3, nodeId, true);
				dv.setUint16(7, kind, true);
				dv.setUint32(9, parentId, true);
				dv.setUint32(13, index, true);
				return op;
			};
			const mkReorder = (parentId: number, childIds: number[]) => {
				const op = new Uint8Array(11 + childIds.length * 4);
				const dv = new DataView(op.buffer);
				op[0] = Opcode.REORDER_CHILDREN;
				dv.setUint16(1, 8 + childIds.length * 4, true);
				dv.setUint32(3, parentId, true);
				dv.setUint32(7, childIds.length, true);
				childIds.forEach((id, i) => dv.setUint32(11 + i * 4, id, true));
				return op;
			};

			renderer.applyCommit(
				buildPkt(1, [mkCreate(1, NodeKind.COLUMN, 0, 0), mkCreate(2, NodeKind.INPUT, 1, 0), mkCreate(3, NodeKind.TEXT, 1, 1)])
			);
			const colEl = renderer.getElement(1)!;
			const inputEl = renderer.getElement(2) as HTMLInputElement;
			inputEl.focus();
			expect(container.shadowRoot?.activeElement).toBe(inputEl);

			const appendSpy = jest.spyOn(colEl, 'appendChild');
			const insertSpy = jest.spyOn(colEl, 'insertBefore');

			// Appending a new sibling (node 4) must only insert node 4, never moving inputEl
			renderer.applyCommit(buildPkt(2, [mkCreate(4, NodeKind.TEXT, 1, 2)]));
			const text4El = renderer.getElement(4)!;
			expect(appendSpy).not.toHaveBeenCalled();
			expect(insertSpy).toHaveBeenCalledTimes(1);
			expect(insertSpy).toHaveBeenCalledWith(text4El, null);
			expect(container.shadowRoot?.activeElement).toBe(inputEl);
			expect(Array.from(colEl.children).map((el) => Number((el as HTMLElement).dataset.nodeId))).toEqual([2, 3, 4]);

			insertSpy.mockClear();
			// Moving node 4 to the front ([4, 2, 3]) only moves node 4 before inputEl, keeping inputEl in place
			renderer.applyCommit(buildPkt(3, [mkReorder(1, [4, 2, 3])]));
			expect(insertSpy).toHaveBeenCalledTimes(1);
			expect(insertSpy).toHaveBeenCalledWith(text4El, inputEl);
			expect(Array.from(colEl.children).map((el) => Number((el as HTMLElement).dataset.nodeId))).toEqual([4, 2, 3]);
			renderer.destroy();
		} finally {
			container.remove();
		}
	});

	it('provides localized cappPrivateVoice strings and placeholders across all 16 locales', () => {
		const langRoot = path.resolve(__dirname, '../../../../../../../libs/translations/src/languages');
		const langs = fs.readdirSync(langRoot).filter((name) => fs.statSync(path.join(langRoot, name)).isDirectory());
		expect(langs.length).toBe(16);

		const leafExpectations: Array<[string, string[]]> = [
			['title', []],
			['inRoom', ['{{count}}']],
			['camOn', []],
			['screenOn', []],
			['mute', []],
			['unmute', []],
			['muteAriaLabel', []],
			['leave', []],
			['leaveAriaLabel', []],
			['toggleMicFailed', []],
			['leaveFailed', []],
			['consent.joinTitle', []],
			['consent.micTitle', []],
			['consent.cameraTitle', []],
			['consent.joinDescription', ['{{appName}}', '{{roomKey}}', '{{access}}']],
			['consent.micDescription', ['{{appName}}', '{{roomKey}}']],
			['consent.micDescriptionNoRoom', ['{{appName}}']],
			['consent.cameraDescription', ['{{appName}}', '{{roomKey}}']],
			['consent.cameraDescriptionNoRoom', ['{{appName}}']],
			['consent.accessMicAndCamera', []],
			['consent.accessMic', []],
			['consent.accessCamera', []],
			['consent.accessListenOnly', []],
			['consent.cancel', []],
			['consent.allowJoin', []],
			['consent.allowMic', []],
			['consent.allowCamera', []]
		];

		for (const lang of langs) {
			const json = JSON.parse(fs.readFileSync(path.join(langRoot, lang, 'channelVoice.json'), 'utf8')) as {
				cappPrivateVoice?: Record<string, unknown>;
			};
			expect(json.cappPrivateVoice).toBeDefined();
			for (const [dotPath, placeholders] of leafExpectations) {
				const val = dotPath.split('.').reduce<unknown>((acc, part) => {
					if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
						return (acc as Record<string, unknown>)[part];
					}
					return undefined;
				}, json.cappPrivateVoice);
				expect(typeof val).toBe('string');
				expect((val as string).trim().length).toBeGreaterThan(0);
				for (const ph of placeholders) {
					expect(val).toContain(ph);
				}
			}
		}
	});

	it('shows error UI when capp_mount fails even after emitting a first commit', async () => {
		const mzaBytes = makeTestMza('console.log("mount-fail");');
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mzaBytes.buffer.slice(mzaBytes.byteOffset, mzaBytes.byteOffset + mzaBytes.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-mount-err', channel_id: 'chan-mount-err', app_url: 'https://cdn.mezon.ai/apps/mount-err.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/mount-err.mza" />);

		const iframe = await waitFor(() => {
			const el = container.querySelector('iframe[title="capp-sandbox-ai.mezon.test-host"]') as HTMLIFrameElement | null;
			expect(el).not.toBeNull();
			return el!;
		});

		const commitPkt = new Uint8Array(24 + 1 + 1 + 4 + 1 + 4 + 4);
		const cv = new DataView(commitPkt.buffer);
		cv.setUint32(0, 0x4d5a5549, true); // COMMIT_MAGIC
		cv.setUint16(4, 1, true); // PROTOCOL_VERSION
		cv.setUint16(6, 0, true); // flags
		cv.setUint32(8, 1, true); // commitSeq = 1
		cv.setUint32(12, 0, true); // baseSeq = 0
		cv.setUint32(16, 1, true); // opCount = 1
		cv.setUint32(20, 0, true); // stringTableLen = 0
		let off = 24;
		commitPkt[off++] = 0x01; // CREATE_NODE
		cv.setUint32(off, 1, true); // nodeId = 1
		off += 4;
		commitPkt[off++] = 0; // NodeKind.ROOT = 0
		cv.setUint32(off, 0, true); // parentId = 0
		off += 4;
		cv.setUint32(off, 0, true); // index = 0

		await act(async () => {
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:commit', payload: commitPkt }
				})
			);
			window.dispatchEvent(
				new MessageEvent('message', {
					source: iframe.contentWindow,
					data: { type: 'mezon:capp:runtime-error', payload: { message: 'trap in capp_mount', mounted: false } }
				})
			);
		});

		await waitFor(() => {
			const errEl = container.querySelector('[data-testid="capp-error"]');
			expect(errEl).not.toBeNull();
			expect(errEl?.textContent).toContain('trap in capp_mount');
		});
	});

	it('runs retained Wasm in a host-managed Worker and terminates an infinite loop via watchdog without freezing main thread', async () => {
		const bootstrapSource = fs.readFileSync(path.resolve(__dirname, '../../../../assets/capp-sandbox-bootstrap.js'), 'utf8');
		const encodeSec = (id: number, body: number[]) => [id, body.length, ...body];
		const encName = (s: string) => {
			const b = Array.from(new TextEncoder().encode(s));
			return [b.length, ...b];
		};
		const loopWasm = new Uint8Array([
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
			...encodeSec(10, [3, 4, 0, 0x41, 0x08, 0x0b, 7, 0, 0x03, 0x40, 0x0c, 0x00, 0x0b, 0x0b, 2, 0, 0x0b])
		]);

		const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
		const pubDer = publicKey.export({ format: 'der', type: 'spki' });
		const pubHex = pubDer.subarray(pubDer.length - 32).toString('hex');
		const keyId = crypto.createHash('sha256').update(Buffer.from(pubHex, 'hex')).digest().subarray(0, 16);
		const manifestBuf = Buffer.from(
			JSON.stringify({
				id: 'ai.mezon.worker-loop',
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
			}),
			'utf8'
		);
		const pathBuf = Buffer.from('dist/app.wasm', 'utf8');
		const manifestOffset = 24;
		const tocOffset = manifestOffset + 4 + manifestBuf.length;
		const chunkOffset = tocOffset + 4 + 2 + pathBuf.length + 49;
		const trailerOffset = chunkOffset + loopWasm.byteLength;
		const mza = Buffer.alloc(trailerOffset + 196);
		mza.writeUInt32LE(MZA_MAGIC, 0);
		mza.writeUInt16LE(1, 4);
		mza.writeBigUInt64LE(BigInt(manifestOffset), 8);
		mza.writeBigUInt64LE(BigInt(tocOffset), 16);
		mza.writeUInt32LE(manifestBuf.length, manifestOffset);
		manifestBuf.copy(mza, manifestOffset + 4);
		mza.writeUInt32LE(1, tocOffset);
		mza.writeUInt16LE(pathBuf.length, tocOffset + 4);
		pathBuf.copy(mza, tocOffset + 6);
		const mp = tocOffset + 6 + pathBuf.length;
		mza.writeBigUInt64LE(BigInt(chunkOffset), mp);
		mza.writeUInt32LE(loopWasm.byteLength, mp + 8);
		mza.writeUInt32LE(loopWasm.byteLength, mp + 12);
		mza.writeUInt8(0, mp + 16);
		crypto
			.createHash('sha256')
			.update(loopWasm)
			.digest()
			.copy(mza, mp + 17);
		Buffer.from(loopWasm).copy(mza, chunkOffset);
		const digest = crypto.createHash('sha256').update(mza.subarray(0, chunkOffset)).digest();
		const sig = crypto.sign(null, digest, privateKey);
		mza.writeUInt32LE(MZA_TRAILER_MAGIC, trailerOffset);
		keyId.copy(mza, trailerOffset + 4);
		sig.copy(mza, trailerOffset + 20);
		keyId.copy(mza, trailerOffset + 84);
		sig.copy(mza, trailerOffset + 100);
		digest.copy(mza, trailerOffset + 164);

		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => mza.buffer.slice(mza.byteOffset, mza.byteOffset + mza.byteLength)
		})) as unknown as typeof fetch;

		const terminatedCalls: number[] = [];
		const originalWorker = (globalThis as { Worker?: unknown }).Worker;
		class MockBrowserWorker {
			onmessage: ((ev: { data: unknown }) => void) | null = null;
			onerror: ((ev: { message: string }) => void) | null = null;
			private inner: NodeWorker;
			constructor(_url: string) {
				const wrapper = [
					"const { parentPort } = require('node:worker_threads');",
					'globalThis.postMessage = (msg, transfer) => parentPort.postMessage(msg, transfer);',
					'const __listeners = new Map();',
					'globalThis.addEventListener = (type, fn) => { const list = __listeners.get(type) ?? []; list.push(fn); __listeners.set(type, list); };',
					"parentPort.on('message', (data) => { for (const fn of (__listeners.get('message') ?? [])) fn({ data }); });",
					bootstrapSource
				].join('\n');
				this.inner = new NodeWorker(wrapper, { eval: true });
				this.inner.on('message', (data) => this.onmessage?.({ data }));
				this.inner.on('error', (err) => this.onerror?.({ message: err.message }));
			}
			postMessage(msg: unknown, transfer?: Transferable[]) {
				this.inner.postMessage(msg, transfer as never);
			}
			terminate() {
				terminatedCalls.push(Date.now());
				void this.inner.terminate();
			}
		}
		Object.defineProperty(globalThis, 'Worker', { value: MockBrowserWorker, configurable: true, writable: true });

		try {
			const { container } = render(
				<CappHostView
					appChannel={{ app_id: 'app-worker-loop', channel_id: 'chan-worker', app_url: 'https://cdn.mezon.ai/apps/loop.mza' }}
					bundleUrl="https://cdn.mezon.ai/apps/loop.mza"
					sandboxWatchdogTimeoutMs={80}
					trustConfig={{
						trustedDeveloperKeys: { [keyId.toString('hex')]: pubHex },
						trustedRegistryKeys: { [keyId.toString('hex')]: pubHex }
					}}
				/>
			);

			await waitFor(
				() => {
					const errEl = container.querySelector('[data-testid="capp-error"]');
					expect(errEl).not.toBeNull();
					expect(errEl?.textContent).toContain('watchdog timeout');
				},
				{ timeout: 3000 }
			);
			expect(container.querySelector('iframe')).toBeNull();
			expect(terminatedCalls.length).toBeGreaterThanOrEqual(1);
		} finally {
			if (originalWorker === undefined) delete (globalThis as { Worker?: unknown }).Worker;
			else Object.defineProperty(globalThis, 'Worker', { value: originalWorker, configurable: true, writable: true });
		}
	});
});
