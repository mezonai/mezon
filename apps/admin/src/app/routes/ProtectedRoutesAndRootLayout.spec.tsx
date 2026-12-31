/* eslint-disable @typescript-eslint/no-var-requires */
import { render, screen } from '@testing-library/react';

const { TextDecoder, TextEncoder } = require('util') as typeof import('util');

Object.assign(globalThis, {
	TextDecoder: globalThis.TextDecoder ?? TextDecoder,
	TextEncoder: globalThis.TextEncoder ?? TextEncoder
});

Object.defineProperty(window, 'matchMedia', {
	value:
		window.matchMedia ??
		(() => ({
			matches: false,
			addListener: () => undefined,
			removeListener: () => undefined,
			addEventListener: () => undefined,
			removeEventListener: () => undefined
		})),
	configurable: true,
	writable: true
});

let mockIsLoginStore = true;
let mockAppsFetchingLoading = 'loaded';
let mockLoaderData: { isLogin: boolean; redirect?: string } = { isLogin: true };
const mockRedirectToChatLogin = jest.fn();

jest.mock(
	'@mezon/store',
	() => ({
		selectIsLogin: () => mockIsLoginStore,
		selectAppsFetchingLoading: () => mockAppsFetchingLoading
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: () => unknown) => selector()
}));

jest.mock('react-router-dom', () => ({
	Outlet: () => <div data-testid="admin-outlet">Admin Protected Content</div>,
	useLoaderData: () => mockLoaderData,
	useParams: () => ({})
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

jest.mock('../context/AppearanceContext', () => ({
	useAppearance: () => ({ isDarkMode: true })
}));

jest.mock('../components/Header', () => () => <div data-testid="admin-header" />);
jest.mock('../components/SideBar', () => () => <div data-testid="admin-sidebar" />);
jest.mock('../components/CollapseSideBar', () => () => <div data-testid="admin-collapse-sidebar" />);
jest.mock('../components/AppDetailLeftMenu', () => () => <div data-testid="admin-app-left-menu" />);

jest.mock('../utils/authRedirect', () => {
	const actual = jest.requireActual('../utils/authRedirect');
	return {
		...actual,
		redirectToChatLogin: (...args: unknown[]) => mockRedirectToChatLogin(...args)
	};
});

const RootLayout = (require('../layouts/RootLayout') as typeof import('../layouts/RootLayout')).default;
const ProtectedRoutes = (require('./ProtectedRoutes') as typeof import('./ProtectedRoutes')).default;
/* eslint-enable @typescript-eslint/no-var-requires */

describe('ProtectedRoutes and RootLayout full-page Chat login redirects', () => {
	beforeEach(() => {
		mockIsLoginStore = true;
		mockAppsFetchingLoading = 'loaded';
		mockLoaderData = { isLogin: true };
		mockRedirectToChatLogin.mockClear();
	});

	it('renders Outlet in ProtectedRoutes when both authLoader and Redux store report logged in', () => {
		render(<ProtectedRoutes />);

		expect(screen.getByTestId('admin-outlet')).toBeTruthy();
		expect(mockRedirectToChatLogin).not.toHaveBeenCalled();
	});

	it('redirects via full-page redirectToChatLogin (not SPA <Navigate to="/login">) when authLoader reports unauthenticated', () => {
		mockLoaderData = { isLogin: false, redirect: '/login?redirect=%2Fdevelopers%2Fapplications' };

		render(<ProtectedRoutes />);

		expect(screen.queryByTestId('admin-outlet')).toBeNull();
		expect(mockRedirectToChatLogin).toHaveBeenCalledTimes(1);
		expect(mockRedirectToChatLogin).toHaveBeenCalledWith('/developers/applications');
	});

	it('immediately unmounts Outlet and triggers redirectToChatLogin when mid-session refresh expires Redux auth state', () => {
		const { rerender } = render(<ProtectedRoutes />);
		expect(screen.getByTestId('admin-outlet')).toBeTruthy();

		mockIsLoginStore = false;
		rerender(<ProtectedRoutes />);

		expect(screen.queryByTestId('admin-outlet')).toBeNull();
		expect(mockRedirectToChatLogin).toHaveBeenCalledTimes(1);
	});

	it('unmounts RootLayout and redirects cleanly to Chat /login when Redux isLogin flips to false mid-session', () => {
		const { rerender } = render(<RootLayout />);
		expect(screen.getByTestId('admin-outlet')).toBeTruthy();
		expect(mockRedirectToChatLogin).not.toHaveBeenCalled();

		mockIsLoginStore = false;
		rerender(<RootLayout />);

		expect(screen.queryByTestId('admin-outlet')).toBeNull();
		expect(mockRedirectToChatLogin).toHaveBeenCalledTimes(1);
	});
});
