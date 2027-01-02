import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { isClanDetailPathname } from '../clanDetailRoute';
import { readCookieConsent, saveCookieConsent } from '../cookieConsent';
import './cookieConsent.css';

interface CustomCookieConsentProps {
	useNativePolicyLink?: boolean;
}

export default function CustomCookieConsent({ useNativePolicyLink = false }: CustomCookieConsentProps) {
	const location = useLocation();
	const isClanDetailPage = isClanDetailPathname(location.pathname);
	const [visible, setVisible] = useState(false);
	const [openSettings, setOpenSettings] = useState(false);
	const [marketingChecked, setMarketingChecked] = useState(false);
	const [statisticsChecked, setStatisticsChecked] = useState(false);

	useEffect(() => {
		if (readCookieConsent() === null) {
			setVisible(true);
		}
	}, []);

	const handleAccept = () => {
		saveCookieConsent('accepted');
		setVisible(false);
	};

	const handleReject = () => {
		saveCookieConsent('rejected');
		setVisible(false);
	};

	const handleSaveSettings = () => {
		saveCookieConsent({ statistics: statisticsChecked, marketing: marketingChecked });
		setVisible(false);
	};

	const handleSettings = () => {
		setOpenSettings(true);
	};

	const handleBack = () => {
		setOpenSettings(false);
	};

	const handlePolicyClick = () => {
		setOpenSettings(false);
	};

	const policyLinkClass =
		'text-[var(--mezon-violet,#882BDA)] underline decoration-[var(--mezon-violet,#882BDA)] underline-offset-2 hover:text-[var(--mezon-deep,#5C0F97)] font-medium';
	const policyLink = useNativePolicyLink ? (
		<a href="/privacy-policy#cookies" className={policyLinkClass} onClick={handlePolicyClick}>
			Cookie Policy
		</a>
	) : (
		<Link to="/privacy-policy#cookies" className={policyLinkClass} onClick={handlePolicyClick}>
			Cookie Policy
		</Link>
	);

	if (!visible) return null;

	return (
		<div
			data-testid="cookie-consent-box"
			data-page={isClanDetailPage ? 'clan-detail' : undefined}
			className="mz-hp-cookie-box z-[70] bg-[#FFFFFF] text-[#1E1F22] rounded-2xl shadow-xl border border-[#1E1F22]/15 px-2.5 pt-2.5 pb-0 sm:px-6 sm:pt-6 sm:pb-0 sm:max-w-sm sm:w-[calc(100vw-48px)] overflow-y-auto text-[12px] sm:text-[15px] leading-[16px] sm:leading-relaxed flex flex-col gap-1.5 sm:gap-4"
		>
			{openSettings ? (
				<>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={handleBack}
							className="text-[var(--mezon-violet,#882BDA)] hover:text-[var(--mezon-deep,#5C0F97)] font-semibold text-lg px-2"
							aria-label="Back"
						>
							&#8592;
						</button>
						<span className="font-semibold text-[16px] sm:text-lg text-[#1E1F22]">Cookies settings</span>
					</div>
					<div className="text-[#1E1F22]/[0.78]">
						Please choose your settings for this site below. You can allow or deny non essential cookies.
					</div>
					<div className="border-b border-[#1E1F22]/15 py-2.5 sm:py-3">
						<div className="font-semibold text-[14px] sm:text-[15px] text-[#1E1F22]">Essential</div>
						<div className="text-[13px] sm:text-[14px] text-[#1E1F22]/[0.78]">
							Please see the list of essential cookies in our {policyLink}
						</div>
						<div className="flex items-center mt-2">
							<span className="text-[12px] sm:text-[13px] text-[#1E1F22]/[0.78] mr-2">Always active</span>
							<input type="checkbox" checked disabled className="accent-[var(--mezon-violet,#882BDA)]" />
						</div>
					</div>
					<div className="border-b border-[#1E1F22]/15 py-2.5 sm:py-3">
						<div className="font-semibold text-[14px] sm:text-[15px] text-[#1E1F22]">Marketing/Tracking</div>
						<div className="text-[13px] sm:text-[14px] text-[#1E1F22]/[0.78]">
							Please see the list of marketing/tracking cookies in our {policyLink}
						</div>
						<div className="flex items-center mt-2">
							<input
								type="checkbox"
								aria-label="Marketing/Tracking"
								checked={marketingChecked}
								onChange={() => setMarketingChecked((v) => !v)}
								className="peer relative h-4 w-8 cursor-pointer appearance-none rounded-lg bg-[#1E1F22]/50 transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full after:bg-[#FFFFFF] after:border after:border-[#1E1F22]/50 after:transition-all checked:bg-[var(--mezon-violet,#882BDA)] checked:after:left-4 checked:after:border-transparent hover:bg-[#1E1F22]/65 checked:hover:bg-[var(--mezon-deep,#5C0F97)]"
							/>
						</div>
					</div>
					<div className="py-2.5 sm:py-3">
						<div className="font-semibold text-[14px] sm:text-[15px] text-[#1E1F22]">Statistics</div>
						<div className="text-[13px] sm:text-[14px] text-[#1E1F22]/[0.78]">
							Please see the list of statistics cookies in our {policyLink}
						</div>
						<div className="flex items-center mt-2">
							<input
								type="checkbox"
								aria-label="Statistics"
								checked={statisticsChecked}
								onChange={() => setStatisticsChecked((v) => !v)}
								className="peer relative h-4 w-8 cursor-pointer appearance-none rounded-lg bg-[#1E1F22]/50 transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full after:bg-[#FFFFFF] after:border after:border-[#1E1F22]/50 after:transition-all checked:bg-[var(--mezon-violet,#882BDA)] checked:after:left-4 checked:after:border-transparent hover:bg-[#1E1F22]/65 checked:hover:bg-[var(--mezon-deep,#5C0F97)]"
							/>
						</div>
					</div>
					<div className="sticky bottom-0 z-10 -mx-2.5 px-2.5 pt-1 pb-2.5 sm:-mx-6 sm:px-6 sm:pt-2 sm:pb-6 bg-[#FFFFFF] flex items-center justify-center gap-3 sm:gap-4 shrink-0">
						<button
							type="button"
							onClick={handleReject}
							className="w-full max-w-[200px] bg-[#FFFFFF] text-[#1E1F22] border border-[#1E1F22] rounded-full px-3.5 py-2 font-medium text-[13px] sm:text-[15px] hover:bg-[#DCDDE0] transition-colors duration-[330ms]"
						>
							Reject all
						</button>
						<button
							type="button"
							onClick={handleSaveSettings}
							className="w-full max-w-[200px] bg-[var(--mezon-violet,#882BDA)] text-[#FFFFFF] border border-[var(--mezon-deep,#5C0F97)] rounded-full px-3.5 py-2 font-medium text-[13px] sm:text-[15px] hover:bg-[var(--mezon-deep,#5C0F97)] transition-colors duration-[330ms]"
						>
							Save settings
						</button>
					</div>
				</>
			) : (
				<>
					<div className="font-semibold text-[13px] sm:text-[20px] text-[#1E1F22]">Cookies</div>
					<div className="text-[#1E1F22]/[0.78]">
						We use cookies to provide a better experience. Click <b className="text-[#1E1F22]">Accept all</b> to agree to the storing of
						all cookies, or{' '}
						<button
							type="button"
							className="text-[var(--mezon-violet,#882BDA)] underline decoration-[var(--mezon-violet,#882BDA)] underline-offset-2 hover:text-[var(--mezon-deep,#5C0F97)] font-medium"
							onClick={handleSettings}
						>
							Settings
						</button>{' '}
						to manage your preferences. If you choose <b className="text-[#1E1F22]">Reject all</b>, we will only use necessary cookies. To
						learn more, please read our {policyLink}.
					</div>
					<div className="sticky bottom-0 z-10 -mx-2.5 px-2.5 pt-0.5 pb-2.5 sm:-mx-6 sm:px-6 sm:pt-2 sm:pb-6 bg-[#FFFFFF] flex items-center justify-center gap-2 sm:gap-4 shrink-0">
						<button
							type="button"
							onClick={handleReject}
							className="w-full max-w-[200px] bg-[#FFFFFF] text-[#1E1F22] border border-[#1E1F22] rounded-full px-3 py-1.5 sm:px-4 sm:py-2 font-medium text-[12px] sm:text-[15px] hover:bg-[#DCDDE0] transition-colors duration-[330ms]"
						>
							Reject all
						</button>
						<button
							type="button"
							onClick={handleAccept}
							className="w-full max-w-[200px] bg-[var(--mezon-violet,#882BDA)] text-[#FFFFFF] border border-[var(--mezon-deep,#5C0F97)] rounded-full px-3 py-1.5 sm:px-4 sm:py-2 font-medium text-[12px] sm:text-[15px] hover:bg-[var(--mezon-deep,#5C0F97)] transition-colors duration-[330ms]"
						>
							Accept all
						</button>
					</div>
				</>
			)}
		</div>
	);
}
