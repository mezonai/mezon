import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { captureSentryError } from '@mezon/logger';
import { configureStore } from '@reduxjs/toolkit';
import { ensureSession, fetchDataWithSocketFallback } from '../helpers';
import type { RootState } from '../store';
import type { RolesClanEntity } from './roleclan.slice';
import {
	ROLES_CLAN_FEATURE_KEY,
	RolesClanReducer,
	fetchRolesClan,
	selectRolesClanByUserId,
	selectRolesClanByUserIdMap,
	updateRole,
	updateRoleOrder
} from './roleclan.slice';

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
	selectClanMemberPointEntities: jest.fn()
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

describe('updateRole with remote members', () => {
	it('retains remote members outside the cached clan roster using userProfiles or id fallback', async () => {
		const updateRoleApi = jest.fn().mockResolvedValue(true);
		jest.mocked(ensureSession).mockResolvedValue({ client: { updateRole: updateRoleApi }, session: { token: 't' } } as never);
		const { selectClanMemberPointEntities } = await import('../clanMembers/clan.members');
		jest.mocked(selectClanMemberPointEntities).mockReturnValue({
			'u-local': { id: 'u-local', clan_nick: 'Local', user: { id: 'u-local', username: 'local_user', avatar_url: 'a1' } } as never
		});
		const { selectAllPermissionsDefaultEntities } = await import('../policies/policies.slice');
		jest.mocked(selectAllPermissionsDefaultEntities).mockReturnValue({});

		const role = {
			id: 'role-1',
			title: 'Mods',
			color: '#ff0000',
			slug: 'mods-clan-1',
			permission_list: { permissions: [] },
			role_user_list: { role_users: [] }
		} as unknown as RolesClanEntity;

		const getState = () =>
			({
				rolesclan: { entities: { 'role-1': role } }
			}) as unknown as RootState;

		const result = await updateRole({
			roleId: 'role-1',
			title: 'Mods',
			color: '#ff0000',
			addUserIds: ['u-local', 'u-remote', 'u-id-only'],
			activePermissionIds: [],
			removeUserIds: [],
			removePermissionIds: [],
			clanId: 'clan-1',
			maxPermissionId: '0',
			userProfiles: {
				'u-remote': { username: 'remote_user', display_name: 'Remote User', avatar: 'a2' }
			}
		})(jest.fn() as never, getState, undefined);

		const updated = result.payload as RolesClanEntity;
		expect(updated.role_user_list?.role_users).toEqual([
			expect.objectContaining({ id: 'u-local', display_name: 'Local', username: 'local_user' }),
			{ id: 'u-remote', avatar_url: 'a2', display_name: 'Remote User', username: 'remote_user' },
			{ id: 'u-id-only' }
		]);
	});
});

describe('updateRoleOrder', () => {
	const mockUpdateRoleOrder = jest.fn<(...args: unknown[]) => Promise<void>>();
	const session = { token: 'session-1' };
	const request = { clan_id: 'clan-1', roles: [{ role_id: 'role-1', order: 1 }] };
	const createStore = () => configureStore({ reducer: { [ROLES_CLAN_FEATURE_KEY]: RolesClanReducer } });

	beforeEach(() => {
		jest.clearAllMocks();
		mockUpdateRoleOrder.mockReset();
		jest.mocked(ensureSession).mockResolvedValue({ client: { updateRoleOrder: mockUpdateRoleOrder }, session } as never);
	});

	it('fulfills when the API accepts the new role order', async () => {
		mockUpdateRoleOrder.mockResolvedValueOnce(undefined);
		const actionPromise = createStore().dispatch(updateRoleOrder(request));
		await expect(actionPromise.unwrap()).resolves.toBeUndefined();
		expect(updateRoleOrder.fulfilled.match(await actionPromise)).toBe(true);
		expect(mockUpdateRoleOrder).toHaveBeenCalledWith(session, request);
		expect(captureSentryError).not.toHaveBeenCalled();
	});

	it('keeps the list when the new role order could not be sent', async () => {
		mockUpdateRoleOrder.mockRejectedValueOnce({ message: 'offline' });
		await expect(createStore().dispatch(updateRoleOrder(request)).unwrap()).rejects.toEqual({ message: 'offline' });
		expect(fetchDataWithSocketFallback).not.toHaveBeenCalled();
	});

	it('rejects, reports to Sentry and loads the roles again when the API refuses the new role order', async () => {
		const error = { code: 7, message: 'permission denied' };
		mockUpdateRoleOrder.mockRejectedValueOnce(error);
		jest.mocked(fetchDataWithSocketFallback).mockResolvedValue({ clan_id: 'clan-1', roles: { roles: [] } } as never);
		const store = createStore();
		await store.dispatch(fetchRolesClan({ clanId: 'clan-1' }));
		await store.dispatch(fetchRolesClan({ clanId: 'clan-1' }));
		expect(fetchDataWithSocketFallback).toHaveBeenCalledTimes(1);
		const actionPromise = store.dispatch(updateRoleOrder(request));
		await expect(actionPromise.unwrap()).rejects.toEqual(error);
		const action = await actionPromise;
		expect(updateRoleOrder.rejected.match(action)).toBe(true);
		expect(action.meta).toHaveProperty('error.toast', false);
		expect(captureSentryError).toHaveBeenCalledWith(error, 'UpdateRole/updateRolesOrder');
		expect(fetchDataWithSocketFallback).toHaveBeenCalledTimes(2);
	});
});
