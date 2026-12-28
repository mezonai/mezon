import { Platform, getPlatform } from '@mezon/utils';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import CustomCookieConsent from '../../components/CustomCookieConsent';
import { useDesktopDownload } from '../../hooks/useDesktopDownload';
import avatar1 from './avatars/1.svg';
import avatar10 from './avatars/10.svg';
import avatar2 from './avatars/2.svg';
import avatar3 from './avatars/3.svg';
import avatar4 from './avatars/4.svg';
import avatar5 from './avatars/5.svg';
import avatar6 from './avatars/6.svg';
import avatar7 from './avatars/7.svg';
import avatar8 from './avatars/8.svg';
import avatar9 from './avatars/9.svg';
import Footer from './footer';
import HeaderMezon from './header';
import { APP_STORE_URL, DownIcon, GOOGLE_PLAY_URL, NextIcon } from './icons';
import { SideBarMezon } from './sidebar';

const prefersReducedMotion = () =>
	typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface FeatureBlockProps {
	className?: string;
	title: string;
	description: string;
	learnMore: string;
	to: string;
	imgSrc: string;
	imgWidth: number;
	imgHeight: number;
	wrapUnder?: boolean;
}

const FeatureBlock = ({ className = '', title, description, learnMore, to, imgSrc, imgWidth, imgHeight, wrapUnder = false }: FeatureBlockProps) => {
	const blockRef = useRef<HTMLElement>(null);
	const [isVisible, setIsVisible] = useState<boolean>(() => prefersReducedMotion() || typeof IntersectionObserver === 'undefined');

	useEffect(() => {
		if (isVisible) return;
		const element = blockRef.current;
		if (!element) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					setIsVisible(true);
					observer.disconnect();
				}
			},
			{ threshold: 0.08 }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [isVisible]);

	const section: ReactNode = (
		<section ref={blockRef} className={`mz-hp-block ${className}`.trim()}>
			<div className={`mz-hp-block-inner ${isVisible ? 'is-visible' : 'is-hidden'}`}>
				<div>
					<h2>{title}</h2>
					<p>{description}</p>
					<Link to={to} className="mz-hp-more">
						<span>{learnMore}</span>
						<NextIcon />
					</Link>
				</div>
				<div className="mz-hp-pic">
					<img loading="lazy" width={imgWidth} height={imgHeight} src={imgSrc} alt="" />
				</div>
			</div>
		</section>
	);

	return wrapUnder ? <div className="mz-hp-under">{section}</div> : section;
};

function MezonPage() {
	const { t } = useTranslation('homepage');
	const [sideBarIsOpen, setSideBarIsOpen] = useState(false);
	const [isDropdownOpen, setIsDropdownOpen] = useState(false);
	const dropdownRef = useRef<HTMLDivElement>(null);
	const platform = getPlatform();
	const { downloadUrl, downloadLinks, onDownloadClick } = useDesktopDownload();

	const toggleSideBar = () => {
		setSideBarIsOpen((open) => !open);
	};

	const scrollToSection = (id: string, event: React.MouseEvent) => {
		event.preventDefault();
		const section = document.getElementById(id);
		if (!section) return;
		const offset = window.innerWidth < 768 ? 72 : 80;
		const sectionTop = section.getBoundingClientRect().top + window.scrollY - offset;
		setSideBarIsOpen(false);
		window.scrollTo({
			behavior: prefersReducedMotion() ? 'auto' : 'smooth',
			top: Math.max(0, sectionTop)
		});
	};

	const handleTryMezon = () => {
		if (platform === Platform.IOS || platform === 'iOS') {
			window.open(APP_STORE_URL, '_blank', 'noopener,noreferrer');
		} else if (platform === Platform.ANDROID || platform === 'Android') {
			window.open(GOOGLE_PLAY_URL, '_blank', 'noopener,noreferrer');
		} else {
			setIsDropdownOpen((open) => !open);
		}
	};

	useEffect(() => {
		if (!isDropdownOpen) return;
		const handleClickOutside = (event: MouseEvent) => {
			if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
				setIsDropdownOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsDropdownOpen(false);
			}
		};
		document.addEventListener('mousedown', handleClickOutside);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [isDropdownOpen]);

	useEffect(() => {
		const externalScript = document.createElement('script');
		externalScript.async = true;
		externalScript.src = 'https://www.googletagmanager.com/gtag/js?id=G-9SD8R7Z8TJ';
		document.body.appendChild(externalScript);

		const inlineScript = document.createElement('script');
		inlineScript.innerHTML = `
			window.dataLayer = window.dataLayer || [];
			function gtag(){dataLayer.push(arguments);}
			gtag('js', new Date());
			gtag('config', 'G-9SD8R7Z8TJ');
		`;
		document.body.appendChild(inlineScript);

		return () => {
			document.body.removeChild(externalScript);
			document.body.removeChild(inlineScript);
		};
	}, []);

	const your = t('sections.hero.title.your');
	const live = t('sections.hero.title.live').trim();
	const work = t('sections.hero.title.work').trim();
	const play = t('sections.hero.title.play').trim();
	const heroPlatform = t('sections.hero.title.platform');
	const plainHeroTitle = `${your} ${live}, ${work}, ${play} ${heroPlatform}`;
	const isLongTitle = plainHeroTitle.length > 40 || plainHeroTitle.split(/\s+/).some((word) => word.length > 12);

	return (
		<div className="mz-hp-page select-text">
			<HeaderMezon sideBarIsOpen={sideBarIsOpen} toggleSideBar={toggleSideBar} scrollToSection={scrollToSection} />
			<SideBarMezon sideBarIsOpen={sideBarIsOpen} toggleSideBar={toggleSideBar} scrollToSection={scrollToSection} />

			<main>
				<section className="mz-hp-hero" id="home">
					<div className="mz-hp-hero-clip" aria-hidden="true">
						<div className="mz-hp-ring" />
						<svg className="mz-hp-orbit" viewBox="0 0 494.71 494.71" aria-hidden="true">
							<path
								fill="#F355FF"
								d="M8.42 246.92C8.26 115.64 115.37 7.93 246.91 8.44C267.67 8.52 284.69 11.38 304.1 15.36C307.25 16 311.29 16.84 314.34 17.58C288.61 7.72 260.71 2.31 231.51 2.31C103.66 2.3 0 105.97 0.01 233.82C0.01 274.56 10.54 312.83 29.02 346.09C26.97 340.96 24.78 334.6 23.03 329.29C14.24 302.56 8.46 276.82 8.42 246.92Z"
							/>
						</svg>
					</div>

					<div className="mz-hp-say">
						<h1 className={isLongTitle ? 'long' : undefined}>
							<span>
								{your} <span className="whitespace-nowrap">{live},</span> <span className="whitespace-nowrap">{work},</span>{' '}
								<span className="whitespace-nowrap">{play}</span> {heroPlatform}
							</span>
							<small>
								{t('sections.hero.title.theBest')} {t('sections.hero.title.yourCommunity')}
							</small>
						</h1>

						<div className="mz-hp-hero-cta" ref={dropdownRef}>
							<button type="button" className="mz-hp-btn mz-hp-btn-onviolet" onClick={handleTryMezon} aria-expanded={isDropdownOpen}>
								<span>{t('sections.hero.tryButton')}</span>
								<DownIcon />
							</button>

							{isDropdownOpen && (
								<div className="mz-hp-hero-dropdown" role="menu">
									<div className="mz-hp-hero-dropdown-title">{t('sections.hero.choosePlatform')}</div>
									<a
										role="menuitem"
										href={downloadLinks.windows}
										target="_blank"
										rel="noopener noreferrer"
										className="mz-hp-hero-dropdown-item"
										onClick={() => setIsDropdownOpen(false)}
									>
										<span>Windows</span>
									</a>
									<a
										role="menuitem"
										href={downloadLinks.macos}
										target="_blank"
										rel="noopener noreferrer"
										className="mz-hp-hero-dropdown-item"
										onClick={() => setIsDropdownOpen(false)}
									>
										<span>macOS</span>
									</a>
									<a
										role="menuitem"
										href={downloadLinks.linux}
										target="_blank"
										rel="noopener noreferrer"
										className="mz-hp-hero-dropdown-item"
										onClick={(event) => {
											onDownloadClick(event);
											setIsDropdownOpen(false);
										}}
									>
										<span>Linux</span>
									</a>
								</div>
							)}
						</div>
					</div>

					<div className="mz-hp-hero-art-wrap">
						<img
							className="mz-hp-art"
							src="https://cdn.komu.vn/landing-page-mezon/about-1.webp"
							width={3310}
							height={1967}
							alt="Mezon Platform Preview"
						/>
					</div>

					<div className="mz-hp-bubble b1" aria-hidden="true">
						<img src={avatar2} alt="" />
						<span>
							<b>Linh</b>Chào cả nhà!{' '}
							<span role="img" aria-label="wave">
								👋
							</span>
						</span>
						<time>11:53</time>
					</div>
					<div className="mz-hp-bubble me b2" aria-hidden="true">
						<span>
							Ready to play?{' '}
							<span role="img" aria-label="game">
								🎮
							</span>
						</span>
						<time>11:59</time>
					</div>
				</section>

				<div className="mz-hp-greet" aria-hidden="true">
					<span style={{ left: '7%', top: '20px' }}>
						<img src={avatar1} alt="" />
					</span>
					<span style={{ left: '19%', top: '112px' }} className="right">
						<img src={avatar5} alt="" />
						<i className="mz-hp-bubble me" style={{ fontStyle: 'normal' }}>
							Xin chào!<time>11:59</time>
						</i>
					</span>
					<span style={{ left: '46%', top: '8px' }}>
						<img src={avatar4} alt="" />
						<i className="mz-hp-bubble" style={{ fontStyle: 'normal' }}>
							Hello!<time>11:59</time>
						</i>
					</span>
					<span style={{ left: '73%', top: '64px' }} className="wide">
						<img src={avatar8} alt="" />
					</span>
					<span style={{ right: '5%', top: '150px' }} className="right wide">
						<img src={avatar10} alt="" />
						<i className="mz-hp-bubble me" style={{ fontStyle: 'normal' }}>
							Hallo Freunde<time>11:59</time>
						</i>
					</span>
				</div>

				<h2 className="mz-hp-big">
					Mezon {t('sections.hero.description')} <em>{t('sections.hero.talk')}</em>, <em>{t('sections.hero.play').trim()}</em>{' '}
					{t('sections.hero.and')} <em>{t('sections.hero.hangOut')}</em>.
				</h2>

				<div className="mz-hp-greet low" aria-hidden="true">
					<span style={{ left: '4%', top: '30px' }}>
						<img src={avatar3} alt="" />
						<i className="mz-hp-bubble" style={{ fontStyle: 'normal' }}>
							Bonjour<time>11:59</time>
						</i>
					</span>
					<span style={{ left: '31%', top: '92px' }} className="wide">
						<img src={avatar6} alt="" />
					</span>
					<span style={{ left: '55%', top: '128px' }} className="slim">
						<img src={avatar7} alt="" />
						<i className="mz-hp-bubble me" style={{ fontStyle: 'normal' }}>
							¡Hola!<time>11:59</time>
						</i>
					</span>
					<span style={{ left: '17%', top: '168px' }} className="wide">
						<img src={avatar9} alt="" />
						<i className="mz-hp-bubble" style={{ fontStyle: 'normal' }}>
							こんにちは<time>11:59</time>
						</i>
					</span>
					<span style={{ right: '8%', top: '24px' }} className="wide">
						<img src={avatar2} alt="" />
					</span>
				</div>

				<FeatureBlock
					title={`${t('sections.textChannel.titlesuper')} ${t('sections.textChannel.titlemessage')}`}
					description={`${t('sections.textChannel.description')} ${t('sections.textChannel.description2')}`}
					learnMore={t('sections.textChannel.learnMore')}
					to="/fastmessage"
					imgSrc="https://cdn.komu.vn/landing-page-mezon/messapage.webp"
					imgWidth={1613}
					imgHeight={1265}
				/>

				<FeatureBlock
					className="mz-hp-flip mz-hp-dark"
					title={t('sections.clanDiscover.title')}
					description={t('sections.clanDiscover.description')}
					learnMore={t('sections.clanDiscover.learnMore')}
					to="/clanworld"
					imgSrc="https://cdn.komu.vn/landing-page-mezon/clanpagee.webp"
					imgWidth={1172}
					imgHeight={1060}
				/>

				<FeatureBlock
					title={t('sections.enterpriseIntegrations.title')}
					description={t('sections.enterpriseIntegrations.description')}
					learnMore={t('sections.enterpriseIntegrations.learnMore')}
					to="/integrations"
					imgSrc="https://cdn.komu.vn/landing-page-mezon/integrationn.webp"
					imgWidth={1844}
					imgHeight={2308}
				/>

				<FeatureBlock
					className="mz-hp-flip"
					title={t('sections.communityPayments.title')}
					description={t('sections.communityPayments.description')}
					learnMore={t('sections.communityPayments.learnMore')}
					to="/mezondong"
					imgSrc="https://cdn.komu.vn/landing-page-mezon/payment.webp"
					imgWidth={819}
					imgHeight={1060}
				/>

				<FeatureBlock
					className="mz-hp-last"
					wrapUnder={true}
					title={t('sections.aiAgent.title')}
					description={t('sections.aiAgent.description')}
					learnMore={t('sections.aiAgent.learnMore')}
					to="/aiagent"
					imgSrc="https://cdn.komu.vn/landing-page-mezon/ai-agent.webp"
					imgWidth={990}
					imgHeight={1060}
				/>
			</main>

			<Footer downloadUrl={downloadUrl} />
			<CustomCookieConsent />
		</div>
	);
}

export default MezonPage;
