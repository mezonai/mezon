import { listPersonalRemindersStorageKeys, restoreLocalStorage } from '@mezon/store';
import { isOnline, isOnline$ } from '@mezon/transport';
import { Image } from '@mezon/ui';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouteError } from 'react-router-dom';

const ErrorRoutes = () => {
	const { t } = useTranslation('common');
	const error = useRouteError();
	const [isOffline, setIsOffline] = useState(!isOnline());
	const [retrying, setRetrying] = useState(false);
	const [toastMessage, setToastMessage] = useState('');
	console.error(error);

	useEffect(() => {
		const sub = isOnline$().subscribe((online) => setIsOffline(!online));
		return () => sub.unsubscribe();
	}, []);

	const navigateReload = useCallback(() => {
		restoreLocalStorage([
			'persist:auth',
			'mezon_session',
			'mezon_refresh_session',
			'persist:apps',
			'persist:audioPlayer',
			'persist:categories',
			'persist:clans',
			'hideNotificationContent',
			'current-theme',
			'remember_channel',
			'i18nextLng',
			'persist:wallet',
			'persist:settingsUser',
			'persist:emojiRecent',
			'mezon-icon-motion',
			'mezon:surface-material:v1',
			'side-panel-widths',
			...listPersonalRemindersStorageKeys()
		]);

		window.location.href = '/chat/direct/friends';
	}, []);

	const showToast = useCallback((message: string) => {
		setToastMessage(message);
		setTimeout(() => setToastMessage(''), 3000);
	}, []);

	const handleClick = useCallback(() => {
		if (!isOnline()) {
			setIsOffline(true);
			showToast(t('errorBoundary.stillOffline', 'No internet connection. Please check your network.'));
			return;
		}

		setRetrying(true);
		navigateReload();
	}, [navigateReload, showToast, t]);

	return (
		<div
			id="error-crash"
			style={{ backgroundImage: `url(/assets/images/bg-boundary.svg)` }}
			className="flex flex-col items-center justify-center min-h-screen bg-theme-primary text-theme-primary p-4 error-boundary"
		>
			<div className="mz-glass-modal max-w-md w-full text-center rounded-2xl border border-theme-primary bg-theme-setting-primary p-6 shadow-xl">
				<div className="flex justify-center">
					<Image src="/assets/images/error-boundary.svg" alt="" width={254} height={154} loading="eager" />
				</div>
				<h2 className="mt-6 text-2xl leading-[8px] mb-4 font-semibold text-center text-theme-primary-active leading-none">
					{isOffline ? t('errorBoundary.networkError', 'Network Error') : t('errorBoundary.title')}
				</h2>
				<p className="m-3.5 text-base leading-none text-theme-primary">
					{isOffline
						? t('errorBoundary.offlineMessage', 'Unable to connect. Please check your internet connection and try again.')
						: t('errorBoundary.crashMessage')}
				</p>
				{!isOffline && <p className="m-3.5 text-base leading-none text-theme-muted">{t('errorBoundary.trackedMessage')}</p>}
				<div className="mt-6">
					<button
						className="btn-primary btn-primary-hover disabled:bg-[#3b3d5c] disabled:cursor-not-allowed text-white font-medium w-[130px] h-[44px] px-4 rounded-lg text-sm cursor-pointer"
						onClick={handleClick}
						disabled={retrying}
					>
						{retrying ? t('errorBoundary.connecting', 'Connecting...') : t('errorBoundary.reload')}
					</button>
				</div>
			</div>
			{toastMessage && (
				<div className="fixed top-4 right-4 z-[9999] animate-[slideIn_0.3s_ease-out]">
					<div className="mz-glass-elevated bg-theme-setting-primary text-[var(--mz-danger,#f23f43)] border border-theme-primary rounded-xl px-4 py-3 shadow-lg text-sm font-medium">
						{toastMessage}
					</div>
				</div>
			)}
		</div>
	);
};

export default ErrorRoutes;
