export type ThemeBaseMode = 'dark' | 'light' | 'hc';

export type ThemeRailTone = 'match' | 'dark' | 'accent';

export type ThemeRadiusPreset = 'sharp' | 'default' | 'soft';

export type ThemeDensityPreset = 'compact' | 'comfortable' | 'airy';

export type ThemeContrastPolicy = 'aa' | 'aaa';

export type ThemeGroup = 'quy-dao' | 'studio';

export type StandardThemeName =
	| 'purple_haze'
	| 'dark'
	| 'light'
	| 'sunrise'
	| 'redDark'
	| 'abyss_dark'
	| 'berrynade'
	| 'cisher'
	| 'sunset'
	| 'contrast'
	| 'calm_daylight'
	| 'night_amber'
	| 'coral_studio'
	| 'mezon_violet';

export type ThemeId = StandardThemeName | `custom:${string}`;

export interface CustomThemeSeed {
	surfaceHue: number;
	surfaceChroma: number;
	accentHex: string;
	orbitHex?: string;
	railTone: ThemeRailTone;
}

export interface CustomThemeBackdrop {
	enabled: boolean;
	angle: number;
	stops: string[];
	intensity: number;
}

export interface CustomThemeSurfaceOverrides {
	rail?: string;
	side?: string;
	chat?: string;
	raised?: string;
	link?: string;
	author?: string;
}

export interface CustomThemeChrome {
	radius: ThemeRadiusPreset;
	density: ThemeDensityPreset;
	contrastPolicy: ThemeContrastPolicy;
	autoFixContrast: boolean;
}

export interface CustomThemeSpecV1 {
	v: 1;
	id: string;
	name: string;
	baseMode: ThemeBaseMode;
	seed: CustomThemeSeed;
	backdrop?: CustomThemeBackdrop;
	surfaceOverrides?: CustomThemeSurfaceOverrides;
	chrome?: CustomThemeChrome;
	updatedAt?: number;
}

export interface PresetDefinition {
	key: StandardThemeName;
	group: ThemeGroup;
	name: string;
	tag: string;
	spec: CustomThemeSpecV1;
}

export type ContrastGrade = 'AAA' | 'AA' | 'UI' | 'FAIL';

export interface ContrastCheckItem {
	id: string;
	labelKey: string;
	fg: string;
	bg: string;
	ratio: number;
	min: number;
	pass: boolean;
	grade: ContrastGrade;
}

export interface ContrastReport {
	checks: ContrastCheckItem[];
	failCount: number;
	passCount: number;
	total: number;
	minTextRatio: number;
	hardBlocked: boolean;
	status: 'AAA' | 'AA' | 'WARN' | 'BLOCKED';
}

export interface DerivedThemeTokens {
	rail: string;
	side: string;
	chat: string;
	raised: string;
	t1: string;
	t2: string;
	muted: string;
	author: string;
	link: string;
	accent: string;
	accent_hover: string;
	accent_ink: string;
	on_accent: string;
	orbit: string;
	orbit_pill_bg: string;
	on_orbit: string;
	orbit_on_rail: string;
	online: string;
	idle: string;
	dnd: string;
	danger: string;
	on_danger: string;
	line: string;
	hover: string;
	hover_strong: string;
	active: string;
	mention_bg: string;
	mention_bg_hover: string;
	everyone_bg: string;
	everyone_bg_hover: string;
	rail_ink: string;
	rail_muted: string;
	rail_btn: string;
	icon: string;
	icon_selected: string;
}

export interface DerivedThemeResult {
	spec: CustomThemeSpecV1;
	mode: ThemeBaseMode;
	isLight: boolean;
	railIsDark: boolean;
	worstChatHex: string;
	worstSideHex: string;
	mentionBgHex: string;
	tokens: DerivedThemeTokens;
	cssVars: Record<string, string>;
	chatAlpha: number | null;
	adjustments: string[];
	warnings: string[];
	report: ContrastReport;
}

export interface ValidationResult {
	ok: boolean;
	errors: string[];
	spec?: CustomThemeSpecV1;
}

export interface CustomThemeStoreV1 {
	v: 1;
	lastStandardTheme: StandardThemeName;
	activeCustomThemeId: string | null;
	customThemes: CustomThemeSpecV1[];
	expiredFallbackNotice: boolean;
	updatedAt: number;
}

export interface ActiveSurfaceContext {
	themeId: string;
	chatHex: string;
	sideHex: string;
	mentionBgHex: string;
	targetContrast: number;
	isLight: boolean;
	isHighContrast: boolean;
}
