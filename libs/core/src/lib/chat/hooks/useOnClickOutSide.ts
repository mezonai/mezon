import type { RefObject } from 'react';
import { useEffect } from 'react';

type Event = MouseEvent | TouchEvent;

export const useOnClickOutside = <T extends HTMLElement = HTMLElement>(
	ref: RefObject<T> | undefined,
	handler: (event: Event) => void,
	rootElement?: RefObject<T>
) => {
	useEffect(() => {
		const el = ref?.current;
		const listener = (event: Event) => {
			const target = (event?.target as Node | null) ?? null;
			if (!el || (target && el.contains(target))) {
				return;
			}
			if (target && rootElement?.current?.contains(target)) {
				return;
			}
			const targetElement = target instanceof Element ? target : target?.parentElement;
			const targetPortalModal = targetElement?.closest('[data-mz-portal-modal="true"]');
			if (targetPortalModal && !targetPortalModal.contains(el)) {
				return;
			}

			handler(event);
		};

		if (el) {
			document.addEventListener('touchstart', listener);
			document.addEventListener('mousedown', listener);
		}

		return () => {
			document.removeEventListener('mousedown', listener);
			document.removeEventListener('touchstart', listener);
		};
	}, [ref, handler, rootElement]);
};
