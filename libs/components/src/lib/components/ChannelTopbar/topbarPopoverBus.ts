import { useEffect } from 'react';

type TopbarPopoverListener = (activeId: string) => void;

const listeners = new Set<TopbarPopoverListener>();

export function announceTopbarPopoverOpen(activeId: string): void {
	listeners.forEach((listener) => {
		listener(activeId);
	});
}

export function subscribeTopbarPopoverOpen(listener: TopbarPopoverListener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function useTopbarPopoverExclusive(id: string, active: boolean, onClose: () => void): void {
	useEffect(() => {
		if (!active) return;
		return subscribeTopbarPopoverOpen((activeId) => {
			if (activeId !== id) {
				onClose();
			}
		});
	}, [id, active, onClose]);
}
