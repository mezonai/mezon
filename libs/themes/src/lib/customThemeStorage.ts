import type { CustomThemeSpecV1, CustomThemeStoreV1, StandardThemeName, ThemeDensityPreset, ThemeRadiusPreset } from './customThemeTypes';
import { ALLOWED_CUSTOM_CSS_VARS, QUY_DAO_PRESETS, deriveCustomTheme, validateCustomThemeSpec } from './oklchEngine';

export const MAX_CUSTOM_THEMES = 10;
export const DEFAULT_STANDARD_THEME: StandardThemeName = 'purple_haze';
export const CUSTOM_THEME_BOOT_CACHE_KEY = 'mezon:custom-theme-boot:v1';
export const CUSTOM_THEME_STORAGE_PREFIX = 'mezon:custom-themes:v1:';

const STANDARD_THEME_SET = new Set<string>(QUY_DAO_PRESETS.map((p) => p.key));

export function isStandardThemeName(value: string): value is StandardThemeName {
	return STANDARD_THEME_SET.has(value);
}

export function isCustomThemeId(value: string): value is `custom:${string}` {
	return typeof value === 'string' && value.startsWith('custom:') && value.length > 7;
}

export function getCustomThemeStorageKey(userId?: string | null): string {
	const safeUid = userId && /^[a-z0-9_-]{1,64}$/i.test(userId) ? userId : 'default';
	return `${CUSTOM_THEME_STORAGE_PREFIX}${safeUid}`;
}

export interface CustomThemeBootCache {
	themeId: string;
	userId?: string | null;
	isLight: boolean;
	radius?: ThemeRadiusPreset;
	density?: ThemeDensityPreset;
	cssVars: Record<string, string>;
}

function defaultStore(): CustomThemeStoreV1 {
	return {
		v: 1,
		lastStandardTheme: DEFAULT_STANDARD_THEME,
		activeCustomThemeId: null,
		customThemes: [],
		expiredFallbackNotice: false,
		updatedAt: Date.now()
	};
}

export function loadCustomThemeStore(userId?: string | null): CustomThemeStoreV1 {
	try {
		if (typeof localStorage === 'undefined') return defaultStore();
		const raw = localStorage.getItem(getCustomThemeStorageKey(userId));
		if (!raw) return defaultStore();
		const parsed = JSON.parse(raw) as Partial<CustomThemeStoreV1>;
		const lastStandardTheme: StandardThemeName =
			typeof parsed.lastStandardTheme === 'string' && isStandardThemeName(parsed.lastStandardTheme)
				? parsed.lastStandardTheme
				: DEFAULT_STANDARD_THEME;

		const validThemes: CustomThemeSpecV1[] = [];
		const seenIds = new Set<string>();
		if (Array.isArray(parsed.customThemes)) {
			for (const entry of parsed.customThemes) {
				if (validThemes.length >= MAX_CUSTOM_THEMES) break;
				const checked = validateCustomThemeSpec(entry);
				if (checked.ok && checked.spec && !seenIds.has(checked.spec.id)) {
					seenIds.add(checked.spec.id);
					validThemes.push(checked.spec);
				}
			}
		}

		const activeCustomThemeId =
			typeof parsed.activeCustomThemeId === 'string' && seenIds.has(parsed.activeCustomThemeId) ? parsed.activeCustomThemeId : null;

		return {
			v: 1,
			lastStandardTheme,
			activeCustomThemeId,
			customThemes: validThemes,
			expiredFallbackNotice: Boolean(parsed.expiredFallbackNotice),
			updatedAt: Number(parsed.updatedAt) || Date.now()
		};
	} catch {
		return defaultStore();
	}
}

export function saveCustomThemeStore(store: CustomThemeStoreV1, userId?: string | null): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(getCustomThemeStorageKey(userId), JSON.stringify({ ...store, v: 1, updatedAt: Date.now() }));
	} catch {
		return;
	}
}

export function writeCustomThemeBootCache(spec: CustomThemeSpecV1, userId?: string | null): void {
	try {
		if (typeof localStorage === 'undefined') return;
		const derived = deriveCustomTheme(spec);
		const safeVars: Record<string, string> = {};
		for (const [key, val] of Object.entries(derived.cssVars)) {
			if (ALLOWED_CUSTOM_CSS_VARS.has(key)) {
				safeVars[key] = val;
			}
		}
		const payload: CustomThemeBootCache = {
			themeId: `custom:${spec.id}`,
			userId: userId || null,
			isLight: derived.isLight,
			radius: derived.spec.chrome?.radius ?? 'default',
			density: derived.spec.chrome?.density ?? 'comfortable',
			cssVars: safeVars
		};
		localStorage.setItem(CUSTOM_THEME_BOOT_CACHE_KEY, JSON.stringify(payload));
	} catch {
		return;
	}
}

export function clearCustomThemeBootCache(): void {
	try {
		if (typeof localStorage === 'undefined') return;
		localStorage.removeItem(CUSTOM_THEME_BOOT_CACHE_KEY);
	} catch {
		return;
	}
}

export function upsertCustomTheme(
	spec: CustomThemeSpecV1,
	userId?: string | null
): { ok: boolean; error?: string; store: CustomThemeStoreV1; saved?: CustomThemeSpecV1 } {
	const store = loadCustomThemeStore(userId);
	const validated = validateCustomThemeSpec(spec);
	if (!validated.ok || !validated.spec) {
		return { ok: false, error: validated.errors[0] || 'Invalid theme specification.', store };
	}

	const normalized = validated.spec;
	const derived = deriveCustomTheme(normalized);
	if (derived.report.hardBlocked) {
		return { ok: false, error: 'Primary text contrast is below 3.0:1.', store };
	}

	const idx = store.customThemes.findIndex((item) => item.id === normalized.id);
	if (idx >= 0) {
		store.customThemes[idx] = normalized;
	} else {
		if (store.customThemes.length >= MAX_CUSTOM_THEMES) {
			return { ok: false, error: `Maximum of ${MAX_CUSTOM_THEMES} custom themes reached.`, store };
		}
		store.customThemes.push(normalized);
	}

	store.activeCustomThemeId = normalized.id;
	store.expiredFallbackNotice = false;
	saveCustomThemeStore(store, userId);
	writeCustomThemeBootCache(normalized, userId);
	return { ok: true, store, saved: normalized };
}

export function removeCustomTheme(themeId: string, userId?: string | null): CustomThemeStoreV1 {
	const store = loadCustomThemeStore(userId);
	store.customThemes = store.customThemes.filter((item) => item.id !== themeId);
	if (store.activeCustomThemeId === themeId) {
		store.activeCustomThemeId = null;
		clearCustomThemeBootCache();
	}
	saveCustomThemeStore(store, userId);
	return store;
}

export function recordLastStandardTheme(themeName: StandardThemeName, userId?: string | null): CustomThemeStoreV1 {
	const store = loadCustomThemeStore(userId);
	store.lastStandardTheme = themeName;
	store.activeCustomThemeId = null;
	saveCustomThemeStore(store, userId);
	clearCustomThemeBootCache();
	return store;
}

export function findStoredCustomTheme(themeIdOrKey: string, userId?: string | null): CustomThemeSpecV1 | null {
	const id = isCustomThemeId(themeIdOrKey) ? themeIdOrKey.slice(7) : themeIdOrKey;
	const store = loadCustomThemeStore(userId);
	return store.customThemes.find((item) => item.id === id) ?? null;
}

export function dismissExpiredFallbackNotice(userId?: string | null): CustomThemeStoreV1 {
	const store = loadCustomThemeStore(userId);
	store.expiredFallbackNotice = false;
	saveCustomThemeStore(store, userId);
	return store;
}

export function reconcileProEntitlement(
	currentThemeId: string,
	isPro: boolean,
	userId?: string | null
): { fallbackTheme: StandardThemeName | null; store: CustomThemeStoreV1 } {
	const store = loadCustomThemeStore(userId);
	if (isPro) {
		if (store.expiredFallbackNotice) {
			store.expiredFallbackNotice = false;
			saveCustomThemeStore(store, userId);
		}
		return { fallbackTheme: null, store };
	}

	if (isCustomThemeId(currentThemeId)) {
		store.activeCustomThemeId = null;
		store.expiredFallbackNotice = true;
		saveCustomThemeStore(store, userId);
		clearCustomThemeBootCache();
		return { fallbackTheme: store.lastStandardTheme, store };
	}

	return { fallbackTheme: null, store };
}
