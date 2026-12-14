import { beforeEach, describe, expect, it } from '@jest/globals';
import { ACTIVITY_STRIP_STORAGE_KEY, getActivityStripCollapsed, setActivityStripCollapsed } from './activityStripState';

describe('activityStripState', () => {
	const store = new Map<string, string>();

	beforeEach(() => {
		store.clear();
		Object.defineProperty(globalThis, 'localStorage', {
			configurable: true,
			value: {
				getItem: (key: string) => store.get(key) ?? null,
				setItem: (key: string, value: string) => {
					store.set(key, String(value));
				},
				removeItem: (key: string) => {
					store.delete(key);
				}
			}
		});
	});

	it('defaults to collapsed when storage key is unset', () => {
		expect(store.has(ACTIVITY_STRIP_STORAGE_KEY)).toBe(false);
		expect(getActivityStripCollapsed()).toBe(true);
	});

	it('expands when setActivityStripCollapsed(false) is stored and collapses again on true', () => {
		setActivityStripCollapsed(false);
		expect(store.get(ACTIVITY_STRIP_STORAGE_KEY)).toBe('0');
		expect(getActivityStripCollapsed()).toBe(false);

		setActivityStripCollapsed(true);
		expect(store.get(ACTIVITY_STRIP_STORAGE_KEY)).toBe('1');
		expect(getActivityStripCollapsed()).toBe(true);
	});
});
