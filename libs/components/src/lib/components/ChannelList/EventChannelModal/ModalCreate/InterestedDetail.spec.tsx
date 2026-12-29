import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { InterestedDetail } from './modalDetailItemEvent';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
};

type TestRenderer = {
	root: {
		findAll: (predicate: (node: TestInstance) => boolean) => TestInstance[];
	};
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockUseEnsureClanMembers = jest.fn();

jest.mock(
	'@mezon/core',
	() => ({
		useAppNavigation: () => ({ navigate: jest.fn() }),
		useEnsureClanMember: () => null,
		useEnsureClanMembers: (...args: unknown[]) => mockUseEnsureClanMembers(...args),
		useEscapeKeyClose: jest.fn(),
		useOnClickOutside: jest.fn()
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		eventManagementActions: {},
		selectChannelById: () => undefined,
		selectChooseEvent: () => undefined,
		selectCurrentClan: () => undefined,
		selectCurrentClanId: () => 'clan-1',
		selectCurrentClanLogo: () => '',
		selectCurrentClanName: () => '',
		selectMemberClanByUserId: () => undefined,
		useAppDispatch: () => jest.fn(),
		useAppSelector: () => undefined
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons16: { mzUser: 'user' },
		MzIcons20: {},
		MzIcons24: {}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		clanFrameId: () => '',
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		isRealClanId: (id?: string | null) => Boolean(id && id !== '0'),
		meetingShareUrl: () => ''
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('react-redux', () => ({ useSelector: (selector: (state: unknown) => unknown) => selector({}) }));
jest.mock('../../../ProfileBadges', () => ({
	ProAvatarFrame: ({ children }: { children?: ReactNode }) => children ?? null,
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: ReactNode }) => children ?? null
}));
jest.mock('../eventHelper', () => ({ renderDescriptionWithLinks: (text?: string) => text ?? '' }));
jest.mock('../timeFomatEvent', () => ({ timeFomat: () => '' }));

describe('InterestedDetail scroll-windowed ensuring', () => {
	beforeEach(() => {
		mockUseEnsureClanMembers.mockClear();
	});

	it('renders and ensures only the first 50 interested users initially and shifts the ensured window on scroll', () => {
		const userIds = Array.from({ length: 1000 }, (_, i) => `u-${i}`);
		let renderer!: TestRenderer;

		act(() => {
			renderer = create(<InterestedDetail clanId="clan-1" userIds={userIds} />);
		});

		const initialRows = renderer.root.findAll(
			(n) => n.props['data-e2e'] === 'clan_page.modal.create_event.event_management.item.modal_detail_item.user_interested.item'
		);
		expect(initialRows).toHaveLength(50);
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(0, 50));

		const scrollBox = renderer.root.findAll((n) => n.type === 'div' && typeof n.props.onScroll === 'function')[0];
		const onScroll = scrollBox.props.onScroll as (e: {
			currentTarget: { scrollTop: number; clientHeight: number; scrollHeight: number };
		}) => void;

		// Scroll near the bottom of the first 50 rows (50 * 48 = 2400).
		act(() => {
			onScroll({ currentTarget: { scrollTop: 2100, clientHeight: 250, scrollHeight: 2400 } });
		});

		const expandedRows = renderer.root.findAll(
			(n) => n.props['data-e2e'] === 'clan_page.modal.create_event.event_management.item.modal_detail_item.user_interested.item'
		);
		expect(expandedRows).toHaveLength(100);
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(25, 75));

		// Expand past 500 rows (to 700 rows) and verify 48px stride aligns at row 600 without drift.
		for (let rendered = 100; rendered < 700; rendered += 50) {
			const scrollHeight = rendered * 48;
			act(() => {
				onScroll({ currentTarget: { scrollTop: scrollHeight - 250, clientHeight: 250, scrollHeight } });
			});
		}

		act(() => {
			onScroll({ currentTarget: { scrollTop: 600 * 48, clientHeight: 250, scrollHeight: 700 * 48 } });
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(600, 650));

		// Scroll back to top; ensured window shifts back to 0..50.
		act(() => {
			onScroll({ currentTarget: { scrollTop: 0, clientHeight: 250, scrollHeight: 700 * 48 } });
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(0, 50));

		act(() => {
			renderer.unmount();
		});
	});
});
