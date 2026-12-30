import { expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import ActivityList from './ActivityList';
import FriendsListItem from './FriendsListItem';

const { act, create } = jest.requireActual<{ act: (callback: () => void) => void; create: (element: ReactElement) => unknown }>(
	'react-test-renderer'
);

const mockProfile = jest.fn((_props: Record<string, unknown>) => null);
const mockActivity = jest.fn((_id: string) => null);
jest.mock('./ActivityListItem', () => ({ __esModule: true, default: ({ user }: { user: { id: string } }) => mockActivity(user.id) }));
jest.mock(
	'@mezon/components',
	() => ({
		BaseProfile: (props: Record<string, unknown>) => mockProfile(props),
		useRemoveFriendModal: () => ({ openRemoveFriendModal: jest.fn() }),
		useVirtualizer: ({ count }: { count: number }) => ({
			getTotalSize: () => 0,
			getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, size: 0, start: 0 }))
		})
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => ({}),
		useDirect: () => ({}),
		useFriends: () => ({}),
		useMemberStatus: (id: string) => (id ? { status: 'Online', user_status: 'In a meeting' } : { status: 'Invisible' })
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		EStateFriend: { FRIEND: 0, OTHER_PENDING: 1 },
		selectAllActivities: () => ['7', '8'].map((user_id) => ({ user_id, activity_type: 1 })),
		selectAllUserDM: () => [],
		selectCurrentTabStatus: () => 'pending',
		selectTheme: () => 'dark'
	}),
	{ virtual: true }
);
jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { resize: 'resize' } }), { virtual: true });
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons20: {} }), { virtual: true });
jest.mock('@mezon/utils', () => ({ ETabUserStatus: { PENDING: 'pending' }, generateE2eId: (id: string) => id }), { virtual: true });
jest.mock('mezon-js', () => ({ ChannelType: {} }));
jest.mock('react-i18next', () => ({ Trans: () => null, useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }));
jest.mock('react-redux', () => ({ useDispatch: () => jest.fn(), useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('react-toastify', () => ({ toast: {} }));

const shown = (username: string) => {
	const friend = { id: '7', state: 1, user: { id: '7', username, display_name: 'Bich' } };
	act(() => {
		create(<FriendsListItem friend={friend} />);
	});
	const { userId, hideIcon, status, userStatus } = mockProfile.mock.lastCall?.[0] ?? {};
	return { userId, hideIcon, status, userStatus };
};

it('gives away no status, frame or badge of a hidden person', () => {
	expect(shown('')).toEqual({ userId: '', hideIcon: true, status: undefined, userStatus: undefined });
	expect(shown('bich')).toEqual({ userId: '7', hideIcon: true, status: undefined, userStatus: 'In a meeting' });
});

it('leaves a hidden person out of the activity column', () => {
	Object.assign(globalThis, { window: { innerHeight: 100, addEventListener: jest.fn(), removeEventListener: jest.fn() } });
	const listFriend = [
		{ id: '7', user: { id: '7', username: '', display_name: 'Hidden user' } },
		{ id: '8', user: { id: '8', username: 'linh', display_name: 'Linh' } }
	];
	act(() => {
		create(<ActivityList listFriend={listFriend} />);
	});
	expect(mockActivity.mock.calls).toEqual([['8']]);
});
