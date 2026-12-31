import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import InitialRoutes from './InititalRoutes';

type TestInstance = { type: unknown; props: Record<string, unknown> };
type TestRenderer = {
	root: { findAllByProps: (props: Record<string, unknown>) => TestInstance[] };
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockIsLogin = false;
let mockSession: { token?: string; refresh_token?: string } | null | undefined = undefined;
let mockLocationState: unknown = null;

jest.mock(
	'@mezon/store',
	() => ({
		selectIsLogin: () => mockIsLogin,
		selectAllSession: () => mockSession
	}),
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
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));
jest.mock('react-router-dom', () => ({
	Navigate: ({ to }: { to: string }) => <div data-navigate={to} />,
	useLocation: () => ({ state: mockLocationState })
}));
jest.mock('../layouts/OpenInDesktopAppPrompt', () => ({
	OpenInDesktopAppPage: () => <div data-desktop-prompt="true" />,
	landingDesktopAppLink: 'mezon://open'
}));

let replaceMock: jest.Mock;
let closeMock: jest.Mock;
let openerPostMessageMock: jest.Mock;
let sessionStore: Map<string, string>;
let localStore: Map<string, string>;

const setLocation = (search: string, withOpener = false) => {
	Object.defineProperty(globalThis, 'window', {
		value: {
			location: {
				origin: 'https://mezon.ai',
				pathname: '/login',
				search,
				hash: '',
				replace: replaceMock
			},
			close: closeMock,
			opener: withOpener ? { closed: false, postMessage: openerPostMessageMock } : null
		},
		configurable: true,
		writable: true
	});
};

beforeEach(() => {
	mockIsLogin = false;
	mockSession = undefined;
	mockLocationState = null;
	replaceMock = jest.fn();
	closeMock = jest.fn();
	openerPostMessageMock = jest.fn();
	sessionStore = new Map();
	localStore = new Map();
	process.env.NX_CHAT_APP_OAUTH2_AUTHORIZE_URL = 'https://oauth2.mezon.ai/oauth2/auth';
	process.env.NX_CHAT_APP_OAUTH2_CLIENT_ID = 'client-1';
	process.env.NX_CHAT_APP_OAUTH2_REDIRECT_URI = 'https://mezon.ai/login/callback';
	process.env.NX_CHAT_APP_OAUTH2_RESPONSE_TYPE = 'code';
	process.env.NX_CHAT_APP_OAUTH2_SCOPE = 'openid';

	setLocation('');
	Object.defineProperty(globalThis, 'sessionStorage', {
		value: {
			getItem: (key: string) => sessionStore.get(key) ?? null,
			setItem: (key: string, value: string) => sessionStore.set(key, value),
			removeItem: (key: string) => sessionStore.delete(key)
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
});

describe('InitialRoutes', () => {
	it('saves developer return URL, skips desktop prompt, and redirects to OAuth2 when logged out', () => {
		setLocation('?redirect=%2Fdevelopers%2Fapplications');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/applications');
		expect(renderer.root.findAllByProps({ 'data-desktop-prompt': 'true' })).toHaveLength(0);
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		const savedState = sessionStore.get('oauth_state');
		expect(savedState).toMatch(/^[0-9a-f]{48}$/);
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining(`&state=${savedState}`));
		renderer.unmount();
	});

	it('performs full-page redirect back to /developers when already logged in with developer redirect param', () => {
		mockIsLogin = true;
		setLocation('?redirect=%2Fdevelopers%2Fapplications%3Ftab%3D1');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(replaceMock).toHaveBeenCalledWith('/developers/applications?tab=1');
		expect(sessionStore.has('oauth_state')).toBe(false);
		expect(renderer.root.findAllByProps({ 'data-navigate': '/chat/direct/friends' })).toHaveLength(0);
		renderer.unmount();
	});

	it('saves discover quick-chat return URL, skips desktop prompt, and redirects to OAuth2 when logged out', () => {
		setLocation('?redirect=%2Fabout%3FopenChat%3D1');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/about?openChat=1');
		expect(renderer.root.findAllByProps({ 'data-desktop-prompt': 'true' })).toHaveLength(0);
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		renderer.unmount();
	});

	it('performs full-page redirect back to discover route with openChat=1 when already logged in', () => {
		mockIsLogin = true;
		setLocation('?redirect=%2Fclans%3Fsort%3Dnewest%26openChat%3D1');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(replaceMock).toHaveBeenCalledWith('/clans?sort=newest&openChat=1');
		expect(renderer.root.findAllByProps({ 'data-navigate': '/chat/direct/friends' })).toHaveLength(0);
		renderer.unmount();
	});

	it('notifies opener with same-origin postMessage and closes popup when already logged in with chatAuthPopup=1', () => {
		mockIsLogin = true;
		setLocation('?redirect=%2Fabout%3FopenChat%3D1%26chatAuthPopup%3D1', true);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(openerPostMessageMock).toHaveBeenCalledWith({ type: 'mezon:quick-chat-auth-complete' }, 'https://mezon.ai');
		expect(closeMock).toHaveBeenCalledTimes(1);
		expect(replaceMock).not.toHaveBeenCalled();
		expect(renderer.root.findAllByProps({ 'data-navigate': '/chat/direct/friends' })).toHaveLength(0);
		renderer.unmount();
	});

	it('saves quickChatReturn and quickChatPopup without touching mezon_post_login_redirect when unauthenticated', () => {
		setLocation('?quickChatReturn=%2F%3FopenChat%3D1&quickChatPopup=1');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(sessionStore.get('mezon_quick_chat_return')).toBe('/?openChat=1');
		expect(sessionStore.get('mezon_quick_chat_popup')).toBe('1');
		expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
		expect(renderer.root.findAllByProps({ 'data-desktop-prompt': 'true' })).toHaveLength(0);
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		renderer.unmount();
	});

	it('redirects via full-page replace when quickChatPopup=1 is opened without an opener and already logged in', () => {
		mockIsLogin = true;
		setLocation('?quickChatReturn=%2Fclans%3FopenChat%3D1&quickChatPopup=1', false);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(openerPostMessageMock).not.toHaveBeenCalled();
		expect(closeMock).not.toHaveBeenCalled();
		expect(replaceMock).toHaveBeenCalledWith('/clans?openChat=1');
		renderer.unmount();
	});

	it('shows desktop prompt when logged out on a desktop invite landing', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(renderer.root.findAllByProps({ 'data-desktop-prompt': 'true' })).toHaveLength(1);
		expect(replaceMock).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('skips desktop prompt and redirects to OAuth2 when navigated with skipDesktopApp state', () => {
		mockLocationState = { skipDesktopApp: true };

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(renderer.root.findAllByProps({ 'data-desktop-prompt': 'true' })).toHaveLength(0);
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		renderer.unmount();
	});

	it('navigates to /chat/direct/friends when already logged in without developer redirect', () => {
		mockIsLogin = true;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(replaceMock).not.toHaveBeenCalled();
		expect(renderer.root.findAllByProps({ 'data-navigate': '/chat/direct/friends' })).toHaveLength(1);
		renderer.unmount();
	});

	it('prevents infinite /login <-> /developers redirect loop when isLogin drifted true with null or guest (no refresh_token) session', () => {
		mockIsLogin = true;
		mockSession = null;
		setLocation('?redirect=%2Fdevelopers%2Fapplications');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/applications');
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		renderer.unmount();

		replaceMock.mockClear();
		sessionStore.clear();
		mockSession = { token: 'guest-meeting-jwt', refresh_token: '' };
		act(() => {
			renderer = create(<InitialRoutes />);
		});
		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/applications');
		expect(replaceMock).toHaveBeenCalledWith(expect.stringContaining('https://oauth2.mezon.ai/oauth2/auth?client_id=client-1'));
		renderer.unmount();
	});

	it('flushes unpersisted Redux session to persist:auth before full-page redirect back to /developers', () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt-1', refresh_token: 'rt-1' };
		setLocation('?redirect=%2Fdevelopers%2Fdashboard');

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<InitialRoutes />);
		});

		expect(replaceMock).toHaveBeenCalledWith('/developers/dashboard');
		const outer = JSON.parse(localStore.get('persist:auth') ?? '{}');
		expect(outer.isLogin).toBe('true');
		expect(JSON.parse(outer.session)).toEqual({ token: 'jwt-1', refresh_token: 'rt-1' });
		renderer.unmount();
	});
});
