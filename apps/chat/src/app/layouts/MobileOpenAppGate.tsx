import { mezonAppIcon } from '@mezon/assets';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import type { MobileAppLaunchState, MobileAppPlatform } from './OpenInMobileAppPrompt';
import { buildMobileAppLink, getMobileDownloadUrl, useMobileAppLaunch } from './OpenInMobileAppPrompt';

export const MOBILE_OPEN_APP_DISMISSED_KEY = 'mezon_mobile_open_app_modal_dismissed';
export const MOBILE_OPEN_APP_BANNER_HEIGHT_PX = 56;
const MOBILE_OPEN_APP_BANNER_OFFSET = `calc(${MOBILE_OPEN_APP_BANNER_HEIGHT_PX}px + env(safe-area-inset-top, 0px))`;

const EXCLUDED_PATHS = [
	/^\/mezon(\/|$)/,
	/^\/login(\/|$)/,
	/^\/logout(\/|$)/,
	/^\/desktop(\/|$)/,
	/^\/developers?(\/|$)/,
	/^\/mobile-download(\/|$)/,
	/^\/embed(\/|$)/,
	/^\/meeting(\/|$)/,
	/^\/meet(\/|$)/,
	/^\/invite(\/|$)/,
	/^\/chat\/canvas-mobile(\/|$)/,
	/^\/chat\/apps-mobile(\/|$)/
];

const IN_APP_BROWSER_UA = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Zalo|TikTok|musical_ly|Snapchat|Twitter for/i;
const IOS_THIRD_PARTY_BROWSER_UA = /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|GSA\//;
const APP_CHANNEL_PATH = /^chat\/clans\/\d+\/channels\/\d+$/;

export const IOS_APP_STORE_ID = '6502750046';

export type MobileBrowserEnv = {
	userAgent: string;
	platform?: string;
	maxTouchPoints?: number;
	isTopLevel: boolean;
};

export const getMobileBrowserPlatform = ({ userAgent, platform, maxTouchPoints }: MobileBrowserEnv): MobileAppPlatform | null => {
	if (/iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && (maxTouchPoints ?? 0) > 1)) {
		return 'ios';
	}
	if (/Android/i.test(userAgent)) {
		return 'android';
	}
	return null;
};

export const isEmbeddedWebView = (userAgent: string): boolean => {
	if (IN_APP_BROWSER_UA.test(userAgent)) return true;
	if (/Android/i.test(userAgent) && /;\s*wv\)/.test(userAgent)) return true;
	if (/iPhone|iPad|iPod/.test(userAgent) && !/Safari\//.test(userAgent)) return true;
	return false;
};

export const isIOSSafari = (env: MobileBrowserEnv): boolean =>
	getMobileBrowserPlatform(env) === 'ios' && /Safari\//.test(env.userAgent) && !IOS_THIRD_PARTY_BROWSER_UA.test(env.userAgent);

export const isMobileOpenAppExcludedPath = (pathname: string): boolean => EXCLUDED_PATHS.some((pattern) => pattern.test(pathname));

export const shouldShowMobileOpenAppPrompt = (pathname: string, env: MobileBrowserEnv): boolean =>
	env.isTopLevel && getMobileBrowserPlatform(env) !== null && !isEmbeddedWebView(env.userAgent) && !isMobileOpenAppExcludedPath(pathname);

export const mobileAppPathFor = (pathname: string): string => {
	const path = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
	return APP_CHANNEL_PATH.test(path) ? path : '';
};

export const smartBannerContentFor = (pathname: string): string => {
	const appId = `app-id=${IOS_APP_STORE_ID}`;
	const path = mobileAppPathFor(pathname);
	return path ? `${appId}, app-argument=${buildMobileAppLink(path, 'ios')}` : appId;
};

const readBrowserEnv = (): MobileBrowserEnv => {
	if (typeof window === 'undefined' || typeof navigator === 'undefined') {
		return { userAgent: '', isTopLevel: false };
	}
	let isTopLevel = true;
	try {
		isTopLevel = window.self === window.top;
	} catch {
		isTopLevel = false;
	}
	return {
		userAgent: navigator.userAgent || '',
		platform: navigator.platform,
		maxTouchPoints: navigator.maxTouchPoints,
		isTopLevel
	};
};

const readDismissed = (): boolean => {
	try {
		return sessionStorage.getItem(MOBILE_OPEN_APP_DISMISSED_KEY) === '1';
	} catch {
		return false;
	}
};

const persistDismissed = () => {
	try {
		sessionStorage.setItem(MOBILE_OPEN_APP_DISMISSED_KEY, '1');
	} catch {
		return;
	}
};

type CtaProps = {
	launchState: MobileAppLaunchState;
	onOpen: () => void;
	downloadUrl: string;
	label: string;
	className: string;
	testId: string;
};

const OpenAppCta = ({ launchState, onOpen, downloadUrl, label, className, testId }: CtaProps) => {
	const { t } = useTranslation('common');
	if (launchState === 'notInstalled') {
		return (
			<a href={downloadUrl} data-testid={testId} className={`btn-primary btn-primary-hover text-center text-white ${className}`}>
				{t('mobileOpenApp.getApp')}
			</a>
		);
	}
	return (
		<button
			type="button"
			data-testid={testId}
			disabled={launchState === 'opening'}
			onClick={onOpen}
			className={`btn-primary btn-primary-hover text-white disabled:cursor-wait disabled:opacity-60 ${className}`}
		>
			{launchState === 'opening' ? t('mobileOpenApp.opening') : label}
		</button>
	);
};

const MobileOpenAppGate = () => {
	const { t } = useTranslation('common');
	const { pathname } = useLocation();
	const env = useMemo(readBrowserEnv, []);
	const platform = getMobileBrowserPlatform(env);
	const eligible = shouldShowMobileOpenAppPrompt(pathname, env);
	const [dismissed, setDismissed] = useState(readDismissed);
	const link = eligible && platform ? buildMobileAppLink(mobileAppPathFor(pathname), platform) : null;
	const { launchState, launch } = useMobileAppLaunch(link);
	const downloadUrl = getMobileDownloadUrl(platform);
	const showModal = eligible && !dismissed;
	const showBanner = eligible && dismissed && !isIOSSafari(env);
	const showGate = eligible && dismissed;

	const dismiss = useCallback(() => {
		persistDismissed();
		setDismissed(true);
	}, []);

	useEffect(() => {
		if (!showModal) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') dismiss();
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [showModal, dismiss]);

	useEffect(() => {
		if (!showBanner || typeof document === 'undefined') return;
		const root = document.getElementById('root');
		if (!root) return;
		const previous = root.getAttribute('style');
		Object.assign(root.style, {
			position: 'fixed',
			top: MOBILE_OPEN_APP_BANNER_OFFSET,
			right: '0',
			bottom: '0',
			left: '0',
			overflow: 'clip',
			transform: 'translateZ(0)'
		});
		return () => {
			if (previous === null) {
				root.removeAttribute('style');
			} else {
				root.setAttribute('style', previous);
			}
		};
	}, [showBanner]);

	useEffect(() => {
		if (platform !== 'ios' || typeof document === 'undefined') return;
		document.querySelector('meta[name="apple-itunes-app"]')?.setAttribute('content', smartBannerContentFor(pathname));
	}, [platform, pathname]);

	if (!eligible) {
		return null;
	}

	if (showModal) {
		return (
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="mobile-open-app-title"
				data-testid="mobile-open-app-modal"
				className="fixed inset-0 z-[100000001] flex items-center justify-center bg-black/60 backdrop-blur-sm p-5"
			>
				<div className="relative w-full max-w-[360px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary px-6 pt-8 pb-6 shadow-2xl flex flex-col items-center">
					<button
						type="button"
						onClick={dismiss}
						aria-label={t('mobileOpenApp.close')}
						data-testid="mobile-open-app-close"
						className="absolute top-3 right-3 w-9 h-9 flex items-center justify-center rounded-full bg-black/10 text-theme-primary"
					>
						<MezonIcon icon={MzIcons16.mzClose} />
					</button>
					<img src={mezonAppIcon} alt="Mezon" className="mb-4 w-16 h-16" />
					<h2 id="mobile-open-app-title" className="text-center text-xl font-bold text-theme-primary-active mb-2">
						{t('mobileOpenApp.modalTitle')}
					</h2>
					<p className="text-center text-sm leading-relaxed text-theme-primary mb-6">{t('mobileOpenApp.modalDescription')}</p>
					{launchState === 'notInstalled' && (
						<p role="status" className="w-full mb-3 text-center text-xs text-theme-primary">
							{t('mobileOpenApp.notInstalled')}
						</p>
					)}
					<OpenAppCta
						launchState={launchState}
						onOpen={launch}
						downloadUrl={downloadUrl}
						label={t('mobileOpenApp.openMezon')}
						testId="mobile-open-app-modal-cta"
						className="w-full rounded-full py-3 text-base font-semibold"
					/>
				</div>
			</div>
		);
	}

	const overlays = (
		<>
			{showBanner && (
				<div
					data-testid="mobile-open-app-banner"
					className="fixed inset-x-0 top-0 z-[100000000] flex items-center gap-3 border-b border-theme-primary bg-theme-setting-primary text-theme-primary px-3 shadow-md"
					style={{
						height: MOBILE_OPEN_APP_BANNER_OFFSET,
						paddingTop: 'env(safe-area-inset-top, 0px)'
					}}
				>
					<img src={mezonAppIcon} alt="" className="w-10 h-10 shrink-0" />
					<div className="min-w-0 flex-1">
						<div className="text-sm font-semibold text-theme-primary-active truncate">{t('mobileOpenApp.bannerTitle')}</div>
						<div className="text-xs text-theme-primary truncate">{t('mobileOpenApp.bannerSubtitle')}</div>
					</div>
					<OpenAppCta
						launchState={launchState}
						onOpen={launch}
						downloadUrl={downloadUrl}
						label={t('mobileOpenApp.bannerOpen')}
						testId="mobile-open-app-banner-cta"
						className="shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold"
					/>
				</div>
			)}
			{showGate && (
				<div
					data-testid="mobile-open-app-gate"
					className="fixed inset-x-0 bottom-0 z-[100000000] flex flex-col justify-end px-5 touch-none overscroll-contain"
					style={{
						height: '45vh',
						paddingBottom: 'max(20px, env(safe-area-inset-bottom, 0px))',
						background: 'linear-gradient(to bottom, transparent 0%, var(--theme-setting-primary) 45%, var(--theme-setting-primary) 100%)'
					}}
				>
					<p className="text-center text-base font-semibold text-theme-primary-active mb-1">{t('mobileOpenApp.gateTitle')}</p>
					<p className="text-center text-sm text-theme-primary mb-4">
						{launchState === 'notInstalled' ? t('mobileOpenApp.notInstalled') : t('mobileOpenApp.gateMessage')}
					</p>
					<OpenAppCta
						launchState={launchState}
						onOpen={launch}
						downloadUrl={downloadUrl}
						label={t('mobileOpenApp.gateCta')}
						testId="mobile-open-app-gate-cta"
						className="w-full rounded-full py-3 text-base font-semibold"
					/>
				</div>
			)}
		</>
	);

	return typeof document === 'undefined' ? overlays : createPortal(overlays, document.body);
};

export default MobileOpenAppGate;
