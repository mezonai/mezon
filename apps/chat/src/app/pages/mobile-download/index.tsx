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
		<main className="relative overflow-hidden flex min-h-screen items-center justify-center bg-theme-primary px-4 py-12 text-theme-primary">
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
			<div className="relative z-10 w-full max-w-xl text-center">
				<h1 className="text-3xl font-bold text-theme-primary-active">{t('mobileDownload.title')}</h1>
				<p className="mt-3 text-theme-muted">{t('mobileDownload.description')}</p>
				<div className="mt-8 grid gap-6 sm:grid-cols-2">
					{STORES.map((store) => (
						<section
							key={store.name}
							className="mz-glass-modal flex flex-col items-center rounded-2xl border border-theme-primary bg-theme-setting-primary p-6 shadow-xl"
						>
							<h2 className="text-xl font-semibold text-theme-primary-active">{store.name}</h2>
							<p className="mt-1 text-sm text-theme-muted">{t(store.devicesKey)}</p>
							<div className="my-6 rounded-xl bg-white p-4">
								<QRCode value={store.url} size={160} title={t('mobileDownload.qrCodeTitle', { store: store.name })} />
							</div>
							<a
								href={store.url}
								className="btn-primary btn-primary-hover w-full rounded-xl px-4 py-3 font-medium text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--mz-orbit,white)]"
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
