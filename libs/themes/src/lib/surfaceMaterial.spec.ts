import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
	DEFAULT_SURFACE_MATERIAL,
	SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH,
	SURFACE_MATERIAL_STORAGE_KEY,
	applySurfaceMaterial,
	getDefaultSurfaceMaterialMode,
	getSurfaceMaterial,
	initSurfaceMaterialContrastSync,
	initSurfaceMaterialViewportSync,
	isSurfaceMaterialHighContrast,
	setSurfaceMaterial,
	setSurfaceMaterialHighContrast,
	subscribeSurfaceMaterial
} from './surfaceMaterial';

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const IPADOS_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const IPHONE_UA =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID_PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_TABLET_UA = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const origInnerWidth = window.innerWidth;
const origMatchMedia = window.matchMedia;
const origUserAgent = navigator.userAgent;
const origPlatform = navigator.platform;
const origMaxTouchPoints = navigator.maxTouchPoints;

function setEnv(opts: { width?: number; userAgent?: string; platform?: string; maxTouchPoints?: number }) {
	if (typeof opts.width === 'number') {
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: opts.width });
	}
	if (typeof opts.userAgent === 'string') {
		Object.defineProperty(navigator, 'userAgent', { configurable: true, value: opts.userAgent });
	}
	if (typeof opts.platform === 'string') {
		Object.defineProperty(navigator, 'platform', { configurable: true, value: opts.platform });
	}
	if (typeof opts.maxTouchPoints === 'number') {
		Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: opts.maxTouchPoints });
	}
}

describe('surfaceMaterial', () => {
	beforeEach(() => {
		setEnv({ width: 1440, userAgent: DESKTOP_UA, platform: 'Win32', maxTouchPoints: 0 });
		Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: undefined });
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

	afterEach(() => {
		delete document.documentElement.dataset.mzGlassDefault;
		Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origInnerWidth });
		Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
		Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUserAgent });
		Object.defineProperty(navigator, 'platform', { configurable: true, value: origPlatform });
		Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: origMaxTouchPoints });
	});

	it('keeps glass opt-in on the web without overriding a saved choice', () => {
		const root = document.documentElement;
		root.dataset.mzGlassDefault = 'false';
		expect(applySurfaceMaterial().mode).toBe('standard');
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY)).toBeNull();

		setEnv({ width: 820, userAgent: IPADOS_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 5 });
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ transparency: 70 }));
		expect(getSurfaceMaterial()).toEqual({ ...DEFAULT_SURFACE_MATERIAL, transparency: 70 });
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass' }));
		expect(applySurfaceMaterial().mode).toBe('liquid-glass');
		expect(root.getAttribute('data-mz-material')).toBe('liquid-glass');
		setSurfaceMaterial({ mode: 'standard' });
		expect(root.hasAttribute('data-mz-material')).toBe(false);
	});

	it('defaults to liquid-glass on large screens only when responsive defaults are enabled', () => {
		document.documentElement.dataset.mzGlassDefault = 'true';
		expect(SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH).toBe(768);
		expect(getDefaultSurfaceMaterialMode()).toBe('liquid-glass');

		setEnv({ width: 768, userAgent: IPAD_UA, platform: 'iPad', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('liquid-glass');

		setEnv({ width: 820, userAgent: IPADOS_DESKTOP_UA, platform: 'MacIntel', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('liquid-glass');

		setEnv({ width: 800, userAgent: ANDROID_TABLET_UA, platform: 'Linux armv8l', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('liquid-glass');

		setEnv({ width: 767, userAgent: DESKTOP_UA, platform: 'Win32', maxTouchPoints: 0 });
		expect(getDefaultSurfaceMaterialMode()).toBe('standard');

		setEnv({ width: 390, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('standard');

		setEnv({ width: 932, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('standard');

		setEnv({ width: 915, userAgent: ANDROID_PHONE_UA, platform: 'Linux armv8l', maxTouchPoints: 5 });
		expect(getDefaultSurfaceMaterialMode()).toBe('standard');
	});

	it('returns responsive defaults when storage is empty or corrupt without writing to storage', () => {
		document.documentElement.dataset.mzGlassDefault = 'true';
		const desktopDefault = { ...DEFAULT_SURFACE_MATERIAL, mode: 'liquid-glass' as const };
		expect(getSurfaceMaterial()).toEqual(desktopDefault);
		expect(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY)).toBeNull();
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, '{not-json');
		expect(getSurfaceMaterial()).toEqual(desktopDefault);
		localStorage.setItem(
			SURFACE_MATERIAL_STORAGE_KEY,
			JSON.stringify({ mode: 'unknown', intensity: 'mega', lensRefraction: 'yes', transparency: 'nope' })
		);
		expect(getSurfaceMaterial()).toEqual(desktopDefault);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: -20 }));
		expect(getSurfaceMaterial().transparency).toBe(0);
		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ mode: 'liquid-glass', transparency: 140 }));
		expect(getSurfaceMaterial().transparency).toBe(100);

		localStorage.clear();
		setEnv({ width: 390, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
		expect(getSurfaceMaterial()).toEqual({ ...DEFAULT_SURFACE_MATERIAL, mode: 'standard' });
		expect(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY)).toBeNull();
	});

	it('preserves explicit user toggle across desktop and mobile reloads', () => {
		setSurfaceMaterial({ mode: 'standard' });
		expect(JSON.parse(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY) || '{}').mode).toBe('standard');
		expect(getSurfaceMaterial().mode).toBe('standard');
		expect(applySurfaceMaterial().mode).toBe('standard');
		expect(document.documentElement.hasAttribute('data-mz-material')).toBe(false);

		localStorage.clear();
		setEnv({ width: 390, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
		expect(getSurfaceMaterial().mode).toBe('standard');
		setSurfaceMaterial({ mode: 'liquid-glass' });
		expect(JSON.parse(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY) || '{}').mode).toBe('liquid-glass');
		expect(getSurfaceMaterial().mode).toBe('liquid-glass');
		expect(applySurfaceMaterial().mode).toBe('liquid-glass');
		expect(document.documentElement.getAttribute('data-mz-material')).toBe('liquid-glass');

		localStorage.clear();
		setEnv({ width: 1440, userAgent: DESKTOP_UA, platform: 'Win32', maxTouchPoints: 0 });
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);
		setSurfaceMaterial({ mode: 'liquid-glass' });
		expect(JSON.parse(localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY) || '{}').mode).toBe('liquid-glass');
		expect(listener).toHaveBeenCalledTimes(1);
		unsub();
	});

	it('syncs default mode on viewport resize only when user has no saved mode', () => {
		document.documentElement.dataset.mzGlassDefault = 'true';
		let isLarge = true;
		let viewportListener: (() => void) | null = null;
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			writable: true,
			value: (query: string) => ({
				matches: query === `(min-width: ${SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH}px)` ? isLarge : false,
				addEventListener: (_: string, fn: () => void) => {
					viewportListener = fn;
				},
				removeEventListener: () => {
					viewportListener = null;
				}
			})
		});

		const root = document.documentElement;
		const listener = jest.fn();
		const unsub = subscribeSurfaceMaterial(listener);
		applySurfaceMaterial();
		expect(root.getAttribute('data-mz-material')).toBe('liquid-glass');

		const stop = initSurfaceMaterialViewportSync();
		isLarge = false;
		setEnv({ width: 390 });
		viewportListener?.();
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(listener).toHaveBeenCalledTimes(1);

		isLarge = true;
		setEnv({ width: 1440 });
		viewportListener?.();
		expect(root.getAttribute('data-mz-material')).toBe('liquid-glass');
		expect(listener).toHaveBeenCalledTimes(2);

		setSurfaceMaterial({ mode: 'standard' });
		listener.mockClear();
		isLarge = false;
		setEnv({ width: 390 });
		viewportListener?.();
		isLarge = true;
		setEnv({ width: 1440 });
		viewportListener?.();
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(listener).not.toHaveBeenCalled();

		localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify({ transparency: 70 }));
		applySurfaceMaterial();
		expect(root.getAttribute('data-mz-material')).toBe('liquid-glass');
		isLarge = false;
		setEnv({ width: 390 });
		viewportListener?.();
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(getSurfaceMaterial().transparency).toBe(70);

		localStorage.clear();
		isLarge = false;
		setEnv({ width: 390, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
		applySurfaceMaterial();
		listener.mockClear();
		isLarge = true;
		setEnv({ width: 932 });
		viewportListener?.();
		expect(root.hasAttribute('data-mz-material')).toBe(false);
		expect(listener).not.toHaveBeenCalled();

		stop();
		unsub();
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
		Object.defineProperty(window, 'matchMedia', {
			configurable: true,
			writable: true,
			value: (query: string) => ({
				matches: query.includes('prefers-contrast'),
				addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
					mediaListener = fn;
				},
				removeEventListener: () => {
					mediaListener = null;
				}
			})
		});
		setSurfaceMaterial({ mode: 'liquid-glass' });
		const stop = initSurfaceMaterialContrastSync();
		expect(isSurfaceMaterialHighContrast()).toBe(true);
		expect(root.getAttribute('data-mz-glass-suppressed')).toBe('hc');
		mediaListener?.({ matches: false });
		expect(isSurfaceMaterialHighContrast()).toBe(false);
		expect(root.hasAttribute('data-mz-glass-suppressed')).toBe(false);
		stop();
	});

	it('keeps in-memory state and notifies listeners when localStorage.setItem throws', () => {
		setEnv({ width: 390, userAgent: IPHONE_UA, platform: 'iPhone', maxTouchPoints: 5 });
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
