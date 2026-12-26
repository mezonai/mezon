import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import MemberClan from './index';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAllByType: (type: unknown) => TestInstance[];
};

type TestRenderer = {
	root: {
		findAllByType: (type: unknown) => TestInstance[];
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockDispatch = jest.fn((action: { type?: string }) => {
	if (action?.type === 'usersClan/fetchMoreUsersClan') {
		mockIsLoadingMore = true;
		mockPaginationError = false;
	}
	if (action?.type === 'usersClan/clearPaginationError') {
		mockPaginationError = false;
	}
});
let mockHasMore = true;
let mockIsLoadingMore = false;
let mockPaginationError = false;
let mockFilteredMembers: Array<{ id: string }> = [];
let mockSearchQuery = '';
let mockTotalCount = 200;

jest.mock(
	'@mezon/core',
	() => ({
		useMemberContext: () => ({
			filteredMembers: mockFilteredMembers,
			searchQuery: mockSearchQuery
		})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		channelsActions: {
			removeRememberChannel: (payload: unknown) => ({ type: 'channels/removeRememberChannel', payload })
		},
		selectClanMembersHasMore: () => mockHasMore,
		selectClanMembersPaginationError: () => mockPaginationError,
		selectClanMembersPaginationLoading: () => mockIsLoadingMore,
		selectClanMembersTotalCount: () => mockTotalCount,
		selectCurrentClanId: () => 'clan-1',
		useAppDispatch: () => mockDispatch,
		usersClanActions: {
			fetchMoreUsersClan: (payload: unknown) => ({ type: 'usersClan/fetchMoreUsersClan', payload }),
			clearPaginationError: (payload: unknown) => ({ type: 'usersClan/clearPaginationError', payload })
		}
	}),
	{ virtual: true }
);

const MockPagination = (_props: { totalPages: number; currentPage: number; onPageChange: (page: number) => void }) => null;

jest.mock(
	'@mezon/ui',
	() => {
		const Menu = ({ menu, children }: { menu?: unknown; children?: unknown }) => (
			<>
				{menu}
				{children}
			</>
		);
		Menu.Item = ({ children, onClick }: { children?: unknown; onClick?: () => void }) => (
			<button type="button" onClick={onClick}>
				{children}
			</button>
		);
		return {
			Menu,
			MezonIcon: () => null,
			MzIcons20: { mzChevronDown: 'down' },
			Pagination: (props: { totalPages: number; currentPage: number; onPageChange: (page: number) => void }) => <MockPagination {...props} />
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0')
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (k: string) => k })
}));

jest.mock('./MemberTopBar', () => ({ __esModule: true, default: () => null }));
jest.mock('./TableMember', () => ({ __esModule: true, default: () => null }));

describe('MemberClan pagination error recovery', () => {
	beforeEach(() => {
		mockDispatch.mockClear();
		mockHasMore = true;
		mockIsLoadingMore = false;
		mockPaginationError = false;
		mockSearchQuery = '';
		mockTotalCount = 200;
		mockFilteredMembers = Array.from({ length: 10 }, (_, idx) => ({ id: `u-${idx}` }));
	});

	it('stops auto-retrying fetchMoreUsersClan after failure until user changes page or page size', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<MemberClan />);
		});

		const pagination = renderer.root.findAllByType(MockPagination)[0];
		act(() => {
			(pagination.props.onPageChange as (page: number) => void)(2);
		});

		const fetchCallsBeforeError = mockDispatch.mock.calls.filter(
			(call) => (call[0] as { type?: string }).type === 'usersClan/fetchMoreUsersClan'
		);
		expect(fetchCallsBeforeError).toHaveLength(1);

		mockIsLoadingMore = false;
		mockPaginationError = true;
		act(() => {
			renderer.update(<MemberClan />);
		});

		const fetchCallsAfterError = mockDispatch.mock.calls.filter((call) => (call[0] as { type?: string }).type === 'usersClan/fetchMoreUsersClan');
		expect(fetchCallsAfterError).toHaveLength(1);

		act(() => {
			(renderer.root.findAllByType(MockPagination)[0].props.onPageChange as (page: number) => void)(3);
		});

		const fetchCallsAfterUserClick = mockDispatch.mock.calls.filter(
			(call) => (call[0] as { type?: string }).type === 'usersClan/fetchMoreUsersClan'
		);
		expect(fetchCallsAfterUserClick).toHaveLength(2);

		mockIsLoadingMore = false;
		mockPaginationError = true;
		act(() => {
			renderer.update(<MemberClan />);
		});

		const pageSizeBtn = renderer.root.findAllByType('button').find((btn) => String(btn.props.children) === '50');
		expect(pageSizeBtn).toBeTruthy();
		act(() => {
			(pageSizeBtn!.props.onClick as () => void)();
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/clearPaginationError',
			payload: { clanId: 'clan-1' }
		});

		renderer.unmount();
	});
});
