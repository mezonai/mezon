export type SurfaceMaterialMode = 'standard' | 'liquid-glass';

export type GlassIntensityPreset = 'subtle' | 'balanced' | 'vivid';

export interface SurfaceMaterialSettings {
	mode: SurfaceMaterialMode;
	intensity: GlassIntensityPreset;
	lensRefraction: boolean;
	transparency: number;
}

export const SURFACE_MATERIAL_STORAGE_KEY = 'mezon:surface-material:v1';
export const DEFAULT_GLASS_TRANSPARENCY = 50;
export const SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH = 768;

export const DEFAULT_SURFACE_MATERIAL: SurfaceMaterialSettings = {
	mode: 'standard',
	intensity: 'balanced',
	lensRefraction: true,
	transparency: DEFAULT_GLASS_TRANSPARENCY
};

const VALID_MODES = new Set<string>(['standard', 'liquid-glass']);
const VALID_INTENSITIES = new Set<string>(['subtle', 'balanced', 'vivid']);

const GLASS_OPACITY_VAR_NAMES = [
	'--mz-glass-surface-pct-light',
	'--mz-glass-elevated-pct-light',
	'--mz-glass-modal-pct-light',
	'--mz-glass-island-pct-light',
	'--mz-glass-side-pct-light',
	'--mz-glass-settings-pct-light',
	'--mz-glass-surface-pct-dark',
	'--mz-glass-elevated-pct-dark',
	'--mz-glass-modal-pct-dark',
	'--mz-glass-island-pct-dark',
	'--mz-glass-side-pct-dark',
	'--mz-glass-settings-pct-dark'
] as const;

let currentHighContrast = false;
let cachedRawStorage: string | null = null;
let cachedSettings: SurfaceMaterialSettings | null = null;
let cachedHasExplicitMode = false;
let cachedDefaultMode: SurfaceMaterialMode | null = null;
let hasUnpersistedSettings = false;
const listeners = new Set<() => void>();

function usesResponsiveGlassDefault(): boolean {
	return typeof document !== 'undefined' && document.documentElement.dataset.mzGlassDefault === 'true';
}

export function getDefaultSurfaceMaterialMode(): SurfaceMaterialMode {
	if (!usesResponsiveGlassDefault() || typeof window === 'undefined') {
		return 'standard';
	}
	let hasLargeViewport = false;
	if (typeof window.matchMedia === 'function') {
		try {
			hasLargeViewport = Boolean(window.matchMedia(`(min-width: ${SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH}px)`)?.matches);
		} catch {
			hasLargeViewport =
				typeof window.innerWidth === 'number' &&
				Number.isFinite(window.innerWidth) &&
				window.innerWidth >= SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH;
		}
	} else {
		hasLargeViewport =
			typeof window.innerWidth === 'number' &&
			Number.isFinite(window.innerWidth) &&
			window.innerWidth >= SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH;
	}
	if (!hasLargeViewport) {
		return 'standard';
	}
	if (typeof navigator !== 'undefined') {
		const ua = navigator.userAgent || '';
		const platform = navigator.platform || '';
		const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
		const isIPad = /iPad/i.test(ua) || platform === 'iPad' || (platform === 'MacIntel' && maxTouchPoints > 1);
		if (isIPad) {
			return 'liquid-glass';
		}
		const isPhone = /iPhone|iPod|Windows Phone|IEMobile|Opera Mini/i.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
		if (isPhone) {
			return 'standard';
		}
	}
	return 'liquid-glass';
}

function getDefaultSurfaceMaterial(defaultMode: SurfaceMaterialMode = getDefaultSurfaceMaterialMode()): SurfaceMaterialSettings {
	return {
		...DEFAULT_SURFACE_MATERIAL,
		mode: defaultMode
	};
}

function hasValidMode(raw: unknown): raw is Record<string, unknown> & { mode: SurfaceMaterialMode } {
	if (!raw || typeof raw !== 'object') {
		return false;
	}
	const mode = (raw as Record<string, unknown>)['mode'];
	return typeof mode === 'string' && VALID_MODES.has(mode);
}

function setAttrIfChanged(el: HTMLElement, name: string, value: string): void {
	if (typeof el.getAttribute === 'function' && el.getAttribute(name) === value) {
		return;
	}
	el.setAttribute(name, value);
}

function removeAttrIfPresent(el: HTMLElement, name: string): void {
	if (typeof el.hasAttribute === 'function' && !el.hasAttribute(name)) {
		return;
	}
	el.removeAttribute(name);
}

function setStylePropIfChanged(style: CSSStyleDeclaration, name: string, value: string): void {
	if (typeof style.getPropertyValue === 'function' && style.getPropertyValue(name) === value) {
		return;
	}
	style.setProperty(name, value);
}

function removeStylePropIfPresent(style: CSSStyleDeclaration, name: string): void {
	if (typeof style.getPropertyValue === 'function' && !style.getPropertyValue(name)) {
		return;
	}
	style.removeProperty(name);
}

function isSameSurfaceMaterial(a: SurfaceMaterialSettings, b: SurfaceMaterialSettings): boolean {
	return a.mode === b.mode && a.intensity === b.intensity && a.lensRefraction === b.lensRefraction && a.transparency === b.transparency;
}

function clampTransparency(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return DEFAULT_GLASS_TRANSPARENCY;
	}
	return Math.round(Math.max(0, Math.min(100, value)));
}

export function computeGlassOpacityVars(transparency: number): Record<string, string> {
	const t = clampTransparency(transparency) / 100;
	return {
		'--mz-glass-surface-pct-light': `${Math.round(92 - t * 64)}%`,
		'--mz-glass-elevated-pct-light': `${Math.round(96 - t * 44)}%`,
		'--mz-glass-modal-pct-light': `${Math.round(96 - t * 38)}%`,
		'--mz-glass-island-pct-light': `${Math.round(96 - t * 38)}%`,
		'--mz-glass-side-pct-light': `${Math.round(96 - t * 36)}%`,
		'--mz-glass-settings-pct-light': `${Math.round(97 - t * 29)}%`,
		'--mz-glass-surface-pct-dark': `${Math.round(88 - t * 68)}%`,
		'--mz-glass-elevated-pct-dark': `${Math.round(94 - t * 50)}%`,
		'--mz-glass-modal-pct-dark': `${Math.round(94 - t * 44)}%`,
		'--mz-glass-island-pct-dark': `${Math.round(94 - t * 46)}%`,
		'--mz-glass-side-pct-dark': `${Math.round(94 - t * 44)}%`,
		'--mz-glass-settings-pct-dark': `${Math.round(96 - t * 34)}%`
	};
}

function sanitizeSettings(raw: unknown, defaultMode: SurfaceMaterialMode = getDefaultSurfaceMaterialMode()): SurfaceMaterialSettings {
	if (!raw || typeof raw !== 'object') {
		return getDefaultSurfaceMaterial(defaultMode);
	}
	const record = raw as Record<string, unknown>;
	const mode: SurfaceMaterialMode = hasValidMode(record) ? record.mode : defaultMode;
	const intensity: GlassIntensityPreset =
		typeof record['intensity'] === 'string' && VALID_INTENSITIES.has(record['intensity'])
			? (record['intensity'] as GlassIntensityPreset)
			: DEFAULT_SURFACE_MATERIAL.intensity;
	const lensRefraction = typeof record['lensRefraction'] === 'boolean' ? record['lensRefraction'] : DEFAULT_SURFACE_MATERIAL.lensRefraction;
	const transparency = clampTransparency(record['transparency']);
	return { mode, intensity, lensRefraction, transparency };
}

function notifySurfaceMaterialListeners(): void {
	listeners.forEach((fn) => {
		try {
			fn();
		} catch {
			return;
		}
	});
}

export function getSurfaceMaterial(): SurfaceMaterialSettings {
	let raw: string | null = null;
	try {
		if (typeof localStorage === 'undefined') {
			return hasUnpersistedSettings && cachedSettings ? { ...cachedSettings } : getDefaultSurfaceMaterial();
		}
		raw = localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY);
	} catch {
		if (hasUnpersistedSettings && cachedSettings) {
			return { ...cachedSettings };
		}
		cachedRawStorage = null;
		cachedSettings = null;
		cachedHasExplicitMode = false;
		cachedDefaultMode = null;
		return getDefaultSurfaceMaterial();
	}
	if (
		raw === cachedRawStorage &&
		cachedSettings &&
		(hasUnpersistedSettings || cachedHasExplicitMode || cachedDefaultMode === getDefaultSurfaceMaterialMode())
	) {
		return { ...cachedSettings };
	}
	if (!raw) {
		cachedRawStorage = null;
		cachedSettings = null;
		cachedHasExplicitMode = false;
		cachedDefaultMode = null;
		hasUnpersistedSettings = false;
		return getDefaultSurfaceMaterial();
	}
	try {
		const parsedJson: unknown = JSON.parse(raw);
		const explicitMode = hasValidMode(parsedJson);
		const defaultMode = explicitMode ? 'standard' : getDefaultSurfaceMaterialMode();
		const parsed = sanitizeSettings(parsedJson, defaultMode);
		cachedRawStorage = raw;
		cachedSettings = parsed;
		cachedHasExplicitMode = explicitMode;
		cachedDefaultMode = explicitMode ? null : defaultMode;
		hasUnpersistedSettings = false;
		return { ...parsed };
	} catch {
		cachedRawStorage = null;
		cachedSettings = null;
		cachedHasExplicitMode = false;
		cachedDefaultMode = null;
		hasUnpersistedSettings = false;
		return getDefaultSurfaceMaterial();
	}
}

function hasExplicitSurfaceMaterialMode(): boolean {
	getSurfaceMaterial();
	return cachedHasExplicitMode || hasUnpersistedSettings;
}

export function isSurfaceMaterialHighContrast(): boolean {
	return currentHighContrast;
}

export function applySurfaceMaterial(settings?: SurfaceMaterialSettings, isHighContrast?: boolean): SurfaceMaterialSettings {
	const resolved = settings ? sanitizeSettings(settings) : getSurfaceMaterial();
	if (typeof isHighContrast === 'boolean') {
		currentHighContrast = isHighContrast;
	}
	if (typeof document !== 'undefined' && document.documentElement) {
		const root = document.documentElement;
		if (typeof root.setAttribute === 'function' && typeof root.removeAttribute === 'function') {
			if (resolved.mode === 'liquid-glass') {
				setAttrIfChanged(root, 'data-mz-material', 'liquid-glass');
				setAttrIfChanged(root, 'data-mz-glass-intensity', resolved.intensity);
				setAttrIfChanged(root, 'data-mz-glass-refraction', resolved.lensRefraction ? 'on' : 'off');
				setAttrIfChanged(root, 'data-mz-glass-transparency', String(resolved.transparency));
				if (root.style && typeof root.style.setProperty === 'function') {
					const opacityVars = computeGlassOpacityVars(resolved.transparency);
					Object.entries(opacityVars).forEach(([k, v]) => setStylePropIfChanged(root.style, k, v));
				}
				if (currentHighContrast) {
					setAttrIfChanged(root, 'data-mz-glass-suppressed', 'hc');
				} else {
					removeAttrIfPresent(root, 'data-mz-glass-suppressed');
				}
			} else {
				removeAttrIfPresent(root, 'data-mz-material');
				removeAttrIfPresent(root, 'data-mz-glass-intensity');
				removeAttrIfPresent(root, 'data-mz-glass-refraction');
				removeAttrIfPresent(root, 'data-mz-glass-transparency');
				removeAttrIfPresent(root, 'data-mz-glass-suppressed');
				if (root.style && typeof root.style.removeProperty === 'function') {
					GLASS_OPACITY_VAR_NAMES.forEach((k) => removeStylePropIfPresent(root.style, k));
				}
			}
		}
	}
	return resolved;
}

export function setSurfaceMaterial(partial: Partial<SurfaceMaterialSettings>): SurfaceMaterialSettings {
	const prev = getSurfaceMaterial();
	const next = sanitizeSettings({ ...prev, ...partial }, prev.mode);
	const changed = !isSameSurfaceMaterial(prev, next);
	const needsExplicitModePersist = hasValidMode(partial) && !cachedHasExplicitMode;
	const serialized = JSON.stringify(next);
	try {
		if (typeof localStorage !== 'undefined') {
			if (changed || hasUnpersistedSettings || needsExplicitModePersist) {
				if (serialized !== cachedRawStorage) {
					localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, serialized);
				}
				cachedRawStorage = serialized;
				cachedSettings = next;
				cachedHasExplicitMode = true;
				cachedDefaultMode = null;
				hasUnpersistedSettings = false;
			}
		} else if (changed || needsExplicitModePersist) {
			cachedRawStorage = null;
			cachedSettings = next;
			cachedHasExplicitMode = true;
			cachedDefaultMode = null;
			hasUnpersistedSettings = true;
		}
	} catch {
		let currentRaw: string | null = null;
		try {
			currentRaw = localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY);
		} catch {
			currentRaw = null;
		}
		cachedRawStorage = currentRaw;
		cachedSettings = next;
		cachedHasExplicitMode = true;
		cachedDefaultMode = null;
		hasUnpersistedSettings = true;
	}
	const applied = applySurfaceMaterial(next);
	if (changed) {
		notifySurfaceMaterialListeners();
	}
	return applied;
}

export function setSurfaceMaterialHighContrast(isHighContrast: boolean): void {
	if (currentHighContrast === isHighContrast) {
		return;
	}
	currentHighContrast = isHighContrast;
	applySurfaceMaterial(undefined, currentHighContrast);
	notifySurfaceMaterialListeners();
}

export function initSurfaceMaterialContrastSync(): () => void {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return () => undefined;
	}
	const mq = window.matchMedia('(prefers-contrast: more), (forced-colors: active)');
	setSurfaceMaterialHighContrast(Boolean(mq.matches));
	const onChange = (event: MediaQueryListEvent) => {
		setSurfaceMaterialHighContrast(Boolean(event.matches));
	};
	if (typeof mq.addEventListener === 'function') {
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	}
	return () => undefined;
}

export function initSurfaceMaterialViewportSync(): () => void {
	if (!usesResponsiveGlassDefault() || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
		return () => undefined;
	}
	const mq = window.matchMedia(`(min-width: ${SURFACE_MATERIAL_LARGE_SCREEN_MIN_WIDTH}px)`);
	const onChange = () => {
		if (hasExplicitSurfaceMaterialMode()) {
			return;
		}
		const next = getSurfaceMaterial();
		const wasGlass =
			typeof document !== 'undefined' &&
			typeof document.documentElement?.getAttribute === 'function' &&
			document.documentElement.getAttribute('data-mz-material') === 'liquid-glass';
		if ((next.mode === 'liquid-glass') === wasGlass) {
			return;
		}
		applySurfaceMaterial(next);
		notifySurfaceMaterialListeners();
	};
	if (typeof mq.addEventListener === 'function') {
		mq.addEventListener('change', onChange);
		return () => mq.removeEventListener('change', onChange);
	}
	return () => undefined;
}

export function subscribeSurfaceMaterial(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
