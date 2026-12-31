import type { RefObject } from 'react';
import { useLayoutEffect } from 'react';

const EDGE_GAP = 8;

export const useStayInRoom = (ref: RefObject<HTMLElement>) => {
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		element.style.transform = '';
		const room = element.closest('.mz-sfu-room-root')?.getBoundingClientRect();
		if (!room || !element.offsetWidth || getComputedStyle(element).position !== 'absolute') return;
		element.style.maxWidth = `${room.width - 2 * EDGE_GAP}px`;
		const { left, right } = element.getBoundingClientRect();
		const missingLeft = Math.max(0, room.left + EDGE_GAP - left);
		const missingRight = Math.max(0, right + EDGE_GAP - room.right);
		element.style.setProperty('--mz-room-shift', `${missingLeft || -missingRight}px`);
		element.style.transform = 'translateX(var(--mz-room-shift))';
	});
};
