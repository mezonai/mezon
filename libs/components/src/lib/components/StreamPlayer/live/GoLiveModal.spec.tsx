import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { createElement } from 'react';
import { GoLiveModal } from './GoLiveModal';

type MediaPermissionState = 'granted' | 'denied' | 'prompt';

const mockDispatch = jest.fn();
const mockEnsureMediaPermission = jest.fn<(device: 'microphone' | 'camera') => Promise<boolean>>();
const mockReportMediaAccessError = jest.fn(() => false);
const mockReportMediaAccessGranted = jest.fn();
const mockRequestDisplayMedia = jest.fn<(withSystemAudio: boolean) => Promise<MediaStream>>();
const mockOpenLiveCameraStream = jest.fn<() => Promise<MediaStream>>();
const mockOpenLiveMicStream = jest.fn<() => Promise<MediaStream>>();
const mockSetPendingLiveCapture = jest.fn();
const mockStartingAction = jest.fn((payload: unknown) => ({ type: 'liveStream/starting', payload }));
const mockAddToastAction = jest.fn((payload: unknown) => ({ type: 'toast/addToast', payload }));
const mockAudioContextResume = jest.fn(() => Promise.resolve());
const mockAudioContextClose = jest.fn(() => Promise.resolve());

let mockMicPermissionState: MediaPermissionState | null = 'granted';
let mockCameraPermissionState: MediaPermissionState | null = 'granted';

jest.mock(
	'@mezon/store',
	() => ({
		liveStreamActions: {
			starting: (payload: unknown) => mockStartingAction(payload)
		},
		toastActions: {
			addToast: (payload: unknown) => mockAddToastAction(payload)
		},
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Modal: ({ children }: { children?: ReactNode }) => children ?? null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		ensureMediaPermission: (device: 'microphone' | 'camera') => mockEnsureMediaPermission(device),
		reportMediaAccessError: () => mockReportMediaAccessError(),
		reportMediaAccessGranted: () => mockReportMediaAccessGranted(),
		useMediaPermissions: () => ({
			microphonePermissionState: mockMicPermissionState,
			cameraPermissionState: mockCameraPermissionState
		})
	}),
	{ virtual: true }
);

jest.mock('react-dom', () => ({
	createPortal: (node: ReactNode) => node
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key
	})
}));

jest.mock('./liveSessionHolder', () => ({
	setPendingLiveCapture: (capture: unknown) => mockSetPendingLiveCapture(capture)
}));

jest.mock('./mixer', () => ({
	requestDisplayMedia: (withSystemAudio: boolean) => mockRequestDisplayMedia(withSystemAudio),
	openLiveCameraStream: () => mockOpenLiveCameraStream(),
	openLiveMicStream: () => mockOpenLiveMicStream()
}));

type Act = {
	(callback: () => Promise<unknown>): Promise<void>;
	(callback: () => void): void;
};

type ButtonProps = {
	children?: ReactNode;
	disabled?: boolean;
	onClick?: () => void;
};

type TestInstance<P> = {
	props: P;
};

type TestRenderer = {
	unmount: () => void;
	root: {
		findAllByType(type: 'button'): Array<TestInstance<ButtonProps>>;
	};
};

const { act, create } = jest.requireActual<{ act: Act; create: (element: ReactElement) => TestRenderer }>('react-test-renderer');

let renderer: TestRenderer | undefined;
let originalDocumentDescriptor: PropertyDescriptor | undefined;
let originalNavigatorDescriptor: PropertyDescriptor | undefined;
let originalAudioContextDescriptor: PropertyDescriptor | undefined;

const flushAsync = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const createFakeStream = (withVideoTrack = false): MediaStream =>
	({
		getTracks: () => [],
		getVideoTracks: () => (withVideoTrack ? [{} as MediaStreamTrack] : []),
		getAudioTracks: () => []
	}) as unknown as MediaStream;

const renderModal = (onClose = jest.fn()) => {
	act(() => {
		renderer = create(
			createElement(GoLiveModal, {
				showModal: true,
				onClose,
				clanId: 'clan-1',
				clanName: 'Clan 1',
				channelId: 'channel-1',
				channelLabel: 'Stream',
				parentId: '0'
			})
		);
	});
	return renderer as TestRenderer;
};

const findButtonByText = (instance: TestRenderer, text: string): TestInstance<ButtonProps> => {
	const button = instance.root.findAllByType('button').find((node) => node.props.children === text);
	if (!button) {
		throw new Error(`Button "${text}" not found`);
	}
	return button;
};

const restoreGlobalProperty = (key: 'document' | 'navigator' | 'AudioContext', descriptor: PropertyDescriptor | undefined) => {
	if (descriptor) {
		Object.defineProperty(globalThis, key, descriptor);
		return;
	}
	delete (globalThis as Record<string, unknown>)[key];
};

beforeEach(() => {
	originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
	originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	originalAudioContextDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');

	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		writable: true,
		value: { body: {} }
	});
	Object.defineProperty(globalThis, 'navigator', {
		configurable: true,
		writable: true,
		value: { mediaDevices: { getDisplayMedia: jest.fn() } }
	});
	Object.defineProperty(globalThis, 'AudioContext', {
		configurable: true,
		writable: true,
		value: class {
			resume = mockAudioContextResume;
			close = mockAudioContextClose;
		}
	});

	mockMicPermissionState = 'granted';
	mockCameraPermissionState = 'granted';

	jest.clearAllMocks();
	mockEnsureMediaPermission.mockResolvedValue(true);
	mockRequestDisplayMedia.mockResolvedValue(createFakeStream(true));
	mockOpenLiveCameraStream.mockResolvedValue(createFakeStream(true));
	mockOpenLiveMicStream.mockResolvedValue(createFakeStream(false));
});

afterEach(() => {
	act(() => renderer?.unmount());
	renderer = undefined;
	restoreGlobalProperty('document', originalDocumentDescriptor);
	restoreGlobalProperty('navigator', originalNavigatorDescriptor);
	restoreGlobalProperty('AudioContext', originalAudioContextDescriptor);
});

describe('GoLiveModal', () => {
	it('calls requestDisplayMedia and AudioContext.resume synchronously inside the click when permissions are granted', async () => {
		const instance = renderModal();
		const goLiveButton = findButtonByText(instance, 'startLive');

		act(() => {
			goLiveButton.props.onClick?.();
		});

		expect(mockRequestDisplayMedia).toHaveBeenCalledTimes(1);
		expect(mockRequestDisplayMedia).toHaveBeenCalledWith(true);
		expect(mockAudioContextResume).toHaveBeenCalledTimes(1);
		expect(mockEnsureMediaPermission).not.toHaveBeenCalled();

		await act(async () => {
			await flushAsync();
		});
	});

	it('awaits ensureMediaPermission when mic permission is prompt and never requests display media when refused', async () => {
		mockMicPermissionState = 'prompt';
		let resolvePermission!: (allowed: boolean) => void;
		mockEnsureMediaPermission.mockImplementation(
			() =>
				new Promise<boolean>((resolve) => {
					resolvePermission = resolve;
				})
		);

		const instance = renderModal();
		const goLiveButton = findButtonByText(instance, 'startLive');

		act(() => {
			goLiveButton.props.onClick?.();
		});

		expect(mockEnsureMediaPermission).toHaveBeenCalledTimes(1);
		expect(mockEnsureMediaPermission).toHaveBeenCalledWith('microphone');
		expect(mockRequestDisplayMedia).not.toHaveBeenCalled();

		await act(async () => {
			resolvePermission(false);
			await flushAsync();
		});

		expect(mockRequestDisplayMedia).not.toHaveBeenCalled();
	});

	it('opens camera without requesting display media or checking permissions when Camera only is clicked with granted permissions', async () => {
		const instance = renderModal();
		const cameraOnlyButton = findButtonByText(instance, 'cameraOnly');

		act(() => {
			cameraOnlyButton.props.onClick?.();
		});

		expect(mockRequestDisplayMedia).not.toHaveBeenCalled();
		expect(mockEnsureMediaPermission).not.toHaveBeenCalled();
		expect(mockOpenLiveCameraStream).toHaveBeenCalledTimes(1);

		await act(async () => {
			await flushAsync();
		});
	});
});
