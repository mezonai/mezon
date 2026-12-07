import { selectIsLogin } from '@mezon/store';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	clearPendingQuickChatRedirect,
	consumePostLoginRedirect,
	createOAuthState,
	isDiscoverQuickChatPath,
	isDiscoverQuickChatPopupPath,
	isExternalPostLoginPath,
	sanitizePostLoginRedirect,
	savePendingQuickChatRedirect,
	savePostLoginRedirect,
	stripQuickChatPopupParam
} from '@mezon/utils';
import { useSelector } from 'react-redux';

import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { OpenInDesktopAppPage, landingDesktopAppLink } from '../layouts/OpenInDesktopAppPrompt';

function completeQuickChatPopupAuth(): void {
	if (typeof window === 'undefined') return;
	try {
		if (window.opener && !window.opener.closed && window.location?.origin) {
			window.opener.postMessage({ type: QUICK_CHAT_AUTH_COMPLETE_MESSAGE }, window.location.origin);
		}
	} catch {
		void 0;
	}
	try {
		window.close();
	} catch {
		void 0;
	}
}

const InitialRoutes = () => {
	const isLogin = useSelector(selectIsLogin);
	const redirectTarget = useMemo(() => {
		if (typeof window === 'undefined') return null;
		const params = new URLSearchParams(window.location.search);
		return sanitizePostLoginRedirect(params.get('redirect'));
	}, []);
	const isExternalRedirect = isExternalPostLoginPath(redirectTarget);
	const isQuickChatPopupRedirect = isDiscoverQuickChatPopupPath(redirectTarget);
	const [continueInBrowser, setContinueInBrowser] = useState(false);

	useEffect(() => {
		if (redirectTarget) {
			savePostLoginRedirect(redirectTarget);
			if (isDiscoverQuickChatPath(redirectTarget)) {
				savePendingQuickChatRedirect(redirectTarget);
			}
		}
	}, [redirectTarget]);

	useEffect(() => {
		if (isLogin && isQuickChatPopupRedirect && redirectTarget) {
			consumePostLoginRedirect();
			clearPendingQuickChatRedirect();
			completeQuickChatPopupAuth();
			return;
		}
		if (isLogin && isExternalRedirect && redirectTarget) {
			consumePostLoginRedirect();
			clearPendingQuickChatRedirect();
			window.location.replace(redirectTarget);
		}
	}, [isLogin, isExternalRedirect, isQuickChatPopupRedirect, redirectTarget]);

	if (!isLogin && landingDesktopAppLink && !continueInBrowser && !isExternalRedirect) {
		return <OpenInDesktopAppPage link={landingDesktopAppLink} onContinueInBrowser={() => setContinueInBrowser(true)} />;
	}
	if (!isLogin) {
		if (redirectTarget) {
			savePostLoginRedirect(redirectTarget);
			if (isDiscoverQuickChatPath(redirectTarget)) {
				savePendingQuickChatRedirect(redirectTarget);
			}
		}
		const state = createOAuthState();
		const OAUTH2_AUTHORIZE_URL = process.env.NX_CHAT_APP_OAUTH2_AUTHORIZE_URL;
		const CLIENT_ID = process.env.NX_CHAT_APP_OAUTH2_CLIENT_ID;
		const REDIRECT_URI = encodeURIComponent(process.env.NX_CHAT_APP_OAUTH2_REDIRECT_URI as string);
		const RESPONSE_TYPE = process.env.NX_CHAT_APP_OAUTH2_RESPONSE_TYPE;
		const SCOPE = process.env.NX_CHAT_APP_OAUTH2_SCOPE;
		const authUrl = `${OAUTH2_AUTHORIZE_URL}?client_id=${CLIENT_ID}&redirect_uri=${REDIRECT_URI}&response_type=${RESPONSE_TYPE}&scope=${SCOPE}&state=${encodeURIComponent(state)}`;
		window.location.replace(authUrl);
		return null;
	}
	if (isQuickChatPopupRedirect && redirectTarget) {
		const fallbackHref = stripQuickChatPopupParam(redirectTarget);
		return (
			<div className="bg-[#313338] text-white w-screen h-screen flex flex-col gap-3 justify-center items-center px-6 text-center">
				<p className="text-base font-semibold">Signed in to Mezon</p>
				<p className="text-sm text-white/75">You can close this window and continue chatting.</p>
				<a href={fallbackHref} className="mt-1 px-4 py-2 rounded-lg bg-[#8960e0] text-white text-sm font-semibold">
					Continue
				</a>
			</div>
		);
	}
	if (isExternalRedirect) {
		return null;
	}
	return <Navigate to={redirectTarget || '/chat/direct/friends'} replace />;
};

export default InitialRoutes;
