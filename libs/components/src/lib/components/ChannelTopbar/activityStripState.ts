import { useCallback, useEffect, useState } from 'react';

export const ACTIVITY_STRIP_STORAGE_KEY = 'mezon:activity-strip-collapsed:v1';
const ACTIVITY_STRIP_EVENT = 'mz-activity-strip-change';

export function getActivityStripCollapsed(): boolean {
	if (typeof localStorage === 'undefined') return false;
	try {
		return localStorage.getItem(ACTIVITY_STRIP_STORAGE_KEY) === '1';
	} catch {
		return false;
	}
}

export function setActivityStripCollapsed(collapsed: boolean): void {
	if (typeof localStorage !== 'undefined') {
		try {
			localStorage.setItem(ACTIVITY_STRIP_STORAGE_KEY, collapsed ? '1' : '0');
		} catch {
			return;
		}
	}
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new Event(ACTIVITY_STRIP_EVENT));
	}
}

export function useActivityStripCollapsed(): [boolean, () => void] {
	const [collapsed, setCollapsed] = useState<boolean>(() => getActivityStripCollapsed());

	useEffect(() => {
		const sync = () => {
			setCollapsed(getActivityStripCollapsed());
		};
		window.addEventListener(ACTIVITY_STRIP_EVENT, sync);
		window.addEventListener('storage', sync);
		return () => {
			window.removeEventListener(ACTIVITY_STRIP_EVENT, sync);
			window.removeEventListener('storage', sync);
		};
	}, []);

	const toggle = useCallback(() => {
		const next = !getActivityStripCollapsed();
		setActivityStripCollapsed(next);
		setCollapsed(next);
	}, []);

	return [collapsed, toggle];
}
