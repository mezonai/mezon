import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { UserMessageClanBadge } from './UserMessageClanBadge';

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
			decorations: () => ({ messageClanBadge: { wearer: 'c1:b1', other: 'c2:b2', plain: '' } })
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
});
