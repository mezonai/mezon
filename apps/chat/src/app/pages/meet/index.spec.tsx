import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import MeetPage from './index';

type TestRenderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockIsLogin = false;
let mockSession: { token: string; session_id?: string } | null = null;
let mockIsSocketConnected = true;
const mockConnectSocket = jest.fn<(opts?: { useToken?: boolean }) => Promise<unknown>>();
let mockAskHealthyEndpoint: jest.Mock<() => Promise<string>> | undefined = undefined;
const mockNavigate = jest.fn();
const mockLogOut = jest.fn((payload: unknown) => ({ type: 'auth/logOut', payload }));
const mockCreateMeeting = jest.fn(() => ({ type: 'meet/createExternalMezonMeet' }));
let mockUnwrapImpl: () => Promise<string | undefined> = async () => 'https://mezon.ai/meeting/new-room';
const mockDispatch = jest.fn((action: { type?: string }) => {
	if (action?.type === 'auth/logOut') {
		return Promise.resolve(action);
	}
	return { unwrap: () => mockUnwrapImpl() };
});

jest.mock('@mezon/components', () => ({ ModalInvite: () => null }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		authActions: {
			logOut: (payload: unknown) => mockLogOut(payload)
		},
		createExternalMezonMeet: () => mockCreateMeeting(),
		selectIsLogin: () => mockIsLogin,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		socketState: {
			get isConnected() {
				return mockIsSocketConnected;
			}
		},
		useMezon: () => ({
			sessionRef: { current: mockSession },
			connectSocket: (opts?: { useToken?: boolean }) => mockConnectSocket(opts),
			askHealthyEndpoint: mockAskHealthyEndpoint
		})
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons32: {} }), { virtual: true });
jest.mock('@mezon/utils', () => jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/developerPortalRedirect'), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }), { virtual: true });
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({
	useLocation: () => ({ pathname: '/meet', search: '?source=discover', hash: '' }),
	useNavigate: () => mockNavigate
}));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }), { virtual: true });
jest.mock('../../loaders/socketUtils', () => ({
	connectSocketWithBackoff: async ({
		connect,
		isConnected,
		isCancelled
	}: {
		connect: () => Promise<unknown>;
		isConnected: () => boolean;
		isCancelled: () => boolean;
	}) => {
		for (let i = 0; i < 3; i++) {
			if (isConnected() || isCancelled()) break;
			await connect().catch(() => undefined);
		}
		return isConnected();
	}
}));

const renderPage = async () => {
	let renderer!: TestRenderer;
	await act(async () => {
		renderer = create(<MeetPage />);
	});
	return renderer;
};

describe('MeetPage', () => {
	beforeEach(() => {
		mockIsLogin = false;
		mockSession = null;
		mockIsSocketConnected = true;
		mockConnectSocket.mockReset();
		mockAskHealthyEndpoint = undefined;
		mockNavigate.mockClear();
		mockLogOut.mockClear();
		mockCreateMeeting.mockClear();
		mockDispatch.mockClear();
		mockUnwrapImpl = async () => 'https://mezon.ai/meeting/new-room';
	});

	it('sends a logged-out user to login with the meet page as the return target', async () => {
		const renderer = await renderPage();

		expect(mockNavigate).toHaveBeenCalledTimes(1);
		expect(mockNavigate).toHaveBeenCalledWith('/mezon?redirect=%2Fmeet%3Fsource%3Ddiscover', { replace: true });
		expect(mockCreateMeeting).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('does not ask to come back when logged in without a session so login and meet cannot loop', async () => {
		mockIsLogin = true;
		const renderer = await renderPage();

		expect(mockNavigate).toHaveBeenCalledWith('/mezon', { replace: true });
		renderer.unmount();
	});

	it('creates the meeting without navigating when a session exists', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		const renderer = await renderPage();

		expect(mockCreateMeeting).toHaveBeenCalledTimes(1);
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('recovers disconnected socket via useToken and askHealthyEndpoint when session_id and 10-min JWT expired', async () => {
		mockIsLogin = true;
		mockSession = { token: 'expired-jwt', session_id: 'evicted-sid' };
		mockIsSocketConnected = false;

		let healthyRenewed = false;
		mockConnectSocket.mockImplementation(async () => {
			if (!healthyRenewed) {
				throw new Error('No Mezon credential the server would accept yet');
			}
			mockIsSocketConnected = true;
			return mockSession;
		});
		mockAskHealthyEndpoint = jest.fn(async () => {
			healthyRenewed = true;
			return 'renewed';
		});

		const renderer = await renderPage();

		expect(mockAskHealthyEndpoint).toHaveBeenCalledWith({ force: true });
		expect(mockIsSocketConnected).toBe(true);
		expect(mockCreateMeeting).toHaveBeenCalledTimes(1);
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('logs out stale isLogin state and redirects immediately to login with return path when askHealthyEndpoint confirms refresh_token is rejected', async () => {
		mockIsLogin = true;
		mockSession = { token: 'expired-jwt', session_id: 'evicted-sid' };
		mockIsSocketConnected = false;
		mockConnectSocket.mockRejectedValue(new Error('Unauthorized'));
		mockAskHealthyEndpoint = jest.fn(async () => 'rejected');

		const renderer = await renderPage();

		expect(mockAskHealthyEndpoint).toHaveBeenCalledTimes(1);
		expect(mockLogOut).toHaveBeenCalledWith({ skipServerRevoke: true });
		expect(mockLogOut.mock.invocationCallOrder[0]).toBeLessThan(mockNavigate.mock.invocationCallOrder[0]);
		expect(mockNavigate).toHaveBeenCalledWith('/mezon?redirect=%2Fmeet%3Fsource%3Ddiscover', { replace: true });
		expect(mockCreateMeeting).not.toHaveBeenCalled();
		renderer.unmount();
	});

	it('recovers and retries createExternalMezonMeet once if the RPC rejects with an unauthenticated token error', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt', session_id: 'sid' };
		mockIsSocketConnected = true;
		mockConnectSocket.mockResolvedValue(mockSession);
		mockAskHealthyEndpoint = jest.fn(async () => 'renewed');

		let calls = 0;
		mockUnwrapImpl = async () => {
			calls += 1;
			if (calls === 1) {
				const err = Object.assign(new Error('invalid token'), { code: 16 });
				throw err;
			}
			return 'https://mezon.ai/meeting/recovered-room';
		};

		const renderer = await renderPage();

		expect(mockAskHealthyEndpoint).toHaveBeenCalledWith({ force: true });
		expect(mockCreateMeeting).toHaveBeenCalledTimes(2);
		expect(mockNavigate).not.toHaveBeenCalled();
		renderer.unmount();
	});
});
