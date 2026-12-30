import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Session, SessionLogoutRequest } from 'mezon-js-protobuf';
import { fetchSessionLogout, fetchSessionRefresh, isRefreshRefused } from './healthyEndpoint';

describe('isRefreshRefused', () => {
	it('counts 400, 401 and 403 as the api turning the refresh token down', () => {
		expect([400, 401, 403].map(isRefreshRefused)).toEqual([true, true, true]);
	});

	it('does not count a 500, a timeout or a proxy error', () => {
		expect([500, 0, 408, 429, 502, 503, 504].map(isRefreshRefused)).toEqual([false, false, false, false, false, false, false]);
	});
});

describe('fetchSessionLogout', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		globalThis.fetch = jest.fn() as unknown as typeof fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	it('posts protobuf SessionLogoutRequest with bearer credential and returns HTTP status', async () => {
		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockResolvedValueOnce({ ok: true, status: 200 } as Response);

		const status = await fetchSessionLogout('https://api.mezon.ai/', 'sid-123', {
			token: '',
			refresh_token: 'rt-1',
			device_id: 'dev-1',
			platform: 'web'
		});

		expect(status).toBe(200);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.mezon.ai/mezon.api.Mezon/SessionLogout');
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({
			Authorization: 'Bearer sid-123',
			'Content-Type': 'application/proto',
			Accept: 'application/proto'
		});
		const decoded = SessionLogoutRequest.decode(init?.body as Uint8Array);
		expect(decoded).toMatchObject({
			token: '',
			refresh_token: 'rt-1',
			device_id: 'dev-1',
			platform: 'web'
		});
	});

	it('returns non-ok HTTP status without throwing', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockResolvedValueOnce({ ok: false, status: 401 } as Response);

		const status = await fetchSessionLogout('https://api.mezon.ai', 'sid-123', {
			refresh_token: 'rt-1'
		});

		expect(status).toBe(401);
		expect(consoleErrorSpy).toHaveBeenCalledWith('[sessionLogout] api answered', 401);
	});

	it('returns 0 without throwing on network error', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const fetchMock = jest.mocked(globalThis.fetch);
		fetchMock.mockRejectedValueOnce(new Error('network down'));

		const status = await fetchSessionLogout('https://api.mezon.ai', 'sid-123', {
			refresh_token: 'rt-1'
		});

		expect(status).toBe(0);
		expect(consoleErrorSpy).toHaveBeenCalled();
	});
});

describe('fetchSessionRefresh', () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		globalThis.fetch = jest.fn() as unknown as typeof fetch;
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
		jest.restoreAllMocks();
	});

	it('preserves non-empty api_url and id_token while omitting user_id so fcm session comparison stays intact', async () => {
		const fetchMock = jest.mocked(globalThis.fetch);
		const encoded = Session.encode(
			Session.fromPartial({
				token: '  new-jwt  ',
				refresh_token: '  new-rt  ',
				api_url: 'https://api2.mezon.ai',
				id_token: 'id-tok-2',
				user_id: '1767478432163199777'
			})
		).finish();
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			arrayBuffer: async () => encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength)
		} as Response);

		const res = await fetchSessionRefresh('https://api.mezon.ai/', 'key', '  old-rt  ', true);

		expect(res).toEqual({
			status: 200,
			tokens: {
				token: 'new-jwt',
				refresh_token: 'new-rt',
				api_url: 'https://api2.mezon.ai',
				id_token: 'id-tok-2'
			}
		});
		expect('user_id' in (res.tokens ?? {})).toBe(false);
	});

	it('returns HTTP 200 with null tokens instead of status 0 when a proxy returns non-protobuf HTML', async () => {
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const fetchMock = jest.mocked(globalThis.fetch);
		const htmlBytes = new TextEncoder().encode('<html><body>Maintenance</body></html>');
		fetchMock.mockResolvedValueOnce({
			ok: true,
			status: 200,
			arrayBuffer: async () => htmlBytes.buffer
		} as Response);

		const res = await fetchSessionRefresh('https://api.mezon.ai', 'key', 'old-rt', true);

		expect(res).toEqual({ status: 200, tokens: null });
		expect(consoleErrorSpy).toHaveBeenCalled();
	});
});
