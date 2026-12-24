/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { webcrypto } from 'crypto';
import { Provider } from 'react-redux';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import type { Reducer, Store } from 'redux';
import LoginCallback from '../pages/loginCallback';
import InitialRoutes from './InititalRoutes';
import ProtectedRoutes from './ProtectedRoutes';

type MockAuthState = { auth: { isLogin: boolean; redirectUrl: string | null } };

jest.mock('react-router-dom', () => {
	const { TextEncoder } = jest.requireActual<{ TextEncoder: unknown }>('util');
	class StubRequest {
		url: string;
		signal?: AbortSignal;
		method = 'GET';
		constructor(url: string | URL, init?: { signal?: AbortSignal }) {
			this.url = String(url);
			this.signal = init?.signal;
		}
	}
	Object.assign(globalThis, { TextEncoder, Request: StubRequest });
	return jest.requireActual<object>('react-router-dom');
});
jest.mock(
	'@mezon/store',
	() => {
		const { createAsyncThunk, createSlice } = jest.requireActual<typeof import('@reduxjs/toolkit')>('@reduxjs/toolkit');
		const authenticateMezon = createAsyncThunk('auth/authenticateMezon', async (code: string) => ({ token: code }));
		const slice = createSlice({
			name: 'auth',
			initialState: { isLogin: false, redirectUrl: null as string | null },
			reducers: {
				setRedirectUrl: (state, action) => {
					state.redirectUrl = action.payload;
				},
				setLogout: (state) => {
					state.isLogin = false;
				}
			},
			extraReducers: (builder) => {
				builder.addCase(authenticateMezon.fulfilled, (state) => {
					state.isLogin = true;
				});
			}
		});
		return {
			authActions: { ...slice.actions, authenticateMezon },
			authReducer: slice.reducer,
			selectAllAuth: (state: MockAuthState) => state.auth,
			selectIsLogin: (state: MockAuthState) => state.auth.isLogin,
			useAppDispatch: jest.requireActual<typeof import('react-redux')>('react-redux').useDispatch
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../libs/utils/src/lib/utils/developerPortalRedirect'),
		...jest.requireActual<object>('../../../../../libs/utils/src/lib/utils/oauthState')
	}),
	{ virtual: true }
);
jest.mock('@mezon/components', () => ({ FailLoginModal: () => null }), { virtual: true });
jest.mock(
	'@mezon/core',
	() => {
		const { useCustomNavigate } = jest.requireActual<{ useCustomNavigate: () => unknown }>(
			'../../../../../libs/core/src/lib/chat/hooks/useCustomNavigate'
		);
		return { useAppNavigation: () => ({ navigate: useCustomNavigate() }) };
	},
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn()] }), { virtual: true });
jest.mock('../layouts/OpenInDesktopAppPrompt', () => ({ OpenInDesktopAppPage: () => null, landingDesktopAppLink: null }));
jest.mock('../utils/channelDeeplink', () => ({
	...jest.requireActual<object>('../utils/channelDeeplink'),
	attemptChannelAppBeforeLogin: (path: string, continueLogin: () => void) => {
		mockOpenedInApp(path);
		const timer = setTimeout(continueLogin, 0);
		return () => clearTimeout(timer);
	}
}));

const mockOpenedInApp = jest.fn();
const { authActions, authReducer } = jest.requireMock<{
	authActions: { setRedirectUrl: (url: string) => { type: string }; setLogout: () => { type: string } };
	authReducer: Reducer;
}>('@mezon/store');

const HOME_PATH = '/chat/direct/friends';
const CHANNEL_LINK = '/chat/clans/1/channels/2?messageId=9&view=a%26b#latest';
const DESKTOP_USER_AGENT = window.navigator.userAgent;
const ANDROID_USER_AGENT = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';

let store: Store;

const setUserAgent = (value: string) => Object.defineProperty(window.navigator, 'userAgent', { value, configurable: true });
const currentUrl = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;
const oauthState = () => sessionStorage.getItem('oauth_state');

const openUrl = (url: string) => {
	cleanup();
	window.history.replaceState(null, '', url);
	const router = createBrowserRouter([
		{ path: '/mezon', element: <InitialRoutes /> },
		{ path: '/login', element: <InitialRoutes /> },
		{ path: '/login/callback', element: <LoginCallback /> },
		{
			path: '/chat',
			loader: () => ({ isLogin: true }),
			HydrateFallback: () => null,
			element: <ProtectedRoutes />,
			children: [{ path: '*', element: null }]
		},
		{ path: '*', element: null }
	]);
	render(
		<Provider store={store}>
			<RouterProvider router={router} />
		</Provider>
	);
};

const openLoggedOut = async (url: string) => {
	sessionStorage.removeItem('oauth_state');
	openUrl(url);
	await waitFor(() => expect(oauthState()).toMatch(/^[0-9a-f]{48}$/));
};

const finishOAuthLogin = async () => {
	openUrl(`/login/callback?code=auth-code&state=${oauthState()}`);
	await waitFor(() => expect(window.location.pathname).not.toBe('/login/callback'));
};

describe('post-login redirect', () => {
	beforeEach(() => {
		Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		sessionStorage.clear();
		mockOpenedInApp.mockClear();
		store = configureStore({ reducer: { auth: authReducer } });
	});

	afterEach(() => {
		cleanup();
		setUserAgent(DESKTOP_USER_AGENT);
		jest.restoreAllMocks();
	});

	it('returns to the channel link with its query and hash after OAuth login', async () => {
		await openLoggedOut(CHANNEL_LINK);
		await finishOAuthLogin();

		expect(currentUrl()).toBe(CHANNEL_LINK);
		expect(sessionStorage.getItem('mezon_post_login_redirect')).toBeNull();
	});

	it('returns to the channel link on mobile after the native app attempt', async () => {
		setUserAgent(ANDROID_USER_AGENT);

		await openLoggedOut(CHANNEL_LINK);
		await finishOAuthLogin();

		expect(mockOpenedInApp).toHaveBeenCalledWith('/chat/clans/1/channels/2');
		expect(currentUrl()).toBe(CHANNEL_LINK);
	});

	it('returns to a meeting link requested through the login route', async () => {
		await openLoggedOut(`/mezon?redirect=${encodeURIComponent('/meeting/abc.def-1?name=bob')}`);
		await finishOAuthLogin();

		expect(currentUrl()).toBe('/meeting/abc.def-1?name=bob');
	});

	it('keeps the channel link when OAuth returns without a code and login is retried', async () => {
		await openLoggedOut(CHANNEL_LINK);
		await openLoggedOut('/login/callback?error=access_denied');
		await finishOAuthLogin();

		expect(currentUrl()).toBe(CHANNEL_LINK);
	});

	it('routes a login without a target to the home view', async () => {
		await openLoggedOut('/mezon');
		await finishOAuthLogin();

		expect(currentUrl()).toBe(HOME_PATH);
	});

	it('forgets the link of an abandoned login when a login without a target starts', async () => {
		await openLoggedOut(CHANNEL_LINK);
		await openLoggedOut('/mezon');
		await finishOAuthLogin();

		expect(currentUrl()).toBe(HOME_PATH);
	});

	it('returns to a newly accepted invite instead of the link of an abandoned login', async () => {
		await openLoggedOut(CHANNEL_LINK);
		store.dispatch(authActions.setRedirectUrl('/invite/abc'));
		await openLoggedOut('/mezon');
		await finishOAuthLogin();

		expect(currentUrl()).toBe('/invite/abc');
	});

	it('does not return to the last channel after logging out inside the app', async () => {
		await openLoggedOut(CHANNEL_LINK);
		await finishOAuthLogin();
		sessionStorage.removeItem('oauth_state');

		act(() => {
			store.dispatch(authActions.setLogout());
		});
		await waitFor(() => expect(oauthState()).not.toBeNull());
		expect(currentUrl()).toBe('/mezon');

		await finishOAuthLogin();
		expect(currentUrl()).toBe(HOME_PATH);
	});
});
