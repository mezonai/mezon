import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const COOKIE_NAME = 'mezon_cookie_consent';

const setCookie = (name: string, value: string, days = 365) => {
	const expires = new Date(Date.now() + days * 864e5).toUTCString();
	document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/`;
};

export default function CustomCookieConsent() {
	const [visible, setVisible] = useState(false);
	const [openSettings, setOpenSettings] = useState(false);
	const [marketingChecked, setMarketingChecked] = useState(false);
	const [statisticsChecked, setStatisticsChecked] = useState(false);

	useEffect(() => {
		const hasConsent = document.cookie.split('; ').find((row) => row.startsWith(`${COOKIE_NAME}=`));
		if (!hasConsent) {
			setVisible(true);
		}
	}, []);

	const handleAccept = () => {
		setCookie(COOKIE_NAME, 'accepted');
		setVisible(false);
	};

	const handleReject = () => {
		setCookie(COOKIE_NAME, 'rejected');
		setVisible(false);
	};

	const handleSettings = () => {
		setOpenSettings(true);
	};

	const handleBack = () => {
		setOpenSettings(false);
	};

	if (!visible) return null;

	return (
		<div
			data-testid="cookie-consent-box"
			className="mz-hp-cookie-box fixed left-2 right-2 bottom-2 sm:left-6 sm:right-auto sm:bottom-6 z-[70] bg-[#FFFFFF] text-[#1E1F22] rounded-2xl shadow-xl border border-[#1E1F22]/15 p-2.5 sm:p-6 sm:max-w-sm sm:w-[calc(100vw-48px)] max-h-[calc(100vh-96px)] overflow-y-auto text-[12px] sm:text-[15px] leading-[16px] sm:leading-relaxed flex flex-col gap-1.5 sm:gap-4"
		>
			{openSettings ? (
				<>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={handleBack}
							className="text-[var(--mezon-violet)] hover:text-[var(--mezon-deep)] font-semibold text-lg px-2"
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
							Please see the list of essential cookies in our{' '}
							<Link
								to="/privacy-policy#cookies"
								className="text-[var(--mezon-violet)] underline decoration-[var(--mezon-violet)] underline-offset-2 hover:text-[var(--mezon-deep)] font-medium"
							>
								Cookie Policy
							</Link>
						</div>
						<div className="flex items-center mt-2">
							<span className="text-[12px] sm:text-[13px] text-[#1E1F22]/[0.78] mr-2">Always active</span>
							<input type="checkbox" checked disabled className="accent-[var(--mezon-violet)]" />
						</div>
					</div>
					<div className="border-b border-[#1E1F22]/15 py-2.5 sm:py-3">
						<div className="font-semibold text-[14px] sm:text-[15px] text-[#1E1F22]">Marketing/Tracking</div>
						<div className="text-[13px] sm:text-[14px] text-[#1E1F22]/[0.78]">
							Please see the list of marketing/tracking cookies in our{' '}
							<Link
								to="/privacy-policy#cookies"
								className="text-[var(--mezon-violet)] underline decoration-[var(--mezon-violet)] underline-offset-2 hover:text-[var(--mezon-deep)] font-medium"
							>
								Cookie Policy
							</Link>
						</div>
						<div className="flex items-center mt-2">
							<input
								type="checkbox"
								checked={marketingChecked}
								onChange={() => setMarketingChecked((v) => !v)}
								className="peer relative h-4 w-8 cursor-pointer appearance-none rounded-lg bg-[#1E1F22]/25 transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full after:bg-[#FFFFFF] after:border after:border-[#1E1F22]/30 after:transition-all checked:bg-[var(--mezon-violet)] checked:after:left-4 checked:after:border-transparent hover:bg-[#1E1F22]/35 checked:hover:bg-[var(--mezon-deep)]"
							/>
						</div>
					</div>
					<div className="py-2.5 sm:py-3">
						<div className="font-semibold text-[14px] sm:text-[15px] text-[#1E1F22]">Statistics</div>
						<div className="text-[13px] sm:text-[14px] text-[#1E1F22]/[0.78]">
							Please see the list of statistics cookies in our{' '}
							<Link
								to="/privacy-policy#cookies"
								className="text-[var(--mezon-violet)] underline decoration-[var(--mezon-violet)] underline-offset-2 hover:text-[var(--mezon-deep)] font-medium"
							>
								Cookie Policy
							</Link>
						</div>
						<div className="flex items-center mt-2">
							<input
								type="checkbox"
								checked={statisticsChecked}
								onChange={() => setStatisticsChecked((v) => !v)}
								className="peer relative h-4 w-8 cursor-pointer appearance-none rounded-lg bg-[#1E1F22]/25 transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full after:bg-[#FFFFFF] after:border after:border-[#1E1F22]/30 after:transition-all checked:bg-[var(--mezon-violet)] checked:after:left-4 checked:after:border-transparent hover:bg-[#1E1F22]/35 checked:hover:bg-[var(--mezon-deep)]"
							/>
						</div>
					</div>
					<div className="flex items-center justify-center gap-3 sm:gap-4 mt-1 sm:mt-2">
						<button
							type="button"
							onClick={handleReject}
							className="w-full max-w-[200px] bg-[#FFFFFF] text-[#1E1F22] border border-[#1E1F22] rounded-full px-3.5 py-2 font-medium text-[13px] sm:text-[15px] hover:bg-[#DCDDE0] transition-colors duration-[330ms]"
						>
							Reject all
						</button>
						<button
							type="button"
							onClick={handleAccept}
							className="w-full max-w-[200px] bg-[var(--mezon-violet)] text-[#FFFFFF] border border-[var(--mezon-deep)] rounded-full px-3.5 py-2 font-medium text-[13px] sm:text-[15px] hover:bg-[var(--mezon-deep)] transition-colors duration-[330ms]"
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
							className="text-[var(--mezon-violet)] underline decoration-[var(--mezon-violet)] underline-offset-2 hover:text-[var(--mezon-deep)] font-medium"
							onClick={handleSettings}
						>
							Settings
						</button>{' '}
						to manage your preferences. If you choose <b className="text-[#1E1F22]">Reject all</b>, we will only use necessary cookies. To
						learn more, please read our{' '}
						<Link
							to="/privacy-policy#cookies"
							className="text-[var(--mezon-violet)] underline decoration-[var(--mezon-violet)] underline-offset-2 hover:text-[var(--mezon-deep)] font-medium"
						>
							Cookie Policy
						</Link>
						.
					</div>
					<div className="flex items-center justify-center gap-2 sm:gap-4 mt-0.5 sm:mt-2">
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
							className="w-full max-w-[200px] bg-[var(--mezon-violet)] text-[#FFFFFF] border border-[var(--mezon-deep)] rounded-full px-3 py-1.5 sm:px-4 sm:py-2 font-medium text-[12px] sm:text-[15px] hover:bg-[var(--mezon-deep)] transition-colors duration-[330ms]"
						>
							Accept all
						</button>
					</div>
				</>
			)}
		</div>
	);
}
