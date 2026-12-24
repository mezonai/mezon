import { mezonMarkOnDark } from '@mezon/assets';
import { WINDOW_EVENTS } from '@mezon/transport';
import { IS_ANDROID, IS_IOS } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const MOBILE_APP_SCHEME = 'mezon.ai';
const ANDROID_APP_PACKAGE = 'com.mezon.mobile';

export const MOBILE_LAUNCH_TIMEOUT_MS = 2500;

export const MOBILE_DOWNLOAD_URLS = {
	ios: 'https://apps.apple.com/vn/app/mezon/id6502750046',
	android: `https://play.google.com/store/apps/details?id=${ANDROID_APP_PACKAGE}`
} as const;

export type MobileAppPlatform = 'ios' | 'android';

export type MobileAppLaunchState = 'idle' | 'opening' | 'notInstalled';

const currentMobilePlatform = (): MobileAppPlatform | null => {
	if (IS_IOS) return 'ios';
	if (IS_ANDROID) return 'android';
	return null;
};

export const getMobileDownloadUrl = (platform: MobileAppPlatform | null = currentMobilePlatform()): string =>
	platform === 'ios' ? MOBILE_DOWNLOAD_URLS.ios : MOBILE_DOWNLOAD_URLS.android;

export const buildMobileAppLink = (path: string, platform: MobileAppPlatform): string => {
	const normalizedPath = path.replace(/^\/+/, '');
	if (platform === 'android') {
		return `intent://${normalizedPath}#Intent;scheme=${MOBILE_APP_SCHEME};package=${ANDROID_APP_PACKAGE};end`;
	}
	return `${MOBILE_APP_SCHEME}://${normalizedPath}`;
};

export const meetingMobileAppLinkFor = (code: string | undefined): string | null => {
	const platform = currentMobilePlatform();
	if (!code || !platform) {
		return null;
	}
	return buildMobileAppLink(`meeting/${encodeURIComponent(code)}`, platform);
};

export const useMobileAppLaunch = (link: string | null) => {
	const [launchState, setLaunchState] = useState<MobileAppLaunchState>('idle');
	const cleanupLaunchProbeRef = useRef<(() => void) | null>(null);

	const cancelLaunchProbe = useCallback(() => {
		cleanupLaunchProbeRef.current?.();
		cleanupLaunchProbeRef.current = null;
	}, []);

	useEffect(() => cancelLaunchProbe, [cancelLaunchProbe]);

	const launch = useCallback(() => {
		if (!link) return;
		cancelLaunchProbe();
		setLaunchState('opening');

		const cleanup = () => {
			clearTimeout(timer);
			window.removeEventListener(WINDOW_EVENTS.pageHide, handleAppLaunched);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
			cleanupLaunchProbeRef.current = null;
		};

		const handleAppLaunched = () => {
			cleanup();
			setLaunchState('idle');
		};

		const handleVisibilityChange = () => {
			if (document.visibilityState === 'hidden') {
				handleAppLaunched();
			}
		};

		const timer = setTimeout(() => {
			cleanup();
			setLaunchState(document.visibilityState === 'hidden' ? 'idle' : 'notInstalled');
		}, MOBILE_LAUNCH_TIMEOUT_MS);

		cleanupLaunchProbeRef.current = cleanup;
		window.addEventListener(WINDOW_EVENTS.pageHide, handleAppLaunched);
		document.addEventListener('visibilitychange', handleVisibilityChange);

		window.location.href = link;
	}, [cancelLaunchProbe, link]);

	return { launchState, launch };
};

export const OpenInMobileAppModal = ({ link }: { link: string }) => {
	const { t } = useTranslation('common');
	const { launchState, launch: handleOpenInApp } = useMobileAppLaunch(link);
	const downloadUrl = getMobileDownloadUrl();

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="open-mobile-app-title"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 bg-modal-overlay p-4"
		>
			<div className="mz-glass-modal bg-theme-setting-primary border border-theme-primary text-theme-primary rounded-2xl p-6 w-full max-w-[440px] flex flex-col items-center shadow-2xl">
				<div className="flex items-center justify-center mb-4 w-12 h-12 rounded-md bg-gray-700">
					<img src={mezonMarkOnDark} alt="Mezon" className="w-7 h-7" />
				</div>
				<h2 id="open-mobile-app-title" className="text-center text-base font-medium mb-2 text-theme-primary-active">
					{t('openInMobileApp.title')}
				</h2>
				<p className="text-center text-sm mb-4 text-theme-primary">{t('openInMobileApp.description')}</p>
				{launchState === 'notInstalled' && (
					<div
						role="status"
						className="w-full mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-center text-sm text-theme-primary-active"
					>
						{t('openInMobileApp.notInstalled')}
					</div>
				)}
				{launchState === 'notInstalled' ? (
					<a
						href={downloadUrl}
						className="text-white text-center w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover"
					>
						{t('openInMobileApp.download')}
					</a>
				) : (
					<button
						disabled={launchState === 'opening'}
						onClick={handleOpenInApp}
						className="text-white w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover disabled:cursor-wait disabled:opacity-60"
					>
						{launchState === 'opening' ? t('openInMobileApp.opening') : t('openInMobileApp.open')}
					</button>
				)}
				{launchState === 'notInstalled' ? (
					<button
						type="button"
						onClick={handleOpenInApp}
						className="mt-3 py-2 text-sm text-theme-primary hover:text-theme-primary-active underline"
					>
						{t('openInMobileApp.open')}
					</button>
				) : (
					<p className="mt-4 text-sm text-theme-primary text-center">
						{t('openInMobileApp.dontHaveApp')}{' '}
						<a href={downloadUrl} className="text-theme-primary-active font-medium hover:underline">
							{t('openInMobileApp.download')}
						</a>
					</p>
				)}
			</div>
		</div>
	);
};
