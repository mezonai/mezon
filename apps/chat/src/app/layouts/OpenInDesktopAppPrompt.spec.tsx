import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import {
	DESKTOP_LAUNCH_TIMEOUT_MS,
	OpenInDesktopAppModal,
	getDesktopDownloadUrl,
	meetingDesktopAppLinkFor,
	readLandingMeetingDesktopAppLink
} from './OpenInDesktopAppPrompt';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
		findAllByType: (type: string) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

jest.mock('@mezon/assets', () => ({ mezonMarkOnDark: 'mezon-mark.svg' }), { virtual: true });
jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => <span data-icon="true" />,
		MzIcons16: { mzClose: 'close' }
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => {
		const platform = { mac: true, windows: false, linux: false };
		return {
			get IS_MAC_OS() {
				return platform.mac;
			},
			get IS_WINDOWS() {
				return platform.windows;
			},
			get IS_LINUX() {
				return platform.linux;
			},
			__setPlatform(next: { mac?: boolean; windows?: boolean; linux?: boolean }) {
				platform.mac = next.mac ?? false;
				platform.windows = next.windows ?? false;
				platform.linux = next.linux ?? false;
			}
		};
	},
	{ virtual: true }
);
jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));
jest.mock('react-router-dom', () => ({
	useLocation: () => ({ pathname: '/meeting/abc-123' })
}));

const mockUtils = jest.requireMock<{ __setPlatform: (next: { mac?: boolean; windows?: boolean; linux?: boolean }) => void }>('@mezon/utils');

const setNavigationEntry = (entry: { type: string; name: string } | undefined) => {
	Object.defineProperty(globalThis, 'performance', {
		value: {
			getEntriesByType: () => (entry ? [entry] : [])
		},
		configurable: true,
		writable: true
	});
};

describe('OpenInDesktopAppPrompt meeting helpers and modal', () => {
	let listeners: Record<string, Array<(event?: { key: string }) => void>>;
	let docListeners: Record<string, Array<() => void>>;
	let visibilityState: 'visible' | 'hidden';
	let locationState: { href: string };

	beforeEach(() => {
		jest.useFakeTimers();
		mockUtils.__setPlatform({ mac: true, windows: false, linux: false });
		listeners = {};
		docListeners = {};
		visibilityState = 'visible';
		locationState = { href: 'https://mezon.ai/meeting/abc-123' };

		Object.defineProperty(globalThis, 'window', {
			value: {
				location: locationState,
				addEventListener: (event: string, handler: (event?: { key: string }) => void) => {
					listeners[event] = [...(listeners[event] ?? []), handler];
				},
				removeEventListener: (event: string, handler: (event?: { key: string }) => void) => {
					listeners[event] = (listeners[event] ?? []).filter((item) => item !== handler);
				}
			},
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'document', {
			value: {
				get visibilityState() {
					return visibilityState;
				},
				addEventListener: (event: string, handler: () => void) => {
					docListeners[event] = [...(docListeners[event] ?? []), handler];
				},
				removeEventListener: (event: string, handler: () => void) => {
					docListeners[event] = (docListeners[event] ?? []).filter((item) => item !== handler);
				}
			},
			configurable: true,
			writable: true
		});
		setNavigationEntry({ type: 'navigate', name: 'https://mezon.ai/meeting/abc-123' });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	describe('getDesktopDownloadUrl', () => {
		it('returns the platform-specific download URL', () => {
			mockUtils.__setPlatform({ mac: true });
			expect(getDesktopDownloadUrl()).toBe('https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12');

			mockUtils.__setPlatform({ windows: true });
			expect(getDesktopDownloadUrl()).toBe('https://apps.microsoft.com/detail/9pf25lf1fj17');

			mockUtils.__setPlatform({ linux: true });
			expect(getDesktopDownloadUrl()).toBe('https://mezon.ai');
		});
	});

	describe('meetingDesktopAppLinkFor', () => {
		it('builds a mezonapp deeplink for valid meeting paths', () => {
			expect(meetingDesktopAppLinkFor('/meeting/abc-123')).toBe('mezonapp://meeting/abc-123');
			expect(meetingDesktopAppLinkFor('/meeting/abc_123.room/')).toBe('mezonapp://meeting/abc_123.room');
		});

		it('returns null for non-meeting or malformed paths', () => {
			expect(meetingDesktopAppLinkFor('/invite/abc-123')).toBeNull();
			expect(meetingDesktopAppLinkFor('/meeting/')).toBeNull();
			expect(meetingDesktopAppLinkFor('/meeting/abc/extra')).toBeNull();
			expect(meetingDesktopAppLinkFor('/meeting/bad code')).toBeNull();
		});
	});

	describe('readLandingMeetingDesktopAppLink', () => {
		it('returns the desktop app link on a fresh desktop browser navigation to a meeting link', () => {
			expect(readLandingMeetingDesktopAppLink()).toBe('mezonapp://meeting/abc-123');
		});

		it('returns null on reload or back_forward navigations', () => {
			setNavigationEntry({ type: 'reload', name: 'https://mezon.ai/meeting/abc-123' });
			expect(readLandingMeetingDesktopAppLink()).toBeNull();

			setNavigationEntry({ type: 'back_forward', name: 'https://mezon.ai/meeting/abc-123' });
			expect(readLandingMeetingDesktopAppLink()).toBeNull();
		});

		it('returns null on mobile / non-desktop OS', () => {
			mockUtils.__setPlatform({ mac: false, windows: false, linux: false });
			expect(readLandingMeetingDesktopAppLink()).toBeNull();
		});

		it('returns null for non-meeting URLs', () => {
			setNavigationEntry({ type: 'navigate', name: 'https://mezon.ai/invite/abc-123' });
			expect(readLandingMeetingDesktopAppLink()).toBeNull();
		});
	});

	describe('OpenInDesktopAppModal', () => {
		it('opens the desktop app link on click and supports continuing in browser', () => {
			const onContinueInBrowser = jest.fn();
			let renderer!: TestRenderer;

			act(() => {
				renderer = create(<OpenInDesktopAppModal link="mezonapp://meeting/abc-123" onContinueInBrowser={onContinueInBrowser} />);
			});

			const buttons = renderer.root.findAllByType('button');
			const openButton = buttons.find((button) => button.children.includes('openInDesktopApp.open'));
			const continueButton = buttons.find((button) => button.children.includes('openInDesktopApp.continueInBrowser'));

			expect(openButton).toBeDefined();
			expect(continueButton).toBeDefined();

			act(() => {
				(openButton?.props.onClick as () => void)();
			});
			expect(locationState.href).toBe('mezonapp://meeting/abc-123');
			expect(onContinueInBrowser).not.toHaveBeenCalled();

			act(() => {
				(continueButton?.props.onClick as () => void)();
			});
			expect(onContinueInBrowser).toHaveBeenCalledTimes(1);

			renderer.unmount();
		});

		it('dismisses on Escape key and backdrop click', () => {
			const onContinueInBrowser = jest.fn();
			let renderer!: TestRenderer;

			act(() => {
				renderer = create(<OpenInDesktopAppModal link="mezonapp://meeting/abc-123" onContinueInBrowser={onContinueInBrowser} />);
			});

			act(() => {
				listeners.keydown?.forEach((handler) => handler({ key: 'Escape' }));
			});
			expect(onContinueInBrowser).toHaveBeenCalledTimes(1);

			const dialog = renderer.root.findByProps({ role: 'dialog' });
			const backdropTarget = {};
			act(() => {
				(dialog.props.onMouseDown as (event: { target: unknown; currentTarget: unknown }) => void)({
					target: backdropTarget,
					currentTarget: backdropTarget
				});
			});
			expect(onContinueInBrowser).toHaveBeenCalledTimes(2);

			act(() => {
				renderer.unmount();
			});
		});

		it('shows a not-installed notice and download CTA when the app fails to launch', () => {
			const onContinueInBrowser = jest.fn();
			let renderer!: TestRenderer;

			act(() => {
				renderer = create(<OpenInDesktopAppModal link="mezonapp://meeting/abc-123" onContinueInBrowser={onContinueInBrowser} />);
			});

			const initialDownloadLink = renderer.root.findAllByType('a')[0];
			expect(initialDownloadLink?.props.href).toBe('https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12');

			const openButton = renderer.root.findAllByType('button').find((button) => button.children.includes('openInDesktopApp.open'));
			act(() => {
				(openButton?.props.onClick as () => void)();
			});

			expect(renderer.root.findAllByType('button').some((button) => button.children.includes('openInDesktopApp.opening'))).toBe(true);
			expect(renderer.root.findAllByProps({ role: 'status' })).toHaveLength(0);

			act(() => {
				jest.advanceTimersByTime(DESKTOP_LAUNCH_TIMEOUT_MS);
			});

			const statusNotice = renderer.root.findByProps({ role: 'status' });
			expect(statusNotice.children).toContain('openInDesktopApp.notInstalled');

			const downloadCta = renderer.root.findAllByType('a').find((anchor) => anchor.children.includes('openInDesktopApp.download'));
			expect(downloadCta?.props.href).toBe('https://apps.apple.com/vn/app/mezon-desktop/id6756601798?mt=12');
			expect(downloadCta?.props.target).toBe('_blank');

			act(() => {
				renderer.unmount();
			});
		});

		it('cancels the not-installed fallback when the window blurs or hides after opening the app', () => {
			const onContinueInBrowser = jest.fn();
			let renderer!: TestRenderer;

			act(() => {
				renderer = create(<OpenInDesktopAppModal link="mezonapp://meeting/abc-123" onContinueInBrowser={onContinueInBrowser} />);
			});

			const openButton = renderer.root.findAllByType('button').find((button) => button.children.includes('openInDesktopApp.open'));
			act(() => {
				(openButton?.props.onClick as () => void)();
			});

			act(() => {
				listeners.blur?.forEach((handler) => handler());
			});

			act(() => {
				jest.advanceTimersByTime(DESKTOP_LAUNCH_TIMEOUT_MS);
			});

			expect(renderer.root.findAllByProps({ role: 'status' })).toHaveLength(0);
			expect(renderer.root.findAllByType('button').some((button) => button.children.includes('openInDesktopApp.open'))).toBe(true);

			act(() => {
				renderer.unmount();
			});
		});
	});
});
