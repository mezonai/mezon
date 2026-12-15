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
const listeners = new Set<() => void>();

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

function sanitizeSettings(raw: unknown): SurfaceMaterialSettings {
	if (!raw || typeof raw !== 'object') {
		return { ...DEFAULT_SURFACE_MATERIAL };
	}
	const record = raw as Record<string, unknown>;
	const mode: SurfaceMaterialMode =
		typeof record['mode'] === 'string' && VALID_MODES.has(record['mode']) ? (record['mode'] as SurfaceMaterialMode) : DEFAULT_SURFACE_MATERIAL.mode;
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
	try {
		if (typeof localStorage === 'undefined') {
			return { ...DEFAULT_SURFACE_MATERIAL };
		}
		const raw = localStorage.getItem(SURFACE_MATERIAL_STORAGE_KEY);
		if (!raw) {
			cachedRawStorage = null;
			cachedSettings = null;
			return { ...DEFAULT_SURFACE_MATERIAL };
		}
		if (raw === cachedRawStorage && cachedSettings) {
			return { ...cachedSettings };
		}
		const parsed = sanitizeSettings(JSON.parse(raw));
		cachedRawStorage = raw;
		cachedSettings = parsed;
		return { ...parsed };
	} catch {
		cachedRawStorage = null;
		cachedSettings = null;
		return { ...DEFAULT_SURFACE_MATERIAL };
	}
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
					GLASS_OPACITY_VAR_NAMES.forEach((k) => root.style.removeProperty(k));
				}
			}
		}
	}
	return resolved;
}

export function setSurfaceMaterial(partial: Partial<SurfaceMaterialSettings>): SurfaceMaterialSettings {
	const prev = getSurfaceMaterial();
	const next = sanitizeSettings({ ...prev, ...partial });
	try {
		if (typeof localStorage !== 'undefined') {
			const serialized = JSON.stringify(next);
			if (serialized !== cachedRawStorage) {
				localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, serialized);
			}
			cachedRawStorage = serialized;
			cachedSettings = next;
		}
	} catch {
		return applySurfaceMaterial(next);
	}
	const applied = applySurfaceMaterial(next);
	notifySurfaceMaterialListeners();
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

export function subscribeSurfaceMaterial(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
