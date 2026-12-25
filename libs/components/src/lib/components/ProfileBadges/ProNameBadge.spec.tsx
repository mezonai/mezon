import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { Profiler, type ReactElement, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { ClanProBadge, ProNameBadge } from './ProfileBadges';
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
			selectTheme: () => 'dark',
			selectNameBadge: (
				{ decorations }: { decorations: { messageClanBadge: Record<string, string>; showProBadge: Record<string, boolean> } },
				id = ''
			) => decorations.messageClanBadge[id] || (decorations.showProBadge[id] ? 'pro' : ''),
			useAppDispatch: () => useDispatch(),
			useAppSelector: (selector: (state: unknown) => unknown) => useSelector(selector)
		};
	},
	{ virtual: true }
);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('rc-tooltip', () => ({ __esModule: true, default: ({ children }: { children?: ReactNode }) => children ?? null }));
jest.mock('./ClanBadgeChip', () => ({
	ClanBadgeChip: ({ badge, onDark }: { badge?: { name: string }; onDark?: boolean }) =>
		badge?.name ? (onDark ? `${badge.name}:onDark` : badge.name) : null
}));
jest.mock('./useUserDecor', () => ({
	resolveEffectiveUserId: (userId?: string, options?: { anonymous?: boolean }) => (options?.anonymous ? undefined : userId)
}));

const { DECORATIONS_FEATURE_KEY, decorationsActions, decorationsReducer, initialDecorationsState } = jest.requireActual<
	typeof import('../../../../../store/src/lib/decorations/decorations.slice')
>('../../../../../store/src/lib/decorations/decorations.slice');
const { clanBadgesActions, clanBadgesReducer, CLAN_BADGES_FEATURE_KEY } = jest.requireActual<
	typeof import('../../../../../store/src/lib/clanBadges/clanBadges.slice')
>('../../../../../store/src/lib/clanBadges/clanBadges.slice');

const createStore = () =>
	configureStore({
		reducer: {
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer,
			[DECORATIONS_FEATURE_KEY]: decorationsReducer
		},
		preloadedState: {
			[DECORATIONS_FEATURE_KEY]: {
				...initialDecorationsState,
				messageClanBadge: { wearer: 'c1:b1', other: 'c2:b2', plain: '', both: 'c1:b1' },
				showProBadge: { pro: true, both: true },
				profileClanBadges: { wearer: ['c1:b1'] }
			}
		}
	});

const render = async (store: ReturnType<typeof createStore>, element: ReactElement) => {
	let rendered!: ReturnType<typeof create>;
	await act(async () => {
		rendered = create(<Provider store={store}>{element}</Provider>);
	});
	return rendered;
};

const text = (rendered: Awaited<ReturnType<typeof render>>) => JSON.stringify(rendered.toJSON()) ?? '';
const KOMU = { clanId: 'c1', badges: [{ id: 'b1', name: 'KOMU', icon: 1, color: 1 }] };

describe('ProNameBadge', () => {
	afterEach(() => {
		createStore().dispatch({ type: 'auth/setLogout' });
		mockListClanBadges.mockReset();
	});

	it('shows one badge: the clan badge, else PRO, else nothing', async () => {
		const store = createStore();
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));
		for (const [userId, anonymous, shown] of [
			['wearer', false, ['KOMU']],
			['both', false, ['KOMU']],
			['pro', false, ['PRO']],
			['plain', false, []],
			['stranger', false, []],
			['wearer', true, []],
			['pro', true, []]
		] as const) {
			const rendered = await render(store, <ProNameBadge userId={userId} anonymous={anonymous} />);
			expect(['KOMU', 'PRO'].filter((name) => text(rendered).includes(name))).toEqual(shown);
			rendered.unmount();
		}
	});

	it('shows nothing, never PRO, while the look of the clan badge is unknown or when it is gone', async () => {
		const store = createStore();
		mockListClanBadges.mockReturnValue(new Promise(() => undefined));
		const rendered = await render(store, <ProNameBadge userId="both" />);
		expect(rendered.toJSON()).toBeNull();
		await act(async () => {
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));
		});
		expect(text(rendered)).toContain('KOMU');
		await act(async () => {
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c1', badges: [] }));
		});
		expect(rendered.toJSON()).toBeNull();
	});

	it('draws a given badge without looking at the user', async () => {
		const store = createStore();
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));
		for (const [badge, shown] of [
			['', ''],
			['pro', 'PRO'],
			['c1:b1', 'KOMU']
		]) {
			const rendered = await render(store, <ProNameBadge userId="pro" badge={badge} />);
			expect(text(rendered)).toContain(shown || 'null');
			rendered.unmount();
		}
	});

	it.each([
		{ size: 'compact', badge: <ProNameBadge userId="pro" /> },
		{ size: 'large', badge: <ProNameBadge userId="pro" large /> },
		{ size: 'clan', badge: <ClanProBadge /> }
	])('uses the mobile PRO colors for the $size badge', async ({ badge }) => {
		const rendered = await render(createStore(), badge);
		const tile = text(rendered);
		expect(tile).toContain('PRO');
		expect(tile).toContain('bg-[#7c3aed]');
		expect(tile).toContain('text-white');
		rendered.unmount();
	});

	it('passes onDark through to ClanBadgeChip', async () => {
		const store = createStore();
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));

		const byUser = await render(store, <ProNameBadge userId="wearer" onDark />);
		expect(text(byUser)).toContain('KOMU:onDark');
		byUser.unmount();

		const byBadge = await render(store, <ProNameBadge badge="c1:b1" onDark />);
		expect(text(byBadge)).toContain('KOMU:onDark');
		byBadge.unmount();
	});

	it('renders nothing and triggers no badge fetch for invalid badge strings', async () => {
		const store = createStore();
		for (const badge of ['invalid', '0:b1', 'c1:0', 'c1:b1:extra']) {
			const rendered = await render(store, <ProNameBadge badge={badge} />);
			expect(rendered.toJSON()).toBeNull();
			rendered.unmount();
		}
		expect(mockListClanBadges).not.toHaveBeenCalled();
	});

	it('shows nothing, never PRO, when a user wearing a clan badge leaves that clan even if showProBadge was set', async () => {
		const store = createStore();
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));
		const rendered = await render(store, <ProNameBadge userId="both" />);
		expect(text(rendered)).toContain('KOMU');
		await act(async () => {
			store.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'c1', userIds: ['both'] }));
		});
		expect(rendered.toJSON()).toBeNull();
		rendered.unmount();
	});

	it('renders no row again when the badges of other people or of other clans change', async () => {
		const store = createStore();
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated(KOMU));
		const onRender = jest.fn();
		const rendered = await render(
			store,
			<Profiler id="rows" onRender={onRender}>
				{['wearer', 'pro', 'plain', 'stranger'].flatMap((id) => [0, 1, 2].map((row) => <ProNameBadge key={`${id}${row}`} userId={id} />))}
			</Profiler>
		);
		const renders = onRender.mock.calls.length;
		await act(async () => {
			const worn = { clan_badge: { clan_id: 'c9', badge_id: 'b9' }, profile_clan_badges: [] };
			store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'someone', frame: 3, pro_plan: true, show_pro_badge: true }));
			store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'other', frame: 3, pro_plan: false, ...worn }));
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c9', badges: [{ id: 'b9', name: 'Nine' }] }));
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c1', badges: [...KOMU.badges, { id: 'b2', name: 'Two' }] }));
		});
		expect(onRender).toHaveBeenCalledTimes(renders);
		await act(async () => {
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c1', badges: [{ id: 'b1', name: 'Renamed' }] }));
		});
		expect(onRender).toHaveBeenCalledTimes(renders + 1);
		expect(text(rendered)).toContain('Renamed');
		rendered.unmount();
	});

	it('asks for no looks for somebody who wears no clan badge or is anonymous', async () => {
		await render(
			createStore(),
			<>
				<ProNameBadge userId="plain" />
				<ProNameBadge userId="pro" />
				<ProNameBadge userId="stranger" />
				<ProNameBadge userId="wearer" anonymous />
			</>
		);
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
				<ProNameBadge userId="wearer" />
				<ProNameBadge userId="other" />
				<ProNameBadge userId="wearer" />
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
		['a message', <ProNameBadge key="message" userId="wearer" />],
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
