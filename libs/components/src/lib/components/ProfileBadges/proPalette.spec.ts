import { describe, expect, it } from '@jest/globals';
import { DEFAULT_PRO_PALETTE, PRO_PALETTES, getProPalette, proCardStyle } from './proPalette';

const contrastWithWhite = (hex: string): number => {
	const cleaned = hex.replace('#', '');
	const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
	const r = toLin(parseInt(cleaned.slice(0, 2), 16) / 255);
	const g = toLin(parseInt(cleaned.slice(2, 4), 16) / 255);
	const b = toLin(parseInt(cleaned.slice(4, 6), 16) / 255);
	const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return 1.05 / (lum + 0.05);
};

describe('proPalette', () => {
	it.each([
		['dark', { start: '#6d28d9', end: '#be185d', accent: '#be185d' }],
		['light', { start: '#6d28d9', end: '#be185d', accent: '#be185d' }],
		['purple_haze', { start: '#6d28d9', end: '#b51f75', accent: '#b51f75' }],
		['sunrise', { start: '#9f4175', end: '#db2777', accent: '#db2777' }],
		['redDark', { start: '#be123c', end: '#9f1239', accent: '#be123c' }],
		['abyss_dark', { start: '#1d4ed8', end: '#6d28d9', accent: '#6d28d9' }],
		['berrynade', { start: '#9d174d', end: '#8f5700', accent: '#9d174d' }],
		['cisher', { start: '#9a5800', end: '#a63d14', accent: '#a63d14' }],
		['sunset', { start: '#6d28d9', end: '#9a4718', accent: '#9a4718' }],
		['contrast', { start: '#4c1d95', end: '#831843', accent: '#ff8cff' }],
		['calm_daylight', { start: '#166559', end: '#9d174d', accent: '#166559' }],
		['night_amber', { start: '#9a4718', end: '#6d28d9', accent: '#9a4718' }],
		['coral_studio', { start: '#a63314', end: '#6d28d9', accent: '#a63314' }],
		['mezon_violet', { start: '#6d28d9', end: '#be185d', accent: '#be185d' }]
	])('returns the expected palette for %s', (theme, expected) => {
		expect(getProPalette(theme)).toEqual(expected);
	});

	it.each(['unknown', '', null, undefined])('falls back to the default palette for %s', (theme) => {
		expect(getProPalette(theme)).toEqual(DEFAULT_PRO_PALETTE);
	});

	it('meets WCAG AA (>= 4.5:1) across all palettes and AAA (>= 7.0:1) on contrast with white text', () => {
		expect(contrastWithWhite(DEFAULT_PRO_PALETTE.start)).toBeGreaterThanOrEqual(4.5);
		expect(contrastWithWhite(DEFAULT_PRO_PALETTE.end)).toBeGreaterThanOrEqual(4.5);

		for (const [theme, palette] of Object.entries(PRO_PALETTES)) {
			const minRatio = theme === 'contrast' ? 7.0 : 4.5;
			expect(contrastWithWhite(palette.start)).toBeGreaterThanOrEqual(minRatio);
			expect(contrastWithWhite(palette.end)).toBeGreaterThanOrEqual(minRatio);
		}
	});

	it('builds card border and dual glow shadows from the palette', () => {
		const style = proCardStyle({ start: '#6d28d9', end: '#be185d', accent: '#be185d' });
		expect(style).toEqual({
			border: '1px solid rgba(190, 24, 93, 0.55)',
			boxShadow: '-6px -6px 28px rgba(109, 40, 217, 0.45), 6px 6px 28px rgba(190, 24, 93, 0.45)'
		});
	});
});
