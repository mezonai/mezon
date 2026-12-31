import * as mezonStore from '@mezon/store';
import { selectIsLogin } from '@mezon/store';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	QUICK_CHAT_POPUP_QUERY_PARAM,
	QUICK_CHAT_RETURN_PARAM,
	consumePostLoginRedirect,
	consumeQuickChatAuthFlow,
	createOAuthState,
	isDeveloperPortalPath,
	isDiscoverQuickChatPath,
	isDiscoverQuickChatPopupPath,
	isExternalPostLoginPath,
	sanitizePostLoginRedirect,
	savePostLoginRedirect,
	saveQuickChatAuthFlow,
	stripQuickChatPopupParam
} from '@mezon/utils';
import { useSelector } from 'react-redux';

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';
import { OpenInDesktopAppPage, landingDesktopAppLink } from '../layouts/OpenInDesktopAppPrompt';

function completeQuickChatPopupAuth(): boolean {
	if (typeof window === 'undefined') return false;
	const hasOpener = Boolean(window.opener && !window.opener.closed);
	if (!hasOpener) return false;
	try {
		if (window.location?.origin) {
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
	return true;
}

function ensurePersistedSessionBeforeRedirect(session: { token?: string; refresh_token?: string } | null | undefined): void {
	if (!session || (!session.token?.trim() && !session.refresh_token?.trim())) return;
	try {
		if (typeof localStorage === 'undefined') return;
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : {};
		const existing =
			typeof outer?.session === 'string' && outer.session !== 'null'
				? (JSON.parse(outer.session) as { token?: string; refresh_token?: string } | null)
				: null;
		// Keep existing persisted session if it already holds valid credentials (e.g. freshly rotated by Admin);
		// only populate storage when redux-persist has not flushed this tab's login yet.
		if (!existing || (!existing.token?.trim() && !existing.refresh_token?.trim())) {
			outer.session = JSON.stringify(session);
		}
		outer.isLogin = 'true';
		if (!outer._persist) {
			outer._persist = JSON.stringify({ version: -1, rehydrated: true });
		}
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch {
		return;
	}
}

const selectOptionalSession = (state: unknown) =>
	typeof mezonStore.selectAllSession === 'function'
		? (mezonStore.selectAllSession(state as never) as { token?: string; refresh_token?: string } | null)
		: undefined;

const InitialRoutes = () => {
	const { t } = useTranslation('common');
	const isLoginStore = useSelector(selectIsLogin);
	const session = useSelector(selectOptionalSession);
	const { state: locationState } = useLocation();
	const { redirectTarget, quickChatReturn, quickChatPopup } = useMemo(() => {
		if (typeof window === 'undefined') {
			return { redirectTarget: null, quickChatReturn: null, quickChatPopup: false };
		}
		const params = new URLSearchParams(window.location.search);
		const rawQuickChatReturn = params.get(QUICK_CHAT_RETURN_PARAM);
		const safeQuickChatReturn =
			rawQuickChatReturn && isDiscoverQuickChatPath(rawQuickChatReturn) ? stripQuickChatPopupParam(rawQuickChatReturn.trim()) : null;
		return {
			redirectTarget: sanitizePostLoginRedirect(params.get('redirect')),
			quickChatReturn: safeQuickChatReturn,
			quickChatPopup: params.get(QUICK_CHAT_POPUP_QUERY_PARAM) === '1'
		};
	}, []);
	const isDeveloperRedirect = isDeveloperPortalPath(redirectTarget);
	const isLogin =
		session === undefined
			? isLoginStore
			: isDeveloperRedirect
				? Boolean(isLoginStore && session?.refresh_token?.trim())
				: Boolean(isLoginStore && (session?.token?.trim() || session?.refresh_token?.trim()));
	const isExternalRedirect = isExternalPostLoginPath(redirectTarget) || Boolean(quickChatReturn);
	const isQuickChatPopupRedirect = isDiscoverQuickChatPopupPath(redirectTarget) || quickChatPopup;
	const quickChatFallbackHref = quickChatReturn || (redirectTarget ? stripQuickChatPopupParam(redirectTarget) : '/?openChat=1');
	const [continueInBrowser, setContinueInBrowser] = useState(false);

	useEffect(() => {
		if (redirectTarget) {
			savePostLoginRedirect(redirectTarget);
		}
		if (quickChatReturn || quickChatPopup) {
			saveQuickChatAuthFlow(quickChatReturn, quickChatPopup);
		}
	}, [redirectTarget, quickChatReturn, quickChatPopup]);

	useEffect(() => {
		if (isLogin && isQuickChatPopupRedirect) {
			ensurePersistedSessionBeforeRedirect(session);
			consumePostLoginRedirect();
			consumeQuickChatAuthFlow();
			if (!completeQuickChatPopupAuth()) {
				window.location.replace(quickChatFallbackHref);
			}
			return;
		}
		if (isLogin && quickChatReturn) {
			ensurePersistedSessionBeforeRedirect(session);
			consumeQuickChatAuthFlow();
			window.location.replace(quickChatReturn);
			return;
		}
		if (isLogin && isExternalRedirect && redirectTarget) {
			ensurePersistedSessionBeforeRedirect(session);
			consumePostLoginRedirect();
			window.location.replace(redirectTarget);
		}
	}, [isLogin, session, isExternalRedirect, isQuickChatPopupRedirect, redirectTarget, quickChatReturn, quickChatFallbackHref]);

	if (!isLogin && landingDesktopAppLink && !continueInBrowser && !locationState?.skipDesktopApp && !isExternalRedirect && !quickChatPopup) {
		return <OpenInDesktopAppPage link={landingDesktopAppLink} onContinueInBrowser={() => setContinueInBrowser(true)} />;
	}
	if (!isLogin) {
		if (redirectTarget) {
			savePostLoginRedirect(redirectTarget);
		} else {
			consumePostLoginRedirect();
		}
		if (quickChatReturn || quickChatPopup) {
			saveQuickChatAuthFlow(quickChatReturn, quickChatPopup);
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
	if (isQuickChatPopupRedirect) {
		return (
			<div className="bg-theme-primary text-theme-primary w-screen h-screen flex justify-center items-center px-6">
				<div className="mz-glass-modal bg-theme-setting-primary border-theme-primary rounded-2xl px-6 py-5 flex flex-col gap-3 items-center text-center shadow-xl max-w-[400px] w-full">
					<p className="text-base font-semibold text-theme-primary-active">{t('quickChatAuthPopup.title')}</p>
					<p className="text-sm text-theme-muted">{t('quickChatAuthPopup.description')}</p>
					<a
						href={quickChatFallbackHref}
						className="mt-1 px-4 py-2 rounded-lg btn-primary btn-primary-hover text-white text-sm font-semibold"
					>
						{t('quickChatAuthPopup.continue')}
					</a>
				</div>
			</div>
		);
	}
	if (isExternalRedirect) {
		return null;
	}
	return <Navigate to={redirectTarget || '/chat/direct/friends'} replace />;
};

export default InitialRoutes;
