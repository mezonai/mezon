import { useLayoutEffect, useRef, type PointerEvent } from 'react';

type ResizablePanel = 'voice' | 'stream' | 'thread' | 'topic' | 'search';

const STORAGE_KEY = 'side-panel-widths';
const MIN_WIDTH = 360;
const VOICE_ROOM_MIN_WIDTH = 500;
const DEFAULT_WIDTHS: Record<ResizablePanel, number> = { voice: 500, stream: 500, thread: 510, topic: 500, search: 420 };
const GAP = 'var(--mz-island-gap, 0px)';
const MAX_BESIDE_CHAT = `100vw - 344px - var(--mz-island-pad, 0px) * 2 - ${GAP} * 3 - var(--mz-list-panel-w, 0px) - ${MIN_WIDTH}px`;
const MAX_BESIDE_SEARCH = `${MAX_BESIDE_CHAT} - (${MIN_WIDTH}px + ${GAP}) * var(--mz-search-panel-open, 0)`;
const MAX_WIDTHS: Record<ResizablePanel, string> = {
	voice: `100% - ${VOICE_ROOM_MIN_WIDTH}px - ${GAP}`,
	stream: MAX_BESIDE_CHAT,
	thread: MAX_BESIDE_SEARCH,
	topic: MAX_BESIDE_SEARCH,
	search: `${MAX_BESIDE_CHAT} - (var(--mz-thread-panel-w, 0px) + ${GAP}) * var(--mz-thread-panel-open, 0) - (var(--mz-topic-panel-w, 0px) + ${GAP}) * var(--mz-topic-panel-open, 0)`
};

const readWidths = (): Partial<Record<ResizablePanel, number>> => {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
	} catch {
		return {};
	}
};

const applyWidth = (panel: ResizablePanel, width: number) => {
	document.documentElement.style.setProperty(`--mz-${panel}-panel-w`, `clamp(${MIN_WIDTH}px, ${width}px, ${MAX_WIDTHS[panel]})`);
};

export const PanelResizeHandle = ({ panel }: { panel: ResizablePanel }) => {
	const dragRef = useRef<{ x: number; width: number; moved: boolean; scrollersAtBottom: HTMLElement[] } | null>(null);

	useLayoutEffect(() => {
		const { style } = document.documentElement;
		applyWidth(panel, Number(readWidths()[panel]) || DEFAULT_WIDTHS[panel]);
		style.setProperty(`--mz-${panel}-panel-open`, '1');
		return () => {
			style.removeProperty(`--mz-${panel}-panel-open`);
		};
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
			applyWidth(panel, width);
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
