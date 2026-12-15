import { subscribeSurfaceMaterial } from '@mezon/themes';
import { useEffect, useState } from 'react';

export const useComposerDockHeight = () => {
	const [mainCol, setMainColRef] = useState<HTMLDivElement | null>(null);
	const [composerDock, setComposerDockRef] = useState<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!mainCol || !composerDock || typeof ResizeObserver === 'undefined') {
			return;
		}

		let prevPad = 0;
		let rafId: number | null = null;
		let pendingDelta = 0;
		let lastDesktop = window.innerWidth >= 768;

		const cancelPendingScroll = () => {
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
			pendingDelta = 0;
		};

		const applyHeight = (rawHeight: number) => {
			if (document.documentElement.getAttribute('data-mz-material') !== 'liquid-glass' || window.innerWidth < 768) {
				cancelPendingScroll();
				if (prevPad !== 0 || mainCol.style.getPropertyValue('--mz-composer-dock-h')) {
					prevPad = 0;
					mainCol.style.removeProperty('--mz-composer-dock-h');
				}
				return;
			}
			const dockHeight = Math.ceil(rawHeight);
			if (dockHeight <= 0) {
				return;
			}
			const nextPad = Math.max(84, dockHeight + 8);
			if (nextPad === prevPad) {
				return;
			}
			const delta = prevPad > 0 ? nextPad - prevPad : 0;
			prevPad = nextPad;
			mainCol.style.setProperty('--mz-composer-dock-h', `${nextPad}px`);

			if (delta !== 0) {
				pendingDelta = Math.max(0, pendingDelta + delta);
				if (pendingDelta > 0 && rafId === null) {
					rafId = requestAnimationFrame(() => {
						rafId = null;
						const shift = pendingDelta;
						pendingDelta = 0;
						if (shift <= 0) {
							return;
						}
						const scroller = mainCol.querySelector<HTMLElement>('.messages-scroll');
						if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 48 + shift) {
							scroller.scrollTop += shift;
						}
					});
				} else if (pendingDelta === 0 && rafId !== null) {
					cancelPendingScroll();
				}
			}
		};

		const syncFromDock = () => {
			applyHeight(composerDock.getBoundingClientRect().height);
		};

		const handleResize = () => {
			const isDesktop = window.innerWidth >= 768;
			if (isDesktop !== lastDesktop) {
				lastDesktop = isDesktop;
				syncFromDock();
			}
		};

		syncFromDock();
		const observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			const boxHeight = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect?.height ?? composerDock.offsetHeight;
			applyHeight(boxHeight);
		});
		observer.observe(composerDock);
		const unsubscribeSurface = subscribeSurfaceMaterial(syncFromDock);
		window.addEventListener('resize', handleResize);
		return () => {
			observer.disconnect();
			unsubscribeSurface();
			window.removeEventListener('resize', handleResize);
			cancelPendingScroll();
		};
	}, [mainCol, composerDock]);

	return { setMainColRef, setComposerDockRef };
};
