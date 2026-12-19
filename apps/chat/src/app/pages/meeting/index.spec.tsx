import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import PreJoinCalling from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockExternalToken: string | null = null;
let mockLandingMeetingLink: string | null = 'mezonapp://meeting/room-123';
let mockIsLogin = true;
let mockDisplayName = 'alice';
const mockRequestNotification = jest.fn();
const mockStopMicTest = jest.fn();
const mockEnsureMediaPermission = jest.fn<(device: string, action?: () => void) => Promise<boolean>>();
const mockDispatch = jest.fn(async (action: { type?: string }) => {
	if (action?.type === 'meet/generateMeetTokenExternal') {
		return { type: 'meet/generateMeetTokenExternal/fulfilled', payload: { token: 'sfu-token' } };
	}
	return action;
});
const mockGenerateMeetTokenExternal = jest.fn((payload: unknown) => ({ type: 'meet/generateMeetTokenExternal', payload }));
const mockSetShowCamera = jest.fn((value: boolean) => ({ type: 'voice/setShowCamera', payload: value }));
const mockSetShowMicrophone = jest.fn((value: boolean) => ({ type: 'voice/setShowMicrophone', payload: value }));

jest.mock(
	'@mezon/components',
	() => ({
		BackgroundSelector: () => null,
		CameraControl: () => null,
		InMeetingBackgroundMenu: () => null,
		JoinForm: ({ onJoin, username }: { onJoin: (role: 'speaker' | 'audience') => void; username: string }) => (
			<div data-join-form="true" data-username={username}>
				<button data-join-speaker="true" onClick={() => onJoin('speaker')}>
					Join as speaker
				</button>
				<button data-join-audience="true" onClick={() => onJoin('audience')}>
					Join as audience
				</button>
			</div>
		),
		MediaPipeBackgroundProcessor: jest.fn(),
		MezonSfuVoiceRoom: () => <div data-voice-room="true" />,
		MicrophoneControl: () => null,
		VideoPreview: () => null,
		openCameraStream: jest.fn(),
		requestExternalChatNotificationPermission: () => mockRequestNotification(),
		useMicTest: () => ({
			isTesting: false,
			testError: '',
			playbackAudioRef: { current: null },
			startTest: jest.fn(),
			stopTest: mockStopMicTest
		}),
		usePreferredOutputDevice: () => ({
			outputDeviceId: 'default',
			changeOutputDevice: jest.fn()
		}),
		withPreferredCamera: (constraints: unknown) => constraints
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => {
		const generateMeetTokenExternal = Object.assign((payload: unknown) => mockGenerateMeetTokenExternal(payload), {
			fulfilled: {
				match: (action: { type?: string }) => action?.type === 'meet/generateMeetTokenExternal/fulfilled'
			}
		});
		return {
			authActions: {
				setSession: jest.fn(),
				checkSessionWithToken: jest.fn()
			},
			generateMeetTokenExternal,
			selectAllAccount: () => ({
				user: {
					display_name: mockDisplayName,
					username: mockDisplayName,
					avatar_url: 'https://cdn.example/avatar.png'
				}
			}),
			selectIsLogin: () => mockIsLogin,
			selectExternalToken: () => mockExternalToken,
			selectGuestAccessToken: () => null,
			selectJoinCallExtStatus: () => null,
			selectShowCamera: () => false,
			selectVoiceFullScreen: () => false,
			useAppDispatch: () => mockDispatch,
			voiceActions: {
				setShowCamera: (value: boolean) => mockSetShowCamera(value),
				setShowMicrophone: (value: boolean) => mockSetShowMicrophone(value),
				setFullScreen: jest.fn(),
				resetExternalCall: jest.fn(),
				setToggleChatBox: jest.fn()
			}
		};
	},
	{ virtual: true }
);

jest.mock('@mezon/transport', () => ({ grpcCodeFromEnvelopeStatus: (code: number) => code }), { virtual: true });

jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/utils/developerPortalRedirect'),
		GUEST_NAME: 'Guest',
		ensureMediaPermission: (device: string, action?: () => void) => mockEnsureMediaPermission(device, action),
		getPreferredInputDeviceId: () => 'default',
		reportMediaAccessError: () => false,
		setPreferredInputDeviceId: jest.fn(),
		useMediaPermissions: () => ({
			hasMicrophoneAccess: false,
			hasCameraAccess: false,
			microphonePermissionState: 'prompt',
			cameraPermissionState: 'prompt'
		})
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-router-dom', () => ({
	...jest.requireActual<object>('react-router-dom'),
	Link: ({ to }: { to: string }) => <a href={to}>Login</a>,
	useLocation: () => ({ pathname: '/meeting/room-123', search: '?role=speaker&ref=x%26y', hash: '#join' }),
	useParams: () => ({ code: 'room-123' })
}));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }), { virtual: true });
jest.mock('../../layouts/OpenInDesktopAppPrompt', () => ({
	OpenInDesktopAppModal: ({ link, onContinueInBrowser }: { link: string; onContinueInBrowser: () => void }) => (
		<div data-desktop-modal={link}>
			<button data-continue-browser="true" onClick={onContinueInBrowser}>
				Continue in browser
			</button>
		</div>
	),
	readLandingMeetingDesktopAppLink: () => mockLandingMeetingLink
}));

describe('PreJoinCalling (external meeting page)', () => {
	beforeEach(() => {
		mockExternalToken = null;
		mockLandingMeetingLink = 'mezonapp://meeting/room-123';
		mockIsLogin = true;
		mockDisplayName = 'alice';
		mockRequestNotification.mockClear();
		mockStopMicTest.mockClear();
		mockEnsureMediaPermission.mockReset();
		mockDispatch.mockClear();
		mockGenerateMeetTokenExternal.mockClear();
		mockSetShowCamera.mockClear();
		mockSetShowMicrophone.mockClear();

		Object.defineProperty(globalThis, 'navigator', {
			value: {
				mediaDevices: {
					enumerateDevices: jest.fn(async () => []),
					addEventListener: jest.fn(),
					removeEventListener: jest.fn()
				}
			},
			configurable: true,
			writable: true
		});
	});

	it('offers login back to the same meeting alongside guest join only when logged out', () => {
		mockIsLogin = false;
		mockDisplayName = '';
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const href = `/mezon?redirect=${encodeURIComponent('/meeting/room-123?role=speaker&ref=x%26y#join')}`;
		expect(renderer.root.findAllByProps({ href })).toHaveLength(1);
		expect(renderer.root.findAllByProps({ 'data-join-form': 'true' })).toHaveLength(1);
		renderer.unmount();

		mockIsLogin = true;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});
		expect(renderer.root.findAllByProps({ href })).toHaveLength(0);
		renderer.unmount();
	});

	it('shows the desktop app popup on external meeting landing and closes it on Continue in browser', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		expect(renderer.root.findAllByProps({ 'data-desktop-modal': 'mezonapp://meeting/room-123' })).toHaveLength(1);

		const continueButton = renderer.root.findByProps({ 'data-continue-browser': 'true' });
		act(() => {
			(continueButton.props.onClick as () => void)();
		});

		expect(renderer.root.findAllByProps({ 'data-desktop-modal': 'mezonapp://meeting/room-123' })).toHaveLength(0);
		renderer.unmount();
	});

	it('does not show the desktop app popup when no landing meeting link is detected', () => {
		mockLandingMeetingLink = null;
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		expect(renderer.root.findAllByProps({ 'data-continue-browser': 'true' })).toHaveLength(0);
		renderer.unmount();
	});

	it('blocks joining as speaker until audio permission is allowed, then joins once granted', async () => {
		let pendingOnGranted: (() => void) | undefined;
		mockEnsureMediaPermission.mockImplementation(async (_device, action) => {
			pendingOnGranted = action;
			return false;
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const joinSpeakerButton = renderer.root.findByProps({ 'data-join-speaker': 'true' });
		await act(async () => {
			await (joinSpeakerButton.props.onClick as () => Promise<void>)();
		});

		expect(mockEnsureMediaPermission).toHaveBeenCalledWith('microphone', expect.any(Function));
		expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();
		expect(mockRequestNotification).not.toHaveBeenCalled();
		expect(pendingOnGranted).toBeDefined();

		await act(async () => {
			pendingOnGranted?.();
			await Promise.resolve();
		});

		expect(mockRequestNotification).toHaveBeenCalledTimes(1);
		expect(mockGenerateMeetTokenExternal).toHaveBeenCalledWith(
			expect.objectContaining({
				token: 'room-123',
				username: 'alice'
			})
		);

		renderer.unmount();
	});

	it('blocks joining as audience until audio permission is allowed, then joins once granted', async () => {
		let pendingOnGranted: (() => void) | undefined;
		mockEnsureMediaPermission.mockImplementation(async (_device, action) => {
			pendingOnGranted = action;
			return false;
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const joinAudienceButton = renderer.root.findByProps({ 'data-join-audience': 'true' });
		await act(async () => {
			await (joinAudienceButton.props.onClick as () => Promise<void>)();
		});

		expect(mockEnsureMediaPermission).toHaveBeenCalledWith('microphone', expect.any(Function));
		expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();

		await act(async () => {
			pendingOnGranted?.();
			await Promise.resolve();
		});

		expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(1);
		expect(mockSetShowCamera).toHaveBeenCalledWith(false);
		expect(mockSetShowMicrophone).toHaveBeenCalledWith(false);

		renderer.unmount();
	});

	it('joins immediately when audio permission is already granted', async () => {
		mockEnsureMediaPermission.mockResolvedValue(true);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const joinSpeakerButton = renderer.root.findByProps({ 'data-join-speaker': 'true' });
		await act(async () => {
			await (joinSpeakerButton.props.onClick as () => Promise<void>)();
		});

		expect(mockEnsureMediaPermission).toHaveBeenCalledWith('microphone', expect.any(Function));
		expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(1);

		renderer.unmount();
	});

	it('validates username before prompting for audio permission', async () => {
		mockDisplayName = '';
		mockEnsureMediaPermission.mockResolvedValue(true);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const joinSpeakerButton = renderer.root.findByProps({ 'data-join-speaker': 'true' });
		await act(async () => {
			await (joinSpeakerButton.props.onClick as () => Promise<void>)();
		});

		expect(mockEnsureMediaPermission).not.toHaveBeenCalled();
		expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();

		renderer.unmount();
	});

	it('does not join if the permission grant callback fires after unmount', async () => {
		let pendingOnGranted: (() => void) | undefined;
		mockEnsureMediaPermission.mockImplementation(async (_device, action) => {
			pendingOnGranted = action;
			return false;
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<PreJoinCalling />);
		});

		const joinSpeakerButton = renderer.root.findByProps({ 'data-join-speaker': 'true' });
		await act(async () => {
			await (joinSpeakerButton.props.onClick as () => Promise<void>)();
		});

		act(() => {
			renderer.unmount();
		});

		await act(async () => {
			pendingOnGranted?.();
			await Promise.resolve();
		});

		expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();
	});
});
