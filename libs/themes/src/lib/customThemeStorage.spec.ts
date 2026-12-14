import {
	CUSTOM_THEME_BOOT_CACHE_KEY,
	MAX_CUSTOM_THEMES,
	dismissExpiredFallbackNotice,
	findStoredCustomTheme,
	loadCustomThemeStore,
	reconcileProEntitlement,
	recordLastStandardTheme,
	removeCustomTheme,
	upsertCustomTheme
} from './customThemeStorage';
import { SAMPLE_PRO_MODS } from './oklchEngine';

describe('customThemeStorage', () => {
	const storeMap = new Map<string, string>();

	beforeEach(() => {
		storeMap.clear();
		(globalThis as unknown as Record<string, unknown>)['localStorage'] = {
			getItem: (k: string) => storeMap.get(k) ?? null,
			setItem: (k: string, v: string) => {
				storeMap.set(k, String(v));
			},
			removeItem: (k: string) => {
				storeMap.delete(k);
			}
		};
	});

	it('persists custom themes per userId and enforces max 10 slots', () => {
		for (let i = 0; i < MAX_CUSTOM_THEMES; i++) {
			const res = upsertCustomTheme(
				{
					...SAMPLE_PRO_MODS[0],
					id: `mod_slot_${i}`,
					name: `Slot ${i}`
				},
				'user-101'
			);
			expect(res.ok).toBe(true);
		}

		const overflow = upsertCustomTheme(
			{
				...SAMPLE_PRO_MODS[0],
				id: 'mod_slot_overflow',
				name: 'Slot 11'
			},
			'user-101'
		);
		expect(overflow.ok).toBe(false);
		expect(loadCustomThemeStore('user-101').customThemes).toHaveLength(MAX_CUSTOM_THEMES);
		expect(loadCustomThemeStore('user-102').customThemes).toHaveLength(0);
	});

	it('falls back cleanly to lastStandardTheme on Pro expiry while keeping saved slots intact', () => {
		recordLastStandardTheme('mezon_violet', 'user-101');
		const saved = upsertCustomTheme(SAMPLE_PRO_MODS[0], 'user-101');
		expect(saved.ok).toBe(true);
		expect(storeMap.get(CUSTOM_THEME_BOOT_CACHE_KEY)).toBeDefined();

		const reconciled = reconcileProEntitlement(`custom:${SAMPLE_PRO_MODS[0].id}`, false, 'user-101');
		expect(reconciled.fallbackTheme).toBe('mezon_violet');
		expect(reconciled.store.expiredFallbackNotice).toBe(true);
		expect(reconciled.store.customThemes).toHaveLength(1);
		expect(findStoredCustomTheme(`custom:${SAMPLE_PRO_MODS[0].id}`, 'user-101')?.name).toBe('Cyber Mint');
		expect(storeMap.get(CUSTOM_THEME_BOOT_CACHE_KEY)).toBeUndefined();

		dismissExpiredFallbackNotice('user-101');
		expect(loadCustomThemeStore('user-101').expiredFallbackNotice).toBe(false);
	});

	it('removes custom themes cleanly and clears active boot cache', () => {
		upsertCustomTheme(SAMPLE_PRO_MODS[0], 'user-101');
		removeCustomTheme(SAMPLE_PRO_MODS[0].id, 'user-101');
		expect(loadCustomThemeStore('user-101').customThemes).toHaveLength(0);
		expect(storeMap.get(CUSTOM_THEME_BOOT_CACHE_KEY)).toBeUndefined();
	});
});
