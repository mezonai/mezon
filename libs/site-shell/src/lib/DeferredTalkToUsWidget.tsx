import { memo, useEffect, useState, type ComponentType } from 'react';
import { SUPPORT_PEER_ID } from './supportConstants';

interface TalkToUsWidgetProps {
	peerId?: string;
}

const HEADER_MENU_BREAKPOINT = 1024;
const LOAD_DELAY_MS = 150;

function checkMobileMenuViewport(): boolean {
	if (typeof window === 'undefined') return false;
	if (typeof window.matchMedia === 'function') {
		return !window.matchMedia(`(min-width: ${HEADER_MENU_BREAKPOINT}px)`).matches;
	}
	return window.innerWidth < HEADER_MENU_BREAKPOINT;
}

const DeferredTalkToUsWidget = memo(({ peerId = SUPPORT_PEER_ID }: TalkToUsWidgetProps) => {
	const normalizedPeerId = (peerId || '').trim();
	const [isMobileMenu, setIsMobileMenu] = useState<boolean>(checkMobileMenuViewport);
	const [isReady, setIsReady] = useState<boolean>(false);
	const [Widget, setWidget] = useState<ComponentType<TalkToUsWidgetProps> | null>(null);

	useEffect(() => {
		if (typeof window === 'undefined') return;
		if (typeof window.matchMedia === 'function') {
			const mediaQuery = window.matchMedia(`(min-width: ${HEADER_MENU_BREAKPOINT}px)`);
			const update = () => setIsMobileMenu(!mediaQuery.matches);
			update();
			if (typeof mediaQuery.addEventListener === 'function') {
				mediaQuery.addEventListener('change', update);
				return () => mediaQuery.removeEventListener('change', update);
			}
			mediaQuery.addListener(update);
			return () => mediaQuery.removeListener(update);
		}
		const handleResize = () => setIsMobileMenu(window.innerWidth < HEADER_MENU_BREAKPOINT);
		handleResize();
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, []);

	useEffect(() => {
		if (!normalizedPeerId || !isMobileMenu || typeof window === 'undefined') return;
		let timer: number | undefined;
		const scheduleReady = () => {
			timer = window.setTimeout(() => setIsReady(true), LOAD_DELAY_MS);
		};
		if (typeof document !== 'undefined' && document.readyState === 'complete') {
			scheduleReady();
			return () => {
				if (timer !== undefined) window.clearTimeout(timer);
			};
		}
		window.addEventListener('load', scheduleReady, { once: true });
		return () => {
			window.removeEventListener('load', scheduleReady);
			if (timer !== undefined) window.clearTimeout(timer);
		};
	}, [normalizedPeerId, isMobileMenu]);

	useEffect(() => {
		if (!normalizedPeerId || !isMobileMenu || !isReady || Widget) return;
		let cancelled = false;
		void import('./TalkToUsWidget').then((mod) => {
			if (!cancelled) {
				setWidget(() => mod.default);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [normalizedPeerId, isMobileMenu, isReady, Widget]);

	if (!normalizedPeerId || !isMobileMenu || !Widget) {
		return null;
	}

	return <Widget peerId={normalizedPeerId} />;
});

export default DeferredTalkToUsWidget;
