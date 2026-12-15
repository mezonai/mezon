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

		const applyHeight = (rawHeight: number) => {
			if (document.documentElement.getAttribute('data-mz-material') !== 'liquid-glass' || window.innerWidth < 768) {
				if (prevPad !== 0) {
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
			const delta = prevPad > 0 && nextPad > prevPad ? nextPad - prevPad : 0;
			prevPad = nextPad;
			mainCol.style.setProperty('--mz-composer-dock-h', `${nextPad}px`);

			if (delta > 0) {
				pendingDelta += delta;
				if (rafId === null) {
					rafId = requestAnimationFrame(() => {
						rafId = null;
						const shift = pendingDelta;
						pendingDelta = 0;
						const scroller = mainCol.querySelector<HTMLElement>('.messages-scroll');
						if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 48 + shift) {
							scroller.scrollTop += shift;
						}
					});
				}
			}
		};

		applyHeight(composerDock.getBoundingClientRect().height);
		const observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			const boxHeight = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect?.height ?? composerDock.offsetHeight;
			applyHeight(boxHeight);
		});
		observer.observe(composerDock);
		return () => {
			observer.disconnect();
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
			}
		};
	}, [mainCol, composerDock]);

	return { setMainColRef, setComposerDockRef };
};
