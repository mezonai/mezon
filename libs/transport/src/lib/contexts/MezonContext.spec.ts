import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createElement, useContext } from 'react';
import { socketState } from '../socketState';
import type { MezonContextValue } from './MezonContext';
import {
	DEFAULT_WS_URL,
	MezonContext,
	MezonContextProvider,
	SESSION_STORAGE_KEY,
	extractAndSaveConfig,
	isAllowedHost,
	isAllowedWsUrl,
	resolveConnectWsUrl,
	resolveSessionWsUrl
} from './MezonContext';

const { create } = jest.requireActual<{ create: (element: unknown) => unknown }>('react-test-renderer');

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

describe('logOutMezon', () => {
	const jwt = (expiresInS: number) =>
		`header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expiresInS })).toString('base64url')}.signature`;
	const freshToken = jwt(600);
	const expiredToken = jwt(-600);
	const refreshToken = jwt(30 * 24 * 60 * 60);
	let session: { token: string; refresh_token?: string; session_id: string };
	let calls: string[];
	let sessionLogout: jest.Mock<(...args: unknown[]) => Promise<boolean>>;
	let disconnect: jest.Mock<(fireDisconnectEvent?: boolean) => void>;

	const renderMezon = () => {
		let value: MezonContextValue | undefined;
		const Capture = () => {
			value = useContext(MezonContext);
			return null;
		};
		create(createElement(MezonContextProvider, { mezon: {} as never, children: createElement(Capture) }));
		const mezon = value as MezonContextValue;
		mezon.clientRef.current = { sessionLogout, disconnect } as never;
		mezon.sessionRef.current = session as never;
		return mezon;
	};

	beforeEach(() => {
		session = { token: freshToken, refresh_token: refreshToken, session_id: 'session-123' };
		calls = [];
		sessionLogout = jest.fn(async () => {
			calls.push('sessionLogout');
			return true;
		});
		disconnect = jest.fn((fireDisconnectEvent?: boolean) => {
			calls.push(`disconnect:${String(fireDisconnectEvent)}`);
		});
		Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true });
		socketState.status = 'connected';
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('revokes the session on the server before it closes the socket', async () => {
		const mezon = renderMezon();

		await mezon.logOutMezon('user', 'desktop');

		expect(sessionLogout).toHaveBeenCalledWith(session, freshToken, refreshToken, 'user', 'desktop');
		expect(calls).toEqual(['sessionLogout', 'disconnect:false']);
		expect(mezon.sessionRef.current).toBeNull();
		expect(socketState.status).toBe('disconnected');
	});

	it('leaves an expired JWT out so the server still revokes the refresh token and removes the push token', async () => {
		session.token = expiredToken;
		const mezon = renderMezon();

		await mezon.logOutMezon('user', 'desktop');

		expect(sessionLogout).toHaveBeenCalledWith(session, '', refreshToken, 'user', 'desktop');
	});

	it('keeps an expired JWT when there is no refresh token, since both empty would revoke every session', async () => {
		session.token = expiredToken;
		session.refresh_token = undefined;
		const mezon = renderMezon();

		await mezon.logOutMezon('user', 'desktop');

		expect(sessionLogout).toHaveBeenCalledWith(session, expiredToken, '', 'user', 'desktop');
	});

	it('skips the server logout without a session but still closes the socket', async () => {
		const mezon = renderMezon();
		mezon.sessionRef.current = null;

		await mezon.logOutMezon();

		expect(sessionLogout).not.toHaveBeenCalled();
		expect(disconnect).toHaveBeenCalledWith(false);
		expect(socketState.status).toBe('disconnected');
	});

	it('closes the socket when the server does not answer the logout in time', async () => {
		jest.useFakeTimers();
		sessionLogout.mockImplementation(() => new Promise<boolean>(() => undefined));
		const mezon = renderMezon();

		const result = expect(mezon.logOutMezon('user', 'desktop')).rejects.toThrow('sessionLogout timed out');
		expect(disconnect).not.toHaveBeenCalled();
		jest.advanceTimersByTime(3000);
		await result;

		expect(disconnect).toHaveBeenCalledWith(false);
		expect(mezon.sessionRef.current).toBeNull();
		expect(socketState.status).toBe('disconnected');
	});
});
