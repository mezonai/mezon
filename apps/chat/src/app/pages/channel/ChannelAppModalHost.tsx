import { channelsActions, selectAppChannelFocus, selectCurrentClanId, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import { isCappChannelApp } from '@mezon/utils';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { ChannelApps } from './ChannelApp';

export const ChannelAppModalHost = memo(() => {
	const dispatch = useAppDispatch();
	const focusedApp = useSelector(selectAppChannelFocus);
	const currentClanId = useSelector(selectCurrentClanId);
	const isCappFocused = Boolean(focusedApp && isCappChannelApp(focusedApp));
	const [launchState, setLaunchState] = useState<{
		app: ApiChannelAppResponseExtend | undefined;
		key: number;
	}>(() => ({ app: focusedApp, key: 0 }));

	let launchKey = launchState.key;
	if (focusedApp !== launchState.app) {
		const wasCappOpen = Boolean(launchState.app && isCappChannelApp(launchState.app));
		launchKey = wasCappOpen && isCappFocused ? launchState.key + 1 : launchState.key;
		setLaunchState({ app: focusedApp, key: launchKey });
	}

	const modalContentRef = useRef<HTMLDivElement | null>(null);

	const closeModal = useCallback(() => {
		if (!focusedApp) return;
		dispatch(
			channelsActions.removeAppChannelsListShowOnPopUp({
				clanId: focusedApp.clan_id || currentClanId || '',
				channelId: focusedApp.channel_id || ''
			})
		);
	}, [currentClanId, dispatch, focusedApp]);

	useEffect(() => {
		if (!focusedApp || !isCappChannelApp(focusedApp)) return;
		const handleNavigate = () => {
			closeModal();
		};
		window.addEventListener('mezon:navigate', handleNavigate);
		return () => window.removeEventListener('mezon:navigate', handleNavigate);
	}, [closeModal, focusedApp]);

	useEffect(() => {
		if (!focusedApp || !isCappChannelApp(focusedApp)) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			if (event.defaultPrevented) return;
			if (modalContentRef.current?.querySelector('[data-capp-overlay-open="true"]')) {
				return;
			}
			const content = modalContentRef.current;
			const openModals = document.querySelectorAll('.mz-modal-root, [data-mz-portal-modal="true"]');
			for (let i = 0; i < openModals.length; i++) {
				const openModal = openModals[i];
				if (!content || (!openModal.contains(content) && !content.contains(openModal))) {
					return;
				}
			}
			closeModal();
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [closeModal, focusedApp]);

	if (!focusedApp || !isCappChannelApp(focusedApp)) {
		return null;
	}

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
			role="dialog"
			aria-modal="true"
			aria-label={focusedApp.app_name || 'Channel App'}
			onClick={closeModal}
		>
			<div
				ref={modalContentRef}
				className="relative flex h-[min(85vh,760px)] w-[min(92vw,980px)] flex-col overflow-hidden rounded-xl border border-theme-primary bg-theme-setting-primary shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="flex items-center justify-between border-b border-theme-primary px-4 py-2.5">
					<span className="truncate text-sm font-semibold text-theme-primary-active">{focusedApp.app_name || 'Channel App'}</span>
					<button
						type="button"
						aria-label="Close channel app"
						className="rounded-md p-1 text-theme-primary hover:bg-item-hover"
						onClick={closeModal}
					>
						<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
					</button>
				</div>
				<div className="min-h-0 flex-1 overflow-hidden">
					<ChannelApps key={launchKey} appChannel={focusedApp} />
				</div>
			</div>
		</div>
	);
});
