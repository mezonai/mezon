import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import RoleUserProfile from './RoleUserProfile';

type Node = { type: unknown; props: Record<string, unknown> };
type Rendered = { root: { findAll: (predicate: (node: Node) => boolean) => Node[] } };

const { act, create } = jest.requireActual<{
	act: (cb: () => void) => void;
	create: (element: ReactElement) => Rendered;
}>('react-test-renderer');

const mockRoles = [{ id: 'role-1', title: 'Rowers', active: 1 }];

jest.mock(
	'@mezon/core',
	() => ({
		usePermissionChecker: () => [true],
		useRoles: () => ({ updateRole: jest.fn() }),
		UserRestrictionZone: ({ children }: { children: ReactElement }) => children
	}),
	{ virtual: true }
);
jest.mock(
	'@mezon/store',
	() => ({
		rolesClanActions: {},
		selectAllRolesClan: () => mockRoles,
		selectCurrentClanId: () => 'clan-1',
		selectMemberClanByUserId: () => ({ user: { id: 'user-1' }, role_id: [] }),
		selectRolesClanEntities: () => ({}),
		selectTheme: () => 'dark',
		selectUserMaxPermissionLevel: () => 5,
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		usersClanActions: {}
	}),
	{ virtual: true }
);
jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: {}, MzIcons20: {} }), { virtual: true });
jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		DEFAULT_ROLE_COLOR: '#99aab5',
		EPermission: { manageClan: 'manage-clan', clanOwner: 'clan-owner' },
		EVERYONE_ROLE_TITLE: '@everyone',
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));

const rect = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom, height: bottom - top }) });

describe('RoleUserProfile', () => {
	let rendered: Rendered;
	const openPicker = (panel: { top: number; bottom: number }, buttonTop: number) => {
		const [button] = rendered.root.findAll((node) => node.type === 'button' && node.props.title === 'labels.addRoles');
		const currentTarget = { offsetParent: rect(panel.top, panel.bottom), ...rect(buttonTop, buttonTop + 28) };
		act(() => (button.props.onClick as (event: unknown) => void)({ stopPropagation: jest.fn(), currentTarget }));
		const [picker] = rendered.root.findAll((node) => node.type === 'div' && String(node.props.className).startsWith('absolute'));
		return picker.props.style;
	};

	beforeEach(() => {
		act(() => {
			rendered = create(<RoleUserProfile userID="user-1" />);
		});
	});

	it('opens the role picker above its button and never outside the profile card', () => {
		expect(openPicker({ top: 20, bottom: 620 }, 440)).toEqual({ bottom: 'clamp(0px, calc(100% - 15rem), 180px)' });
	});
});
