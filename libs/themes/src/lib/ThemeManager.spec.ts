import { AVAILABLE_THEMES, ThemeManager } from './ThemeManager';

describe('ThemeManager', () => {
	const store = new Map<string, string>();
	const headLinks: Array<{ id: string; rel: string; href: string; onload?: () => void; remove: jest.Mock }> = [];

	beforeEach(() => {
		store.clear();
		headLinks.length = 0;

		(globalThis as unknown as Record<string, unknown>).localStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => {
				store.set(k, String(v));
			},
			removeItem: (k: string) => {
				store.delete(k);
			}
		};

		(globalThis as unknown as Record<string, unknown>).document = {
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

	it('classifies cisher as light and contrast as dark', () => {
		expect(ThemeManager.isLightTheme('cisher')).toBe(true);
		expect(ThemeManager.isLightTheme('contrast')).toBe(false);
		expect(ThemeManager.getAppearanceType('cisher')).toBe('light');
		expect(ThemeManager.getAppearanceType('contrast')).toBe('dark');
	});

	it('registers contrast theme in AVAILABLE_THEMES', () => {
		expect(AVAILABLE_THEMES.find((t) => t.name === 'contrast')).toEqual({
			name: 'contrast',
			displayName: 'High Contrast',
			color: '#000000',
			cssFile: '/assets/themes/contrast.css'
		});
	});

	it('resolves stored themes and falls back to purple_haze for unknown values', () => {
		store.set('current-theme', 'contrast');
		expect(ThemeManager.getCurrentTheme()).toBe('contrast');

		store.set('current-theme', 'garbage');
		expect(ThemeManager.getCurrentTheme()).toBe('purple_haze');

		for (const key of ['dark', 'light', 'sunrise', 'purple_haze', 'redDark', 'abyss_dark', 'berrynade', 'cisher', 'sunset']) {
			store.set('current-theme', key);
			expect(ThemeManager.getCurrentTheme()).toBe(key);
		}
	});

	it('loads contrast theme stylesheet link', async () => {
		const mode = await ThemeManager.loadTheme('contrast', false);
		expect(mode).toBe('dark');
		expect(headLinks).toHaveLength(1);
		expect(headLinks[0].id).toBe('theme-contrast');
		expect(headLinks[0].href).toBe('/assets/themes/contrast.css');
		expect(store.get('current-theme')).toBe('contrast');
	});
});
