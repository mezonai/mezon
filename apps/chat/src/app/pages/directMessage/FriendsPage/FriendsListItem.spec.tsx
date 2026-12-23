import { expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import FriendsListItem from './FriendsListItem';

const { act, create } = jest.requireActual<{ act: (callback: () => void) => void; create: (element: ReactElement) => unknown }>(
	'react-test-renderer'
);

const mockProfile = jest.fn((_props: Record<string, unknown>) => null);
jest.mock(
	'@mezon/components',
	() => ({
		BaseProfile: (props: Record<string, unknown>) => mockProfile(props),
		useRemoveFriendModal: () => ({ openRemoveFriendModal: jest.fn() })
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
jest.mock('@mezon/store', () => ({ EStateFriend: { FRIEND: 0, OTHER_PENDING: 1 }, selectCurrentTabStatus: () => 'pending' }), { virtual: true });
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
	const { userId, status, userStatus } = mockProfile.mock.lastCall?.[0] ?? {};
	return { userId, status, userStatus };
};

it('gives away no status, frame or badge of a hidden person', () => {
	expect(shown('')).toEqual({ userId: '', status: 'Invisible', userStatus: undefined });
	expect(shown('bich')).toEqual({ userId: '7', status: 'Online', userStatus: 'In a meeting' });
});
