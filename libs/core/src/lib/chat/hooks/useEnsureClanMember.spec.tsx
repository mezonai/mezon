import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, create } from 'react-test-renderer';
import { useEnsureClanMember, useEnsureClanMembers, useEnsureClanMembersByClan } from './useEnsureClanMember';

const mockDispatch = jest.fn();

jest.mock(
	'@mezon/store',
	() => {
		const reactRedux = jest.requireActual<{ useSelector: unknown }>('react-redux');
		return {
			CLAN_PROFILE_LOOKUP_MAX: 100,
			isProfileNotFoundFreshInClan: (state: any, clanId: string, userId: string) =>
				Boolean(state?.usersClan?.byClans?.[clanId]?.profileNotFound?.[userId]),
			selectMemberByIdAndClanId: (state: any, clanId: string, userId: string) =>
				state?.usersClan?.byClans?.[clanId]?.entities?.entities?.[userId] ??
				state?.usersClan?.byClans?.[clanId]?.profileCache?.[userId] ??
				null,
			useAppDispatch: () => mockDispatch,
			useAppSelector: reactRedux.useSelector,
			usersClanActions: {
				fetchClanUserById: (payload: unknown) => ({ type: 'usersClan/fetchClanUserById', payload }),
				fetchMissingClanMembers: (payload: unknown) => ({ type: 'usersClan/fetchMissingClanMembers', payload })
			}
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

type EpochState = {
	reconnectEpoch: number;
	byClans: Record<
		string,
		{
			entities: { entities: Record<string, unknown> };
			profileCache: Record<string, unknown>;
			profileNotFound: Record<string, number>;
			profileCacheEpoch: number;
		}
	>;
};

const createEpochStore = () =>
	configureStore({
		reducer: {
			usersClan: (
				state: EpochState = {
					reconnectEpoch: 0,
					byClans: {
						'clan-1': { entities: { entities: {} }, profileCache: {}, profileNotFound: {}, profileCacheEpoch: 0 },
						'clan-2': { entities: { entities: {} }, profileCache: {}, profileNotFound: {}, profileCacheEpoch: 0 }
					}
				},
				action: { type: string; clanId?: string }
			) => {
				if (action.type === 'test/reconnect') {
					return {
						...state,
						reconnectEpoch: state.reconnectEpoch + 1,
						byClans: Object.fromEntries(
							Object.entries(state.byClans).map(([id, clan]) => [
								id,
								{ ...clan, profileCache: {}, profileCacheEpoch: clan.profileCacheEpoch + 1 }
							])
						)
					};
				}
				if (action.type === 'test/clearClanCache' && action.clanId) {
					const target = state.byClans[action.clanId];
					if (!target) return state;
					return {
						...state,
						byClans: {
							...state.byClans,
							[action.clanId]: {
								...target,
								profileCache: {},
								profileCacheEpoch: target.profileCacheEpoch + 1
							}
						}
					};
				}
				return state;
			}
		}
	});

describe('useEnsureClanMember hooks', () => {
	beforeEach(() => {
		mockDispatch.mockReset();
	});

	it('re-dispatches fetchMissingClanMembers in display order on reconnect or clan profileCacheEpoch change', () => {
		const store = createEpochStore();
		const Harness = ({ clanId, userIds }: { clanId: string; userIds: string[] }) => {
			useEnsureClanMembers(clanId, userIds);
			return null;
		};

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<Harness clanId="clan-1" userIds={['u-b', 'u-a', 'u-b']} />
				</Provider>
			);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-b', 'u-a'] }
		});

		// Same ID set in a different array instance does not re-dispatch.
		mockDispatch.mockClear();
		act(() => {
			renderer.update(
				<Provider store={store}>
					<Harness clanId="clan-1" userIds={['u-a', 'u-b']} />
				</Provider>
			);
		});
		expect(mockDispatch).not.toHaveBeenCalled();

		// Reconnect bumps reconnectEpoch & profileCacheEpoch and re-runs the hook.
		act(() => {
			store.dispatch({ type: 'test/reconnect' });
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-a', 'u-b'] }
		});

		// Role delete / cache clear for this clan also triggers re-lookup.
		mockDispatch.mockClear();
		act(() => {
			store.dispatch({ type: 'test/clearClanCache', clanId: 'clan-1' });
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);

		// Clearing an unrelated clan does not re-trigger clan-1 hook.
		mockDispatch.mockClear();
		act(() => {
			store.dispatch({ type: 'test/clearClanCache', clanId: 'clan-2' });
		});
		expect(mockDispatch).not.toHaveBeenCalled();

		act(() => {
			renderer.unmount();
		});
	});

	it('re-dispatches useEnsureClanMembersByClan and useEnsureClanMember when reconnectEpoch or clan profileCacheEpoch bumps', () => {
		const store = createEpochStore();
		const MultiHarness = () => {
			useEnsureClanMember('clan-1', 'u-single');
			useEnsureClanMembersByClan([
				{ clanId: 'clan-2', userId: 'u-2a' },
				{ clanId: 'clan-1', userId: 'u-1a' }
			]);
			return null;
		};

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<MultiHarness />
				</Provider>
			);
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'clan-1', userId: 'u-single' }
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-1a'] }
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-2', userIds: ['u-2a'] }
		});

		mockDispatch.mockClear();
		act(() => {
			store.dispatch({ type: 'test/reconnect' });
		});

		expect(mockDispatch).toHaveBeenCalledTimes(3);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchClanUserById',
			payload: { clanId: 'clan-1', userId: 'u-single' }
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ['u-1a'] }
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-2', userIds: ['u-2a'] }
		});

		act(() => {
			renderer.unmount();
		});
	});

	it('dispatches useEnsureClanMembers sequentially in CLAN_PROFILE_LOOKUP_MAX batches and cancels remaining batches on unmount', async () => {
		const store = createEpochStore();
		const resolvers: Array<() => void> = [];
		mockDispatch.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolvers.push(resolve);
				})
		);
		const ids = Array.from({ length: 250 }, (_, i) => `u-${i}`);
		const Harness = ({ userIds }: { userIds: string[] }) => {
			useEnsureClanMembers('clan-1', userIds);
			return null;
		};

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<Harness userIds={ids} />
				</Provider>
			);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(1);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ids.slice(0, 100) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(2);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ids.slice(100, 200) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(3);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: ids.slice(200, 250) }
		});

		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		act(() => {
			renderer.unmount();
		});

		mockDispatch.mockClear();
		act(() => {
			renderer = create(
				<Provider store={store}>
					<Harness userIds={ids} />
				</Provider>
			);
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
		act(() => {
			renderer.unmount();
		});
		await act(async () => {
			resolvers.shift()?.();
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
	});

	it('dispatches useEnsureClanMembersByClan sequentially in batches and cancels on unmount', async () => {
		const store = createEpochStore();
		const resolvers: Array<() => void> = [];
		mockDispatch.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolvers.push(resolve);
				})
		);
		const clan1Ids = Array.from({ length: 220 }, (_, i) => `c1-${i}`);
		const entries = [...clan1Ids.map((userId) => ({ clanId: 'clan-1', userId })), { clanId: 'clan-2', userId: 'c2-0' }];
		const Harness = () => {
			useEnsureClanMembersByClan(entries);
			return null;
		};

		let renderer!: ReturnType<typeof create>;
		act(() => {
			renderer = create(
				<Provider store={store}>
					<Harness />
				</Provider>
			);
		});

		expect(mockDispatch).toHaveBeenCalledTimes(2);
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: clan1Ids.slice(0, 100) }
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-2', userIds: ['c2-0'] }
		});

		await act(async () => {
			resolvers.splice(0).forEach((resolve) => resolve());
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(3);
		expect(mockDispatch).toHaveBeenLastCalledWith({
			type: 'usersClan/fetchMissingClanMembers',
			payload: { clanId: 'clan-1', userIds: clan1Ids.slice(100, 200) }
		});

		act(() => {
			renderer.unmount();
		});
		await act(async () => {
			resolvers.splice(0).forEach((resolve) => resolve());
			await Promise.resolve();
		});
		expect(mockDispatch).toHaveBeenCalledTimes(3);
	});
});
