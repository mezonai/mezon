import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { ensureSession } from '../helpers';
import {
	CLAN_BADGES_CHUNK_SIZE,
	CLAN_BADGES_FEATURE_KEY,
	CLAN_BADGES_RETRY_PAUSE_MS,
	CLAN_BADGES_TTL_MS,
	clanBadgesActions,
	clanBadgesReducer,
	classifyClanBadgeSaveError,
	fetchClanBadges,
	requestClanBadgesInView,
	selectClanBadgeByRef,
	selectClanBadges,
	selectClanBadgesRequestKey,
	updateClanBadges
} from './clanBadges.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	getMezonCtx: jest.fn()
}));

const createStore = (options?: { decorations?: { messageClanBadge?: Record<string, string> } }) =>
	configureStore({
		reducer: {
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer,
			decorations: (state = options?.decorations ?? { messageClanBadge: {} }) => state
		}
	});

describe('clanBadges.slice', () => {
	const mockListClanBadges = jest.fn();
	const mockUpdateClanBadges = jest.fn();

	beforeEach(() => {
		clanBadgesReducer(undefined, clanBadgesActions.reset());
		mockListClanBadges.mockReset();
		mockUpdateClanBadges.mockReset();
		jest.mocked(ensureSession).mockResolvedValue({
			client: {
				listClanBadges: mockListClanBadges,
				updateClanBadges: mockUpdateClanBadges
			},
			session: { token: 't' }
		} as never);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('batches requests to at most 100 ids, stores missing as null, and keeps array and badge references when equal', async () => {
		const store = createStore();
		const ids = Array.from({ length: CLAN_BADGES_CHUNK_SIZE * 2 + 50 }, (_, index) => `c-${index + 1}`);
		mockListClanBadges.mockImplementation(async (_session, chunk: unknown) => {
			const list = chunk as string[];
			return {
				sets: list.slice(0, 1).map((id) => ({
					clan_id: id,
					badges: [
						{ id: 'b-1', name: 'KOMU', icon: 8, color: 1 },
						{ id: 'b-2', name: 'Mezoner', icon: 14, color: 2 }
					]
				}))
			};
		});

		await store.dispatch(fetchClanBadges([...ids, 'c-1', '', '0']));

		expect(mockListClanBadges).toHaveBeenCalledTimes(3);
		expect((mockListClanBadges.mock.calls[0][1] as string[]).length).toBe(100);
		expect((mockListClanBadges.mock.calls[1][1] as string[]).length).toBe(100);
		expect((mockListClanBadges.mock.calls[2][1] as string[]).length).toBe(50);

		const set1 = selectClanBadges(store.getState(), 'c-1');
		expect(set1).toEqual([
			{ id: 'b-1', clanId: 'c-1', name: 'KOMU', icon: 8, color: 1 },
			{ id: 'b-2', clanId: 'c-1', name: 'Mezoner', icon: 14, color: 2 }
		]);
		expect(selectClanBadges(store.getState(), 'c-101')).toEqual([
			{ id: 'b-1', clanId: 'c-101', name: 'KOMU', icon: 8, color: 1 },
			{ id: 'b-2', clanId: 'c-101', name: 'Mezoner', icon: 14, color: 2 }
		]);
		expect(selectClanBadges(store.getState(), 'c-250')).toBeNull();

		const firstBadgeRef = set1?.[0];
		const secondBadgeRef = set1?.[1];
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-1',
				badges: [
					{ id: 'b-1', name: 'KOMU', icon: 8, color: 1 },
					{ id: 'b-2', name: 'Mezoner', icon: 14, color: 2 }
				]
			})
		);
		const setAfterEqual = selectClanBadges(store.getState(), 'c-1');
		expect(setAfterEqual).toBe(set1);
		expect(setAfterEqual?.[0]).toBe(firstBadgeRef);
		expect(setAfterEqual?.[1]).toBe(secondBadgeRef);

		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-1',
				badges: [
					{ id: 'b-1', name: 'KOMU', icon: 8, color: 1 },
					{ id: 'b-2', name: 'NCC-rẻ', icon: 4, color: 3 }
				]
			})
		);
		const setAfterSiblingEdit = selectClanBadges(store.getState(), 'c-1');
		expect(setAfterSiblingEdit).not.toBe(set1);
		expect(setAfterSiblingEdit?.[0]).toBe(firstBadgeRef);
		expect(setAfterSiblingEdit?.[1]).toEqual({ id: 'b-2', clanId: 'c-1', name: 'NCC-rẻ', icon: 4, color: 3 });
	});

	it('does not issue a second request for a known id (set or null) or an in-flight id', async () => {
		const store = createStore();
		let resolveFirst!: (value: unknown) => void;
		mockListClanBadges.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirst = resolve;
				})
		);

		const firstPromise = store.dispatch(fetchClanBadges(['c-1', 'c-empty']));
		await Promise.resolve();
		await store.dispatch(fetchClanBadges(['c-1', 'c-empty']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		resolveFirst({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'Mezoner', icon: 3, color: 2 }] }] });
		await firstPromise;

		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([{ id: 'b-1', clanId: 'c-1', name: 'Mezoner', icon: 3, color: 2 }]);
		expect(selectClanBadges(store.getState(), 'c-empty')).toBeNull();

		await store.dispatch(fetchClanBadges(['c-1', 'c-empty']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
	});

	it('pauses retries for 10 seconds after failure and retries afterwards', async () => {
		const store = createStore();
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
		mockListClanBadges.mockRejectedValueOnce({ code: 500 });

		await store.dispatch(fetchClanBadges(['c-err']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
		const worn = () => selectClanBadgeByRef(store.getState(), 'c-err:b-9');
		expect(selectClanBadges(store.getState(), 'c-err')).toBeUndefined();
		expect(worn()).toBeUndefined();

		nowSpy.mockReturnValue(1_000_000 + CLAN_BADGES_RETRY_PAUSE_MS - 1);
		await store.dispatch(fetchClanBadges(['c-err']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		nowSpy.mockReturnValue(1_000_000 + CLAN_BADGES_RETRY_PAUSE_MS + 1);
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-err', badges: [{ id: 'b-9', name: 'OK', icon: 2, color: 5 }] }] });
		await store.dispatch(fetchClanBadges(['c-err']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		expect(selectClanBadges(store.getState(), 'c-err')).toEqual([{ id: 'b-9', clanId: 'c-err', name: 'OK', icon: 2, color: 5 }]);
		expect(worn()?.name).toBe('OK');
	});

	it('asks once for all clans whose badges come into view together, and again only after 5 minutes or a reconnect', async () => {
		const store = createStore();
		const flush = () => new Promise((r) => setTimeout(r, 0));
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
		mockListClanBadges.mockResolvedValue({ sets: [{ clan_id: 'c1', badges: [{ id: 'b1', name: 'KOMU', icon: 1, color: 1 }] }] });
		for (const clanId of ['c1', 'c2', 'c1']) {
			store.dispatch(requestClanBadgesInView([clanId]) as never);
		}
		await flush();
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
		expect(mockListClanBadges).toHaveBeenCalledWith({ token: 't' }, ['c1', 'c2']);

		store.dispatch(requestClanBadgesInView(['c1']) as never);
		store.dispatch(requestClanBadgesInView(['c2']) as never);
		await flush();
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		expect(CLAN_BADGES_TTL_MS).toBe(5 * 60 * 1000);
		nowSpy.mockReturnValue(1_000_000 + CLAN_BADGES_TTL_MS);
		store.dispatch(requestClanBadgesInView(['c1']) as never);
		await flush();
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		store.dispatch({ type: 'decorations/markAllStale' });
		expect(selectClanBadgesRequestKey(store.getState(), ['c1'])).not.toBe('c1');
		store.dispatch(requestClanBadgesInView(['c1']) as never);
		await flush();
		expect(mockListClanBadges).toHaveBeenCalledTimes(3);
		nowSpy.mockRestore();
	});

	it('refetches known clan badges once 30 minutes have passed', async () => {
		const store = createStore();
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(2_000_000);
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'Old', icon: 1, color: 0 }] }] });

		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		nowSpy.mockReturnValue(2_000_000 + CLAN_BADGES_TTL_MS - 1);
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		nowSpy.mockReturnValue(2_000_000 + CLAN_BADGES_TTL_MS);
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'New', icon: 4, color: 2 }] }] });
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([{ id: 'b-1', clanId: 'c-1', name: 'New', icon: 4, color: 2 }]);
	});

	it('stores empty realtime set update as null and preserves realtime updates over older in-flight fetches', async () => {
		const store = createStore();
		let resolvePending!: (value: unknown) => void;
		mockListClanBadges.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolvePending = resolve;
				})
		);

		const pendingFetch = store.dispatch(fetchClanBadges(['c-1']));
		await Promise.resolve();

		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-1', badges: [] }));
		expect(selectClanBadges(store.getState(), 'c-1')).toBeNull();

		resolvePending({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'Stale', icon: 5, color: 1 }] }] });
		await pendingFetch;
		expect(selectClanBadges(store.getState(), 'c-1')).toBeNull();
	});

	it('clears badges and freshness when a clan loses Pro and re-fetches when Pro changes', async () => {
		const store = createStore();
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'PRO', icon: 11, color: 1 }] }] });
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([{ id: 'b-1', clanId: 'c-1', name: 'PRO', icon: 11, color: 1 }]);

		store.dispatch(clanBadgesActions.handleClanProChanged({ clanId: 'c-1', proPlan: false }));
		expect(selectClanBadges(store.getState(), 'c-1')).toBeNull();

		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);

		store.dispatch({ type: 'clans/setClanProPlan', payload: { clanId: 'c-1', proPlan: true } });
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'PRO', icon: 11, color: 1 }] }] });
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);
		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([{ id: 'b-1', clanId: 'c-1', name: 'PRO', icon: 11, color: 1 }]);
	});

	it('clears state on logout/resetSession and ignores stale in-flight responses', async () => {
		const store = createStore();
		let resolvePending!: (value: unknown) => void;
		mockListClanBadges.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolvePending = resolve;
				})
		);

		const pendingFetch = store.dispatch(fetchClanBadges(['c-race']));
		await Promise.resolve();

		store.dispatch({ type: 'auth/setLogout' });
		expect(store.getState()[CLAN_BADGES_FEATURE_KEY].byClan).toEqual({});

		resolvePending({ sets: [{ clan_id: 'c-race', badges: [{ id: 'b-1', name: 'Race', icon: 1, color: 0 }] }] });
		await pendingFetch;
		expect(selectClanBadges(store.getState(), 'c-race')).toBeUndefined();

		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-2', badges: [{ id: 'b-2', name: 'Two', icon: 2, color: 2 }] }));
		store.dispatch({ type: 'auth/resetSession' });
		expect(store.getState()[CLAN_BADGES_FEATURE_KEY].byClan).toEqual({});
	});

	it('asks again after the decorations were marked stale and keeps the shown set until then', async () => {
		const store = createStore();
		mockListClanBadges.mockResolvedValue({ sets: [{ clan_id: 'c-1', badges: [{ id: '1', name: 'KOMU', icon: 18, color: 1 }] }] } as never);
		await store.dispatch(fetchClanBadges(['c-1']));
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
		store.dispatch({ type: 'decorations/markAllStale' });
		expect(selectClanBadges(store.getState(), 'c-1')).toHaveLength(1);
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(2);

		let answerLate: (value: unknown) => void = () => undefined;
		store.dispatch({ type: 'decorations/markAllStale' });
		mockListClanBadges.mockImplementationOnce(() => new Promise((resolve) => (answerLate = resolve)));
		const older = store.dispatch(fetchClanBadges(['c-1']));
		await Promise.resolve();
		store.dispatch({ type: 'decorations/markAllStale' });
		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c-1', badges: [{ id: '2', name: 'Fresh', icon: 0, color: 0 }] }] } as never);
		await store.dispatch(fetchClanBadges(['c-1']));
		answerLate({ sets: [] });
		await older;
		expect(selectClanBadges(store.getState(), 'c-1')?.[0].name).toBe('Fresh');
	});

	it('does not let a late save answer replace a newer event, and refuses an answer for another clan', async () => {
		const store = createStore();
		const badge = (id: string, name: string) => ({ id, name, icon: 0, color: 0 });
		mockUpdateClanBadges.mockImplementationOnce(async () => {
			store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-1', badges: [badge('1', 'KOMU'), badge('2', 'Mezoner')] }));
			return { clan_id: 'c-1', badges: [badge('1', 'KOMU')] };
		});
		await store.dispatch(updateClanBadges({ clanId: 'c-1', badges: [badge('0', 'KOMU')] }));
		expect(selectClanBadges(store.getState(), 'c-1')).toHaveLength(2);

		mockUpdateClanBadges.mockResolvedValueOnce({ clan_id: '0', badges: [] } as never);
		const refused = await store.dispatch(updateClanBadges({ clanId: 'c-1', badges: [badge('1', 'KOMU')] }));
		expect(updateClanBadges.rejected.match(refused)).toBe(true);
		expect(selectClanBadges(store.getState(), 'c-1')).toHaveLength(2);
	});

	it('saves and removes badge sets via updateClanBadges, reloads after NotFound, and classifies save errors', async () => {
		const store = createStore();
		mockUpdateClanBadges.mockResolvedValueOnce({
			clan_id: 'c-1',
			badges: [
				{ id: '101', name: 'KOMU', icon: 18, color: 1 },
				{ id: '102', name: 'NCC-rẻ', icon: 4, color: 3 }
			]
		});

		const ok = await store.dispatch(
			updateClanBadges({
				clanId: 'c-1',
				badges: [
					{ id: '0', name: 'KOMU', icon: 18, color: 1 },
					{ id: '0', name: 'NCC-rẻ', icon: 4, color: 3 }
				]
			})
		);
		expect(updateClanBadges.fulfilled.match(ok)).toBe(true);
		expect(mockUpdateClanBadges).toHaveBeenCalledWith(
			{ token: 't' },
			{
				clan_id: 'c-1',
				badges: [
					{ id: '0', name: 'KOMU', icon: 18, color: 1 },
					{ id: '0', name: 'NCC-rẻ', icon: 4, color: 3 }
				]
			}
		);
		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([
			{ id: '101', clanId: 'c-1', name: 'KOMU', icon: 18, color: 1 },
			{ id: '102', clanId: 'c-1', name: 'NCC-rẻ', icon: 4, color: 3 }
		]);

		mockUpdateClanBadges.mockRejectedValueOnce({ status: 404, json: async () => ({ code: 5 }) });
		const notFoundErr = await store.dispatch(updateClanBadges({ clanId: 'c-1', badges: [{ id: '101', name: 'KOMU', icon: 18, color: 1 }] }));
		expect(updateClanBadges.rejected.match(notFoundErr)).toBe(true);
		expect(classifyClanBadgeSaveError(notFoundErr.payload)).toBe('notFound');

		mockListClanBadges.mockResolvedValueOnce({
			sets: [{ clan_id: 'c-1', badges: [{ id: '103', name: 'Fresh', icon: 2, color: 5 }] }]
		});
		await store.dispatch(fetchClanBadges(['c-1']));
		expect(mockListClanBadges).toHaveBeenCalledTimes(1);
		expect(selectClanBadges(store.getState(), 'c-1')).toEqual([{ id: '103', clanId: 'c-1', name: 'Fresh', icon: 2, color: 5 }]);

		mockUpdateClanBadges.mockResolvedValueOnce({ clan_id: 'c-1', badges: [] });
		await store.dispatch(updateClanBadges({ clanId: 'c-1', badges: [] }));
		expect(mockUpdateClanBadges).toHaveBeenLastCalledWith({ token: 't' }, { clan_id: 'c-1', badges: [] });
		expect(selectClanBadges(store.getState(), 'c-1')).toBeNull();

		mockUpdateClanBadges.mockRejectedValueOnce({ status: 400, json: async () => ({ code: 3 }) });
		const err = await store.dispatch(updateClanBadges({ clanId: 'c-1', badges: [{ id: '0', name: 'BAD', icon: 1, color: 0 }] }));
		expect(updateClanBadges.rejected.match(err)).toBe(true);
		expect((err.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
		expect(classifyClanBadgeSaveError(err.payload)).toBe('invalidName');

		expect(classifyClanBadgeSaveError({ code: 3 })).toBe('invalidName');
		expect(classifyClanBadgeSaveError({ code: 9 })).toBe('notPro');
		expect(classifyClanBadgeSaveError({ code: 0, error: { code: 412 } })).toBe('notPro');
		expect(classifyClanBadgeSaveError({ code: 5 })).toBe('notFound');
		expect(classifyClanBadgeSaveError({ status: 404 })).toBe('notFound');
		expect(classifyClanBadgeSaveError({ code: 8 })).toBe('rateLimited');
		expect(classifyClanBadgeSaveError({ status: 403 })).toBe('forbidden');
		expect(classifyClanBadgeSaveError(new Error('network'))).toBe('failed');
	});

	it('finds the look of a worn badge, the same object each time, and nothing for an unknown, removed or broken reference', () => {
		const store = createStore();
		store.dispatch(
			clanBadgesActions.receiveClanBadgesUpdated({
				clanId: 'c-1',
				badges: [
					{ id: 'b-1', name: 'KOMU', icon: 1, color: 1 },
					{ id: 'b-2', name: 'Mezoner', icon: 8, color: 2 }
				]
			})
		);
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-none', badges: [] }));

		const first = selectClanBadgeByRef(store.getState(), 'c-1:b-2');
		expect(first).toEqual({ id: 'b-2', clanId: 'c-1', name: 'Mezoner', icon: 8, color: 2 });
		expect(selectClanBadgeByRef(store.getState(), 'c-1:b-2')).toBe(first);
		for (const ref of ['c-unloaded:b-1', 'c-1:b-gone', 'c-none:b-1', 'invalid', '']) {
			expect(selectClanBadgeByRef(store.getState(), ref)).toBeUndefined();
		}
	});

	it('keeps the old look on screen while a refresh after the 5 minutes runs', async () => {
		const store = createStore();
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
		store.dispatch(clanBadgesActions.receiveClanBadgesUpdated({ clanId: 'c-1', badges: [{ id: 'b-1', name: 'Old', icon: 1, color: 1 }] }));
		nowSpy.mockReturnValue(1_000_000 + CLAN_BADGES_TTL_MS);
		let answer!: (value: unknown) => void;
		mockListClanBadges.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		const refresh = store.dispatch(fetchClanBadges(['c-1']));
		expect(selectClanBadgeByRef(store.getState(), 'c-1:b-1')?.name).toBe('Old');
		answer({ sets: [{ clan_id: 'c-1', badges: [{ id: 'b-1', name: 'New', icon: 1, color: 1 }] }] });
		await refresh;
		expect(selectClanBadgeByRef(store.getState(), 'c-1:b-1')?.name).toBe('New');
	});

	it('produces identical request keys across 0, 1, and multiple clanIds', async () => {
		const store = createStore();
		const reference = (clanIds: readonly string[]) => {
			const { fetchedAt, invalidated, generation } = store.getState()[CLAN_BADGES_FEATURE_KEY];
			return clanIds.map((id) => (fetchedAt[id] === undefined ? `${id}:${generation}:${invalidated[id] ?? 0}` : id)).join();
		};
		const assertMatches = () => {
			for (const ids of [[], ['c1'], [''], ['c1', 'c2'], ['c1', 'c2', 'c3']]) {
				expect(selectClanBadgesRequestKey(store.getState(), ids)).toBe(reference(ids));
			}
		};

		assertMatches();

		mockListClanBadges.mockResolvedValueOnce({ sets: [{ clan_id: 'c1', badges: [{ id: 'b1', name: 'One', icon: 1, color: 1 }] }] });
		await store.dispatch(fetchClanBadges(['c1']));
		assertMatches();

		store.dispatch(clanBadgesActions.handleClanProChanged({ clanId: 'c1', proPlan: false }));
		assertMatches();

		mockUpdateClanBadges.mockRejectedValueOnce({ status: 404, json: async () => ({ code: 5 }) });
		await store.dispatch(updateClanBadges({ clanId: 'c2', badges: [] }));
		assertMatches();

		store.dispatch({ type: 'decorations/markAllStale' });
		assertMatches();
	});
});
