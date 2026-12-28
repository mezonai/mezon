import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement, ReactNode } from 'react';
import { ChannelAllMembersModal } from './index';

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
		useEnsureClanMembers: (...args: unknown[]) => mockUseEnsureClanMembers(...args)
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		ETypeFetchChannelSetting: {},
		channelSettingActions: {},
		selectChannelById: () => undefined,
		selectCurrentClanId: () => 'clan-1',
		selectMemberByIdAndClanId: (_state: unknown, _clanId: string, id: string) => ({
			id,
			user: { id, username: `user-${id}`, display_name: `User ${id}` }
		}),
		selectMemberClanByUserId: () => null,
		selectThreadsListByParentId: () => [],
		useAppDispatch: () => jest.fn(),
		useAppSelector: (selector: (state: unknown) => unknown) => selector({})
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		Menu: { Item: () => null },
		MezonIcon: () => null,
		MzIcons16: { mzClose: 'close' },
		MzIcons20: {},
		Pagination: () => null,
		SpinningIcon: () => null
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		getDateLocale: () => undefined,
		normalizeString: (s: string) => s
	}),
	{ virtual: true }
);

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));
jest.mock('react-modal-hook', () => ({ useModal: () => [jest.fn(), jest.fn()] }));
jest.mock('react-redux', () => ({ useSelector: () => undefined }));
jest.mock('../../AnchorScroll/AnchorScroll', () => ({ AnchorScroll: ({ children }: { children?: ReactNode }) => children ?? null }));
jest.mock('../../Avatar/AvatarGroup', () => ({ __esModule: true, default: () => null, AvatarCount: () => null }));
jest.mock('../../AvatarImage/AvatarImage', () => ({ AvatarImage: () => null }));
jest.mock('../../Modal', () => ({ __esModule: true, default: ({ children }: { children?: ReactNode }) => children ?? null }));
jest.mock('../../PanelChannel/PanelChannelTable', () => ({ __esModule: true, default: () => null }));
jest.mock('../../ProfileBadges', () => ({
	ProNameBadge: () => null,
	UserAvatarFrame: ({ children }: { children?: ReactNode }) => children ?? null
}));
jest.mock('./SortableChannelHeader', () => ({ SortableChannelHeader: () => null }));

describe('ChannelAllMembersModal scroll-windowed ensuring', () => {
	beforeEach(() => {
		mockUseEnsureClanMembers.mockClear();
	});

	it('renders and ensures only the first 50 members initially and shifts the ensured window on scroll', () => {
		const userIds = Array.from({ length: 1000 }, (_, i) => `u-${i}`);
		let renderer!: TestRenderer;

		act(() => {
			renderer = create(<ChannelAllMembersModal clanId="clan-1" userIds={userIds} title="Members" onClose={jest.fn()} />);
		});

		const initialRows = renderer.root.findAll(
			(n) => n.type === 'div' && typeof n.props.className === 'string' && n.props.className.includes('px-2.5 py-1.5')
		);
		expect(initialRows).toHaveLength(50);
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(0, 50));

		const scrollBox = renderer.root.findAll((n) => n.type === 'div' && typeof n.props.onScroll === 'function')[0];
		const onScroll = scrollBox.props.onScroll as (e: {
			currentTarget: { scrollTop: number; clientHeight: number; scrollHeight: number };
		}) => void;

		// Scroll near the bottom of the first 50 rows (50 * 40 = 2000).
		act(() => {
			onScroll({ currentTarget: { scrollTop: 1500, clientHeight: 400, scrollHeight: 2000 } });
		});

		const expandedRows = renderer.root.findAll(
			(n) => n.type === 'div' && typeof n.props.className === 'string' && n.props.className.includes('px-2.5 py-1.5')
		);
		expect(expandedRows).toHaveLength(100);
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(25, 75));

		// Scroll back to the top; ensured window returns to 0..50.
		act(() => {
			onScroll({ currentTarget: { scrollTop: 0, clientHeight: 400, scrollHeight: 4000 } });
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', userIds.slice(0, 50));

		act(() => {
			renderer.unmount();
		});
	});
});
