import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import type { ReactElement } from 'react';
import { MemberProvider, useMemberContext } from './MemberClanContext';

type TestRenderer = {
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
					byClans: mockProfileCache ? { [mockClanId]: { profileCache: mockProfileCache } } : {}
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
});
