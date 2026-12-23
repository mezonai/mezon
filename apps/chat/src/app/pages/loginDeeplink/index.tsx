import { mezonMarkOnDark } from '@mezon/assets';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

export default function LoginDeeplinkPage() {
	const { t } = useTranslation('common');
	const { loginId } = useParams();

	const openApp = () => {
		if (!loginId) {
			return;
		}
		try {
			window.location.href = `mezon.ai://login/${encodeURIComponent(loginId)}`;
		} catch (e) {
			console.error('log  => login deeplink open app error', e);
		}
	};

	return (
		<div className="min-h-screen relative overflow-hidden flex items-center justify-center bg-cover bg-center bg-theme-primary p-4">
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
			<div className="mz-glass-modal relative z-10 bg-theme-setting-primary border-theme-primary text-theme-primary rounded-2xl p-6 w-full max-w-[440px] flex flex-col items-center shadow-xl">
				<div className="flex items-center justify-center mb-4 w-12 h-12 rounded-xl bg-[#1e1f26] border border-theme-primary">
					<img src={mezonMarkOnDark} alt="Mezon" className="w-7 h-7" />
				</div>

				<p className="text-center text-base mb-5 text-theme-primary-active">{t('login.qr.openToConfirm')}</p>

				<button
					onClick={openApp}
					className="text-white w-full py-[10px] text-base font-medium rounded-md btn-primary btn-primary-hover cursor-pointer"
				>
					{t('login.qr.openApp')}
				</button>
			</div>
		</div>
	);
}
