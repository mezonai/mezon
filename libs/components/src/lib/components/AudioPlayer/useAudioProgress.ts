import { formatAudioTime } from '@mezon/utils';
import type { RefObject } from 'react';
import { useEffect } from 'react';
import { getAudioElement } from './audioPlayer';

export type AudioProgressRefs = {
	fill?: RefObject<HTMLElement>;
	knob?: RefObject<HTMLElement>;
	time?: RefObject<HTMLElement>;
	range?: RefObject<HTMLInputElement>;
};

const REDRAW_EVENTS = ['timeupdate', 'seeked', 'durationchange', 'loadedmetadata', 'pause'] as const;

export function useAudioProgress(active: boolean, refs: AudioProgressRefs, knownDuration?: number) {
	const { fill, knob, time, range } = refs;

	useEffect(() => {
		if (!active) return;
		const element = getAudioElement();
		let frame = 0;
		let shownSecond = -1;
		let shownDuration = -1;

		const draw = () => {
			const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : knownDuration || 0;
			const position = Math.min(element.currentTime, duration || element.currentTime);
			const ratio = duration ? position / duration : 0;
			if (fill?.current) fill.current.style.transform = `scaleX(${ratio})`;
			if (knob?.current) knob.current.style.transform = `translateX(${ratio * 100}%)`;
			if (range?.current) {
				range.current.max = String(duration || 0);
				if (!range.current.dataset.dragging) range.current.value = String(position);
			}
			const second = Math.floor(position);
			const roundedDuration = Math.round(duration);
			if (time?.current && (second !== shownSecond || roundedDuration !== shownDuration)) {
				shownSecond = second;
				shownDuration = roundedDuration;
				time.current.textContent = duration ? `${formatAudioTime(second)} / ${formatAudioTime(roundedDuration)}` : formatAudioTime(second);
			}
		};

		const loop = () => {
			draw();
			frame = !element.paused && !document.hidden ? requestAnimationFrame(loop) : 0;
		};
		const kick = () => {
			if (!frame) loop();
		};

		draw();
		kick();
		REDRAW_EVENTS.forEach((type) => element.addEventListener(type, draw));
		element.addEventListener('playing', kick);
		document.addEventListener('visibilitychange', kick);
		return () => {
			cancelAnimationFrame(frame);
			REDRAW_EVENTS.forEach((type) => element.removeEventListener(type, draw));
			element.removeEventListener('playing', kick);
			document.removeEventListener('visibilitychange', kick);
		};
	}, [active, fill, knob, time, range, knownDuration]);
}
