import { Platform, getPlatform } from '@mezon/utils';

export const APP_STORE_URL = 'https://apps.apple.com/vn/app/mezon/id6502750046';
export const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.mezon.mobile';
export const BOTS_APPS_URL = 'https://top.mezon.ai/';

export function resolveAppDownloadHref(desktopDownloadUrl?: string): { href?: string; isLinux: boolean; label: string; type: string } {
	const platform = getPlatform();
	if (platform === Platform.IOS || platform === 'iOS') {
		return { href: APP_STORE_URL, isLinux: false, label: 'iOS', type: 'App Store' };
	}
	if (platform === Platform.ANDROID || platform === 'Android') {
		return { href: GOOGLE_PLAY_URL, isLinux: false, label: 'Android', type: 'Google Play' };
	}
	if (platform === Platform.MACOS || platform === 'macOS') {
		return { href: desktopDownloadUrl, isLinux: false, label: 'macOS', type: 'App Store' };
	}
	if (platform === Platform.LINUX || platform === 'Linux') {
		return { href: desktopDownloadUrl, isLinux: true, label: 'Linux', type: 'DEB Package' };
	}
	return { href: desktopDownloadUrl, isLinux: false, label: 'Windows', type: 'Microsoft Store' };
}

export const prefersReducedMotion = (): boolean =>
	typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const scrollWindowToTop = (): void => {
	window.scrollTo({
		top: 0,
		behavior: prefersReducedMotion() ? 'auto' : 'smooth'
	});
};

export const MenuIcon = () => (
	<svg className="mz-hp-icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M3 8h18M3 16h18" />
	</svg>
);

export const CloseMenuIcon = () => (
	<svg className="mz-hp-icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M6 6l12 12M18 6L6 18" />
	</svg>
);

export const NextIcon = () => (
	<svg className="mz-hp-icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="m9 5 7 7-7 7" />
	</svg>
);

export const DownIcon = () => (
	<svg className="mz-hp-icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M12 4v11m-5-4 5 5 5-5M5 20h14" />
	</svg>
);

export const OutIcon = () => (
	<svg className="mz-hp-icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M6 18 18 6M8 6h10v10" />
	</svg>
);

export const ChevIcon = () => (
	<svg className="mz-hp-icon" style={{ width: 14, height: 14 }} viewBox="0 0 24 24" aria-hidden="true">
		<path d="m5 9 7 7 7-7" />
	</svg>
);
