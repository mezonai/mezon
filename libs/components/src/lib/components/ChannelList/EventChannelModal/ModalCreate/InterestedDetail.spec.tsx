import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
	create: (element: ReactElement, options?: { createNodeMock?: (element: ReactElement<{ onScroll?: unknown }>) => unknown }) => TestRenderer;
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
		meetingShareUrl: () => '',
		useResizeObserver: () => undefined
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

describe('InterestedDetail visible-row debounced ensuring', () => {
	beforeEach(() => {
		jest.useFakeTimers({ doNotFake: ['performance'] });
		(globalThis as { window?: unknown }).window ??= globalThis;
		(globalThis as { document?: unknown }).document ??= { body: { style: {} } };
		mockUseEnsureClanMembers.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('ensures only rows on screen plus overscan and debounces fast scrolling across 620 users', () => {
		const userIds = Array.from({ length: 620 }, (_, i) => `u-${i}`);
		const list = { scrollTop: 0, clientHeight: 250, scrollHeight: 620 * 48 };
		let renderer!: TestRenderer;

		act(() => {
			renderer = create(<InterestedDetail clanId="clan-1" userIds={userIds} />, {
				createNodeMock: ({ props }) => (props.onScroll ? list : null)
			});
		});

		const lastLookup = () => mockUseEnsureClanMembers.mock.calls[mockUseEnsureClanMembers.mock.calls.length - 1];
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(0, 11)]);

		const scrollBox = renderer.root.findAll((n) => n.type === 'div' && typeof n.props.onScroll === 'function')[0];
		const onScroll = scrollBox.props.onScroll as (e: {
			currentTarget: { scrollTop: number; clientHeight: number; scrollHeight: number };
		}) => void;

		const callsBeforeFastScroll = mockUseEnsureClanMembers.mock.calls.length;

		for (const row of [100, 250, 420, 615]) {
			list.scrollTop = row * 48;
			act(() => {
				onScroll({ currentTarget: list });
			});
			act(() => {
				jest.advanceTimersByTime(40);
			});
		}

		expect(mockUseEnsureClanMembers.mock.calls.length).toBe(callsBeforeFastScroll);

		act(() => {
			jest.advanceTimersByTime(200);
		});
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(610, 620)]);

		list.scrollTop = 0;
		act(() => {
			onScroll({ currentTarget: list });
		});
		act(() => {
			jest.advanceTimersByTime(200);
		});
		expect(lastLookup()).toEqual(['clan-1', userIds.slice(0, 11)]);

		act(() => {
			renderer.unmount();
		});
	});
});
