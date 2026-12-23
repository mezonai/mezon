import { mezonLogoOnDark, mezonMarkOnDark } from '@mezon/assets';
import { WINDOW_EVENTS } from '@mezon/transport';
import { Image, MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import throttle from 'lodash/throttle';
import React, { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';

interface HeaderProps {
	sideBarIsOpen: boolean;
	toggleSideBar: () => void;
	scrollToSection?: (id: string, event: React.MouseEvent) => void;
}

interface NavLinkProps {
	to: string;
	section: string;
	label: string;
	onClick: (section: string, event: React.MouseEvent) => void;
}

const NavItem = memo(({ to, section, label, onClick }: NavLinkProps) => (
	<Link
		to={to}
		onClick={(event) => onClick(section, event)}
		className="relative text-[13px] lg:text-[14px] xl:text-[15px] 2xl:text-[16px] leading-[24px] text-white font-semibold flex flex-row items-center px-1.5 lg:px-2 2xl:px-3 py-2 rounded-lg transition-all duration-300 group overflow-hidden whitespace-nowrap flex-shrink-0"
		data-e2e={generateE2eId('homepage.header.link')}
	>
		<span className="relative z-10 group-hover:text-white transition-colors duration-300">{label}</span>
		<span className="absolute inset-0 bg-[#3F2A70] translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
	</Link>
));

const HeaderMezon = memo((props: HeaderProps) => {
	const { t } = useTranslation('homepage');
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

	const isLogin = getIsLogin();
	const location = useLocation();
	const { sideBarIsOpen, toggleSideBar, scrollToSection } = props;

	const handleHomeClick = useCallback(
		(section: string, event: React.MouseEvent) => {
			if (location.pathname === '/' || location.pathname === '') {
				scrollToSection?.(section, event);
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

	const [isScrolled, setIsScrolled] = useState(false);

	const trackHeaderLoginClick = (action: string) => {
		if (typeof window !== 'undefined' && (window as any).gtag) {
			(window as any).gtag('event', 'Login Button', {
				event_category: 'Login Button',
				event_label: action,
				custom_parameter_1: 'mezon_header_login'
			});
		}
	};

	const handleScroll = useCallback(
		throttle(() => {
			setIsScrolled(window.scrollY > 20);
		}, 100),
		[]
	);

	useEffect(() => {
		window.addEventListener(WINDOW_EVENTS.scroll, handleScroll);
		handleScroll();
		return () => window.removeEventListener(WINDOW_EVENTS.scroll, handleScroll);
	}, [handleScroll]);

	return (
		<header
			className={`fixed flex flex-col items-center w-full z-50 transition-all duration-500 ease-in-out ${
				isScrolled ? 'bg-[#4B317F]/90 backdrop-blur-md shadow-[0_4px_20px_rgba(0,0,0,0.15)] h-[70px]' : 'bg-[#4B317F] h-[80px]'
			} max-md:h-[72px]`}
		>
			<div
				className="w-[95%] 2xl:w-10/12 max-w-[1440px] max-md:border-b-[1px] max-md:border-[#4465FF4D] h-full"
				data-e2e={generateE2eId('homepage.header.container.navigation')}
			>
				<div className="flex items-center justify-between md:px-[10px] xl:px-4 2xl:px-[32px] h-full gap-2 xl:gap-4">
					<div className="flex items-center flex-shrink-0 min-w-fit 2xl:min-w-[260px]">
						<Link
							to="/"
							onClick={handleLogoClick}
							aria-label={t('header.home')}
							className="flex items-center hover:scale-110 transition-transform duration-300 active:scale-95"
						>
							<Image src={mezonMarkOnDark} alt="Mezon" className="lg:hidden h-8 w-8 object-contain" />
							<Image src={mezonLogoOnDark} alt="Mezon" className="hidden lg:block h-7 w-auto object-contain" />
						</Link>
					</div>
					<nav className="hidden lg:flex items-center justify-center flex-1 min-w-0 gap-x-1 xl:gap-x-1.5 2xl:gap-x-2">
						<NavItem to="/" section="home" label={t('header.home')} onClick={handleHomeClick} />

						{[
							{ href: '/developers/', label: t('header.developers') },
							{ href: 'https://top.mezon.ai', label: t('header.botsApps') },
							{ href: '/docs/', label: t('header.documents') },
							{ href: '/clans/', label: t('header.discover') },
							{ href: '/blogs/', label: t('header.blogs') }
						].map((link) => (
							<a
								key={link.href}
								href={link.href}
								target="_blank"
								rel="noopener noreferrer"
								className="relative text-[13px] lg:text-[14px] xl:text-[15px] 2xl:text-[16px] leading-[24px] text-white font-semibold flex flex-row items-center px-1.5 lg:px-2 2xl:px-3 py-2 rounded-lg transition-all duration-300 group overflow-hidden whitespace-nowrap flex-shrink-0"
							>
								<span className="relative z-10">{link.label}</span>
								<span className="absolute inset-0 bg-[#3F2A70] translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
							</a>
						))}
					</nav>
					<div className="flex items-center justify-end gap-1.5 lg:gap-2 xl:gap-3 2xl:gap-4 flex-shrink-0 min-w-fit 2xl:min-w-[260px] ml-auto">
						<a
							href={isLogin ? `${process.env.NX_CHAT_APP_REDIRECT_URI}/meet` : `${process.env.NX_CHAT_APP_REDIRECT_URI}/mezon`}
							className="hidden lg:flex items-center px-3 xl:px-4 2xl:px-[20px] py-[8px] 2xl:py-[10px] bg-white/10 border border-white/20 backdrop-blur-sm rounded-xl text-white text-[13px] lg:text-[14px] 2xl:text-[16px] font-bold whitespace-nowrap hover:bg-[#3F2A70] hover:border-[#3F2A70] hover:scale-105 active:scale-95 transition-all duration-300 shadow-sm"
						>
							<span className="xl:inline">Mezon Meet</span>
						</a>

						<a
							href={`${process.env.NX_CHAT_APP_REDIRECT_URI}/mezon`}
							className="hidden lg:flex items-center px-3 xl:px-4 2xl:px-[20px] py-[8px] 2xl:py-[10px] bg-white rounded-xl text-[#6E4A9E] text-[13px] lg:text-[14px] 2xl:text-[16px] font-bold whitespace-nowrap hover:shadow-[0_0_15px_rgba(255,255,255,0.4)] hover:scale-105 active:scale-95 transition-all duration-300"
							onClick={() => trackHeaderLoginClick(isLogin ? 'Open Mezon' : 'Login')}
							data-e2e={generateE2eId('homepage.header.button.login')}
						>
							{isLogin ? t('header.openMezon') : t('header.login')}
						</a>

						<button
							type="button"
							aria-label="Menu"
							aria-expanded={sideBarIsOpen}
							onClick={toggleSideBar}
							className="lg:hidden flex w-[40px] h-[40px] items-center justify-center cursor-pointer hover:bg-white/10 rounded-full transition-colors duration-200"
						>
							{sideBarIsOpen ? (
								<MezonIcon icon={MzIcons20.mzClose} className="text-white" />
							) : (
								<MezonIcon icon={MzIcons20.mzMenu} className="text-white" />
							)}
						</button>
					</div>
				</div>
			</div>
		</header>
	);
});

export default HeaderMezon;
