import { formatAudioTime } from '@mezon/utils';
import type { RefObject } from 'react';
import React, { useRef } from 'react';
import { beginAudioDrag } from '../../AudioPlayer/audioPlayer';
import { drawAudioLine, formatAudioProgress, setAudioText, useAudioProgress } from '../../AudioPlayer/useAudioProgress';

type AudioSeekLineProps = {
	active: boolean;
	duration?: number;
	label: string;
	onSeek: (seconds: number, relative?: boolean) => void;
	timeRef?: RefObject<HTMLElement>;
	showTimeAtPointer?: boolean;
	className?: string;
	trackClassName?: string;
	fillClassName?: string;
	knobClassName?: string;
	focusClassName?: string;
};

const THUMB_PX = 16;
const THUMB_CLASS =
	'appearance-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:border-0';

export const AudioSeekLine: React.FC<AudioSeekLineProps> = ({
	active,
	duration,
	label,
	onSeek,
	timeRef,
	showTimeAtPointer = false,
	className = 'relative flex items-center h-4 w-full',
	trackClassName = 'h-1 rounded-[3px] bg-[var(--border-primary)]',
	fillClassName = 'bg-[var(--button-theme-primary,#5265ec)]',
	knobClassName = 'bg-[var(--button-theme-primary,#5265ec)] shadow-[0_1px_3px_rgba(0,0,0,0.35)]',
	focusClassName = 'peer-focus-visible:outline-[var(--button-theme-primary,#5265ec)]'
}) => {
	const fill = useRef<HTMLSpanElement>(null);
	const knob = useRef<HTMLSpanElement>(null);
	const range = useRef<HTMLInputElement>(null);
	const pointerTime = useRef<HTMLSpanElement>(null);
	const refs = useRef({ fill, knob, range, time: timeRef }).current;
	useAudioProgress(active, refs, duration);

	const preview = (input: HTMLInputElement) => {
		const max = Number(input.max) || 0;
		const value = Number(input.value);
		drawAudioLine(refs, max ? value / max : 0);
		const text = formatAudioProgress(value, max);
		setAudioText(timeRef?.current, text);
		input.setAttribute('aria-valuetext', text);
	};

	const showPointerTime = (event: React.PointerEvent<HTMLInputElement>) => {
		const label = pointerTime.current;
		if (!label) return;
		const { left, width } = event.currentTarget.getBoundingClientRect();
		const max = Number(event.currentTarget.max) || 0;
		const x = Math.min(Math.max(event.clientX - left, 0), width);
		const ratio = Math.min(Math.max((x - THUMB_PX / 2) / (width - THUMB_PX), 0), 1);
		label.style.left = `${x}px`;
		setAudioText(label, max ? formatAudioTime(ratio * max) : '');
	};

	const endDrag = (event: React.PointerEvent<HTMLInputElement>) => {
		const input = event.currentTarget;
		if (!input.dataset.dragging) return;
		delete input.dataset.dragging;
		onSeek(Number(input.value));
	};

	return (
		<div className={className}>
			<input
				ref={range}
				type="range"
				min={0}
				step="any"
				defaultValue={0}
				aria-label={label}
				onPointerDown={(event) => {
					if (event.button !== 0 || event.ctrlKey || !Number(event.currentTarget.max)) return;
					event.currentTarget.dataset.dragging = '1';
					beginAudioDrag();
				}}
				onPointerMove={showTimeAtPointer ? showPointerTime : undefined}
				onPointerUp={endDrag}
				onPointerCancel={endDrag}
				onLostPointerCapture={endDrag}
				onInput={(event) => {
					if (event.currentTarget.dataset.dragging) preview(event.currentTarget);
					else onSeek(Number(event.currentTarget.value));
				}}
				onKeyDown={(event) => {
					if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
					event.preventDefault();
					onSeek(event.key === 'ArrowLeft' ? -5 : 5, true);
				}}
				className={`peer absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer ${showTimeAtPointer ? THUMB_CLASS : ''}`}
			/>
			<span
				className={`relative block w-full outline-offset-4 peer-focus-visible:outline peer-focus-visible:outline-2 ${focusClassName} ${trackClassName}`}
			>
				<span ref={fill} className={`absolute inset-0 origin-left rounded-[3px] ${fillClassName}`} style={{ transform: 'scaleX(0)' }} />
				<span ref={knob} className="absolute inset-0 pointer-events-none" style={{ transform: 'translateX(0%)' }}>
					<span className={`absolute left-0 top-1/2 -ml-1.5 -mt-1.5 w-3 h-3 rounded-full ${knobClassName}`} />
				</span>
			</span>
			{showTimeAtPointer && (
				<span
					ref={pointerTime}
					aria-hidden
					className="pointer-events-none absolute bottom-full z-20 mb-0.5 hidden -translate-x-1/2 rounded-md bg-black/80 px-1.5 text-xs leading-5 tabular-nums text-white empty:hidden [@media(hover:hover)]:peer-hover:block"
				/>
			)}
		</div>
	);
};
