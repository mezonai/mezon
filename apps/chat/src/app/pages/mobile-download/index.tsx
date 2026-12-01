import { getPlatform } from '@mezon/utils';
import { useEffect } from 'react';
import QRCode from 'react-qr-code';

const APP_STORE_URL = 'https://apps.apple.com/vn/app/mezon/id6502750046';
const GOOGLE_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.mezon.mobile';
const STORES = [
	{ name: 'App Store', devices: 'iPhone and iPad', url: APP_STORE_URL },
	{ name: 'Google Play', devices: 'Android', url: GOOGLE_PLAY_URL }
];

export default function MobileDownload() {
	useEffect(() => {
		const userAgent = typeof window !== 'undefined' ? window.navigator.userAgent || '' : '';
		const isIOS = /iPhone|iPad|iPod/i.test(userAgent);
		const isAndroid = /Android/i.test(userAgent);

		if (isIOS) {
			window.location.href = APP_STORE_URL;
		} else if (isAndroid) {
			window.location.href = GOOGLE_PLAY_URL;
		} else {
			const platform = getPlatform();
			if (platform === 'iOS') {
				window.location.href = APP_STORE_URL;
			} else if (platform === 'Android') {
				window.location.href = GOOGLE_PLAY_URL;
			}
		}
	}, []);

	return (
		<main className="flex min-h-screen items-center justify-center bg-[#0B0E2D] px-4 py-12 text-white">
			<div className="w-full max-w-xl text-center">
				<h1 className="text-3xl font-bold">Download Mezon for mobile</h1>
				<p className="mt-3 text-gray-300">Scan a QR code with your phone or choose your app store below.</p>
				<div className="mt-8 grid gap-6 sm:grid-cols-2">
					{STORES.map((store) => (
						<section key={store.name} className="flex flex-col items-center rounded-2xl border border-white/20 bg-white/5 p-6">
							<h2 className="text-xl font-semibold">{store.name}</h2>
							<p className="mt-1 text-sm text-gray-300">{store.devices}</p>
							<div className="my-6 rounded-lg bg-white p-4">
								<QRCode value={store.url} size={160} title={`Download Mezon from ${store.name}`} />
							</div>
							<a
								href={store.url}
								className="w-full rounded-lg bg-purple-600 px-4 py-3 font-medium hover:bg-purple-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
							>
								Open {store.name}
							</a>
						</section>
					))}
				</div>
			</div>
		</main>
	);
}
