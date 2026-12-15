import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
	DEFAULT_SURFACE_MATERIAL,
	SURFACE_MATERIAL_STORAGE_KEY,
	applySurfaceMaterial,
	getSurfaceMaterial,
	initSurfaceMaterialContrastSync,
	isSurfaceMaterialHighContrast,
	setSurfaceMaterial,
	setSurfaceMaterialHighContrast,
	subscribeSurfaceMaterial
} from './surfaceMaterial';

describe('surfaceMaterial', () => {
	beforeEach(() => {
		localStorage.clear();
		const root = document.documentElement;
		root.removeAttribute('data-mz-material');
		root.removeAttribute('data-mz-glass-intensity');
		root.removeAttribute('data-mz-glass-refraction');
		root.removeAttribute('data-mz-glass-transparency');
		root.removeAttribute('data-mz-glass-suppressed');
		root.style.cssText = '';
		setSurfaceMaterialHighContrast(false);
	});

	it('returns default standard settings when storage is empty or corrupt', () => {
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, '{not-json');
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'unknown', intensity: 'mega', lensRefraction: 'yes', transparency: 'nope' }));
		expect(getSurfaceMaterial()).toEqual(DEFAULT_SURFACE_MATERIAL);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: -20 }));
		expect(getSurfaceMaterial().transparency).toBe(0);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: 140 }));
		expect(getSurfaceMaterial().transparency).toBe(100);
	});

	it('persists partial updates and toggles html attributes cleanly', () => {
		const root = document.documentElement;
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);

		const next = setSurfaceMaterial({ mode: 'liquid-glass', intensity: 'vivid' });
		expect(next).toEqual({ mode: 'liquid-glass', intensity: 'vivid', lensRefraction: true, transparency: 50 });
		expect(root.getAttribute('data-mz-material')).toBe('liquid-glass');
		expect(root.getAttribute('data-mz-glass-intensity')).toBe('vivid');
		expect(root.getAttribute('data-mz-glass-refraction')).toBe('on');
		expect(root.getAttribute('data-mz-glass-transparency')).toBe('50');
		expect(root.style.getPropertyValue('--mz-glass-surface-pct-dark')).toBe('54%');
		expect(listener).toHaveBeenCalledTimes(1);

		setSurfaceMaterial({ lensRefraction: false, transparency: 100 });
		expect(root.getAttribute('data-mz-glass-refraction')).toBe('off');
		expect(root.getAttribute('data-mz-glass-intensity')).toBe('vivid');
		expect(root.getAttribute('data-mz-glass-transparency')).toBe('100');
		expect(root.style.getPropertyValue('--mz-glass-surface-pct-dark')).toBe('20%');
		expect(root.style.getPropertyValue('--mz-glass-modal-pct-dark')).toBe('50%');

		setSurfaceMaterial({ mode: 'standard' });
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(root.hasAttribute('data-mz-glass-intensity')).toBe(false);
		expect(root.hasAttribute('data-mz-glass-refraction')).toBe(false);
		expect(root.hasAttribute('data-mz-glass-transparency')).toBe(false);
		expect(root.style.getPropertyValue('--mz-glass-surface-pct-dark')).toBe('');
		unsub();
	});

	it('suppresses transparency under high contrast and syncs OS media preference', () => {
		const root = document.documentElement;
		setSurfaceMaterial({ mode: 'liquid-glass' });
		expect(isSurfaceMaterialHighContrast()).toBe(false);
		expect(root.hasAttribute('data-mz-glass-suppressed')).toBe(false);

		setSurfaceMaterialHighContrast(true);
		expect(isSurfaceMaterialHighContrast()).toBe(true);
		expect(root.getAttribute('data-mz-glass-suppressed')).toBe('hc');

		applySurfaceMaterial();
		expect(root.getAttribute('data-mz-glass-suppressed')).toBe('hc');

		setSurfaceMaterial({ mode: 'standard' });
		expect(root.hasAttribute('data-mz-glass-suppressed')).toBe(false);

		let mediaListener: ((e: { matches: boolean }) => void) | null = null;
		const origMatchMedia = window.matchMedia;
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			writable: true,
			value: () => ({
				matches: true,
				addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
					mediaListener = fn;
				},
				removeEventListener: () => {
					mediaListener = null;
				}
			})
		});
		try {
			setSurfaceMaterial({ mode: 'liquid-glass' });
			const stop = initSurfaceMaterialContrastSync();
			expect(isSurfaceMaterialHighContrast()).toBe(true);
			expect(root.getAttribute('data-mz-glass-suppressed')).toBe('hc');
			mediaListener?.({ matches: false });
			expect(isSurfaceMaterialHighContrast()).toBe(false);
			expect(root.hasAttribute('data-mz-glass-suppressed')).toBe(false);
			stop();
		} finally {
			Object.defineProperty(window, 'matchMedia', {
				configurable: true,
				writable: true,
				value: origMatchMedia
			});
		}
	});

	it('keeps in-memory state and notifies listeners when localStorage.setItem throws', () => {
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);
		const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('QuotaExceededError');
		});
		try {
			setSurfaceMaterial({ mode: 'liquid-glass' });
			expect(getSurfaceMaterial()).toEqual({ ...DEFAULT_SURFACE_MATERIAL, mode: 'liquid-glass' });
			expect(listener).toHaveBeenCalledTimes(1);

			setSurfaceMaterial({ intensity: 'vivid' });
			expect(getSurfaceMaterial()).toEqual({ ...DEFAULT_SURFACE_MATERIAL, mode: 'liquid-glass', intensity: 'vivid' });
			expect(listener).toHaveBeenCalledTimes(2);
		} finally {
			setItemSpy.mockRestore();
			setSurfaceMaterial(DEFAULT_SURFACE_MATERIAL);
			localStorage.clear();
			unsub();
		}
	});

	it('skips listener notifications when unchanged and avoids redundant removeProperty calls', () => {
		const root = document.documentElement;
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);
		const removePropSpy = jest.spyOn(root.style, 'removeProperty');
		try {
			setSurfaceMaterial({ mode: 'liquid-glass', transparency: 75 });
			expect(listener).toHaveBeenCalledTimes(1);

			setSurfaceMaterial({ transparency: 75 });
			expect(listener).toHaveBeenCalledTimes(1);

			setSurfaceMaterial({ mode: 'standard' });
			expect(removePropSpy).toHaveBeenCalledTimes(12);
			removePropSpy.mockClear();

			applySurfaceMaterial({ ...DEFAULT_SURFACE_MATERIAL, mode: 'standard' });
			expect(removePropSpy).not.toHaveBeenCalled();
		} finally {
			removePropSpy.mockRestore();
			unsub();
		}
	});
});
