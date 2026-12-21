import { LiquidGlassFilterDefs, ToastController } from '@mezon/components';
import { useCustomNavigate, useMezonNavigateEvent } from '@mezon/core';
import { selectIsLogin } from '@mezon/store';
import { MezonUiProvider } from '@mezon/ui';
import { IS_SAFARI } from '@mezon/utils';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Outlet, useLoaderData } from 'react-router-dom';
import { useNotificationDisconnect } from '../hooks/useNotificationManagement';
import type { IAppLoaderData } from '../loaders/appLoader';
import MobileOpenAppGate from './MobileOpenAppGate';
import OpenInDesktopAppPrompt from './OpenInDesktopAppPrompt';

const AppLayout = () => {
	const isLogin = useSelector(selectIsLogin) ?? false;

	useNotificationDisconnect(isLogin);

	useMezonNavigateEvent();

	useEffect(() => {
		if (!IS_SAFARI || typeof document === 'undefined') return;
		document.documentElement.setAttribute('data-mz-safari', 'true');
		return () => {
			document.documentElement.removeAttribute('data-mz-safari');
		};
	}, []);

	return (
		<MezonUiProvider>
			<LiquidGlassFilterDefs />
			<RedirectHandler />
			<ToastController />
			<OpenInDesktopAppPrompt />
			{isLogin && <MobileOpenAppGate />}
			<Outlet />
		</MezonUiProvider>
	);
};

const RedirectHandler = () => {
	const navigate = useCustomNavigate();
	const { redirectTo } = useLoaderData() as IAppLoaderData;

	useEffect(() => {
		if (redirectTo) {
			navigate(redirectTo);
		}
	}, [redirectTo, navigate]);

	return null;
};

export default AppLayout;
