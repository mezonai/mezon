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

	it('keeps row order stable while hydrating rows when sorted by memberSince and re-sorts on header click', async () => {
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

		const initialOrder = ['l-1', 'l-2', ...Array.from({ length: 50 }, (_, idx) => `r-${idx}`)];
		expect(latestCtx.filteredMembers).toHaveLength(52);
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(initialOrder);

		mockProfileCache = Object.fromEntries(
			[...Array.from({ length: 10 }, (_, idx) => idx), 48, 49].map((idx) => [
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

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(initialOrder);
		expect(latestCtx.filteredMembers.slice(50).map((m) => m.id)).toEqual(['r-48', 'r-49']);
		expect(latestCtx.filteredMembers[50].user?.join_time_seconds).toBe(1700000158);
		expect(latestCtx.filteredMembers[51].user?.join_time_seconds).toBe(1700000159);

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.slice(0, 14).map((m) => m.id)).toEqual([
			'l-2',
			'r-49',
			'r-48',
			...Array.from({ length: 10 }, (_, idx) => `r-${9 - idx}`),
			'l-1'
		]);
		expect(latestCtx.filteredMembers.slice(14).map((m) => m.id)).toEqual(Array.from({ length: 38 }, (_, idx) => `r-${idx + 10}`));

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.sortDirection).toBe('asc');
		expect(latestCtx.filteredMembers.slice(0, 14).map((m) => m.id)).toEqual([
			'l-1',
			...Array.from({ length: 10 }, (_, idx) => `r-${idx}`),
			'r-48',
			'r-49',
			'l-2'
		]);
		expect(latestCtx.filteredMembers.slice(14).map((m) => m.id)).toEqual(Array.from({ length: 38 }, (_, idx) => `r-${idx + 10}`));

		renderer.unmount();
	});

	it('keeps last-page row order stable while dates load across memberSince and joinedMezon until header click or new search results', async () => {
		mockLocalMembers = [
			{
				id: 'l-1',
				clan_nick: 'Alice Local One',
				user: {
					id: 'l-1',
					username: 'alice_local_1',
					display_name: 'Alice Local One',
					join_time_seconds: 1700000100,
					create_time_seconds: 1690000100
				}
			},
			{
				id: 'l-2',
				clan_nick: 'Alice Local Two',
				user: {
					id: 'l-2',
					username: 'alice_local_2',
					display_name: 'Alice Local Two',
					join_time_seconds: 1700000200,
					create_time_seconds: 1690000200
				}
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
			latestCtx.setSort('joinedMezon');
		});

		const initialOrder = ['l-1', 'l-2', ...Array.from({ length: 50 }, (_, idx) => `r-${idx}`)];
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(initialOrder);

		mockProfileCache = {
			'r-48': {
				id: 'r-48',
				clan_id: 'clan-1',
				user: {
					id: 'r-48',
					username: 'alice_remote_48',
					display_name: 'Alice Remote 48',
					join_time_seconds: 1700000150,
					create_time_seconds: 1690000050
				}
			},
			'r-49': {
				id: 'r-49',
				clan_id: 'clan-1',
				user: {
					id: 'r-49',
					username: 'alice_remote_49',
					display_name: 'Alice Remote 49',
					join_time_seconds: 1700000120,
					create_time_seconds: 1690000150
				}
			}
		};

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(initialOrder);
		expect(latestCtx.filteredMembers[50].user?.create_time_seconds).toBe(1690000050);
		expect(latestCtx.filteredMembers[51].user?.create_time_seconds).toBe(1690000150);

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.filteredMembers.slice(0, 4).map((m) => m.id)).toEqual(['l-1', 'r-49', 'r-48', 'l-2']);
		expect(latestCtx.filteredMembers.slice(4).map((m) => m.id)).toEqual(Array.from({ length: 48 }, (_, idx) => `r-${idx}`));

		mockRemoteResult = {
			users: [
				{ id: 'r-49', username: 'alice_remote_49', display_name: 'Alice Remote 49' },
				{ id: 'r-48', username: 'alice_remote_48', display_name: 'Alice Remote 48' },
				{ id: 'r-0', username: 'alice_remote_0', display_name: 'Alice Remote 0' }
			]
		};

		act(() => {
			latestCtx.setSearchQuery('alice_');
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['l-1', 'r-49', 'r-48', 'l-2', 'r-0']);

		mockProfileCache = {
			...mockProfileCache,
			'r-0': {
				id: 'r-0',
				clan_id: 'clan-1',
				user: {
					id: 'r-0',
					username: 'alice_remote_0',
					display_name: 'Alice Remote 0',
					join_time_seconds: 1700000050,
					create_time_seconds: 1690000010
				}
			}
		};

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['l-1', 'r-49', 'r-48', 'l-2', 'r-0']);
		expect(latestCtx.filteredMembers[4].user?.join_time_seconds).toBe(1700000050);

		mockTotalCount = 149;
		mockRemoteResult = {
			users: [
				{ id: 'r-0', username: 'alice_remote_0', display_name: 'Alice Remote 0' },
				{ id: 'r-48', username: 'alice_remote_48', display_name: 'Alice Remote 48' },
				{ id: 'r-49', username: 'alice_remote_49', display_name: 'Alice Remote 49' }
			]
		};

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		await act(async () => {
			jest.advanceTimersByTime(250);
			await Promise.resolve();
			await Promise.resolve();
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['r-0', 'l-1', 'r-49', 'r-48', 'l-2']);

		renderer.unmount();
	});

	it('keeps row order stable during partial profile hydration in usersClan for memberSince and roles sorting', async () => {
		mockPartialProfileIds = {
			'u-partial-a': true,
			'u-partial-b': true
		};
		mockLocalMembers = [
			{
				id: 'u-dated',
				clan_nick: 'Alice Dated',
				role_id: ['r-1', 'r-2'],
				user: { id: 'u-dated', username: 'alice_dated', display_name: 'Alice Dated', join_time_seconds: 1700000200 }
			},
			{
				id: 'u-partial-a',
				clan_nick: 'Alice Partial A',
				user: { id: 'u-partial-a', username: 'alice_partial_a', display_name: 'Alice Partial A' }
			},
			{
				id: 'u-partial-b',
				clan_nick: 'Alice Partial B',
				user: { id: 'u-partial-b', username: 'alice_partial_b', display_name: 'Alice Partial B' }
			}
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-dated', 'u-partial-a', 'u-partial-b']);

		mockPartialProfileIds = { 'u-partial-b': true };
		mockLocalMembers = [
			mockLocalMembers[0],
			{
				id: 'u-partial-a',
				clan_nick: 'Alice Partial A',
				role_id: ['r-1'],
				user: { id: 'u-partial-a', username: 'alice_partial_a', display_name: 'Alice Partial A', join_time_seconds: 1700000050 }
			},
			mockLocalMembers[2]
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-dated', 'u-partial-a', 'u-partial-b']);
		expect(latestCtx.filteredMembers[1].user?.join_time_seconds).toBe(1700000050);

		act(() => {
			latestCtx.setSort('roles');
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-partial-a', 'u-dated', 'u-partial-b']);

		mockPartialProfileIds = undefined;
		mockLocalMembers = [
			mockLocalMembers[0],
			mockLocalMembers[1],
			{
				id: 'u-partial-b',
				clan_nick: 'Alice Partial B',
				role_id: [],
				user: { id: 'u-partial-b', username: 'alice_partial_b', display_name: 'Alice Partial B', join_time_seconds: 1700000010 }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-partial-a', 'u-dated', 'u-partial-b']);
		expect(latestCtx.filteredMembers[2].role_id).toEqual([]);

		act(() => {
			latestCtx.setSort('roles');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-dated', 'u-partial-a', 'u-partial-b']);

		renderer.unmount();
	});

	it('re-sorts all members by name when next page or newly joined members arrive with no search active', () => {
		mockLocalMembers = [
			{
				id: 'u-charlie',
				clan_nick: 'Charlie',
				user: { id: 'u-charlie', username: 'charlie', display_name: 'Charlie' }
			},
			{
				id: 'u-zara',
				clan_nick: 'Zara',
				user: { id: 'u-zara', username: 'zara', display_name: 'Zara' }
			}
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSort('name');
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-charlie', 'u-zara']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-alice',
				clan_nick: 'Alice',
				user: { id: 'u-alice', username: 'alice', display_name: 'Alice' }
			},
			{
				id: 'u-mike',
				clan_nick: 'Mike',
				user: { id: 'u-mike', username: 'mike', display_name: 'Mike' }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-alice', 'u-charlie', 'u-mike', 'u-zara']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-aaron',
				clan_nick: 'Aaron',
				user: { id: 'u-aaron', username: 'aaron', display_name: 'Aaron' }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-aaron', 'u-alice', 'u-charlie', 'u-mike', 'u-zara']);

		act(() => {
			latestCtx.setSort('name');
		});
		expect(latestCtx.sortDirection).toBe('desc');
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-zara', 'u-mike', 'u-charlie', 'u-alice', 'u-aaron']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-yuki',
				clan_nick: 'Yuki',
				user: { id: 'u-yuki', username: 'yuki', display_name: 'Yuki' }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-zara', 'u-yuki', 'u-mike', 'u-charlie', 'u-alice', 'u-aaron']);

		renderer.unmount();
	});

	it('keeps order on removal and hydration with no search active, then re-sorts all when members are added or rejoin', () => {
		mockLocalMembers = [
			{
				id: 'u-1',
				clan_nick: 'One',
				user: { id: 'u-1', username: 'one', display_name: 'One', join_time_seconds: 1700000100 }
			},
			{
				id: 'u-2',
				clan_nick: 'Two',
				user: { id: 'u-2', username: 'two', display_name: 'Two', join_time_seconds: 1700000300 }
			},
			{
				id: 'u-3',
				clan_nick: 'Three',
				user: { id: 'u-3', username: 'three', display_name: 'Three' }
			}
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-1', 'u-2', 'u-3']);

		mockLocalMembers = [
			mockLocalMembers[0],
			{
				id: 'u-3',
				clan_nick: 'Three',
				user: { id: 'u-3', username: 'three', display_name: 'Three', join_time_seconds: 1700000050 }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-1', 'u-3']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-4',
				clan_nick: 'Four',
				user: { id: 'u-4', username: 'four', display_name: 'Four', join_time_seconds: 1700000200 }
			},
			{
				id: 'u-5',
				clan_nick: 'Five',
				user: { id: 'u-5', username: 'five', display_name: 'Five', join_time_seconds: 1700000010 }
			},
			{
				id: 'u-6',
				clan_nick: 'Six',
				user: { id: 'u-6', username: 'six', display_name: 'Six' }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-5', 'u-3', 'u-1', 'u-4', 'u-6']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-2',
				clan_nick: 'Two',
				user: { id: 'u-2', username: 'two', display_name: 'Two', join_time_seconds: 1700000300 }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-5', 'u-3', 'u-1', 'u-4', 'u-2', 'u-6']);

		renderer.unmount();
	});

	it('omits removed members and appends newly added matching members without reshuffling existing rows during active search', () => {
		mockRosterCapped = false;
		mockLocalMembers = [
			{
				id: 'u-1',
				clan_nick: 'Member One',
				user: { id: 'u-1', username: 'member_one', display_name: 'Member One', join_time_seconds: 1700000100 }
			},
			{
				id: 'u-2',
				clan_nick: 'Member Two',
				user: { id: 'u-2', username: 'member_two', display_name: 'Member Two', join_time_seconds: 1700000300 }
			},
			{
				id: 'u-3',
				clan_nick: 'Member Three',
				user: { id: 'u-3', username: 'member_three', display_name: 'Member Three' }
			}
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});

		act(() => {
			latestCtx.setSearchQuery('member');
			latestCtx.setSort('memberSince');
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-1', 'u-2', 'u-3']);

		mockLocalMembers = [
			mockLocalMembers[0],
			{
				id: 'u-3',
				clan_nick: 'Member Three',
				user: { id: 'u-3', username: 'member_three', display_name: 'Member Three', join_time_seconds: 1700000050 }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-1', 'u-3']);

		mockLocalMembers = [
			...mockLocalMembers,
			{
				id: 'u-4',
				clan_nick: 'Member Four',
				user: { id: 'u-4', username: 'member_four', display_name: 'Member Four', join_time_seconds: 1700000200 }
			},
			{
				id: 'u-5',
				clan_nick: 'Member Five',
				user: { id: 'u-5', username: 'member_five', display_name: 'Member Five', join_time_seconds: 1700000010 }
			},
			{
				id: 'u-6',
				clan_nick: 'Member Six',
				user: { id: 'u-6', username: 'member_six', display_name: 'Member Six' }
			}
		];

		act(() => {
			renderer.update(
				<MemberProvider>
					<Probe />
				</MemberProvider>
			);
		});
		expect(latestCtx.filteredMembers.map((m) => m.id)).toEqual(['u-1', 'u-3', 'u-5', 'u-4', 'u-6']);

		renderer.unmount();
	});
});
