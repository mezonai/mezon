import { CONTENT_HASH_MAX_BYTES, computeFileSha256Hex } from './contentHash';

describe('computeFileSha256Hex', () => {
	const originalCrypto = globalThis.crypto;

	afterEach(() => {
		Object.defineProperty(globalThis, 'crypto', { value: originalCrypto, configurable: true });
	});

	it('returns undefined for empty or oversized blobs', async () => {
		expect(await computeFileSha256Hex(new Blob([]))).toBeUndefined();
		const fakeLarge = { size: CONTENT_HASH_MAX_BYTES + 1, arrayBuffer: jest.fn() } as unknown as Blob;
		expect(await computeFileSha256Hex(fakeLarge)).toBeUndefined();
		expect(fakeLarge.arrayBuffer).not.toHaveBeenCalled();
	});

	it('returns undefined when subtle crypto is unavailable', async () => {
		Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
		expect(await computeFileSha256Hex(new Blob(['abc']))).toBeUndefined();
	});

	it('returns lowercase hex SHA-256 digest', async () => {
		const digest = jest.fn(async () => new Uint8Array([0x0a, 0xbc, 0x00, 0xff]).buffer);
		Object.defineProperty(globalThis, 'crypto', { value: { subtle: { digest } }, configurable: true });
		const blob = { size: 3, arrayBuffer: jest.fn(async () => new ArrayBuffer(3)) } as unknown as Blob;

		await expect(computeFileSha256Hex(blob)).resolves.toBe('0abc00ff');
		expect(digest).toHaveBeenCalledWith('SHA-256', expect.any(ArrayBuffer));
	});
});
