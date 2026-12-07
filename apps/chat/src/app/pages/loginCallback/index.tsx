import { FailLoginModal } from '@mezon/components';
import { useAppNavigation } from '@mezon/core';
import { authActions, selectAllAuth, selectIsLogin, useAppDispatch } from '@mezon/store';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	clearPendingQuickChatRedirect,
	consumeAndVerifyOAuthState,
	consumePendingQuickChatRedirect,
	consumePostLoginRedirect,
	isDiscoverQuickChatPopupPath,
	isExternalPostLoginPath,
	sanitizePostLoginRedirect,
	stripQuickChatPopupParam
} from '@mezon/utils';
import { useEffect, useRef, useState } from 'react';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';

function persistAuthenticatedSession(session: unknown): void {
	if (!session || typeof localStorage === 'undefined') return;
	try {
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

function notifyQuickChatOpenerAndClose(): void {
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

const LoginCallback = () => {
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
				const targetUrl = consumePostLoginRedirect() || consumePendingQuickChatRedirect() || sanitizePostLoginRedirect(redirectUrl);
				clearPendingQuickChatRedirect();
				dispatch(authActions.setRedirectUrl(null));
				if (targetUrl && isDiscoverQuickChatPopupPath(targetUrl)) {
					setPopupFallbackHref(stripQuickChatPopupParam(targetUrl));
					notifyQuickChatOpenerAndClose();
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
					const targetUrl = consumePostLoginRedirect() || consumePendingQuickChatRedirect() || sanitizePostLoginRedirect(redirectUrl);
					clearPendingQuickChatRedirect();
					dispatch(authActions.setRedirectUrl(null));
					if (targetUrl && isDiscoverQuickChatPopupPath(targetUrl)) {
						persistAuthenticatedSession(action.payload);
						setPopupFallbackHref(stripQuickChatPopupParam(targetUrl));
						notifyQuickChatOpenerAndClose();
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
				<p className="text-base font-semibold">Signed in to Mezon</p>
				<p className="text-sm text-white/75">You can close this window and return to chat.</p>
				<a href={popupFallbackHref} className="mt-1 px-4 py-2 rounded-lg bg-[#8960e0] text-white text-sm font-semibold">
					Continue
				</a>
			</div>
		);
	}

	return <div className="bg-[#313338] text-white w-screen h-screen flex justify-center items-center">Processing login...</div>;
};

export default LoginCallback;
