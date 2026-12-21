import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import FriendsPage from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
	findAllByProps: (props: Record<string, unknown>) => TestInstance[];
	findAllByType: (type: string) => TestInstance[];
	findByType: (type: string) => TestInstance;
	findByProps: (props: Record<string, unknown>) => TestInstance;
};
type TestRenderer = {
	root: {
		findByType: (type: string) => TestInstance;
		findAllByType: (type: string) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void | Promise<void>) => Promise<void> | void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

type MockFriend = {
	id: string;
	state: number;
	user: { id: string; username: string; display_name?: string; avatar_url?: string; online?: boolean };
};

const defaultFriends = (): MockFriend[] => [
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
];

let mockFriends: MockFriend[] = defaultFriends();
const mockAddFriend = jest.fn(async () => undefined);
const mockAcceptFriend = jest.fn(async () => undefined);
const mockDispatch = jest.fn();
const mockFriendList = jest.fn((_props: { rows: unknown[] }) => null);
const mockActivityList = jest.fn((_props: { listFriend: unknown[] }) => null);

jest.mock(
	'@mezon/components',
	() => ({
		BaseProfile: ({ avatar, displayName, userStatus }: { avatar: string; displayName: unknown; userStatus?: string }) => (
			<div data-testid="base-profile" data-avatar={avatar}>
				<span>{displayName as ReactElement}</span>
				<span>{userStatus}</span>
			</div>
		)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => {
		const menuResult = { setStatusMenu: jest.fn() };
		return {
			useFriends: () => ({
				friends: mockFriends,
				quantityPendingRequest: 0,
				addFriend: mockAddFriend,
				acceptFriend: mockAcceptFriend,
				isAddingFriend: false
			}),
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
			EStateFriend: { FRIEND: 0, OTHER_PENDING: 1, MY_PENDING: 2, BLOCK: 3 },
			channelsActions: { setCurrentChannelId: (payload: unknown) => ({ type: 'channels/setCurrentChannelId', payload }) },
			decorationsActions: {
				fetchUnknownUserDecorations: (ids: string[]) => ({ type: 'decorations/fetchUnknownUserDecorations', payload: ids })
			},
			friendsActions: {
				changeCurrentStatusTab: (payload: unknown) => ({ type: 'friends/changeTab', payload }),
				findFriendCandidate: (payload: unknown) => ({ type: 'friends/findFriendCandidate', payload })
			},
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
		generateE2eId: (id: string) => id,
		isCtrlkSearchTooShort: (text: string) => [...text.trim()].length < 2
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
		mockFriends = defaultFriends();
		mockAddFriend.mockClear();
		mockAcceptFriend.mockClear();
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
});

const deferred = <T,>() => {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((r) => (resolve = r));
	return { promise, resolve };
};

const flushMicrotasks = async () => {
	await act(async () => {
		await Promise.resolve();
		await Promise.resolve();
	});
};

const textOf = (node: unknown): string => {
	if (typeof node === 'string' || typeof node === 'number') return String(node);
	if (!node || typeof node !== 'object') return '';
	const children = (node as { children?: unknown[] }).children ?? [];
	return children.map(textOf).join('');
};

const openAddFriendForm = () => {
	let renderer!: TestRenderer;
	act(() => {
		renderer = create(<FriendsPage />);
	});
	const addBtn = renderer.root.findAllByType('button').find((b) => textOf(b) === 'addFriend') as TestInstance;
	act(() => {
		(addBtn.props.onClick as () => void)();
	});
	return renderer;
};

const typeQuery = (renderer: TestRenderer, value: string) => {
	const input = renderer.root.findByProps({ 'data-e2e': 'friend_page.input.add_friend' });
	act(() => {
		(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } });
	});
};

const lookupCalls = () =>
	mockDispatch.mock.calls
		.map((call) => call[0] as { type: string; payload?: { text: string; signal: AbortSignal } })
		.filter((action) => action.type === 'friends/findFriendCandidate');

const decorationCalls = () =>
	mockDispatch.mock.calls
		.map((call) => call[0] as { type: string; payload?: string[] })
		.filter((action) => action.type === 'decorations/fetchUnknownUserDecorations');

describe('FriendsPage add-friend candidate lookup', () => {
	const originalWindow = globalThis.window;

	beforeEach(() => {
		jest.useFakeTimers();
		Object.defineProperty(globalThis, 'window', { value: {}, configurable: true, writable: true });
		mockFriends = defaultFriends();
		mockAddFriend.mockClear();
		mockAcceptFriend.mockClear();
		mockDispatch.mockReset();
		mockFriendList.mockClear();
		mockActivityList.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
		Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true, writable: true });
	});

	it('looks up only after 500 ms debounce and skips short or invalid input', async () => {
		mockDispatch.mockResolvedValue({ payload: undefined });
		const renderer = openAddFriendForm();

		typeQuery(renderer, 'a');
		act(() => {
			jest.advanceTimersByTime(600);
		});
		expect(lookupCalls()).toHaveLength(0);

		typeQuery(renderer, 'bad name!');
		act(() => {
			jest.advanceTimersByTime(600);
		});
		expect(lookupCalls()).toHaveLength(0);

		typeQuery(renderer, 'alice');
		act(() => {
			jest.advanceTimersByTime(499);
		});
		expect(lookupCalls()).toHaveLength(0);

		act(() => {
			jest.advanceTimersByTime(1);
		});
		await flushMicrotasks();
		expect(lookupCalls()).toHaveLength(1);
		expect(lookupCalls()[0].payload?.text).toBe('alice');

		typeQuery(renderer, '');
		expect(lookupCalls()[0].payload?.signal.aborted).toBe(true);
		expect(renderer.root.findAllByProps({ 'data-testid': 'friend-candidate' })).toHaveLength(0);

		act(() => {
			renderer.unmount();
		});
	});

	it('aborts older lookup and never renders the answer for abc after typing abcd', async () => {
		const resAbc = deferred<{ payload: Record<string, string> }>();
		const resAbcd = deferred<{ payload: Record<string, string> }>();
		mockDispatch.mockImplementation((action: { type: string; payload?: { text: string } }) => {
			if (action.type !== 'friends/findFriendCandidate') return undefined;
			return action.payload?.text === 'abc' ? resAbc.promise : resAbcd.promise;
		});
		const renderer = openAddFriendForm();

		typeQuery(renderer, 'abc');
		act(() => {
			jest.advanceTimersByTime(500);
		});
		const firstSignal = lookupCalls()[0].payload?.signal;
		expect(firstSignal?.aborted).toBe(false);

		typeQuery(renderer, 'abcd');
		expect(firstSignal?.aborted).toBe(true);
		act(() => {
			jest.advanceTimersByTime(500);
		});

		resAbc.resolve({ payload: { id: 'u-abc', username: 'abc', display_name: 'Old User', avatar_url: 'old.png' } });
		await flushMicrotasks();
		expect(renderer.root.findAllByProps({ 'data-testid': 'friend-candidate' })).toHaveLength(0);
		expect(decorationCalls()).toHaveLength(0);

		resAbcd.resolve({ payload: { id: 'u-abcd', username: 'abcd', display_name: 'New User', avatar_url: 'new.png' } });
		await flushMicrotasks();
		const row = renderer.root.findByProps({ 'data-testid': 'friend-candidate' });
		expect(textOf(row)).toContain('New User');
		expect(textOf(row)).toContain('@abcd');
		expect(decorationCalls()).toEqual([{ type: 'decorations/fetchUnknownUserDecorations', payload: ['u-abcd'] }]);

		act(() => {
			renderer.unmount();
		});
	});

	it.each([
		{ name: 'stranger', state: undefined, displayName: '', expected: 'addFriendModal.sendRequest', isButton: true },
		{ name: 'MY_PENDING', state: 2, displayName: 'Incoming', expected: 'chatWelcome:welcome.accept', isButton: true },
		{ name: 'OTHER_PENDING', state: 1, displayName: 'Outgoing', expected: 'chatWelcome:welcome.friendRequestSentButton', isButton: false },
		{ name: 'FRIEND', state: 0, displayName: 'Pal', expected: 'addFriendModal.alreadyFriends', isButton: false },
		{ name: 'BLOCK', state: 3, displayName: 'Blocked', expected: 'addFriendModal.blockedUser', isButton: false }
	])('shows the right action for $name candidate', async ({ state, displayName, expected, isButton }) => {
		const target = { id: 'u-target', username: 'targetuser', display_name: displayName, avatar_url: 'pic.png' };
		if (state !== undefined) {
			mockFriends = [{ id: target.id, state, user: target }];
		}
		mockDispatch.mockImplementation((action: { type: string }) =>
			action.type === 'friends/findFriendCandidate' ? Promise.resolve({ payload: target }) : undefined
		);
		const renderer = openAddFriendForm();

		typeQuery(renderer, target.username);
		act(() => {
			jest.advanceTimersByTime(500);
		});
		await flushMicrotasks();

		const row = renderer.root.findByProps({ 'data-testid': 'friend-candidate' });
		expect(textOf(row)).toContain(displayName || target.username);
		expect(textOf(row)).toContain('@targetuser');
		expect(textOf(row)).toContain(expected);
		const buttons = row.findAllByType('button');
		expect(buttons).toHaveLength(isButton ? 1 : 0);

		if (state === undefined) {
			await act(async () => {
				(buttons[0].props.onClick as () => void)();
			});
			expect(mockAddFriend).toHaveBeenCalledWith({
				ids: target.id,
				usernames: target.username,
				displayName: target.display_name,
				avatar: target.avatar_url
			});
			expect(renderer.root.findByProps({ 'data-e2e': 'friend_page.input.add_friend' }).props.value).toBe('');
		} else if (state === 2) {
			await act(async () => {
				(buttons[0].props.onClick as () => void)();
			});
			expect(mockAcceptFriend).toHaveBeenCalledWith(target.username, target.id);
			expect(renderer.root.findByProps({ 'data-e2e': 'friend_page.input.add_friend' }).props.value).toBe('');
		}

		act(() => {
			renderer.unmount();
		});
	});

	it('draws nothing when nobody is found and keeps the old send button working', async () => {
		mockDispatch.mockImplementation((action: { type: string }) =>
			action.type === 'friends/findFriendCandidate' ? Promise.resolve({ payload: undefined }) : undefined
		);
		const renderer = openAddFriendForm();

		typeQuery(renderer, 'nobody');
		act(() => {
			jest.advanceTimersByTime(500);
		});
		await flushMicrotasks();

		expect(renderer.root.findAllByProps({ 'data-testid': 'friend-candidate' })).toHaveLength(0);
		expect(decorationCalls()).toHaveLength(0);
		const sendBtn = renderer.root.findByProps({ 'data-e2e': 'friend_page.button.send_friend_request' });
		await act(async () => {
			(sendBtn.props.onClick as () => void)();
		});
		expect(mockAddFriend).toHaveBeenCalledWith({ usernames: 'nobody' });

		act(() => {
			renderer.unmount();
		});
	});
});
