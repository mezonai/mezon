import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import FriendsPage from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
};
type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
		findByType: (type: string) => TestInstance;
		findByProps: (props: Record<string, unknown>) => TestInstance;
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockFriendList = jest.fn((_props: { rows: unknown[] }) => null);
const mockActivityList = jest.fn((_props: { listFriend: unknown[] }) => null);

jest.mock(
	'@mezon/core',
	() => {
		const friendsResult = {
			friends: [
				{
					id: 'f1',
					state: 0,
					user: { id: 'u1', username: 'alice', display_name: 'Alice', online: true }
				},
				{
					id: 'f2',
					state: 0,
					user: { id: 'u2', username: 'bob', display_name: 'Bob', online: false }
				}
			],
			quantityPendingRequest: 0,
			addFriend: jest.fn(),
			acceptFriend: jest.fn(),
			isAddingFriend: false
		};
		const menuResult = { setStatusMenu: jest.fn() };
		return {
			useFriends: () => friendsResult,
			useMenu: () => menuResult
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => {
		const emptyArray: never[] = [];
		return {
			EStateFriend: { MY_PENDING: 1, OTHER_PENDING: 2, BLOCK: 3 },
			channelsActions: { setCurrentChannelId: (payload: unknown) => ({ type: 'channels/setCurrentChannelId', payload }) },
			friendsActions: { changeCurrentStatusTab: (payload: unknown) => ({ type: 'friends/changeTab', payload }) },
			selectApiOrderedDirectMessages: () => emptyArray,
			selectBlockedUsers: () => emptyArray,
			selectCloseMenu: () => false,
			selectCurrentTabStatus: () => 'all',
			selectCurrentUserId: () => 'self-1',
			selectOrderedDirectMessages: () => emptyArray,
			selectStatusMenu: () => true,
			useAppDispatch: () => mockDispatch
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Button: ({ children, ...props }: Record<string, unknown>) => <button {...props}>{children as ReactElement}</button>,
		Image: () => null,
		InputField: ({ needOutline: _needOutline, ...props }: Record<string, unknown>) => <input {...props} />,
		MezonIcon: () => null,
		MzIcons16: { mzDot: 'dot' },
		MzIcons20: { mzFriends: 'friends', mzSearch: 'search' },
		MzIcons24: { mzMenu: 'menu' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EUserStatus: { INVISIBLE: 'invisible' },
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('./FriendsList', () => ({
	__esModule: true,
	default: (props: { rows: unknown[] }) => mockFriendList(props)
}));

jest.mock('./ActivityList', () => ({
	__esModule: true,
	default: (props: { listFriend: unknown[] }) => mockActivityList(props)
}));

jest.mock('./FriendSort', () => ({
	__esModule: true,
	default: () => null
}));

describe('FriendsPage search debounce', () => {
	const originalWindow = globalThis.window;

	beforeEach(() => {
		jest.useFakeTimers();
		Object.defineProperty(globalThis, 'window', {
			value: {},
			configurable: true,
			writable: true
		});
		mockDispatch.mockClear();
		mockFriendList.mockClear();
		mockActivityList.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
		Object.defineProperty(globalThis, 'window', {
			value: originalWindow,
			configurable: true,
			writable: true
		});
	});

	it('keeps input value immediate while debouncing list re-renders to once after rapid typing', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<FriendsPage />);
		});

		expect(mockFriendList).toHaveBeenCalledTimes(1);
		expect(mockFriendList.mock.calls[0][0].rows).toHaveLength(2);
		expect(mockActivityList).toHaveBeenCalledTimes(1);

		const input = renderer.root.findByType('input');
		const typedValues = ['b', 'bo', 'a', 'al', 'ali', 'alic', 'a', 'al', 'ali', 'alice'];

		for (const value of typedValues) {
			act(() => {
				(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } });
				jest.advanceTimersByTime(10);
			});
		}

		expect(renderer.root.findByType('input').props.value).toBe('alice');
		expect(mockFriendList).toHaveBeenCalledTimes(1);
		expect(mockActivityList).toHaveBeenCalledTimes(1);

		act(() => {
			jest.advanceTimersByTime(180);
		});

		expect(mockFriendList).toHaveBeenCalledTimes(2);
		expect(mockFriendList.mock.calls[1][0].rows).toHaveLength(1);
		expect(mockActivityList).toHaveBeenCalledTimes(2);

		act(() => {
			(renderer.root.findByType('input').props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'bob' } });
			jest.advanceTimersByTime(180);
		});

		expect(mockFriendList).toHaveBeenCalledTimes(3);
		expect(mockFriendList.mock.calls[2][0].rows).toHaveLength(1);

		act(() => {
			(renderer.root.findByType('input').props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'alice' } });
			jest.advanceTimersByTime(50);
		});
		expect(mockFriendList).toHaveBeenCalledTimes(3);

		const clearButton = renderer.root.findByProps({ title: 'clearSearch' });
		act(() => {
			(clearButton.props.onClick as () => void)();
		});

		expect(renderer.root.findByType('input').props.value).toBe('');
		expect(mockFriendList).toHaveBeenCalledTimes(4);
		expect(mockFriendList.mock.calls[3][0].rows).toHaveLength(2);

		act(() => {
			jest.advanceTimersByTime(200);
		});
		expect(mockFriendList).toHaveBeenCalledTimes(4);

		act(() => {
			renderer.unmount();
		});
	});

	it('does not render an online tab and only shows all, pending, and block tabs', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<FriendsPage />);
		});

		const tabs = renderer.root.findAllByProps({ 'data-e2e': 'friend_page.tab' });
		expect(tabs).toHaveLength(3);
		expect(tabs.some((tab) => String(tab.children.join('')).toLowerCase().includes('online'))).toBe(false);

		act(() => {
			renderer.unmount();
		});
	});
});
