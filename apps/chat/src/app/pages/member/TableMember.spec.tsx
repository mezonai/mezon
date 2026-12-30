/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IUsersClan } from '@mezon/utils';
import type { ReactElement } from 'react';
import TableMember from './TableMember';

type TestInstance = {
	type: unknown;
	props: Record<string, unknown>;
};

type TestRenderer = {
	root: {
		find: (predicate: (node: TestInstance) => boolean) => TestInstance;
	};
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement, options?: { createNodeMock?: (element: TestInstance) => unknown }) => TestRenderer;
}>('react-test-renderer');

type RenderedRowProps = {
	userId: string;
	username: string;
	displayName: string;
	clanJoinTime?: string;
	mezonJoinTime?: string;
};

const mockUseEnsureClanMembers = jest.fn();
const mockRenderedRows: RenderedRowProps[] = [];
let mockClanId: string | undefined = 'clan-1';
let mockSearchQuery = '';
let mockIsSearching = false;
let mockListElement = { scrollTop: 0, scrollHeight: 0 };

jest.mock(
	'@mezon/core',
	() => ({
		useEnsureClanMembers: (...args: unknown[]) => mockUseEnsureClanMembers(...args),
		useMemberContext: () => ({ searchQuery: mockSearchQuery, isSearching: mockIsSearching })
	}),
	{ virtual: true }
);

jest.mock(
	'@mezon/store',
	() => ({
		selectCurrentClanId: (state: { clanId?: string }) => state.clanId,
		useAppSelector: (selector: (state: unknown) => unknown) => selector({ clanId: mockClanId })
	}),
	{ virtual: true }
);

jest.mock('./TableMemberHeader', () => ({
	__esModule: true,
	default: () => null
}));

jest.mock('./TableMemberItem', () => ({
	__esModule: true,
	default: (props: RenderedRowProps) => {
		mockRenderedRows.push(props);
		return null;
	}
}));

const makeMembers = (count: number): IUsersClan[] =>
	Array.from({ length: count }, (_, idx) => ({
		id: `u-${idx}`,
		prioritizeName: `User ${idx}`,
		user: { id: `u-${idx}`, username: `user_${idx}` }
	})) as unknown as IUsersClan[];

const createOptions = {
	createNodeMock: (el: TestInstance) => (el.type === 'div' && typeof el.props?.onScroll === 'function' ? mockListElement : null)
};

describe('TableMember', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockUseEnsureClanMembers.mockClear();
		mockRenderedRows.length = 0;
		mockClanId = 'clan-1';
		mockSearchQuery = '';
		mockIsSearching = false;
		mockListElement = { scrollTop: 0, scrollHeight: 0 };
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('caps hydration to 10 rows on a 50-row page and shifts window after scroll debounce', () => {
		const members = makeMembers(50);

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TableMember currentPage={1} pageSize={50} dataMember={members} />, createOptions);
		});

		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith(
			'clan-1',
			Array.from({ length: 10 }, (_, idx) => `u-${idx}`)
		);

		mockListElement.scrollTop = 960;
		mockListElement.scrollHeight = 2400;
		const scrollContainer = renderer.root.find((node) => node.type === 'div' && typeof node.props?.onScroll === 'function');
		act(() => {
			(scrollContainer.props.onScroll as () => void)();
		});

		act(() => {
			jest.advanceTimersByTime(140);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith(
			'clan-1',
			Array.from({ length: 10 }, (_, idx) => `u-${idx}`)
		);

		act(() => {
			jest.advanceTimersByTime(10);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith(
			'clan-1',
			Array.from({ length: 10 }, (_, idx) => `u-${idx + 20}`)
		);

		act(() => renderer.unmount());
	});

	it('waits until typing and remote search stop before hydrating at most 10 search rows', () => {
		const members = makeMembers(50);
		mockSearchQuery = 'ng';
		mockIsSearching = true;

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TableMember currentPage={1} pageSize={50} dataMember={members} />, createOptions);
		});

		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', []);

		mockIsSearching = false;
		act(() => {
			renderer.update(<TableMember currentPage={1} pageSize={50} dataMember={members} />);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', []);

		act(() => {
			jest.advanceTimersByTime(400);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', []);

		mockSearchQuery = 'ngu';
		act(() => {
			renderer.update(<TableMember currentPage={1} pageSize={50} dataMember={members} />);
		});

		act(() => {
			jest.advanceTimersByTime(400);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', []);

		act(() => {
			jest.advanceTimersByTime(100);
		});
		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith(
			'clan-1',
			Array.from({ length: 10 }, (_, idx) => `u-${idx}`)
		);

		act(() => renderer.unmount());
	});

	it('renders formatted join dates once populated', () => {
		const members: IUsersClan[] = [
			{
				id: 'u-remote',
				prioritizeName: 'Remote User',
				user: { id: 'u-remote', username: 'remote_u' }
			} as unknown as IUsersClan
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TableMember currentPage={1} pageSize={10} dataMember={members} />, createOptions);
		});

		expect(mockRenderedRows[0]).toMatchObject({
			userId: 'u-remote',
			clanJoinTime: undefined,
			mezonJoinTime: undefined
		});

		mockRenderedRows.length = 0;
		const hydratedMembers: IUsersClan[] = [
			{
				id: 'u-remote',
				prioritizeName: 'Remote User',
				user: {
					id: 'u-remote',
					username: 'remote_u',
					create_time_seconds: 1700000000,
					join_time_seconds: 1700086400
				}
			} as unknown as IUsersClan
		];

		act(() => {
			renderer.update(<TableMember currentPage={1} pageSize={10} dataMember={hydratedMembers} />);
		});

		expect(mockRenderedRows[0]).toMatchObject({
			userId: 'u-remote',
			mezonJoinTime: new Date(1700000000 * 1000).toISOString(),
			clanJoinTime: new Date(1700086400 * 1000).toISOString()
		});

		act(() => renderer.unmount());
	});
});
