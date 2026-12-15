import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { ItemSetting } from '../ItemObj';
import SettingSidebar from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
		findAllByType: (type: unknown) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

let mockPerms: [boolean, boolean, boolean, boolean] = [false, false, false, false];
let mockCanViewArchivedChannels = false;

jest.mock(
	'@mezon/core',
	() => ({
		usePermissionChecker: () => mockPerms
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		authActions: { logOut: jest.fn() },
		selectAllAccount: () => ({ user: { username: 'tester' } }),
		selectCloseMenu: () => false,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanIsOnboarding: () => false,
		selectCurrentClanName: () => 'Test Clan',
		selectIsCommunityEnabled: () => false,
		useAppDispatch: () => jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		LogoutModal: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: {
			clanOwner: 'clanOwner',
			manageClan: 'manageClan',
			manageChannel: 'manageChannel',
			administrator: 'administrator'
		},
		generateE2eId: (id: string) => id
	}),
	{ virtual: true }
);

jest.mock(
	'react-redux',
	() => ({
		useSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'react-i18next',
	() => ({
		useTranslation: () => ({ t: (k: string) => k })
	}),
	{ virtual: true }
);

jest.mock('../hooks/useCanViewArchivedChannels', () => ({
	useCanViewArchivedChannels: () => ({ canViewArchivedChannels: mockCanViewArchivedChannels })
}));

const renderSidebar = () => {
	let renderer!: TestRenderer;
	act(() => {
		renderer = create(
			<SettingSidebar onClickItem={jest.fn()} handleMenu={jest.fn()} currentSetting={ItemSetting.OVERVIEW} setIsShowDeletePopup={jest.fn()} />
		);
	});
	return renderer;
};

const getSectionTitles = (renderer: TestRenderer) =>
	renderer.root
		.findAll((node) => node.type === 'p' && node.props['data-e2e'] === 'clan_page.settings.sidebar.title')
		.map((node) => node.props.children as string);

const getItemButtons = (renderer: TestRenderer) =>
	renderer.root.findAll((node) => node.type === 'button' && node.props['data-e2e'] === 'clan_page.settings.sidebar.item');

const getAllItemTexts = (renderer: TestRenderer) =>
	getItemButtons(renderer).map((btn) => {
		const children = btn.props.children as Array<{ props?: { children?: string } }>;
		return children?.[0]?.props?.children ?? '';
	});

describe('SettingSidebar hierarchy and permissions', () => {
	beforeEach(() => {
		mockPerms = [false, false, false, false];
		mockCanViewArchivedChannels = false;
	});

	it('renders all 5 section titles in order, Transfer Ownership between Clan Pro and Roles, indented items, and Delete Clan for owner', () => {
		mockPerms = [true, true, true, true];
		mockCanViewArchivedChannels = true;

		const r = renderSidebar();

		expect(getSectionTitles(r)).toEqual([
			'sidebar.sectionTitles.general',
			'sidebar.sectionTitles.emotions',
			'sidebar.sectionTitles.apps',
			'sidebar.sectionTitles.moderation',
			'sidebar.sectionTitles.community'
		]);

		const items = getAllItemTexts(r);
		expect(items).toEqual([
			'sidebar.items.overview',
			'sidebar.items.clanPro',
			'transferOwnership',
			'sidebar.items.roles',
			'sidebar.items.categoryOrder',
			'sidebar.items.archivedChannels',
			'sidebar.items.emoji',
			'sidebar.items.imageStickers',
			'sidebar.items.voiceStickers',
			'sidebar.items.integrations',
			'sidebar.items.auditLog',
			'sidebar.items.joinRequests',
			'sidebar.items.voiceAccess',
			'sidebar.items.onboarding',
			'sidebar.items.enableCommunity'
		]);
		for (const btn of getItemButtons(r)) {
			expect(String(btn.props.className)).toContain('pl-6');
		}

		const deleteButtons = r.root.findAll((node) => node.type === 'button' && node.props['data-e2e'] === 'clan_page.settings.sidebar.delete');
		expect(deleteButtons).toHaveLength(1);
		r.unmount();
	});

	it('hides Transfer Ownership, Join Requests, and Delete Clan for non-owner administrators while preserving titles and order', () => {
		mockPerms = [false, true, true, true];
		mockCanViewArchivedChannels = true;

		const r = renderSidebar();

		expect(getSectionTitles(r)).toEqual([
			'sidebar.sectionTitles.general',
			'sidebar.sectionTitles.emotions',
			'sidebar.sectionTitles.apps',
			'sidebar.sectionTitles.moderation',
			'sidebar.sectionTitles.community'
		]);

		const items = getAllItemTexts(r);
		expect(items).not.toContain('transferOwnership');
		expect(items).not.toContain('sidebar.items.joinRequests');
		expect(items.slice(0, 5)).toEqual([
			'sidebar.items.overview',
			'sidebar.items.clanPro',
			'sidebar.items.roles',
			'sidebar.items.categoryOrder',
			'sidebar.items.archivedChannels'
		]);

		const deleteButtons = r.root.findAll((node) => node.type === 'button' && node.props['data-e2e'] === 'clan_page.settings.sidebar.delete');
		expect(deleteButtons).toHaveLength(0);
		r.unmount();
	});

	it('hides Transfer Ownership and hides titles of empty groups for plain members', () => {
		mockPerms = [false, false, false, false];
		mockCanViewArchivedChannels = false;

		const r = renderSidebar();

		expect(getSectionTitles(r)).toEqual(['sidebar.sectionTitles.general', 'sidebar.sectionTitles.emotions']);

		const items = getAllItemTexts(r);
		expect(items).toEqual(['sidebar.items.categoryOrder', 'sidebar.items.emoji', 'sidebar.items.imageStickers', 'sidebar.items.voiceStickers']);
		expect(items).not.toContain('transferOwnership');
		r.unmount();
	});
});
