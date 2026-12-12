export const CLOSE_CLAN_SETTINGS_EVENT = 'mezon:close-clan-settings';

export const WINDOW_EVENTS = {
	beforeUnload: 'beforeunload',
	blur: 'blur',
	error: 'error',
	focus: 'focus',
	keyDown: 'keydown',
	keyUp: 'keyup',
	mezonNavigate: 'mezon:navigate',
	mezonReconnectWaveReset: 'mezon:reconnect-wave-reset',
	mezonSfuPushToTalk: 'mezon-sfu-push-to-talk',
	mezonSfuPushToTalkChanged: 'mezon-sfu-push-to-talk-changed',
	mezonSocketReconnect: 'mezon:socket-reconnect',
	mouseMove: 'mousemove',
	mouseUp: 'mouseup',
	offline: 'offline',
	online: 'online',
	openSearchModal: 'open-search-modal',
	orientationChange: 'orientationchange',
	pageHide: 'pagehide',
	pageShow: 'pageshow',
	pointerDown: 'pointerdown',
	resize: 'resize',
	scroll: 'scroll',
	storage: 'storage'
} as const;

export type WindowEventName = (typeof WINDOW_EVENTS)[keyof typeof WINDOW_EVENTS] | typeof CLOSE_CLAN_SETTINGS_EVENT;
