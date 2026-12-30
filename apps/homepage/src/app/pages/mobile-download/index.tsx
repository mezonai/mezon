import { getPlatform } from '@mezon/utils';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-qr-code';

const APP_STORE_URL = 'https://apps.apple.com/vn/app/mezon/id6502750046';
const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.mezon.mobile';
const STORES = [
	{ name: 'App Store', devicesKey: 'mobileDownload.iosDevices', url: APP_STORE_URL },
	{ name: 'Google Play', devicesKey: 'mobileDownload.androidDevices', url: GOOGLE_PLAY_URL }
];

export default function MobileDownload() {
	const { t } = useTranslation('common');

	useEffect(() => {
		if (typeof window === 'undefined') return;

		const { userAgent, platform, maxTouchPoints } = window.navigator;
		const isIPad = /iPad/i.test(userAgent) || platform === 'iPad' || (platform === 'MacIntel' && maxTouchPoints > 1);
		if (isIPad) return;

		const isIOS = /iPhone|iPod/i.test(userAgent);
		const isAndroid = /Android/i.test(userAgent);

		if (isIOS) {
			window.location.href = APP_STORE_URL;
		} else if (isAndroid) {
			window.location.href = GOOGLE_PLAY_URL;
		} else {
			const detectedPlatform = getPlatform();
			if (detectedPlatform === 'iOS') {
				window.location.href = APP_STORE_URL;
			} else if (detectedPlatform === 'Android') {
				window.location.href = GOOGLE_PLAY_URL;
			}
		}
	}, []);

	return (
		<main className="flex min-h-screen items-center justify-center bg-[#F2F3F5] px-4 py-12 text-[#1E1F22]">
			<div className="w-full max-w-xl text-center">
				<h1 className="text-3xl font-bold text-[#1E1F22]">{t('mobileDownload.title')}</h1>
				<p className="mt-3 text-[#1E1F22]/[0.78]">{t('mobileDownload.description')}</p>
				<div className="mt-8 grid gap-6 sm:grid-cols-2">
					{STORES.map((store) => (
						<section
							key={store.name}
							className="flex flex-col items-center rounded-2xl border border-[#1E1F22]/10 bg-[var(--mezon-white)] p-6 shadow-sm"
						>
							<h2 className="text-xl font-semibold text-[#1E1F22]">{store.name}</h2>
							<p className="mt-1 text-sm text-[#1E1F22]/[0.78]">{t(store.devicesKey)}</p>
							<div className="my-6 rounded-xl bg-[var(--mezon-white)] p-4">
								<QRCode value={store.url} size={160} title={t('mobileDownload.qrCodeTitle', { store: store.name })} />
							</div>
							<a
								href={store.url}
								className="w-full rounded-xl border border-[var(--mezon-deep)] bg-[var(--mezon-violet)] px-4 py-3 font-medium text-[var(--mezon-white)] transition-colors hover:bg-[var(--mezon-deep)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[var(--mezon-magenta)]"
							>
								{t('mobileDownload.openStore', { store: store.name })}
							</a>
						</section>
					))}
				</div>
			</div>
		</main>
	);
}
