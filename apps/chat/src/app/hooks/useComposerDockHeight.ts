import { useEffect, useState } from 'react';
import { useIsLiquidGlassDesktop } from './useFooterDockHeight';

export const useComposerDockHeight = () => {
	const [mainCol, setMainColRef] = useState<HTMLDivElement | null>(null);
	const [composerDock, setComposerDockRef] = useState<HTMLDivElement | null>(null);
	const isLiquidGlassDesktop = useIsLiquidGlassDesktop();

	useEffect(() => {
		if (!mainCol) {
			return;
		}
		if (!isLiquidGlassDesktop || !composerDock || typeof ResizeObserver === 'undefined') {
			mainCol.style?.removeProperty('--mz-composer-dock-h');
			return;
		}

		let prevPad = 0;
		let rafId: number | null = null;
		let pendingDelta = 0;

		const cancelPendingScroll = () => {
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
			pendingDelta = 0;
		};

		const applyHeight = (rawHeight: number) => {
			const dockHeight = Math.ceil(rawHeight - 0.01);
			if (dockHeight <= 0) {
				return;
			}
			const nextPad = Math.max(92, dockHeight + 16);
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

		applyHeight(composerDock.getBoundingClientRect().height);
		const observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			const boxHeight = entry?.borderBoxSize?.[0]?.blockSize ?? composerDock.getBoundingClientRect().height;
			applyHeight(boxHeight);
		});
		observer.observe(composerDock);
		return () => {
			observer.disconnect();
			cancelPendingScroll();
			mainCol.style?.removeProperty('--mz-composer-dock-h');
		};
	}, [mainCol, composerDock, isLiquidGlassDesktop]);

	useEffect(() => {
		const isPrimaryChatStage = Boolean(mainCol?.closest?.('.mz-chat-island'));
		if (!mainCol || !isPrimaryChatStage) {
			return;
		}
		if (!isLiquidGlassDesktop || typeof ResizeObserver === 'undefined') {
			if (typeof document !== 'undefined') {
				document.documentElement?.style?.removeProperty('--mz-topbar-right-inset');
			}
			return;
		}

		let prevInset: string | null = null;
		const syncTopbarRight = () => {
			if (typeof window === 'undefined' || typeof document === 'undefined') {
				return;
			}
			const rect = mainCol.getBoundingClientRect();
			if (rect.width <= 0) {
				prevInset = null;
				document.documentElement?.style?.removeProperty('--mz-topbar-right-inset');
				return;
			}
			const nextInset = `${Math.max(0, Math.round(window.innerWidth - rect.right) + 12)}px`;
			if (nextInset === prevInset) {
				return;
			}
			prevInset = nextInset;
			document.documentElement?.style?.setProperty('--mz-topbar-right-inset', nextInset);
		};

		syncTopbarRight();
		const observer = new ResizeObserver(syncTopbarRight);
		observer.observe(mainCol);
		window.addEventListener('resize', syncTopbarRight);
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', syncTopbarRight);
			if (typeof document !== 'undefined') {
				document.documentElement?.style?.removeProperty('--mz-topbar-right-inset');
			}
		};
	}, [mainCol, isLiquidGlassDesktop]);

	return { setMainColRef, setComposerDockRef };
};
