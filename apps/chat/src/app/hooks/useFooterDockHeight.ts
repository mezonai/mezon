import { subscribeSurfaceMaterial } from '@mezon/themes';
import { useEffect, useState } from 'react';

const DESKTOP_BREAKPOINT = 768;
const FOOTER_DOCK_VAR = '--mz-footer-dock-h';

const getIsLiquidGlassDesktop = () =>
	typeof window !== 'undefined' &&
	typeof document !== 'undefined' &&
	window.innerWidth >= DESKTOP_BREAKPOINT &&
	document.documentElement.getAttribute('data-mz-material') === 'liquid-glass';

export const useIsLiquidGlassDesktop = () => {
	const [isActive, setIsActive] = useState(getIsLiquidGlassDesktop);

	useEffect(() => {
		if (typeof window === 'undefined' || typeof document === 'undefined') {
			return;
		}
		const sync = () => {
			const next = getIsLiquidGlassDesktop();
			setIsActive((prev) => (prev === next ? prev : next));
		};
		sync();
		const unsubscribeSurface = subscribeSurfaceMaterial(sync);
		window.addEventListener('resize', sync);
		return () => {
			unsubscribeSurface();
			window.removeEventListener('resize', sync);
		};
	}, []);

	return isActive;
};

export const useFooterDockHeight = (footerId = 'clan-footer') => {
	const isActive = useIsLiquidGlassDesktop();

	useEffect(() => {
		if (typeof document === 'undefined') {
			return;
		}
		const rootStyle = document.documentElement?.style;
		if (!isActive || typeof ResizeObserver === 'undefined') {
			rootStyle?.removeProperty(FOOTER_DOCK_VAR);
			return;
		}
		const footerEl = document.getElementById(footerId);
		if (!footerEl) {
			rootStyle?.removeProperty(FOOTER_DOCK_VAR);
			return;
		}

		let prevHeight = 0;
		const applyHeight = (rawHeight: number) => {
			const nextHeight = Math.ceil(rawHeight - 0.01);
			if (nextHeight <= 0 || nextHeight === prevHeight) {
				return;
			}
			prevHeight = nextHeight;
			rootStyle?.setProperty(FOOTER_DOCK_VAR, `${nextHeight}px`);
		};

		applyHeight(footerEl.getBoundingClientRect().height);

		const observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			const boxHeight = entry?.borderBoxSize?.[0]?.blockSize ?? footerEl.getBoundingClientRect().height;
			applyHeight(boxHeight);
		});
		observer.observe(footerEl);

		return () => {
			observer.disconnect();
			rootStyle?.removeProperty(FOOTER_DOCK_VAR);
		};
	}, [isActive, footerId]);

	return isActive;
};
