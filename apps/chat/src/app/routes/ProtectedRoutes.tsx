import { selectIsLogin } from '@mezon/store';
import { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLoaderData, useLocation, useNavigate } from 'react-router-dom';
import type { IAuthLoaderData } from '../loaders/authLoader';
import { attemptChannelAppBeforeLogin, getMobileChannelPath } from '../utils/channelDeeplink';

const MobileChannelLoginRedirect = ({ path, signInPath }: { path: string; signInPath: string }) => {
	const navigate = useNavigate();
	useEffect(() => attemptChannelAppBeforeLogin(path, () => navigate(signInPath, { replace: true })), [path, signInPath, navigate]);
	return null;
};

const getSignInPath = (pathname: string, search: string) => {
	const params = new URLSearchParams(search);
	if (!params.get('messageId') && !params.get('topicId')) return '/mezon';
	return `/mezon?${new URLSearchParams({ redirect: `${pathname}${search}` }).toString()}`;
};

const ProtectedRoutes = () => {
	const { isLogin: isLoginLoader } = useLoaderData() as IAuthLoaderData;
	const isLoginStore = useSelector(selectIsLogin);
	const isLogin = isLoginLoader && isLoginStore;
	const { pathname, search } = useLocation();

	if (!isLogin) {
		const signInPath = getSignInPath(pathname, search);
		const channelPath = getMobileChannelPath(pathname);
		if (channelPath) return <MobileChannelLoginRedirect path={channelPath} signInPath={signInPath} />;
		return <Navigate to={signInPath} replace />;
	}
	return <Outlet />;
};

export default ProtectedRoutes;
