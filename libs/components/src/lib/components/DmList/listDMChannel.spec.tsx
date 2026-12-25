import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ReactElement } from 'react';
import { memo } from 'react';
import ListDMChannel from './listDMChannel';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
}>('react-test-renderer');

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockSetStatusMenu = jest.fn();
const dmItemRenderCounts: Record<string, number> = {};
const dmItemLatestProps: Record<
	string,
	{
		id: string;
		isActive: boolean;
		navigateToFriends: () => void;
		joinToChatAndNavigate: (dmId: string, type: number) => void;
	}
> = {};
let mockDirectId = 'dm-1';
let mockListDM: string[] = ['dm-1', 'dm-2'];

jest.mock(
	'@mezon/core',
	() => ({
		useAppParams: () => ({ directId: mockDirectId }),
		useMenu: () => ({ setStatusMenu: mockSetStatusMenu })
	}),
	{ virtual: true }
);

jest.mock('@mezon/transport', () => ({ WINDOW_EVENTS: { resize: 'resize' } }), { virtual: true });

jest.mock(
	'@mezon/store',
	() => ({
		directActions: { fetchMoreDirectMessages: jest.fn() },
		getStore: () => ({ getState: () => ({}) }),
		selectCloseMenu: () => false,
		selectDirectHasMore: () => false,
		selectDirectPaginationLoading: () => false,
		selectIsInCall: () => false,
		selectStatusStream: () => false,
		selectVoiceJoined: () => false,
		useAppDispatch: () => mockDispatch
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/utils',
	() => ({
		generateE2eId: (id: string) => id,
		toggleDisableHover: jest.fn()
	}),
	{ virtual: true }
);

jest.mock('react-redux', () => ({
	useSelector: (selector: () => unknown) => selector()
}));

jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });

jest.mock('../../components', () => ({
	useVirtualizer: () => ({
		getTotalSize: () => mockListDM.length * 43,
		getVirtualItems: () => mockListDM.map((_, index) => ({ index, size: 43, start: index * 43 }))
	})
}));

jest.mock('./DMListItem', () => {
	const MockDMListItem = memo(
		(props: { id: string; isActive: boolean; navigateToFriends: () => void; joinToChatAndNavigate: (dmId: string, type: number) => void }) => {
			dmItemRenderCounts[props.id] = (dmItemRenderCounts[props.id] ?? 0) + 1;
			dmItemLatestProps[props.id] = props;
			return <div data-dm-id={props.id} />;
		}
	);
	return { __esModule: true, default: MockDMListItem };
});

describe('ListDMChannel memoized row callbacks', () => {
	const originalWindow = globalThis.window;

	beforeEach(() => {
		mockNavigate.mockClear();
		mockDispatch.mockClear();
		mockSetStatusMenu.mockClear();
		Object.keys(dmItemRenderCounts).forEach((key) => delete dmItemRenderCounts[key]);
		Object.keys(dmItemLatestProps).forEach((key) => delete dmItemLatestProps[key]);
		mockDirectId = 'dm-1';
		mockListDM = ['dm-1', 'dm-2'];
		Object.defineProperty(globalThis, 'window', {
			value: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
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
	});

	it('does not re-render DMListItem rows when virtualized ListDMChannel re-renders with the same props', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<ListDMChannel listDM={mockListDM} isPinnedList={false} pinnedCount={0} />);
		});

		expect(dmItemRenderCounts).toEqual({ 'dm-1': 1, 'dm-2': 1 });

		act(() => {
			renderer.update(<ListDMChannel listDM={mockListDM} isPinnedList={false} pinnedCount={0} />);
		});

		expect(dmItemRenderCounts).toEqual({ 'dm-1': 1, 'dm-2': 1 });

		dmItemLatestProps['dm-1'].joinToChatAndNavigate('dm-1', 3);
		expect(mockNavigate).not.toHaveBeenCalled();

		dmItemLatestProps['dm-2'].joinToChatAndNavigate('dm-2', 3);
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm-2/3');

		dmItemLatestProps['dm-2'].navigateToFriends();
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/friends');

		act(() => {
			renderer.unmount();
		});
	});

	it('does not re-render DMListItem rows when pinned ListDMChannel re-renders with the same props', () => {
		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<ListDMChannel listDM={mockListDM} isPinnedList={true} />);
		});

		expect(dmItemRenderCounts).toEqual({ 'dm-1': 1, 'dm-2': 1 });

		act(() => {
			renderer.update(<ListDMChannel listDM={mockListDM} isPinnedList={true} />);
		});

		expect(dmItemRenderCounts).toEqual({ 'dm-1': 1, 'dm-2': 1 });

		dmItemLatestProps['dm-1'].joinToChatAndNavigate('dm-1', 3);
		expect(mockNavigate).not.toHaveBeenCalled();

		dmItemLatestProps['dm-2'].joinToChatAndNavigate('dm-2', 3);
		expect(mockNavigate).toHaveBeenCalledWith('/chat/direct/message/dm-2/3');

		act(() => {
			renderer.unmount();
		});
	});
});
