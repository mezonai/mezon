import { WINDOW_EVENTS } from '@mezon/transport';
import { IS_MAC_OS } from '@mezon/utils';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenDrawSession } from './ScreenDrawSession';
import { ScreenDrawToolbar } from './ScreenDrawToolbar';
import type { ContentViewport } from './paintScreenDraw';
import { ANNOTATION_FONT_FAMILY, computeContentViewport, measureTextWidth, paintScreenDraw } from './paintScreenDraw';
import type { DrawTool } from './screenDrawState';
import { TEXT_LINE_HEIGHT, normalizedPoint, textFontPx } from './screenDrawState';

interface LayerLayout {
	width: number;
	height: number;
	viewport: ContentViewport;
}

const EDITOR_PADDING_X = 12;
const EDITOR_PADDING_Y = 8;
const EDITOR_BORDER = 2;
const PLACE_SHORTCUT = IS_MAC_OS ? '⌘Enter' : 'Ctrl+Enter';

const drawCursor = (outline: string, detail: string, hotspot: string) => {
	const svg = [
		'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="-4 -4 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round">',
		`<path d="${outline}" stroke="#fff" stroke-width="5"/>`,
		`<path d="${outline}" fill="#fff" stroke="#18181b" stroke-width="2"/>`,
		`<path d="${detail}" stroke="#18181b" stroke-width="2"/>`,
		'</svg>'
	].join('');
	return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotspot}, crosshair`;
};

const TOOL_CURSORS: Record<DrawTool, string> = {
	pointer: 'default',
	pen: drawCursor('M17 3a2.83 2.83 0 1 1 4 4L8 20L2 22l2-6z', 'M15 5l4 4', '6 26'),
	text: 'text',
	eraser: drawCursor('M7 21L3 17c-1-1-1-3.1 0-4l9-9c1-1 3.1-1 4 0l5 5c1 1 1 3.1 0 4l-8 8z', 'M5 11l9 9', '9 23')
};

const isTypingTarget = (target: EventTarget | null) =>
	target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

const ScreenDrawTextEditor = ({
	color,
	fontSize,
	value,
	left,
	top,
	onChange,
	onCommit,
	onCancel
}: {
	color: string;
	fontSize: number;
	value: string;
	left: number;
	top: number;
	onChange: (value: string) => void;
	onCommit: () => void;
	onCancel: () => void;
}) => {
	const { t } = useTranslation('channelVoice');
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const placeholder = t('screenDraw.textPlaceholder', { shortcut: PLACE_SHORTCUT });
	const commitLabel = t('screenDraw.commit', { shortcut: PLACE_SHORTCUT });

	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			const input = inputRef.current;
			if (!input) return;
			input.focus();
			input.setSelectionRange(input.value.length, input.value.length);
		});
		return () => cancelAnimationFrame(frame);
	}, []);

	return (
		<div className="pointer-events-none absolute inset-0 z-20 flex overflow-hidden">
			<div className="min-w-0" style={{ flex: `0 1 ${Math.max(left - EDITOR_PADDING_X - EDITOR_BORDER, 0)}px` }} />
			<div className="flex h-full max-w-full shrink-0 flex-col">
				<div className="min-h-0" style={{ flex: `0 1 ${Math.max(top - EDITOR_PADDING_Y - EDITOR_BORDER, 0)}px` }} />
				<div
					className="pointer-events-auto flex max-h-full shrink-0 items-center gap-2 rounded-lg bg-zinc-900/95 shadow-xl"
					style={{ border: `${EDITOR_BORDER}px solid ${color}`, padding: `${EDITOR_PADDING_Y}px ${EDITOR_PADDING_X}px` }}
					onPointerDown={(event) => event.stopPropagation()}
					onMouseDown={(event) => event.stopPropagation()}
					onClick={(event) => event.stopPropagation()}
				>
					<div
						className="grid min-w-[180px] grid-cols-1 grid-rows-[minmax(0,1fr)] self-stretch font-bold"
						style={{ fontFamily: ANNOTATION_FONT_FAMILY, fontSize, lineHeight: `${fontSize * TEXT_LINE_HEIGHT}px` }}
					>
						<span
							aria-hidden
							className={`invisible col-start-1 row-start-1 overflow-hidden whitespace-pre pr-1 ${value ? '' : 'text-[14px]'}`}
						>
							{`${value || placeholder} `}
						</span>
						<textarea
							ref={inputRef}
							rows={1}
							cols={1}
							value={value}
							placeholder={placeholder}
							className="col-start-1 row-start-1 w-full resize-none overflow-hidden whitespace-pre bg-transparent p-0 outline-none placeholder:text-[14px] placeholder:text-zinc-500"
							style={{ color }}
							onChange={(event) => onChange(event.target.value)}
							onKeyDown={(event) => {
								const places = event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey));
								if (event.nativeEvent.isComposing || !places) return;
								event.preventDefault();
								event.stopPropagation();
								onCommit();
							}}
						/>
					</div>
					<button
						type="button"
						title={commitLabel}
						aria-label={commitLabel}
						className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#10B981] text-xs font-bold text-white hover:opacity-85"
						onClick={onCommit}
					>
						✓
					</button>
					<button
						type="button"
						title={t('screenDraw.cancel')}
						aria-label={t('screenDraw.cancel')}
						className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EF4444] text-xs font-bold text-white hover:opacity-85"
						onClick={onCancel}
					>
						✕
					</button>
				</div>
			</div>
		</div>
	);
};

export const ScreenDrawLayer = ({ session, onClose }: { session: ScreenDrawSession; onClose: () => void }) => {
	useSyncExternalStore(session.subscribe, session.getVersion);
	const state = session.state;
	const hostRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [layout, setLayout] = useState<LayerLayout | null>(null);

	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const video = host.parentElement?.querySelector('video') ?? null;
		const measure = () => {
			const hostRect = host.getBoundingClientRect();
			const videoRect = video?.getBoundingClientRect() ?? hostRect;
			const content = computeContentViewport(videoRect.width, videoRect.height, video?.videoWidth ?? 0, video?.videoHeight ?? 0);
			setLayout({
				width: hostRect.width,
				height: hostRect.height,
				viewport: {
					...content,
					offsetX: content.offsetX + videoRect.left - hostRect.left,
					offsetY: content.offsetY + videoRect.top - hostRect.top
				}
			});
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(host);
		if (video) observer.observe(video);
		video?.addEventListener('resize', measure);
		video?.addEventListener('loadedmetadata', measure);
		return () => {
			observer.disconnect();
			video?.removeEventListener('resize', measure);
			video?.removeEventListener('loadedmetadata', measure);
		};
	}, []);

	useEffect(() => {
		if (layout) session.setCanvas(layout.viewport.width, layout.viewport.height);
	}, [layout, session]);

	useLayoutEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext('2d');
		if (!canvas || !ctx || !layout) return;
		const ratio = window.devicePixelRatio || 1;
		const pixelWidth = Math.round(layout.width * ratio);
		const pixelHeight = Math.round(layout.height * ratio);
		if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
		if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.clearRect(0, 0, layout.width, layout.height);
		paintScreenDraw(ctx, state, layout.viewport, {
			scale: 1,
			hiddenTextId: state.isActive ? state.editingTextId : null,
			selection: state.isActive
		});
	});

	useEffect(() => {
		if (!state.isActive) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (isTypingTarget(event.target)) return;
			const key = event.key.toLowerCase();
			const secondary = event.metaKey || event.ctrlKey;
			if (secondary && key === 'z') session.edit((draw) => (event.shiftKey ? draw.redo() : draw.undo()));
			else if (event.ctrlKey && key === 'y') session.edit((draw) => draw.redo());
			else if (key === 'escape') session.edit((draw) => draw.setTool('pointer'));
			else return;
			event.preventDefault();
		};
		window.addEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);
		return () => window.removeEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);
	}, [session, state.isActive]);

	const toPoint = (event: ReactPointerEvent<HTMLCanvasElement>, viewport: ContentViewport) => {
		const rect = event.currentTarget.getBoundingClientRect();
		return normalizedPoint(
			(event.clientX - rect.left - viewport.offsetX) / viewport.width,
			(event.clientY - rect.top - viewport.offsetY) / viewport.height
		);
	};

	const editing = state.isActive ? state.editingText() : undefined;
	const editorPosition =
		editing && layout
			? {
					left: layout.viewport.offsetX + editing.position.x * layout.viewport.width,
					top: layout.viewport.offsetY + editing.position.y * layout.viewport.height
				}
			: null;

	return (
		<div ref={hostRef} className={`absolute inset-0 z-10 ${state.isActive ? '' : 'pointer-events-none'}`}>
			<canvas
				ref={canvasRef}
				className="absolute inset-0 h-full w-full touch-none"
				style={{ cursor: state.isActive ? TOOL_CURSORS[state.activeTool] : undefined }}
				onMouseDown={(event) => event.preventDefault()}
				onPointerDown={(event) => {
					if (!state.isActive || !layout || event.button !== 0) return;
					const { viewport } = layout;
					const point = toPoint(event, viewport);
					event.currentTarget.setPointerCapture(event.pointerId);
					session.edit((draw) => draw.pointerDown(point, [viewport.width, viewport.height], measureTextWidth));
				}}
				onPointerMove={(event) => {
					if (!state.isActive || !layout) return;
					const { viewport } = layout;
					const point = toPoint(event, viewport);
					const pressed = (event.buttons & 1) === 1;
					session.edit((draw) => draw.pointerMove(point, [viewport.width, viewport.height], pressed, measureTextWidth));
				}}
				onPointerUp={() => {
					if (state.isActive) session.edit((draw) => draw.pointerUp());
				}}
				onPointerCancel={() => session.edit((draw) => draw.cancelPointer())}
			/>
			{editing && editorPosition && (
				<ScreenDrawTextEditor
					key={editing.id}
					color={editing.color}
					fontSize={textFontPx(editing.fontSize)}
					value={state.editingTextContent}
					left={editorPosition.left}
					top={editorPosition.top}
					onChange={(value) => session.edit((draw) => draw.setEditingTextContent(value))}
					onCommit={() => session.edit((draw) => draw.commitEditingText())}
					onCancel={() => session.edit((draw) => draw.cancelEditingText())}
				/>
			)}
			{state.isActive && <ScreenDrawToolbar session={session} onClose={onClose} />}
		</div>
	);
};
