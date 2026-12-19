import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

export const useEscapeKeyClose = (ref: RefObject<HTMLElement> | undefined, onClose: () => void, isOpen?: boolean) => {
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		const element = ref?.current;
		if (!element) return;
		const previousActive = document.activeElement as HTMLElement | null;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape' || event.key === 'Esc') {
				if (document.activeElement === element || element.contains(document.activeElement)) {
					event.stopPropagation();
					onCloseRef.current();
				}
			}
		};

		if (document.activeElement !== element && !element.contains(document.activeElement)) {
			element.focus();
		}

		element.addEventListener('keydown', handleKeyDown);
		return () => {
			element.removeEventListener('keydown', handleKeyDown);
			const currentActive = document.activeElement;
			const focusStillInModal =
				!currentActive ||
				currentActive === document.body ||
				currentActive === document.documentElement ||
				currentActive === element ||
				element.contains(currentActive);
			if (
				focusStillInModal &&
				previousActive &&
				previousActive !== element &&
				previousActive !== document.body &&
				previousActive !== document.documentElement &&
				!element.contains(previousActive) &&
				previousActive.isConnected !== false &&
				typeof previousActive.focus === 'function'
			) {
				previousActive.focus();
			}
		};
	}, [ref, isOpen]);
};
