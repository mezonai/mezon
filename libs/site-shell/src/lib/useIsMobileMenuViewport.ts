import { useEffect, useState } from 'react';

export const QUICK_CHAT_HEADER_MENU_BREAKPOINT = 1024;

export function isMobileMenuViewport(width: number): boolean {
	return Number.isFinite(width) && width < QUICK_CHAT_HEADER_MENU_BREAKPOINT;
}

function readIsMobileMenuViewport(): boolean {
	if (typeof window === 'undefined') return false;
	if (typeof window.matchMedia === 'function') {
		return !window.matchMedia(`(min-width: ${QUICK_CHAT_HEADER_MENU_BREAKPOINT}px)`).matches;
	}
	return isMobileMenuViewport(window.innerWidth);
}

export function useIsMobileMenuViewport(): boolean {
	const [isMobileMenu, setIsMobileMenu] = useState<boolean>(readIsMobileMenuViewport);

	useEffect(() => {
		if (typeof window === 'undefined') return;
		if (typeof window.matchMedia === 'function') {
			const mediaQuery = window.matchMedia(`(min-width: ${QUICK_CHAT_HEADER_MENU_BREAKPOINT}px)`);
			const update = () => setIsMobileMenu(!mediaQuery.matches);
			update();
			if (typeof mediaQuery.addEventListener === 'function') {
				mediaQuery.addEventListener('change', update);
				return () => mediaQuery.removeEventListener('change', update);
			}
			mediaQuery.addListener(update);
			return () => mediaQuery.removeListener(update);
		}
		const handleResize = () => setIsMobileMenu(isMobileMenuViewport(window.innerWidth));
		handleResize();
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, []);

	return isMobileMenu;
}
