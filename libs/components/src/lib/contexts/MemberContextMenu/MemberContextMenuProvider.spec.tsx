import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { channelMembersActions, toastActions } from '@mezon/store';
import type * as ReactNamespace from 'react';
import type { ReactElement, ReactNode } from 'react';
import { MemberContextMenuProvider, useMemberContextMenu } from './MemberContextMenuProvider';

type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => unknown[];
		findByProps: (props: Record<string, unknown>) => { props: { onClick: () => void } };
	};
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
const mockUnBlockFriend = jest.fn();
const mockT = (key: string) => key;
const stableAccount = { user: { id: 'self-id' } };
const stableAppNavigation = {
	navigate: mockNavigate,
	toDmGroupPageFromMainApp: mockToDmGroupPageFromMainApp
};
const stableDirect = { createDirectMessageWithUser: mockCreateDirectMessageWithUser };
const stableFriends = {
	addFriend: mockAddFriend,
	deleteFriend: mockDeleteFriend,
	unBlockFriend: mockUnBlockFriend
};
let mockHasAdminPermission = false;

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => stableAppNavigation,
		useDirect: () => stableDirect,
		useFriends: () => stableFriends,
		usePermissionChecker: () => [false, mockHasAdminPermission, false]
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, MY_PENDING: 1, OTHER_PENDING: 2, BLOCK: 3 },
		channelMembersActions: { banUserChannel: jest.fn(), unbanUserChannel: jest.fn() },
		channelUsersActions: { removeChannelUsers: jest.fn() },
		clansActions: { removeClanUsers: jest.fn() },
		selectAllAccount: () => stableAccount,
		selectBanMemberCurrentClanById: () => false,
		selectCurrentChannelCreatorId: () => 'creator-1',
		selectCurrentChannelId: () => 'channel-1',
		selectCurrentChannelType: () => 1,
		selectCurrentClanCreatorId: () => 'clan-creator-1',
		selectCurrentClanId: () => 'clan-1',
		selectFriendById: () => undefined,
		selectFriendStatus: () => () => undefined,
		toastActions: { addToast: jest.fn() },
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		usersClanActions: { fetchListBanUser: jest.fn() }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Menu: ({ children, menu }: { children: ReactNode; menu: ReactNode }) => (
			<>
				{children}
				{menu}
			</>
		)
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: { clanOwner: 'clanOwner', administrator: 'administrator', manageChannel: 'manageChannel' },
		FOR_15_MINUTES_SEC: 900,
		FOR_1_HOUR_SEC: 3600,
		FOR_3_HOURS_SEC: 10800,
		FOR_8_HOURS_SEC: 28800,
		FOR_24_HOURS_SEC: 86400
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({ ChannelType: { CHANNEL_TYPE_THREAD: 6 } }), { virtual: true });
jest.mock('react-contexify', () => ({
	Menu: ({ children }: { children?: unknown }) => children || null,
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
jest.mock('../../components', () => ({ ModalUserProfile: () => null }));
jest.mock('../../components/UserProfileModalInner/index', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/MemberProfile/ModalRemoveMemberClan', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/PanelChannel/ItemPanel', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/ShareContact', () => ({ __esModule: true, default: () => null }));
jest.mock('../../components/RemoveFriendModal', () => ({ __esModule: true, default: () => null }));
jest.mock('./MemberMenuItem', () => ({ MemberMenuItem: () => null }));

describe('MemberContextMenuProvider', () => {
	let originalResizeObserver: unknown;
	let hadResizeObserver = false;

	beforeEach(() => {
		hadResizeObserver = 'ResizeObserver' in globalThis;
		originalResizeObserver = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
		(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
			observe() {
				return undefined;
			}
			unobserve() {
				return undefined;
			}
			disconnect() {
				return undefined;
			}
		};
		mockShowFns.length = 0;
		mockHasAdminPermission = false;
		jest.clearAllMocks();
	});

	afterEach(() => {
		if (hadResizeObserver) {
			(globalThis as { ResizeObserver?: unknown }).ResizeObserver = originalResizeObserver;
		} else {
			delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
		}
	});

	it('keeps the same contextValue identity across irrelevant provider re-renders and delegates showMenu to the latest show', () => {
		const capturedValues: ReturnType<typeof useMemberContextMenu>[] = [];

		function Consumer({ tag }: { tag: string }) {
			const ctx = useMemberContextMenu();
			capturedValues.push(ctx);
			return tag as unknown as ReactElement;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberContextMenuProvider>
					<Consumer tag="first" />
				</MemberContextMenuProvider>
			);
		});

		act(() => {
			renderer.update(
				<MemberContextMenuProvider>
					<Consumer tag="second" />
				</MemberContextMenuProvider>
			);
		});

		expect(capturedValues.length).toBeGreaterThanOrEqual(2);
		expect(capturedValues[1]).toBe(capturedValues[0]);
		expect(mockShowFns.length).toBeGreaterThanOrEqual(2);

		const fakeEvent = { preventDefault: jest.fn() } as unknown as React.MouseEvent;
		capturedValues[0].showMenu(fakeEvent);
		expect(mockShowFns[mockShowFns.length - 1]).toHaveBeenCalledWith({ event: fakeEvent });

		act(() => renderer.unmount());
	});

	it('warns an admin who clicks Ban on the clan owner and still lets them ban another member', async () => {
		mockHasAdminPermission = true;
		let menu!: ReturnType<typeof useMemberContextMenu>;
		function Consumer() {
			menu = useMemberContextMenu();
			return null;
		}

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberContextMenuProvider>
					<Consumer />
				</MemberContextMenuProvider>
			);
		});

		const event = { preventDefault: jest.fn() } as unknown as React.MouseEvent;
		const openMenuFor = (id: string) => act(() => menu.showContextMenu(event, 'channel-1', { id, user: { id } }));

		await openMenuFor('clan-creator-1');
		expect(renderer.root.findAllByProps({ children: 'muteFor15Minutes' })).toHaveLength(0);
		expect(toastActions.addToast).not.toHaveBeenCalled();
		act(() => renderer.root.findByProps({ label: 'member.banChat' }).props.onClick());
		expect(toastActions.addToast).toHaveBeenCalledWith({ message: 'member.cannotBanClanOwner', type: 'warning' });
		expect(channelMembersActions.banUserChannel).not.toHaveBeenCalled();

		await openMenuFor('member-1');
		expect(renderer.root.findAllByProps({ label: 'member.banChat' })).toHaveLength(1);
		act(() => renderer.root.findByProps({ children: 'muteFor15Minutes' }).props.onClick());
		expect(toastActions.addToast).toHaveBeenCalledTimes(1);
		expect(channelMembersActions.banUserChannel).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'channel-1',
			userIds: ['member-1'],
			banTime: 900
		});

		act(() => renderer.unmount());
	});
});
