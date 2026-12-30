import type { CSSProperties } from 'react';

export const placeProfile = (clickY: number, height: number, edge = 0): CSSProperties => {
	if (clickY + height + edge > window.innerHeight) {
		return { bottom: edge, maxHeight: `calc(100dvh - ${edge}px)` };
	}
	const top = `clamp(${edge}px, calc(100dvh - ${height + edge}px), ${Math.max(clickY, edge)}px)`;
	return { top, maxHeight: `calc(100dvh - ${top})` };
};
