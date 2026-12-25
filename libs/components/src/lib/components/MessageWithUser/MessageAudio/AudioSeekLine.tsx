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
	trackClassName?: string;
	fillClassName?: string;
	knobClassName?: string;
	focusClassName?: string;
};

export const AudioSeekLine: React.FC<AudioSeekLineProps> = ({
	active,
	duration,
	label,
	onSeek,
	timeRef,
	trackClassName = 'bg-[var(--border-primary)]',
	fillClassName = 'bg-[var(--button-theme-primary,#5265ec)]',
	knobClassName = 'bg-[var(--button-theme-primary,#5265ec)] shadow-[0_1px_3px_rgba(0,0,0,0.35)]',
	focusClassName = 'peer-focus-visible:outline-[var(--button-theme-primary,#5265ec)]'
}) => {
	const fill = useRef<HTMLSpanElement>(null);
	const knob = useRef<HTMLSpanElement>(null);
	const range = useRef<HTMLInputElement>(null);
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

	const endDrag = (event: React.PointerEvent<HTMLInputElement>) => {
		const input = event.currentTarget;
		if (!input.dataset.dragging) return;
		delete input.dataset.dragging;
		onSeek(Number(input.value));
	};

	return (
		<div className="relative flex items-center h-4 w-full">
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
				className="peer absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
			/>
			<span
				className={`relative block w-full h-1 rounded-[3px] outline-offset-4 peer-focus-visible:outline peer-focus-visible:outline-2 ${focusClassName} ${trackClassName}`}
			>
				<span ref={fill} className={`absolute inset-0 origin-left rounded-[3px] ${fillClassName}`} style={{ transform: 'scaleX(0)' }} />
				<span ref={knob} className="absolute inset-0 pointer-events-none" style={{ transform: 'translateX(0%)' }}>
					<span className={`absolute left-0 top-1/2 -ml-1.5 -mt-1.5 w-3 h-3 rounded-full ${knobClassName}`} />
				</span>
			</span>
		</div>
	);
};
