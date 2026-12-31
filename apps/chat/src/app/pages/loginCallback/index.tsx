import { FailLoginModal } from '@mezon/components';
import { useAppNavigation } from '@mezon/core';
import { authActions, selectAllAuth, selectIsLogin, useAppDispatch } from '@mezon/store';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	consumeAndVerifyOAuthState,
	consumePostLoginRedirect,
	consumeQuickChatAuthFlow,
	getLoginRetryPath,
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

function readJwtExp(token: unknown): number | null {
	if (typeof token !== 'string' || !token.trim()) return null;
	try {
		const claims = JSON.parse(atob(token.trim().split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
		return typeof claims?.exp === 'number' ? claims.exp : null;
	} catch {
		return null;
	}
}

function persistAuthenticatedSession(session: unknown, preserveFresherExisting = false): void {
	if (!session || typeof session !== 'object') return;
	try {
		if (typeof localStorage === 'undefined') return;
		const raw = localStorage.getItem('persist:auth');
		const outer = raw ? JSON.parse(raw) : {};
		if (preserveFresherExisting && typeof outer?.session === 'string' && outer.session !== 'null') {
			try {
				const existing = JSON.parse(outer.session) as { token?: string; refresh_token?: string } | null;
				const incomingToken = (session as { token?: string }).token;
				const existingExp = readJwtExp(existing?.token);
				const incomingExp = readJwtExp(incomingToken);
				if (existing?.refresh_token?.trim() && existingExp !== null && incomingExp !== null && existingExp > incomingExp) {
					outer.isLogin = 'true';
					localStorage.setItem('persist:auth', JSON.stringify(outer));
					return;
				}
			} catch {
				// Overwrite malformed stored session below.
			}
		}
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

	const { redirectUrl, session } = useSelector(selectAllAuth);

	useEffect(() => {
		const handleLogin = async () => {
			if (!code) {
				navigate(getLoginRetryPath());
				return;
			}

			if (isLogin) {
				const quickChatFlow = consumeQuickChatAuthFlow();
				const targetUrl = consumePostLoginRedirect() || sanitizePostLoginRedirect(redirectUrl);
				dispatch(authActions.setRedirectUrl(null));
				if (quickChatFlow.popup || (targetUrl && isDiscoverQuickChatPopupPath(targetUrl))) {
					if (session) persistAuthenticatedSession(session, true);
					const fallbackHref = quickChatFlow.returnPath || (targetUrl ? stripQuickChatPopupParam(targetUrl) : '/?openChat=1');
					if (notifyQuickChatOpenerAndClose()) {
						setPopupFallbackHref(fallbackHref);
						return;
					}
					window.location.replace(fallbackHref);
					return;
				}
				if (quickChatFlow.returnPath) {
					if (session) persistAuthenticatedSession(session, true);
					window.location.replace(quickChatFlow.returnPath);
					return;
				}
				if (targetUrl && isExternalPostLoginPath(targetUrl)) {
					if (session) persistAuthenticatedSession(session, true);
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
				openUnknown();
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
			<div className="bg-theme-primary text-theme-primary w-screen h-screen flex justify-center items-center px-6">
				<div className="mz-glass-modal bg-theme-setting-primary border-theme-primary rounded-2xl px-6 py-5 flex flex-col gap-3 items-center text-center shadow-xl max-w-[400px] w-full">
					<p className="text-base font-semibold text-theme-primary-active">{t('quickChatAuthPopup.title')}</p>
					<p className="text-sm text-theme-muted">{t('quickChatAuthPopup.description')}</p>
					<a href={popupFallbackHref} className="mt-1 px-4 py-2 rounded-lg btn-primary btn-primary-hover text-white text-sm font-semibold">
						{t('quickChatAuthPopup.continue')}
					</a>
				</div>
			</div>
		);
	}

	return (
		<div className="bg-theme-primary text-theme-primary w-screen h-screen flex justify-center items-center px-6">
			<div className="mz-glass-modal bg-theme-setting-primary border-theme-primary rounded-2xl px-6 py-4 text-sm font-medium text-theme-primary-active shadow-xl">
				Processing login...
			</div>
		</div>
	);
};

export default LoginCallback;
