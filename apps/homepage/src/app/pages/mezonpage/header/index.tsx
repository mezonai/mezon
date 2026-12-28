import { mezonLogoOnLight } from '@mezon/assets';
import { generateE2eId } from '@mezon/utils';
import React, { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useDesktopDownload } from '../../../hooks/useDesktopDownload';
import { DownIcon, MenuIcon, NextIcon, OutIcon, resolveAppDownloadHref } from '../icons';

interface HeaderProps {
	sideBarIsOpen: boolean;
	toggleSideBar: () => void;
	scrollToSection?: (id: string, event: React.MouseEvent) => void;
}

const getIsLogin = () => {
	try {
		const raw = localStorage.getItem('persist:auth');
		if (!raw) return false;
		const parsed = JSON.parse(raw);
		const state = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
		return state?.isLogin === true || state?.isLogin === 'true';
	} catch {
		return false;
	}
};

const trackHeaderLoginClick = (action: string) => {
	if (typeof window !== 'undefined' && (window as Window & { gtag?: (...args: unknown[]) => void }).gtag) {
		(window as Window & { gtag?: (...args: unknown[]) => void }).gtag?.('event', 'Login Button', {
			event_category: 'Login Button',
			event_label: action,
			custom_parameter_1: 'mezon_header_login'
		});
	}
};

const HeaderMezon = memo((props: HeaderProps) => {
	const { t } = useTranslation('homepage');
	const isLogin = getIsLogin();
	const location = useLocation();
	const { sideBarIsOpen, toggleSideBar, scrollToSection } = props;
	const { downloadUrl, onDownloadClick } = useDesktopDownload();
	const appDownload = resolveAppDownloadHref(downloadUrl);

	const handleHomeClick = useCallback(
		(event: React.MouseEvent) => {
			if (location.pathname === '/' || location.pathname === '') {
				scrollToSection?.('home', event);
			}
		},
		[location.pathname, scrollToSection]
	);

	const handleLogoClick = useCallback(
		(event: React.MouseEvent) => {
			if (sideBarIsOpen) {
				toggleSideBar();
			}
			if (location.pathname === '/' || location.pathname === '') {
				event.preventDefault();
				window.scrollTo({ top: 0, behavior: 'smooth' });
			}
		},
		[location.pathname, sideBarIsOpen, toggleSideBar]
	);

	return (
		<header className="mz-hp-top" data-e2e={generateE2eId('homepage.header.container.navigation')}>
			<button type="button" className="mz-hp-burger" aria-label="Menu" aria-expanded={sideBarIsOpen} onClick={toggleSideBar}>
				<MenuIcon />
			</button>

			<Link to="/" onClick={handleLogoClick} aria-label={t('header.home')} className="mz-hp-logo">
				<img src={mezonLogoOnLight} alt="Mezon" />
			</Link>

			<nav className="mz-hp-nav" aria-label="Primary">
				<Link to="/" onClick={handleHomeClick} data-e2e={generateE2eId('homepage.header.link')}>
					{t('header.home')}
				</Link>
				<a href="/developers/" target="_blank" rel="noopener noreferrer">
					{t('header.developers')}
				</a>
				<a href="https://top.mezon.ai" target="_blank" rel="noopener noreferrer">
					{t('header.botsApps')}
					<OutIcon />
				</a>
				<a href="/docs/" target="_blank" rel="noopener noreferrer">
					{t('header.documents')}
				</a>
				<a href="/clans/" target="_blank" rel="noopener noreferrer">
					{t('header.discover')}
				</a>
				<a href="/blogs/" target="_blank" rel="noopener noreferrer">
					{t('header.blogs')}
				</a>
				<a href={`${process.env.NX_CHAT_APP_REDIRECT_URI}/meet`}>
					{t('header.quickMeeting')}
					<OutIcon />
				</a>
			</nav>

			<a
				href={`${process.env.NX_CHAT_APP_REDIRECT_URI}/mezon`}
				className="mz-hp-btn mz-hp-btn-line"
				onClick={() => trackHeaderLoginClick(isLogin ? 'Open Mezon' : 'Login')}
				data-e2e={generateE2eId('homepage.header.button.login')}
			>
				<span>{isLogin ? t('header.openMezon') : t('header.login')}</span>
				<NextIcon />
			</a>

			<a
				href={appDownload.href}
				target="_blank"
				rel="noopener noreferrer"
				onClick={appDownload.isLinux ? onDownloadClick : undefined}
				className="mz-hp-btn mz-hp-btn-main"
			>
				<span>{t('footer.getTheApp')}</span>
				<DownIcon />
			</a>
		</header>
	);
});

export default HeaderMezon;
