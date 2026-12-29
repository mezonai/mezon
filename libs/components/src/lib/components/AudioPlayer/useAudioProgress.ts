import { formatAudioTime } from '@mezon/utils';
import type { RefObject } from 'react';
import { useEffect } from 'react';
import { getAudioElement, getAudioPosition } from './audioPlayer';

export type AudioProgressRefs = {
	fill?: RefObject<HTMLElement>;
	knob?: RefObject<HTMLElement>;
	time?: RefObject<HTMLElement>;
	range?: RefObject<HTMLInputElement>;
};

const REDRAW_EVENTS = ['timeupdate', 'seeked', 'durationchange', 'loadedmetadata', 'pause', 'playing'] as const;

export const formatAudioProgress = (seconds: number, duration: number) =>
	duration ? `${formatAudioTime(seconds)} / ${formatAudioTime(duration)}` : formatAudioTime(seconds);

export const setAudioText = (element: HTMLElement | null | undefined, text: string) => {
	if (!element) return;
	const node = element.firstChild;
	if (node && node.nodeType === Node.TEXT_NODE && !node.nextSibling) node.nodeValue = text;
	else element.textContent = text;
};

export const drawAudioLine = (refs: AudioProgressRefs, ratio: number) => {
	if (refs.fill?.current) refs.fill.current.style.transform = `scaleX(${ratio})`;
	if (refs.knob?.current) refs.knob.current.style.transform = `translateX(${ratio * 100}%)`;
};

export function useAudioProgress(active: boolean, refs: AudioProgressRefs, knownDuration?: number) {
	const { fill, knob, time, range } = refs;

	useEffect(() => {
		if (!active) return;
		const element = getAudioElement();
		let shownSecond = -1;
		let shownDuration = -1;

		const draw = () => {
			if (document.hidden || range?.current?.dataset.dragging) return;
			const duration = Number.isFinite(element.duration) && element.duration > 0 ? element.duration : knownDuration || 0;
			const position = Math.min(getAudioPosition(), duration || Infinity);
			drawAudioLine({ fill, knob }, duration ? position / duration : 0);
			const second = Math.floor(position);
			const roundedDuration = Math.round(duration);
			if (second === shownSecond && roundedDuration === shownDuration) return;
			const durationChanged = roundedDuration !== shownDuration;
			shownSecond = second;
			shownDuration = roundedDuration;
			const text = formatAudioProgress(second, roundedDuration);
			setAudioText(time?.current, text);
			if (range?.current) {
				if (durationChanged) range.current.max = String(roundedDuration || 0);
				range.current.value = String(second);
				range.current.setAttribute('aria-valuetext', text);
			}
		};

		draw();
		REDRAW_EVENTS.forEach((type) => element.addEventListener(type, draw));
		document.addEventListener('visibilitychange', draw);
		return () => {
			REDRAW_EVENTS.forEach((type) => element.removeEventListener(type, draw));
			document.removeEventListener('visibilitychange', draw);
		};
	}, [active, fill, knob, time, range, knownDuration]);
}
