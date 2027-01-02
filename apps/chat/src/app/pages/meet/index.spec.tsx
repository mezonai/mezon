import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import MeetPage from './index';

type TestInstance = { props: Record<string, unknown>; children: (TestInstance | string)[] };
type TestRenderer = {
	unmount: () => void;
	root: {
		findAllByType: (type: unknown) => TestInstance[];
	};
};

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
const mockGetUserProfile = jest.fn(() => ({ type: 'account/getUserProfile' }));
const mockFetchListFriends = jest.fn((payload: unknown) => ({ type: 'friends/fetchListFriends', payload }));
const mockFetchDirectMessage = jest.fn((payload: unknown) => ({ type: 'direct/fetchDirectMessage', payload }));
const mockCreateMeeting = jest.fn(() => ({ type: 'meet/createExternalMezonMeet' }));
const mockDottedQr = jest.fn((_props: Record<string, unknown>) => null);
const mockBuildDottedQrDataUrl = jest.fn((value: string, _options?: unknown) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value)}`);
const mockCopyImageToClipboard = jest.fn<(url: string) => Promise<boolean>>();
const mockClipboardWriteText = jest.fn<(text: string) => Promise<void>>();
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const mockToastSuccess = jest.fn();
const mockToastError = jest.fn();
const mockOpenInviteModal = jest.fn();
let mockModalFactory: (() => ReactElement) | null = null;
let mockUnwrapImpl: () => Promise<string | undefined> = async () => 'https://mezon.ai/meeting/new-room';
const mockDispatch = jest.fn((action: { type?: string }) => {
	if (action?.type === 'meet/createExternalMezonMeet') {
		return { unwrap: () => mockUnwrapImpl() };
	}
	return Promise.resolve(action);
});

jest.mock(
	'@mezon/components',
	() => ({
		ModalInvite: () => null,
		DottedQrCode: (props: Record<string, unknown>) => mockDottedQr(props),
		buildDottedQrDataUrl: (value: string, options?: unknown) => mockBuildDottedQrDataUrl(value, options)
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		accountActions: {
			getUserProfile: () => mockGetUserProfile()
		},
		authActions: {
			logOut: (payload: unknown) => mockLogOut(payload)
		},
		directActions: {
			fetchDirectMessage: (payload: unknown) => mockFetchDirectMessage(payload)
		},
		friendsActions: {
			fetchListFriends: (payload: unknown) => mockFetchListFriends(payload)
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
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/developerPortalRedirect'),
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/urlSanitization'),
		copyImageToClipboard: (url: string) => mockCopyImageToClipboard(url)
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock(
	'react-modal-hook',
	() => ({
		useModal: (factory: () => ReactElement) => {
			mockModalFactory = factory;
			return [mockOpenInviteModal, jest.fn()];
		}
	}),
	{ virtual: true }
);
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({
	useLocation: () => ({ pathname: '/meet', search: '?source=discover', hash: '' }),
	useNavigate: () => mockNavigate
}));
jest.mock(
	'react-toastify',
	() => ({
		toast: {
			success: (...args: unknown[]) => mockToastSuccess(...args),
			error: (...args: unknown[]) => mockToastError(...args)
		}
	}),
	{ virtual: true }
);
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
		mockGetUserProfile.mockClear();
		mockFetchListFriends.mockClear();
		mockFetchDirectMessage.mockClear();
		mockCreateMeeting.mockClear();
		mockDispatch.mockClear();
		mockDottedQr.mockClear();
		mockBuildDottedQrDataUrl.mockClear();
		mockCopyImageToClipboard.mockReset();
		mockClipboardWriteText.mockReset();
		Object.defineProperty(globalThis, 'navigator', {
			configurable: true,
			value: { clipboard: { writeText: mockClipboardWriteText } }
		});
		mockToastSuccess.mockClear();
		mockToastError.mockClear();
		mockOpenInviteModal.mockClear();
		mockModalFactory = null;
		mockUnwrapImpl = async () => 'https://mezon.ai/meeting/new-room';
	});

	afterEach(() => {
		if (originalNavigatorDescriptor) {
			Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
		} else {
			Reflect.deleteProperty(globalThis, 'navigator');
		}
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

	it('creates the meeting without navigating or preloading contacts when a session exists', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		const renderer = await renderPage();

		expect(mockCreateMeeting).toHaveBeenCalledTimes(1);
		expect(mockNavigate).not.toHaveBeenCalled();
		expect(mockGetUserProfile).not.toHaveBeenCalled();
		expect(mockFetchListFriends).not.toHaveBeenCalled();
		expect(mockFetchDirectMessage).not.toHaveBeenCalled();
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

	const getText = (node: TestInstance | string): string => (typeof node === 'string' ? node : node.children.map(getText).join(''));
	const findButton = (renderer: TestRenderer, label: string) =>
		renderer.root.findAllByType('button').find((button) => getText(button).includes(label));

	it('renders QR code, Join Meeting, Invite, Copy Link, and Copy QR after creating a meeting', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		mockUnwrapImpl = async () => 'https://s.mezon.ai/Room1';

		const renderer = await renderPage();

		expect(mockDottedQr).toHaveBeenCalledWith(expect.objectContaining({ value: 'https://mzlk.me/Room1', size: 512, level: 'M', margin: 4 }));
		expect(findButton(renderer, 'externalMeet.joinMeeting')).toBeTruthy();
		expect(findButton(renderer, 'externalMeet.invite')).toBeTruthy();
		expect(findButton(renderer, 'externalMeet.copyLink')).toBeTruthy();
		expect(findButton(renderer, 'invitation:buttons.copyQR')).toBeTruthy();
		renderer.unmount();
	});

	it('copies the meeting link and shows success or error toasts', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		mockUnwrapImpl = async () => 'https://s.mezon.ai/Room1';
		const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

		const renderer = await renderPage();
		const copyLinkButton = findButton(renderer, 'externalMeet.copyLink');
		expect(copyLinkButton).toBeTruthy();
		if (!copyLinkButton) throw new Error('Expected Copy Link button');

		mockClipboardWriteText.mockResolvedValueOnce(undefined);
		await act(async () => {
			await (copyLinkButton.props.onClick as () => Promise<void>)();
		});
		expect(mockClipboardWriteText).toHaveBeenCalledWith('https://s.mezon.ai/Room1');
		expect(mockToastSuccess).toHaveBeenCalledWith('externalMeet.toastSuccess');

		mockClipboardWriteText.mockRejectedValueOnce(new Error('denied'));
		await act(async () => {
			await (copyLinkButton.props.onClick as () => Promise<void>)();
		});
		expect(mockToastError).toHaveBeenCalledWith('externalMeet.toastFail');
		consoleErrorSpy.mockRestore();
		renderer.unmount();
	});

	it('copies the QR image and shows success or error toasts', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		mockUnwrapImpl = async () => 'https://s.mezon.ai/Room1';

		const renderer = await renderPage();
		const copyQrButton = findButton(renderer, 'invitation:buttons.copyQR');
		expect(copyQrButton).toBeTruthy();
		if (!copyQrButton) throw new Error('Expected Copy QR button');

		mockCopyImageToClipboard.mockResolvedValueOnce(true);
		await act(async () => {
			await (copyQrButton.props.onClick as () => Promise<void>)();
		});
		expect(mockBuildDottedQrDataUrl).toHaveBeenCalledWith('https://mzlk.me/Room1', { size: 512, margin: 4, level: 'M' });
		expect(mockCopyImageToClipboard).toHaveBeenCalledWith('data:image/svg+xml;charset=utf-8,https%3A%2F%2Fmzlk.me%2FRoom1');
		expect(mockToastSuccess).toHaveBeenCalledWith('invitation:messages.qrCopiedSuccess');

		mockCopyImageToClipboard.mockResolvedValueOnce(false);
		await act(async () => {
			await (copyQrButton.props.onClick as () => Promise<void>)();
		});
		expect(mockToastError).toHaveBeenCalledWith('invitation:errors.copyFailed');
		renderer.unmount();
	});

	it('opens ModalInvite in QR-invite mode and lazy-loads profile, friends, and DMs once when Invite is clicked', async () => {
		mockIsLogin = true;
		mockSession = { token: 'jwt' };
		mockUnwrapImpl = async () => 'https://s.mezon.ai/Room1';

		const renderer = await renderPage();
		const inviteButton = findButton(renderer, 'externalMeet.invite');
		expect(inviteButton).toBeTruthy();
		if (!inviteButton) throw new Error('Expected Invite button');

		expect(mockGetUserProfile).not.toHaveBeenCalled();
		expect(mockFetchListFriends).not.toHaveBeenCalled();
		expect(mockFetchDirectMessage).not.toHaveBeenCalled();

		await act(async () => {
			(inviteButton.props.onClick as () => void)();
		});
		expect(mockOpenInviteModal).toHaveBeenCalledTimes(1);
		expect(mockModalFactory).toBeTruthy();
		if (!mockModalFactory) throw new Error('Expected modal factory');
		const modalElement = mockModalFactory();
		expect(modalElement.props).toMatchObject({
			open: true,
			isInviteExternalCalling: true,
			privateRoomLink: 'https://s.mezon.ai/Room1',
			sendInviteAsQr: true
		});
		expect(mockGetUserProfile).toHaveBeenCalledTimes(1);
		expect(mockFetchListFriends).toHaveBeenCalledWith({});
		expect(mockFetchDirectMessage).toHaveBeenCalledWith({});
		expect(mockGetUserProfile.mock.invocationCallOrder[0]).toBeLessThan(mockFetchListFriends.mock.invocationCallOrder[0]);
		expect(mockGetUserProfile.mock.invocationCallOrder[0]).toBeLessThan(mockFetchDirectMessage.mock.invocationCallOrder[0]);

		await act(async () => {
			(inviteButton.props.onClick as () => void)();
		});
		expect(mockOpenInviteModal).toHaveBeenCalledTimes(2);
		expect(mockGetUserProfile).toHaveBeenCalledTimes(1);
		expect(mockFetchListFriends).toHaveBeenCalledTimes(1);
		expect(mockFetchDirectMessage).toHaveBeenCalledTimes(1);
		renderer.unmount();
	});
});
