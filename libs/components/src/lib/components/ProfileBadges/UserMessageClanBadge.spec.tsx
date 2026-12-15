import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { UserMessageClanBadge } from './UserMessageClanBadge';
import { UserProfileClanBadges } from './UserProfileClanBadges';

const { act, create } = jest.requireActual<{
	act: (cb: () => void | Promise<void>) => Promise<void>;
	create: (element: ReactElement) => { toJSON: () => unknown; unmount: () => void };
}>('react-test-renderer');

const mockListClanBadges = jest.fn<(session: unknown, ids: string[]) => Promise<unknown>>();

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }), { virtual: true });
jest.mock('@mezon/transport', () => ({ isOnline: jest.fn(), socketState: {} }), { virtual: true });
jest.mock('../../../../../store/src/lib/helpers', () => ({
	ensureSession: (mezon: unknown) => mezon,
	getMezonCtx: () => ({ client: { listClanBadges: (session: unknown, ids: string[]) => mockListClanBadges(session, ids) }, session: {} })
}));
jest.mock(
	'@mezon/store',
	() => {
		const { useDispatch, useSelector } = jest.requireActual<typeof import('react-redux')>('react-redux');
		return {
			...jest.requireActual<object>('../../../../../store/src/lib/decorations/decorations.slice'),
			...jest.requireActual<object>('../../../../../store/src/lib/clanBadges/clanBadges.slice'),
			useAppDispatch: () => useDispatch(),
			useAppSelector: (selector: (state: unknown) => unknown) => useSelector(selector)
		};
	},
	{ virtual: true }
);
jest.mock('./ProfileBadges', () => ({ ProNameBadge: () => 'PRO' }));
jest.mock('./ClanBadgeChip', () => ({ ClanBadgeChip: ({ badge }: { badge: { name: string } }) => badge.name }));
jest.mock('./useUserDecor', () => ({
	resolveEffectiveUserId: (userId?: string, options?: { anonymous?: boolean }) => (options?.anonymous ? undefined : userId)
}));

const { clanBadgesReducer, CLAN_BADGES_FEATURE_KEY } = jest.requireActual<typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')>(
	'../../../../../store/src/lib/clanBadges/clanBadges.slice'
);

const createStore = () =>
	configureStore({
		reducer: {
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer,
			decorations: () => ({ messageClanBadge: { wearer: 'c1:b1', other: 'c2:b2', plain: '' }, profileClanBadges: { wearer: ['c1:b1'] } })
		}
	});

const render = async (store: ReturnType<typeof createStore>, element: ReactElement) => {
	let rendered!: ReturnType<typeof create>;
	await act(async () => {
		rendered = create(<Provider store={store}>{element}</Provider>);
	});
	return rendered;
};

describe('UserMessageClanBadge', () => {
	afterEach(() => {
		createStore().dispatch({ type: 'auth/setLogout' });
		mockListClanBadges.mockReset();
	});

	it('asks for no clan badges for somebody who wears none or is anonymous', async () => {
		const rendered = await render(
			createStore(),
			<>
				<UserMessageClanBadge userId="plain" />
				<UserMessageClanBadge userId="stranger" />
				<UserMessageClanBadge userId="wearer" anonymous />
			</>
		);
		expect(rendered.toJSON()).toEqual(['PRO', 'PRO', 'PRO']);
		expect(mockListClanBadges).not.toHaveBeenCalled();
	});

	it('asks once for all the badges on screen, keeps them, and asks again for the shown ones after a reconnect', async () => {
		const store = createStore();
		mockListClanBadges.mockResolvedValue({
			sets: [
				{ clan_id: 'c1', badges: [{ id: 'b1', name: 'KOMU' }] },
				{ clan_id: 'c2', badges: [{ id: 'b2', name: 'Mezoner' }] }
			]
		});
		const heads = (
			<>
				<UserMessageClanBadge userId="wearer" />
				<UserMessageClanBadge userId="other" />
				<UserMessageClanBadge userId="wearer" />
			</>
		);
		const first = await render(store, heads);
		expect(mockListClanBadges.mock.calls.map(([, ids]) => ids)).toEqual([['c1', 'c2']]);
		expect(first.toJSON()).toEqual(['KOMU', 'Mezoner', 'KOMU']);

		first.unmount();
		const second = await render(store, heads);
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
		await act(async () => {
			store.dispatch({ type: 'decorations/markAllStale' });
		});
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		expect(second.toJSON()).toEqual(['KOMU', 'Mezoner', 'KOMU']);
	});

	describe.each([
		['a message', <UserMessageClanBadge key="message" userId="wearer" />],
		['a profile', <UserProfileClanBadges key="profile" userId="wearer" />]
	])('shown on %s', (_place, element) => {
		const answer = { sets: [{ clan_id: 'c1', badges: [{ id: 'b1', name: 'KOMU' }] }] };
		const pro = (proPlan: boolean) => ({ type: 'clans/setClanProPlan', payload: { clanId: 'c1', proPlan } });
		const reconnect = { type: 'decorations/markAllStale' };
		const shown = (rendered: Awaited<ReturnType<typeof render>>) => JSON.stringify(rendered.toJSON()).includes('KOMU');

		it.each([
			['the connection comes back', [reconnect]],
			['the clan renews Pro', [pro(false), pro(true)]]
		])('asks again when %s during the first request', async (_when, actions) => {
			const store = createStore();
			let answerFirst!: (value: unknown) => void;
			mockListClanBadges.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve))).mockResolvedValue(answer);
			const rendered = await render(store, element);
			await act(async () => {
				actions.forEach((action) => store.dispatch(action));
			});
			await act(async () => answerFirst({ sets: [] }));
			expect(mockListClanBadges).toHaveBeenCalledTimes(2);
			expect(shown(rendered)).toBe(true);
		});

		it('asks nothing when the clan loses Pro and asks once when it is back', async () => {
			const store = createStore();
			mockListClanBadges.mockResolvedValue(answer);
			const rendered = await render(store, element);
			await act(async () => {
				store.dispatch(pro(false));
			});
			expect(shown(rendered)).toBe(false);
			expect(mockListClanBadges).toHaveBeenCalledTimes(1);
			await act(async () => {
				store.dispatch(pro(true));
			});
			expect(shown(rendered)).toBe(true);
			expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		});

		it('tries a failed request again, three times at most, and once more after a reconnect', async () => {
			jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
			const store = createStore();
			mockListClanBadges.mockRejectedValue(new Error('down'));
			const rendered = await render(store, element);
			expect(mockListClanBadges).toHaveBeenCalledTimes(1);
			for (const calls of [2, 3, 3, 3]) {
				await act(async () => {
					await jest.advanceTimersByTimeAsync(10_001);
				});
				expect(mockListClanBadges).toHaveBeenCalledTimes(calls);
			}
			mockListClanBadges.mockRejectedValueOnce(new Error('slow')).mockResolvedValue(answer);
			await act(async () => {
				store.dispatch(reconnect);
			});
			expect(mockListClanBadges).toHaveBeenCalledTimes(4);
			await act(async () => {
				await jest.advanceTimersByTimeAsync(10_001);
			});
			expect(mockListClanBadges).toHaveBeenCalledTimes(5);
			expect(shown(rendered)).toBe(true);
			rendered.unmount();
			jest.useRealTimers();
		});

		it.each([
			['a reconnect', [reconnect]],
			['a Pro renewal', [pro(false), pro(true)]]
		])('still retries when the request before %s answers after the newer one failed', async (_what, actions) => {
			jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
			const store = createStore();
			let answerOld!: (value: unknown) => void;
			mockListClanBadges
				.mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)))
				.mockRejectedValueOnce(new Error('slow'))
				.mockResolvedValue(answer);
			const rendered = await render(store, element);
			await act(async () => {
				actions.forEach((action) => store.dispatch(action));
			});
			await act(async () => answerOld({ sets: [] }));
			expect(mockListClanBadges).toHaveBeenCalledTimes(2);
			await act(async () => {
				await jest.advanceTimersByTimeAsync(10_001);
			});
			expect(mockListClanBadges).toHaveBeenCalledTimes(3);
			expect(shown(rendered)).toBe(true);
			rendered.unmount();
			jest.useRealTimers();
		});

		it.each([
			['a reconnect', [reconnect]],
			['a Pro renewal', [pro(false), pro(true)]]
		])('waits the whole pause after a failure that follows %s', async (_what, actions) => {
			jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
			const store = createStore();
			mockListClanBadges.mockRejectedValue(new Error('down'));
			const rendered = await render(store, element);
			const wait = (ms: number) =>
				act(async () => {
					await jest.advanceTimersByTimeAsync(ms);
				});
			await wait(9_000);
			await act(async () => {
				actions.forEach((action) => store.dispatch(action));
			});
			expect(mockListClanBadges).toHaveBeenCalledTimes(2);
			await wait(9_000);
			expect(mockListClanBadges).toHaveBeenCalledTimes(2);
			await wait(1_001);
			expect(mockListClanBadges).toHaveBeenCalledTimes(3);
			rendered.unmount();
			jest.useRealTimers();
		});
	});
});
