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
let mockGenerateAppUserHash = jest.fn((..._args: unknown[]) => ({ type: 'channelApp/generateAppUserHash' }));
let mockDispatchImpl = jest.fn((..._args: unknown[]) => ({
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
let clearInMemoryCappKvForTests: () => void;

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: (...args: unknown[]) => mockGenerateAppUserHash(...args) },
		selectCurrentUserId: () => mockUserId,
		selectSession: () => (mockUserId ? { user_id: mockUserId } : null),
		selectTheme: () => mockTheme,
		useAppDispatch: () => mockDispatchImpl
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Loading: () => <div data-testid="loading" /> }), { virtual: true });
let clearCappRemoteVideoState: (roomId?: string) => void;
let publishCappRemoteVideoState: (next: {
	callActive: boolean;
	roomId: string | null;
	entries: Array<{
		peerKey: string;
		displayName: string;
		source: 'camera' | 'screen';
		enabled: boolean;
		muted: boolean;
		track: MediaStreamTrack | null;
	}>;
}) => void;
let NodeKind: { VIDEO_TILE: number };
let Opcode: { CREATE_NODE: number; PATCH_PROPS: number };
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

function makeTestMza(entrySource: string, codec = 0, extraCaps: Record<string, unknown> = {}): Uint8Array {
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
				sfu_remote_video: false,
				payments: false,
				...extraCaps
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
			TypeTag,
			deriveScopedVideoParticipantId
		} = await import('./cappProtocol'));
		({ clearInMemoryCappKvForTests } = await import('./cappKvStore'));
		({ clearCappRemoteVideoState, publishCappRemoteVideoState } = await import('@mezon/utils'));
	});

	beforeEach(() => {
		mockTheme = 'light';
		mockUserId = 'user-1';
		mockGenerateAppUserHash = jest.fn((..._args: unknown[]) => ({ type: 'channelApp/generateAppUserHash' }));
		mockDispatchImpl = jest.fn((..._args: unknown[]) => ({
			unwrap: async () => ({ web_app_data: '' })
		}));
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
		mockDispatchImpl = jest.fn(() => ({
			unwrap: async () => {
				hashCallCount += 1;
				return {
					web_app_data: `query_id=q-${hashCallCount}&user=%7B%22id%22%3A%22user-1%22%2C%22username%22%3A%22alice%22%2C%22display_name%22%3A%22Alice%22%7D&auth_date=176700000${hashCallCount}&signature=c2ln&hash=h${hashCallCount}`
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
});
