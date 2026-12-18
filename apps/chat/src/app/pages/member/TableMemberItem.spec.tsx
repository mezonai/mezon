import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as RoleClanSlice from '@mezon/store';
import type { ReactElement } from 'react';
import TableMemberItem from './TableMemberItem';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: Array<TestInstance | string>;
};

type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
		findByProps: (props: Record<string, unknown>) => TestInstance;
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockState: unknown = {};
const mockUseMemberContext = jest.fn(() => ({ searchQuery: '' }));
let mockPermissions: Record<string, boolean> = {};
let mockMaxPermissionLevel = 0;
let mockRenderTooltipOverlay = false;
let mockAddRoleDestroyOnHide: unknown;

const normalizeStringMock = (str: string) =>
	str?.length
		? str
				.normalize('NFD')
				.replace(/[\u0300-\u036f]/g, '')
				.toUpperCase()
		: '';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		DEFAULT_ROLE_COLOR: '#99aab5',
		EPermission: { manageClan: 'manageClan', clanOwner: 'clanOwner' },
		EPermissionId: {},
		EVERYONE_ROLE_TITLE: '@everyone',
		FOR_5_MINUTES_SEC: 300,
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		getDateLocale: () => undefined,
		normalizeSearchString: (str: string) => normalizeStringMock(str).replace(/[-_+]/g, ' ')
	}),
	{ virtual: true }
);
jest.mock('mezon-js', () => ({}), { virtual: true });
jest.mock('../../../../../../libs/store/src/lib/helpers', () => ({
	ensureSession: jest.fn(),
	fetchDataWithSocketFallback: jest.fn(),
	getMezonCtx: jest.fn(),
	withRetry: jest.fn()
}));
jest.mock('../../../../../../libs/store/src/lib/clanMembers/clan.members', () => ({
	selectEntitesUserClans: jest.fn()
}));
jest.mock('../../../../../../libs/store/src/lib/policies/policies.slice', () => ({
	selectAllPermissionsDefaultEntities: jest.fn()
}));

jest.mock(
	'@mezon/store',
	() => {
		const roleclanSlice = jest.requireActual<typeof RoleClanSlice>('../../../../../../libs/store/src/lib/roleclan/roleclan.slice');
		return {
			rolesClanActions: { update: jest.fn() },
			selectCurrentChannelId: () => 'chan-1',
			selectCurrentClanId: () => 'clan-1',
			selectRolesClanByUserId: roleclanSlice.selectRolesClanByUserId,
			selectRolesClanByUserIdMap: roleclanSlice.selectRolesClanByUserIdMap,
			selectRolesClanEntities: roleclanSlice.selectRolesClanEntities,
			selectUserMaxPermissionLevel: () => mockMaxPermissionLevel,
			useAppDispatch: () => jest.fn(),
			useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
			usersClanActions: { addRoleIdUser: jest.fn(), removeRoleIdUser: jest.fn() }
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/components',
	() => ({
		AvatarImage: () => null,
		ModalRemoveMemberClan: () => null,
		PanelMemberTable: () => null,
		ProNameBadge: () => null,
		TransferOwnerModal: () => null,
		UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null,
		UserProfileModalInner: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/core',
	() => ({
		useChannelMembersActions: () => ({ removeMemberClan: jest.fn() }),
		useMemberContext: () => mockUseMemberContext(),
		useOnClickOutside: jest.fn(),
		usePermissionChecker: (permissions: string[]) => permissions.map((permission) => Boolean(mockPermissions[permission])),
		useRoles: () => ({ updateRole: jest.fn() })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		HighlightMatchBold: (text: string) => text,
		MezonIcon: () => null,
		MzIcons16: { mzCheck: 'check' }
	}),
	{ virtual: true }
);

jest.mock('date-fns', () => ({ format: () => 'Jan 01, 2026' }));
jest.mock('rc-tooltip', () => ({
	__esModule: true,
	default: (props: Record<string, unknown>) => {
		if (Array.isArray(props.trigger)) mockAddRoleDestroyOnHide = props.destroyTooltipOnHide;
		return (
			<>
				{props.children ?? null}
				{mockRenderTooltipOverlay ? (props.overlay ?? null) : null}
			</>
		);
	}
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }), { virtual: true });
jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector(mockState)
}));
jest.mock('react-toastify', () => ({ toast: { success: jest.fn() } }), { virtual: true });
jest.mock('./RoleNameCard', () => ({
	__esModule: true,
	default: ({ roleName, roleColor }: { roleName: string; roleColor: string }) => <span data-role-card={roleName} data-role-color={roleColor} />
}));

describe('TableMemberItem memo and shared role map selector', () => {
	const { selectRolesClanByUserIdMap } = jest.requireMock<{
		selectRolesClanByUserIdMap: { resetRecomputations: () => void; recomputations: () => number };
	}>('@mezon/store');

	beforeEach(() => {
		mockUseMemberContext.mockClear();
		mockPermissions = {};
		mockMaxPermissionLevel = 0;
		mockRenderTooltipOverlay = false;
		mockAddRoleDestroyOnHide = undefined;
		selectRolesClanByUserIdMap.resetRecomputations();
		mockState = {
			clans: { currentClanId: 'clan-1' },
			rolesclan: {
				ids: [],
				entities: {},
				loadingStatus: 'loaded',
				byClans: {
					'clan-1': {
						roles: {
							r1: {
								id: 'r1',
								title: 'Admin',
								color: '#ff0000',
								order_role: 2,
								role_user_list: { role_users: [{ id: 'u1' }, { id: 'u2' }] }
							},
							r2: {
								id: 'r2',
								title: 'Mod',
								color: '#00ff00',
								order_role: 1,
								role_user_list: { role_users: [{ id: 'u1' }] }
							}
						},
						roleMembers: {},
						loadingStatus: 'loaded'
					}
				}
			}
		};
	});

	it('builds the user-role Map once across 3 rows and skips re-rendering rows with identical props', () => {
		const renderThreeRows = () => (
			<>
				<TableMemberItem userId="u1" username="alice" avatar="" displayName="Alice" />
				<TableMemberItem userId="u2" username="bob" avatar="" displayName="Bob" />
				<TableMemberItem userId="u3" username="carol" avatar="" displayName="Carol" />
			</>
		);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(renderThreeRows());
		});

		expect(selectRolesClanByUserIdMap.recomputations()).toBe(1);
		expect(mockUseMemberContext).toHaveBeenCalledTimes(3);

		const roleCards = renderer.root.findAllByProps({});
		const renderedRoleNames = roleCards.map((node) => node.props['data-role-card']).filter((name): name is string => typeof name === 'string');
		expect(renderedRoleNames).toEqual(['Admin', 'Admin']);

		act(() => {
			renderer.update(renderThreeRows());
		});

		expect(selectRolesClanByUserIdMap.recomputations()).toBe(1);
		expect(mockUseMemberContext).toHaveBeenCalledTimes(3);

		act(() => {
			renderer.unmount();
		});
	});
});

describe('TableMemberItem role picker', () => {
	const makeRole = (id: string, title: string, maxPerm: number, users: string[] = []) => ({
		id,
		clan_id: 'clan-1',
		title,
		color: '#111111',
		max_level_permission: maxPerm,
		role_user_list: { role_users: users.map((u) => ({ id: u })) }
	});
	const makeState = (roles: Record<string, unknown>) => ({
		clans: { currentClanId: 'clan-1' },
		rolesclan: { ids: [], entities: {}, loadingStatus: 'loaded', byClans: { 'clan-1': { roles, roleMembers: {}, loadingStatus: 'loaded' } } }
	});
	const renderItem = (r: TestRenderer | null, displayName = 'Alice') => {
		let next = r;
		act(() => {
			const el = <TableMemberItem userId="u1" username="alice" avatar="" displayName={displayName} />;
			if (next) next.update(el);
			else next = create(el);
		});
		return next as TestRenderer;
	};
	const roleTitles = (r: TestRenderer) =>
		r.root.findAllByProps({ 'data-e2e': 'clan_page.member_list.role_settings.add_role.role_name' }).map((n) => n.children.join(''));
	const roleChecks = (r: TestRenderer) =>
		r.root.findAllByProps({ 'data-e2e': 'clan_page.member_list.role_settings.add_role.choose_role' }).map((n) => Boolean(n.props.checked));
	const searchInput = (r: TestRenderer) => r.root.findByProps({ 'aria-label': 'mainRoles.searchRoles' });
	const setQuery = (r: TestRenderer, value: string) => {
		const onChange = searchInput(r).props.onChange as (event: { target: { value: string } }) => void;
		act(() => onChange({ target: { value } }));
	};
	const hasNoRolesText = (r: TestRenderer) => r.root.findAllByType('span').some((n) => n.children.join('') === 'noRolesAvailable');

	beforeEach(() => {
		mockPermissions = { manageClan: true, clanOwner: false };
		mockMaxPermissionLevel = 5;
		mockRenderTooltipOverlay = true;
		mockState = makeState({
			r0: makeRole('r0', '@everyone', 0, ['u1']),
			r1: makeRole('r1', 'Zeta Unassigned', 2, ['u2']),
			r2: makeRole('r2', 'Beta Assigned', 3, ['u1']),
			r3: makeRole('r3', 'Higher Perm', 5, ['u1']),
			r4: makeRole('r4', 'Alpha Unassigned', 1),
			r5: makeRole('r5', 'Đội Quản trị - Team_A', 4, ['u1'])
		});
	});

	it('orders assigned roles first stably, enforces permission guards, sets destroyTooltipOnHide, and regroups on update', () => {
		const renderer = renderItem(null);
		expect(roleTitles(renderer)).toEqual(['Beta Assigned', 'Đội Quản trị - Team_A', 'Zeta Unassigned', 'Alpha Unassigned']);
		expect(roleChecks(renderer)).toEqual([true, true, false, false]);
		expect(mockAddRoleDestroyOnHide).toBe(true);

		mockPermissions = { manageClan: true, clanOwner: true };
		renderItem(renderer, 'Alice Owner');
		expect(roleTitles(renderer)).toEqual(['Beta Assigned', 'Higher Perm', 'Đội Quản trị - Team_A', 'Zeta Unassigned', 'Alpha Unassigned']);

		mockState = makeState({
			r1: makeRole('r1', 'Zeta Unassigned', 2, ['u1']),
			r2: makeRole('r2', 'Beta Assigned', 3),
			r4: makeRole('r4', 'Alpha Unassigned', 1)
		});
		renderItem(renderer, 'Alice Updated');
		expect(roleTitles(renderer)).toEqual(['Zeta Unassigned', 'Beta Assigned', 'Alpha Unassigned']);
		expect(roleChecks(renderer)).toEqual([true, false, false]);

		mockPermissions = { manageClan: false, clanOwner: false };
		renderItem(renderer, 'Alice Member');
		expect(renderer.root.findAllByProps({ 'data-e2e': 'clan_page.member_list.role_settings.add_role.button' })).toHaveLength(0);
		act(() => renderer.unmount());
	});

	it('filters by trimmed normalized name, handles empty and no-role states, and resets search on hide', () => {
		const renderer = renderItem(null);
		expect(searchInput(renderer).props.placeholder).toBe('mainRoles.searchRoles');

		setQuery(renderer, '  doi quan tri   team a  ');
		expect(roleTitles(renderer)).toEqual(['Đội Quản trị - Team_A']);
		setQuery(renderer, 'ĐỘI');
		expect(roleTitles(renderer)).toEqual(['Đội Quản trị - Team_A']);
		setQuery(renderer, 'missing');
		expect(roleTitles(renderer)).toEqual([]);
		expect(hasNoRolesText(renderer)).toBe(true);
		setQuery(renderer, '');
		expect(roleTitles(renderer)).toEqual(['Beta Assigned', 'Đội Quản trị - Team_A', 'Zeta Unassigned', 'Alpha Unassigned']);

		setQuery(renderer, 'zeta');
		mockRenderTooltipOverlay = false;
		renderItem(renderer, 'Alice Hidden');
		mockRenderTooltipOverlay = true;
		renderItem(renderer, 'Alice Reopened');
		expect(searchInput(renderer).props.value).toBe('');

		mockState = makeState({ r0: makeRole('r0', '@everyone', 0, ['u1']), r3: makeRole('r3', 'Higher Perm', 5) });
		renderItem(renderer, 'Alice Empty');
		expect(renderer.root.findAllByProps({ 'aria-label': 'mainRoles.searchRoles' })).toHaveLength(0);
		expect(hasNoRolesText(renderer)).toBe(true);
		act(() => renderer.unmount());
	});
});
