/** @jest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react';
import crypto from 'node:crypto';
import type * as NodeUtilModule from 'node:util';
import type * as ReactModule from 'react';
import type { CappHostView as CappHostViewComponent } from './CappHostView';
import type { CapId as CapIdMap, CapStatus as CapStatusMap, ControlMsgType as ControlMsgTypeMap } from './cappProtocol';

let mockTheme = 'light';
let mockUserId = 'user-1';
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
let clearInMemoryCappKvForTests: () => void;

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: jest.fn() },
		selectCurrentUserId: () => mockUserId,
		selectSession: () => (mockUserId ? { user_id: mockUserId } : null),
		selectTheme: () => mockTheme,
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Loading: () => <div data-testid="loading" /> }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../../libs/utils/src/lib/capp-kv-storage')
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

function makeTestMza(entrySource: string, codec = 0): Uint8Array {
	const enc = new TextEncoder();
	const manifest = enc.encode(
		JSON.stringify({
			id: 'ai.mezon.test-host',
			version: '1.0.0',
			version_code: 1,
			sdk_api_version: 1,
			min_host_version: '2.4.0',
			ui_mode: 'retained',
			entry: 'dist/entry.js',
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
		})
	);
	const entryPath = enc.encode('dist/entry.js');
	const entryBytes = enc.encode(entrySource);
	const tocOffset = 24 + 4 + manifest.byteLength;
	const tocSize = 4 + 2 + entryPath.byteLength + 49;
	const chunksStart = tocOffset + tocSize;
	const total = chunksStart + entryBytes.byteLength + 196;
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
	view.setUint32(pos, entryBytes.byteLength, true);
	pos += 4;
	view.setUint32(pos, entryBytes.byteLength, true);
	pos += 4;
	buf[pos++] = codec;
	buf.set(new Uint8Array(crypto.createHash('sha256').update(entryBytes).digest()), pos);
	buf.set(entryBytes, chunksStart);
	view.setUint32(total - 196, MZA_TRAILER_MAGIC, true);
	return buf;
}

function encodeCapCall(reqId: number, capId: number, methodId: number, payload: unknown): Uint8Array {
	const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
	const buf = new Uint8Array(25 + payloadBytes.byteLength);
	const view = new DataView(buf.buffer);
	view.setUint32(0, CONTROL_MAGIC, true);
	view.setUint8(4, ControlMsgType.CAP_CALL);
	view.setUint32(5, reqId, true);
	view.setUint16(9, capId, true);
	view.setUint16(11, methodId, true);
	view.setBigUint64(13, 0n, true);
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

	beforeAll(async () => {
		const { TextDecoder, TextEncoder } = jest.requireActual<typeof NodeUtilModule>('node:util');
		Object.assign(globalThis, { TextDecoder, TextEncoder });
		({ CappHostView } = await import('./CappHostView'));
		({ MZA_MAGIC, MZA_TRAILER_MAGIC, CONTROL_MAGIC, ControlMsgType, CapId, CapStatus } = await import('./cappProtocol'));
		({ clearInMemoryCappKvForTests } = await import('./cappKvStore'));
	});

	beforeEach(() => {
		mockTheme = 'light';
		mockUserId = 'user-1';
		mockStateListeners.clear();
		clearInMemoryCappKvForTests();
	});

	afterEach(() => {
		global.fetch = originalFetch;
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
					entrySource: 'window.__ENTRY_RAN__ = true;',
					isModule: false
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

	it('catches compressed bundle entry validation errors in load() instead of crashing render', async () => {
		const compressedMza = makeTestMza('console.log("zstd");', 1);
		global.fetch = jest.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => compressedMza.buffer.slice(compressedMza.byteOffset, compressedMza.byteOffset + compressedMza.byteLength)
		})) as unknown as typeof fetch;

		const appChannel = { app_id: 'app-2', channel_id: 'chan-2', app_url: 'https://cdn.mezon.ai/apps/compressed.mza' };
		const { container } = render(<CappHostView appChannel={appChannel} bundleUrl="https://cdn.mezon.ai/apps/compressed.mza" />);

		await waitFor(() => {
			expect(container.textContent).toContain('Failed to load Capp bundle:');
			expect(container.textContent).toContain('Zstd decompression');
		});
	});
});
