/* eslint-disable @typescript-eslint/no-var-requires */
import { configureStore } from '@reduxjs/toolkit';

const { TextDecoder, TextEncoder } = require('util') as typeof import('util');

class PolyfillResponse {
	status: number;
	statusText: string;
	data: unknown;
	constructor(body?: unknown, init?: { status?: number; statusText?: string }) {
		this.data = body;
		this.status = init?.status ?? 200;
		this.statusText = init?.statusText ?? '';
	}
}

Object.assign(globalThis, {
	TextDecoder: globalThis.TextDecoder ?? TextDecoder,
	TextEncoder: globalThis.TextEncoder ?? TextEncoder,
	Response: globalThis.Response ?? PolyfillResponse
});

const mockGetStoreAdminAsync = jest.fn();
const mockSelectApplicationById = jest.fn();
const mockSetCurrentAppId = jest.fn((id: string) => ({ type: 'adminApplication/setCurrentAppId', payload: id }));

type MockAction = { type: string; payload?: unknown };

let mockFetchAppsResult: MockAction = { type: 'adminApplication/fetchApplications/fulfilled', payload: {} };
let mockGetDetailResult: MockAction = { type: 'adminApplication/getApplicationDetail/fulfilled', payload: {} };
let mockFetchOauthResult: MockAction = { type: 'adminApplication/fetchMezonOauthClient/fulfilled', payload: {} };

jest.mock(
	'@mezon/store',
	() => {
		const makeThunk = (prefix: string, getResult: () => MockAction) =>
			Object.assign(() => () => Promise.resolve(getResult()), {
				fulfilled: { match: (a: MockAction) => a?.type === `${prefix}/fulfilled` },
				rejected: { match: (a: MockAction) => a?.type === `${prefix}/rejected` }
			});
		return {
			fetchApplications: makeThunk('adminApplication/fetchApplications', () => mockFetchAppsResult),
			getApplicationDetail: makeThunk('adminApplication/getApplicationDetail', () => mockGetDetailResult),
			fetchMezonOauthClient: makeThunk('adminApplication/fetchMezonOauthClient', () => mockFetchOauthResult),
			getStoreAdminAsync: (...args: unknown[]) => mockGetStoreAdminAsync(...args),
			isAdminSessionExpiredError: (err: unknown) =>
				Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AdminSessionExpiredError'),
			selectApplicationById: (...args: unknown[]) => mockSelectApplicationById(...args),
			setCurrentAppId: (id: string) => mockSetCurrentAppId(id)
		};
	},
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual('../../../../../libs/utils/src/lib/utils/developerPortalRedirect')
	}),
	{ virtual: true }
);

const { applicationLoader } = require('./applicationLoader') as typeof import('./applicationLoader');
const { redirectToChatLogin, resolveReturnToFromRedirectUrl } = require('../utils/authRedirect') as typeof import('../utils/authRedirect');
/* eslint-enable @typescript-eslint/no-var-requires */

const makeExpiredError = () => {
	const err = new Error('Your session has expired. Please sign in again.');
	err.name = 'AdminSessionExpiredError';
	return err;
};

describe('applicationLoader session expiry and error handling', () => {
	const store = configureStore({ reducer: (s = {}) => s });
	const fakeRequest = { url: 'https://mezon.ai/developers/applications/app-1/information' };

	beforeEach(() => {
		jest.clearAllMocks();
		mockGetStoreAdminAsync.mockResolvedValue(store);
		mockSelectApplicationById.mockReturnValue({ id: 'app-1', appname: 'Test Bot' });
		mockFetchAppsResult = { type: 'adminApplication/fetchApplications/fulfilled', payload: {} };
		mockGetDetailResult = { type: 'adminApplication/getApplicationDetail/fulfilled', payload: {} };
		mockFetchOauthResult = { type: 'adminApplication/fetchMezonOauthClient/fulfilled', payload: {} };
	});

	it('loads application detail and OAuth client when all requests succeed', async () => {
		const data = await applicationLoader({
			params: { applicationId: 'app-1' },
			dispatch: store.dispatch,
			request: fakeRequest
		} as never);

		expect(data).toEqual({ applicationId: 'app-1', application: { id: 'app-1', appname: 'Test Bot' } });
		expect(mockSetCurrentAppId).toHaveBeenCalledWith('app-1');
	});

	it('throws 404 Response when applicationId param is missing or application does not exist', async () => {
		await expect(applicationLoader({ params: {}, dispatch: store.dispatch, request: fakeRequest } as never)).rejects.toMatchObject({
			status: 404
		});

		mockSelectApplicationById.mockReturnValueOnce(undefined);
		await expect(
			applicationLoader({
				params: { applicationId: 'missing-id' },
				dispatch: store.dispatch,
				request: fakeRequest
			} as never)
		).rejects.toMatchObject({ status: 404 });
	});

	it('returns cleanly without crashing into ErrorRoutes when fetchApplications rejects with AdminSessionExpiredError', async () => {
		mockFetchAppsResult = { type: 'adminApplication/fetchApplications/rejected', payload: makeExpiredError() };

		await expect(
			applicationLoader({
				params: { applicationId: 'app-1' },
				dispatch: store.dispatch,
				request: fakeRequest
			} as never)
		).resolves.toEqual({ applicationId: 'app-1', application: null });
	});

	it('returns cleanly without crashing when fetchApplications hits cache but getApplicationDetail rejects with AdminSessionExpiredError', async () => {
		mockGetDetailResult = { type: 'adminApplication/getApplicationDetail/rejected', payload: makeExpiredError() };

		await expect(
			applicationLoader({
				params: { applicationId: 'app-1' },
				dispatch: store.dispatch,
				request: fakeRequest
			} as never)
		).resolves.toEqual({ applicationId: 'app-1', application: { id: 'app-1', appname: 'Test Bot' } });
	});

	it('preserves existing non-throwing behavior on non-auth getApplicationDetail failure (e.g. HTTP 503) without altering non-token logic', async () => {
		mockGetDetailResult = { type: 'adminApplication/getApplicationDetail/rejected', payload: new Error('HTTP 503') };

		await expect(
			applicationLoader({
				params: { applicationId: 'app-1' },
				dispatch: store.dispatch,
				request: fakeRequest
			} as never)
		).resolves.toEqual({ applicationId: 'app-1', application: { id: 'app-1', appname: 'Test Bot' } });
		expect(mockFetchOauthResult).toBeDefined();
	});

	it('returns cleanly when fetchMezonOauthClient rejects with AdminSessionExpiredError', async () => {
		mockFetchOauthResult = { type: 'adminApplication/fetchMezonOauthClient/rejected', payload: makeExpiredError() };

		await expect(
			applicationLoader({
				params: { applicationId: 'app-1' },
				dispatch: store.dispatch,
				request: fakeRequest
			} as never)
		).resolves.toEqual({ applicationId: 'app-1', application: { id: 'app-1', appname: 'Test Bot' } });
	});
});

describe('authRedirect full-page Chat login navigation and open-redirect sanitization', () => {
	const originalEnv = { ...process.env };
	const replaceMock = jest.fn();
	const sessionStore = new Map<string, string>();

	beforeEach(() => {
		replaceMock.mockClear();
		sessionStore.clear();
		process.env.NX_CHAT_APP_REDIRECT_URI = 'https://mezon.ai/';
		Object.defineProperty(globalThis, 'window', {
			value: {
				location: {
					origin: 'https://mezon.ai',
					pathname: '/developers/bot/install/app-99',
					search: '?source=clan',
					hash: '#confirm',
					replace: replaceMock
				}
			},
			configurable: true
		});
		Object.defineProperty(globalThis, 'sessionStorage', {
			value: {
				getItem: (k: string) => sessionStore.get(k) ?? null,
				setItem: (k: string, v: string) => sessionStore.set(k, v),
				removeItem: (k: string) => sessionStore.delete(k)
			},
			configurable: true
		});
	});

	afterEach(() => {
		process.env = { ...originalEnv };
	});

	it('extracts redirect query parameter safely in resolveReturnToFromRedirectUrl including same-origin full URLs from authLoader', () => {
		expect(resolveReturnToFromRedirectUrl('/login?redirect=%2Fdevelopers%2Fapplications')).toBe('/developers/applications');
		expect(resolveReturnToFromRedirectUrl('/login?redirect=https://mezon.ai/developers/bot/install/app-1?source=clan&tab=2#confirm')).toBe(
			'/developers/bot/install/app-1?source=clan&tab=2#confirm'
		);
		expect(resolveReturnToFromRedirectUrl('/login')).toBeUndefined();
		expect(resolveReturnToFromRedirectUrl('')).toBeUndefined();
	});

	it('preserves same-origin full URL returnTo from authLoader while blocking external origins in redirectToChatLogin', () => {
		const returnTo = resolveReturnToFromRedirectUrl('/login?redirect=https://mezon.ai/developers/bot/install/app-99?source=clan#confirm');
		redirectToChatLogin(returnTo);

		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/bot/install/app-99?source=clan#confirm');
		expect(replaceMock).toHaveBeenCalledWith('https://mezon.ai/login?redirect=%2Fdevelopers%2Fbot%2Finstall%2Fapp-99%3Fsource%3Dclan%23confirm');

		replaceMock.mockClear();
		sessionStore.clear();
		const externalTarget = resolveReturnToFromRedirectUrl('/login?redirect=https://evil.example/developers/bot/install/app-99');
		redirectToChatLogin(externalTarget);
		expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
		expect(replaceMock).toHaveBeenCalledWith('https://mezon.ai/login');
	});

	it('saves sanitized current URL to sessionStorage and performs full-page replace to Chat /login', () => {
		redirectToChatLogin();

		expect(sessionStore.get('mezon_post_login_redirect')).toBe('/developers/bot/install/app-99?source=clan#confirm');
		expect(replaceMock).toHaveBeenCalledWith('https://mezon.ai/login?redirect=%2Fdevelopers%2Fbot%2Finstall%2Fapp-99%3Fsource%3Dclan%23confirm');
	});

	it('blocks protocol-relative and external open-redirect payloads when redirecting to Chat /login', () => {
		for (const malicious of ['//evil.example/phish', 'https://evil.example/phish', '/developers/apps\r\nSet-Cookie: x=1']) {
			replaceMock.mockClear();
			sessionStore.clear();
			redirectToChatLogin(malicious);
			expect(sessionStore.has('mezon_post_login_redirect')).toBe(false);
			expect(replaceMock).toHaveBeenCalledWith('https://mezon.ai/login');
		}
	});
});
