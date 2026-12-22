import { describe, expect, it, jest } from '@jest/globals';
import { ensureSession, withRetry } from '../helpers';
import type { RootState } from '../store';
import type { RolesClanEntity } from './roleclan.slice';
import { fetchMembersRole, selectRolesClanByUserId, selectRolesClanByUserIdMap } from './roleclan.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('@mezon/utils', () => ({
	EPermissionId: {},
	FOR_5_MINUTES_SEC: 300
}));
jest.mock('mezon-js', () => ({}));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(),
	withRetry: jest.fn()
}));
jest.mock('../clanMembers/clan.members', () => ({
	selectEntitesUserClans: jest.fn()
}));
jest.mock('../policies/policies.slice', () => ({
	selectAllPermissionsDefaultEntities: jest.fn()
}));

const makeState = (roles: Record<string, RolesClanEntity>, extraTag = 'v1'): RootState =>
	({
		clans: { currentClanId: 'clan-1' },
		rolesclan: {
			ids: [],
			entities: {},
			loadingStatus: 'loaded',
			byClans: {
				'clan-1': {
					roles,
					roleMembers: {},
					loadingStatus: 'loaded'
				}
			}
		},
		unrelated: { extraTag }
	}) as unknown as RootState;

describe('selectRolesClanByUserIdMap and selectRolesClanByUserId', () => {
	it('rebuilds the user-role Map once per roles change and returns deduplicated roles for all rows', () => {
		const role1 = {
			id: 'role-1',
			title: 'Admin',
			order_role: 2,
			role_user_list: { role_users: [{ id: 'u1' }, { id: 'u1' }, { id: 'u2' }] }
		} as unknown as RolesClanEntity;
		const role2 = {
			id: 'role-2',
			title: 'Mod',
			order_role: 1,
			role_user_list: { role_users: [{ id: 'u1' }] }
		} as unknown as RolesClanEntity;
		const role3 = {
			id: 'role-3',
			title: 'Guest',
			role_user_list: { role_users: [] }
		} as unknown as RolesClanEntity;

		const rolesV1: Record<string, RolesClanEntity> = {
			'role-1': role1,
			'role-2': role2,
			'role-3': role3
		};
		const stateV1 = makeState(rolesV1, 'a');

		selectRolesClanByUserIdMap.resetRecomputations();

		const u1Roles = selectRolesClanByUserId(stateV1, 'u1');
		const u2Roles = selectRolesClanByUserId(stateV1, 'u2');
		const u3Roles = selectRolesClanByUserId(stateV1, 'u3');

		expect(selectRolesClanByUserIdMap.recomputations()).toBe(1);
		expect(u1Roles).toEqual([role1, role2]);
		expect(u2Roles).toEqual([role1]);
		expect(u3Roles).toEqual([]);

		const stateSameRoles = makeState(rolesV1, 'b');
		expect(selectRolesClanByUserId(stateSameRoles, 'u1')).toBe(u1Roles);
		expect(selectRolesClanByUserId(stateSameRoles, 'u2')).toBe(u2Roles);
		expect(selectRolesClanByUserId(stateSameRoles, 'u3')).toBe(u3Roles);
		expect(selectRolesClanByUserIdMap.recomputations()).toBe(1);

		const role2Updated = {
			...role2,
			role_user_list: { role_users: [{ id: 'u1' }, { id: 'u2' }] }
		} as unknown as RolesClanEntity;
		const rolesV2: Record<string, RolesClanEntity> = {
			...rolesV1,
			'role-2': role2Updated
		};
		const stateV2 = makeState(rolesV2, 'b');

		const u1RolesV2 = selectRolesClanByUserId(stateV2, 'u1');
		const u2RolesV2 = selectRolesClanByUserId(stateV2, 'u2');
		const u3RolesV2 = selectRolesClanByUserId(stateV2, 'u3');

		expect(selectRolesClanByUserIdMap.recomputations()).toBe(2);
		expect(u1RolesV2).toEqual([role1, role2Updated]);
		expect(u2RolesV2).toEqual([role1, role2Updated]);
		expect(u3RolesV2).toEqual([]);
		expect(u3RolesV2).toBe(u3Roles);
	});

	it('preserves rolesClanEntity insertion order even when it disagrees with order_role and excludes other users roles', () => {
		const roleUndef = {
			id: 'r-undef',
			title: 'NoOrder',
			color: '#111111',
			role_icon: '',
			order_role: undefined,
			role_user_list: { role_users: [{ id: 'user-1' }] }
		} as unknown as RolesClanEntity;
		const role3 = {
			id: 'r-3',
			title: 'Third',
			color: '#333333',
			role_icon: '',
			order_role: 3,
			role_user_list: { role_users: [{ id: 'user-1' }] }
		} as unknown as RolesClanEntity;
		const roleOther = {
			id: 'r-other',
			title: 'OtherUserRole',
			color: '#000000',
			role_icon: '',
			order_role: 0,
			role_user_list: { role_users: [{ id: 'user-2' }] }
		} as unknown as RolesClanEntity;
		const role1 = {
			id: 'r-1',
			title: 'First',
			color: '#aa0000',
			role_icon: '',
			order_role: 1,
			role_user_list: { role_users: [{ id: 'user-1' }] }
		} as unknown as RolesClanEntity;
		const roleZero = {
			id: 'r-zero',
			title: 'Zero',
			color: '#444444',
			role_icon: '',
			order_role: 0,
			role_user_list: { role_users: [{ id: 'user-1' }] }
		} as unknown as RolesClanEntity;
		const role2 = {
			id: 'r-2',
			title: 'Second',
			color: '#22aa00',
			role_icon: '',
			order_role: 2,
			role_user_list: { role_users: [{ id: 'user-1' }] }
		} as unknown as RolesClanEntity;

		const roles = {
			'r-undef': roleUndef,
			'r-3': role3,
			'r-other': roleOther,
			'r-1': role1,
			'r-zero': roleZero,
			'r-2': role2
		} as unknown as Record<string, RolesClanEntity>;

		const user1Roles = selectRolesClanByUserId(makeState(roles), 'user-1');

		expect(user1Roles[0]?.color).toBe('#111111');
		expect(user1Roles.map((role) => role.title)).toEqual(['NoOrder', 'Third', 'First', 'Zero', 'Second']);
		expect(user1Roles).toHaveLength(5);
		expect(selectRolesClanByUserId(makeState(roles), 'user-2').map((role) => role.title)).toEqual(['OtherUserRole']);

		const reorderedRoles = {
			'r-2': role2,
			'r-3': role3,
			'r-1': role1,
			'r-zero': roleZero,
			'r-undef': roleUndef,
			'r-other': roleOther
		} as unknown as Record<string, RolesClanEntity>;

		const reorderedUser1Roles = selectRolesClanByUserId(makeState(reorderedRoles), 'user-1');

		expect(reorderedUser1Roles.map((role) => role.title)).toEqual(['Second', 'Third', 'First', 'Zero', 'NoOrder']);
	});
});

describe('fetchMembersRole', () => {
	const pageOfUsers = (page: number, count: number) => Array.from({ length: count }, (_, index) => ({ id: String((page - 1) * 100 + index + 1) }));

	const runFetch = async (listRoleUsers: jest.Mock) => {
		const mezon = { client: { listRoleUsers }, session: {} };
		(ensureSession as jest.Mock).mockImplementation(async () => mezon);
		(withRetry as jest.Mock).mockImplementation(async (call: unknown) => (call as (session: unknown) => unknown)(mezon.session));
		const dispatch = jest.fn();
		return fetchMembersRole({ roleId: 'role-1', clanId: 'clan-1' })(dispatch, () => ({}), undefined);
	};

	it('collects every page until a page has fewer than 100 users', async () => {
		const sizes = [100, 100, 37];
		const listRoleUsers = jest.fn(async (_session: unknown, _roleId: string, _limit: number, page: number) => ({
			role_users: pageOfUsers(page, sizes[page - 1] ?? 0)
		}));

		const action = await runFetch(listRoleUsers);

		expect(listRoleUsers.mock.calls.map((call) => call.slice(1))).toEqual([
			['role-1', 100, 1],
			['role-1', 100, 2],
			['role-1', 100, 3]
		]);
		expect(fetchMembersRole.fulfilled.match(action)).toBe(true);
		const members = (action.payload as { members: { id: string }[] }).members;
		expect(members).toHaveLength(237);
		expect(members[0].id).toBe('1');
		expect(members[236].id).toBe('237');
	});

	it('confirms a full last page with one empty page', async () => {
		const listRoleUsers = jest.fn(async (_session: unknown, _roleId: string, _limit: number, page: number) => ({
			role_users: page <= 2 ? pageOfUsers(page, 100) : undefined
		}));

		const action = await runFetch(listRoleUsers);

		expect(listRoleUsers).toHaveBeenCalledTimes(3);
		expect((action.payload as { members: unknown[] }).members).toHaveLength(200);
	});

	it('rejects without partial members when a page fails', async () => {
		const listRoleUsers = jest.fn(async (_session: unknown, _roleId: string, _limit: number, page: number) => {
			if (page === 2) {
				throw new Error('socket closed');
			}
			return { role_users: pageOfUsers(page, 100) };
		});

		const action = await runFetch(listRoleUsers);

		expect(listRoleUsers).toHaveBeenCalledTimes(2);
		expect(fetchMembersRole.rejected.match(action)).toBe(true);
	});

	it('stops at the page cap when the listing never ends', async () => {
		const listRoleUsers = jest.fn(async (_session: unknown, _roleId: string, _limit: number, page: number) => ({
			role_users: pageOfUsers(page, 100)
		}));

		const action = await runFetch(listRoleUsers);

		expect(listRoleUsers).toHaveBeenCalledTimes(1000);
		expect(fetchMembersRole.rejected.match(action)).toBe(true);
	});
});
