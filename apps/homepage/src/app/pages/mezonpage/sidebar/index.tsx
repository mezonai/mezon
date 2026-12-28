import React, { memo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useDesktopDownload } from '../../../hooks/useDesktopDownload';
import { DownIcon, NextIcon, OutIcon, resolveAppDownloadHref } from '../icons';

interface SideBarProps {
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

export const SideBarMezon = memo((props: SideBarProps) => {
	const { t } = useTranslation('homepage');
	const location = useLocation();
	const isLogin = getIsLogin();
	const { sideBarIsOpen, toggleSideBar, scrollToSection } = props;
	const { downloadUrl, onDownloadClick } = useDesktopDownload();
	const appDownload = resolveAppDownloadHref(downloadUrl);
	const navRef = useRef<HTMLElement>(null);

	useEffect(() => {
		if (!sideBarIsOpen || typeof document === 'undefined' || typeof window === 'undefined') return;

		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';

		const getFocusables = () =>
			Array.from(navRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []);

		const firstFocusable = getFocusables()[0];
		firstFocusable?.focus();

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				toggleSideBar();
				document.querySelector<HTMLButtonElement>('header button[aria-label="Menu"]')?.focus();
				return;
			}
			if (event.key !== 'Tab') return;
			const focusables = getFocusables();
			if (focusables.length === 0) return;
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const active = document.activeElement as HTMLElement | null;
			if (event.shiftKey) {
				if (!active || active === first || !navRef.current?.contains(active)) {
					event.preventDefault();
					last.focus();
				}
			} else if (!active || active === last || !navRef.current?.contains(active)) {
				event.preventDefault();
				first.focus();
			}
		};

		const handleResize = () => {
			if (window.innerWidth >= 1280) {
				toggleSideBar();
			}
		};

		window.addEventListener('keydown', handleKeyDown);
		window.addEventListener('resize', handleResize);

		return () => {
			document.body.style.overflow = previousOverflow;
			window.removeEventListener('keydown', handleKeyDown);
			window.removeEventListener('resize', handleResize);
		};
	}, [sideBarIsOpen, toggleSideBar]);

	if (!sideBarIsOpen) return null;

	return (
		<nav ref={navRef} aria-label="Menu" className="mz-hp-menu">
			<Link
				to="/"
				className="mz-hp-row"
				onClick={(event) => {
					if (location.pathname === '/' || location.pathname === '') {
						scrollToSection?.('home', event);
					} else {
						toggleSideBar();
					}
				}}
			>
				{t('header.home')}
			</Link>
			<a href="/developers/" target="_blank" rel="noopener noreferrer" className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.developers')}
				<OutIcon />
			</a>
			<a href="https://top.mezon.ai" target="_blank" rel="noopener noreferrer" className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.botsApps')}
				<OutIcon />
			</a>
			<a href="/docs/" target="_blank" rel="noopener noreferrer" className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.documents')}
				<OutIcon />
			</a>
			<a href="/clans/" target="_blank" rel="noopener noreferrer" className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.discover')}
				<OutIcon />
			</a>
			<a href="/blogs/" target="_blank" rel="noopener noreferrer" className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.blogs')}
				<OutIcon />
			</a>
			<a href={`${process.env.NX_CHAT_APP_REDIRECT_URI}/meet`} className="mz-hp-row" onClick={toggleSideBar}>
				{t('header.quickMeeting')}
				<OutIcon />
			</a>
			<div className="mz-hp-acts">
				<a href={`${process.env.NX_CHAT_APP_REDIRECT_URI}/mezon`} className="mz-hp-btn mz-hp-btn-line" onClick={toggleSideBar}>
					<span>{isLogin ? t('header.openMezon') : t('header.login')}</span>
					<NextIcon />
				</a>
				<a
					href={appDownload.href}
					target="_blank"
					rel="noopener noreferrer"
					className="mz-hp-btn mz-hp-btn-main"
					onClick={(event) => {
						if (appDownload.isLinux) {
							onDownloadClick(event);
						}
						toggleSideBar();
					}}
				>
					<span>{t('footer.getTheApp')}</span>
					<DownIcon />
				</a>
			</div>
		</nav>
	);
});
