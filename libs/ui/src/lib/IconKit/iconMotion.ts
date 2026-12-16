export const ICON_MOTION_KEY = 'mezon-icon-motion';

export const getIconMotion = (store?: Pick<Storage, 'getItem'>): boolean => {
	try {
		return (store ?? localStorage).getItem(ICON_MOTION_KEY) !== 'false';
	} catch {
		return true;
	}
};

export const applyIconMotion = (on = getIconMotion(), root: Element = document.documentElement): void => {
	root.classList.toggle('mz-motion-off', !on);
};

export const setIconMotion = (on: boolean, store?: Pick<Storage, 'setItem'>, root?: Element): void => {
	try {
		(store ?? localStorage).setItem(ICON_MOTION_KEY, String(on));
	} catch {
		void 0;
	}
	applyIconMotion(on, root);
};
