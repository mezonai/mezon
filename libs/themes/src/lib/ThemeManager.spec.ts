import { AVAILABLE_THEMES, ThemeManager } from './ThemeManager';
import { loadCustomThemeStore, reconcileProEntitlement, recordLastStandardTheme, upsertCustomTheme } from './customThemeStorage';
import { SAMPLE_PRO_MODS } from './oklchEngine';

describe('ThemeManager', () => {
	const store = new Map<string, string>();
	const inlineProps = new Map<string, string>();
	const attrs = new Map<string, string>();
	const classSet = new Set<string>();
	const headLinks: Array<{ id: string; rel: string; href: string; onload?: () => void; remove: jest.Mock }> = [];

	beforeEach(() => {
		store.clear();
		inlineProps.clear();
		attrs.clear();
		classSet.clear();
		headLinks.length = 0;
		ThemeManager.setActiveUserId('u-test');

		(globalThis as unknown as Record<string, unknown>)['localStorage'] = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => {
				store.set(k, String(v));
			},
			removeItem: (k: string) => {
				store.delete(k);
			}
		};

		(globalThis as unknown as Record<string, unknown>)['document'] = {
			documentElement: {
				setAttribute: (k: string, v: string) => {
					attrs.set(k, String(v));
				},
				removeAttribute: (k: string) => {
					attrs.delete(k);
				},
				getAttribute: (k: string) => attrs.get(k) ?? null,
				classList: {
					toggle: (cls: string, force?: boolean) => {
						if (force === undefined) {
							if (classSet.has(cls)) classSet.delete(cls);
							else classSet.add(cls);
						} else if (force) {
							classSet.add(cls);
						} else {
							classSet.delete(cls);
						}
					},
					add: (cls: string) => classSet.add(cls),
					remove: (cls: string) => classSet.delete(cls)
				},
				style: {
					colorScheme: '',
					setProperty: (k: string, v: string) => {
						inlineProps.set(k, v);
					},
					removeProperty: (k: string) => {
						inlineProps.delete(k);
					},
					getPropertyValue: (k: string) => inlineProps.get(k) ?? ''
				}
			},
			querySelectorAll: (sel: string) => (sel === 'link[id^="theme-"]' ? [...headLinks] : []),
			getElementById: (id: string) => headLinks.find((l) => l.id === id) ?? null,
			createElement: () => {
				const link = {
					id: '',
					rel: '',
					href: '',
					onload: undefined as (() => void) | undefined,
					remove: jest.fn(() => {
						const idx = headLinks.indexOf(link);
						if (idx >= 0) headLinks.splice(idx, 1);
					})
				};
				return link;
			},
			head: {
				appendChild: (link: (typeof headLinks)[number]) => {
					headLinks.push(link);
					queueMicrotask(() => link.onload?.());
					return link;
				}
			}
		};
	});

	it('classifies light and dark themes across all 14 presets', () => {
		for (const lightKey of ['light', 'sunrise', 'cisher', 'calm_daylight', 'coral_studio', 'mezon_violet']) {
			expect(ThemeManager.isLightTheme(lightKey)).toBe(true);
			expect(ThemeManager.getAppearanceType(lightKey)).toBe('light');
		}
		for (const darkKey of ['dark', 'purple_haze', 'redDark', 'abyss_dark', 'berrynade', 'sunset', 'contrast', 'night_amber']) {
			expect(ThemeManager.isLightTheme(darkKey)).toBe(false);
			expect(ThemeManager.getAppearanceType(darkKey)).toBe('dark');
		}
	});

	it('registers all 14 presets (10 Quỹ đạo + 4 Studio)', () => {
		expect(AVAILABLE_THEMES).toHaveLength(14);
		expect(AVAILABLE_THEMES.filter((t) => t.group === 'quy-dao')).toHaveLength(10);
		expect(AVAILABLE_THEMES.filter((t) => t.group === 'studio')).toHaveLength(4);
		expect(AVAILABLE_THEMES.find((t) => t.name === 'contrast')).toEqual({
			name: 'contrast',
			displayName: 'High Contrast',
			color: '#000000',
			cssFile: '/assets/themes/contrast.css',
			group: 'quy-dao'
		});
	});

	it('resolves stored themes and falls back to purple_haze for unknown values', () => {
		store.set('current-theme', 'contrast');
		expect(ThemeManager.getCurrentTheme()).toBe('contrast');

		store.set('current-theme', 'mezon_violet');
		expect(ThemeManager.getCurrentTheme()).toBe('mezon_violet');

		store.set('current-theme', 'garbage');
		expect(ThemeManager.getCurrentTheme()).toBe('purple_haze');
	});

	it('loads standard and custom themes and cleans inline vars when switching back', async () => {
		upsertCustomTheme(SAMPLE_PRO_MODS[0], 'u-test');
		const customMode = await ThemeManager.loadTheme(`custom:${SAMPLE_PRO_MODS[0].id}`, false);
		expect(customMode).toBe('dark');
		expect(store.get('current-theme')).toBe(`custom:${SAMPLE_PRO_MODS[0].id}`);
		expect(inlineProps.get('--mz-accent')).toBe('#12b89d');
		expect(inlineProps.get('--mz-icon')).toBeDefined();
		expect(ThemeManager.getActiveSurfaceContext().themeId).toBe(`custom:${SAMPLE_PRO_MODS[0].id}`);

		const lightMode = await ThemeManager.loadTheme('calm_daylight', false);
		expect(lightMode).toBe('light');
		expect(inlineProps.size).toBe(0);
		expect(store.get('current-theme')).toBe('calm_daylight');
		expect(classSet.has('dark')).toBe(false);
	});

	it('applies ephemeral Try-On preview without mutating persisted current-theme', async () => {
		await ThemeManager.loadTheme('purple_haze', false);
		ThemeManager.applyPreviewSpec(SAMPLE_PRO_MODS[1]);
		expect(ThemeManager.isPreviewActive()).toBe(true);
		expect(store.get('current-theme')).toBe('purple_haze');
		expect(inlineProps.get('--mz-accent')).toBe('#4f6d2f');
		expect(classSet.has('dark')).toBe(false);

		ThemeManager.clearPreviewSpec('purple_haze');
		expect(ThemeManager.isPreviewActive()).toBe(false);
		expect(inlineProps.size).toBe(0);
		expect(classSet.has('dark')).toBe(true);
	});

	it('preserves expiredFallbackNotice when loading fallback standard theme after Pro expiry', async () => {
		recordLastStandardTheme('mezon_violet', 'u-test');
		upsertCustomTheme(SAMPLE_PRO_MODS[0], 'u-test');
		const customKey = `custom:${SAMPLE_PRO_MODS[0].id}`;
		await ThemeManager.loadTheme(customKey, false);

		const { fallbackTheme } = reconcileProEntitlement(customKey, false, 'u-test');
		expect(fallbackTheme).toBe('mezon_violet');

		const mode = await ThemeManager.loadTheme(fallbackTheme as string, false);
		expect(mode).toBe('light');
		expect(store.get('current-theme')).toBe('mezon_violet');
		expect(inlineProps.size).toBe(0);
		expect(loadCustomThemeStore('u-test').expiredFallbackNotice).toBe(true);
		expect(loadCustomThemeStore('u-test').customThemes).toHaveLength(1);
	});

	it('resolves persisted user id during initializeTheme before setActiveUserId is called', async () => {
		upsertCustomTheme(SAMPLE_PRO_MODS[0], 'u-reload');
		const customKey = `custom:${SAMPLE_PRO_MODS[0].id}`;
		store.set('current-theme', customKey);
		store.set('persist:auth', JSON.stringify({ session: JSON.stringify({ user_id: 'u-reload', token: 'tok' }) }));
		ThemeManager.setActiveUserId(null);

		const mode = await ThemeManager.initializeTheme();
		expect(mode).toBe('dark');
		expect(store.get('current-theme')).toBe(customKey);
		expect(store.get('mezon:custom-theme-boot:v1')).toBeDefined();
		expect(ThemeManager.isThemeApplied(customKey)).toBe(true);
	});

	it('applies and clears data-mz-radius and data-mz-density for custom themes and previews', async () => {
		await ThemeManager.loadTheme('purple_haze', false);
		expect(attrs.has('data-mz-radius')).toBe(false);
		expect(attrs.has('data-mz-density')).toBe(false);

		ThemeManager.applyPreviewSpec(SAMPLE_PRO_MODS[0]);
		expect(attrs.get('data-mz-radius')).toBe('soft');
		expect(attrs.has('data-mz-density')).toBe(false);

		ThemeManager.applyPreviewSpec(SAMPLE_PRO_MODS[1]);
		expect(attrs.has('data-mz-radius')).toBe(false);
		expect(attrs.get('data-mz-density')).toBe('airy');

		ThemeManager.clearPreviewSpec('purple_haze');
		expect(attrs.has('data-mz-radius')).toBe(false);
		expect(attrs.has('data-mz-density')).toBe(false);
	});
});
