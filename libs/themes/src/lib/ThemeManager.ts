import {
	CUSTOM_THEME_BOOT_CACHE_KEY,
	DEFAULT_STANDARD_THEME,
	clearCustomThemeBootCache,
	findStoredCustomTheme,
	isCustomThemeId,
	isStandardThemeName,
	loadCustomThemeStore,
	recordLastStandardTheme,
	writeCustomThemeBootCache
} from './customThemeStorage';
import type {
	ActiveSurfaceContext,
	CustomThemeSpecV1,
	DerivedThemeResult,
	StandardThemeName,
	ThemeDensityPreset,
	ThemeGroup,
	ThemeId,
	ThemeRadiusPreset
} from './customThemeTypes';
import { ALLOWED_CUSTOM_CSS_VARS, QUY_DAO_PRESETS, deriveCustomTheme } from './oklchEngine';
import { setSurfaceMaterialHighContrast } from './surfaceMaterial';

export interface ThemeConfig {
	name: StandardThemeName;
	displayName: string;
	cssFile: string;
	color: string;
	group: ThemeGroup;
}

export const AVAILABLE_THEMES = [
	{
		name: 'dark',
		displayName: 'Dark Theme',
		color: '#26272B',
		cssFile: '/assets/themes/dark.css',
		group: 'quy-dao'
	},
	{
		name: 'light',
		displayName: 'Light Theme',
		color: '#FFFFFF',
		cssFile: '/assets/themes/light.css',
		group: 'quy-dao'
	},
	{
		name: 'sunrise',
		displayName: 'Sunrise Theme',
		color: 'linear-gradient(135deg, #e0c3fc, #fbc2eb, #fcd5ce, #fff1eb)',
		cssFile: '/assets/themes/sunrise.css',
		group: 'quy-dao'
	},
	{
		name: 'purple_haze',
		displayName: 'Purple Haze',
		color: 'linear-gradient(135deg, #a78bfa, #f472b6, #60a5fa)',
		cssFile: '/assets/themes/purple_haze.css',
		group: 'quy-dao'
	},
	{
		name: 'redDark',
		displayName: 'Red Dark',
		color: 'linear-gradient(135deg, #3b0a0a, #7f1d1d, #e11d48)',
		cssFile: '/assets/themes/redDark.css',
		group: 'quy-dao'
	},
	{
		name: 'abyss_dark',
		displayName: 'Abyss Dark',
		color: 'linear-gradient(135deg, #0f172a, #1e3a8a, #6d28d9)',
		cssFile: '/assets/themes/abyss_dark_.css',
		group: 'quy-dao'
	},
	{
		name: 'berrynade',
		displayName: 'Berry nade',
		color: 'linear-gradient(rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.7)), linear-gradient(161.03deg, rgb(175, 26, 108) 18.79%, rgb(194, 107, 32) 49.76%, rgb(231, 165, 37) 80.72%)',
		cssFile: '/assets/themes/berrynade.css',
		group: 'quy-dao'
	},
	{
		name: 'cisher',
		displayName: 'Cisher',
		color: 'linear-gradient(rgba(255, 255, 255, 0.65), rgba(255, 255, 255, 0.65)), linear-gradient(rgb(243, 179, 54) 31.1%, rgb(238, 133, 88) 67.09%)',
		cssFile: '/assets/themes/cisher.css',
		group: 'quy-dao'
	},
	{
		name: 'sunset',
		displayName: 'Sunset',
		color: 'linear-gradient(rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.7)), linear-gradient(141.68deg, rgb(72, 40, 140) 27.57%, rgb(219, 127, 75) 71.25%)',
		cssFile: '/assets/themes/sunset.css',
		group: 'quy-dao'
	},
	{
		name: 'contrast',
		displayName: 'High Contrast',
		color: '#000000',
		cssFile: '/assets/themes/contrast.css',
		group: 'quy-dao'
	},
	{
		name: 'calm_daylight',
		displayName: 'Calm Daylight',
		color: 'linear-gradient(135deg, #eceee9 0%, #f6f7f5 55%, #1f7a6b 100%)',
		cssFile: '/assets/themes/calm_daylight.css',
		group: 'studio'
	},
	{
		name: 'night_amber',
		displayName: 'Obsidian Amber',
		color: 'linear-gradient(135deg, #0b0e14 0%, #161b24 60%, #f0a46a 100%)',
		cssFile: '/assets/themes/night_amber.css',
		group: 'studio'
	},
	{
		name: 'coral_studio',
		displayName: 'Coral Studio',
		color: 'linear-gradient(135deg, #141720 0%, #f3f4f7 55%, #c8421b 100%)',
		cssFile: '/assets/themes/coral_studio.css',
		group: 'studio'
	},
	{
		name: 'mezon_violet',
		displayName: 'Mezon Violet',
		color: 'linear-gradient(135deg, #5c0f97 0%, #f3eafb 55%, #7d24cc 100%)',
		cssFile: '/assets/themes/mezon_violet.css',
		group: 'studio'
	}
] as const satisfies readonly ThemeConfig[];

export type ThemeName = ThemeId;
export const THEME_NAMES: StandardThemeName[] = AVAILABLE_THEMES.map((theme) => theme.name);
export const DEFAULT_THEME: StandardThemeName = DEFAULT_STANDARD_THEME;
export const LIGHT_THEMES: StandardThemeName[] = ['light', 'sunrise', 'cisher', 'calm_daylight', 'coral_studio', 'mezon_violet'];

let loadingOverlay: HTMLDivElement | null = null;
let latestThemeLoadId = 0;
let loadingOverlayOwnerId: number | null = null;
let activeUserId: string | null = null;
let appliedThemeKey: string | null = null;
let inFlightThemeKey: string | null = null;
let appliedCustomProps: string[] = [];
let previewSpecActive: CustomThemeSpecV1 | null = null;
let activeSurfaceContext: ActiveSurfaceContext = buildSurfaceContextForStandard(DEFAULT_STANDARD_THEME);
const listeners = new Set<() => void>();

const THEME_STYLESHEET_TIMEOUT_MS = 15_000;
const CHAT_APP_BASE_PATH = '/chat/';

function safeParseJson(raw: string | null): Record<string, unknown> | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

function readPersistedUserId(): string | null {
	if (typeof localStorage === 'undefined') return null;
	const account = safeParseJson(localStorage.getItem('persist:account'));
	if (account && typeof account['userProfile'] === 'string') {
		const profile = safeParseJson(account['userProfile']);
		const user = profile?.['user'] as Record<string, unknown> | undefined;
		if (typeof user?.['id'] === 'string' && user['id'].length > 0) return user['id'];
	}
	const auth = safeParseJson(localStorage.getItem('persist:auth'));
	if (auth && typeof auth['session'] === 'string') {
		const session = safeParseJson(auth['session']);
		if (typeof session?.['user_id'] === 'string' && session['user_id'].length > 0) return session['user_id'];
	}
	const boot = safeParseJson(localStorage.getItem(CUSTOM_THEME_BOOT_CACHE_KEY));
	if (typeof boot?.['userId'] === 'string' && boot['userId'].length > 0) return boot['userId'];
	return null;
}

function resolveEffectiveUserId(): string | null {
	if (activeUserId) return activeUserId;
	return readPersistedUserId();
}

function computeAppliedThemeKey(themeName: string, userId: string | null): string | null {
	if (isCustomThemeId(themeName)) {
		const spec = findStoredCustomTheme(themeName, userId);
		return spec ? `${themeName}:${spec.updatedAt ?? ''}` : null;
	}
	if (isStandardThemeName(themeName)) {
		return themeName;
	}
	return null;
}

function notifyListeners(): void {
	setSurfaceMaterialHighContrast(Boolean(activeSurfaceContext.isHighContrast));
	listeners.forEach((fn) => {
		try {
			fn();
		} catch {
			return;
		}
	});
}

function buildSurfaceContextFromDerived(themeId: string, derived: DerivedThemeResult): ActiveSurfaceContext {
	const isHighContrast = derived.mode === 'hc' || derived.spec.chrome?.contrastPolicy === 'aaa';
	return {
		themeId,
		chatHex: derived.worstChatHex,
		sideHex: derived.worstSideHex,
		mentionBgHex: derived.mentionBgHex,
		targetContrast: isHighContrast ? 7.0 : 4.5,
		isLight: derived.isLight,
		isHighContrast
	};
}

function buildSurfaceContextForStandard(themeName: StandardThemeName): ActiveSurfaceContext {
	const preset = QUY_DAO_PRESETS.find((p) => p.key === themeName) ?? QUY_DAO_PRESETS[0];
	return buildSurfaceContextFromDerived(themeName, deriveCustomTheme(preset.spec));
}

function applyRootModeClass(isLight: boolean): void {
	if (typeof document === 'undefined' || !document.documentElement) return;
	if (document.documentElement.classList) {
		document.documentElement.classList.toggle('dark', !isLight);
	}
	if (document.documentElement.style) {
		document.documentElement.style.colorScheme = isLight ? 'light' : 'dark';
	}
}

function applyInlineCssVars(cssVars: Record<string, string>): void {
	if (typeof document === 'undefined' || !document.documentElement?.style) return;
	const style = document.documentElement.style;
	const nextProps: string[] = [];
	for (const [prop, value] of Object.entries(cssVars)) {
		if (!ALLOWED_CUSTOM_CSS_VARS.has(prop)) continue;
		style.setProperty(prop, value);
		nextProps.push(prop);
	}
	for (const oldProp of appliedCustomProps) {
		if (!nextProps.includes(oldProp)) {
			style.removeProperty(oldProp);
		}
	}
	appliedCustomProps = nextProps;
}

function applyRootChromeAttrs(radius?: ThemeRadiusPreset, density?: ThemeDensityPreset): void {
	if (typeof document === 'undefined' || !document.documentElement) return;
	const root = document.documentElement;
	if (typeof root.setAttribute !== 'function' || typeof root.removeAttribute !== 'function') return;
	if (radius && radius !== 'default') {
		root.setAttribute('data-mz-radius', radius);
	} else {
		root.removeAttribute('data-mz-radius');
	}
	if (density && density !== 'comfortable') {
		root.setAttribute('data-mz-density', density);
	} else {
		root.removeAttribute('data-mz-density');
	}
}

function clearInlineCustomVars(): void {
	applyRootChromeAttrs();
	if (typeof document === 'undefined' || !document.documentElement?.style) {
		appliedCustomProps = [];
		return;
	}
	const style = document.documentElement.style;
	if (appliedCustomProps.length > 0) {
		for (const prop of appliedCustomProps) {
			style.removeProperty(prop);
		}
	} else {
		ALLOWED_CUSTOM_CSS_VARS.forEach((prop) => {
			if (style.getPropertyValue(prop)) {
				style.removeProperty(prop);
			}
		});
	}
	appliedCustomProps = [];
}

export class ThemeManager {
	private static getThemeStylesheetUrl(cssFile: string): string {
		const appBasePath = process.env['NODE_ENV'] === 'production' ? CHAT_APP_BASE_PATH : '/';
		return `${appBasePath}${cssFile.replace(/^\/+/, '')}`;
	}

	static setActiveUserId(userId?: string | null): void {
		activeUserId = userId || null;
	}

	static getActiveUserId(): string | null {
		return activeUserId;
	}

	static isThemeApplied(themeName: string): boolean {
		if (previewSpecActive !== null) return false;
		const key = computeAppliedThemeKey(themeName, resolveEffectiveUserId());
		if (!key) return false;
		return appliedThemeKey === key || inFlightThemeKey === key;
	}

	static subscribe(listener: () => void): () => void {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	}

	static getActiveSurfaceContext(): ActiveSurfaceContext {
		return activeSurfaceContext;
	}

	static isLightTheme(themeName: string): boolean {
		if (isCustomThemeId(themeName)) {
			const spec = findStoredCustomTheme(themeName, resolveEffectiveUserId());
			if (spec) return spec.baseMode === 'light';
			return false;
		}
		return LIGHT_THEMES.includes(themeName as StandardThemeName);
	}

	static getAppearanceType(themeName: string): 'light' | 'dark' {
		return this.isLightTheme(themeName) ? 'light' : 'dark';
	}

	static applyPreviewSpec(spec: CustomThemeSpecV1): DerivedThemeResult {
		const derived = deriveCustomTheme(spec);
		previewSpecActive = derived.spec;
		appliedThemeKey = null;
		applyInlineCssVars(derived.cssVars);
		applyRootModeClass(derived.isLight);
		applyRootChromeAttrs(derived.spec.chrome?.radius, derived.spec.chrome?.density);
		activeSurfaceContext = buildSurfaceContextFromDerived(`preview:${derived.spec.id}`, derived);
		notifyListeners();
		return derived;
	}

	static clearPreviewSpec(fallbackThemeId?: string): void {
		previewSpecActive = null;
		const uid = resolveEffectiveUserId();
		const target = fallbackThemeId || this.getCurrentTheme();
		if (isCustomThemeId(target)) {
			const stored = findStoredCustomTheme(target, uid);
			if (stored) {
				const derived = deriveCustomTheme(stored);
				applyInlineCssVars(derived.cssVars);
				applyRootModeClass(derived.isLight);
				applyRootChromeAttrs(derived.spec.chrome?.radius, derived.spec.chrome?.density);
				appliedThemeKey = computeAppliedThemeKey(target, uid);
				activeSurfaceContext = buildSurfaceContextFromDerived(target, derived);
				notifyListeners();
				return;
			}
		}
		const stdName: StandardThemeName = isStandardThemeName(target) ? target : DEFAULT_THEME;
		clearInlineCustomVars();
		applyRootModeClass(this.isLightTheme(stdName));
		appliedThemeKey = stdName;
		activeSurfaceContext = buildSurfaceContextForStandard(stdName);
		notifyListeners();
	}

	static isPreviewActive(): boolean {
		return previewSpecActive !== null;
	}

	private static showLoadingOverlay(ownerId: number): void {
		this.hideLoadingOverlay();
		loadingOverlayOwnerId = ownerId;

		loadingOverlay = document.createElement('div');
		loadingOverlay.id = 'theme-loading-overlay';
		loadingOverlay.innerHTML = `
			<div style="
				position: fixed;
				top: 0;
				left: 0;
				width: 100%;
				height: 100%;
				background: rgba(0, 0, 0, 0.8);
				display: flex;
				justify-content: center;
				align-items: center;
				z-index: 9999;
				backdrop-filter: blur(4px);
			">
				<div style="
					background: rgba(255, 255, 255, 0.1);
					padding: 20px;
					border-radius: 12px;
					display: flex;
					flex-direction: column;
					align-items: center;
					gap: 12px;
				">
					<div style="
						width: 32px;
						height: 32px;
						border: 3px solid rgba(255, 255, 255, 0.3);
						border-top: 3px solid white;
						border-radius: 50%;
						animation: spin 1s linear infinite;
					"></div>
					<div style="color: white; font-size: 14px;">Loading theme...</div>
				</div>
			</div>
			<style>
				@keyframes spin {
					0% { transform: rotate(0deg); }
					100% { transform: rotate(360deg); }
				}
			</style>
		`;

		document.body.appendChild(loadingOverlay);
	}

	private static hideLoadingOverlay(ownerId?: number): void {
		if (ownerId !== undefined && loadingOverlayOwnerId !== ownerId) return;
		if (loadingOverlay) {
			loadingOverlay.remove();
			loadingOverlay = null;
		}
		loadingOverlayOwnerId = null;
	}

	private static async attachBaseStylesheet(theme: ThemeConfig, requestId: number): Promise<boolean> {
		let pendingThemeLink: HTMLLinkElement | null = null;
		try {
			const stylesheetUrl = this.getThemeStylesheetUrl(theme.cssFile);
			const link = document.createElement('link');
			link.rel = 'stylesheet';
			link.href = stylesheetUrl;
			link.id = `theme-${theme.name}`;
			pendingThemeLink = link;

			await new Promise<void>((resolve, reject) => {
				const timeoutId = setTimeout(() => {
					link.onload = null;
					link.onerror = null;
					reject(new Error(`Timed out loading theme stylesheet "${stylesheetUrl}"`));
				}, THEME_STYLESHEET_TIMEOUT_MS);

				const cleanup = () => {
					clearTimeout(timeoutId);
					link.onload = null;
					link.onerror = null;
				};

				link.onload = () => {
					cleanup();
					resolve();
				};

				link.onerror = () => {
					cleanup();
					reject(new Error(`Failed to load theme stylesheet "${stylesheetUrl}"`));
				};

				try {
					document.head.appendChild(link);
				} catch (error) {
					cleanup();
					reject(error);
				}
			});

			if (requestId !== latestThemeLoadId) {
				link.remove();
				return false;
			}

			const existingThemeLinks = document.querySelectorAll('link[id^="theme-"]');
			existingThemeLinks.forEach((existingLink) => {
				if (existingLink !== link) existingLink.remove();
			});

			return true;
		} catch (error) {
			pendingThemeLink?.remove();
			throw error;
		}
	}

	static async loadTheme(themeName: string, showLoading = true): Promise<'light' | 'dark'> {
		const uid = resolveEffectiveUserId();
		if (isCustomThemeId(themeName)) {
			const customSpec = findStoredCustomTheme(themeName, uid);
			if (!customSpec) {
				const fallback = loadCustomThemeStore(uid).lastStandardTheme || DEFAULT_THEME;
				appliedThemeKey = null;
				clearInlineCustomVars();
				clearCustomThemeBootCache();
				return this.loadTheme(fallback, showLoading);
			}

			const targetKey = `${themeName}:${customSpec.updatedAt ?? ''}`;
			const requestId = ++latestThemeLoadId;
			inFlightThemeKey = targetKey;
			const basePresetName: StandardThemeName = customSpec.baseMode === 'light' ? 'light' : customSpec.baseMode === 'hc' ? 'contrast' : 'dark';
			const baseTheme = AVAILABLE_THEMES.find((t) => t.name === basePresetName) ?? AVAILABLE_THEMES[0];

			try {
				try {
					const applied = await this.attachBaseStylesheet(baseTheme, requestId);
					if (!applied) {
						return this.getAppearanceType(this.getCurrentTheme());
					}
				} catch (error) {
					console.error(`Failed to load base stylesheet for custom theme "${themeName}":`, error);
				}

				if (requestId !== latestThemeLoadId) {
					return this.getAppearanceType(this.getCurrentTheme());
				}

				const derived = deriveCustomTheme(customSpec);
				previewSpecActive = null;
				applyInlineCssVars(derived.cssVars);
				applyRootModeClass(derived.isLight);
				applyRootChromeAttrs(derived.spec.chrome?.radius, derived.spec.chrome?.density);
				localStorage.setItem('current-theme', themeName);
				writeCustomThemeBootCache(derived.spec, uid);
				appliedThemeKey = targetKey;
				activeSurfaceContext = buildSurfaceContextFromDerived(themeName, derived);
				notifyListeners();
				return derived.isLight ? 'light' : 'dark';
			} finally {
				if (inFlightThemeKey === targetKey) {
					inFlightThemeKey = null;
				}
			}
		}

		const theme = AVAILABLE_THEMES.find((t) => t.name === themeName);

		if (!theme) {
			console.warn(`Theme "${themeName}" not found, falling back to default theme`);
			if (themeName !== DEFAULT_THEME) {
				return this.loadTheme(DEFAULT_THEME, showLoading);
			}
			return this.getAppearanceType(DEFAULT_THEME);
		}

		const requestId = ++latestThemeLoadId;
		inFlightThemeKey = theme.name;
		if (showLoading) {
			this.showLoadingOverlay(requestId);
		}

		try {
			const applied = await this.attachBaseStylesheet(theme, requestId);
			if (!applied) {
				return this.getAppearanceType(this.getCurrentTheme());
			}

			previewSpecActive = null;
			clearInlineCustomVars();
			applyRootModeClass(this.isLightTheme(theme.name));
			localStorage.setItem('current-theme', theme.name);
			recordLastStandardTheme(theme.name, uid);
			appliedThemeKey = theme.name;
			activeSurfaceContext = buildSurfaceContextForStandard(theme.name);
			notifyListeners();

			return this.getAppearanceType(theme.name);
		} catch (error) {
			console.error(`Failed to load theme "${themeName}":`, error);

			if (requestId !== latestThemeLoadId) return this.getAppearanceType(this.getCurrentTheme());

			if (themeName !== DEFAULT_THEME) {
				console.warn(`Falling back to default theme: ${DEFAULT_THEME}`);
				return await this.loadTheme(DEFAULT_THEME, false);
			}

			throw error;
		} finally {
			if (inFlightThemeKey === theme.name) {
				inFlightThemeKey = null;
			}
			if (showLoading) {
				setTimeout(() => {
					this.hideLoadingOverlay(requestId);
				}, 200);
			}
		}
	}

	static getCurrentTheme(): ThemeName {
		if (typeof localStorage === 'undefined') return DEFAULT_THEME;
		const stored = localStorage.getItem('current-theme');
		if (stored && isStandardThemeName(stored)) {
			return stored;
		}
		if (stored && isCustomThemeId(stored) && findStoredCustomTheme(stored, resolveEffectiveUserId())) {
			return stored;
		}
		return DEFAULT_THEME;
	}

	static async initializeTheme(): Promise<'light' | 'dark'> {
		if (!activeUserId) {
			const persistedUid = readPersistedUserId();
			if (persistedUid) {
				activeUserId = persistedUid;
			}
		}
		const currentTheme = this.getCurrentTheme();
		try {
			return await this.loadTheme(currentTheme, false);
		} catch (error) {
			console.error('Failed to initialize theme, using default:', error);
			return await this.loadTheme(DEFAULT_THEME, false);
		}
	}

	static getAvailableThemes(): readonly ThemeConfig[] {
		return AVAILABLE_THEMES;
	}

	static getDefaultTheme(): StandardThemeName {
		return DEFAULT_THEME;
	}
}
