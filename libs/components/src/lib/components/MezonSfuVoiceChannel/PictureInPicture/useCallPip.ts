import { selectVoiceCallPipAutoOpen } from '@mezon/store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { isDocumentPipSupported, onAutoPictureInPicture, openDocumentPip } from './documentPip';
import { CallSight, PIP_RETURN_WINDOW_MS, dismissalInApp, dismissalOnWindowClosed, type PipDismissal, type PipOpenedBy } from './pipSession';

interface UseCallPipOptions {
	connected: boolean;
	failed: boolean;
	sharing: boolean;
	sharesFullDisplay: boolean;
	callInView: boolean;
}

const isDocumentVisible = () => document.visibilityState === 'visible';

export const useCallPip = ({ connected, failed, sharing, sharesFullDisplay, callInView }: UseCallPipOptions) => {
	const supported = isDocumentPipSupported();
	const autoOpen = useSelector(selectVoiceCallPipAutoOpen) === 'always';
	const [pipWindow, setPipWindow] = useState<Window | null>(null);
	const [dismissal, setDismissal] = useState<PipDismissal | null>(null);
	const [presence, setPresence] = useState(() => ({ visible: isDocumentVisible(), returns: 0 }));
	const pipWindowRef = useRef<Window | null>(null);
	const openedByRef = useRef<PipOpenedBy>('user');
	const openingRef = useRef(false);
	const mountedRef = useRef(false);
	const sharingRef = useRef(sharing);
	sharingRef.current = sharing;
	const closedAtRef = useRef(-Infinity);
	const returnsRef = useRef({ count: 0, at: -Infinity });
	const handledReturnsRef = useRef(0);
	const [sight] = useState(() => new CallSight());

	const removeWindow = useCallback(() => {
		const current = pipWindowRef.current;
		if (!current) return;
		pipWindowRef.current = null;
		setPipWindow(null);
		current.close();
	}, []);

	const close = useCallback(() => {
		setDismissal(dismissalOnWindowClosed(sharingRef.current, false));
		removeWindow();
	}, [removeWindow]);

	const open = useCallback(async (openedBy: PipOpenedBy) => {
		if (openingRef.current || pipWindowRef.current) return false;
		openingRef.current = true;
		try {
			const opened = await openDocumentPip();
			if (!mountedRef.current) {
				opened.close();
				return false;
			}
			opened.addEventListener(
				'pagehide',
				() => {
					if (pipWindowRef.current !== opened) return;
					pipWindowRef.current = null;
					closedAtRef.current = performance.now();
					const returnedJustNow = performance.now() - returnsRef.current.at < PIP_RETURN_WINDOW_MS;
					setDismissal(dismissalOnWindowClosed(sharingRef.current, returnedJustNow));
					setPipWindow(null);
				},
				{ once: true }
			);
			pipWindowRef.current = opened;
			openedByRef.current = openedBy;
			setDismissal(null);
			setPipWindow(opened);
			return true;
		} finally {
			openingRef.current = false;
		}
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			removeWindow();
		};
	}, [removeWindow]);

	useEffect(() => {
		let wasVisible = isDocumentVisible();
		const onVisibilityChange = () => {
			const visible = isDocumentVisible();
			if (visible && !wasVisible) {
				const now = performance.now();
				returnsRef.current = { count: returnsRef.current.count + 1, at: now };
				// "Back to tab" in the window frame closes the PiP and shows this tab together: that is a return, not a dismissal.
				if (now - closedAtRef.current < PIP_RETURN_WINDOW_MS) setDismissal(null);
			}
			wasVisible = visible;
			setPresence({ visible, returns: returnsRef.current.count });
		};
		document.addEventListener('visibilitychange', onVisibilityChange);
		return () => document.removeEventListener('visibilitychange', onVisibilityChange);
	}, []);

	useEffect(() => {
		setDismissal(null);
	}, [autoOpen]);

	useEffect(() => {
		if (presence.visible) setDismissal((current) => dismissalInApp(current, sharing));
	}, [dismissal, presence, sharing]);

	useEffect(() => {
		if (!presence.visible) return;
		const returned = presence.returns !== handledReturnsRef.current;
		handledReturnsRef.current = presence.returns;
		if (sight.regains(returned, callInView) && openedByRef.current === 'auto') removeWindow();
	}, [callInView, presence, removeWindow, sight]);

	useEffect(() => {
		if (failed) removeWindow();
	}, [failed, pipWindow, removeWindow]);

	const canAutoOpen = supported && autoOpen && connected && !pipWindow && !dismissal;

	useEffect(() => {
		if (!canAutoOpen || sharesFullDisplay) return;
		return onAutoPictureInPicture(() => {
			const returnsBefore = returnsRef.current.count;
			open('auto')
				.then((opened) => {
					if (opened && returnsRef.current.count !== returnsBefore && callInView) removeWindow();
				})
				.catch((cause) => console.warn('Automatic picture-in-picture was refused:', cause));
		});
	}, [callInView, canAutoOpen, open, removeWindow, sharesFullDisplay]);

	const onShareStarted = useCallback(
		(fullDisplay: boolean) => {
			// The browser only allows this while the click that started the share is still recent; leaving the tab opens it otherwise.
			if (!canAutoOpen || fullDisplay || navigator.userActivation?.isActive === false) return;
			open('auto').catch((cause) => console.warn('Automatic picture-in-picture was refused:', cause));
		},
		[canAutoOpen, open]
	);

	return { supported, pipWindow, open, close, onShareStarted };
};
