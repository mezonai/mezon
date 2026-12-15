import { useEffect, useState } from 'react';

export const useComposerDockHeight = () => {
	const [mainCol, setMainColRef] = useState<HTMLDivElement | null>(null);
	const [composerDock, setComposerDockRef] = useState<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!mainCol || !composerDock || typeof ResizeObserver === 'undefined') {
			return;
		}

		let prevPad = 0;

		const syncDockHeight = () => {
			const dockHeight = Math.ceil(composerDock.getBoundingClientRect().height);
			if (dockHeight <= 0) {
				return;
			}
			const nextPad = Math.max(84, dockHeight + 8);
			const isGlassDesktop =
				document.documentElement.getAttribute('data-mz-material') === 'liquid-glass' && window.innerWidth >= 768;
			const scroller = mainCol.querySelector<HTMLElement>('.messages-scroll');
			const wasNearBottom = scroller ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 48 : false;

			mainCol.style.setProperty('--mz-composer-dock-h', `${nextPad}px`);

			if (isGlassDesktop && scroller && wasNearBottom && prevPad > 0 && nextPad > prevPad) {
				scroller.scrollTop += nextPad - prevPad;
			}
			prevPad = nextPad;
		};

		syncDockHeight();
		const observer = new ResizeObserver(syncDockHeight);
		observer.observe(composerDock);
		return () => {
			observer.disconnect();
		};
	}, [mainCol, composerDock]);

	return { setMainColRef, setComposerDockRef };
};
