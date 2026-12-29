import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SessionLogoutRequest } from 'mezon-js-protobuf';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { publishSessionUpdate } from '../sessionBridge';
import { socketState } from '../socketState';
import { MezonAdminContext, MezonAdminContextProvider, type MezonAdminContextValue } from './AdminContext';
import {
	DEFAULT_WS_URL,
	MezonContext,
	MezonContextProvider,
	SESSION_STORAGE_KEY,
	extractAndSaveConfig,
	isAllowedHost,
	isAllowedWsUrl,
	resolveConnectWsUrl,
	resolveSessionWsUrl,
	type MezonContextValue
} from './MezonContext';

jest.mock('mezon-js', () => ({
	Client: jest.fn(() => ({}))
}));
jest.mock('mmn-client-js', () => ({
	ZkClient: jest.fn(() => ({})),
	DongClient: jest.fn(() => ({})),
	MmnClient: jest.fn(() => ({})),
	IndexerClient: jest.fn(() => ({}))
}));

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

const makeJwt = (expSeconds: number): string => {
	const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url');
	return `header.${payload}.sig`;
};

describe('MezonContext cross-tab session updates', () => {
	const makeSession = (uid: string, version: string) => ({
		token: `header.${Buffer.from(JSON.stringify({ uid, jti: version })).toString('base64url')}.sig`,
		refresh_token: `header.${Buffer.from(JSON.stringify({ uid, jti: `r-${version}` })).toString('base64url')}.sig`,
		session_id: 'sid-1',
		api_url: 'https://api.mezon.ai'
	});
	const sessionA = makeSession('user-a', '1');
	const sessionB = makeSession('user-b', '1');
	let renderer: ReactTestRenderer | null = null;

	const mountContext = () => {
		let ctx: MezonContextValue | null = null;
		const Capture = () => {
			ctx = React.useContext(MezonContext);
			return null;
		};
		act(() => {
			renderer = create(
				React.createElement(
					MezonContextProvider,
					{ mezon: { host: 'gw.mezon.ai', port: '443', key: 'key', ssl: true } as never },
					React.createElement(Capture)
				)
			);
		});
		return ctx as unknown as MezonContextValue;
	};

	afterEach(() => {
		if (renderer) {
			act(() => {
				renderer?.unmount();
			});
			renderer = null;
		}
		socketState.status = 'disconnected';
	});

	it('disconnects the old socket when another tab switches to a different account', () => {
		const context = mountContext();
		const disconnect = jest.fn();
		context.clientRef.current = { disconnect } as never;
		context.sessionRef.current = sessionA as never;

		act(() => {
			publishSessionUpdate(sessionB as never, 'cross-tab');
		});

		expect(disconnect).toHaveBeenCalledWith(false);
		expect(context.sessionRef.current).toBeNull();
		expect(socketState.status).toBe('disconnected');
	});

	it('disconnects the old socket when another tab logs out', () => {
		const context = mountContext();
		const disconnect = jest.fn();
		context.clientRef.current = { disconnect } as never;
		context.sessionRef.current = sessionA as never;

		act(() => {
			publishSessionUpdate(null, 'cross-tab');
		});

		expect(disconnect).toHaveBeenCalledWith(false);
		expect(context.sessionRef.current).toBeNull();
	});

	it('keeps the socket and adopts same-account token refreshes from another tab', () => {
		const context = mountContext();
		const disconnect = jest.fn();
		context.clientRef.current = { disconnect } as never;
		context.sessionRef.current = sessionA as never;
		const refreshedA = makeSession('user-a', '2');

		act(() => {
			publishSessionUpdate(refreshedA as never, 'cross-tab');
		});

		expect(disconnect).not.toHaveBeenCalled();
		expect(context.sessionRef.current).toEqual(refreshedA);
	});

	it('adopts a login from another tab when this tab has no session', () => {
		const context = mountContext();
		const disconnect = jest.fn();
		context.clientRef.current = { disconnect } as never;
		context.sessionRef.current = null;

		act(() => {
			publishSessionUpdate(sessionB as never, 'cross-tab');
		});

		expect(disconnect).not.toHaveBeenCalled();
		expect(context.sessionRef.current).toEqual(sessionB);
	});

	it('stays invalidated on rapid logout then different-account login', () => {
		const context = mountContext();
		const disconnect = jest.fn();
		context.clientRef.current = { disconnect } as never;
		context.sessionRef.current = sessionA as never;

		act(() => {
			publishSessionUpdate(null, 'cross-tab');
			publishSessionUpdate(sessionB as never, 'cross-tab');
		});

		expect(disconnect).toHaveBeenCalledTimes(1);
		expect(disconnect).toHaveBeenCalledWith(false);
		expect(context.sessionRef.current).toBeNull();
		expect(socketState.status).toBe('disconnected');
	});
});

describe('MezonContext revokeSession', () => {
	const originalFetch = globalThis.fetch;
	let renderer: ReactTestRenderer | null = null;
	let ctx: MezonContextValue | null = null;

	const mountContext = () => {
		const Capture = () => {
			ctx = React.useContext(MezonContext);
			return null;
		};
		act(() => {
			renderer = create(
				React.createElement(
					MezonContextProvider,
					{ mezon: { host: 'gw.mezon.ai', port: '443', key: 'key', ssl: true } },
					React.createElement(Capture)
				)
			);
		});
		return ctx as MezonContextValue;
	};

	beforeEach(() => {
		globalThis.fetch = jest.fn() as unknown as typeof fetch;
		ctx = null;
	});

	afterEach(() => {
		if (renderer) {
			act(() => {
				renderer?.unmount();
			});
			renderer = null;
		}
		globalThis.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	it('sends empty token with refresh_token over open socket when JWT is expired', async () => {
		const context = mountContext();
		const mockSessionLogout = jest.fn().mockResolvedValue(true);
		context.clientRef.current = {
			isOpen: () => true,
			sessionLogout: mockSessionLogout
		} as never;
		const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 300);
		const session = {
			token: expiredToken,
			refresh_token: 'rt-1',
			session_id: 'sid-123',
			api_url: 'https://api.mezon.ai'
		};

		await context.revokeSession(session, 'dev-1', 'web');

		expect(mockSessionLogout).toHaveBeenCalledTimes(1);
		expect(mockSessionLogout).toHaveBeenCalledWith(session, '', 'rt-1', 'dev-1', 'web');
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});

	it('sends fresh JWT with refresh_token over open socket', async () => {
		const context = mountContext();
		const mockSessionLogout = jest.fn().mockResolvedValue(true);
		context.clientRef.current = {
			isOpen: () => true,
			sessionLogout: mockSessionLogout
		} as never;
		const freshToken = makeJwt(Math.floor(Date.now() / 1000) + 600);
		const session = {
			token: freshToken,
			refresh_token: 'rt-1',
			session_id: 'sid-123',
			api_url: 'https://api.mezon.ai'
		};

		await context.revokeSession(session, 'dev-1', 'web');

		expect(mockSessionLogout).toHaveBeenCalledTimes(1);
		expect(mockSessionLogout).toHaveBeenCalledWith(session, freshToken, 'rt-1', 'dev-1', 'web');
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});

	it('does not send any request when both token and refresh_token are empty or JWT is expired with empty refresh_token', async () => {
		const context = mountContext();
		const mockSessionLogout = jest.fn().mockResolvedValue(true);
		context.clientRef.current = {
			isOpen: () => true,
			sessionLogout: mockSessionLogout
		} as never;
		const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 300);

		await context.revokeSession({ token: '', refresh_token: '', session_id: 'sid-123', api_url: 'https://api.mezon.ai' }, 'dev-1', 'web');
		await context.revokeSession(
			{ token: expiredToken, refresh_token: '', session_id: 'sid-123', api_url: 'https://api.mezon.ai' },
			'dev-1',
			'web'
		);

		expect(mockSessionLogout).not.toHaveBeenCalled();
		expect(globalThis.fetch).not.toHaveBeenCalled();
	});

	it('falls back to HTTP fetchSessionLogout with session_id bearer when socket is closed', async () => {
		const context = mountContext();
		const mockSessionLogout = jest.fn().mockResolvedValue(true);
		context.clientRef.current = {
			isOpen: () => false,
			sessionLogout: mockSessionLogout
		} as never;
		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as Response);
		const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 300);
		const session = {
			token: expiredToken,
			refresh_token: 'rt-1',
			session_id: 'sid-123',
			api_url: 'https://api.mezon.ai'
		};

		await context.revokeSession(session, 'dev-1', 'web');

		expect(mockSessionLogout).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.mezon.ai/mezon.api.Mezon/SessionLogout');
		expect(init?.headers).toEqual({
			Authorization: 'Bearer sid-123',
			'Content-Type': 'application/proto',
			Accept: 'application/proto'
		});
		expect(SessionLogoutRequest.decode(init?.body as Uint8Array)).toMatchObject({
			token: '',
			refresh_token: 'rt-1',
			device_id: 'dev-1',
			platform: 'web'
		});
	});

	it('falls through to HTTP fetchSessionLogout when socket sessionLogout rejects', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const context = mountContext();
		const mockSessionLogout = jest.fn().mockRejectedValueOnce(new Error('Socket connection has not been established yet.'));
		context.clientRef.current = {
			isOpen: () => true,
			sessionLogout: mockSessionLogout
		} as never;
		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as Response);
		const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 300);
		const session = {
			token: expiredToken,
			refresh_token: 'rt-1',
			session_id: 'sid-123',
			api_url: 'https://api.mezon.ai'
		};

		await context.revokeSession(session, 'dev-1', 'web');

		expect(mockSessionLogout).toHaveBeenCalledTimes(1);
		expect(consoleErrorSpy).toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.mezon.ai/mezon.api.Mezon/SessionLogout');
		expect(init?.headers).toEqual({
			Authorization: 'Bearer sid-123',
			'Content-Type': 'application/proto',
			Accept: 'application/proto'
		});
		expect(SessionLogoutRequest.decode(init?.body as Uint8Array)).toMatchObject({
			token: '',
			refresh_token: 'rt-1',
			device_id: 'dev-1',
			platform: 'web'
		});
	});
});

describe('logOutMezon', () => {
	let renderer: ReactTestRenderer | null = null;
	let calls: string[];
	let sessionLogout: jest.Mock<(...args: unknown[]) => Promise<boolean>>;
	let disconnect: jest.Mock<(fireDisconnectEvent?: boolean) => void>;

	const mountContext = () => {
		let ctx: MezonContextValue | null = null;
		const Capture = () => {
			ctx = React.useContext(MezonContext);
			return null;
		};
		act(() => {
			renderer = create(React.createElement(MezonContextProvider, { mezon: {} as never }, React.createElement(Capture)));
		});
		const context = ctx as unknown as MezonContextValue;
		context.clientRef.current = { sessionLogout, disconnect } as never;
		context.sessionRef.current = { token: 'jwt', refresh_token: 'rt-1', session_id: 'sid-123' } as never;
		return context;
	};

	beforeEach(() => {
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
		if (renderer) {
			act(() => {
				renderer?.unmount();
			});
			renderer = null;
		}
	});

	it('closes the socket and clears the session without a second server logout (logOut revokes first)', async () => {
		const context = mountContext();

		await context.logOutMezon('user', 'desktop');

		expect(sessionLogout).not.toHaveBeenCalled();
		expect(calls).toEqual(['disconnect:false']);
		expect(context.sessionRef.current).toBeNull();
		expect(socketState.status).toBe('disconnected');
	});

	it('still closes the socket when there is no session', async () => {
		const context = mountContext();
		context.sessionRef.current = null;

		await context.logOutMezon();

		expect(disconnect).toHaveBeenCalledWith(false);
		expect(socketState.status).toBe('disconnected');
	});
});

describe('onrefreshsession cross-tab token preservation and MezonAdminContextProvider', () => {
	const originalFetch = globalThis.fetch;
	let storage: ReturnType<typeof createMemoryStorage>;
	let renderer: ReactTestRenderer | null = null;

	const makeAccountSession = (uid: string, accessVer: string, refreshVer: string, sid: string, expOffsetSec = 600) => ({
		token: `header.${Buffer.from(JSON.stringify({ uid, jti: accessVer, exp: Math.floor(Date.now() / 1000) + expOffsetSec })).toString('base64url')}.sig`,
		refresh_token: `header.${Buffer.from(JSON.stringify({ uid, jti: refreshVer, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url')}.sig`,
		session_id: sid,
		api_url: 'https://api.mezon.ai'
	});

	beforeEach(() => {
		storage = createMemoryStorage();
		Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
		globalThis.fetch = jest.fn() as unknown as typeof fetch;
	});

	afterEach(() => {
		if (renderer) {
			act(() => {
				renderer?.unmount();
			});
			renderer = null;
		}
		globalThis.fetch = originalFetch;
	});

	it('preserves fresher Admin-rotated tokens in persist:auth when Chat receives onrefreshsession', async () => {
		let ctx!: MezonContextValue;
		const Capture = () => {
			ctx = React.useContext(MezonContext);
			return null;
		};
		act(() => {
			renderer = create(
				React.createElement(
					MezonContextProvider,
					{ mezon: { host: 'gw.mezon.ai', port: '443', key: 'key', ssl: true } },
					React.createElement(Capture)
				)
			);
		});

		const client = (await ctx.createClient()) as unknown as { onrefreshsession?: (s: unknown) => void };
		const staleInChat = makeAccountSession('user-1', 'old-access', 'old-refresh', 'sid-1', -120);
		const rotatedByAdmin = makeAccountSession('user-1', 'admin-new-access', 'admin-new-refresh', 'sid-1', 600);
		ctx.sessionRef.current = staleInChat as never;
		storage.setItem('persist:auth', JSON.stringify({ session: JSON.stringify(rotatedByAdmin), isLogin: 'true' }));

		// Even if socket refresh_session_event echoes the old/expired token alongside a new session_id,
		// Admin's fresher rotated token and refresh_token MUST NOT be downgraded.
		act(() => {
			client.onrefreshsession?.({
				session_id: 'sid-2',
				token: staleInChat.token,
				refresh_token: staleInChat.refresh_token
			});
		});

		const persisted = JSON.parse(JSON.parse(storage.getItem('persist:auth') ?? '{}').session);
		expect(persisted.token).toBe(rotatedByAdmin.token);
		expect(persisted.refresh_token).toBe(rotatedByAdmin.refresh_token);
		expect(persisted.session_id).toBe('sid-2');
		expect(ctx.sessionRef.current?.token).toBe(rotatedByAdmin.token);

		// Explicit logout in storage must not be resurrected by a late socket refresh event.
		storage.setItem('persist:auth', JSON.stringify({ session: 'null', isLogin: 'false' }));
		act(() => {
			client.onrefreshsession?.({ session_id: 'sid-3' });
		});
		expect(JSON.parse(storage.getItem('persist:auth') ?? '{}').session).toBe('null');
	});

	it('memoizes client across MezonAdminContextProvider re-renders and revokes session over HTTP on Admin logout', async () => {
		const capturedValues: MezonAdminContextValue[] = [];
		const CaptureAdmin = () => {
			capturedValues.push(React.useContext(MezonAdminContext));
			return null;
		};
		const renderProvider = (options = { host: 'api.mezon.ai', port: '443', key: 'key', ssl: true }) =>
			React.createElement(MezonAdminContextProvider, { mezon: options }, React.createElement(CaptureAdmin));

		act(() => {
			renderer = create(renderProvider());
		});
		act(() => {
			renderer?.update(renderProvider({ host: 'api.mezon.ai', port: '443', key: 'key', ssl: true }));
		});

		expect(capturedValues).toHaveLength(2);
		expect(capturedValues[0]).toBe(capturedValues[1]);
		expect(capturedValues[0].client).toBe(capturedValues[1].client);

		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as Response);
		const activeSession = makeAccountSession('user-1', 'valid-access', 'valid-refresh', 'sid-admin');
		await capturedValues[0].revokeSession?.(activeSession as never, 'dev-1', 'web');

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0][0]).toBe('https://api.mezon.ai/mezon.api.Mezon/SessionLogout');
	});
});
