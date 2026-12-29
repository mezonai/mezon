import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockExternalToken: string | null = null;
let mockExternalSfuUrl: string | undefined = undefined;
let mockGuestAccessToken: string | null = null;
let mockGuestUserId: string | undefined = undefined;
let mockAvatarUrl = 'https://cdn.example/avatar.png';
let mockUserId = 'user-1';
let mockLandingMeetingLink: string | null = 'mezonapp://meeting/room-123';
let mockIsLogin = true;
let mockDisplayName = 'alice';
const mockSetSession = jest.fn();
const mockCheckSessionWithToken = jest.fn();
const mockRequestNotification = jest.fn();
const mockStopMicTest = jest.fn();
const mockEnsureMediaPermission = jest.fn<(device: string, action?: () => void) => Promise<boolean>>();
let mockJoinPayload: { token?: string; guest_user_id?: string; url?: string } = { token: 'sfu-token' };
let mockJoinStatusResults: { type: string; payload?: unknown }[] = [];
let mockJoinRejection: unknown = null;
let mockCode = 'room-123';
let mockVoiceRoomProps: Record<string, unknown> = {};
const mockHostWaitingRoom = jest.fn<(meetingId?: string) => void>();
const mockGetMeetJoinStatus = jest.fn((payload: unknown) => ({ type: 'meet/getMeetJoinStatus', payload }));
const mockResetExternalCall = jest.fn(() => ({ type: 'voice/resetExternalCall' }));
const mockSetExternalToken = jest.fn((token: string) => {
	mockExternalToken = token;
	return { type: 'voice/setExternalToken', payload: token };
});
const mockSetExternalSfuUrl = jest.fn((url: string | undefined) => {
	mockExternalSfuUrl = url;
	return { type: 'voice/setExternalSfuUrl', payload: url };
});
const mockDispatch = jest.fn((action: { type?: string }) => {
	if (action?.type === 'meet/generateMeetTokenExternal') {
		if (mockJoinRejection) {
			return Promise.resolve({ type: 'meet/generateMeetTokenExternal/rejected', payload: mockJoinRejection });
		}
		return Promise.resolve({ type: 'meet/generateMeetTokenExternal/fulfilled', payload: mockJoinPayload });
	}
	if (action?.type === 'meet/getMeetJoinStatus') {
		const result = mockJoinStatusResults.shift() ?? { type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 0, token: '' } };
		return Object.assign(Promise.resolve(result), { unwrap: async () => result.payload });
	}
	return Promise.resolve(action);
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
		MezonSfuVoiceRoom: (props: Record<string, unknown>) => {
			mockVoiceRoomProps = props;
			return <div data-voice-room="true" />;
		},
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
			},
			rejected: {
				match: (action: { type?: string }) => action?.type === 'meet/generateMeetTokenExternal/rejected'
			}
		});
		const getMeetJoinStatus = Object.assign((payload: unknown) => mockGetMeetJoinStatus(payload), {
			fulfilled: {
				match: (action: { type?: string }) => action?.type === 'meet/getMeetJoinStatus/fulfilled'
			}
		});
		return {
			VOICE_JOIN_WAITING_TIMEOUT_MS: 600_000,
			getMeetJoinStatus,
			normalizeSfuWsUrl: (raw?: string) => {
				const v = raw?.trim() ?? '';
				if (!v) return '';
				const u = new URL(v.includes('://') ? v : `wss://${v}`);
				if (u.protocol === 'https:') u.protocol = 'wss:';
				if (u.pathname === '' || u.pathname === '/') u.pathname = '/ws';
				return u.toString();
			},
			authActions: {
				setSession: (...args: unknown[]) => mockSetSession(...args),
				checkSessionWithToken: (...args: unknown[]) => mockCheckSessionWithToken(...args)
			},
			generateMeetTokenExternal,
			selectAllAccount: () => ({
				user: {
					id: mockUserId,
					display_name: mockDisplayName,
					username: mockDisplayName,
					avatar_url: mockAvatarUrl
				}
			}),
			selectIsLogin: () => mockIsLogin,
			selectExternalToken: () => mockExternalToken,
			selectExternalSfuUrl: () => mockExternalSfuUrl,
			selectGuestAccessToken: () => mockGuestAccessToken,
			selectGuestUserId: () => mockGuestUserId,
			selectJoinCallExtStatus: () => null,
			selectShowCamera: () => false,
			selectVoiceFullScreen: () => false,
			useAppDispatch: () => mockDispatch,
			voiceActions: {
				setShowCamera: (value: boolean) => mockSetShowCamera(value),
				setShowMicrophone: (value: boolean) => mockSetShowMicrophone(value),
				setFullScreen: jest.fn(),
				resetExternalCall: () => mockResetExternalCall(),
				setExternalToken: (token: string) => mockSetExternalToken(token),
				setExternalSfuUrl: (url: string | undefined) => mockSetExternalSfuUrl(url),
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
	useParams: () => ({ code: mockCode })
}));
jest.mock('mezon-js', () => ({ MeetJoinStatus: { WAITING: 0, APPROVED: 1, DECLINED: 2, EXPIRED: 3 } }));
jest.mock('./useMeetingHostWaitingRoom', () => ({
	useMeetingHostWaitingRoom: (meetingId?: string) => mockHostWaitingRoom(meetingId)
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
		mockExternalSfuUrl = undefined;
		mockGuestAccessToken = null;
		mockGuestUserId = undefined;
		mockAvatarUrl = 'https://cdn.example/avatar.png';
		mockUserId = 'user-1';
		mockSetSession.mockClear();
		mockCheckSessionWithToken.mockClear();
		mockJoinPayload = { token: 'sfu-token' };
		mockJoinStatusResults = [];
		mockCode = 'room-123';
		mockVoiceRoomProps = {};
		mockHostWaitingRoom.mockClear();
		mockGetMeetJoinStatus.mockClear();
		mockResetExternalCall.mockClear();
		mockSetExternalToken.mockClear();
		mockSetExternalSfuUrl.mockClear();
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
		expect(mockRequestNotification).toHaveBeenCalledTimes(1);
		expect(mockRequestNotification.mock.invocationCallOrder[0]).toBeLessThan(mockEnsureMediaPermission.mock.invocationCallOrder[0]);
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

	describe('waiting for the host', () => {
		beforeEach(() => {
			jest.useFakeTimers();
			Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true, writable: true });
			mockEnsureMediaPermission.mockResolvedValue(true);
			mockJoinPayload = { token: '', guest_user_id: '900' };
			mockJoinRejection = null;
			const stored = new Map<string, string>();
			Object.defineProperty(globalThis, 'sessionStorage', {
				value: {
					getItem: (key: string) => stored.get(key) ?? null,
					setItem: (key: string, value: string) => stored.set(key, value),
					removeItem: (key: string) => stored.delete(key)
				},
				configurable: true,
				writable: true
			});
		});

		afterEach(() => {
			jest.useRealTimers();
			Reflect.deleteProperty(globalThis, 'window');
			Reflect.deleteProperty(globalThis, 'sessionStorage');
		});

		const joinAndWait = async () => {
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});
			const joinButton = renderer.root.findByProps({ 'data-join-speaker': 'true' });
			await act(async () => {
				await (joinButton.props.onClick as () => Promise<void>)();
			});
			return renderer;
		};

		const advance = (ms: number) =>
			act(async () => {
				await jest.advanceTimersByTimeAsync(ms);
			});

		it('shows the waiting panel and enters the room once approved', async () => {
			mockIsLogin = false;
			mockCode = `${btoa('1700000000000000000:42').replace(/=+$/, '')}.sig`;
			mockJoinStatusResults = [
				{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 0, token: '' } },
				{ type: 'meet/getMeetJoinStatus/rejected', payload: { status: 500 } },
				{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 1, token: 'approved-token' } }
			];
			const renderer = await joinAndWait();
			mockStopMicTest.mockClear();
			expect(renderer.root.findAllByProps({ 'data-meeting-waiting': 'true' })).toHaveLength(1);
			expect(renderer.root.findAllByType('a')).toHaveLength(0);
			expect(renderer.root.findAllByProps({ 'data-join-form': 'true' })).toHaveLength(0);

			await advance(2_000);
			await advance(3_000);
			expect(mockSetExternalToken).not.toHaveBeenCalled();
			await advance(6_000);

			expect(mockGetMeetJoinStatus).toHaveBeenCalledWith({ token: mockCode, guestUserId: '900' });
			expect(mockSetExternalToken).toHaveBeenCalledWith('approved-token');
			expect(mockStopMicTest).toHaveBeenCalledTimes(1);
			expect(mockStopMicTest.mock.invocationCallOrder.at(-1)).toBeLessThan(mockSetExternalToken.mock.invocationCallOrder[0]);
			act(() => renderer.update(<PreJoinCalling />));
			expect(renderer.root.findAllByProps({ 'data-voice-room': 'true' })).toHaveLength(1);
			expect(mockVoiceRoomProps.meetingId).toBe('42');
			expect(mockHostWaitingRoom).toHaveBeenLastCalledWith(undefined);

			mockGenerateMeetTokenExternal.mockClear();
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 1, token: 'fresh-token' } }];
			await expect((mockVoiceRoomProps.onRefreshToken as () => Promise<string>)()).resolves.toBe('fresh-token');
			expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();
			renderer.unmount();
		});

		it.each([
			[{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 2, token: '' } }, 'voiceWaiting.meetingDeclined'],
			[{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 3, token: '' } }, 'voiceWaiting.meetingExpired'],
			[{ type: 'meet/getMeetJoinStatus/rejected', payload: { status: 401, meetingFull: false } }, 'invalid_meeting_link'],
			[{ type: 'meet/getMeetJoinStatus/rejected', payload: { status: 403, meetingFull: true } }, 'voiceWaiting.meetingFull']
		])('returns to the join form with the reason %#', async (result, message) => {
			mockJoinStatusResults = [result];
			const renderer = await joinAndWait();
			await advance(2_000);

			expect(renderer.root.findAllByProps({ 'data-join-form': 'true' })).toHaveLength(1);
			expect(renderer.root.findAllByProps({ children: message }).length).toBeGreaterThan(0);
			expect(mockResetExternalCall).toHaveBeenCalled();
			await advance(20_000);
			expect(mockGetMeetJoinStatus).toHaveBeenCalledTimes(1);
			renderer.unmount();
		});

		it('stops asking after cancel', async () => {
			const renderer = await joinAndWait();
			act(() => {
				(renderer.root.findByProps({ 'data-meeting-cancel-waiting': 'true' }).props.onClick as () => void)();
			});
			await advance(20_000);

			expect(mockGetMeetJoinStatus).not.toHaveBeenCalled();
			expect(renderer.root.findAllByProps({ 'data-join-form': 'true' })).toHaveLength(1);
			renderer.unmount();
		});

		const clickJoin = (renderer: TestRenderer) =>
			act(async () => {
				await (renderer.root.findByProps({ 'data-join-speaker': 'true' }).props.onClick as () => Promise<void>)();
			});

		it('keeps the same place in the queue when the guest cancels and joins again', async () => {
			const renderer = await joinAndWait();
			act(() => {
				(renderer.root.findByProps({ 'data-meeting-cancel-waiting': 'true' }).props.onClick as () => void)();
			});
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 0, token: '' } }];
			await clickJoin(renderer);

			expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(1);
			expect(mockGetMeetJoinStatus).toHaveBeenCalledWith({ token: mockCode, guestUserId: '900' });
			expect(renderer.root.findAllByProps({ 'data-meeting-waiting': 'true' })).toHaveLength(1);
			renderer.unmount();
		});

		it('goes straight in when the guest was admitted while away', async () => {
			const renderer = await joinAndWait();
			act(() => {
				(renderer.root.findByProps({ 'data-meeting-cancel-waiting': 'true' }).props.onClick as () => void)();
			});
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 1, token: 'approved-token' } }];
			await clickJoin(renderer);

			expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(1);
			expect(mockSetExternalToken).toHaveBeenCalledWith('approved-token');
			renderer.unmount();
		});

		it('keeps an admitted guest admitted after a reload', async () => {
			const firstVisit = await joinAndWait();
			firstVisit.unmount();
			mockGenerateMeetTokenExternal.mockClear();
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 1, token: 'approved-token' } }];
			const reloaded = await joinAndWait();

			expect(mockGenerateMeetTokenExternal).not.toHaveBeenCalled();
			expect(mockGetMeetJoinStatus).toHaveBeenLastCalledWith({ token: mockCode, guestUserId: '900' });
			expect(mockSetExternalToken).toHaveBeenCalledWith('approved-token');
			reloaded.unmount();
		});

		it('asks again under the new name when the guest renames before joining again', async () => {
			const renderer = await joinAndWait();
			act(() => {
				(renderer.root.findByProps({ 'data-meeting-cancel-waiting': 'true' }).props.onClick as () => void)();
			});
			const form = renderer.root.findAllByProps({ username: 'alice' }).find((node) => typeof node.props.setUsername === 'function');
			act(() => {
				(form?.props.setUsername as (name: string) => void)('alicia');
			});
			mockJoinPayload = { token: '', guest_user_id: '901' };
			await clickJoin(renderer);

			expect(mockGetMeetJoinStatus).not.toHaveBeenCalled();
			expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(2);
			expect(mockGenerateMeetTokenExternal).toHaveBeenLastCalledWith(expect.objectContaining({ metadata: expect.stringContaining('alicia;') }));
			renderer.unmount();
		});

		it('asks the host again after a declined request', async () => {
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 2, token: '' } }];
			const renderer = await joinAndWait();
			await advance(2_000);
			mockJoinPayload = { token: '', guest_user_id: '901' };
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 2, token: '' } }];
			await clickJoin(renderer);

			expect(mockGenerateMeetTokenExternal).toHaveBeenCalledTimes(2);
			expect(renderer.root.findAllByProps({ 'data-meeting-waiting': 'true' })).toHaveLength(1);
			renderer.unmount();
		});

		it('says the meeting is full instead of calling the link invalid', async () => {
			mockJoinRejection = { status: 403, meetingFull: true };
			const renderer = await joinAndWait();

			expect(renderer.root.findAllByProps({ children: 'voiceWaiting.meetingFull' }).length).toBeGreaterThan(0);
			expect(renderer.root.findAllByProps({ 'data-meeting-waiting': 'true' })).toHaveLength(0);
			renderer.unmount();
		});

		it('gives up after the waiting time runs out', async () => {
			const renderer = await joinAndWait();
			await advance(620_000);

			expect(renderer.root.findAllByProps({ children: 'voiceWaiting.meetingExpired' }).length).toBeGreaterThan(0);
			renderer.unmount();
		});

		it('turns on the host waiting list when admitted directly and disables it for guest-fallback participants', () => {
			mockCode = `${btoa('1700000000000000000:42').replace(/=+$/, '')}.sig`;
			mockExternalToken = 'host-token';
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});
			expect(mockHostWaitingRoom).toHaveBeenLastCalledWith('42');

			mockGuestUserId = 'guest-fallback-99';
			act(() => {
				renderer.update(<PreJoinCalling />);
			});
			expect(mockHostWaitingRoom).toHaveBeenLastCalledWith(undefined);
			act(() => {
				renderer.unmount();
			});
		});

		it('falls back to generateMeetTokenExternal during onRefreshToken when waiting-room status expires mid-call', async () => {
			mockIsLogin = false;
			mockCode = `${btoa('1700000000000000000:42').replace(/=+$/, '')}.sig`;
			mockJoinStatusResults = [
				{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 1, token: 'approved-token', url: 'https://sfu2.mezon.vn' } }
			];
			const renderer = await joinAndWait();
			await advance(2_000);
			act(() => renderer.update(<PreJoinCalling />));

			expect(mockSetExternalSfuUrl).toHaveBeenCalledWith('wss://sfu2.mezon.vn/ws');
			expect(mockVoiceRoomProps.serverUrl).toBe('wss://sfu2.mezon.vn/ws');

			// Simulate Redis waiting-room status expiring hours into the call
			mockGenerateMeetTokenExternal.mockClear();
			mockJoinStatusResults = [{ type: 'meet/getMeetJoinStatus/fulfilled', payload: { status: 3, token: '' } }];
			mockJoinPayload = { token: 'fallback-refreshed-token', url: 'wss://sfu3.mezon.vn/ws' };

			await expect((mockVoiceRoomProps.onRefreshToken as () => Promise<string>)()).resolves.toBe('fallback-refreshed-token');
			expect(mockGenerateMeetTokenExternal).toHaveBeenCalledWith(expect.objectContaining({ silent: true }));
			expect(mockSetExternalSfuUrl).toHaveBeenLastCalledWith('wss://sfu3.mezon.vn/ws');
			act(() => {
				renderer.unmount();
			});
		});
	});

	describe('session isolation, SFU routing/failover, isUser detection, and room code lifecycle', () => {
		it('never overwrites auth.session with guestAccessToken', () => {
			mockGuestAccessToken = 'header.eyJ1aWQiOiI5OTkiLCJleHAiOjE5MDAwMDAwMDB9.sig';
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});

			expect(mockSetSession).not.toHaveBeenCalled();
			expect(mockCheckSessionWithToken).not.toHaveBeenCalled();
			renderer.unmount();
		});

		it('treats logged-in users without avatar_url as authenticated (isGuest: false) and logged-out users with cached profile as guest (isGuest: true)', async () => {
			mockEnsureMediaPermission.mockResolvedValue(true);
			mockIsLogin = true;
			mockAvatarUrl = '';

			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});
			await act(async () => {
				await (renderer.root.findByProps({ 'data-join-speaker': 'true' }).props.onClick as () => Promise<void>)();
			});
			expect(mockGenerateMeetTokenExternal).toHaveBeenLastCalledWith(expect.objectContaining({ isGuest: false }));
			renderer.unmount();

			mockGenerateMeetTokenExternal.mockClear();
			mockIsLogin = false;
			mockAvatarUrl = 'https://cdn.example/cached-avatar.png';
			mockUserId = 'cached-user-id';
			mockDisplayName = 'alice';

			act(() => {
				renderer = create(<PreJoinCalling />);
			});
			await act(async () => {
				await (renderer.root.findByProps({ 'data-join-speaker': 'true' }).props.onClick as () => Promise<void>)();
			});
			expect(mockGenerateMeetTokenExternal).toHaveBeenLastCalledWith(expect.objectContaining({ isGuest: true }));
			renderer.unmount();
		});

		it('passes dynamic externalSfuUrl to MezonSfuVoiceRoom and supports SFU failover to a new node', async () => {
			mockExternalToken = 'active-sfu-token';
			mockExternalSfuUrl = 'wss://sfu2.mezon.vn/ws';
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});

			expect(mockVoiceRoomProps.serverUrl).toBe('wss://sfu2.mezon.vn/ws');
			expect(typeof mockVoiceRoomProps.onSfuFailover).toBe('function');

			// Same failed URL -> returns undefined so failover stops cleanly
			mockJoinPayload = { token: 'same-node-token', url: 'https://sfu2.mezon.vn' };
			await expect((mockVoiceRoomProps.onSfuFailover as (u: string) => Promise<unknown>)('wss://sfu2.mezon.vn/ws')).resolves.toBeUndefined();

			// Healthy new node URL -> returns new token & normalized URL without mutating serverUrl prop prematurely (so MezonSfuVoiceRoom fails over in-place without tearing down local media)
			mockJoinPayload = { token: 'failover-node-token', url: 'https://sfu4.mezon.vn' };
			await expect((mockVoiceRoomProps.onSfuFailover as (u: string) => Promise<unknown>)('wss://sfu2.mezon.vn/ws')).resolves.toEqual({
				token: 'failover-node-token',
				url: 'wss://sfu4.mezon.vn/ws'
			});
			expect(mockSetExternalSfuUrl).not.toHaveBeenCalled();
			act(() => {
				renderer.unmount();
			});
		});

		it('resets external call state when route :code changes and on unmount', () => {
			mockCode = 'room-123';
			mockExternalToken = 'room-123-token';
			let renderer!: TestRenderer;
			act(() => {
				renderer = create(<PreJoinCalling />);
			});
			expect(mockResetExternalCall).not.toHaveBeenCalled();

			mockCode = 'room-456';
			act(() => {
				renderer.update(<PreJoinCalling />);
			});
			expect(mockResetExternalCall).toHaveBeenCalledTimes(1);

			act(() => {
				renderer.unmount();
			});
			expect(mockResetExternalCall).toHaveBeenCalledTimes(2);
		});
	});
});
