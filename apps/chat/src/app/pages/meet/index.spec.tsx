import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import MeetPage from './index';

type TestRenderer = { unmount: () => void };

const { act, create } = jest.requireActual<{
	act: (callback: () => Promise<void>) => Promise<void>;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockIsLogin = false;
let mockSession: { token: string } | null = null;
const mockNavigate = jest.fn();
const mockCreateMeeting = jest.fn(() => ({ type: 'meet/createExternalMezonMeet' }));
const mockDispatch = jest.fn(() => ({ unwrap: async () => 'https://mezon.ai/meeting/new-room' }));

jest.mock('@mezon/components', () => ({ ModalInvite: () => null }), { virtual: true });
jest.mock(
	'@mezon/store',
	() => ({
		createExternalMezonMeet: () => mockCreateMeeting(),
		selectIsLogin: () => mockIsLogin,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/transport',
	() => ({
		socketState: { isConnected: true },
		useMezon: () => ({ sessionRef: { current: mockSession }, connectSocket: jest.fn() })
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
jest.mock('../../loaders/socketUtils', () => ({ connectSocketWithBackoff: async () => undefined }));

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
		mockNavigate.mockClear();
		mockCreateMeeting.mockClear();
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
});
