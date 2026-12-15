import { useEffect, useRef } from 'react';

interface ModalProps {
	onClose: () => void;
	children: React.ReactNode;
	className?: string;
	closeOnOverlayClick?: boolean;
}

const FOCUSABLE_SELECTOR =
	'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const openModalStack: HTMLDivElement[] = [];

function isElementVisibleForTab(el: HTMLElement): boolean {
	if (el.hasAttribute('disabled') || el.hidden) return false;
	if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
	if (typeof getComputedStyle === 'function') {
		const style = getComputedStyle(el);
		if (style.display === 'none' || style.visibility === 'hidden') return false;
	}
	return true;
}

function getFocusableElements(container: HTMLDivElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementVisibleForTab);
}

const Modal = ({ onClose, className, children, closeOnOverlayClick = true }: ModalProps) => {
	const modalRef = useRef<HTMLDivElement>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		const element = modalRef.current;
		if (!element) return;
		const previousActive = document.activeElement as HTMLElement | null;

		openModalStack.push(element);
		if (document.activeElement !== element && !element.contains(document.activeElement)) {
			element.focus();
		}

		const handleKeyDown = (event: KeyboardEvent) => {
			if (openModalStack[openModalStack.length - 1] !== element) {
				return;
			}

			if (event.key === 'Tab') {
				const focusables = getFocusableElements(element);
				if (focusables.length === 0) {
					event.preventDefault();
					element.focus();
					return;
				}
				const first = focusables[0];
				const last = focusables[focusables.length - 1];
				const active = document.activeElement as HTMLElement | null;

				if (!active || !element.contains(active)) {
					event.preventDefault();
					(event.shiftKey ? last : first).focus();
					return;
				}
				if (event.shiftKey) {
					if (active === element || active === first) {
						event.preventDefault();
						last.focus();
					}
					return;
				}
				if (active === last) {
					event.preventDefault();
					first.focus();
				}
				return;
			}

			if ((event.key === 'Escape' || event.key === 'Esc') && !event.defaultPrevented) {
				const active = document.activeElement;
				const activeIsOutside = !active || active === document.body || active === document.documentElement;
				if (activeIsOutside || element.contains(active)) {
					event.preventDefault();
					event.stopPropagation();
					onCloseRef.current();
				}
			}
		};

		const handleDocumentFallbackKeyDown = (event: KeyboardEvent) => {
			if (openModalStack[openModalStack.length - 1] !== element) {
				return;
			}
			const active = document.activeElement;
			const activeIsOutside = !active || active === document.body || active === document.documentElement;
			const targetIsOutside = !event.target || event.target === document.body || event.target === document.documentElement;
			if (!activeIsOutside || !targetIsOutside) {
				return;
			}
			handleKeyDown(event);
			if (event.defaultPrevented && typeof event.stopImmediatePropagation === 'function') {
				event.stopImmediatePropagation();
			}
		};

		element.addEventListener('keydown', handleKeyDown);
		document.addEventListener('keydown', handleDocumentFallbackKeyDown, true);
		return () => {
			element.removeEventListener('keydown', handleKeyDown);
			document.removeEventListener('keydown', handleDocumentFallbackKeyDown, true);
			const idx = openModalStack.lastIndexOf(element);
			if (idx !== -1) {
				openModalStack.splice(idx, 1);
			}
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
	}, []);

	const handleOverlayMouseDown = () => {
		if (closeOnOverlayClick) onClose();
	};

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			role="dialog"
			aria-modal="true"
			className={`mz-modal-root flex items-center justify-center fixed top-0 bottom-0 left-0 right-0 z-[100] bg-modal-overlay base-theme-color text-theme-primary p-4 md:p-0 overflow-y-auto outline-none ${className ?? ''}`}
			onMouseDown={handleOverlayMouseDown}
		>
			<div onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} className="contents w-full max-w-full">
				{children}
			</div>
		</div>
	);
};
export default Modal;
