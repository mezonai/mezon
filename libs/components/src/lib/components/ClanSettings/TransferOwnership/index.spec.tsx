import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { UsersClanEntity } from '@mezon/utils';
import type { ReactElement } from 'react';
import TransferOwnership from './index';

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
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (element: ReactElement) => unknown }) => TestRenderer;
}>('react-test-renderer');

let mockMembers: UsersClanEntity[] = [];
let mockCreatorId = 'owner-1';
let mockRemoteUsers: Array<{
	id?: string;
	username?: string;
	display_name?: string;
	avatar_url?: string;
	clan_nick?: string;
	clan_avatar?: string;
}> = [];
let mockRemotePending = false;

let mockHasMore = false;
let mockPaginationLoading = false;
const mockDispatch = jest.fn(() => Promise.resolve());

jest.mock(
	'@mezon/store',
	() => ({
		getStore: () => ({ getState: () => ({}) }),
		selectAllUserClans: () => mockMembers,
		selectClanMembersHasMore: () => mockHasMore,
		selectClanMembersPaginationLoading: () => mockPaginationLoading,
		selectCurrentClanCreatorId: () => mockCreatorId,
		selectCurrentClanId: () => 'clan-1',
		selectTheme: () => 'dark',
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		usersClanActions: { fetchMoreUsersClan: jest.fn((payload: unknown) => ({ type: 'usersClan/fetchMoreUsersClan', payload })) }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		InputField: (props: Record<string, unknown>) => <input {...props} />
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		getAvatarForPrioritize: (clanAvatar?: string, avatar?: string) => clanAvatar || avatar || '',
		getNameForPrioritize: (clanNick?: string, displayName?: string, username?: string) => clanNick || displayName || username || ''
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

jest.mock('../../ChannelSetting/Component/useRemoteClanMembers', () => {
	const actual = jest.requireActual<typeof import('../../ChannelSetting/Component/useRemoteClanMembers')>(
		'../../ChannelSetting/Component/useRemoteClanMembers'
	);
	return {
		clanUserFromMentionUser: actual.clanUserFromMentionUser,
		memberNames: actual.memberNames,
		useRemoteClanMembers: (query: string, opts?: { hasLocalMatch?: boolean }) => {
			const needle = query.trim().toLowerCase();
			return {
				users: opts?.hasLocalMatch
					? []
					: mockRemoteUsers.filter(
							(user) =>
								!needle || [user.clan_nick, user.display_name, user.username].some((value) => value?.toLowerCase().includes(needle))
						),
				pending: mockRemotePending,
				profilesOf: () => ({})
			};
		}
	};
});

jest.mock('../../AvatarImage/AvatarImage', () => ({
	AvatarImage: () => null
}));

jest.mock('../../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: unknown }) => children ?? null
}));

const MockTransferOwnerModal = (_props: { member: UsersClanEntity; onClose: () => void }) => null;
jest.mock('../../TransferOwnerModal', () => ({
	__esModule: true,
	default: (props: { member: UsersClanEntity; onClose: () => void }) => <MockTransferOwnerModal {...props} />
}));

jest.mock('../../virtual-core/useVirtualizer', () => ({
	useVirtualizer: ({ count, getItemKey }: { count: number; getItemKey?: (index: number) => string | number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: () =>
			Array.from({ length: count }, (_, index) => ({
				index,
				key: getItemKey ? getItemKey(index) : index,
				size: 64,
				start: index * 64
			}))
	})
}));

const makeMember = (id: string, username: string, displayName?: string, clanNick?: string): UsersClanEntity => ({
	id,
	clan_nick: clanNick,
	user: {
		id,
		username,
		display_name: displayName
	}
});

const renderPage = () => {
	let renderer!: TestRenderer;
	act(() => {
		renderer = create(<TransferOwnership />);
	});
	return renderer;
};

const getRowTexts = (rows: TestInstance[]) =>
	rows.flatMap((row) =>
		row
			.findAllByType('span')
			.map((span) => span.props.children)
			.filter((value): value is string => typeof value === 'string')
	);

describe('TransferOwnership settings page', () => {
	beforeEach(() => {
		mockCreatorId = 'owner-1';
		mockRemoteUsers = [];
		mockRemotePending = false;
		mockHasMore = false;
		mockPaginationLoading = false;
		mockDispatch.mockClear();
		mockDispatch.mockImplementation(() => Promise.resolve());
		mockMembers = [
			makeMember('owner-1', 'owner_user', 'Owner Display', 'Owner Nick'),
			makeMember('user-2', 'alice_handle', 'Alice Display', 'Alice Nick'),
			makeMember('user-3', 'bob_handle', 'Bob Display', ''),
			makeMember('user-4', 'charlie_handle', '', '')
		];
	});

	it('excludes the current clan owner identified by creator_id', () => {
		mockCreatorId = 'user-2';
		const r = renderPage();
		const rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(3);
		const texts = getRowTexts(rows);
		expect(texts).not.toContain('alice_handle');
		expect(texts).toContain('owner_user');
		expect(texts).toContain('bob_handle');
		expect(texts).toContain('charlie_handle');
		r.unmount();
	});

	it('filters members case-insensitively by clan nickname, display name, and username', () => {
		const r = renderPage();
		const searchInput = r.root.findAllByType('input')[0];

		act(() => {
			(searchInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'ALICE NICK' } });
		});
		let rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(1);
		expect(getRowTexts(rows)).toContain('alice_handle');

		act(() => {
			(r.root.findAllByType('input')[0].props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'bob display' } });
		});
		rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(1);
		expect(getRowTexts(rows)).toContain('bob_handle');

		act(() => {
			(r.root.findAllByType('input')[0].props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'CHARLIE_HANDLE' } });
		});
		rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(1);
		expect(getRowTexts(rows)).toContain('charlie_handle');
		r.unmount();
	});

	it('shows empty state when search matches no members or clan only has the owner', () => {
		const r = renderPage();
		const searchInput = r.root.findAllByType('input')[0];

		act(() => {
			(searchInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'nonexistent' } });
		});

		const emptyText = r.root.findAll((node) => node.type === 'p' && node.props.children === 'setupMember.noMembersFound');
		expect(emptyText).toHaveLength(1);
		r.unmount();

		mockMembers = [makeMember('owner-1', 'owner_user')];
		const r2 = renderPage();
		expect(r2.root.findAll((node) => node.type === 'p' && node.props.children === 'setupMember.noMembersFound')).toHaveLength(1);
		r2.unmount();
	});

	it('opens TransferOwnerModal for the clicked member without transferring immediately', () => {
		const r = renderPage();
		expect(r.root.findAllByType(MockTransferOwnerModal)).toHaveLength(0);

		const buttons = r.root.findAll((node) => node.type === 'button' && node.props['data-testid'] === 'transfer-ownership-transfer-button');
		expect(buttons).toHaveLength(3);

		act(() => {
			(buttons[1].props.onClick as () => void)();
		});

		const modals = r.root.findAllByType(MockTransferOwnerModal);
		expect(modals).toHaveLength(1);
		expect(modals[0].props.member).toEqual(mockMembers[2]);
		r.unmount();
	});

	it('checks local members first and only merges remote results when no local member matches, excluding the owner', () => {
		mockRemoteUsers = [
			{ id: 'owner-1', username: 'owner_user', display_name: 'Owner Display' },
			{ id: 'user-2', username: 'alice_handle', display_name: 'Alice Display', clan_nick: 'Alice Nick' },
			{ id: 'user-999', username: 'early_joiner', display_name: 'Alice Early', clan_nick: 'Alice Legacy' }
		];

		const r = renderPage();
		const searchInput = r.root.findAllByType('input')[0];
		act(() => {
			(searchInput.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'alice' } });
		});

		let rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(1);
		expect(getRowTexts(rows)).toContain('alice_handle');
		expect(getRowTexts(rows)).not.toContain('early_joiner');

		act(() => {
			(r.root.findAllByType('input')[0].props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'legacy' } });
		});
		rows = r.root.findAll((node) => node.type === 'div' && node.props['data-testid'] === 'transfer-ownership-member-row');
		expect(rows).toHaveLength(1);
		const texts = getRowTexts(rows);
		expect(texts).toContain('early_joiner');
		expect(texts).not.toContain('owner_user');
		r.unmount();
	});

	it('resets scroll-fetch guard when fetchMoreUsersClan settles even if paginationLoading remained false', async () => {
		mockHasMore = true;
		mockPaginationLoading = false;
		let resolveFirst!: () => void;
		mockDispatch.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					resolveFirst = resolve;
				})
		);

		const scrollEl = { scrollTop: 950, scrollHeight: 1000, clientHeight: 40 };
		const prevRaf = globalThis.requestAnimationFrame;
		const prevCancelRaf = globalThis.cancelAnimationFrame;
		let pendingRaf: FrameRequestCallback | null = null;
		globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
			pendingRaf = cb;
			return 1;
		}) as typeof requestAnimationFrame;
		globalThis.cancelAnimationFrame = jest.fn(() => {
			pendingRaf = null;
		}) as unknown as typeof cancelAnimationFrame;

		try {
			let r!: TestRenderer;
			act(() => {
				r = create(<TransferOwnership />, {
					createNodeMock: (el) => ((el.props as Record<string, unknown>)?.onScroll ? scrollEl : null)
				});
			});
			const scrollContainer = r.root.findAll((node) => node.type === 'div' && typeof node.props.onScroll === 'function')[0];
			const onScroll = scrollContainer.props.onScroll as () => void;
			const triggerScroll = () => {
				onScroll();
				const cb = pendingRaf;
				pendingRaf = null;
				cb?.(0);
			};

			triggerScroll();
			expect(mockDispatch).toHaveBeenCalledTimes(1);

			// Second scroll while first dispatch is in flight must be ignored.
			triggerScroll();
			expect(mockDispatch).toHaveBeenCalledTimes(1);

			await act(async () => {
				resolveFirst();
				await Promise.resolve();
				await Promise.resolve();
			});

			// Once the dispatch settles, paginationLoading is still false, yet scrolling again triggers the next fetch.
			triggerScroll();
			expect(mockDispatch).toHaveBeenCalledTimes(2);
			r.unmount();
		} finally {
			globalThis.requestAnimationFrame = prevRaf;
			globalThis.cancelAnimationFrame = prevCancelRaf;
		}
	});
});
