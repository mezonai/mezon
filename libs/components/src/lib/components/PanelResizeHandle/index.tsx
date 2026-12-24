import { useLayoutEffect, useRef, type PointerEvent } from 'react';

type ResizablePanel = 'voice' | 'stream' | 'thread' | 'topic' | 'search';

const STORAGE_KEY = 'side-panel-widths';
const MIN_WIDTH = 360;
const AREA_BESIDE_MENU = '100vw - 344px - var(--mz-island-pad, 0px) * 2 - var(--mz-island-gap, 0px) * 3';

const readWidths = (): Partial<Record<ResizablePanel, number>> => {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
	} catch {
		return {};
	}
};

const applyWidth = (panel: ResizablePanel, width: number) => {
	const area = panel === 'voice' ? '100%' : AREA_BESIDE_MENU;
	document.documentElement.style.setProperty(`--mz-${panel}-panel-w`, `clamp(${MIN_WIDTH}px, ${width}px, ${area} - ${MIN_WIDTH}px)`);
};

export const PanelResizeHandle = ({ panel }: { panel: ResizablePanel }) => {
	const dragRef = useRef<{ x: number; width: number; moved: boolean; scrollersAtBottom: HTMLElement[] } | null>(null);

	useLayoutEffect(() => {
		const width = Number(readWidths()[panel]);
		if (width > 0) applyWidth(panel, width);
	}, [panel]);

	const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		dragRef.current = {
			x: event.clientX,
			width: (event.currentTarget.parentElement as HTMLElement).offsetWidth,
			moved: false,
			scrollersAtBottom: Array.from(document.querySelectorAll<HTMLElement>('.messages-scroll')).filter(
				(element) => element.scrollHeight - element.clientHeight - element.scrollTop <= 10
			)
		};
	};

	const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const drag = dragRef.current;
		if (!drag || (!drag.moved && event.clientX === drag.x)) return;
		drag.moved = true;
		applyWidth(panel, drag.width + drag.x - event.clientX);
		drag.scrollersAtBottom.forEach((element) => {
			element.scrollTop = element.scrollHeight;
		});
	};

	const handleLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
		if (dragRef.current?.moved) {
			const width = (event.currentTarget.parentElement as HTMLElement).offsetWidth;
			localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readWidths(), [panel]: width }));
		}
		dragRef.current = null;
	};

	return (
		<div
			role="separator"
			aria-orientation="vertical"
			className="mz-panel-resize-handle absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize touch-none select-none transition-colors hover:bg-[#5865f2]/50 active:bg-[#5865f2] max-xl:hidden"
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onLostPointerCapture={handleLostPointerCapture}
		/>
	);
};
