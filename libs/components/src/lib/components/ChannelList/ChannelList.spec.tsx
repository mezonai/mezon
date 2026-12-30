import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import ChannelListMem from './ChannelList';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
	children: unknown[];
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

const mockDispatch = jest.fn();
const mockGetVirtualItems = jest.fn();
const mockScrollToIndex = jest.fn();
const mockScrollTopSpy = jest.fn(() => 0);
const mockMentionFloatButton = jest.fn((_props: { onClick: () => void }) => null);

const mockScrollElement: Record<string, unknown> = {};
Object.defineProperty(mockScrollElement, 'scrollTop', {
	get: mockScrollTopSpy,
	configurable: true
});

jest.mock('@dnd-kit/core', () => ({
	DndContext: ({ children }: { children: unknown }) => children,
	PointerSensor: jest.fn(),
	closestCenter: jest.fn(),
	useSensor: jest.fn(),
	useSensors: () => []
}));

jest.mock('@dnd-kit/modifiers', () => ({
	restrictToVerticalAxis: jest.fn()
}));

jest.mock('@dnd-kit/sortable', () => ({
	SortableContext: ({ children }: { children: unknown }) => children,
	arrayMove: (arr: unknown[]) => arr,
	verticalListSortingStrategy: jest.fn()
}));

jest.mock(
	'@mezon/core',
	() => ({
		usePermissionChecker: () => [true, true, true]
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/transport',
	() => ({
		CLOSE_CLAN_SETTINGS_EVENT: 'mezon:close-clan-settings',
		WINDOW_EVENTS: { resize: 'resize' }
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => {
		const channels = [
			{ id: 'ch-1', category_id: 'cat-1' },
			{ id: 'ch-2', category_id: 'cat-1' },
			{ id: 'ch-3', category_id: 'cat-1' },
			{ id: 'ch-4', category_id: 'cat-1' },
			{ id: 'ch-5', category_id: 'cat-1' }
		];
		return {
			FAVORITE_CATEGORY_ID: 'fav',
			applyLocalChannelOrderForCategory: (rows: unknown[]) => rows,
			applySortChannelInCategory: (rows: unknown[]) => rows,
			categoriesActions: { setCtrlKFocusChannel: jest.fn(), setCategoryExpandState: jest.fn(), updateCategoriesOrder: jest.fn() },
			extractChannelRowIdsForCategory: () => [],
			selectChannelFetchSuccessByClanId: () => true,
			selectCtrlKFocusChannel: () => null,
			selectCurrentChannelId: () => 'ch-1',
			selectCurrentClanBanner: () => '',
			selectCurrentClanCreatorId: () => 'user-1',
			selectCurrentClanId: () => 'clan-1',
			selectCurrentUserId: () => 'user-1',
			selectFirstChannelWithBadgeByClanId: () => ({ id: 'ch-5' }),
			selectIsOpenCreateNewChannel: () => false,
			selectIsShowEmptyCategory: () => true,
			selectListChannelRenderByClanId: () => channels,
			selectStatusStream: () => false,
			selectVoiceJoined: () => false,
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({})
		};
	},
	{ virtual: true }
);

jest.mock(
	'@mezon/ui',
	() => ({
		MezonIcon: () => null,
		MzIcons20: {}
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		EPermission: { administrator: 1, manageClan: 2, manageChannel: 3 },
		createImgproxyUrl: (url: string) => url,
		generateE2eId: (id: string) => id,
		toggleDisableHover: jest.fn()
	}),
	{ virtual: true }
);

jest.mock('mezon-js', () => ({
	ChannelType: { CHANNEL_TYPE_GMEET_VOICE: 4 }
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key })
}));

jest.mock('react-modal-hook', () => ({
	useModal: () => [jest.fn(), jest.fn()]
}));

jest.mock('react-redux', () => ({
	useSelector: (selector: (state: unknown) => unknown) => selector({})
}));

jest.mock('../CreateChannelModal', () => ({
	CreateNewChannelModal: () => null
}));

jest.mock('../MentionFloatButton', () => ({
	MentionFloatButton: (props: { onClick: () => void }) => mockMentionFloatButton(props)
}));

jest.mock('../ThreadListChannel', () => ({
	ThreadLinkWrapper: () => null
}));

jest.mock('../ThreadListChannel/ChannelListMergedRowsContext', () => ({
	ChannelListMergedRowsContext: {
		Provider: ({ children }: { children: unknown }) => children
	}
}));

jest.mock('../virtual-core/useVirtualizer', () => ({
	useVirtualizer: () => ({
		getVirtualItems: mockGetVirtualItems,
		getTotalSize: () => 500,
		scrollElement: mockScrollElement,
		scrollToIndex: mockScrollToIndex,
		measureElement: jest.fn()
	})
}));

jest.mock('./CategorizedChannels', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./ChannelListComponents', () => ({
	Events: () => null
}));

jest.mock('./ChannelListItem', () => ({
	__esModule: true,
	default: () => null
}));

describe('ChannelList viewport badge check', () => {
	const originalWindow = globalThis.window;
	const originalDocument = globalThis.document;

	beforeEach(() => {
		mockDispatch.mockClear();
		mockGetVirtualItems.mockReset();
		mockScrollToIndex.mockClear();
		mockScrollTopSpy.mockClear();
		mockMentionFloatButton.mockClear();

		Object.defineProperty(globalThis, 'window', {
			value: {
				innerWidth: 1024,
				innerHeight: 768,
				addEventListener: jest.fn(),
				removeEventListener: jest.fn(),
				requestIdleCallback: jest.fn(() => 1),
				cancelIdleCallback: jest.fn()
			},
			configurable: true,
			writable: true
		});

		Object.defineProperty(globalThis, 'document', {
			value: {
				getElementById: jest.fn(() => ({ clientHeight: 40 }))
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'window', {
			value: originalWindow,
			configurable: true,
			writable: true
		});
		Object.defineProperty(globalThis, 'document', {
			value: originalDocument,
			configurable: true,
			writable: true
		});
	});

	it('does not read scrollTop during render when showing MentionFloatButton, and still scrolls when clicked', () => {
		mockGetVirtualItems.mockReturnValue([
			{ index: 0, start: 0, key: '0' },
			{ index: 1, start: 36, key: '1' },
			{ index: 2, start: 72, key: '2' }
		]);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<ChannelListMem />);
		});

		expect(mockScrollTopSpy).not.toHaveBeenCalled();
		expect(mockMentionFloatButton).toHaveBeenCalled();

		const onClick = mockMentionFloatButton.mock.calls[0][0].onClick;
		act(() => {
			onClick();
		});

		expect(mockScrollToIndex).toHaveBeenCalledWith(5, { align: 'center' });

		act(() => {
			renderer.unmount();
		});
	});

	it('hides MentionFloatButton and does not read scrollTop when the badge channel is in the virtual viewport', () => {
		mockGetVirtualItems.mockReturnValue([
			{ index: 0, start: 0, key: '0' },
			{ index: 5, start: 180, key: '5' }
		]);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<ChannelListMem />);
		});

		expect(mockScrollTopSpy).not.toHaveBeenCalled();
		expect(mockMentionFloatButton).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
	});
});
