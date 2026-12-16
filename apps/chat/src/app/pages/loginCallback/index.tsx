import { FailLoginModal } from '@mezon/components';
import { useAppNavigation } from '@mezon/core';
import { authActions, selectAllAuth, selectIsLogin, useAppDispatch } from '@mezon/store';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	consumeAndVerifyOAuthState,
	consumePostLoginRedirect,
	consumeQuickChatAuthFlow,
	isDiscoverQuickChatPopupPath,
	isExternalPostLoginPath,
	sanitizePostLoginRedirect,
	stripQuickChatPopupParam
} from '@mezon/utils';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';

function persistAuthenticatedSession(session: unknown): void {
	if (!session) return;
	try {
		if (typeof localStorage === 'undefined') return;
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : {};
		outer.session = JSON.stringify(session);
		outer.isLogin = 'true';
		if (!outer._persist) {
			outer._persist = JSON.stringify({ version: -1, rehydrated: true });
		}
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch {
		return;
	}
}

function notifyQuickChatOpenerAndClose(): boolean {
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

const LoginCallback = () => {
	const { t } = useTranslation('common');
	const [searchParams] = useSearchParams();
	const isLogin = useSelector(selectIsLogin);
	const code = searchParams.get('code');
	const state = searchParams.get('state');
	const dispatch = useAppDispatch();
	const { navigate } = useAppNavigation();
	const processedCallbackRef = useRef<string | null>(null);
	const [popupFallbackHref, setPopupFallbackHref] = useState<string | null>(null);
	const [openUnknown] = useModal(() => {
		return <FailLoginModal />;
	}, []);

	const { redirectUrl } = useSelector(selectAllAuth);

	useEffect(() => {
		const handleLogin = async () => {
			if (!code) {
				navigate('/login');
				return;
			}

			if (isLogin) {
				const quickChatFlow = consumeQuickChatAuthFlow();
				const targetUrl = consumePostLoginRedirect() || sanitizePostLoginRedirect(redirectUrl);
				dispatch(authActions.setRedirectUrl(null));
				if (quickChatFlow.popup || (targetUrl && isDiscoverQuickChatPopupPath(targetUrl))) {
					const fallbackHref = quickChatFlow.returnPath || (targetUrl ? stripQuickChatPopupParam(targetUrl) : '/?openChat=1');
					if (notifyQuickChatOpenerAndClose()) {
						setPopupFallbackHref(fallbackHref);
						return;
					}
					window.location.replace(fallbackHref);
					return;
				}
				if (quickChatFlow.returnPath) {
					window.location.replace(quickChatFlow.returnPath);
					return;
				}
				if (targetUrl && isExternalPostLoginPath(targetUrl)) {
					window.location.replace(targetUrl);
					return;
				}
				navigate(targetUrl || '/chat/direct/friends');
				return;
			}

			const callbackKey = `${code}:${state ?? ''}`;
			if (processedCallbackRef.current === callbackKey) {
				return;
			}
			processedCallbackRef.current = callbackKey;

			if (!consumeAndVerifyOAuthState(state)) {
				navigate('/login');
				return;
			}

			try {
				const action = await dispatch(authActions.authenticateMezon(code));

				if (authActions.authenticateMezon.fulfilled.match(action)) {
					const quickChatFlow = consumeQuickChatAuthFlow();
					const targetUrl = consumePostLoginRedirect() || sanitizePostLoginRedirect(redirectUrl);
					dispatch(authActions.setRedirectUrl(null));
					if (quickChatFlow.popup || (targetUrl && isDiscoverQuickChatPopupPath(targetUrl))) {
						persistAuthenticatedSession(action.payload);
						const fallbackHref = quickChatFlow.returnPath || (targetUrl ? stripQuickChatPopupParam(targetUrl) : '/?openChat=1');
						if (notifyQuickChatOpenerAndClose()) {
							setPopupFallbackHref(fallbackHref);
							return;
						}
						window.location.replace(fallbackHref);
						return;
					}
					if (quickChatFlow.returnPath) {
						persistAuthenticatedSession(action.payload);
						window.location.replace(quickChatFlow.returnPath);
						return;
					}
					if (targetUrl && isExternalPostLoginPath(targetUrl)) {
						persistAuthenticatedSession(action.payload);
						window.location.replace(targetUrl);
						return;
					}
					navigate(targetUrl || '/chat/direct/friends');
				} else if (authActions.authenticateMezon.rejected.match(action)) {
					const errorMessage = (action.error?.message as string) || 'Login failed. Please try again.';
					throw new Error(errorMessage);
				}
			} catch (error) {
				openUnknown();
			}
		};

		handleLogin();
	}, [code, state, dispatch, navigate]);

	if (popupFallbackHref) {
		return (
			<div className="bg-[#313338] text-white w-screen h-screen flex flex-col gap-3 justify-center items-center px-6 text-center">
				<p className="text-base font-semibold">{t('quickChatAuthPopup.title')}</p>
				<p className="text-sm text-white/75">{t('quickChatAuthPopup.description')}</p>
				<a href={popupFallbackHref} className="mt-1 px-4 py-2 rounded-lg bg-[#8960e0] text-white text-sm font-semibold">
					{t('quickChatAuthPopup.continue')}
				</a>
			</div>
		);
	}

	return <div className="bg-[#313338] text-white w-screen h-screen flex justify-center items-center">Processing login...</div>;
};

export default LoginCallback;
