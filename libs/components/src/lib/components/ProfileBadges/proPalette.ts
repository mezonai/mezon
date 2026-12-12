import type { CSSProperties } from 'react';

export type ProPalette = {
	start: string;
	end: string;
	accent: string;
};

export type ProfileBadgeKind = 'pro' | 'quest' | 'clan';

export type ProfileBadgeItem = {
	kind: ProfileBadgeKind;
};

export const DEFAULT_PRO_PALETTE: ProPalette = {
	start: '#6d28d9',
	end: '#be185d',
	accent: '#be185d'
};

export const PRO_PALETTES: Record<string, ProPalette> = {
	dark: { start: '#6d28d9', end: '#be185d', accent: '#be185d' },
	light: { start: '#6d28d9', end: '#be185d', accent: '#be185d' },
	purple_haze: { start: '#6d28d9', end: '#b51f75', accent: '#b51f75' },
	sunrise: { start: '#9f4175', end: '#db2777', accent: '#db2777' },
	redDark: { start: '#be123c', end: '#9f1239', accent: '#be123c' },
	abyss_dark: { start: '#1d4ed8', end: '#6d28d9', accent: '#6d28d9' },
	berrynade: { start: '#9d174d', end: '#8f5700', accent: '#9d174d' },
	cisher: { start: '#9a5800', end: '#a63d14', accent: '#a63d14' },
	sunset: { start: '#6d28d9', end: '#9a4718', accent: '#9a4718' },
	contrast: { start: '#4c1d95', end: '#831843', accent: '#ff8cff' },
	calm_daylight: { start: '#166559', end: '#9d174d', accent: '#166559' },
	night_amber: { start: '#9a4718', end: '#6d28d9', accent: '#9a4718' },
	coral_studio: { start: '#a63314', end: '#6d28d9', accent: '#a63314' },
	mezon_violet: { start: '#6d28d9', end: '#be185d', accent: '#be185d' }
};

export const getProPalette = (theme?: string | null): ProPalette => (theme && PRO_PALETTES[theme]) || DEFAULT_PRO_PALETTE;

export const hexToRgba = (hex: string, alpha: number): string => {
	const cleaned = hex.replace('#', '');
	if (cleaned.length !== 6) {
		return hex;
	}
	const r = parseInt(cleaned.slice(0, 2), 16);
	const g = parseInt(cleaned.slice(2, 4), 16);
	const b = parseInt(cleaned.slice(4, 6), 16);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const proCardStyle = (palette: ProPalette): CSSProperties => ({
	border: `1px solid ${hexToRgba(palette.accent, 0.55)}`,
	boxShadow: `-6px -6px 28px ${hexToRgba(palette.start, 0.45)}, 6px 6px 28px ${hexToRgba(palette.end, 0.45)}`
});
