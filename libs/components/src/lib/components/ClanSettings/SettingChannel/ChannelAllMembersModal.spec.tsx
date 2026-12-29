import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
	create: (element: ReactElement, options?: { createNodeMock?: (element: ReactElement<{ onScroll?: unknown }>) => unknown }) => TestRenderer;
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
		normalizeString: (s: string) => s,
		useResizeObserver: () => undefined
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

describe('ChannelAllMembersModal visible-row debounced ensuring', () => {
	beforeEach(() => {
		jest.useFakeTimers({ doNotFake: ['performance'] });
		(globalThis as { window?: unknown }).window ??= globalThis;
		(globalThis as { document?: unknown }).document ??= { body: { style: {} } };
		mockUseEnsureClanMembers.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('ensures only rows on screen plus overscan and debounces fast scrolling across 150 members', () => {
		const userIds = Array.from({ length: 150 }, (_, i) => `u-${i}`);
		const list = { scrollTop: 0, clientHeight: 400, scrollHeight: 150 * 40 };
		let renderer!: TestRenderer;

		act(() => {
			renderer = create(<ChannelAllMembersModal clanId="clan-1" userIds={userIds} title="Members" onClose={jest.fn()} />, {
				createNodeMock: ({ props }) => (props.onScroll ? list : null)
			});
		});

		const lastLookup = () => mockUseEnsureClanMembers.mock.calls[mockUseEnsureClanMembers.mock.calls.length - 1];
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(0, 15)]);

		const scrollBox = renderer.root.findAll((n) => n.type === 'div' && typeof n.props.onScroll === 'function')[0];
		const onScroll = scrollBox.props.onScroll as () => void;
		const callsBeforeFastScroll = mockUseEnsureClanMembers.mock.calls.length;

		for (const row of [30, 80, 140]) {
			list.scrollTop = row * 40;
			act(() => {
				onScroll();
			});
			act(() => {
				jest.advanceTimersByTime(40);
			});
		}

		expect(mockUseEnsureClanMembers.mock.calls.length).toBe(callsBeforeFastScroll);

		act(() => {
			jest.advanceTimersByTime(200);
		});
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(135, 150)]);

		list.scrollTop = 0;
		act(() => {
			onScroll();
		});
		act(() => {
			jest.advanceTimersByTime(200);
		});
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(0, 15)]);

		act(() => {
			renderer.unmount();
		});
	});
});
