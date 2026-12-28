/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import { fireEvent, render } from '@testing-library/react';
import { ChannelAppModalHost } from './ChannelAppModalHost';

let mockFocusedApp: ApiChannelAppResponseExtend | undefined;
const mockDispatch = jest.fn();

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
jest.mock('./ChannelApp', () => ({
	ChannelApps: ({ appChannel }: { appChannel: ApiChannelAppResponseExtend }) => <div data-testid="channel-apps">{appChannel.app_name}</div>
}));
jest.mock('react-redux', () => ({ useSelector: (selector: (s: unknown) => unknown) => selector({}) }));

describe('ChannelAppModalHost', () => {
	beforeEach(() => {
		mockFocusedApp = undefined;
		mockDispatch.mockClear();
	});

	it('stays hidden when no Capp app is focused or when focused app is plain HTML5', () => {
		const { container, rerender } = render(<ChannelAppModalHost />);
		expect(container.firstChild).toBeNull();

		mockFocusedApp = {
			app_id: 'legacy-1',
			channel_id: 'chan-legacy',
			clan_id: 'clan-1',
			app_name: 'Legacy Game',
			app_url: 'https://games.example.com/index.html'
		};
		rerender(<ChannelAppModalHost />);
		expect(container.firstChild).toBeNull();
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
});
