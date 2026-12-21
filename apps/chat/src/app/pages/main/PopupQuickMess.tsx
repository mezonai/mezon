import { useHandlePopupQuickMess } from '@mezon/core';
import { WINDOW_EVENTS } from '@mezon/transport';
import { memo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

const PopupQuickMess = memo(() => {
	const { t } = useTranslation('common');
	const { handleClosePopupQuickMess } = useHandlePopupQuickMess();

	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Enter') {
				setTimeout(() => {
					handleClosePopupQuickMess();
				}, 100);
			}
		};

		window.addEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);

		return () => {
			window.removeEventListener(WINDOW_EVENTS.keyDown, handleKeyDown);
		};
	}, []);
	return (
		<div className="justify-center items-center flex overflow-x-hidden overflow-y-auto fixed inset-0 z-50 outline-none focus:outline-none bg-black bg-opacity-80 bg-modal-overlay dark:text-white text-black hide-scrollbar overflow-hidden">
			<div className="relative w-full max-w-[440px] sm:h-auto undefined">
				<div className="mz-glass-modal dark:bg-bgPrimary bg-white rounded-xl overflow-hidden">
					<div className="p-5 text-center space-y-7">
						<h4 className="font-semibold">{t('quickMess.title')}</h4>
						<p className="dark:text-contentTertiary text-colorTextLightMode">{t('quickMess.message')}</p>
					</div>
					<div className="bg-theme-setting-nav p-4">
						<p
							onClick={handleClosePopupQuickMess}
							className="text-white bg-primary hover:bg-opacity-80 rounded p-2 text-center text-sm font-semibold cursor-pointer"
						>
							{t('quickMess.button')}
						</p>
					</div>
				</div>
			</div>
		</div>
	);
});

export default PopupQuickMess;
