import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiSession } from 'mezon-js';
import { Client } from 'mezon-js';
import { REQUEST_TIMEOUT_ERROR, SOCKET_ACK_TIMEOUT_ERROR, SOCKET_NOT_OPEN_ERROR, isSocketNotOpenError, isSocketTimeoutError } from './socketErrors';

describe('socket error helpers', () => {
	it.each([SOCKET_NOT_OPEN_ERROR, new Error(SOCKET_NOT_OPEN_ERROR)])('recognises a socket that is not open: %p', (error) => {
		expect(isSocketNotOpenError(error)).toBe(true);
		expect(isSocketTimeoutError(error)).toBe(false);
	});

	it.each([SOCKET_ACK_TIMEOUT_ERROR, REQUEST_TIMEOUT_ERROR, new Error(SOCKET_ACK_TIMEOUT_ERROR), new Error(REQUEST_TIMEOUT_ERROR)])(
		'recognises a send whose delivery is unknown: %p',
		(error) => {
			expect(isSocketTimeoutError(error)).toBe(true);
			expect(isSocketNotOpenError(error)).toBe(false);
		}
	);

	it.each([undefined, null, 'offline', new Error('offline'), { code: 13, error: SOCKET_NOT_OPEN_ERROR }, { message: REQUEST_TIMEOUT_ERROR }])(
		'ignores anything else: %p',
		(error) => {
			expect(isSocketNotOpenError(error)).toBe(false);
			expect(isSocketTimeoutError(error)).toBe(false);
		}
	);
});

describe('the errors mezon-js rejects a chat send with', () => {
	const session = {} as ApiSession;
	const send = (client: Client) => client.writeChatMessage(session, 'clan', 'channel', 2, true, { t: 'hi' });
	const withSilentOpenSocket = (client: Client) => {
		(client as unknown as { transport: { adapter: unknown } }).transport.adapter = { isOpen: () => true, send: () => undefined };
		return client;
	};

	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('is the not-open error while the socket is closed', async () => {
		await expect(send(new Client('defaultkey', '127.0.0.1', '7350', false, 60_000))).rejects.toBe(SOCKET_NOT_OPEN_ERROR);
	});

	it('is the socket timeout when an open socket never acknowledges', async () => {
		const rejected = expect(send(withSilentOpenSocket(new Client('defaultkey', '127.0.0.1', '7350', false, 60_000)))).rejects.toBe(
			SOCKET_ACK_TIMEOUT_ERROR
		);
		await jest.advanceTimersByTimeAsync(60_000);
		await rejected;
	});

	it('is the request timeout when the client gives up before the socket does', async () => {
		const rejected = expect(send(withSilentOpenSocket(new Client('defaultkey', '127.0.0.1', '7350', false, 50)))).rejects.toThrow(
			REQUEST_TIMEOUT_ERROR
		);
		await jest.advanceTimersByTimeAsync(60_000);
		await rejected;
	});
});
