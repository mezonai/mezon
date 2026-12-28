import { mezonLogoOnDark } from '@mezon/assets';
import { generateE2eId } from '@mezon/utils';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';
import { Link } from 'react-router-dom';
import { useDesktopDownload } from '../../../hooks/useDesktopDownload';
import { APP_STORE_URL, ChevIcon, DownIcon, GOOGLE_PLAY_URL, resolveAppDownloadHref } from '../icons';

interface FooterProps {
	downloadUrl: string | undefined;
}

const Footer = ({ downloadUrl }: FooterProps) => {
	const { downloadUrl: resolvedDownloadUrl, downloadLinks, onDownloadClick } = useDesktopDownload();
	const { t } = useTranslation('homepage');
	const [isOpen, setIsOpen] = useState(false);
	const dropdownRef = useRef<HTMLDivElement>(null);
	const scanQRmobile = typeof window !== 'undefined' ? `${window.location.origin}/mobile-download` : 'https://mezon.ai/mobile-download';
	const appDownload = resolveAppDownloadHref(downloadUrl ?? resolvedDownloadUrl);
	const copyrightText = t('footer.copyright').replace('2024', String(new Date().getFullYear()));

	const trackFooterDownloadEvent = (platform: string, downloadType: string) => {
		if (typeof window !== 'undefined' && typeof (window as Window & { gtag?: (...args: unknown[]) => void }).gtag !== 'undefined') {
			(window as Window & { gtag?: (...args: unknown[]) => void }).gtag?.('event', 'download_click', {
				event_category: 'Footer Downloads',
				event_label: platform,
				download_type: downloadType,
				custom_parameter_1: 'mezon_footer'
			});
		}
	};

	useEffect(() => {
		if (!isOpen) return;
		const handleClickOutside = (event: MouseEvent) => {
			if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
				setIsOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsOpen(false);
			}
		};
		document.addEventListener('mousedown', handleClickOutside);
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [isOpen]);

	return (
		<footer className="mz-hp-foot">
			<div>
				<div className="mz-hp-cols">
					<div className="mz-hp-logo">
						<img src={mezonLogoOnDark} alt="Mezon" />
						<a
							className="mz-hp-btn mz-hp-btn-main"
							href={appDownload.href}
							target="_blank"
							rel="noopener noreferrer"
							onClick={(event) => {
								if (appDownload.isLinux) {
									onDownloadClick(event);
								}
								trackFooterDownloadEvent(appDownload.label, appDownload.type);
							}}
						>
							<span>{t('footer.getTheApp')}</span>
							<DownIcon />
						</a>
					</div>

					<div>
						<h3>Platform</h3>
						<ul>
							<li>
								<Link to="/about">About</Link>
							</li>
							<li>
								<a href="https://mezon.ai/blogs/" target="_blank" rel="noreferrer">
									Blog
								</a>
							</li>
							<li>
								<a href="https://mezon.ai/developers" target="_blank" rel="noreferrer">
									{t('footer.links.developerApi')}
								</a>
							</li>
						</ul>
					</div>

					<div>
						<h3>Resources</h3>
						<ul>
							<li>
								<a href="https://github.com/mezonai/mezon" target="_blank" rel="noreferrer">
									GitHub
								</a>
							</li>
							<li>
								<a href="https://mezon.ai/docs/user/account-and-personalization" target="_blank" rel="noreferrer">
									User Docs
								</a>
							</li>
							<li>
								<a href="https://mezon.ai/docs/user/bots-and-apps" target="_blank" rel="noreferrer">
									Developer Docs
								</a>
							</li>
						</ul>
					</div>

					<div>
						<h3>Company</h3>
						<ul>
							<li>
								<Link to="/brand-center">Brand Center</Link>
							</li>
							<li>
								<Link to="/contact-us">Contact</Link>
							</li>
							<li>
								<a href="https://mezon.ai/clans/" target="_blank" rel="noreferrer">
									Mezon Clan
								</a>
							</li>
						</ul>
					</div>

					<div>
						<h3>Legal</h3>
						<ul>
							<li>
								<Link to="/privacy-policy">Privacy Policy</Link>
							</li>
							<li>
								<Link to="/terms-of-service">Terms of Service</Link>
							</li>
						</ul>
					</div>
				</div>

				<div className="mz-hp-get">
					<div className="mz-hp-qr">
						<QRCode value={scanQRmobile} size={88} level="M" bgColor="#FFFFFF" fgColor="#1E1F22" />
					</div>

					<a
						className="mz-hp-store"
						href={APP_STORE_URL}
						target="_blank"
						rel="noreferrer"
						onClick={() => trackFooterDownloadEvent('iOS', 'App Store')}
					>
						<span>App Store</span>
					</a>

					<a
						className="mz-hp-store"
						href={GOOGLE_PLAY_URL}
						target="_blank"
						rel="noreferrer"
						onClick={() => trackFooterDownloadEvent('Android', 'Google Play')}
					>
						<span>Google Play</span>
					</a>

					<div className="mz-hp-store-wrap" ref={dropdownRef}>
						<button type="button" className="mz-hp-store" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
							<span>Desktop</span>
							<ChevIcon />
						</button>

						{isOpen && (
							<div className="mz-hp-store-menu" role="menu">
								<a
									role="menuitem"
									className="mz-hp-hero-dropdown-item"
									href={downloadLinks.windows}
									target="_blank"
									rel="noreferrer"
									onClick={() => {
										trackFooterDownloadEvent('Windows', 'Microsoft Store');
										setIsOpen(false);
									}}
								>
									<span>Windows</span>
								</a>
								<a
									role="menuitem"
									className="mz-hp-hero-dropdown-item"
									href={downloadLinks.macos}
									target="_blank"
									rel="noreferrer"
									onClick={() => {
										trackFooterDownloadEvent('macOS', 'App Store');
										setIsOpen(false);
									}}
								>
									<span>macOS</span>
								</a>
								<a
									role="menuitem"
									className="mz-hp-hero-dropdown-item"
									href={downloadLinks.linux}
									target="_blank"
									rel="noreferrer"
									onClick={(event) => {
										onDownloadClick(event);
										trackFooterDownloadEvent('Linux', 'DEB Package');
										setIsOpen(false);
									}}
								>
									<span>Linux</span>
								</a>
							</div>
						)}
					</div>
				</div>

				<div className="mz-hp-end">
					<span data-e2e={generateE2eId('homepage.footer.text.copyright')}>{copyrightText}</span>
					<div className="mz-hp-soc">
						<a href="https://www.facebook.com/mezonworld" target="_blank" rel="noreferrer" aria-label="Facebook">
							<svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true">
								<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
							</svg>
						</a>
						<a href="https://github.com/mezonai/mezon" target="_blank" rel="noreferrer" aria-label="GitHub">
							<svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
								<path d="M10 0c5.523 0 10 4.59 10 10.253 0 4.529-2.862 8.371-6.833 9.728-.507.101-.687-.219-.687-.492 0-.338.012-1.442.012-2.814 0-.956-.32-1.58-.679-1.898 2.227-.254 4.567-1.121 4.567-5.059 0-1.12-.388-2.034-1.03-2.752.104-.259.447-1.302-.098-2.714 0 0-.838-.275-2.747 1.051A9.4 9.4 0 0 0 10 4.958a9.4 9.4 0 0 0-2.503.345C5.586 3.977 4.746 4.252 4.746 4.252c-.543 1.412-.2 2.455-.097 2.714-.639.718-1.03 1.632-1.03 2.752 0 3.928 2.335 4.808 4.556 5.067-.286.256-.545.708-.635 1.371-.57.262-2.018.715-2.91-.852 0 0-.529-.985-1.533-1.057 0 0-.975-.013-.068.623 0 0 .655.315 1.11 1.5 0 0 .587 1.83 3.369 1.21.005.857.014 1.665.014 1.909 0 .271-.184.588-.683.493C2.865 18.627 0 14.783 0 10.253 0 4.59 4.478 0 10 0" />
							</svg>
						</a>
						<a href="https://www.linkedin.com/company/mezon-ai" target="_blank" rel="noreferrer" aria-label="LinkedIn">
							<svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true">
								<path d="M22 3.47v17.06A1.47 1.47 0 0 1 20.53 22H3.47A1.47 1.47 0 0 1 2 20.53V3.47A1.47 1.47 0 0 1 3.47 2h17.06A1.47 1.47 0 0 1 22 3.47M7.882 9.648h-2.94v9.412h2.94zm.265-3.235a1.694 1.694 0 0 0-1.682-1.706h-.053a1.706 1.706 0 0 0 0 3.412 1.694 1.694 0 0 0 1.735-1.653zm10.912 6.93c0-2.83-1.8-3.93-3.588-3.93a3.35 3.35 0 0 0-2.977 1.517h-.082V9.647H9.647v9.412h2.941v-5.006a1.953 1.953 0 0 1 1.765-2.106h.112c.935 0 1.63.588 1.63 2.07v5.042h2.94z" />
							</svg>
						</a>
					</div>
				</div>
			</div>
		</footer>
	);
};

export default Footer;
