/** @jest-environment jsdom */
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, waitFor } from '@testing-library/react';
import crypto from 'node:crypto';
import type * as NodeUtilModule from 'node:util';
import type * as ReactModule from 'react';
import type { CappHostView as CappHostViewComponent } from './CappHostView';

let mockTheme = 'light';
const mockThemeListeners = new Set<() => void>();
const setMockTheme = (next: string) => {
	mockTheme = next;
	mockThemeListeners.forEach((fn) => fn());
};
let CappHostView: typeof CappHostViewComponent;
let MZA_MAGIC: number;
let MZA_TRAILER_MAGIC: number;

jest.mock(
	'@mezon/store',
	() => ({
		channelAppActions: { generateAppUserHash: jest.fn() },
		selectTheme: () => mockTheme,
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ Loading: () => <div data-testid="loading" /> }), { virtual: true });
jest.mock('react-redux', () => {
	const ReactActual = jest.requireActual<typeof ReactModule>('react');
	return {
		useSelector: (selector: (s: unknown) => unknown) => {
			const [, setTick] = ReactActual.useState(0);
			ReactActual.useEffect(() => {
				const cb = () => setTick((n) => n + 1);
				mockThemeListeners.add(cb);
				return () => {
					mockThemeListeners.delete(cb);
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

describe('CappHostView', () => {
	const originalFetch = global.fetch;

	beforeAll(async () => {
		const { TextDecoder, TextEncoder } = jest.requireActual<typeof NodeUtilModule>('node:util');
		Object.assign(globalThis, { TextDecoder, TextEncoder });
		({ CappHostView } = await import('./CappHostView'));
		({ MZA_MAGIC, MZA_TRAILER_MAGIC } = await import('./cappProtocol'));
	});

	beforeEach(() => {
		mockTheme = 'light';
		mockThemeListeners.clear();
	});

	afterEach(() => {
		global.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	it('executes manifest.entry in the sandbox iframe and updates theme without re-running attachShadow or reloading iframe', async () => {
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
		expect(initialSrcDoc).toContain('window.__ENTRY_RAN__ = true;');
		expect(initialSrcDoc).toContain('__MEZON_CAPP__');
		expect(initialSrcDoc).not.toContain('<body></body>');

		const mountDiv = container.querySelector('[data-capp-id="ai.mezon.test-host"] > div') as HTMLElement;
		expect(mountDiv.getAttribute('data-theme')).toBe('light');

		await act(async () => {
			setMockTheme('dark');
		});

		expect(attachShadowSpy).toHaveBeenCalledTimes(1);
		expect(mountDiv.getAttribute('data-theme')).toBe('dark');
		expect(iframe.getAttribute('srcdoc') ?? iframe.srcdoc).toBe(initialSrcDoc);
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
