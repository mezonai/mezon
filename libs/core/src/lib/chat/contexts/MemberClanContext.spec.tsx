import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import type { ReactElement } from 'react';
import { MemberProvider, useMemberContext } from './MemberClanContext';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockClanId = 'clan-1';
let mockRosterCapped = true;
let mockTotalCount = 150;
let mockLocalMembers: UsersClanEntity[] = [];
let mockRemoteResult: Record<string, unknown> = { users: [] };
let mockProfileCache: Record<string, UsersClanEntity> | undefined;
let mockPartialProfileIds: Record<string, boolean> | undefined;

const mockSearchMentionUsers = jest.fn((payload: unknown) => ({ type: 'UsersClan/searchMentionUsers', payload }));
const mockDispatch = jest.fn(async (action: unknown) => ({
	type: 'UsersClan/searchMentionUsers/fulfilled',
	payload: mockRemoteResult,
	meta: { arg: (action as { payload?: unknown })?.payload, requestStatus: 'fulfilled' }
}));

jest.mock(
	'@mezon/store',
	() => ({
		searchMentionUsers: Object.assign((payload: unknown) => mockSearchMentionUsers(payload), {
			fulfilled: {
				match: (action: { meta?: { requestStatus?: string } }) => action?.meta?.requestStatus === 'fulfilled'
			}
		}),
		selectAllUserClans: () => mockLocalMembers,
		selectClanMembersTotalCount: () => mockTotalCount,
		selectClanRosterCapped: () => mockRosterCapped,
		selectCurrentClanId: () => mockClanId,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) =>
			selector({
				usersClan: {
					byClans:
						mockProfileCache || mockPartialProfileIds
							? {
									[mockClanId]: {
										...(mockProfileCache ? { profileCache: mockProfileCache } : {}),
										...(mockPartialProfileIds ? { partialProfileIds: mockPartialProfileIds } : {})
									}
								}
							: {}
				}
			})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		getNameForPrioritize: (nick: string, display: string, user: string) => nick || display || user,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
		normalizeString: (str: string) =>
			str?.length
				? str
						.normalize('NFD')
						.replace(/[\u0300-\u036f]/g, '')
						.toUpperCase()
				: ''
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

let latestCtx!: ReturnType<typeof useMemberContext>;

const Probe = () => {
	latestCtx = useMemberContext();
	return null;
};

describe('MemberProvider remote member search', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockClanId = 'clan-1';
		mockRosterCapped = true;
		mockTotalCount = 150;
		mockSearchMentionUsers.mockClear();
		mockDispatch.mockClear();
		mockRemoteResult = { users: [] };
		mockProfileCache = undefined;
		mockPartialProfileIds = undefined;
		mockLocalMembers = [
			{
				id: 'u-local',
				clan_nick: 'Alice Local',
				user: { id: 'u-local', username: 'alice_local', display_name: 'Alice Local' }
			}
		];
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('queries searchMentionUsers when roster is capped and merges remote members past page 1', async () => {
		mockRemoteResult = {
			users: [
				{ id: 'u-local', username: 'alice_local', display_name: 'Alice Local', clan_nick: 'Alice Local' },
				{ id: 'u-old', username: 'alice_old', display_name: 'Alice Legacy', clan_nick: 'Alice Older' }
			]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(mockSearchMentionUsers).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: '0',
			text: 'alice'
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-local', 'u-old']);
		renderer.unmount();
	});

	it('skips server search when roster is not capped', async () => {
		mockRosterCapped = false;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
		});

		expect(mockSearchMentionUsers).not.toHaveBeenCalled();
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-local']);
		renderer.unmount();
	});

	it('merges full join timestamps from profileCache for remote search hits', async () => {
		mockProfileCache = {
			'u-old': {
				id: 'u-old',
				clan_id: 'clan-1',
				clan_nick: 'Alice Hydrated',
				user: {
					id: 'u-old',
					username: 'alice_old',
					display_name: 'Alice Legacy',
					create_time_seconds: 1700000000,
					join_time_seconds: 1700086400
				}
			}
		};
		mockRemoteResult = {
			users: [{ id: 'u-old', username: 'alice_old', display_name: 'Alice Legacy', clan_nick: 'Alice Older' }]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		const remoteHit = latestCtx.filteredMembers.find((m) => m.id === 'u-old');
		expect(remoteHit?.clan_nick).toBe('Alice Hydrated');
		expect(remoteHit?.user?.create_time_seconds).toBe(1700000000);
		expect(remoteHit?.user?.join_time_seconds).toBe(1700086400);
		renderer.unmount();
	});

	it('keeps members without memberSince dates last in both asc and desc sort orders', async () => {
		mockLocalMembers = [
			{
				id: 'u-no-date',
				clan_nick: 'Alice NoDate',
				user: { id: 'u-no-date', username: 'alice_nodate', display_name: 'Alice NoDate' }
			},
			{
				id: 'u-zero-date',
				clan_nick: 'Alice ZeroDate',
				user: { id: 'u-zero-date', username: 'alice_zerodate', display_name: 'Alice ZeroDate', join_time_seconds: 0 }
			},
			{
				id: 'u-newer',
				clan_nick: 'Alice Newer',
				user: { id: 'u-newer', username: 'alice_newer', display_name: 'Alice Newer', join_time_seconds: 1700000200 }
			},
			{
				id: 'u-older',
				clan_nick: 'Alice Older',
				user: { id: 'u-older', username: 'alice_older', display_name: 'Alice Older', join_time_seconds: 1700000050 }
			},
			{
				id: 'u-top-level',
				clan_nick: 'Alice TopLevel',
				join_time_seconds: 1700000100,
				user: { id: 'u-top-level', username: 'alice_toplevel', display_name: 'Alice TopLevel' }
			}
		];
		mockRemoteResult = {
			users: [{ id: 'u-remote', username: 'alice_remote', display_name: 'Alice Remote' }]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.sortDirection).toBe('asc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-older', 'u-top-level', 'u-newer', 'u-no-date', 'u-zero-date', 'u-remote']);

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-newer', 'u-top-level', 'u-older', 'u-no-date', 'u-zero-date', 'u-remote']);

		renderer.unmount();
	});

	it('keeps members without joinedMezon dates last in both asc and desc sort orders', async () => {
		mockLocalMembers = [
			{
				id: 'u-no-date',
				clan_nick: 'Alice NoDate',
				user: { id: 'u-no-date', username: 'alice_nodate', display_name: 'Alice NoDate' }
			},
			{
				id: 'u-zero-date',
				clan_nick: 'Alice ZeroDate',
				user: { id: 'u-zero-date', username: 'alice_zerodate', display_name: 'Alice ZeroDate', create_time_seconds: 0 }
			},
			{
				id: 'u-newer',
				clan_nick: 'Alice Newer',
				user: { id: 'u-newer', username: 'alice_newer', display_name: 'Alice Newer', create_time_seconds: 1700000200 }
			},
			{
				id: 'u-older',
				clan_nick: 'Alice Older',
				user: { id: 'u-older', username: 'alice_older', display_name: 'Alice Older', create_time_seconds: 1700000050 }
			},
			{
				id: 'u-top-level',
				clan_nick: 'Alice TopLevel',
				create_time_seconds: 1700000100,
				user: { id: 'u-top-level', username: 'alice_toplevel', display_name: 'Alice TopLevel' }
			}
		];
		mockRemoteResult = {
			users: [{ id: 'u-remote', username: 'alice_remote', display_name: 'Alice Remote' }]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			latestCtx.setSort('joinedMezon');
		});
		expect(latestCtx.sortDirection).toBe('asc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-older', 'u-top-level', 'u-newer', 'u-no-date', 'u-zero-date', 'u-remote']);

		act(() => {
			latestCtx.setSort('joinedMezon');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-newer', 'u-top-level', 'u-older', 'u-no-date', 'u-zero-date', 'u-remote']);

		renderer.unmount();
	});

	it('keeps unhydrated and partial profiles last when sorting by roles while keeping hydrated 0-role members sorted', async () => {
		mockPartialProfileIds = {
			'u-partial': true
		};
		mockLocalMembers = [
			{
				id: 'u-partial',
				clan_nick: 'Alice Partial',
				user: { id: 'u-partial', username: 'alice_partial', display_name: 'Alice Partial' }
			},
			{
				id: 'u-zero-roles',
				clan_nick: 'Alice ZeroRoles',
				role_id: [],
				user: { id: 'u-zero-roles', username: 'alice_zero', display_name: 'Alice ZeroRoles' }
			},
			{
				id: 'u-two-roles',
				clan_nick: 'Alice TwoRoles',
				role_id: ['r-1', 'r-2'],
				user: { id: 'u-two-roles', username: 'alice_two', display_name: 'Alice TwoRoles' }
			},
			{
				id: 'u-one-role',
				clan_nick: 'Alice OneRole',
				role_id: ['r-1'],
				user: { id: 'u-one-role', username: 'alice_one', display_name: 'Alice OneRole' }
			}
		];
		mockRemoteResult = {
			users: [{ id: 'u-remote', username: 'alice_remote', display_name: 'Alice Remote' }]
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			latestCtx.setSort('roles');
		});
		expect(latestCtx.sortDirection).toBe('asc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-zero-roles', 'u-one-role', 'u-two-roles', 'u-partial', 'u-remote']);

		act(() => {
			latestCtx.setSort('roles');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-two-roles', 'u-one-role', 'u-zero-roles', 'u-partial', 'u-remote']);

		renderer.unmount();
	});

	it('keeps remaining unhydrated remote search hits last after hydrating the first 10 when sorted by memberSince', async () => {
		mockLocalMembers = [
			{
				id: 'l-1',
				clan_nick: 'Alice Local One',
				user: { id: 'l-1', username: 'alice_local_1', display_name: 'Alice Local One', join_time_seconds: 1700000100 }
			},
			{
				id: 'l-2',
				clan_nick: 'Alice Local Two',
				user: { id: 'l-2', username: 'alice_local_2', display_name: 'Alice Local Two', join_time_seconds: 1700000200 }
			}
		];
		mockRemoteResult = {
			users: Array.from({ length: 50 }, (_, idx) => ({
				id: `r-${idx}`,
				username: `alice_remote_${idx}`,
				display_name: `Alice Remote ${idx}`
			}))
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('alice');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		act(() => {
			latestCtx.setSort('memberSince');
		});

		expect(latestCtx.filteredMembers).toHaveLength(52);
		expect(latestCtx.filteredMembers.slice(0, 2).map((m) => m.id)).toEqual(['l-1', 'l-2']);
		expect(latestCtx.filteredMembers.slice(2).map((m) => m.id)).toEqual(Array.from({ length: 50 }, (_, idx) => `r-${idx}`));

		mockProfileCache = Object.fromEntries(
			Array.from({ length: 10 }, (_, idx) => [
				`r-${idx}`,
				{
					id: `r-${idx}`,
					clan_id: 'clan-1',
					user: {
						id: `r-${idx}`,
						username: `alice_remote_${idx}`,
						display_name: `Alice Remote ${idx}`,
						join_time_seconds: 1700000110 + idx
					}
				}
			])
		);

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		expect(latestCtx.filteredMembers.slice(0, 12).map((m) => m.id)).toEqual([
			'l-1',
			...Array.from({ length: 10 }, (_, idx) => `r-${idx}`),
			'l-2'
		]);
		expect(latestCtx.filteredMembers.slice(12).map((m) => m.id)).toEqual(Array.from({ length: 40 }, (_, idx) => `r-${idx + 10}`));

		renderer.unmount();
	});
});
