import { selectIsLogin } from '@mezon/store';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Outlet, useLoaderData } from 'react-router-dom';
import type { IAuthLoaderData } from '../loader/authLoader';
import { redirectToChatLogin, resolveReturnToFromRedirectUrl } from '../utils/authRedirect';

const ProtectedRoutes = () => {
	const { isLogin: isLoginLoader, redirect } = useLoaderData() as IAuthLoaderData;
	const isLoginStore = useSelector(selectIsLogin);
	const isLogin = isLoginLoader && isLoginStore;

	useEffect(() => {
		if (!isLogin) {
			redirectToChatLogin(resolveReturnToFromRedirectUrl(redirect));
		}
	}, [isLogin, redirect]);

	if (!isLogin) {
		return null;
	}
	return <Outlet />;
};

export default ProtectedRoutes;
