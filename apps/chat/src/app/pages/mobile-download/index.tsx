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
		<main className="flex min-h-screen items-center justify-center bg-[#0B0E2D] px-4 py-12 text-white">
			<div className="w-full max-w-xl text-center">
				<h1 className="text-3xl font-bold">{t('mobileDownload.title')}</h1>
				<p className="mt-3 text-gray-300">{t('mobileDownload.description')}</p>
				<div className="mt-8 grid gap-6 sm:grid-cols-2">
					{STORES.map((store) => (
						<section key={store.name} className="flex flex-col items-center rounded-2xl border border-white/20 bg-white/5 p-6">
							<h2 className="text-xl font-semibold">{store.name}</h2>
							<p className="mt-1 text-sm text-gray-300">{t(store.devicesKey)}</p>
							<div className="my-6 rounded-lg bg-white p-4">
								<QRCode value={store.url} size={160} title={t('mobileDownload.qrCodeTitle', { store: store.name })} />
							</div>
							<a
								href={store.url}
								className="w-full rounded-lg bg-purple-600 px-4 py-3 font-medium hover:bg-purple-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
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
