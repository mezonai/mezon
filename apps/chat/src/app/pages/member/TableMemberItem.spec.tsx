import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type * as RoleClanSlice from '@mezon/store';
import type { ReactElement } from 'react';
import TableMemberItem from './TableMemberItem';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findAllByProps: (props: Record<string, unknown>) => TestInstance[];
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
		getDateLocale: () => undefined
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
			clansActions: { transferClan: jest.fn() },
			rolesClanActions: { update: jest.fn() },
			selectCurrentChannelId: () => 'chan-1',
			selectCurrentClanId: () => 'clan-1',
			selectRolesClanByUserId: roleclanSlice.selectRolesClanByUserId,
			selectRolesClanByUserIdMap: roleclanSlice.selectRolesClanByUserIdMap,
			selectRolesClanEntities: roleclanSlice.selectRolesClanEntities,
			selectUserMaxPermissionLevel: () => 0,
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
		usePermissionChecker: () => [false],
		useRoles: () => ({ updateRole: jest.fn() })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/themes',
	() => {
		const { adaptRoleColor } = jest.requireActual<{
			adaptRoleColor: (rawHex: string, surfaceHex: string, targetRatio?: number) => string;
		}>('../../../../../../libs/themes/src/lib/oklchEngine');
		const surfaceContext = {
			themeId: 'mezon_violet',
			chatHex: '#fcfbff',
			sideHex: '#f2effe',
			mentionBgHex: '#f7e5f8',
			targetContrast: 4.5,
			isLight: true,
			isHighContrast: false
		};
		return {
			ThemeManager: {
				subscribe: () => () => undefined,
				getActiveSurfaceContext: () => surfaceContext,
				isLightTheme: () => true
			},
			adaptRoleColor
		};
	},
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
jest.mock('rc-tooltip', () => ({ __esModule: true, default: ({ children }: { children?: unknown }) => children ?? null }));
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
jest.mock('./TransferOwnerModal', () => ({ __esModule: true, default: () => null }));

describe('TableMemberItem memo and shared role map selector', () => {
	const { selectRolesClanByUserIdMap } = jest.requireMock<{
		selectRolesClanByUserIdMap: { resetRecomputations: () => void; recomputations: () => number };
	}>('@mezon/store');

	beforeEach(() => {
		mockUseMemberContext.mockClear();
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
