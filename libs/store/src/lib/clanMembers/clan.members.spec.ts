import { describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import { ensureSession, fetchDataWithSocketFallback } from '../helpers';
import type { RootState } from '../store';
import type { UsersClanState } from './clan.members';
import {
	CLAN_USERS_LIST_LIMIT,
	UsersClanAdapter,
	fetchUsersClanPage,
	initialUsersClanState,
	isClanUsersPagePastRoster,
	selectInviteProfile,
	usersClanActions,
	usersClanReducer
} from './clan.members';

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

describe('isClanUsersPagePastRoster', () => {
	it('sends only the pages past the cached roster to the server, for every page size', () => {
		for (const [lastCachedPage, limit] of [
			[100, 10],
			[20, 50],
			[10, 100]
		]) {
			expect(isClanUsersPagePastRoster(1, limit)).toBe(false);
			expect(isClanUsersPagePastRoster(lastCachedPage, limit)).toBe(false);
			expect(isClanUsersPagePastRoster(lastCachedPage + 1, limit)).toBe(true);
		}
	});
});

describe('fetchUsersClanPage', () => {
	const listClanUsers = jest.fn();
	const runPage = (page: number, limit: number) =>
		fetchUsersClanPage({ clanId: CLAN, page, limit })(jest.fn() as never, () => ({}) as never, undefined);

	it('asks the server for the page and limit and returns its members', async () => {
		jest.mocked(ensureSession).mockResolvedValueOnce({ client: { listClanUsers }, session: { token: 't' } } as never);
		jest.mocked(fetchDataWithSocketFallback).mockImplementationOnce(async (_mezon, request, fallback) => {
			expect(request).toEqual({ api_name: 'ListClanUsers', list_clan_user_req: { clan_id: CLAN, page: 11, limit: 100 } });
			await fallback({ token: 't' } as never);
			return { clan_users: [{ user: { id: 'u-1001' } }] } as never;
		});

		const action = await runPage(11, 100);

		expect(listClanUsers).toHaveBeenCalledWith({ token: 't' }, CLAN, 100, 11);
		expect(action.payload).toEqual([{ user: { id: 'u-1001' }, id: 'u-1001' }]);
	});

	it('rejects an answer longer than the limit, which a server that ignores the page sends', async () => {
		jest.mocked(ensureSession).mockResolvedValueOnce({ client: { listClanUsers }, session: { token: 't' } } as never);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValueOnce({
			clan_users: Array.from({ length: CLAN_USERS_LIST_LIMIT }, (_, index) => ({ user: { id: `u-${index}` } }))
		} as never);

		const action = await runPage(11, 100);

		expect(action.type).toBe('UsersClan/fetchUsersClanPage/rejected');
	});
});
