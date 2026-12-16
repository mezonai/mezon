import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import LoginCallback from './index';

type TestRenderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockIsLogin = false;
let mockRedirectUrl: string | null = null;
let mockCode: string | null = 'auth-code';
let mockState: string | null = 'valid-oauth-state';
const mockNavigate = jest.fn();
const mockOpenFailLoginModal = jest.fn();
const mockSetRedirectUrl = jest.fn((value: string | null) => ({ type: 'auth/setRedirectUrl', payload: value }));
const mockAuthAction = {
	type: 'auth/authenticateMezon/fulfilled',
	payload: { token: 'new-jwt', refresh_token: 'new-refresh' }
};
const mockDispatch = jest.fn(async (action: { type?: string }) => {
	if (action?.type === 'auth/authenticateMezon') return mockAuthAction;
	return action;
});

jest.mock('@mezon/components', () => ({ FailLoginModal: () => null }), { virtual: true });
jest.mock('@mezon/core', () => ({ useAppNavigation: () => ({ navigate: mockNavigate }) }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => {
		const authenticateMezon = Object.assign((code: string) => ({ type: 'auth/authenticateMezon', payload: code }), {
			fulfilled: { match: (action: { type?: string }) => action?.type === 'auth/authenticateMezon/fulfilled' },
			rejected: { match: (action: { type?: string }) => action?.type === 'auth/authenticateMezon/rejected' }
		});
		return {
			authActions: {
				authenticateMezon,
				setRedirectUrl: (value: string | null) => mockSetRedirectUrl(value)
			},
			selectAllAuth: () => ({ redirectUrl: mockRedirectUrl }),
			selectIsLogin: () => mockIsLogin,
			useAppDispatch: () => mockDispatch
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/developerPortalRedirect'),
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/oauthState')
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('react-modal-hook', () => ({ useModal: () => [mockOpenFailLoginModal] }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({
	useSearchParams: () => [{ get: (key: string) => (key === 'code' ? mockCode : key === 'state' ? mockState : null) }]
}));

let replaceMock: jest.Mock;
let closeMock: jest.Mock;
let openerPostMessageMock: jest.Mock;
let localStore: Map<string, string>;
let sessionStore: Map<string, string>;

beforeEach(() => {
	mockIsLogin = false;
	mockRedirectUrl = null;
	mockCode = 'auth-code';
	mockState = 'valid-oauth-state';
	mockNavigate.mockClear();
	mockOpenFailLoginModal.mockClear();
	mockSetRedirectUrl.mockClear();
	mockDispatch.mockClear();
	replaceMock = jest.fn();
	closeMock = jest.fn();
	openerPostMessageMock = jest.fn();
	localStore = new Map();
	sessionStore = new Map();
	sessionStore.set('oauth_state', 'valid-oauth-state');

	Object.defineProperty(globalThis, 'window', {
		value: {
			location: { origin: 'https://mezon.ai', replace: replaceMock },
			close: closeMock,
			opener: { closed: false, postMessage: openerPostMessageMock }
		},
		configurable: true,
		writable: true
	});
	Object.defineProperty(globalThis, 'localStorage', {
		value: {
			getItem: (key: string) => localStore.get(key) ?? null,
			setItem: (key: string, value: string) => localStore.set(key, value),
			removeItem: (key: string) => localStore.delete(key)
		},
		configurable: true,
		writable: true
	});
	Object.defineProperty(globalThis, 'sessionStorage', {
		value: {
			getItem: (key: string) => sessionStore.get(key) ?? null,
			setItem: (key: string, value: string) => sessionStore.set(key, value),
			removeItem: (key: string) => sessionStore.delete(key)
		},
		configurable: true,
		writable: true
	});
});

describe('LoginCallback', () => {
	it('persists session and full-page redirects to saved developer portal path after OAuth login', async () => {
		sessionStore.set('mezon_post_login_redirect', '/developers/applications?tab=oauth');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(persisted.isLogin).toBe('true');
		expect(JSON.parse(persisted.session)).toEqual(mockAuthAction.payload);
		expect(replaceMock).toHaveBeenCalledWith('/developers/applications?tab=oauth');
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
		renderer.unmount();
	});

	it('persists session and full-page redirects to saved discover quick-chat path after OAuth login', async () => {
		sessionStore.set('mezon_post_login_redirect', '/contact-us?openChat=1');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(persisted.isLogin).toBe('true');
		expect(JSON.parse(persisted.session)).toEqual(mockAuthAction.payload);
		expect(replaceMock).toHaveBeenCalledWith('/contact-us?openChat=1');
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
		renderer.unmount();
	});

	it('full-page redirects to saved discover quick-chat path when already logged in', async () => {
		mockIsLogin = true;
		sessionStore.set('mezon_post_login_redirect', '/?openChat=1');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(replaceMock).toHaveBeenCalledWith('/?openChat=1');
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('persists session, notifies opener, and closes popup without navigating to /chat after quick-chat popup OAuth login', async () => {
		sessionStore.set('mezon_post_login_redirect', '/about?openChat=1&chatAuthPopup=1');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(persisted.isLogin).toBe('true');
		expect(JSON.parse(persisted.session)).toEqual(mockAuthAction.payload);
		expect(openerPostMessageMock).toHaveBeenCalledWith({ type: 'mezon:quick-chat-auth-complete' }, 'https://mezon.ai');
		expect(closeMock).toHaveBeenCalledTimes(1);
		expect(replaceMock).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
		renderer.unmount();
	});

	it('persists session, notifies opener, and closes popup via dedicated quickChat sessionStorage keys', async () => {
		sessionStore.set('mezon_quick_chat_return', '/?openChat=1');
		sessionStore.set('mezon_quick_chat_popup', '1');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		const persisted = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(persisted.isLogin).toBe('true');
		expect(openerPostMessageMock).toHaveBeenCalledWith({ type: 'mezon:quick-chat-auth-complete' }, 'https://mezon.ai');
		expect(closeMock).toHaveBeenCalledTimes(1);
		expect(replaceMock).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(sessionStore.has('mezon_quick_chat_return')).toBe(false);
		expect(sessionStore.has('mezon_quick_chat_popup')).toBe(false);
		renderer.unmount();
	});

	it('falls back to full-page replace to quickChatReturn when opener is gone after mobile OAuth login', async () => {
		Object.defineProperty(globalThis.window, 'opener', { configurable: true, writable: true, value: null });
		sessionStore.set('mezon_quick_chat_return', '/clans?openChat=1');
		sessionStore.set('mezon_quick_chat_popup', '1');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(closeMock).not.toHaveBeenCalled();
		expect(replaceMock).toHaveBeenCalledWith('/clans?openChat=1');
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('navigates to /chat/direct/friends when no sessionStorage redirect was saved even if localStorage has stale keys', async () => {
		localStore.set(
			'mezon_quick_chat_auth_pending',
			JSON.stringify({ targetUrl: '/about?openChat=1&chatAuthPopup=1', expiresAt: Date.now() + 60_000 })
		);

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(closeMock).not.toHaveBeenCalled();
		expect(replaceMock).not.toHaveBeenCalled();
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/friends');
		renderer.unmount();
	});

	it('full-page redirects to saved developer portal path when already logged in', async () => {
		mockIsLogin = true;
		sessionStore.set('mezon_post_login_redirect', '/developers/dashboard');

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(replaceMock).toHaveBeenCalledWith('/developers/dashboard');
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('rejects OAuth callback when state parameter is missing and does not call authenticateMezon', async () => {
		mockState = null;

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockOpenFailLoginModal).toHaveBeenCalledTimes(1);
		expect(sessionStore.has('oauth_state')).toBe(false);
		renderer.unmount();
	});

	it('rejects OAuth callback when state parameter does not match stored oauth_state', async () => {
		mockState = 'attacker-forged-state';

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockOpenFailLoginModal).toHaveBeenCalledTimes(1);
		expect(sessionStore.has('oauth_state')).toBe(false);
		renderer.unmount();
	});

	it('rejects OAuth callback when no oauth_state was stored in sessionStorage', async () => {
		sessionStore.clear();

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockOpenFailLoginModal).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it('opens the login failed modal without redirecting when sessionStorage is blocked', async () => {
		Object.defineProperty(globalThis, 'sessionStorage', {
			configurable: true,
			get() {
				throw new DOMException('Blocked', 'SecurityError');
			}
		});

		let renderer!: TestRenderer;
		await act(async () => {
			renderer = create(<LoginCallback />);
			await Promise.resolve();
		});

		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockOpenFailLoginModal).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});

	it('consumes oauth_state once so a replayed callback fails verification', async () => {
		let first!: TestRenderer;
		await act(async () => {
			first = create(<LoginCallback />);
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/authenticateMezon', payload: 'auth-code' });
		expect(sessionStore.has('oauth_state')).toBe(false);
		first.unmount();

		mockDispatch.mockClear();
		mockNavigate.mockClear();
		mockOpenFailLoginModal.mockClear();

		let replay!: TestRenderer;
		await act(async () => {
			replay = create(<LoginCallback />);
			await Promise.resolve();
		});
		expect(mockDispatch).not.toHaveBeenCalled();
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockOpenFailLoginModal).toHaveBeenCalledTimes(1);
		replay.unmount();
	});
});
