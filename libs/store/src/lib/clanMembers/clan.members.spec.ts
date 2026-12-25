import { describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import type { RootState } from '../store';
import type { UsersClanState } from './clan.members';
import { UsersClanAdapter, initialUsersClanState, selectInviteProfile, usersClanActions, usersClanReducer } from './clan.members';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	EUserStatus: { ONLINE: 'Online', INVISIBLE: 'Invisible' },
	notificationService: { setUserStatus: jest.fn() }
}));
jest.mock('mezon-js', () => ({}));
jest.mock('react-redux', () => ({ batch: (fn: () => void) => fn() }));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../auth/auth.slice', () => ({ authActions: {} }));
jest.mock('../app/setting.slice', () => ({ settingActions: {} }));
jest.mock('../decorations/decorations.slice', () => ({ fetchClanUserDecorations: jest.fn() }));
jest.mock('../wallet/wallet.slice', () => ({ walletActions: {} }));
jest.mock('../direct/status.slice', () => ({ convertStatusClan: jest.fn(), selectStatusEntities: jest.fn(), statusActions: {} }));
jest.mock('../helpers', () => ({
	getMezonCtx: () => ({}),
	ensureSession: jest.fn(),
	ensureSocket: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	withRetry: jest.fn()
}));

const CLAN = 'clan-1';
const CHANNEL = 'channel-1';
const OTHER_CHANNEL = 'channel-2';

const withMembers = (members: UsersClanEntity[]): UsersClanState => ({
	...initialUsersClanState,
	byClans: { [CLAN]: { entities: UsersClanAdapter.setAll(UsersClanAdapter.getInitialState(), members) } }
});

describe('selectInviteProfile', () => {
	const user = { id: '42', username: 'alice' };
	const state = {
		account: { userProfile: { user: { id: '1', username: 'self' } } },
		friends: { entities: { '2': { user: { id: '2', username: 'bob' } } } },
		usersClan: withMembers([{ id: user.id, user }])
	} as unknown as RootState;

	it('requires an exact match for both the path username and the claimed ID', () => {
		expect(selectInviteProfile(state, 'alice', '42')).toEqual(user);
		expect(selectInviteProfile(state, 'bob', '2')?.id).toBe('2');
		expect(selectInviteProfile(state, 'self', '1')?.id).toBe('1');
		expect(selectInviteProfile(state, 'alice', '2')).toBeUndefined();
		expect(selectInviteProfile(state, 'bob', '42')).toBeUndefined();
		expect(selectInviteProfile(state, 'unknown', '404')).toBeUndefined();
	});

	it('takes the clan name when the friend request hides who the person is', () => {
		const hidden = { ...state, friends: { entities: { '42': { user: { id: '42', username: '', display_name: 'Hidden user' } } } } } as RootState;
		expect(selectInviteProfile(hidden, 'alice', '42')).toEqual(user);
	});
});

const bannedMember: UsersClanEntity = {
	id: 'loaded',
	ban_list: { [CHANNEL]: { banner_id: 'mod', ban_time: 60 }, [OTHER_CHANNEL]: { banner_id: 'mod' } }
};

describe('removeBannedUser', () => {
	it('lifts the channel ban of loaded members and skips members this client has not loaded', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(
			state,
			usersClanActions.removeBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: ['not-loaded', 'loaded'] })
		);

		expect(next.byClans[CLAN].entities.entities['loaded']?.ban_list).toEqual({ [OTHER_CHANNEL]: { banner_id: 'mod' } });
		expect(next.byClans[CLAN].entities.ids).toEqual(['loaded']);
		expect(next.byClans[CLAN].entities.entities['not-loaded']).toBeUndefined();
	});

	it('leaves the state alone when the clan roster is not loaded', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(state, usersClanActions.removeBannedUser({ clanId: 'other-clan', channelId: CHANNEL, userIds: ['loaded'] }));

		expect(next).toBe(state);
	});

	it('ignores a ban event that carries no user ids', () => {
		const state = withMembers([bannedMember]);

		const next = usersClanReducer(
			state,
			usersClanActions.removeBannedUser({ clanId: CLAN, channelId: CHANNEL, userIds: undefined as unknown as string[] })
		);

		expect(next).toBe(state);
	});
});
