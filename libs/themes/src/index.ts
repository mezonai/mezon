export { AVAILABLE_THEMES, DEFAULT_THEME, LIGHT_THEMES, THEME_NAMES, ThemeManager } from './lib/ThemeManager';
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
	setSurfaceMaterial,
	setSurfaceMaterialHighContrast,
	subscribeSurfaceMaterial
} from './lib/surfaceMaterial';
export type { GlassIntensityPreset, SurfaceMaterialMode, SurfaceMaterialSettings } from './lib/surfaceMaterial';

export {
	ALLOWED_CUSTOM_CSS_VARS,
	QUY_DAO_PRESETS,
	SAMPLE_PRO_MODS,
	STUDIO_PRESETS,
	adaptRoleColor,
	decodeShareCode,
	deriveCustomTheme,
	encodeShareCode,
	hexToRgb,
	oklchToRgb,
	relativeLuminance,
	rgbToHex,
	rgbToOklch,
	sanitizeThemeName,
	slugifyThemeName,
	solveBalancedIconColor,
	validateCustomThemeSpec,
	wcagContrast
} from './lib/oklchEngine';

export {
	CUSTOM_THEME_BOOT_CACHE_KEY,
	CUSTOM_THEME_STORAGE_PREFIX,
	DEFAULT_STANDARD_THEME,
	MAX_CUSTOM_THEMES,
	clearCustomThemeBootCache,
	dismissExpiredFallbackNotice,
	findStoredCustomTheme,
	getCustomThemeStorageKey,
	isCustomThemeId,
	isStandardThemeName,
	loadCustomThemeStore,
	reconcileProEntitlement,
	recordLastStandardTheme,
	removeCustomTheme,
	saveCustomThemeStore,
	upsertCustomTheme,
	writeCustomThemeBootCache
} from './lib/customThemeStorage';

export type {
	ActiveSurfaceContext,
	ContrastCheckItem,
	ContrastGrade,
	ContrastReport,
	CustomThemeBackdrop,
	CustomThemeChrome,
	CustomThemeSeed,
	CustomThemeSpecV1,
	CustomThemeStoreV1,
	CustomThemeSurfaceOverrides,
	DerivedThemeResult,
	DerivedThemeTokens,
	PresetDefinition,
	StandardThemeName,
	ThemeBaseMode,
	ThemeContrastPolicy,
	ThemeDensityPreset,
	ThemeGroup,
	ThemeId,
	ThemeRadiusPreset,
	ThemeRailTone,
	ValidationResult
} from './lib/customThemeTypes';
