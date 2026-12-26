import { readPipSize, savePipSize, type PipSize } from './pipWindowSize';

interface DocumentPictureInPicture extends EventTarget {
	readonly window: Window | null;
	requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
}

// Chrome reuses the last position and size of this tab only while the requested size stays the same.
let requestedSize: PipSize | undefined;

const STYLE_SELECTOR = 'style, link[rel="stylesheet"]';

const getDocumentPip = () =>
	typeof window === 'undefined' ? undefined : (window as Window & { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture;

export const isDocumentPipSupported = () => Boolean(getDocumentPip());

export const isDocumentPipOpen = () => Boolean(getDocumentPip()?.window);

const copyAppearance = (pipWindow: Window) => {
	const target = pipWindow.document;
	target.documentElement.className = document.documentElement.className;
	target.documentElement.lang = document.documentElement.lang;
	const copyStyle = (node: Node) => {
		if (!(node instanceof HTMLElement) || !node.matches(STYLE_SELECTOR)) return;
		const copy = target.importNode(node, true);
		if (node instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = node.href;
		target.head.append(copy);
	};
	document.head.querySelectorAll(STYLE_SELECTOR).forEach(copyStyle);
	// Themes and lazy chunks add stylesheets while the window is open.
	const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(copyStyle)));
	observer.observe(document.head, { childList: true });
	pipWindow.addEventListener('pagehide', () => observer.disconnect(), { once: true });
	target.title = document.title;
	target.body.style.margin = '0';
};

export const openDocumentPip = async () => {
	const documentPip = getDocumentPip();
	if (!documentPip) throw new Error('Document Picture-in-Picture is not supported');
	requestedSize ??= readPipSize();
	const pipWindow = await documentPip.requestWindow(requestedSize);
	pipWindow.addEventListener('pagehide', () => savePipSize({ width: pipWindow.innerWidth, height: pipWindow.innerHeight }), { once: true });
	copyAppearance(pipWindow);
	return pipWindow;
};

/** The browser calls the handler when the user leaves the tab during a call; it is the only way to open PiP without a click. */
export const onAutoPictureInPicture = (handler: () => void) => {
	const mediaSession = typeof navigator === 'undefined' ? undefined : navigator.mediaSession;
	if (!mediaSession) return undefined;
	const action = 'enterpictureinpicture' as MediaSessionAction;
	try {
		mediaSession.setActionHandler(action, handler);
	} catch {
		return undefined;
	}
	return () => mediaSession.setActionHandler(action, null);
};
