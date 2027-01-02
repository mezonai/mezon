/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import { act, fireEvent, render } from '@testing-library/react';
import type * as ReactModule from 'react';
import { ChannelAppModalHost } from './ChannelAppModalHost';

let mockFocusedApp: ApiChannelAppResponseExtend | undefined;
const mockStateListeners = new Set<() => void>();
const setMockFocusedApp = (next: ApiChannelAppResponseExtend | undefined) => {
	mockFocusedApp = next;
	mockStateListeners.forEach((fn) => fn());
};
const mockDispatch = jest.fn();
let mountCount = 0;
let unmountCount = 0;

jest.mock(
	'@mezon/store',
	() => ({
		channelsActions: {
			removeAppChannelsListShowOnPopUp: (payload: unknown) => ({
				type: 'channels/removeAppChannelsListShowOnPopUp',
				payload
			})
		},
		selectAppChannelFocus: () => mockFocusedApp,
		selectCurrentClanId: () => 'clan-1',
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: { mzClose: 'close' } }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		...jest.requireActual<object>('../../../../../../libs/utils/src/lib/channel-app-launch')
	}),
	{ virtual: true }
);
jest.mock('./ChannelApp', () => {
	const ReactActual = jest.requireActual<typeof ReactModule>('react');
	return {
		ChannelApps: ({ appChannel }: { appChannel: ApiChannelAppResponseExtend }) => {
			ReactActual.useEffect(() => {
				mountCount += 1;
				return () => {
					unmountCount += 1;
				};
			}, []);
			return <div data-testid="channel-apps">{appChannel.app_name}</div>;
		}
	};
});
jest.mock('react-redux', () => {
	const ReactActual = jest.requireActual<typeof ReactModule>('react');
	return {
		useSelector: (selector: (s: unknown) => unknown) => {
			const [, setTick] = ReactActual.useState(0);
			ReactActual.useEffect(() => {
				const cb = () => setTick((n) => n + 1);
				mockStateListeners.add(cb);
				return () => {
					mockStateListeners.delete(cb);
				};
			}, []);
			return selector({});
		}
	};
});

describe('ChannelAppModalHost', () => {
	beforeEach(() => {
		mockFocusedApp = undefined;
		mockStateListeners.clear();
		mockDispatch.mockClear();
		mountCount = 0;
		unmountCount = 0;
	});

	it('stays hidden when no Capp app is focused or when focused app is plain HTML5', () => {
		const { container } = render(<ChannelAppModalHost />);
		expect(container.firstChild).toBeNull();

		act(() => {
			setMockFocusedApp({
				app_id: 'legacy-1',
				channel_id: 'chan-legacy',
				clan_id: 'clan-1',
				app_name: 'Legacy Game',
				app_url: 'https://games.example.com/index.html'
			});
		});
		expect(container.firstChild).toBeNull();
		expect(mountCount).toBe(0);
	});

	it('renders ChannelApps for focused .mza apps and closes via button or Escape', () => {
		mockFocusedApp = {
			app_id: 'capp-1',
			channel_id: 'chan-app-1',
			clan_id: 'clan-1',
			app_name: 'Standup Poll',
			app_url: 'https://cdn.mezon.ai/apps/poll.mza'
		};

		const { getByTestId, getByLabelText } = render(<ChannelAppModalHost />);
		expect(getByTestId('channel-apps').textContent).toBe('Standup Poll');
		expect(mountCount).toBe(1);
		expect(unmountCount).toBe(0);

		fireEvent.click(getByLabelText('Close channel app'));
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channels/removeAppChannelsListShowOnPopUp',
			payload: { clanId: 'clan-1', channelId: 'chan-app-1' }
		});

		mockDispatch.mockClear();
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channels/removeAppChannelsListShowOnPopUp',
			payload: { clanId: 'clan-1', channelId: 'chan-app-1' }
		});
	});

	it('mounts once on first open, reopen, or legacy->capp switch, and remounts once when relaunching or switching while open', () => {
		const appA: ApiChannelAppResponseExtend = {
			app_id: 'capp-a',
			channel_id: 'chan-a',
			clan_id: 'clan-1',
			app_name: 'App A',
			app_url: 'https://cdn.mezon.ai/apps/a.mza'
		};
		const appB: ApiChannelAppResponseExtend = {
			app_id: 'capp-b',
			channel_id: 'chan-b',
			clan_id: 'clan-1',
			app_name: 'App B',
			app_url: 'https://cdn.mezon.ai/apps/b.mza'
		};
		const legacyApp: ApiChannelAppResponseExtend = {
			app_id: 'legacy-1',
			channel_id: 'chan-legacy',
			clan_id: 'clan-1',
			app_name: 'Legacy Game',
			app_url: 'https://games.example.com/index.html'
		};

		const { rerender, getByTestId } = render(<ChannelAppModalHost />);
		expect(mountCount).toBe(0);

		// First open from closed -> mounts once (no double mount)
		act(() => {
			setMockFocusedApp(appA);
		});
		expect(getByTestId('channel-apps').textContent).toBe('App A');
		expect(mountCount).toBe(1);
		expect(unmountCount).toBe(0);

		// Unrelated rerender with same object reference -> 0 extra mounts
		rerender(<ChannelAppModalHost />);
		expect(mountCount).toBe(1);
		expect(unmountCount).toBe(0);

		// Close and reopen -> mounts once
		act(() => {
			setMockFocusedApp(undefined);
		});
		expect(mountCount).toBe(1);
		expect(unmountCount).toBe(1);

		act(() => {
			setMockFocusedApp(appA);
		});
		expect(mountCount).toBe(2);
		expect(unmountCount).toBe(1);

		// Relaunch while already open (new object reference) -> remounts once
		act(() => {
			setMockFocusedApp({ ...appA });
		});
		expect(mountCount).toBe(3);
		expect(unmountCount).toBe(2);

		// Switch directly to another Capp app while open -> remounts once
		act(() => {
			setMockFocusedApp(appB);
		});
		expect(getByTestId('channel-apps').textContent).toBe('App B');
		expect(mountCount).toBe(4);
		expect(unmountCount).toBe(3);

		// Transition through a legacy HTML5 app -> Capp App A mounts once cleanly
		act(() => {
			setMockFocusedApp(legacyApp);
		});
		expect(mountCount).toBe(4);
		expect(unmountCount).toBe(4);

		act(() => {
			setMockFocusedApp(appA);
		});
		expect(mountCount).toBe(5);
		expect(unmountCount).toBe(4);
	});

	it('does not dismiss outer modal on Escape when an in-app overlay is open or event is defaultPrevented', () => {
		const app: ApiChannelAppResponseExtend = {
			app_id: 'capp-overlay',
			channel_id: 'chan-overlay',
			clan_id: 'clan-1',
			app_name: 'Overlay App',
			app_url: 'https://cdn.mezon.ai/apps/overlay.mza'
		};

		const { getByTestId } = render(<ChannelAppModalHost />);
		act(() => {
			setMockFocusedApp(app);
		});

		const inner = getByTestId('channel-apps');
		const overlayMarker = document.createElement('div');
		overlayMarker.setAttribute('data-capp-overlay-open', 'true');
		inner.appendChild(overlayMarker);

		mockDispatch.mockClear();
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(mockDispatch).not.toHaveBeenCalled();

		// When an inner capture listener calls preventDefault() before removing the marker
		overlayMarker.remove();
		const prevent = (ev: KeyboardEvent) => {
			if (ev.key === 'Escape') {
				ev.preventDefault();
			}
		};
		window.addEventListener('keydown', prevent, true);
		try {
			fireEvent.keyDown(window, { key: 'Escape' });
			expect(mockDispatch).not.toHaveBeenCalled();
		} finally {
			window.removeEventListener('keydown', prevent, true);
		}

		// Once overlay is gone and event is not defaultPrevented, Escape closes outer modal
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channels/removeAppChannelsListShowOnPopUp',
			payload: { clanId: 'clan-1', channelId: 'chan-overlay' }
		});
	});

	it('skips Escape when an external .mz-modal-root or [data-mz-portal-modal="true"] modal is open', () => {
		const app: ApiChannelAppResponseExtend = {
			app_id: 'capp-ext-modal',
			channel_id: 'chan-ext-modal',
			clan_id: 'clan-1',
			app_name: 'External Modal App',
			app_url: 'https://cdn.mezon.ai/apps/ext-modal.mza'
		};

		const { container } = render(<ChannelAppModalHost />);
		act(() => {
			setMockFocusedApp(app);
		});
		mockDispatch.mockClear();

		const searchModal = document.createElement('div');
		searchModal.className = 'mz-modal-root';
		document.body.appendChild(searchModal);
		try {
			fireEvent.keyDown(window, { key: 'Escape' });
			expect(mockDispatch).not.toHaveBeenCalled();
		} finally {
			searchModal.remove();
		}

		const portalModal = document.createElement('div');
		portalModal.setAttribute('data-mz-portal-modal', 'true');
		document.body.appendChild(portalModal);
		try {
			fireEvent.keyDown(window, { key: 'Escape' });
			expect(mockDispatch).not.toHaveBeenCalled();
		} finally {
			portalModal.remove();
		}

		// Once external modals are gone, Escape closes the Capp modal normally
		expect(container.querySelector('[role="dialog"]')).not.toBeNull();
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channels/removeAppChannelsListShowOnPopUp',
			payload: { clanId: 'clan-1', channelId: 'chan-ext-modal' }
		});
	});

	it('closes the focused Capp modal when an internal mezon:navigate event fires', () => {
		const app: ApiChannelAppResponseExtend = {
			app_id: 'capp-nav-close',
			channel_id: 'chan-nav-close',
			clan_id: 'clan-1',
			app_name: 'Deep Link App',
			app_url: 'https://cdn.mezon.ai/apps/nav.mza'
		};

		render(<ChannelAppModalHost />);
		act(() => {
			setMockFocusedApp(app);
		});
		mockDispatch.mockClear();

		act(() => {
			window.dispatchEvent(new CustomEvent('mezon:navigate', { detail: { url: '/chat/clans/1/channels/2' } }));
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channels/removeAppChannelsListShowOnPopUp',
			payload: { clanId: 'clan-1', channelId: 'chan-nav-close' }
		});
	});
});
