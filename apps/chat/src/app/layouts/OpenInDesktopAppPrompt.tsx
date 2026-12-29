import { mezonMarkOnDark } from '@mezon/assets';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { IS_LINUX, IS_MAC_OS, IS_WINDOWS } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

const DESKTOP_APP_SCHEME = 'mezonapp://';

export const DESKTOP_LAUNCH_TIMEOUT_MS = 1500;

const DESKTOP_DOWNLOAD_URLS = {
	macos: 'https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12',
	windows: 'https://apps.microsoft.com/detail/9pf25lf1fj17',
	fallback: 'https://mezon.ai'
} as const;

export const getDesktopDownloadUrl = (): string => {
	if (IS_MAC_OS) return DESKTOP_DOWNLOAD_URLS.macos;
	if (IS_WINDOWS) return DESKTOP_DOWNLOAD_URLS.windows;
	return DESKTOP_DOWNLOAD_URLS.fallback;
};

const INVITE_PATH = /^\/invite\/[\w-]+$/;
const MEETING_PATH = /^\/meeting\/[\w.%~+-]+$/;

const SIGN_IN_PATH = '/mezon';

const desktopAppLinkFor = (pathname: string): string | null => {
	const path = pathname.replace(/\/+$/, '');
	if (!INVITE_PATH.test(path)) {
		return null;
	}
	return `${DESKTOP_APP_SCHEME}${path.slice(1)}`;
};

export const meetingDesktopAppLinkFor = (pathname: string): string | null => {
	const path = pathname.replace(/\/+$/, '');
	if (!MEETING_PATH.test(path)) {
		return null;
	}
	return `${DESKTOP_APP_SCHEME}${path.slice(1)}`;
};

const readLandingPathname = (): string | null => {
	if (!(IS_MAC_OS || IS_WINDOWS || IS_LINUX)) {
		return null;
	}
	const navigation =
		typeof performance !== 'undefined'
			? (performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined)
			: undefined;
	if (!navigation || navigation.type !== 'navigate') {
		return null;
	}
	try {
		return new URL(navigation.name).pathname;
	} catch {
		return null;
	}
};

const readLandingDesktopAppLink = (): string | null => {
	const pathname = readLandingPathname();
	return pathname ? desktopAppLinkFor(pathname) : null;
};

export const readLandingMeetingDesktopAppLink = (): string | null => {
	const pathname = readLandingPathname();
	return pathname ? meetingDesktopAppLinkFor(pathname) : null;
};

export const landingDesktopAppLink = readLandingDesktopAppLink();

const openDesktopApp = (link: string) => {
	window.location.href = link;
};

const OpenInDesktopAppPrompt = () => {
	const { t } = useTranslation('common');
	const { pathname } = useLocation();
	const [link, setLink] = useState(landingDesktopAppLink);

	if (!link || pathname === SIGN_IN_PATH) {
		return null;
	}

	const openInApp = () => {
		openDesktopApp(link);
		setLink(null);
	};

	return (
		<div className="mz-glass-elevated fixed z-50 top-[calc(0.75rem_+_var(--mz-audio-bar-bottom,0px))] left-1/2 -translate-x-1/2 flex items-center gap-3 pl-4 pr-2 py-2 rounded-xl shadow-xl bg-theme-setting-primary border-theme-primary text-theme-primary">
			<span className="text-sm font-medium whitespace-nowrap">{t('openInDesktopApp.title')}</span>
			<button
				onClick={openInApp}
				className="text-white text-sm font-medium px-3 py-1 rounded-lg btn-primary btn-primary-hover whitespace-nowrap cursor-pointer"
			>
				{t('openInDesktopApp.open')}
			</button>
			<button
				onClick={() => setLink(null)}
				aria-label={t('openInDesktopApp.dismiss')}
				className="p-1 rounded-lg bg-item-theme-hover cursor-pointer"
			>
				<MezonIcon icon={MzIcons16.mzClose} />
			</button>
		</div>
	);
};

export const OpenInDesktopAppPage = ({ link, onContinueInBrowser }: { link: string; onContinueInBrowser: () => void }) => {
	const { t } = useTranslation('common');

	return (
		<div className="min-h-screen relative overflow-hidden flex items-center justify-center bg-cover bg-center bg-theme-primary p-4">
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
			<div className="mz-glass-modal relative z-10 bg-theme-setting-primary border-theme-primary text-theme-primary rounded-2xl p-6 w-full max-w-[440px] flex flex-col items-center shadow-xl">
				<div className="flex items-center justify-center mb-4 w-12 h-12 rounded-xl bg-[#1e1f26] border border-theme-primary">
					<img src={mezonMarkOnDark} alt="Mezon" className="w-7 h-7" />
				</div>
				<p className="text-center text-base mb-5 text-theme-primary-active">{t('openInDesktopApp.title')}</p>
				<button
					type="button"
					onClick={() => openDesktopApp(link)}
					className="text-white w-full py-[10px] text-base font-medium rounded-lg btn-primary btn-primary-hover cursor-pointer"
				>
					{t('openInDesktopApp.open')}
				</button>
				<button
					type="button"
					onClick={onContinueInBrowser}
					className="w-full mt-3 py-[10px] text-sm font-medium rounded-lg bg-button-secondary bg-secondary-button-hover text-theme-primary-active border border-theme-primary cursor-pointer"
				>
					{t('openInDesktopApp.continueInBrowser')}
				</button>
			</div>
		</div>
	);
};

export const OpenInDesktopAppModal = ({ link, onContinueInBrowser }: { link: string; onContinueInBrowser: () => void }) => {
	const { t } = useTranslation('common');
	const [launchState, setLaunchState] = useState<'idle' | 'opening' | 'notInstalled'>('idle');
	const cleanupLaunchProbeRef = useRef<(() => void) | null>(null);
	const downloadUrl = getDesktopDownloadUrl();

	const cancelLaunchProbe = useCallback(() => {
		cleanupLaunchProbeRef.current?.();
		cleanupLaunchProbeRef.current = null;
	}, []);

	useEffect(() => cancelLaunchProbe, [cancelLaunchProbe]);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onContinueInBrowser();
			}
		};
		window?.addEventListener?.('keydown', onKeyDown);
		return () => window?.removeEventListener?.('keydown', onKeyDown);
	}, [onContinueInBrowser]);

	const handleOpenInApp = useCallback(() => {
		cancelLaunchProbe();
		setLaunchState('opening');

		let settled = false;
		const cleanup = () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			window?.removeEventListener?.('blur', handleAppLaunched);
			window?.removeEventListener?.('pagehide', handleAppLaunched);
			if (typeof document !== 'undefined') {
				document.removeEventListener?.('visibilitychange', handleVisibilityChange);
			}
			cleanupLaunchProbeRef.current = null;
		};

		const handleAppLaunched = () => {
			cleanup();
			setLaunchState('idle');
		};

		const handleVisibilityChange = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
				handleAppLaunched();
			}
		};

		const timer = setTimeout(() => {
			cleanup();
			if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
				setLaunchState('notInstalled');
			} else {
				setLaunchState('idle');
			}
		}, DESKTOP_LAUNCH_TIMEOUT_MS);

		cleanupLaunchProbeRef.current = cleanup;
		window?.addEventListener?.('blur', handleAppLaunched);
		window?.addEventListener?.('pagehide', handleAppLaunched);
		if (typeof document !== 'undefined') {
			document.addEventListener?.('visibilitychange', handleVisibilityChange);
		}

		openDesktopApp(link);
	}, [cancelLaunchProbe, link]);

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="open-desktop-app-title"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 bg-modal-overlay p-4"
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) {
					onContinueInBrowser();
				}
			}}
		>
			<div className="mz-glass-modal relative bg-theme-setting-primary border border-theme-primary text-theme-primary rounded-2xl p-6 w-full max-w-[440px] flex flex-col items-center shadow-2xl">
				<button
					type="button"
					onClick={onContinueInBrowser}
					aria-label={t('openInDesktopApp.dismiss')}
					className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full text-theme-primary hover:bg-[var(--bg-tertiary)]"
				>
					<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)]" />
				</button>
				<div className="flex items-center justify-center mb-4 w-12 h-12 rounded-md bg-gray-700">
					<img src={mezonMarkOnDark} alt="Mezon" className="w-7 h-7" />
				</div>
				<h2 id="open-desktop-app-title" className="text-center text-base font-medium mb-4 text-theme-primary-active">
					{t('openInDesktopApp.title')}
				</h2>
				{launchState === 'notInstalled' && (
					<div
						role="status"
						className="w-full mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-center text-sm text-theme-primary-active"
					>
						{t('openInDesktopApp.notInstalled')}
					</div>
				)}
				{launchState === 'notInstalled' ? (
					<a
						href={downloadUrl}
						target="_blank"
						rel="noopener noreferrer"
						className="text-white text-center w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover"
					>
						{t('openInDesktopApp.download')}
					</a>
				) : (
					<button
						disabled={launchState === 'opening'}
						onClick={handleOpenInApp}
						className="text-white w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover disabled:cursor-wait disabled:opacity-60"
					>
						{launchState === 'opening' ? t('openInDesktopApp.opening') : t('openInDesktopApp.open')}
					</button>
				)}
				<button
					onClick={onContinueInBrowser}
					className="w-full mt-3 py-[10px] text-sm font-medium rounded-md bg-button-secondary bg-secondary-button-hover text-theme-primary-active"
				>
					{t('openInDesktopApp.continueInBrowser')}
				</button>
				{launchState === 'notInstalled' ? (
					<button
						type="button"
						onClick={handleOpenInApp}
						className="mt-4 text-xs text-theme-primary hover:text-theme-primary-active underline"
					>
						{t('openInDesktopApp.open')}
					</button>
				) : (
					<p className="mt-4 text-xs text-theme-primary text-center">
						{t('openInDesktopApp.dontHaveApp')}{' '}
						<a
							href={downloadUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="text-theme-primary-active font-medium hover:underline"
						>
							{t('openInDesktopApp.download')}
						</a>
					</p>
				)}
			</div>
		</div>
	);
};

export default OpenInDesktopAppPrompt;
