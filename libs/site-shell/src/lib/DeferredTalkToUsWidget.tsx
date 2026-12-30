import { memo, useEffect, useState, type ComponentType } from 'react';
import { SUPPORT_PEER_ID } from './supportConstants';
import { useIsMobileMenuViewport } from './useIsMobileMenuViewport';

interface TalkToUsWidgetProps {
	peerId?: string;
}

const LOAD_DELAY_MS = 150;

const DeferredTalkToUsWidget = memo(({ peerId = SUPPORT_PEER_ID }: TalkToUsWidgetProps) => {
	const normalizedPeerId = (peerId || '').trim();
	const isMobileMenu = useIsMobileMenuViewport();
	const [isReady, setIsReady] = useState<boolean>(false);
	const [Widget, setWidget] = useState<ComponentType<TalkToUsWidgetProps> | null>(null);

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
