import type { RefObject } from 'react';
import React, { useRef } from 'react';
import { useAudioProgress } from '../../AudioPlayer/useAudioProgress';

type AudioSeekLineProps = {
	active: boolean;
	duration?: number;
	label: string;
	onSeek: (seconds: number, relative?: boolean) => void;
	timeRef?: RefObject<HTMLElement>;
	trackClassName?: string;
	fillClassName?: string;
	knobClassName?: string;
};

export const AudioSeekLine: React.FC<AudioSeekLineProps> = ({
	active,
	duration,
	label,
	onSeek,
	timeRef,
	trackClassName = 'bg-[var(--border-primary)]',
	fillClassName = 'bg-[var(--button-theme-primary,#5265ec)]',
	knobClassName = 'bg-[var(--button-theme-primary,#5265ec)] shadow-[0_1px_3px_rgba(0,0,0,0.35)]'
}) => {
	const fill = useRef<HTMLSpanElement>(null);
	const knob = useRef<HTMLSpanElement>(null);
	const range = useRef<HTMLInputElement>(null);
	const refs = useRef({ fill, knob, range, time: timeRef }).current;
	useAudioProgress(active, refs, duration);

	const endDrag = (event: React.PointerEvent<HTMLInputElement>) => {
		delete event.currentTarget.dataset.dragging;
	};

	return (
		<div className="relative flex items-center h-4 w-full">
			<span className={`relative block w-full h-1 rounded-[3px] ${trackClassName}`}>
				<span ref={fill} className={`absolute inset-0 origin-left rounded-[3px] ${fillClassName}`} style={{ transform: 'scaleX(0)' }} />
				<span ref={knob} className="absolute inset-0 pointer-events-none" style={{ transform: 'translateX(0%)' }}>
					<span className={`absolute left-0 top-1/2 -ml-1.5 -mt-1.5 w-3 h-3 rounded-full ${knobClassName}`} />
				</span>
			</span>
			<input
				ref={range}
				type="range"
				min={0}
				step="any"
				defaultValue={0}
				aria-label={label}
				onPointerDown={(event) => {
					event.currentTarget.dataset.dragging = '1';
				}}
				onPointerUp={endDrag}
				onPointerCancel={endDrag}
				onInput={(event) => onSeek(Number(event.currentTarget.value))}
				onKeyDown={(event) => {
					if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
					event.preventDefault();
					onSeek(event.key === 'ArrowLeft' ? -5 : 5, true);
				}}
				className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
			/>
		</div>
	);
};
