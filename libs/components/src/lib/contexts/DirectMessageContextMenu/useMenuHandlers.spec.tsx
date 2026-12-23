import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { useMenuHandlers } from './useMenuHandlers';

type TestRenderer = {
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockHandleMarkAsReadDM = jest.fn();
const mockSetChannelManuallyUnread = jest.fn((payload: unknown) => ({ type: 'channelmeta/setChannelManuallyUnread', payload }));
const mockSetDirectLastSeenTimestamp = jest.fn((payload: unknown) => ({ type: 'channelmeta/setDirectLastSeenTimestamp', payload }));

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => ({ navigate: jest.fn(), toDmGroupPageFromMainApp: jest.fn() }),
		useDirect: () => ({ createDirectMessageWithUser: jest.fn() }),
		useFriends: () => ({ addFriend: jest.fn(), deleteFriend: jest.fn(), blockFriend: jest.fn(), unBlockFriend: jest.fn() }),
		useMarkAsRead: () => ({ handleMarkAsReadDM: mockHandleMarkAsReadDM })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelMetaActions: {
			setChannelManuallyUnread: (payload: unknown) => mockSetChannelManuallyUnread(payload),
			setDirectLastSeenTimestamp: (payload: unknown) => mockSetDirectLastSeenTimestamp(payload)
		},
		channelUsersActions: { removeChannelUsers: jest.fn() },
		channelsActions: { updateChannel: jest.fn() },
		deleteChannel: jest.fn(),
		directActions: { setDmGroupCurrentId: jest.fn(), remove: jest.fn() },
		getStore: () => ({ getState: () => ({}) }),
		removeMemberChannel: jest.fn(),
		selectDirectById: () => undefined,
		selectLatestMessageId: () => 'msg-latest',
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_GROUP: 4 } }), { virtual: true });

describe('useMenuHandlers', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('clears manuallyUnreadChannelIds when marking a DM as read from the DM menu', () => {
		let handlers!: ReturnType<typeof useMenuHandlers>;

		function Harness() {
			handlers = useMenuHandlers({
				userProfile: undefined,
				hasKeyE2ee: false,
				directId: 'dm-1',
				openUserProfile: jest.fn()
			});
			return null;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<Harness />);
		});

		act(() => {
			handlers.handleMarkAsRead('dm-1');
		});

		expect(mockSetChannelManuallyUnread).toHaveBeenCalledWith({ channelId: 'dm-1', messageId: null });
		expect(mockSetDirectLastSeenTimestamp).toHaveBeenCalledWith(
			expect.objectContaining({
				channelId: 'dm-1',
				messageId: 'msg-latest'
			})
		);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'channelmeta/setChannelManuallyUnread',
			payload: { channelId: 'dm-1', messageId: null }
		});
		expect(mockHandleMarkAsReadDM).toHaveBeenCalledWith('dm-1');

		act(() => renderer.unmount());
	});
});
