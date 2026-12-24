import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as ReactNamespace from 'react';
import type { ReactElement } from 'react';
import { DirectMessageContextMenuProvider, useDirectMessageContextMenu } from './DirectMessageContextMenuProvider';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: { (callback: () => Promise<void>): Promise<void>; (callback: () => void): void };
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockShowFns: jest.Mock[] = [];
const mockDispatch = jest.fn();
const mockNavigate = jest.fn();
const mockToDmGroupPageFromMainApp = jest.fn(() => '/dm');
const mockCreateDirectMessageWithUser = jest.fn();
const mockAddFriend = jest.fn();
const mockDeleteFriend = jest.fn();
const mockBlockFriend = jest.fn();
const mockUnBlockFriend = jest.fn();
const mockHandleMarkAsReadDM = jest.fn();
const mockT = (key: string, fallback?: string) => fallback || key;
const stableAccount = { user: { id: 'self-id' } };
const stablePinnedDms: string[] = [];
const stableAppNavigation = {
	navigate: mockNavigate,
	toDmGroupPageFromMainApp: mockToDmGroupPageFromMainApp
};
const stableAppParams = { directId: 'dm-1' };
const stableDirect = { createDirectMessageWithUser: mockCreateDirectMessageWithUser };
const stableFriends = {
	addFriend: mockAddFriend,
	deleteFriend: mockDeleteFriend,
	blockFriend: mockBlockFriend,
	unBlockFriend: mockUnBlockFriend
};
const stableMarkAsRead = { handleMarkAsReadDM: mockHandleMarkAsReadDM };
const stableMezon = {
	sessionRef: { current: null },
	clientRef: { current: null }
};

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => stableAppNavigation,
		useAppParams: () => stableAppParams,
		useDirect: () => stableDirect,
		useFriends: () => stableFriends,
		useMarkAsRead: () => stableMarkAsRead
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, MY_PENDING: 1, OTHER_PENDING: 2, BLOCK: 3 },
		channelMetaActions: { setChannelManuallyUnread: jest.fn(), setDirectLastSeenTimestamp: jest.fn() },
		channelUsersActions: { removeChannelUsers: jest.fn() },
		channelsActions: { updateChannel: jest.fn() },
		deleteChannel: jest.fn(),
		directActions: { setDmGroupCurrentId: jest.fn(), remove: jest.fn(), updateDmGroup: jest.fn() },
		getStore: () => ({ getState: () => ({}) }),
		notificationSettingActions: {
			updateNotiState: jest.fn(),
			setMuteChannel: jest.fn(),
			getNotificationSetting: jest.fn()
		},
		removeMemberChannel: jest.fn(),
		selectAllAccount: () => stableAccount,
		selectCurrentClanId: () => 'clan-1',
		selectDirectById: () => undefined,
		selectFriendById: () => undefined,
		selectHasKeyE2ee: () => false,
		selectLatestMessageId: () => undefined,
		selectNotifiSettingsEntitiesById: () => undefined,
		selectPinnedDms: () => stablePinnedDms,
		selectTheme: () => 'dark',
		selectUpdateDmGroupError: () => () => null,
		selectUpdateDmGroupLoading: () => () => false,
		settingActions: { togglePinDm: jest.fn() },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({
		handleUploadPublicFile: jest.fn(),
		useMezon: () => stableMezon
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EMuteState: { MUTED_INFINITY: 0, UN_MUTE: 1 },
		FOR_15_MINUTES_SEC: 900,
		FOR_1_HOUR_SEC: 3600,
		FOR_3_HOURS_SEC: 10800,
		FOR_8_HOURS_SEC: 28800,
		FOR_24_HOURS_SEC: 86400,
		ValidateSpecialCharacters: () => /^[a-zA-Z0-9_-]+$/
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_DM: 3, CHANNEL_TYPE_GROUP: 4 } }), { virtual: true });
jest.mock('react-contexify', () => ({
	Menu: ({ children }: { children?: unknown }) => children || null,
	Submenu: ({ children }: { children?: unknown }) => children || null,
	useContextMenu: () => {
		const show = jest.fn();
		mockShowFns.push(show);
		return { show, hideAll: jest.fn() };
	}
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('react-modal-hook', () => {
	const React = jest.requireActual<typeof ReactNamespace>('react');
	return {
		useModal: () => [React.useCallback(() => undefined, []), React.useCallback(() => undefined, [])]
	};
});
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-toastify', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('../../components/LeaveGroupModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/ModalEditGroup', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/PanelMember/ItemPanelMember', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/ShareContact', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/RemoveFriendModal', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/UserProfileModalInner', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components', () => ({ ModalUserProfile: () => null }));
jest.mock('../MemberContextMenu', () => ({ MemberMenuItem: () => null }));
jest.mock('../MemberContextMenu/useModals', () => {
	const React = jest.requireActual<typeof ReactNamespace>('react');
	return {
		useModals: () => ({
			openUserProfile: React.useCallback(() => undefined, []),
			openProfileItem: React.useCallback(() => undefined, [])
		})
	};
});

describe('DirectMessageContextMenuProvider contextValue memoization', () => {
	beforeEach(() => {
		mockShowFns.length = 0;
		jest.clearAllMocks();
	});

	it('keeps the same contextValue identity across irrelevant provider re-renders and delegates showMenu to the latest show', () => {
		const capturedValues: ReturnType<typeof useDirectMessageContextMenu>[] = [];

		function Consumer({ tag }: { tag: string }) {
			const ctx = useDirectMessageContextMenu();
			capturedValues.push(ctx);
			return tag as unknown as ReactElement;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<DirectMessageContextMenuProvider contextMenuId="dm-menu-1">
					<Consumer tag="first" />
				</DirectMessageContextMenuProvider>
			);
		});

		act(() => {
			renderer.update(
				<DirectMessageContextMenuProvider contextMenuId="dm-menu-1">
					<Consumer tag="second" />
				</DirectMessageContextMenuProvider>
			);
		});

		expect(capturedValues.length).toBeGreaterThanOrEqual(2);
		expect(capturedValues[1]).toBe(capturedValues[0]);
		expect(mockShowFns.length).toBeGreaterThanOrEqual(2);

		const fakeEvent = { preventDefault: jest.fn() } as unknown as React.MouseEvent;
		capturedValues[0].showMenu(fakeEvent);
		expect(mockShowFns[mockShowFns.length - 1]).toHaveBeenCalledWith({ event: fakeEvent });

		act(() => {
			renderer.update(
				<DirectMessageContextMenuProvider contextMenuId="dm-menu-2">
					<Consumer tag="third" />
				</DirectMessageContextMenuProvider>
			);
		});

		const updatedValue = capturedValues[capturedValues.length - 1];
		expect(updatedValue).not.toBe(capturedValues[0]);
		expect(updatedValue.contextMenuId).toBe('dm-menu-2');

		const secondEvent = { preventDefault: jest.fn() } as unknown as React.MouseEvent;
		updatedValue.showMenu(secondEvent);
		expect(mockShowFns[mockShowFns.length - 1]).toHaveBeenCalledWith({ event: secondEvent });

		act(() => renderer.unmount());
	});
});
