import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IUsersClan } from '@mezon/utils';
import type { ReactElement } from 'react';
import TableMember from './TableMember';

type TestRenderer = {
	update: (element: ReactElement) => void;
	unmount: () => void;
};

const { act, create } = jest.requireActual<{
	act: (callback: () => void) => void;
	create: (element: ReactElement) => TestRenderer;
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
let mockPartialProfileIds: Record<string, true> | undefined;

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
		selectCurrentClanId: (state: { clanId?: string }) => state.clanId,
		useAppSelector: (selector: (state: unknown) => unknown) =>
			selector({
				clanId: mockClanId,
				usersClan: {
					byClans: mockClanId ? { [mockClanId]: { partialProfileIds: mockPartialProfileIds } } : {}
				}
			})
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

describe('TableMember', () => {
	beforeEach(() => {
		mockUseEnsureClanMembers.mockClear();
		mockRenderedRows.length = 0;
		mockClanId = 'clan-1';
		mockPartialProfileIds = undefined;
	});

	it('ensures displayed members and partialProfileIds and renders formatted join dates once populated', () => {
		mockPartialProfileIds = { 'u-partial': true };
		const members: IUsersClan[] = [
			{
				id: 'u-remote',
				prioritizeName: 'Remote User',
				user: { id: 'u-remote', username: 'remote_u' }
			} as unknown as IUsersClan
		];

		let renderer!: TestRenderer;
		act(() => {
			renderer = create(<TableMember currentPage={1} pageSize={10} dataMember={members} />);
		});

		expect(mockUseEnsureClanMembers).toHaveBeenLastCalledWith('clan-1', ['u-remote', 'u-partial']);
		expect(mockRenderedRows[0]).toMatchObject({
			userId: 'u-remote',
			clanJoinTime: undefined,
			mezonJoinTime: undefined
		});

		mockRenderedRows.length = 0;
		mockPartialProfileIds = undefined;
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
