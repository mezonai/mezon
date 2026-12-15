export { AVAILABLE_THEMES, DEFAULT_THEME, THEME_NAMES, ThemeManager } from './lib/ThemeManager';
export type { ThemeConfig, ThemeName } from './lib/ThemeManager';

export { useTheme } from './hooks/useTheme';
export type { UseThemeReturn } from './hooks/useTheme';

export {
	DEFAULT_GLASS_TRANSPARENCY,
	DEFAULT_SURFACE_MATERIAL,
	SURFACE_MATERIAL_STORAGE_KEY,
	applySurfaceMaterial,
	computeGlassOpacityVars,
	getSurfaceMaterial,
	initSurfaceMaterialContrastSync,
	isSurfaceMaterialHighContrast,
	setSurfaceMaterial,
	setSurfaceMaterialHighContrast,
	subscribeSurfaceMaterial
} from './lib/surfaceMaterial';
export type { GlassIntensityPreset, SurfaceMaterialMode, SurfaceMaterialSettings } from './lib/surfaceMaterial';
