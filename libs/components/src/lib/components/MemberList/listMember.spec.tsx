/** @jest-environment jsdom */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import ListMember from './listMember';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (element: ReactElement) => unknown }) => TestRenderer;
}>('react-test-renderer');

let mockHasMore = true;
let mockPaginationLoading = false;
const mockDispatch = jest.fn(() => Promise.resolve());

jest.mock('@mezon/core', () => ({ useMemberStatus: () => ({}) }), { virtual: true });

jest.mock(
	'@mezon/store',
	() => ({
		EInvoice: { INVOICE: 1 },
		getStore: () => ({ getState: () => ({}) }),
		selectAccountProPlan: () => false,
		selectChannelMemberByUserId: () => undefined,
		selectChannelMembersSortedByName: () => [],
		selectClanMembersHasMore: () => mockHasMore,
		selectClanMembersPaginationLoading: () => mockPaginationLoading,
		selectClanMembersTotalCount: () => 0,
		selectCurrentChannelId: () => 'chan-1',
		selectCurrentClanCreatorId: () => 'owner-1',
		selectCurrentClanId: () => 'clan-1',
		selectCurrentUserId: () => 'me-1',
		selectIsPublicClanMemberList: () => true,
		selectMemberClanByUserId: () => undefined,
		selectMemberCustomStatusByUserId: () => '',
		selectStatusInVoice: () => undefined,
		selectTheme: () => 'dark',
		selectUserDecorationFrame: () => undefined,
		selectUserDecorationPro: () => false,
		useAppDispatch: () => mockDispatch,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
		usersClanActions: { fetchMoreUsersClan: jest.fn((payload: unknown) => ({ type: 'usersClan/fetchMoreUsersClan', payload })) }
	}),
	{ virtual: true }
);

jest.mock('@mezon/ui', () => ({ MezonIcon: () => null, MzIcons16: { mzSpeaker: 'speaker', mzScreenShare: 'screen' } }), { virtual: true });

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		useWindowSize: () => undefined,
		userFrameId: () => undefined
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }), { virtual: true });
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }), { virtual: true });
jest.mock('../../components', () => ({
	AvatarImage: () => null,
	useVirtualizer: () => ({ getTotalSize: () => 0, getVirtualItems: () => [] })
}));
jest.mock('../../contexts', () => ({
	useMemberContextMenu: () => ({ showContextMenu: jest.fn(), openProfileItem: jest.fn(), setCurrentUser: jest.fn() })
}));
jest.mock('../MemberProfile', () => ({ UserStatusIconClan: () => null }));
jest.mock('../MemberProfile/MemberProfile', () => ({ BaseMemberProfile: () => null, ClanUserName: () => null }));
jest.mock('../ProfileBadges', () => ({ ProAvatarFrame: ({ children }: { children?: unknown }) => children ?? null }));

describe('ListMember scroll pagination guard', () => {
	beforeEach(() => {
		mockHasMore = true;
		mockPaginationLoading = false;
		mockDispatch.mockClear();
		mockDispatch.mockImplementation(() => Promise.resolve());
	});

	it('resets isFetchingRef when fetchMoreUsersClan settles even while paginationLoading stays false', async () => {
		let resolveFirst!: () => void;
		mockDispatch.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					resolveFirst = resolve;
				})
		);

		const scrollEl = { scrollTop: 950, scrollHeight: 1000, clientHeight: 40 };
		const prevRaf = window.requestAnimationFrame;
		const prevCancelRaf = window.cancelAnimationFrame;
		const prevIdle = (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback;
		const prevCancelIdle = (window as unknown as { cancelIdleCallback?: unknown }).cancelIdleCallback;

		let pendingRaf: FrameRequestCallback | null = null;
		window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
			pendingRaf = cb;
			return 1;
		}) as typeof requestAnimationFrame;
		window.cancelAnimationFrame = jest.fn(() => {
			pendingRaf = null;
		}) as unknown as typeof cancelAnimationFrame;
		(window as unknown as { requestIdleCallback: () => number }).requestIdleCallback = () => 1;
		(window as unknown as { cancelIdleCallback: () => void }).cancelIdleCallback = () => undefined;

		try {
			let r!: TestRenderer;
			act(() => {
				r = create(<ListMember />, {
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

			// Ignored while the dispatch is still in flight.
			triggerScroll();
			expect(mockDispatch).toHaveBeenCalledTimes(1);

			await act(async () => {
				resolveFirst();
				await Promise.resolve();
				await Promise.resolve();
			});

			// Once settled, scrolling triggers the next fetch even though paginationLoading remained false.
			triggerScroll();
			expect(mockDispatch).toHaveBeenCalledTimes(2);
			r.unmount();
		} finally {
			window.requestAnimationFrame = prevRaf;
			window.cancelAnimationFrame = prevCancelRaf;
			(window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback = prevIdle;
			(window as unknown as { cancelIdleCallback?: unknown }).cancelIdleCallback = prevCancelIdle;
		}
	});
});
