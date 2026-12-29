import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { RolesClanEntity } from '@mezon/store';
import type { UsersClanEntity } from '@mezon/utils';
import type { ReactElement } from 'react';
import { AddMembersModal } from '../AddMembersModal';
import SettingManageMembers from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn();
const mockUpdateRole = jest.fn<() => Promise<unknown>>().mockResolvedValue(undefined);
let mockUsersClan: UsersClanEntity[] = [];
let mockRoleMemberIds: string[] = [];
let mockRemoteUsers: Array<{
	id?: string;
	username?: string;
	display_name?: string;
	avatar_url?: string;
	clan_nick?: string;
	clan_avatar?: string;
}> = [];
let mockRemotePending = false;
let mockStoreState: Record<string, unknown> = {};

jest.mock(
	'@mezon/core',
	() => ({
		useRoles: () => ({ updateRole: mockUpdateRole })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		CLAN_PROFILE_LOOKUP_MAX: 100,
		getNewAddMembers: () => mockRoleMemberIds,
		getSelectedRoleId: () => 'role-1',
		selectAllUserClans: () => mockUsersClan,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentRoleIcon: () => '',
		selectTheme: () => 'dark',
		setAddMemberRoles: (ids: string[]) => ({ type: 'role/setAddMemberRoles', payload: ids }),
		useAppDispatch: () => mockDispatch,
		usersClanActions: {
			fetchMissingClanMembers: (payload: unknown) => ({ type: 'usersClan/fetchMissingClanMembers', payload }),
			removeRoleIdUser: (payload: unknown) => ({ type: 'usersClan/removeRoleIdUser', payload }),
			updateManyRoleIds: (payload: unknown) => ({ type: 'usersClan/updateManyRoleIds', payload })
		}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		ButtonLoading: (props: Record<string, unknown>) => (
			<button type="button" onClick={props.onClick as () => void}>
				{props.label as string}
			</button>
		),
		InputField: (props: Record<string, unknown>) => <input {...props} />,
		MezonIcon: () => null,
		MzIcons20: { mzClose: 'close', mzRole: 'role' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		ThemeApp: { Light: 'light', Dark: 'dark' },
		createImgproxyUrl: (url: string) => url,
		getAvatarForPrioritize: (clanAvatar?: string, avatar?: string) => clanAvatar || avatar || '',
		getNameForPrioritize: (clanNick?: string, displayName?: string, username?: string) => clanNick || displayName || username || '',
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useDispatch: () => mockDispatch,
	useSelector: (selector: (state: unknown) => unknown) => selector(mockStoreState)
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

jest.mock('react-toastify', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

jest.mock('../../../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../../../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

jest.mock('../../../ChannelSetting/Component/useRemoteClanMembers', () => ({
	clanUserFromMentionUser: (user: {
		id?: string;
		username?: string;
		display_name?: string;
		avatar_url?: string;
		clan_nick?: string;
		clan_avatar?: string;
	}) => ({
		id: user.id ?? '',
		clan_nick: user.clan_nick,
		clan_avatar: user.clan_avatar,
		user: {
			id: user.id,
			username: user.username,
			display_name: user.display_name,
			avatar_url: user.avatar_url
		}
	}),
	memberNames: (member: UsersClanEntity) => [member.clan_nick, member.user?.display_name, member.user?.username],
	useRemoteClanMembers: () => ({
		users: mockRemoteUsers,
		pending: mockRemotePending,
		profilesOf: (userIds: string[]) => {
			const out: Record<string, { username: string; display_name: string; avatar: string }> = {};
			for (const uid of userIds) {
				const found = mockRemoteUsers.find((u) => u.id === uid);
				if (found) {
					out[uid] = {
						username: found.username ?? '',
						display_name: found.display_name ?? '',
						avatar: found.avatar_url ?? ''
					};
				}
			}
			return out;
		}
	})
}));

describe('SettingManageMembers and AddMembersModal beyond page 1', () => {
	const rolesClan = [
		{
			id: 'role-1',
			title: 'Moderators',
			color: '#112233',
			slug: 'moderators-clan-1',
			role_user_list: {
				role_users: [
					{ id: 'u-1', username: 'recent_user', display_name: 'Recent User' },
					{ id: 'u-old', username: 'legacy_mod', display_name: 'Legacy Mod' },
					{ id: 'u-id-only' }
				]
			}
		}
	] as unknown as RolesClanEntity[];

	beforeEach(() => {
		mockDispatch.mockReset();
		mockUpdateRole.mockClear();
		mockRemoteUsers = [];
		mockRemotePending = false;
		mockStoreState = {};
		mockUsersClan = [
			{
				id: 'u-1',
				user: { id: 'u-1', username: 'recent_user', display_name: 'Recent User' }
			}
		];
		mockRoleMemberIds = ['u-1', 'u-old', 'u-id-only'];
	});

	it('renders and searches role members missing from page 1 and fetches missing profiles for unnamed IDs', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});

		const items = renderer.root.findAllByType('li');
		expect(items).toHaveLength(3);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-id-only'] }
		});

		const input = renderer.root.findAllByType('input')[0];
		act(() => {
			(input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'legacy' } });
		});

		const filteredItems = renderer.root.findAllByType('li');
		expect(filteredItems).toHaveLength(1);
		const spans = filteredItems[0].findAllByType('span').map((s) => s.props.children);
		expect(spans).toContain('Legacy Mod');
		renderer.unmount();
	});

	it('lists and adds remote search results in AddMembersModal with userProfiles', async () => {
		mockRemoteUsers = [{ id: 'u-999', username: 'old_member', display_name: 'Old Member', clan_nick: 'Old Nick', avatar_url: 'av-999' }];
		const onAddMemberProfiles = jest.fn();
		const onClose = jest.fn();

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(
				<AddMembersModal
					isOpen={true}
					RolesClan={rolesClan}
					onClose={onClose}
					hasPermissionEdit={true}
					onAddMemberProfiles={onAddMemberProfiles}
				/>
			);
		});

		const searchInput = renderer.root.findAll((n) => n.type === 'input' && n.props.type === 'text')[0];
		act(() => {
			(searchInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'old' } });
		});

		const checkboxes = renderer.root.findAll((n) => n.type === 'input' && n.props.type === 'checkbox');
		expect(checkboxes.map((cb) => cb.props.id)).toContain('u-999');

		const remoteCheckbox = checkboxes.find((cb) => cb.props.id === 'u-999')!;
		act(() => {
			(remoteCheckbox.props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } });
		});

		const addBtn = renderer.root.findAllByType('button').find((b) => b.props.children === 'setupMember.add')!;
		await act(async () => {
			await (addBtn.props.onClick as () => Promise<void>)();
		});

		expect(mockUpdateRole).toHaveBeenCalledWith('clan-1', 'role-1', 'Moderators', '#112233', ['u-999'], [], [], [], '', {
			'u-999': {
				username: 'old_member',
				display_name: 'Old Member',
				avatar: 'av-999'
			}
		});
		expect(onAddMemberProfiles).toHaveBeenCalledWith({
			'u-999': {
				username: 'old_member',
				display_name: 'Old Member',
				avatar: 'av-999'
			}
		});
		expect(onClose).toHaveBeenCalled();
		renderer.unmount();
	});

	it('asks once per unnamed role member ID across profileCache evictions and resets on reconnect', () => {
		mockRoleMemberIds = ['u-1', 'u-cached', 'u-miss-1', 'u-miss-2'];
		mockStoreState = {
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						profileCache: {
							'u-cached': { id: 'u-cached', user: { id: 'u-cached', username: 'cached_user', display_name: 'Cached User' } }
						},
						profileCacheEpoch: 0
					}
				}
			}
		};

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-miss-1', 'u-miss-2'] }
		});

		mockDispatch.mockClear();
		mockStoreState = {
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						profileCache: {},
						profileCacheEpoch: 0
					}
				}
			}
		};

		act(() => {
			renderer.update(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-cached'] }
		});

		mockDispatch.mockClear();
		act(() => {
			renderer.update(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});
		expect(mockDispatch).not.toHaveBeenCalled();

		mockStoreState = {
			usersClan: {
				reconnectEpoch: 1,
				byClans: {
					'clan-1': {
						profileCache: {},
						profileCacheEpoch: 1
					}
				}
			}
		};
		act(() => {
			renderer.update(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-cached', 'u-miss-1', 'u-miss-2'] }
		});
		renderer.unmount();
	});

	it('fetches >100 unnamed role members sequentially batch by batch and cancels remaining batches on unmount', async () => {
		const missingIds = Array.from({ length: 300 }, (_, i) => `u-miss-${i}`);
		mockRoleMemberIds = missingIds;
		mockStoreState = {
			usersClan: {
				reconnectEpoch: 0,
				byClans: {
					'clan-1': {
						profileCache: {},
						profileCacheEpoch: 0
					}
				}
			}
		};

		const resolvers: Array<() => void> = [];
		mockDispatch.mockImplementation((action: unknown) => {
			if ((action as { type?: string })?.type === 'usersClan/fetchMissingClanMembers') {
				return new Promise<void>((resolve) => {
					resolvers.push(resolve);
				});
			}
			return undefined;
		});

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});

		const missingCalls = () =>
			mockDispatch.mock.calls.map(([action]) => action as { type?: string }).filter((a) => a?.type === 'usersClan/fetchMissingClanMembers');
		expect(missingCalls()).toHaveLength(1);
		expect(missingCalls()[0]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: missingIds.slice(0, 100) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(2);
		expect(missingCalls()[1]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: missingIds.slice(100, 200) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(3);
		expect(missingCalls()[2]).toEqual({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: missingIds.slice(200, 300) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(3);
		renderer.unmount();

		// Unmounting mid-batch cancels remaining batches.
		mockDispatch.mockClear();
		act(() => {
			renderer = create(<SettingManageMembers RolesClan={rolesClan} hasPermissionEdit={true} />);
		});
		expect(missingCalls()).toHaveLength(1);
		act(() => {
			renderer.unmount();
		});
		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(missingCalls()).toHaveLength(1);
	});
});
