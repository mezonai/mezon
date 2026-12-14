export type SurfaceMaterialMode = 'standard' | 'liquid-glass';

export type GlassIntensityPreset = 'subtle' | 'balanced' | 'vivid';

export interface SurfaceMaterialSettings {
	mode: SurfaceMaterialMode;
	intensity: GlassIntensityPreset;
	lensRefraction: boolean;
}

export const SURFACE_MATERIAL_STORAGE_KEY = 'mezon:surface-material:v1';

export const DEFAULT_SURFACE_MATERIAL: SurfaceMaterialSettings = {
	mode: 'standard',
	intensity: 'balanced',
	lensRefraction: true
};

const VALID_MODES = new Set<string>(['standard', 'liquid-glass']);
const VALID_INTENSITIES = new Set<string>(['subtle', 'balanced', 'vivid']);

let currentHighContrast = false;
const listeners = new Set<() => void>();

function sanitizeSettings(raw: unknown): SurfaceMaterialSettings {
	if (!raw || typeof raw !== 'object') {
		return { ...DEFAULT_SURFACE_MATERIAL };
	}
	const record = raw as Record<string, unknown>;
	const mode: SurfaceMaterialMode = typeof record['mode'] === 'string' && VALID_MODES.has(record['mode']) ? (record['mode'] as SurfaceMaterialMode) : DEFAULT_SURFACE_MATERIAL.mode;
	const intensity: GlassIntensityPreset =
		typeof record['intensity'] === 'string' && VALID_INTENSITIES.has(record['intensity'])
			? (record['intensity'] as GlassIntensityPreset)
			: DEFAULT_SURFACE_MATERIAL.intensity;
	const lensRefraction = typeof record['lensRefraction'] === 'boolean' ? record['lensRefraction'] : DEFAULT_SURFACE_MATERIAL.lensRefraction;
	return { mode, intensity, lensRefraction };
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
			return { ...DEFAULT_SURFACE_MATERIAL };
		}
		return sanitizeSettings(JSON.parse(raw));
	} catch {
		return { ...DEFAULT_SURFACE_MATERIAL };
	}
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
				root.setAttribute('data-mz-material', 'liquid-glass');
				root.setAttribute('data-mz-glass-intensity', resolved.intensity);
				root.setAttribute('data-mz-glass-refraction', resolved.lensRefraction ? 'on' : 'off');
				if (currentHighContrast) {
					root.setAttribute('data-mz-glass-suppressed', 'hc');
				} else {
					root.removeAttribute('data-mz-glass-suppressed');
				}
			} else {
				root.removeAttribute('data-mz-material');
				root.removeAttribute('data-mz-glass-intensity');
				root.removeAttribute('data-mz-glass-refraction');
				root.removeAttribute('data-mz-glass-suppressed');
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
			localStorage.setItem(SURFACE_MATERIAL_STORAGE_KEY, JSON.stringify(next));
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

export function subscribeSurfaceMaterial(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
