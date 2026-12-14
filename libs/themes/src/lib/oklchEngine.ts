import type {
	ContrastCheckItem,
	ContrastGrade,
	CustomThemeSpecV1,
	CustomThemeSurfaceOverrides,
	DerivedThemeResult,
	DerivedThemeTokens,
	PresetDefinition,
	ThemeBaseMode,
	ThemeContrastPolicy,
	ThemeDensityPreset,
	ThemeRadiusPreset,
	ThemeRailTone,
	ValidationResult
} from './customThemeTypes';

type Rgb = [number, number, number];
type Oklab = [number, number, number];
type Oklch = [number, number, number];

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const finiteOr = (val: unknown, fallback: number): number => {
	const n = Number(val);
	return Number.isFinite(n) ? n : fallback;
};

function srgbLin(c: number): number {
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function srgbDelin(c: number): number {
	return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function hexToRgb(hex: string): Rgb | null {
	if (typeof hex !== 'string') return null;
	const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
	if (!m) return null;
	const n = parseInt(m[1], 16);
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(rgb: Rgb): string {
	const h = (v: number) =>
		Math.round(clamp01(v) * 255)
			.toString(16)
			.padStart(2, '0');
	return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

function quantize(rgb: Rgb): Rgb {
	return hexToRgb(rgbToHex(rgb)) ?? rgb;
}

function rgbaStr(rgb: Rgb, a: number): string {
	const r = Math.round(clamp01(rgb[0]) * 255);
	const g = Math.round(clamp01(rgb[1]) * 255);
	const b = Math.round(clamp01(rgb[2]) * 255);
	return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

function rgbToOklab(rgb: Rgb): Oklab {
	const r = srgbLin(rgb[0]);
	const g = srgbLin(rgb[1]);
	const b = srgbLin(rgb[2]);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	return [
		0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
	];
}

function oklabToLinearRgb(L: number, a: number, b: number): Rgb {
	const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
	const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
	const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
}

export function rgbToOklch(rgb: Rgb): Oklch {
	const [L, a, b] = rgbToOklab(rgb);
	const C = Math.hypot(a, b);
	const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
	return [L, C, h];
}

export function oklchToRgb(L: number, C: number, h: number): Rgb {
	const clampedL = clamp01(L);
	const clampedC = Math.max(0, C);
	const rad = (h * Math.PI) / 180;
	const cosH = Math.cos(rad);
	const sinH = Math.sin(rad);

	const at = (c: number): Rgb => oklabToLinearRgb(clampedL, c * cosH, c * sinH);
	const inside = (v: Rgb): boolean => v[0] >= -1e-4 && v[0] <= 1 + 1e-4 && v[1] >= -1e-4 && v[1] <= 1 + 1e-4 && v[2] >= -1e-4 && v[2] <= 1 + 1e-4;

	let fitC = clampedC;
	if (!inside(at(fitC))) {
		let lo = 0;
		let hi = fitC;
		for (let i = 0; i < 24; i++) {
			const mid = (lo + hi) / 2;
			if (inside(at(mid))) lo = mid;
			else hi = mid;
		}
		fitC = lo;
	}
	const lin = at(fitC);
	return [clamp01(srgbDelin(clamp01(lin[0]))), clamp01(srgbDelin(clamp01(lin[1]))), clamp01(srgbDelin(clamp01(lin[2])))];
}

export function relativeLuminance(rgb: Rgb): number {
	return 0.2126 * srgbLin(rgb[0]) + 0.7152 * srgbLin(rgb[1]) + 0.0722 * srgbLin(rgb[2]);
}

export function wcagContrast(a: string | Rgb, b: string | Rgb): number {
	const ra = typeof a === 'string' ? hexToRgb(a) : a;
	const rb = typeof b === 'string' ? hexToRgb(b) : b;
	if (!ra || !rb) return 1;
	const la = relativeLuminance(ra);
	const lb = relativeLuminance(rb);
	const hi = Math.max(la, lb);
	const lo = Math.min(la, lb);
	return (hi + 0.05) / (lo + 0.05);
}

function alphaOver(fg: Rgb, a: number, bg: Rgb): Rgb {
	return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}

function gradientSamples(stopsHex: string[], steps = 8): Rgb[] {
	const rgbs = stopsHex.map((s) => hexToRgb(s)).filter((x): x is Rgb => x !== null);
	if (!rgbs.length) return [[0, 0, 0]];
	if (rgbs.length === 1) return [rgbs[0]];
	const out: Rgb[] = [];
	for (let i = 0; i < rgbs.length - 1; i++) {
		const a = rgbs[i];
		const b = rgbs[i + 1];
		for (let k = 0; k <= steps; k++) {
			const t = k / steps;
			out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
		}
	}
	return out;
}

function shiftL(rgb: Rgb, deltaL: number): Rgb {
	const [L, C, h] = rgbToOklch(rgb);
	return quantize(oklchToRgb(clamp(L + deltaL, 0.04, 0.99), C, h));
}

function fitForegroundOnSurfaces(rgb: Rgb, surfaces: Rgb[], minRatio: number, preferLighter: boolean, maxChroma = 0.22): Rgb {
	const worst = (cand: Rgb): number => Math.min(...surfaces.map((bg) => wcagContrast(cand, bg)));
	if (worst(rgb) >= minRatio) return quantize(rgb);

	const [L0, C0, h] = rgbToOklch(rgb);
	const baseC = Math.min(C0, maxChroma);
	const dir = preferLighter ? 1 : -1;

	let lo = 0;
	const hi = preferLighter ? 0.99 - L0 : L0 - 0.08;
	let best: Rgb = quantize(oklchToRgb(preferLighter ? 0.99 : 0.08, Math.min(baseC, 0.04), h));

	for (const cScale of [1, 0.72, 0.45, 0.15, 0]) {
		const testEnd = quantize(oklchToRgb(clamp(L0 + dir * hi, 0.08, 0.99), baseC * cScale, h));
		if (worst(testEnd) >= minRatio) {
			lo = 0;
			let hiStep = hi;
			best = testEnd;
			for (let i = 0; i < 20; i++) {
				const mid = (lo + hiStep) / 2;
				const cand = quantize(oklchToRgb(clamp(L0 + dir * mid, 0.08, 0.99), baseC * cScale, h));
				if (worst(cand) >= minRatio) {
					best = cand;
					hiStep = mid;
				} else {
					lo = mid;
				}
			}
			return best;
		}
	}
	return best;
}

export function solveBalancedIconColor(bgRgb: Rgb, selectedRgb: Rgb, hue: number, chroma: number): Rgb {
	const lBg = relativeLuminance(bgRgb);
	const lSel = relativeLuminance(selectedRgb);
	const targetLum = Math.sqrt((lBg + 0.05) * (lSel + 0.05)) - 0.05;
	const iconC = Math.min(0.018, chroma * 0.45);
	let lo = 0.08;
	let hi = 0.92;
	let best = quantize(oklchToRgb(0.55, iconC, hue));
	for (let i = 0; i < 22; i++) {
		const mid = (lo + hi) / 2;
		const cand = quantize(oklchToRgb(mid, iconC, hue));
		if (relativeLuminance(cand) < targetLum) lo = mid;
		else hi = mid;
		best = cand;
	}
	return best;
}

export function adaptRoleColor(rawHex: string, surfaceHex: string, targetRatio = 4.5): string {
	const fg = hexToRgb(rawHex);
	const bg = hexToRgb(surfaceHex);
	if (!fg || !bg) return rawHex;
	if (wcagContrast(fg, bg) >= targetRatio) return rawHex;

	const [L0, C0, h] = rgbToOklch(fg);
	const bgDark = wcagContrast([1, 1, 1], bg) >= wcagContrast([0, 0, 0], bg);
	const step = bgDark ? 0.025 : -0.025;
	let L = L0;
	let C = Math.min(C0, bgDark ? 0.16 : 0.15);

	for (let i = 0; i < 42; i++) {
		L = clamp(L + step, 0.04, 1.0);
		const cand = quantize(oklchToRgb(L, C, h));
		if (wcagContrast(cand, bg) >= targetRatio) return rgbToHex(cand);
		if (i > 22) C *= 0.92;
	}
	return bgDark ? '#ffffff' : '#000000';
}

const SAFE_HEX_RE = /^#[0-9a-f]{6}$/i;
const VALID_MODES: ThemeBaseMode[] = ['dark', 'light', 'hc'];
const VALID_RAILS: ThemeRailTone[] = ['match', 'dark', 'accent'];
const VALID_RADII: ThemeRadiusPreset[] = ['sharp', 'default', 'soft'];
const VALID_DENSITIES: ThemeDensityPreset[] = ['compact', 'comfortable', 'airy'];
const VALID_POLICIES: ThemeContrastPolicy[] = ['aa', 'aaa'];
const OVERRIDE_KEYS: Array<keyof CustomThemeSurfaceOverrides> = ['rail', 'side', 'chat', 'raised', 'link', 'author'];

export function sanitizeThemeName(raw: unknown): string {
	let out = '';
	const str = String(raw ?? '');
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		const ch = str[i];
		if (code >= 32 && ch !== '<' && ch !== '>' && ch !== '"' && ch !== "'" && ch !== '`') {
			out += ch;
		}
	}
	return out.trim().slice(0, 32);
}

export function slugifyThemeName(name: string): string {
	const slug = String(name || '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/đ/gi, 'd')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug || 'custom-theme';
}

export function validateCustomThemeSpec(input: unknown): ValidationResult {
	const errors: string[] = [];
	if (!input || typeof input !== 'object' || Array.isArray(input)) {
		return { ok: false, errors: ['Theme payload must be a JSON object.'] };
	}

	const raw = input as Record<string, unknown>;
	if (raw['v'] !== 1) errors.push('Schema version must be v: 1.');

	const name = sanitizeThemeName(raw['name']);
	if (!name) errors.push('Theme name is required (1-32 safe characters).');

	const baseMode = raw['baseMode'] as ThemeBaseMode;
	if (!VALID_MODES.includes(baseMode)) {
		errors.push('baseMode must be dark, light, or hc.');
	}

	const seed = raw['seed'] as Record<string, unknown> | undefined;
	if (!seed || typeof seed !== 'object') {
		errors.push('seed object is required.');
	} else {
		const hue = Number(seed['surfaceHue']);
		if (!Number.isFinite(hue) || hue < 0 || hue > 360) errors.push('surfaceHue must be 0..360.');
		const chroma = Number(seed['surfaceChroma']);
		if (!Number.isFinite(chroma) || chroma < 0 || chroma > 0.12) errors.push('surfaceChroma must be 0..0.12.');
		if (typeof seed['accentHex'] !== 'string' || !SAFE_HEX_RE.test(seed['accentHex'])) {
			errors.push('accentHex must be a #rrggbb hex color.');
		}
		if (seed['orbitHex'] && (typeof seed['orbitHex'] !== 'string' || !SAFE_HEX_RE.test(seed['orbitHex']))) {
			errors.push('orbitHex must be empty or #rrggbb.');
		}
		if (seed['railTone'] && !VALID_RAILS.includes(seed['railTone'] as ThemeRailTone)) {
			errors.push('railTone must be match, dark, or accent.');
		}
	}

	const backdrop = raw['backdrop'] as Record<string, unknown> | undefined;
	if (backdrop) {
		if (typeof backdrop !== 'object' || Array.isArray(backdrop)) {
			errors.push('backdrop must be an object.');
		} else {
			if (backdrop['enabled']) {
				const stops = backdrop['stops'];
				if (!Array.isArray(stops) || stops.length < 2 || stops.length > 5) {
					errors.push('backdrop.stops requires 2-5 #rrggbb colors.');
				} else if (!stops.every((s) => typeof s === 'string' && SAFE_HEX_RE.test(s))) {
					errors.push('All backdrop.stops must be #rrggbb hex colors.');
				}
			}
			const angle = finiteOr(backdrop['angle'], 145);
			if (angle < 0 || angle > 360) errors.push('backdrop.angle must be 0..360.');
			const intensity = finiteOr(backdrop['intensity'], 30);
			if (intensity < 0 || intensity > 100) errors.push('backdrop.intensity must be 0..100.');
		}
	}

	const cleanOverrides: CustomThemeSurfaceOverrides = {};
	const rawOverrides = raw['surfaceOverrides'] as Record<string, unknown> | undefined;
	if (rawOverrides && typeof rawOverrides === 'object') {
		for (const [k, val] of Object.entries(rawOverrides)) {
			if (!OVERRIDE_KEYS.includes(k as keyof CustomThemeSurfaceOverrides)) {
				errors.push(`Unsupported override key "${k}". Raw CSS keys are rejected.`);
				continue;
			}
			if (val === '' || val === null || val === undefined) continue;
			if (typeof val !== 'string' || !SAFE_HEX_RE.test(val)) {
				errors.push(`surfaceOverrides.${k} must be #rrggbb.`);
			} else {
				cleanOverrides[k as keyof CustomThemeSurfaceOverrides] = val.toLowerCase();
			}
		}
	}

	if (errors.length) return { ok: false, errors };

	const safeSeed = seed as Record<string, unknown>;
	const rawChrome = (raw['chrome'] as Record<string, unknown> | undefined) ?? {};
	const rawStops = Array.isArray(backdrop?.['stops']) ? (backdrop['stops'] as string[]) : ['#0eb4be', '#4b0cdf', '#a208a6'];

	const normalized: CustomThemeSpecV1 = {
		v: 1,
		id: typeof raw['id'] === 'string' && /^[a-z0-9_-]{3,40}$/i.test(raw['id']) ? raw['id'] : `mod_${Math.random().toString(36).slice(2, 8)}`,
		name,
		baseMode,
		seed: {
			surfaceHue: Math.round(clamp(finiteOr(safeSeed['surfaceHue'], 292), 0, 360)),
			surfaceChroma: Number(clamp(finiteOr(safeSeed['surfaceChroma'], 0.03), 0, 0.08).toFixed(4)),
			accentHex: String(safeSeed['accentHex']).toLowerCase(),
			orbitHex: safeSeed['orbitHex'] ? String(safeSeed['orbitHex']).toLowerCase() : '',
			railTone: VALID_RAILS.includes(safeSeed['railTone'] as ThemeRailTone) ? (safeSeed['railTone'] as ThemeRailTone) : 'match'
		},
		backdrop: {
			enabled: Boolean(backdrop?.['enabled']),
			angle: Math.round(clamp(finiteOr(backdrop?.['angle'], 145), 0, 360)),
			stops: rawStops.map((s) => s.toLowerCase()),
			intensity: Math.round(clamp(finiteOr(backdrop?.['intensity'], 30), 0, 100))
		},
		surfaceOverrides: cleanOverrides,
		chrome: {
			radius: VALID_RADII.includes(rawChrome['radius'] as ThemeRadiusPreset) ? (rawChrome['radius'] as ThemeRadiusPreset) : 'default',
			density: VALID_DENSITIES.includes(rawChrome['density'] as ThemeDensityPreset)
				? (rawChrome['density'] as ThemeDensityPreset)
				: 'comfortable',
			contrastPolicy: VALID_POLICIES.includes(rawChrome['contrastPolicy'] as ThemeContrastPolicy)
				? (rawChrome['contrastPolicy'] as ThemeContrastPolicy)
				: 'aa',
			autoFixContrast: rawChrome['autoFixContrast'] !== false
		},
		updatedAt: Number(raw['updatedAt']) || Date.now()
	};

	return { ok: true, errors: [], spec: normalized };
}

function toBase64Url(str: string): string {
	let b64: string;
	if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
		const bytes = new TextEncoder().encode(str);
		let bin = '';
		bytes.forEach((b) => {
			bin += String.fromCharCode(b);
		});
		b64 = btoa(bin);
	} else {
		b64 = Buffer.from(str, 'utf8').toString('base64');
	}
	return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
	const pad = b64.replace(/-/g, '+').replace(/_/g, '/');
	const padded = pad + '='.repeat((4 - (pad.length % 4)) % 4);
	if (typeof TextDecoder !== 'undefined' && typeof atob === 'function') {
		const bin = atob(padded);
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return new TextDecoder().decode(bytes);
	}
	return Buffer.from(padded, 'base64').toString('utf8');
}

export function encodeShareCode(spec: CustomThemeSpecV1): string {
	const copy: Partial<CustomThemeSpecV1> = { ...spec };
	delete copy.updatedAt;
	return `MZTH1:${toBase64Url(JSON.stringify(copy))}`;
}

export function decodeShareCode(text: string): ValidationResult {
	const trimmed = String(text || '').trim();
	if (!trimmed) return { ok: false, errors: ['Input is empty.'] };
	if (trimmed.length > 4096) return { ok: false, errors: ['Payload exceeds 4 KB safety limit.'] };

	let jsonStr = trimmed;
	if (trimmed.startsWith('MZTH1:')) {
		try {
			jsonStr = fromBase64Url(trimmed.slice(6).trim());
		} catch {
			return { ok: false, errors: ['Invalid MZTH1 base64url code.'] };
		}
	} else if (!trimmed.startsWith('{')) {
		return { ok: false, errors: ['Only MZTH1: share codes or valid v1 JSON are accepted (raw CSS is blocked).'] };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonStr);
	} catch {
		return { ok: false, errors: ['Invalid JSON syntax (raw CSS is blocked).'] };
	}
	return validateCustomThemeSpec(parsed);
}

const DARK_BASE_L = { rail: 0.145, side: 0.175, chat: 0.21, raised: 0.265 };
const LIGHT_BASE_L = { rail: 0.925, side: 0.96, chat: 0.99, raised: 1.0 };
const HC_BASE = { rail: '#000000', side: '#0b0b0d', chat: '#000000', raised: '#16161a' };

const DARK_TEXT_SPEC: Record<string, [number, number, number | null]> = {
	t1: [0.955, 0.01, null],
	t2: [0.83, 0.02, null],
	muted: [0.74, 0.02, null],
	author: [0.83, 0.095, null],
	link: [0.81, 0.11, 250],
	online: [0.76, 0.15, 148],
	idle: [0.83, 0.14, 82],
	dnd: [0.68, 0.19, 25],
	danger: [0.7, 0.18, 25]
};

const LIGHT_TEXT_SPEC: Record<string, [number, number, number | null]> = {
	t1: [0.22, 0.025, null],
	t2: [0.4, 0.03, null],
	muted: [0.46, 0.03, null],
	author: [0.42, 0.125, null],
	link: [0.43, 0.15, 258],
	online: [0.56, 0.16, 148],
	idle: [0.57, 0.13, 72],
	dnd: [0.53, 0.19, 25],
	danger: [0.5, 0.19, 25]
};

const HC_TEXT_HEX: Record<string, string> = {
	t1: '#ffffff',
	t2: '#f2f2f2',
	muted: '#d6d6dc',
	author: '#ecd2ff',
	link: '#a8d8ff',
	online: '#5fe39a',
	idle: '#ffd55a',
	dnd: '#ff7a6b',
	danger: '#ff7a6b'
};

export const ALLOWED_CUSTOM_CSS_VARS: ReadonlySet<string> = new Set([
	'--mz-rail',
	'--mz-side',
	'--mz-chat',
	'--mz-raised',
	'--mz-rail-bg',
	'--mz-side-bg',
	'--mz-chat-bg',
	'--mz-raised-bg',
	'--mz-t1',
	'--mz-t2',
	'--mz-muted',
	'--mz-author',
	'--mz-link',
	'--mz-accent',
	'--mz-accent-hover',
	'--mz-accent-ink',
	'--mz-on-accent',
	'--mz-orbit',
	'--mz-orbit-pill-bg',
	'--mz-on-orbit',
	'--mz-orbit-on-rail',
	'--mz-online',
	'--mz-idle',
	'--mz-dnd',
	'--mz-danger',
	'--mz-on-danger',
	'--mz-danger-solid',
	'--mz-danger-solid-hover',
	'--mz-on-danger-solid',
	'--mz-line',
	'--mz-hover',
	'--mz-hover-strong',
	'--mz-active',
	'--mz-mention-bg',
	'--mz-mention-bg-hover',
	'--mz-everyone-bg',
	'--mz-everyone-bg-hover',
	'--mz-rail-ink',
	'--mz-rail-muted',
	'--mz-rail-btn',
	'--mz-icon',
	'--mz-icon-selected',
	'--mz-focus-w',
	'--mz-radius-chip',
	'--mz-radius-row',
	'--mz-radius-card',
	'--mz-radius-modal',
	'--mz-radius-shell',
	'--mz-msg-gap',
	'--mz-msg-pad-y',
	'--mz-row-h',
	'--mz-font-size',
	'--mz-shadow-card',
	'--bg-primary',
	'--bg-secondary',
	'--bg-outside-footer',
	'--bg-footer',
	'--bg-ping-member',
	'--bg-tertiary',
	'--bg-surface',
	'--bg-accent',
	'--bg-hover',
	'--bg-modal',
	'--theme-input',
	'--theme-border-input',
	'--theme-base-color',
	'--theme-setting-primary',
	'--theme-setting-nav',
	'--text-theme-primary',
	'--text-theme-primary-hover',
	'--theme-text-color-dark',
	'--text-theme-message',
	'--text-secondary',
	'--text-tertiary',
	'--text-muted',
	'--text-disabled',
	'--bg-active-friend-list',
	'--bg-active-button',
	'--color-text-active-button',
	'--bg-button-add-friend',
	'--bg-button-add-friend-active',
	'--text-button-add-friend-active',
	'--border-color-primary',
	'--bg-theme-direct-message',
	'--bg-item-hover',
	'--bg-item-hover-chat',
	'--bg-item-theme-hover',
	'--bg-hover-select-status',
	'--bg-active-member-channel',
	'--bg-theme-input-primary',
	'--border-theme-primary',
	'--border-t-theme-primary',
	'--border-r-t-l-theme-primary',
	'--border-r-b-l-theme-primary',
	'--border-primary',
	'--border-secondary',
	'--border-divider',
	'--border-hover',
	'--border-focus',
	'--mention-primary',
	'--mention-color',
	'--bg-mention-hover',
	'--color-mention-hover',
	'--bg-mention-evryone',
	'--color-mention-evryone',
	'--bg-mention-everyone-hover',
	'--color-mention-everyone-hover',
	'--color-mention-everyone',
	'--bg-highlight',
	'--bg-secondary-button-hover',
	'--bg-theme-contexify',
	'--bg-modal-theme',
	'--bg-modal-theme-search',
	'--bg-input-secondary',
	'--input-secondary',
	'--bg-option-theme',
	'--bg-option-active',
	'--bg-markdown-code',
	'--bg-scroll-bar',
	'--thread-scroll',
	'--bg-theme-pop',
	'--border-highlight-react-theme',
	'--bg-highlight-react-theme',
	'--bg-button-primary',
	'--bg-button-secondary',
	'--bg-button-primary-hover',
	'--button-theme-primary',
	'--bg-count-page',
	'--text-count-page',
	'--bg-count-page-hover',
	'--text-count-page-hover',
	'--bg-count-page-active',
	'--text-count-page-active',
	'--border-color-avatar',
	'--border-left-highlight',
	'--text-separator-theme-primary',
	'--bg-tooltip-app',
	'--text-tooltip-app',
	'--bg-unread-message',
	'--bg-theme-sound-bar',
	'--bg-theme-sound-unselect',
	'--bg-icon-theme',
	'--bg-icon-theme-active',
	'--focus-input',
	'--border-color'
]);

export function deriveCustomTheme(rawSpec: CustomThemeSpecV1): DerivedThemeResult {
	const validated = validateCustomThemeSpec(rawSpec);
	const spec = validated.ok && validated.spec ? validated.spec : QUY_DAO_PRESETS[0].spec;
	const mode = spec.baseMode;
	const isAAA = mode === 'hc' || spec.chrome?.contrastPolicy === 'aaa';
	const autoFix = spec.chrome?.autoFixContrast !== false;
	const adjustments: string[] = [];
	const warnings: string[] = [];

	const h = spec.seed.surfaceHue;
	const c = mode === 'hc' ? 0 : spec.seed.surfaceChroma;
	const railTone = spec.seed.railTone || 'match';

	const base: Record<'rail' | 'side' | 'chat' | 'raised', Rgb> = {
		rail: [0, 0, 0],
		side: [0, 0, 0],
		chat: [0, 0, 0],
		raised: [0, 0, 0]
	};

	if (mode === 'hc') {
		base.rail = hexToRgb(HC_BASE.rail) as Rgb;
		base.side = hexToRgb(HC_BASE.side) as Rgb;
		base.chat = hexToRgb(HC_BASE.chat) as Rgb;
		base.raised = hexToRgb(HC_BASE.raised) as Rgb;
	} else {
		const ladder = mode === 'light' ? LIGHT_BASE_L : DARK_BASE_L;
		for (const k of ['rail', 'side', 'chat', 'raised'] as const) {
			const cRole = k === 'raised' && mode === 'light' ? 0 : k === 'rail' ? Math.min(0.06, c * 1.15) : c;
			base[k] = quantize(oklchToRgb(ladder[k], cRole, h));
		}
	}

	let accentRgb = hexToRgb(spec.seed.accentHex) ?? (hexToRgb('#882bda') as Rgb);
	const [, accentC, accentH] = rgbToOklch(accentRgb);

	if (railTone === 'dark') {
		base.rail = quantize(oklchToRgb(0.16, Math.min(0.025, c + 0.008), h));
	} else if (railTone === 'accent') {
		base.rail = quantize(oklchToRgb(0.32, Math.min(0.16, Math.max(0.08, accentC)), accentH));
	}

	const ov = spec.surfaceOverrides ?? {};
	for (const k of ['rail', 'side', 'chat', 'raised'] as const) {
		const ovHex = ov[k];
		if (ovHex && SAFE_HEX_RE.test(ovHex)) {
			base[k] = hexToRgb(ovHex) as Rgb;
		}
	}

	const lums = [relativeLuminance(base.side), relativeLuminance(base.chat), relativeLuminance(base.raised)];
	if (lums.some((l) => l < 0.2) && lums.some((l) => l > 0.5)) {
		warnings.push('Mixed light and dark surface overrides detected.');
	}

	const overlayRgb = mode === 'light' ? quantize(oklchToRgb(0.99, Math.min(0.015, c), h)) : quantize(oklchToRgb(0.08, Math.min(0.04, c), h));

	let orbitRgb: Rgb;
	if (spec.seed.orbitHex && SAFE_HEX_RE.test(spec.seed.orbitHex)) {
		orbitRgb = hexToRgb(spec.seed.orbitHex) as Rgb;
	} else {
		const orbitH = (accentH + 56) % 360;
		orbitRgb = quantize(oklchToRgb(mode === 'light' ? 0.56 : mode === 'hc' ? 0.8 : 0.72, 0.24, orbitH));
	}

	const text: Record<string, Rgb> = {};
	if (mode === 'hc') {
		for (const [k, v] of Object.entries(HC_TEXT_HEX)) text[k] = hexToRgb(v) as Rgb;
	} else {
		const tSpec = mode === 'light' ? LIGHT_TEXT_SPEC : DARK_TEXT_SPEC;
		for (const [k, [L, C, H]] of Object.entries(tSpec)) {
			text[k] = quantize(oklchToRgb(L, C, H === null ? h : H));
		}
	}
	if (ov.link && SAFE_HEX_RE.test(ov.link)) text['link'] = hexToRgb(ov.link) as Rgb;
	if (ov.author && SAFE_HEX_RE.test(ov.author)) text['author'] = hexToRgb(ov.author) as Rgb;

	const t1Min = 7.0;
	const textMin = isAAA ? 7.0 : 4.5;
	const buttonMin = isAAA ? 7.0 : 4.5;
	const signalMin = isAAA ? 4.5 : 3.0;

	const white: Rgb = [1, 1, 1];
	const darkInk = hexToRgb('#131118') as Rgb;
	const onAccentRgb = wcagContrast(white, accentRgb) >= wcagContrast(darkInk, accentRgb) ? white : darkInk;
	if (autoFix && wcagContrast(onAccentRgb, accentRgb) < buttonMin) {
		const origHex = rgbToHex(accentRgb);
		const step = onAccentRgb === white ? -0.02 : 0.02;
		for (let i = 0; i < 24 && wcagContrast(onAccentRgb, accentRgb) < buttonMin; i++) {
			accentRgb = shiftL(accentRgb, step);
		}
		if (rgbToHex(accentRgb) !== origHex) {
			adjustments.push(`Adjusted Accent ${origHex} -> ${rgbToHex(accentRgb)} for button text >= ${buttonMin}:1.`);
		}
	}
	const accentHoverRgb = shiftL(accentRgb, onAccentRgb === white ? -0.06 : 0.06);

	const hasBackdrop = Boolean(spec.backdrop && spec.backdrop.enabled && mode !== 'hc');
	const stops = hasBackdrop && spec.backdrop ? spec.backdrop.stops : null;
	const bgSamples = hasBackdrop && stops ? gradientSamples(stops, 8) : null;
	const stepMap: Record<'rail' | 'side' | 'chat' | 'raised', number> = { chat: 0, side: 0.05, rail: 0.1, raised: 0.12 };

	let chatAlpha = hasBackdrop && spec.backdrop ? Number((0.94 - (spec.backdrop.intensity / 100) * 0.22).toFixed(2)) : null;

	function buildSurfaceSamples(aChat: number | null): Record<'rail' | 'side' | 'chat' | 'raised', Rgb[]> {
		const out: Record<'rail' | 'side' | 'chat' | 'raised', Rgb[]> = {
			rail: [base.rail],
			side: [base.side],
			chat: [base.chat],
			raised: [base.raised]
		};
		if (hasBackdrop && aChat !== null && bgSamples) {
			for (const s of ['side', 'chat', 'raised'] as const) {
				const a = Math.min(0.99, Number((aChat + stepMap[s]).toFixed(2)));
				out[s] = bgSamples.map((g) => quantize(alphaOver(overlayRgb, a, g))).concat([base[s]]);
			}
			if (railTone === 'match') {
				const a = Math.min(0.99, Number((aChat + stepMap.rail).toFixed(2)));
				out.rail = bgSamples.map((g) => quantize(alphaOver(overlayRgb, a, g))).concat([base.rail]);
			}
		}
		return out;
	}

	let surfSamples = buildSurfaceSamples(chatAlpha);
	const chatIsDark = relativeLuminance(base.chat) < 0.25;
	const textSign = chatIsDark ? 0.015 : -0.015;

	if (hasBackdrop && autoFix && chatAlpha !== null) {
		let bumped = false;
		while (chatAlpha < 0.92) {
			const testSurf = buildSurfaceSamples(chatAlpha);
			const worstT1 = Math.min(...testSurf.chat.map((bg) => wcagContrast(text['t1'], bg)));
			const worstT2 = Math.min(...testSurf.chat.map((bg) => wcagContrast(text['t2'], bg)));
			if (worstT1 >= t1Min && worstT2 >= textMin) break;
			chatAlpha = Number((chatAlpha + 0.02).toFixed(2));
			bumped = true;
		}
		if (bumped) {
			surfSamples = buildSurfaceSamples(chatAlpha);
			adjustments.push(`Raised backdrop overlay to ${Math.round(chatAlpha * 100)}% to preserve text contrast.`);
		}
	}

	function worstOver(fg: Rgb, keys: Array<'rail' | 'side' | 'chat' | 'raised'>): number {
		let w = 99;
		for (const k of keys) {
			for (const bg of surfSamples[k]) {
				const r = wcagContrast(fg, bg);
				if (r < w) w = r;
			}
		}
		return w;
	}

	const mainSurfaces: Array<'side' | 'chat' | 'raised'> = ['side', 'chat', 'raised'];
	if (autoFix) {
		const rolesToCheck: Array<[string, number]> = [
			['t1', t1Min],
			['t2', textMin],
			['muted', textMin],
			['author', textMin],
			['link', textMin],
			['orbit', signalMin],
			['danger', textMin]
		];
		for (const [role, minReq] of rolesToCheck) {
			const cur = role === 'orbit' ? orbitRgb : text[role];
			if (worstOver(cur, mainSurfaces) < minReq) {
				let next = cur;
				let steps = 0;
				while (worstOver(next, mainSurfaces) < minReq && steps < 34) {
					next = shiftL(next, textSign);
					steps++;
				}
				if (steps > 0) {
					if (role === 'orbit') orbitRgb = next;
					else text[role] = next;
					adjustments.push(`Adjusted ${role} luminance to >= ${minReq}:1.`);
				}
			}
		}
	}

	const railLum = relativeLuminance(base.rail);
	const railIsDark = railLum < 0.25;
	const railInkRgb = railIsDark ? (hexToRgb('#f4f2fa') as Rgb) : text['t1'];
	const railMutedRgb = railIsDark ? (hexToRgb('#b6b0c7') as Rgb) : text['muted'];
	const railBtnBg = railIsDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(20, 18, 30, 0.08)';

	const isLightCanvas = !chatIsDark;
	const hoverAlpha = 0.07;
	const hoverStrongAlpha = 0.12;
	let activeAlpha = isLightCanvas ? 0.16 : 0.32;
	const mentionAlpha = isLightCanvas ? 0.12 : 0.16;
	const everyoneAlpha = 0.16;

	const pickWorstSurface = (samples: Rgb[], isDark: boolean): Rgb =>
		samples.reduce((worst, cand) =>
			isDark
				? relativeLuminance(cand) > relativeLuminance(worst)
					? cand
					: worst
				: relativeLuminance(cand) < relativeLuminance(worst)
					? cand
					: worst
		);

	const buildActiveBgSamples = (alpha: number): Rgb[] =>
		mode === 'hc' ? [hexToRgb('#3a2a4a') as Rgb] : surfSamples.side.map((bg) => quantize(alphaOver(accentRgb, alpha, bg)));

	let activeBgSamples = buildActiveBgSamples(activeAlpha);
	if (autoFix && mode !== 'hc') {
		while (activeAlpha > 0.14 && Math.min(...activeBgSamples.map((bg) => wcagContrast(text['t1'], bg))) < textMin) {
			activeAlpha = Number(Math.max(0.14, activeAlpha - 0.02).toFixed(2));
			activeBgSamples = buildActiveBgSamples(activeAlpha);
		}
	}

	const lineCss = mode === 'hc' ? '#9a9aa6' : rgbaStr(text['t1'], 0.13);
	const hoverCss = mode === 'hc' ? '#26262c' : rgbaStr(text['t1'], hoverAlpha);
	const hoverStrongCss = mode === 'hc' ? '#404045' : rgbaStr(text['t1'], hoverStrongAlpha);
	const activeCss = mode === 'hc' ? '#3a2a4a' : rgbaStr(accentRgb, activeAlpha);
	const mentionBgCss = rgbaStr(orbitRgb, mentionAlpha);
	const mentionBgHoverCss = rgbaStr(orbitRgb, isLightCanvas ? 0.2 : 0.26);
	const everyoneBgCss = rgbaStr(text['online'], everyoneAlpha);
	const everyoneBgHoverCss = rgbaStr(text['online'], isLightCanvas ? 0.22 : 0.26);

	const worstChatBg = pickWorstSurface(surfSamples.chat, chatIsDark);
	const worstSideBg = pickWorstSurface(surfSamples.side, chatIsDark);
	const worstActiveBg = pickWorstSurface(activeBgSamples, chatIsDark);
	const mentionBgSamples = surfSamples.chat.map((bg) => quantize(alphaOver(orbitRgb, mentionAlpha, bg)));
	const worstMentionBg = pickWorstSurface(mentionBgSamples, chatIsDark);
	if (autoFix && Math.min(...mentionBgSamples.map((bg) => wcagContrast(text['link'], bg))) < textMin) {
		text['link'] = fitForegroundOnSurfaces(text['link'], [...surfSamples.chat, ...mentionBgSamples], textMin, chatIsDark, 0.16);
	}

	const accentInkSurfaces = [...surfSamples.side, ...surfSamples.chat, ...surfSamples.raised, ...activeBgSamples];
	const accentInkRgb = fitForegroundOnSurfaces(accentRgb, accentInkSurfaces, textMin, chatIsDark, 0.16);

	let onDangerRgb = wcagContrast(white, text['danger']) >= wcagContrast(darkInk, text['danger']) ? white : darkInk;
	if (autoFix && wcagContrast(onDangerRgb, text['danger']) < buttonMin) {
		text['danger'] = fitForegroundOnSurfaces(text['danger'], [onDangerRgb], buttonMin, onDangerRgb === darkInk, 0.24);
		onDangerRgb = wcagContrast(white, text['danger']) >= wcagContrast(darkInk, text['danger']) ? white : darkInk;
	}

	let orbitPillBgRgb = orbitRgb;
	let onOrbitRgb = wcagContrast(white, orbitPillBgRgb) >= wcagContrast(darkInk, orbitPillBgRgb) ? white : darkInk;
	if (isLightCanvas) {
		orbitPillBgRgb = fitForegroundOnSurfaces(orbitRgb, [white], isAAA ? 7.0 : 4.75, false, 0.22);
		onOrbitRgb = white;
	} else if (autoFix && wcagContrast(onOrbitRgb, orbitPillBgRgb) < buttonMin) {
		orbitPillBgRgb = fitForegroundOnSurfaces(orbitRgb, [onOrbitRgb], buttonMin, onOrbitRgb === darkInk, 0.26);
	}

	const orbitOnRailRgb = fitForegroundOnSurfaces(orbitRgb, surfSamples.rail, isAAA ? 4.5 : 3.5, railIsDark, 0.26);
	const iconSelectedRgb = text['t1'];
	const iconRgb = solveBalancedIconColor(base.side, iconSelectedRgb, h, c);

	const rawChecks = [
		{ id: 't1/chat', labelKey: 'primaryText', fg: text['t1'], bg: worstChatBg, ratio: worstOver(text['t1'], ['chat']), min: t1Min },
		{ id: 't2/chat', labelKey: 'secondaryText', fg: text['t2'], bg: worstChatBg, ratio: worstOver(text['t2'], ['chat']), min: textMin },
		{ id: 'muted/chat', labelKey: 'mutedText', fg: text['muted'], bg: worstChatBg, ratio: worstOver(text['muted'], ['chat']), min: textMin },
		{ id: 'author/chat', labelKey: 'authorName', fg: text['author'], bg: worstChatBg, ratio: worstOver(text['author'], ['chat']), min: textMin },
		{ id: 'link/chat', labelKey: 'linkText', fg: text['link'], bg: worstChatBg, ratio: worstOver(text['link'], ['chat']), min: textMin },
		{ id: 't1/side', labelKey: 'sidebarText', fg: text['t1'], bg: worstSideBg, ratio: worstOver(text['t1'], ['side']), min: t1Min },
		{ id: 't1/rail', labelKey: 'clanRail', fg: railInkRgb, bg: base.rail, ratio: wcagContrast(railInkRgb, base.rail), min: textMin },
		{ id: 't1/raised', labelKey: 'raisedCard', fg: text['t1'], bg: base.raised, ratio: worstOver(text['t1'], ['raised']), min: t1Min },
		{
			id: 'accent_ink/raised',
			labelKey: 'accentInk',
			fg: accentInkRgb,
			bg: base.raised,
			ratio: Math.min(...accentInkSurfaces.map((bg) => wcagContrast(accentInkRgb, bg))),
			min: textMin
		},
		{
			id: 'on_accent/accent',
			labelKey: 'primaryButton',
			fg: onAccentRgb,
			bg: accentRgb,
			ratio: wcagContrast(onAccentRgb, accentRgb),
			min: buttonMin
		},
		{
			id: 'on_danger/danger',
			labelKey: 'dangerBadge',
			fg: onDangerRgb,
			bg: text['danger'],
			ratio: wcagContrast(onDangerRgb, text['danger']),
			min: buttonMin
		},
		{
			id: 'on_orbit/orbit',
			labelKey: 'orbitPill',
			fg: onOrbitRgb,
			bg: orbitPillBgRgb,
			ratio: wcagContrast(onOrbitRgb, orbitPillBgRgb),
			min: buttonMin
		},
		{
			id: 't1/active',
			labelKey: 'activeRow',
			fg: text['t1'],
			bg: worstActiveBg,
			ratio: Math.min(...activeBgSamples.map((bg) => wcagContrast(text['t1'], bg))),
			min: textMin
		},
		{
			id: 'link/mention',
			labelKey: 'mentionChip',
			fg: text['link'],
			bg: worstMentionBg,
			ratio: Math.min(...mentionBgSamples.map((bg) => wcagContrast(text['link'], bg))),
			min: textMin
		},
		{
			id: 'orbit/rail',
			labelKey: 'orbitOnRail',
			fg: orbitOnRailRgb,
			bg: base.rail,
			ratio: Math.min(...surfSamples.rail.map((bg) => wcagContrast(orbitOnRailRgb, bg))),
			min: signalMin
		},
		{
			id: 'icon/side',
			labelKey: 'balancedIcon',
			fg: iconRgb,
			bg: base.side,
			ratio: Math.min(wcagContrast(iconRgb, base.side), wcagContrast(iconSelectedRgb, iconRgb)),
			min: 3.0
		}
	];

	const checks: ContrastCheckItem[] = rawChecks.map((item) => {
		const grade: ContrastGrade = item.ratio >= 7.0 ? 'AAA' : item.ratio >= 4.5 ? 'AA' : item.ratio >= 3.0 ? 'UI' : 'FAIL';
		return {
			id: item.id,
			labelKey: item.labelKey,
			fg: rgbToHex(item.fg),
			bg: rgbToHex(item.bg),
			ratio: Number(item.ratio.toFixed(2)),
			min: item.min,
			pass: item.ratio >= item.min,
			grade
		};
	});

	const failCount = checks.filter((x) => !x.pass).length;
	const minTextRatio = Math.min(...checks.filter((x) => x.min >= 4.5).map((x) => x.ratio));
	const hardBlocked = (checks.find((x) => x.id === 't1/chat')?.ratio ?? 0) < 3.0;

	function surfaceBg(role: 'rail' | 'side' | 'chat' | 'raised'): string {
		if (!hasBackdrop || chatAlpha === null || !stops || !spec.backdrop) return rgbToHex(base[role]);
		if (role === 'rail' && railTone !== 'match') return rgbToHex(base.rail);
		const a = Math.min(0.99, Number((chatAlpha + stepMap[role]).toFixed(2)));
		const ovR = Math.round(overlayRgb[0] * 255);
		const ovG = Math.round(overlayRgb[1] * 255);
		const ovB = Math.round(overlayRgb[2] * 255);
		const layer = `rgb(${ovR} ${ovG} ${ovB} / ${a})`;
		const grad = `linear-gradient(${spec.backdrop.angle}deg, ${stops.join(', ')})`;
		return `linear-gradient(${layer}, ${layer}) fixed 0 0 / cover, ${grad} fixed 0 0 / cover`;
	}

	const radiusKey: ThemeRadiusPreset = spec.chrome?.radius ?? 'default';
	const radiusMap = {
		sharp: { chip: '3px', row: '5px', card: '8px', modal: '10px', shell: '10px' },
		default: { chip: '4px', row: '8px', card: '12px', modal: '16px', shell: '16px' },
		soft: { chip: '6px', row: '11px', card: '16px', modal: '20px', shell: '20px' }
	}[radiusKey];

	const densityKey: ThemeDensityPreset = spec.chrome?.density ?? 'comfortable';
	const densityMap = {
		compact: { msgGap: '8px', msgPadY: '4px', rowH: '28px', fontSize: '13.5px' },
		comfortable: { msgGap: '14px', msgPadY: '7px', rowH: '32px', fontSize: '14px' },
		airy: { msgGap: '19px', msgPadY: '10px', rowH: '36px', fontSize: '14.5px' }
	}[densityKey];

	const tokens: DerivedThemeTokens = {
		rail: rgbToHex(base.rail),
		side: rgbToHex(base.side),
		chat: rgbToHex(base.chat),
		raised: rgbToHex(base.raised),
		t1: rgbToHex(text['t1']),
		t2: rgbToHex(text['t2']),
		muted: rgbToHex(text['muted']),
		author: rgbToHex(text['author']),
		link: rgbToHex(text['link']),
		accent: rgbToHex(accentRgb),
		accent_hover: rgbToHex(accentHoverRgb),
		accent_ink: rgbToHex(accentInkRgb),
		on_accent: rgbToHex(onAccentRgb),
		orbit: rgbToHex(orbitRgb),
		orbit_pill_bg: rgbToHex(orbitPillBgRgb),
		on_orbit: rgbToHex(onOrbitRgb),
		orbit_on_rail: rgbToHex(orbitOnRailRgb),
		online: rgbToHex(text['online']),
		idle: rgbToHex(text['idle']),
		dnd: rgbToHex(text['dnd']),
		danger: rgbToHex(text['danger']),
		on_danger: rgbToHex(onDangerRgb),
		line: lineCss,
		hover: hoverCss,
		hover_strong: hoverStrongCss,
		active: activeCss,
		mention_bg: mentionBgCss,
		mention_bg_hover: mentionBgHoverCss,
		everyone_bg: everyoneBgCss,
		everyone_bg_hover: everyoneBgHoverCss,
		rail_ink: rgbToHex(railInkRgb),
		rail_muted: rgbToHex(railMutedRgb),
		rail_btn: railBtnBg,
		icon: rgbToHex(iconRgb),
		icon_selected: rgbToHex(iconSelectedRgb)
	};

	const railBg = surfaceBg('rail');
	const sideBg = surfaceBg('side');
	const chatBg = surfaceBg('chat');
	const raisedBg = surfaceBg('raised');
	const primarySurfaceBg = isLightCanvas && railIsDark ? sideBg : railBg;
	const primarySurfaceSolid = isLightCanvas && railIsDark ? tokens.side : tokens.rail;

	const cssVars: Record<string, string> = {
		'--mz-rail': tokens.rail,
		'--mz-side': tokens.side,
		'--mz-chat': tokens.chat,
		'--mz-raised': tokens.raised,
		'--mz-rail-bg': railBg,
		'--mz-side-bg': sideBg,
		'--mz-chat-bg': chatBg,
		'--mz-raised-bg': raisedBg,
		'--mz-t1': tokens.t1,
		'--mz-t2': tokens.t2,
		'--mz-muted': tokens.muted,
		'--mz-author': tokens.author,
		'--mz-link': tokens.link,
		'--mz-accent': tokens.accent,
		'--mz-accent-hover': tokens.accent_hover,
		'--mz-accent-ink': tokens.accent_ink,
		'--mz-on-accent': tokens.on_accent,
		'--mz-orbit': tokens.orbit,
		'--mz-orbit-pill-bg': tokens.orbit_pill_bg,
		'--mz-on-orbit': tokens.on_orbit,
		'--mz-orbit-on-rail': tokens.orbit_on_rail,
		'--mz-online': tokens.online,
		'--mz-idle': tokens.idle,
		'--mz-dnd': tokens.dnd,
		'--mz-danger': tokens.danger,
		'--mz-on-danger': tokens.on_danger,
		'--mz-danger-solid': isAAA ? '#991b1b' : isLightCanvas ? '#c81e1e' : '#da373c',
		'--mz-danger-solid-hover': isAAA ? '#7f1d1d' : isLightCanvas ? '#991b1b' : '#a1282c',
		'--mz-on-danger-solid': '#ffffff',
		'--mz-line': tokens.line,
		'--mz-hover': tokens.hover,
		'--mz-hover-strong': tokens.hover_strong,
		'--mz-active': tokens.active,
		'--mz-mention-bg': tokens.mention_bg,
		'--mz-mention-bg-hover': tokens.mention_bg_hover,
		'--mz-everyone-bg': tokens.everyone_bg,
		'--mz-everyone-bg-hover': tokens.everyone_bg_hover,
		'--mz-rail-ink': tokens.rail_ink,
		'--mz-rail-muted': tokens.rail_muted,
		'--mz-rail-btn': tokens.rail_btn,
		'--mz-icon': tokens.icon,
		'--mz-icon-selected': tokens.icon_selected,
		'--mz-focus-w': mode === 'hc' ? '3px' : '2px',
		'--mz-radius-chip': radiusMap.chip,
		'--mz-radius-row': radiusMap.row,
		'--mz-radius-card': radiusMap.card,
		'--mz-radius-modal': radiusMap.modal,
		'--mz-radius-shell': radiusMap.shell,
		'--mz-msg-gap': densityMap.msgGap,
		'--mz-msg-pad-y': densityMap.msgPadY,
		'--mz-row-h': densityMap.rowH,
		'--mz-font-size': densityMap.fontSize,
		'--mz-shadow-card': isLightCanvas ? '0 1px 2px rgba(28, 24, 37, 0.08), 0 8px 24px rgba(28, 24, 37, 0.12)' : 'none',
		'--bg-primary': primarySurfaceBg,
		'--bg-secondary': chatBg,
		'--bg-outside-footer': raisedBg,
		'--bg-footer': primarySurfaceSolid,
		'--bg-ping-member': tokens.raised,
		'--bg-tertiary': tokens.hover,
		'--bg-surface': raisedBg,
		'--bg-accent': tokens.active,
		'--bg-hover': tokens.hover,
		'--bg-modal': isLightCanvas ? 'rgba(0, 0, 0, 0.5)' : 'rgba(0, 0, 0, 0.75)',
		'--theme-input': tokens.hover,
		'--theme-border-input': tokens.line,
		'--theme-base-color': tokens.hover,
		'--theme-setting-primary': tokens.chat,
		'--theme-setting-nav': tokens.side,
		'--text-theme-primary': tokens.t2,
		'--text-theme-primary-hover': tokens.accent_ink,
		'--theme-text-color-dark': tokens.t2,
		'--text-theme-message': tokens.t1,
		'--text-secondary': tokens.t1,
		'--text-tertiary': tokens.muted,
		'--text-muted': tokens.muted,
		'--text-disabled': tokens.muted,
		'--bg-active-friend-list': sideBg,
		'--bg-active-button': tokens.active,
		'--color-text-active-button': tokens.link,
		'--bg-button-add-friend': tokens.accent,
		'--bg-button-add-friend-active': tokens.active,
		'--text-button-add-friend-active': tokens.link,
		'--border-color-primary': tokens.line,
		'--bg-theme-direct-message': sideBg,
		'--bg-item-hover': tokens.hover_strong,
		'--bg-item-hover-chat': tokens.hover,
		'--bg-item-theme-hover': tokens.hover,
		'--bg-hover-select-status': tokens.hover_strong,
		'--bg-active-member-channel': tokens.hover,
		'--bg-theme-input-primary': tokens.raised,
		'--border-theme-primary': tokens.line,
		'--border-t-theme-primary': tokens.line,
		'--border-r-t-l-theme-primary': tokens.line,
		'--border-r-b-l-theme-primary': tokens.line,
		'--border-primary': tokens.line,
		'--border-secondary': tokens.accent,
		'--border-divider': tokens.line,
		'--border-hover': tokens.accent_ink,
		'--border-focus': tokens.orbit,
		'--mention-primary': tokens.mention_bg,
		'--mention-color': tokens.link,
		'--bg-mention-hover': tokens.mention_bg_hover,
		'--color-mention-hover': tokens.link,
		'--bg-mention-evryone': tokens.everyone_bg,
		'--color-mention-evryone': tokens.t1,
		'--bg-mention-everyone-hover': tokens.everyone_bg_hover,
		'--color-mention-everyone-hover': tokens.t1,
		'--color-mention-everyone': tokens.t1,
		'--bg-highlight': tokens.mention_bg,
		'--bg-secondary-button-hover': tokens.hover_strong,
		'--bg-theme-contexify': tokens.raised,
		'--bg-modal-theme': tokens.raised,
		'--bg-modal-theme-search': raisedBg,
		'--bg-input-secondary': tokens.raised,
		'--input-secondary': tokens.raised,
		'--bg-option-theme': tokens.raised,
		'--bg-option-active': tokens.hover,
		'--bg-markdown-code': raisedBg,
		'--bg-scroll-bar': tokens.muted,
		'--thread-scroll': tokens.muted,
		'--bg-theme-pop': tokens.raised,
		'--border-highlight-react-theme': tokens.accent,
		'--bg-highlight-react-theme': tokens.active,
		'--bg-button-primary': tokens.accent,
		'--bg-button-secondary': tokens.hover,
		'--bg-button-primary-hover': tokens.accent_hover,
		'--button-theme-primary': tokens.accent,
		'--bg-count-page': tokens.raised,
		'--text-count-page': tokens.t1,
		'--bg-count-page-hover': tokens.active,
		'--text-count-page-hover': tokens.t1,
		'--bg-count-page-active': tokens.accent,
		'--text-count-page-active': tokens.on_accent,
		'--border-color-avatar': tokens.raised,
		'--border-left-highlight': tokens.orbit,
		'--text-separator-theme-primary': tokens.line,
		'--bg-tooltip-app': tokens.raised,
		'--text-tooltip-app': tokens.t1,
		'--bg-unread-message': tokens.orbit,
		'--bg-theme-sound-bar': tokens.t1,
		'--bg-theme-sound-unselect': tokens.muted,
		'--bg-icon-theme': tokens.icon,
		'--bg-icon-theme-active': tokens.icon_selected,
		'--focus-input': tokens.orbit,
		'--border-color': tokens.line
	};

	return {
		spec,
		mode,
		isLight: isLightCanvas,
		railIsDark,
		worstChatHex: rgbToHex(worstChatBg),
		worstSideHex: rgbToHex(worstSideBg),
		mentionBgHex: rgbToHex(worstMentionBg),
		tokens,
		cssVars,
		chatAlpha,
		adjustments,
		warnings,
		report: {
			checks,
			failCount,
			passCount: checks.length - failCount,
			total: checks.length,
			minTextRatio: Number(minTextRatio.toFixed(2)),
			hardBlocked,
			status: hardBlocked ? 'BLOCKED' : failCount > 0 ? 'WARN' : isAAA ? 'AAA' : 'AA'
		}
	};
}

export const QUY_DAO_PRESETS: PresetDefinition[] = [
	{
		key: 'purple_haze',
		group: 'quy-dao',
		name: 'Purple Haze',
		tag: 'Default',
		spec: {
			v: 1,
			id: 'purple_haze',
			name: 'Purple Haze',
			baseMode: 'dark',
			seed: { surfaceHue: 292, surfaceChroma: 0.045, accentHex: '#5265ec', orbitHex: '#00d4ff', railTone: 'match' },
			backdrop: { enabled: true, angle: 154, stops: ['#0eb4be', '#4b0cdf', '#a208a6', '#9952ff', '#208adf'], intensity: 32 },
			surfaceOverrides: { rail: '#0c061e', side: '#130e25', chat: '#1a152c', raised: '#26203b' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'dark',
		group: 'quy-dao',
		name: 'Dark',
		tag: 'Dark',
		spec: {
			v: 1,
			id: 'dark',
			name: 'Dark',
			baseMode: 'dark',
			seed: { surfaceHue: 255, surfaceChroma: 0.008, accentHex: '#5265ec', orbitHex: '#6a9fe8', railTone: 'match' },
			backdrop: { enabled: false, angle: 154, stops: ['#26272b', '#313338'], intensity: 25 },
			surfaceOverrides: { rail: '#26272b', side: '#2b2d31', chat: '#313338', raised: '#383a40' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'light',
		group: 'quy-dao',
		name: 'Light',
		tag: 'Light',
		spec: {
			v: 1,
			id: 'light',
			name: 'Light',
			baseMode: 'light',
			seed: { surfaceHue: 250, surfaceChroma: 0.006, accentHex: '#5265ec', orbitHex: '#4361ee', railTone: 'match' },
			backdrop: { enabled: false, angle: 154, stops: ['#f0f0f0', '#fbfbfb'], intensity: 25 },
			surfaceOverrides: { rail: '#ebedef', side: '#f0f0f0', chat: '#f9f9fa', raised: '#ffffff' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'sunrise',
		group: 'quy-dao',
		name: 'Sunrise',
		tag: 'Sunrise',
		spec: {
			v: 1,
			id: 'sunrise',
			name: 'Sunrise',
			baseMode: 'light',
			seed: { surfaceHue: 350, surfaceChroma: 0.03, accentHex: '#5265ec', orbitHex: '#5265ec', railTone: 'match' },
			backdrop: { enabled: true, angle: 154, stops: ['#9f4175', '#c49064', '#a6953d'], intensity: 40 },
			surfaceOverrides: { rail: '#ffdbea', side: '#ffedf4', chat: '#fffafc', raised: '#ffffff' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'cisher',
		group: 'quy-dao',
		name: 'Cisher',
		tag: 'Warm Light',
		spec: {
			v: 1,
			id: 'cisher',
			name: 'Cisher',
			baseMode: 'light',
			seed: { surfaceHue: 60, surfaceChroma: 0.03, accentHex: '#5265ec', orbitHex: '#5265ec', railTone: 'match' },
			backdrop: { enabled: true, angle: 180, stops: ['#f3b336', '#ee8558'], intensity: 40 },
			surfaceOverrides: { rail: '#ffe0c7', side: '#ffefe3', chat: '#fffbf8', raised: '#ffffff' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'abyss_dark',
		group: 'quy-dao',
		name: 'Abyss Dark',
		tag: 'Deep Sea',
		spec: {
			v: 1,
			id: 'abyss_dark',
			name: 'Abyss Dark',
			baseMode: 'dark',
			seed: { surfaceHue: 282, surfaceChroma: 0.05, accentHex: '#5265ec', orbitHex: '#6a9fe8', railTone: 'match' },
			backdrop: { enabled: true, angle: 48, stops: ['#5348ca', '#140730'], intensity: 32 },
			surfaceOverrides: { rail: '#090621', side: '#100f28', chat: '#161630', raised: '#21213f' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'redDark',
		group: 'quy-dao',
		name: 'Red Dark',
		tag: 'Crimson',
		spec: {
			v: 1,
			id: 'redDark',
			name: 'Red Dark',
			baseMode: 'dark',
			seed: { surfaceHue: 20, surfaceChroma: 0.036, accentHex: '#5265ec', orbitHex: '#ff6666', railTone: 'match' },
			backdrop: { enabled: true, angle: 65, stops: ['#950909', '#000000'], intensity: 32 },
			surfaceOverrides: { rail: '#1a0304', side: '#220a0b', chat: '#291112', raised: '#381c1c' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'berrynade',
		group: 'quy-dao',
		name: 'Berrynade',
		tag: 'Berry',
		spec: {
			v: 1,
			id: 'berrynade',
			name: 'Berrynade',
			baseMode: 'dark',
			seed: { surfaceHue: 350, surfaceChroma: 0.044, accentHex: '#5265ec', orbitHex: '#ff6666', railTone: 'match' },
			backdrop: { enabled: true, angle: 161, stops: ['#af1a6c', '#c26b20', '#e7a525'], intensity: 32 },
			surfaceOverrides: { rail: '#18030c', side: '#200a14', chat: '#28111a', raised: '#361c26' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'sunset',
		group: 'quy-dao',
		name: 'Sunset',
		tag: 'Dusk',
		spec: {
			v: 1,
			id: 'sunset',
			name: 'Sunset',
			baseMode: 'dark',
			seed: { surfaceHue: 332, surfaceChroma: 0.044, accentHex: '#5265ec', orbitHex: '#ff6666', railTone: 'match' },
			backdrop: { enabled: true, angle: 142, stops: ['#48288c', '#db7f4b'], intensity: 32 },
			surfaceOverrides: { rail: '#150414', side: '#1c0c1b', chat: '#241222', raised: '#311d2f' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'contrast',
		group: 'quy-dao',
		name: 'High Contrast',
		tag: 'AAA 7:1',
		spec: {
			v: 1,
			id: 'contrast',
			name: 'High Contrast',
			baseMode: 'hc',
			seed: { surfaceHue: 300, surfaceChroma: 0, accentHex: '#5c0f97', orbitHex: '#ff8cff', railTone: 'match' },
			backdrop: { enabled: false, angle: 145, stops: ['#000000', '#000000'], intensity: 0 },
			surfaceOverrides: {},
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aaa', autoFixContrast: true }
		}
	},
	{
		key: 'calm_daylight',
		group: 'studio',
		name: 'Calm Daylight',
		tag: 'Studio',
		spec: {
			v: 1,
			id: 'calm_daylight',
			name: 'Calm Daylight',
			baseMode: 'light',
			seed: { surfaceHue: 158, surfaceChroma: 0.015, accentHex: '#1f7a6b', orbitHex: '#c72882', railTone: 'match' },
			backdrop: { enabled: false, angle: 145, stops: ['#e8f2ee', '#f6f7f5'], intensity: 20 },
			surfaceOverrides: { rail: '#eceee9', side: '#f6f7f5', chat: '#ffffff', raised: '#ffffff' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'night_amber',
		group: 'studio',
		name: 'Obsidian Amber',
		tag: 'Studio',
		spec: {
			v: 1,
			id: 'night_amber',
			name: 'Obsidian Amber',
			baseMode: 'dark',
			seed: { surfaceHue: 252, surfaceChroma: 0.018, accentHex: '#f0a46a', orbitHex: '#6ec8c0', railTone: 'dark' },
			backdrop: { enabled: false, angle: 145, stops: ['#0c1016', '#161b23'], intensity: 20 },
			surfaceOverrides: { rail: '#0b0e14', side: '#10141b', chat: '#161b24', raised: '#1f2633' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'coral_studio',
		group: 'studio',
		name: 'Coral Studio',
		tag: 'Studio',
		spec: {
			v: 1,
			id: 'coral_studio',
			name: 'Coral Studio',
			baseMode: 'light',
			seed: { surfaceHue: 250, surfaceChroma: 0.014, accentHex: '#c8421b', orbitHex: '#9333ea', railTone: 'dark' },
			backdrop: { enabled: false, angle: 145, stops: ['#f3f4f7', '#ffffff'], intensity: 20 },
			surfaceOverrides: { rail: '#141720', side: '#f3f4f7', chat: '#ffffff', raised: '#ffffff' },
			chrome: { radius: 'default', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	},
	{
		key: 'mezon_violet',
		group: 'studio',
		name: 'Mezon Violet',
		tag: 'Studio',
		spec: {
			v: 1,
			id: 'mezon_violet',
			name: 'Mezon Violet',
			baseMode: 'light',
			seed: { surfaceHue: 295, surfaceChroma: 0.02, accentHex: '#7d24cc', orbitHex: '#db2ec9', railTone: 'accent' },
			backdrop: { enabled: false, angle: 145, stops: ['#f3eafb', '#ffe6fb'], intensity: 20 },
			surfaceOverrides: { rail: '#5c0f97', side: '#f2effe', chat: '#fcfbff', raised: '#ffffff' },
			chrome: { radius: 'soft', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true }
		}
	}
];

export const STUDIO_PRESETS: PresetDefinition[] = QUY_DAO_PRESETS.filter((p) => p.group === 'studio');

export const SAMPLE_PRO_MODS: CustomThemeSpecV1[] = [
	{
		v: 1,
		id: 'mod_cyber_mint',
		name: 'Cyber Mint',
		baseMode: 'dark',
		seed: { surfaceHue: 188, surfaceChroma: 0.032, accentHex: '#12b89d', orbitHex: '#ff66d9', railTone: 'match' },
		backdrop: { enabled: true, angle: 148, stops: ['#064e5c', '#181442', '#0b3847'], intensity: 42 },
		surfaceOverrides: {},
		chrome: { radius: 'soft', density: 'comfortable', contrastPolicy: 'aa', autoFixContrast: true },
		updatedAt: 1765140000000
	},
	{
		v: 1,
		id: 'mod_kyoto_matcha',
		name: 'Kyoto Paper',
		baseMode: 'light',
		seed: { surfaceHue: 105, surfaceChroma: 0.024, accentHex: '#4f6d2f', orbitHex: '#c65d28', railTone: 'dark' },
		backdrop: { enabled: false, angle: 140, stops: ['#e4ecd8', '#f5e6d3'], intensity: 20 },
		surfaceOverrides: {},
		chrome: { radius: 'default', density: 'airy', contrastPolicy: 'aa', autoFixContrast: true },
		updatedAt: 1765143600000
	}
];
