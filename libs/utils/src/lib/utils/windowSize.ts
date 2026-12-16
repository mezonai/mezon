import { WINDOW_EVENTS } from '@mezon/transport';
import { throttle } from './schedulers';
import { IS_IOS } from './windowEnvironment';

type IDimensions = {
	width: number;
	height: number;
};

const WINDOW_ORIENTATION_CHANGE_THROTTLE_MS = 100;
const WINDOW_RESIZE_THROTTLE_MS = 250;

let initialHeight = window.innerHeight;
let currentWindowSize = updateSizes();

const handleResize = throttle(
	() => {
		currentWindowSize = updateSizes();
	},
	WINDOW_RESIZE_THROTTLE_MS,
	true
);

const handleOrientationChange = throttle(
	() => {
		initialHeight = window.innerHeight;
		handleResize();
	},
	WINDOW_ORIENTATION_CHANGE_THROTTLE_MS,
	false
);

window.addEventListener(WINDOW_EVENTS.orientationChange, handleOrientationChange);
if (IS_IOS) {
	window.visualViewport!.addEventListener('resize', handleResize);
} else {
	window.addEventListener(WINDOW_EVENTS.resize, handleResize);
}

export function updateSizes(): IDimensions {
	let height: number;
	if (IS_IOS) {
		height = window.visualViewport!.height + window.visualViewport!.pageTop;
	} else {
		height = window.innerHeight;
	}

	// requestMutation(() => {
	// 	const vh = height * 0.01;
	// 	document.documentElement.style.setProperty('--vh', `${vh}px`);
	// });

	return {
		width: window.innerWidth,
		height: window.innerHeight
	};
}

export const windowSize = {
	get: () => currentWindowSize,
	getIsKeyboardVisible: () => initialHeight > currentWindowSize.height
};
