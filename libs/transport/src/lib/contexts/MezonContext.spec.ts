import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
	DEFAULT_WS_URL,
	SESSION_STORAGE_KEY,
	extractAndSaveConfig,
	isAllowedHost,
	isAllowedWsUrl,
	resolveConnectWsUrl,
	resolveSessionWsUrl
} from './MezonContext';

jest.mock('mezon-js-protobuf', () => ({}));
jest.mock('mezon-js', () => ({}));
jest.mock('mmn-client-js', () => ({}));

const createMemoryStorage = () => {
	const store = new Map<string, string>();
	return {
		getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
		setItem: (key: string, value: string) => {
			store.set(key, String(value));
		},
		removeItem: (key: string) => {
			store.delete(key);
		},
		clear: () => {
			store.clear();
		}
	};
};

describe('MezonContext ws_url and host allowlist', () => {
	const originalEnv = { ...process.env };
	let storage: ReturnType<typeof createMemoryStorage>;

	beforeEach(() => {
		process.env = { ...originalEnv };
		storage = createMemoryStorage();
		Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
	});

	afterEach(() => {
		process.env = { ...originalEnv };
	});

	it('allows official Mezon hosts and rejects attacker hosts in production config', () => {
		process.env.NX_CHAT_APP_API_GW_HOST = 'gw.mezon.ai';
		process.env.NX_CHAT_APP_API_HOST = 'api.mezon.ai';

		expect(resolveSessionWsUrl({ ws_url: 'sock.mezon.ai' })).toBe('sock.mezon.ai');
		expect(resolveSessionWsUrl({ ws_url: 'sock2.mezon.ai:443' })).toBe('sock2.mezon.ai:443');
		expect(resolveSessionWsUrl({ ws_url: 'sock.mezon.vn' })).toBe('sock.mezon.vn');

		for (const bad of [
			'evil.example',
			'evil.example:4433',
			'mezon.ai.evil.example',
			'mezon.ai@evil.example',
			'sock.mezon.ai/evil',
			'sock.mezon.ai?x=1',
			'wss://sock.mezon.ai',
			'dev-mezon-sock.nccsoft.vn:4433'
		]) {
			expect(isAllowedWsUrl(bad)).toBe(false);
			expect(resolveSessionWsUrl({ ws_url: bad })).toBe(DEFAULT_WS_URL);
			expect(resolveConnectWsUrl({ ws_url: bad })).toBe(DEFAULT_WS_URL);
		}
	});

	it('allows sibling dev socket host under configured dev domain while blocking unrelated hosts', () => {
		process.env.NX_CHAT_APP_API_GW_HOST = 'dev-mezon.nccsoft.vn';
		process.env.NX_CHAT_APP_API_HOST = 'dev-mezon.nccsoft.vn';

		expect(resolveSessionWsUrl({ ws_url: 'dev-mezon-sock.nccsoft.vn:4433' })).toBe('dev-mezon-sock.nccsoft.vn:4433');
		expect(resolveConnectWsUrl({ ws_url: 'dev-mezon-sock.nccsoft.vn:4433' })).toBe('dev-mezon-sock.nccsoft.vn:4433');
		expect(resolveSessionWsUrl({ ws_url: 'evil.example:4433' })).toBe(DEFAULT_WS_URL);
		expect(resolveSessionWsUrl({ ws_url: 'nccsoft.vn.evil.example' })).toBe(DEFAULT_WS_URL);
	});

	it('does not widen allowlist to public multi-label suffixes or other IPv4 addresses', () => {
		process.env.NX_CHAT_APP_API_GW_HOST = 'gw.com.vn';
		process.env.NX_CHAT_APP_API_HOST = '127.0.0.1';

		expect(isAllowedHost('gw.com.vn')).toBe(true);
		expect(isAllowedHost('attacker.com.vn')).toBe(false);
		expect(isAllowedWsUrl('127.0.0.1:4433')).toBe(true);
		expect(isAllowedWsUrl('127.0.0.2:4433')).toBe(false);
	});

	it('rejects untrusted api_url and sanitizes tampered ws_url in extractAndSaveConfig', () => {
		process.env.NX_CHAT_APP_API_GW_HOST = 'dev-mezon.nccsoft.vn';
		process.env.NX_CHAT_APP_API_HOST = 'dev-mezon.nccsoft.vn';
		process.env.NX_CHAT_APP_API_GW_PORT = '8088';

		storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ ws_url: 'evil.example:4433' }));

		expect(extractAndSaveConfig({ api_url: 'https://evil.example:8088', ws_url: 'evil.example:4433' } as never)).toBeNull();

		const saved = extractAndSaveConfig({ api_url: 'https://dev-mezon.nccsoft.vn:7350', ws_url: 'evil.example:4433' } as never);
		expect(saved?.wsUrl).toBe(DEFAULT_WS_URL);
		expect(JSON.parse(storage.getItem(SESSION_STORAGE_KEY) as string).ws_url).toBe(DEFAULT_WS_URL);
	});
});
