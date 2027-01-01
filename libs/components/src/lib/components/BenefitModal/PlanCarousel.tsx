import type { KeyboardEvent, ReactNode, TouchEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

type CarouselItem = {
	id: string;
	label: string;
	content: ReactNode;
	highlighted?: boolean;
};

type PlanCarouselProps = {
	items: CarouselItem[];
	initialId: string;
	label: string;
	disabled?: boolean;
};

const compactQuery = '(max-width: 1279px)';
const positions = {
	front: 'z-10 -translate-x-1/2 scale-100 opacity-100 blur-0',
	previous: 'z-0 -translate-x-[78%] translate-y-5 scale-[0.86] opacity-40 blur-[1px]',
	next: 'z-0 -translate-x-[22%] translate-y-5 scale-[0.86] opacity-40 blur-[1px]'
};

const isEditable = (target: EventTarget | null) => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');

const canScroll = (element: HTMLElement, direction: number) =>
	direction > 0 ? element.scrollTop + element.clientHeight < element.scrollHeight - 1 : element.scrollTop > 1;

export default function PlanCarousel({ items, initialId, label, disabled = false }: PlanCarouselProps) {
	const [activeId, setActiveId] = useState(initialId);
	const [isCompact, setIsCompact] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(compactQuery).matches);
	const viewportRef = useRef<HTMLDivElement>(null);
	const touchStart = useRef<{ x: number; y: number; scrollUp: boolean; scrollDown: boolean } | null>(null);
	const activeIndex = Math.max(
		0,
		items.findIndex((item) => item.id === activeId)
	);

	useEffect(() => {
		setActiveId(initialId);
	}, [initialId]);

	useEffect(() => {
		if (!window.matchMedia) return;
		const media = window.matchMedia(compactQuery);
		const update = () => setIsCompact(media.matches);
		update();
		media.addEventListener('change', update);
		return () => media.removeEventListener('change', update);
	}, []);

	const rotate = useCallback(
		(direction: number) => {
			setActiveId((current) => {
				const index = Math.max(
					0,
					items.findIndex((item) => item.id === current)
				);
				return items[(index + direction + items.length) % items.length].id;
			});
		},
		[items]
	);

	useEffect(() => {
		const viewport = viewportRef.current;
		if (!viewport || !isCompact || disabled) return;
		let accumulatedDelta = 0;
		let lastWheelAt = 0;
		let lastRotationAt = -Infinity;
		const handleWheel = (event: WheelEvent) => {
			if (event.ctrlKey || isEditable(event.target)) return;
			const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
			const content = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-plan-content]') : null;
			if (!horizontal && content && canScroll(content, event.deltaY)) return;
			const delta = horizontal ? event.deltaX : event.deltaY;
			if (!delta) return;
			event.preventDefault();
			const now = Date.now();
			if (now - lastWheelAt > 160 || Math.sign(delta) !== Math.sign(accumulatedDelta)) accumulatedDelta = 0;
			lastWheelAt = now;
			if (now - lastRotationAt < 550) return;
			accumulatedDelta += delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
			if (Math.abs(accumulatedDelta) < 40) return;
			rotate(Math.sign(accumulatedDelta));
			accumulatedDelta = 0;
			lastRotationAt = now;
		};
		viewport.addEventListener('wheel', handleWheel, { passive: false });
		return () => viewport.removeEventListener('wheel', handleWheel);
	}, [isCompact, disabled, rotate]);

	const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
		touchStart.current = null;
		if (!isCompact || disabled || event.touches.length !== 1 || isEditable(event.target)) return;
		const content = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-plan-content]') : null;
		touchStart.current = {
			x: event.touches[0].clientX,
			y: event.touches[0].clientY,
			scrollUp: !!content && canScroll(content, -1),
			scrollDown: !!content && canScroll(content, 1)
		};
	};

	const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
		const start = touchStart.current;
		touchStart.current = null;
		if (!start || !isCompact || disabled || !event.changedTouches.length || event.touches.length) return;
		const deltaX = start.x - event.changedTouches[0].clientX;
		const deltaY = start.y - event.changedTouches[0].clientY;
		const horizontal = Math.abs(deltaX) > Math.abs(deltaY);
		const delta = horizontal ? deltaX : deltaY;
		if (Math.abs(delta) < 45 || (!horizontal && (delta > 0 ? start.scrollDown : start.scrollUp))) return;
		rotate(Math.sign(delta));
	};

	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (!isCompact || disabled || isEditable(event.target) || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
		event.preventDefault();
		rotate(event.key === 'ArrowRight' ? 1 : -1);
		viewportRef.current?.focus({ preventScroll: true });
	};

	return (
		<div className="relative flex h-full min-h-0 flex-col">
			<div
				ref={viewportRef}
				role="region"
				aria-label={label}
				tabIndex={isCompact ? 0 : undefined}
				onKeyDown={handleKeyDown}
				onTouchStart={handleTouchStart}
				onTouchEnd={handleTouchEnd}
				onTouchCancel={() => (touchStart.current = null)}
				className="thread-scroll relative min-h-0 flex-1 touch-pan-y overflow-hidden px-1 outline-none focus-visible:ring-1 focus-visible:ring-purple-400/60 xl:overflow-y-auto xl:px-2"
			>
				<div className="relative isolate h-full xl:grid xl:h-auto xl:grid-cols-3 xl:items-stretch xl:gap-6 xl:pb-4 xl:pt-7">
					{items.map((item, index) => {
						const offset = (index - activeIndex + items.length) % items.length;
						const isActive = offset === 0;
						const position = isActive ? 'front' : offset === items.length - 1 ? 'previous' : 'next';
						return (
							<div
								key={item.id}
								className={`absolute inset-y-5 left-1/2 w-[calc(100%-3rem)] max-w-[400px] origin-center transition-[transform,opacity,filter] duration-500 ease-out motion-reduce:transition-none sm:w-[62%] xl:static xl:inset-auto xl:w-auto xl:max-w-none xl:translate-x-0 xl:translate-y-0 xl:scale-100 xl:opacity-100 xl:blur-none ${positions[position]} ${item.highlighted ? 'xl:relative xl:z-[1] xl:-my-2' : ''}`}
							>
								<div
									ref={(element) => {
										if (!element) return;
										const isBehind = isCompact && !isActive;
										if (isBehind && element.contains(document.activeElement)) viewportRef.current?.focus({ preventScroll: true });
										element.inert = isBehind;
										if (isBehind) element.scrollTop = 0;
									}}
									data-plan-content
									aria-hidden={isCompact && !isActive ? true : undefined}
									className={`thread-scroll h-full overscroll-contain overflow-y-auto rounded-[22px] px-0.5 pb-1 pt-4 [&>article]:h-auto [&>article]:min-h-full xl:overflow-visible xl:rounded-none xl:p-0 xl:[&>article]:h-full xl:[&>article]:min-h-[570px] ${isCompact && !isActive ? 'pointer-events-none' : ''}`}
								>
									{item.content}
								</div>
								{isCompact && !isActive && (
									<button
										type="button"
										aria-label={item.label}
										disabled={disabled}
										onClick={() => setActiveId(item.id)}
										className="absolute inset-0 rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-purple-300"
									/>
								)}
							</div>
						);
					})}
				</div>
			</div>
			{isCompact && (
				<div className="flex shrink-0 flex-wrap items-center justify-center gap-2 pb-1 pt-2" role="group" aria-label={label}>
					{items.map((item, index) => (
						<button
							key={item.id}
							type="button"
							aria-pressed={index === activeIndex}
							disabled={disabled}
							onClick={() => setActiveId(item.id)}
							className={`rounded-full border px-3 py-2 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-300 ${index === activeIndex ? 'border-purple-300/60 bg-purple-500/20 text-purple-100' : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white'}`}
						>
							{item.label}
						</button>
					))}
					<span className="sr-only" aria-live="polite" aria-atomic="true">
						{items[activeIndex].label}
					</span>
				</div>
			)}
		</div>
	);
}
