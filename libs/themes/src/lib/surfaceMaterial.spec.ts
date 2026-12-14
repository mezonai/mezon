import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
	DEFAULT_SURFACE_MATERIAL,
	SURFACE_MATERIAL_STORAGE_KEY,
	applySurfaceMaterial,
	getSurfaceMaterial,
	setSurfaceMaterial,
	setSurfaceMaterialHighContrast,
	subscribeSurfaceMaterial
} from './surfaceMaterial';

describe('surfaceMaterial', () => {
	const storageMap = new Map<string, string>();
	const attrMap = new Map<string, string>();
	const styleMap = new Map<string, string>();

	beforeEach(() => {
		storageMap.clear();
		attrMap.clear();
		styleMap.clear();
		(globalThis as unknown as Record<string, unknown>)['localStorage'] = {
			getItem: (k: string) => storageMap.get(k) ?? null,
			setItem: (k: string, v: string) => {
				storageMap.set(k, String(v));
			},
			removeItem: (k: string) => {
				storageMap.delete(k);
			}
		};
		(globalThis as unknown as Record<string, unknown>)['document'] = {
			documentElement: {
				setAttribute: (k: string, v: string) => {
					attrMap.set(k, v);
				},
				removeAttribute: (k: string) => {
					attrMap.delete(k);
				},
				style: {
					setProperty: (k: string, v: string) => {
						styleMap.set(k, v);
					},
					removeProperty: (k: string) => {
						styleMap.delete(k);
					}
				}
			}
		};
		setSurfaceMaterialHighContrast(false);
	});

	it('returns default standard settings when storage is empty or corrupt', () => {
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		storageMap.set(SURFACE_MATERIAL_STORAGE_KEY, '{not-json');
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		storageMap.set(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'unknown', intensity: 'mega', lensRefraction: 'yes', transparency: 'nope' }));
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		storageMap.set(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: -20 }));
		expect(getSurfaceMaterial().transparency).toBe(0);
		storageMap.set(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: 140 }));
		expect(getSurfaceMaterial().transparency).toBe(100);
	});

	it('persists partial updates and toggles html attributes cleanly', () => {
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);

		const next = setSurfaceMaterial({ mode: 'liquid-glass', intensity: 'vivid' });
		expect(next).toEqual({ mode: 'liquid-glass', intensity: 'vivid', lensRefraction: true, transparency: 50 });
		expect(attrMap.get('data-mz-material')).toBe('liquid-glass');
		expect(attrMap.get('data-mz-glass-intensity')).toBe('vivid');
		expect(attrMap.get('data-mz-glass-refraction')).toBe('on');
		expect(attrMap.get('data-mz-glass-transparency')).toBe('50');
		expect(styleMap.get('--mz-glass-surface-pct-dark')).toBe('54%');
		expect(listener).toHaveBeenCalledTimes(1);

		setSurfaceMaterial({ lensRefraction: false, transparency: 100 });
		expect(attrMap.get('data-mz-glass-refraction')).toBe('off');
		expect(attrMap.get('data-mz-glass-intensity')).toBe('vivid');
		expect(attrMap.get('data-mz-glass-transparency')).toBe('100');
		expect(styleMap.get('--mz-glass-surface-pct-dark')).toBe('20%');
		expect(styleMap.get('--mz-glass-modal-pct-dark')).toBe('50%');

		setSurfaceMaterial({ mode: 'standard' });
		expect(attrMap.has('data-mz-material')).toBe(false);
		expect(attrMap.has('data-mz-glass-intensity')).toBe(false);
		expect(attrMap.has('data-mz-glass-refraction')).toBe(false);
		expect(attrMap.has('data-mz-glass-transparency')).toBe(false);
		expect(styleMap.has('--mz-glass-surface-pct-dark')).toBe(false);
		unsub();
	});

	it('suppresses transparency under high contrast and restores on clear or standard mode', () => {
		setSurfaceMaterial({ mode: 'liquid-glass' });
		expect(attrMap.has('data-mz-glass-suppressed')).toBe(false);

		setSurfaceMaterialHighContrast(true);
		expect(attrMap.get('data-mz-glass-suppressed')).toBe('hc');

		applySurfaceMaterial();
		expect(attrMap.get('data-mz-glass-suppressed')).toBe('hc');

		setSurfaceMaterial({ mode: 'standard' });
		expect(attrMap.has('data-mz-glass-suppressed')).toBe(false);

		setSurfaceMaterialHighContrast(false);
	});
});
