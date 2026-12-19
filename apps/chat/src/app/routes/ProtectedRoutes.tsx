import { selectIsLogin } from '@mezon/store';
import { buildLoginPath } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLoaderData, useLocation, useNavigate } from 'react-router-dom';
import type { IAuthLoaderData } from '../loaders/authLoader';
import { attemptChannelAppBeforeLogin, getMobileChannelPath } from '../utils/channelDeeplink';

const MobileChannelLoginRedirect = ({ path, loginPath }: { path: string; loginPath: string }) => {
	const navigate = useNavigate();
	useEffect(() => attemptChannelAppBeforeLogin(path, () => navigate(loginPath, { replace: true })), [path, loginPath, navigate]);
	return null;
};

const ProtectedRoutes = () => {
	const { isLogin: isLoginLoader } = useLoaderData() as IAuthLoaderData;
	const isLoginStore = useSelector(selectIsLogin);
	const isLogin = isLoginLoader && isLoginStore;
	const { pathname, search, hash } = useLocation();
	const hasLoggedInRef = useRef(false);

	useEffect(() => {
		if (isLogin) hasLoggedInRef.current = true;
	}, [isLogin]);

	if (!isLogin) {
		const requestedPath = hasLoggedInRef.current ? null : `${pathname}${search}${hash}`;
		const loginPath = buildLoginPath(requestedPath);
		const channelPath = getMobileChannelPath(pathname);
		if (channelPath) return <MobileChannelLoginRedirect path={channelPath} loginPath={loginPath} />;
		return <Navigate to={loginPath} replace />;
	}
	return <Outlet />;
};

export default ProtectedRoutes;
