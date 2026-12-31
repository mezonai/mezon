import { mezonLogoOnDark, mezonLogoOnLight } from '@mezon/assets';
import { getApplicationDetail, selectAppDetail, useAppDispatch } from '@mezon/store';
import { IS_MOBILE } from '@mezon/utils';
import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLoaderData, useParams } from 'react-router-dom';
import Button from '../../components/controls/Button';
import { useAppearance } from '../../context/AppearanceContext';
import type { IAuthLoaderData } from '../../loader/authLoader';
import { redirectToChatLogin, resolveReturnToFromRedirectUrl } from '../../utils/authRedirect';
import ModalAddApp from './ModalAddApp';
import ModalAddBot from './ModalAddBot';
import ModalTry from './ModalTry';
import HeaderModal from './components/HeaderModal';

const Install: React.FC = () => {
	const { isLogin, redirect } = useLoaderData() as IAuthLoaderData;
	const { applicationId, modalType } = useParams();
	const MODAL_TYPE = {
		BOT: 'bot',
		APP: 'app'
	} as const;

	const dispatch = useAppDispatch();
	const appDetail = useSelector(selectAppDetail);
	const [openModalAdd, setOpenModalAdd] = useState(false);
	const [isRedirect, setIsRedirect] = useState(false);
	const handleOpenModalAdd = useCallback(() => {
		setOpenModalAdd(!openModalAdd);
	}, [openModalAdd]);

	const [openModalTry, setOpenModalTry] = useState(false);
	const handleOpenModalTry = useCallback(() => {
		setOpenModalTry(!openModalTry);
	}, [openModalTry]);

	const { isDarkMode } = useAppearance();

	const navigateDeeplinkMobile = (applicationId: string) => {
		try {
			window.location.href = `mezon.ai://bot/install/${encodeURIComponent(applicationId)}`;
		} catch (e) {
			console.error('log  => navigateDeeplinkMobile error', e);
		}
	};

	useEffect(() => {
		if (applicationId) {
			if (IS_MOBILE) {
				navigateDeeplinkMobile(applicationId);
			}
			dispatch(getApplicationDetail({ appId: applicationId }));
		}
		const timer = setTimeout(() => setIsRedirect(true), 400);
		return () => clearTimeout(timer);
	}, [applicationId, dispatch]);

	useEffect(() => {
		if (!isLogin && isRedirect) {
			redirectToChatLogin(resolveReturnToFromRedirectUrl(redirect));
		}
	}, [isLogin, isRedirect, redirect]);

	if (!isLogin && isRedirect) {
		return null;
	}

	return (
		<div className="relative flex min-h-dvh items-center justify-center bg-bgLightSecondary px-4 py-14 text-textPrimaryLight dark:bg-bgTertiary dark:text-white sm:py-12">
			<img src={isDarkMode ? mezonLogoOnDark : mezonLogoOnLight} alt="Mezon" className="absolute left-5 top-5 h-5 w-auto" />

			<main className="w-full max-w-md rounded-lg border border-borderLightTabs bg-white shadow-sm dark:border-borderDivider dark:bg-bgPrimary">
				{!openModalAdd && !openModalTry && (
					<div className="p-6">
						<HeaderModal
							name={appDetail?.appname}
							logo={appDetail?.applogo}
							description={modalType === MODAL_TYPE.BOT ? 'External bot' : 'External application'}
						/>
						<Button onClick={handleOpenModalAdd} className="mt-6 w-full font-medium">
							Add to clan
						</Button>
					</div>
				)}
				{openModalAdd && (
					<>
						{modalType === MODAL_TYPE.BOT && <ModalAddBot handleOpenModal={handleOpenModalAdd} applicationId={applicationId || ''} />}
						{modalType === MODAL_TYPE.APP && <ModalAddApp handleOpenModal={handleOpenModalAdd} applicationId={applicationId || ''} />}
						{modalType !== MODAL_TYPE.BOT && modalType !== MODAL_TYPE.APP && (
							<p className="p-6 text-center text-colorDanger dark:text-colorTextError">Invalid modal type: {modalType}</p>
						)}
					</>
				)}
				{openModalTry && <ModalTry nameApp={appDetail?.appname} handleOpenModal={handleOpenModalTry} />}
			</main>
		</div>
	);
};

export default Install;
