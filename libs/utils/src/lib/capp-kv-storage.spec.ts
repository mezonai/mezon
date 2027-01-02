import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { CAPP_KV_DB_NAME, clearCappKvStorage, registerCappKvCleanup } from './capp-kv-storage';

describe('capp-kv-storage', () => {
	const originalIndexedDb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;

	afterEach(() => {
		if (originalIndexedDb !== undefined) {
			Object.defineProperty(globalThis, 'indexedDB', { value: originalIndexedDb, configurable: true, writable: true });
		} else {
			delete (globalThis as Record<string, unknown>).indexedDB;
		}
		jest.restoreAllMocks();
	});

	it('runs registered cleanup callbacks before deleting the IndexedDB database and supports unsubscribe', async () => {
		const events: string[] = [];
		const unsubActive = registerCappKvCleanup(() => {
			events.push('cleanup:active');
		});
		const unsubRemoved = registerCappKvCleanup(() => {
			events.push('cleanup:removed');
		});
		unsubRemoved();

		const deleteDatabase = jest.fn((name: string) => {
			events.push(`delete:${name}`);
			const req: Partial<IDBOpenDBRequest> = {};
			queueMicrotask(() => {
				req.onsuccess?.(new Event('success') as unknown as IDBVersionChangeEvent);
			});
			return req as IDBOpenDBRequest;
		});
		Object.defineProperty(globalThis, 'indexedDB', {
			value: { deleteDatabase },
			configurable: true,
			writable: true
		});

		try {
			await clearCappKvStorage();
			expect(deleteDatabase).toHaveBeenCalledWith(CAPP_KV_DB_NAME);
			expect(events).toEqual(['cleanup:active', `delete:${CAPP_KV_DB_NAME}`]);
		} finally {
			unsubActive();
		}
	});

	it('resolves cleanly when indexedDB is unavailable or deleteDatabase blocks/errors', async () => {
		delete (globalThis as Record<string, unknown>).indexedDB;
		await expect(clearCappKvStorage()).resolves.toBeUndefined();

		const deleteDatabase = jest.fn(() => {
			const req: Partial<IDBOpenDBRequest> = {};
			queueMicrotask(() => {
				req.onblocked?.(new Event('blocked') as unknown as IDBVersionChangeEvent);
			});
			return req as IDBOpenDBRequest;
		});
		Object.defineProperty(globalThis, 'indexedDB', {
			value: { deleteDatabase },
			configurable: true,
			writable: true
		});

		await expect(clearCappKvStorage()).resolves.toBeUndefined();
		expect(deleteDatabase).toHaveBeenCalledWith(CAPP_KV_DB_NAME);
	});
});
