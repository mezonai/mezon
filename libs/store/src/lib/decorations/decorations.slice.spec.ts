import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { CLAN_BADGES_FEATURE_KEY, clanBadgesActions, clanBadgesReducer, formatClanBadgeRef, parseClanBadgeRef } from '../clanBadges/clanBadges.slice';
import { ensureSession } from '../helpers';
import {
	DECORATIONS_CHUNK_SIZE,
	DECORATIONS_CLAN_FRESHNESS_MS,
	DECORATIONS_FEATURE_KEY,
	DECORATIONS_PERSIST_MAX_ENTRIES,
	DECORATIONS_PERSIST_TTL_MS,
	DECORATIONS_RETRY_PAUSE_MS,
	NAME_BADGE_PRO,
	classifyDecorationSaveError,
	collectShownDecorationUserIds,
	decorationsActions,
	decorationsPersistTransform,
	decorationsReducer,
	fetchClanUserDecorations,
	fetchUnknownUserDecorations,
	fetchUserDecorations,
	initialDecorationsState,
	pickPersistableDecorations,
	reconcileRehydratedDecorations,
	selectUserDecorationClanBadgesLoaded,
	selectUserDecorationFrame,
	selectUserDecorationMessageClanBadge,
	selectUserDecorationPro,
	selectUserDecorationProfileClanBadges,
	selectUserDecorationShowProBadge,
	updateUserDecoration
} from './decorations.slice';

jest.mock('@mezon/logger', () => ({ captureSentryError: jest.fn() }));
jest.mock('../helpers', () => ({
	ensureSession: jest.fn(),
	getMezonCtx: jest.fn()
}));

const createStore = (preloadedDecorations?: ReturnType<typeof decorationsReducer>) =>
	configureStore({
		reducer: { [DECORATIONS_FEATURE_KEY]: decorationsReducer, [CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer },
		...(preloadedDecorations ? { preloadedState: { [DECORATIONS_FEATURE_KEY]: preloadedDecorations } } : {})
	});

const createClanStore = (options?: {
	decorations?: ReturnType<typeof decorationsReducer>;
	usersClan?: unknown;
	account?: unknown;
	clans?: unknown;
	direct?: unknown;
	allUsersByAddChannel?: unknown;
}) =>
	configureStore({
		reducer: {
			[DECORATIONS_FEATURE_KEY]: decorationsReducer,
			[CLAN_BADGES_FEATURE_KEY]: clanBadgesReducer,
			usersClan: (state = options?.usersClan ?? { byClans: {} }) => state,
			account: (state = options?.account ?? {}) => state,
			clans: (state = options?.clans ?? {}) => state,
			direct: (state = options?.direct ?? {}) => state,
			allUsersByAddChannel: (state = options?.allUsersByAddChannel ?? {}) => state
		},
		...(options?.decorations ? { preloadedState: { [DECORATIONS_FEATURE_KEY]: options.decorations } } : {})
	});

describe('decorations.slice', () => {
	const mockListUserDecorations = jest.fn();
	const mockUpdateUserDecoration = jest.fn();
	const mockListClanBadges = jest.fn();

	beforeEach(() => {
		decorationsReducer(undefined, decorationsActions.reset());
		clanBadgesReducer(undefined, clanBadgesActions.reset());
		mockListUserDecorations.mockReset();
		mockUpdateUserDecoration.mockReset();
		mockListClanBadges.mockReset();
		mockListClanBadges.mockResolvedValue({ sets: [] });
		jest.mocked(ensureSession).mockResolvedValue({
			client: {
				listUserDecorations: mockListUserDecorations,
				updateUserDecoration: mockUpdateUserDecoration,
				listClanBadges: mockListClanBadges
			},
			session: { token: 't' }
		} as never);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('distinguishes unfetched undefined from fetched 0 and stores missing ids as 0', async () => {
		const store = createStore();
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBeUndefined();
		expect(selectUserDecorationFrame(store.getState(), 'u-missing')).toBeUndefined();

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{ user_id: 'u-1', frame: 7 },
				{ user_id: 'u-hidden', frame: -1 }
			]
		});

		await store.dispatch(fetchUserDecorations(['u-1', 'u-hidden', 'u-missing', 'u-1', '', '0']));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenCalledWith({ token: 't' }, ['u-1', 'u-hidden', 'u-missing']);
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(7);
		expect(selectUserDecorationFrame(store.getState(), 'u-hidden')).toBe(-1);
		expect(selectUserDecorationFrame(store.getState(), 'u-missing')).toBe(0);

		await store.dispatch(fetchUserDecorations(['u-missing', 'u-1']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
	});

	it('chunks fetchUserDecorations requests to at most 500 ids', async () => {
		const store = createStore();
		const ids = Array.from({ length: DECORATIONS_CHUNK_SIZE * 2 + 200 }, (_, i) => `u-${i + 1}`);
		mockListUserDecorations.mockImplementation(async (_session, chunk: unknown) => {
			const list = chunk as string[];
			return {
				decorations: list.slice(0, 1).map((id) => ({ user_id: id, frame: 3 }))
			};
		});

		await store.dispatch(fetchUserDecorations(ids));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(3);
		expect((mockListUserDecorations.mock.calls[0][1] as string[]).length).toBe(500);
		expect((mockListUserDecorations.mock.calls[1][1] as string[]).length).toBe(500);
		expect((mockListUserDecorations.mock.calls[2][1] as string[]).length).toBe(200);
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(3);
		expect(selectUserDecorationFrame(store.getState(), 'u-501')).toBe(3);
		expect(selectUserDecorationFrame(store.getState(), 'u-1200')).toBe(0);
	});

	it('skips in-flight ids during concurrent fetches and clears in-flight tracking in finally on rejection', async () => {
		const store = createStore();
		let rejectFirst!: (err: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((_resolve, reject) => {
					rejectFirst = reject;
				})
		);

		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

		const firstPromise = store.dispatch(fetchUserDecorations(['u-err']));
		await Promise.resolve();
		await store.dispatch(fetchUserDecorations(['u-err']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);

		rejectFirst({ code: 0, error: { code: 404, message: 'Not Found' } });
		await firstPromise;

		await store.dispatch(fetchUserDecorations(['u-err']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);

		nowSpy.mockReturnValue(1_000_000 + DECORATIONS_RETRY_PAUSE_MS + 1);
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-err', frame: 9 }] });
		await store.dispatch(fetchUserDecorations(['u-err']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(selectUserDecorationFrame(store.getState(), 'u-err')).toBe(9);
	});

	it('ignores stale in-flight responses and clears state on logout and reset', async () => {
		const store = createStore();
		let resolveFirst!: (val: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirst = resolve;
				})
		);

		const pendingFetch = store.dispatch(fetchUserDecorations(['u-race']));
		await Promise.resolve();

		store.dispatch({ type: 'auth/setLogout' });
		expect(store.getState()[DECORATIONS_FEATURE_KEY].frames).toEqual({});

		resolveFirst({ decorations: [{ user_id: 'u-race', frame: 4 }] });
		await pendingFetch;
		expect(selectUserDecorationFrame(store.getState(), 'u-race')).toBeUndefined();

		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 6 }));
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(6);

		store.dispatch({ type: 'auth/resetSession' });
		expect(store.getState()[DECORATIONS_FEATURE_KEY].frames).toEqual({});

		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-2', frame: 8 }));
		store.dispatch(decorationsActions.reset());
		expect(store.getState()[DECORATIONS_FEATURE_KEY].frames).toEqual({});
	});

	it('treats duplicate receiveDecorationUpdated events with unchanged frame as a no-op', () => {
		const initial = decorationsReducer(undefined, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5 }));
		expect(initial.frames['u-1']).toBe(5);

		const duplicate = decorationsReducer(initial, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5 }));
		expect(duplicate).toBe(initial);

		const changed = decorationsReducer(initial, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: -1 }));
		expect(changed).not.toBe(initial);
		expect(changed.frames['u-1']).toBe(-1);
	});

	it('marks frames stale on reconnect and refetches stale ids without clearing current frame values', async () => {
		const store = createStore();
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5 }));
		store.dispatch(decorationsActions.markAllStale());

		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(5);
		expect(store.getState()[DECORATIONS_FEATURE_KEY].stale['u-1']).toBe(true);

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-1', frame: 11 }] });
		await store.dispatch(fetchUserDecorations(['u-1']));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(11);
		expect(store.getState()[DECORATIONS_FEATURE_KEY].stale['u-1']).toBeUndefined();
	});

	it('stores updateUserDecoration response and rejects with toast disabled on error', async () => {
		const store = createStore();
		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 12 });

		const okAction = await store.dispatch(updateUserDecoration({ frame: 12 }));
		expect(updateUserDecoration.fulfilled.match(okAction)).toBe(true);
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(12);

		mockUpdateUserDecoration.mockRejectedValueOnce({ code: 0, error: { code: 429, message: 'cooldown' } });
		const errAction = await store.dispatch(updateUserDecoration({ frame: 4 }));
		expect(updateUserDecoration.rejected.match(errAction)).toBe(true);
		expect((errAction.meta as { error?: { toast?: boolean } }).error).toEqual({ toast: false });
		expect(classifyDecorationSaveError(errAction.payload)).toBe('rateLimited');

		mockUpdateUserDecoration.mockRejectedValueOnce({ status: 412, json: async () => ({ code: 9 }) });
		const httpErrAction = await store.dispatch(updateUserDecoration({ frame: 4 }));
		expect(updateUserDecoration.rejected.match(httpErrAction)).toBe(true);
		expect(classifyDecorationSaveError(httpErrAction.payload)).toBe('notPro');
	});

	it('classifies FailedPrecondition, ResourceExhausted, 404, and unknown save errors', () => {
		expect(classifyDecorationSaveError({ code: 9 })).toBe('notPro');
		expect(classifyDecorationSaveError({ code: 0, error: { code: 412 } })).toBe('notPro');
		expect(classifyDecorationSaveError({ code: 8 })).toBe('rateLimited');
		expect(classifyDecorationSaveError({ code: 0, error: { code: 429 } })).toBe('rateLimited');
		expect(classifyDecorationSaveError({ code: 0, error: { code: 404 } })).toBe('unsupported');
		expect(classifyDecorationSaveError({ code: 5 })).toBe('unsupported');
		expect(classifyDecorationSaveError({ status: 404 })).toBe('unsupported');
		expect(classifyDecorationSaveError(new Error('network'))).toBe('failed');
	});

	it('collects shown decoration user ids from own Pro account and active DM/group while excluding current clan members', () => {
		const baseState = {
			account: { userProfile: { pro_plan: true, user: { id: 'me' } } },
			clans: { currentClanId: 'clan-1' },
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								p1: { id: 'p1', user: { id: 'p1', pro_plan: true } },
								f1: { id: 'f1', user: { id: 'f1', pro_plan: false } }
							}
						}
					}
				}
			},
			direct: {
				currentDirectMessageId: 'dm-1',
				entities: {
					'dm-1': { user_ids: ['dm-peer-1'] }
				}
			},
			allUsersByAddChannel: {
				entities: {
					'dm-1': { user_ids: ['grp-1', 'p1'] }
				}
			}
		};

		expect(collectShownDecorationUserIds(baseState as never)).toEqual(['me', 'grp-1', 'dm-peer-1']);

		expect(
			collectShownDecorationUserIds({
				...baseState,
				usersClan: {
					byClans: {
						'clan-1': {
							entities: {
								entities: {
									...baseState.usersClan.byClans['clan-1'].entities.entities,
									me: { id: 'me', user: { id: 'me', pro_plan: true } }
								}
							}
						}
					}
				}
			} as never)
		).toEqual(['grp-1', 'dm-peer-1']);

		expect(
			collectShownDecorationUserIds({
				...baseState,
				clans: { currentClanId: '0' }
			} as never)
		).toEqual(['me', 'grp-1', 'p1', 'dm-peer-1']);

		const ownWithoutPro = { ...baseState, account: { userProfile: { user: { id: 'me' } } }, clans: { currentClanId: '0' } };
		expect(collectShownDecorationUserIds(ownWithoutPro as never)).toContain('me');
		expect(collectShownDecorationUserIds({ ...ownWithoutPro, direct: {} } as never)).not.toContain('me');
	});

	it('reconnect frees in-flight ids for a refetch and drops the older in-flight answer', async () => {
		const store = createStore();
		let resolveFirst!: (value: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveFirst = resolve;
				})
		);
		const firstPromise = store.dispatch(fetchUserDecorations(['u-1']));
		for (let i = 0; i < 5; i += 1) {
			await Promise.resolve();
		}
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);

		store.dispatch(decorationsActions.markAllStale());
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-1', frame: 6 }] });
		await store.dispatch(fetchUserDecorations(['u-1']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(6);

		resolveFirst({ decorations: [{ user_id: 'u-1', frame: 2 }] });
		await firstPromise;
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(6);
	});

	it('treats an empty updateUserDecoration reply as unsupported and keeps the stored frame', async () => {
		const store = createStore();
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'self-1', frame: 3 }));
		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: '0', frame: 0 });

		const action = await store.dispatch(updateUserDecoration({ frame: 7 }));
		expect(updateUserDecoration.rejected.match(action)).toBe(true);
		expect(classifyDecorationSaveError(action.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(3);
		expect(selectUserDecorationFrame(store.getState(), '0')).toBeUndefined();
	});

	it('fetches clan decorations in clan mode and skips fresh clans until the freshness window expires', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
		const store = createClanStore({
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-pro': { id: 'u-pro', user: { id: 'u-pro', pro_plan: true } }
							}
						}
					}
				}
			}
		});

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-pro', frame: 7 }] });
		await store.dispatch(fetchClanUserDecorations('clan-1'));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenCalledWith({ token: 't' }, [], 'clan-1');
		expect(selectUserDecorationFrame(store.getState(), 'u-pro')).toBe(7);

		nowSpy.mockReturnValue(1_000_000 + DECORATIONS_CLAN_FRESHNESS_MS - 1);
		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);

		nowSpy.mockReturnValue(1_000_000 + DECORATIONS_CLAN_FRESHNESS_MS);
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-pro', frame: 11 }] });
		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(selectUserDecorationFrame(store.getState(), 'u-pro')).toBe(11);
	});

	it('leaves absent non-Pro members unfetched while zeroing absent Pro and existing entries', async () => {
		const store = createClanStore({
			decorations: {
				frames: { 'u-existing-free': 5, 'u-pro-absent': 9 },
				pro: {},
				showProBadge: {},
				messageClanBadge: {},
				profileClanBadges: {},
				fetchedAt: {},
				stale: { 'u-existing-free': true, 'u-pro-absent': true },
				generation: 0
			},
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-pro-returned': { id: 'u-pro-returned', user: { id: 'u-pro-returned', pro_plan: true } },
								'u-pro-absent': { id: 'u-pro-absent', user: { id: 'u-pro-absent', pro_plan: true } },
								'u-free-absent': { id: 'u-free-absent', user: { id: 'u-free-absent', pro_plan: false } },
								'u-existing-free': { id: 'u-existing-free', user: { id: 'u-existing-free', pro_plan: false } },
								'u-free-returned': { id: 'u-free-returned', user: { id: 'u-free-returned', pro_plan: false } }
							}
						}
					}
				}
			}
		});

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{ user_id: 'u-pro-returned', frame: -1 },
				{ user_id: 'u-free-returned', frame: 4 }
			]
		});
		await store.dispatch(fetchClanUserDecorations('clan-1'));

		expect(selectUserDecorationFrame(store.getState(), 'u-pro-returned')).toBe(-1);
		expect(selectUserDecorationFrame(store.getState(), 'u-free-returned')).toBe(4);
		expect(selectUserDecorationFrame(store.getState(), 'u-pro-absent')).toBe(0);
		expect(selectUserDecorationFrame(store.getState(), 'u-existing-free')).toBe(0);
		expect(selectUserDecorationFrame(store.getState(), 'u-free-absent')).toBeUndefined();
		expect(store.getState()[DECORATIONS_FEATURE_KEY].stale['u-pro-absent']).toBeUndefined();
		expect(store.getState()[DECORATIONS_FEATURE_KEY].stale['u-existing-free']).toBeUndefined();
	});

	it('keeps in-flight receiveDecorationUpdated and updateUserDecoration values over an older clan response', async () => {
		const store = createClanStore({
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-rt': { id: 'u-rt', user: { id: 'u-rt', pro_plan: true } },
								'u-own': { id: 'u-own', user: { id: 'u-own', pro_plan: true } },
								'u-other': { id: 'u-other', user: { id: 'u-other', pro_plan: true } }
							}
						}
					}
				}
			}
		});

		let resolveClan!: (value: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveClan = resolve;
				})
		);

		const clanFetchPromise = store.dispatch(fetchClanUserDecorations('clan-1'));
		for (let i = 0; i < 5; i += 1) {
			await Promise.resolve();
		}

		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-rt', frame: 14 }));
		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'u-own', frame: 9 });
		await store.dispatch(updateUserDecoration({ frame: 9 }));

		resolveClan({
			decorations: [
				{ user_id: 'u-rt', frame: 2 },
				{ user_id: 'u-other', frame: 8 }
			]
		});
		await clanFetchPromise;

		expect(selectUserDecorationFrame(store.getState(), 'u-rt')).toBe(14);
		expect(selectUserDecorationFrame(store.getState(), 'u-own')).toBe(9);
		expect(selectUserDecorationFrame(store.getState(), 'u-other')).toBe(8);
	});

	it('deduplicates in-flight clan fetches and applies retry pause per clan', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(2_000_000);
		const store = createClanStore();

		let rejectClan1!: (err: unknown) => void;
		mockListUserDecorations
			.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						rejectClan1 = reject;
					})
			)
			.mockResolvedValueOnce({ decorations: [{ user_id: 'u-c2', frame: 6 }] });

		const clan1Promise = store.dispatch(fetchClanUserDecorations('clan-1'));
		await Promise.resolve();
		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);

		await store.dispatch(fetchClanUserDecorations('clan-2'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(mockListUserDecorations).toHaveBeenNthCalledWith(2, { token: 't' }, [], 'clan-2');
		expect(selectUserDecorationFrame(store.getState(), 'u-c2')).toBe(6);

		rejectClan1({ code: 0, error: { code: 500, message: 'err' } });
		await clan1Promise;

		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);

		nowSpy.mockReturnValue(2_000_000 + DECORATIONS_RETRY_PAUSE_MS + 1);
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-c1', frame: 3 }] });
		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(3);
		expect(selectUserDecorationFrame(store.getState(), 'u-c1')).toBe(3);
	});

	it('refetches current clan on reconnect without duplicating current clan ids and drops pre-reconnect clan answers', async () => {
		const store = createClanStore({
			account: { userProfile: { pro_plan: true, user: { id: 'me' } } },
			clans: { currentClanId: 'clan-1' },
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								me: { id: 'me', user: { id: 'me', pro_plan: true } },
								'u-clan-pro': { id: 'u-clan-pro', user: { id: 'u-clan-pro', pro_plan: true } }
							}
						}
					},
					'clan-2': { entities: { entities: { 'u-dm': { id: 'u-dm', user: { id: 'u-dm', pro_plan: true } } } } }
				}
			},
			direct: {
				currentDirectMessageId: 'dm-1',
				entities: {
					'dm-1': { user_ids: ['u-dm'] }
				}
			}
		});

		let resolvePreReconnect!: (value: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolvePreReconnect = resolve;
				})
		);

		const preReconnectPromise = store.dispatch(fetchClanUserDecorations('clan-1'));
		for (let i = 0; i < 5; i += 1) {
			await Promise.resolve();
		}

		store.dispatch(decorationsActions.markAllStale());
		mockListUserDecorations
			.mockResolvedValueOnce({ decorations: [{ user_id: 'u-clan-pro', frame: 10 }] })
			.mockResolvedValueOnce({ decorations: [{ user_id: 'u-dm', frame: 12 }] });

		await store.dispatch(fetchClanUserDecorations('clan-1'));
		const shownIds = collectShownDecorationUserIds(store.getState() as never);
		expect(shownIds).toEqual(['u-dm']);
		store.dispatch(fetchUnknownUserDecorations(shownIds));
		await new Promise((r) => setTimeout(r, 0));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(3);
		expect(mockListUserDecorations).toHaveBeenNthCalledWith(2, { token: 't' }, [], 'clan-1');
		expect(mockListUserDecorations).toHaveBeenNthCalledWith(3, { token: 't' }, ['u-dm']);
		expect(selectUserDecorationFrame(store.getState(), 'u-clan-pro')).toBe(10);
		expect(selectUserDecorationFrame(store.getState(), 'u-dm')).toBe(12);

		resolvePreReconnect({ decorations: [{ user_id: 'u-clan-pro', frame: 2 }] });
		await preReconnectPromise;
		expect(selectUserDecorationFrame(store.getState(), 'u-clan-pro')).toBe(10);
	});

	it('clears clan freshness and retry pause on logout and ignores pre-logout clan answers', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(3_000_000);
		const store = createClanStore();

		let resolvePending!: (value: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolvePending = resolve;
				})
		);

		const pendingPromise = store.dispatch(fetchClanUserDecorations('clan-1'));
		await Promise.resolve();

		store.dispatch({ type: 'auth/setLogout' });
		resolvePending({ decorations: [{ user_id: 'u-stale', frame: 4 }] });
		await pendingPromise;
		expect(selectUserDecorationFrame(store.getState(), 'u-stale')).toBeUndefined();

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-fresh', frame: 9 }] });
		await store.dispatch(fetchClanUserDecorations('clan-1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(selectUserDecorationFrame(store.getState(), 'u-fresh')).toBe(9);

		store.dispatch({ type: 'auth/resetSession' });
		mockListUserDecorations.mockRejectedValueOnce({ code: 0, error: { code: 500 } });
		await store.dispatch(fetchClanUserDecorations('clan-2'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(3);

		await store.dispatch(fetchClanUserDecorations('clan-2'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(3);

		store.dispatch(decorationsActions.reset());
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-reset', frame: 15 }] });
		await store.dispatch(fetchClanUserDecorations('clan-2'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(4);
		expect(selectUserDecorationFrame(store.getState(), 'u-reset')).toBe(15);
		nowSpy.mockRestore();
	});

	it('skips by-id asks only when a user belongs to a clan whose clan-mode list was already fetched in this session', async () => {
		const member = (id: string, pro_plan?: boolean) => ({ id, user: { id, pro_plan } });
		const usersClan = {
			byClans: {
				c1: { entities: { entities: { me: member('me', false), a: member('a', false), fetchedMember: member('fetchedMember', false) } } },
				c2: {
					entities: {
						entities: {
							unfetchedMember: member('unfetchedMember', false),
							unfetchedMember2: member('unfetchedMember2', false)
						}
					}
				}
			}
		};
		const store = createClanStore({ account: { userProfile: { user: { id: 'me', pro_plan: false } } }, usersClan });
		mockListUserDecorations.mockResolvedValue({ decorations: [] });

		store.dispatch(fetchUnknownUserDecorations(['a', 'me', 'stranger', 'unfetchedMember']));
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['a', 'me', 'stranger', 'unfetchedMember']);
		mockListUserDecorations.mockClear();

		await store.dispatch(fetchClanUserDecorations('c1'));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, [], 'c1');
		mockListUserDecorations.mockClear();

		store.dispatch(fetchUnknownUserDecorations(['a', 'me', 'fetchedMember', 'unfetchedMember2', 'newStranger']));
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['unfetchedMember2', 'newStranger']);

		mockListUserDecorations.mockClear();
		store.dispatch(decorationsActions.markAllStale());
		store.dispatch(fetchUnknownUserDecorations(['fetchedMember']));
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['fetchedMember']);
	});

	it('takes the answer of a save for the whole own decoration, badges included', async () => {
		const store = createStore({
			...initialDecorationsState,
			frames: { me: 5 },
			messageClanBadge: { me: '7:8' },
			profileClanBadges: { me: ['7:8'] },
			fetchedAt: { me: 1 }
		});
		expect(selectUserDecorationClanBadgesLoaded(store.getState(), 'me')).toBe(false);
		mockUpdateUserDecoration.mockResolvedValueOnce({
			user_id: 'me',
			frame: 6,
			show_pro_badge: false,
			clan_badge: { clan_id: '7', badge_id: '9' },
			profile_clan_badges: []
		});
		await store.dispatch(updateUserDecoration({ frame: 6 }));
		expect(selectUserDecorationFrame(store.getState(), 'me')).toBe(6);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'me')).toBe('7:9');
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'me')).toEqual([]);
		expect(selectUserDecorationClanBadgesLoaded(store.getState(), 'me')).toBe(true);
	});

	it('waits for the own answer before the own badges may be edited, whatever the clan answers', async () => {
		const store = createClanStore({
			account: { userProfile: { user: { id: 'me' } } },
			decorations: {
				...initialDecorationsState,
				frames: { me: 0 },
				messageClanBadge: { me: '' },
				profileClanBadges: { me: [] },
				fetchedAt: { me: 1 }
			}
		});
		const loaded = () => selectUserDecorationClanBadgesLoaded(store.getState(), 'me');
		let answerOwn!: (value: unknown) => void;
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'me', frame: 1 }] });
		await store.dispatch(fetchClanUserDecorations('c-own'));
		expect(loaded()).toBe(false);

		mockListUserDecorations.mockRejectedValueOnce(new Error('offline'));
		store.dispatch(decorationsActions.markUnconfirmedUserStale('me'));
		await store.dispatch(fetchUserDecorations(['me']));
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'me', frame: 1 }] });
		await store.dispatch(fetchClanUserDecorations('c-own-2'));
		expect(loaded()).toBe(false);

		store.dispatch(decorationsActions.markAllStale());
		mockListUserDecorations.mockImplementationOnce(() => new Promise((resolve) => (answerOwn = resolve)));
		const own = store.dispatch(fetchUserDecorations(['me']));
		await Promise.resolve();
		await Promise.resolve();
		answerOwn({ decorations: [{ user_id: 'me', frame: 1, profile_clan_badges: [{ clan_id: '71', badge_id: '98' }] }] });
		await own;
		expect(loaded()).toBe(true);
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'me')).toEqual(['71:98']);
		store.dispatch(decorationsActions.markAllStale());
		expect(loaded()).toBe(false);
	});

	it('does not trust a copy of the last session for the own badges', async () => {
		const store = createStore({
			...initialDecorationsState,
			frames: { me: 5 },
			messageClanBadge: { me: '7:8' },
			profileClanBadges: { me: ['7:8'] },
			fetchedAt: { me: 1 }
		});
		store.dispatch(decorationsActions.markUnconfirmedUserStale('me'));
		expect(selectUserDecorationClanBadgesLoaded(store.getState(), 'me')).toBe(false);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'me')).toBe('7:8');

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'me', frame: 6, clan_badge: { clan_id: '7', badge_id: '9' } }] });
		await store.dispatch(fetchUserDecorations(['me']));
		expect(selectUserDecorationClanBadgesLoaded(store.getState(), 'me')).toBe(true);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'me')).toBe('7:9');
	});

	it('asks by id for somebody who joined during or after the clan request or left during or after it', async () => {
		const member = (id: string) => ({ id, user: { id } });
		const usersClan = (state = { byClans: { c1: { entities: { entities: { a: member('a') } } } } }, action: { type: string }) =>
			action.type === 'test/join' ? { byClans: { c1: { entities: { entities: { a: member('a'), joiner: member('joiner') } } } } } : state;
		const store = configureStore({ reducer: { [DECORATIONS_FEATURE_KEY]: decorationsReducer, usersClan } });
		mockListUserDecorations.mockImplementationOnce(async () => {
			store.dispatch({ type: 'test/join' });
			return { decorations: [] };
		});
		await store.dispatch(fetchClanUserDecorations('c1') as never);
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'joiner', frame: 2, pro_plan: true }] });
		store.dispatch(fetchUnknownUserDecorations(['a', 'joiner']) as never);
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['joiner']);
		expect(selectUserDecorationFrame(store.getState(), 'joiner')).toBe(2);

		mockListUserDecorations.mockClear();
		store.dispatch(fetchUnknownUserDecorations(['a']) as never);
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).not.toHaveBeenCalled();
		store.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'c1', userIds: ['a'] }));
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [] });
		store.dispatch(fetchUnknownUserDecorations(['a']) as never);
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['a']);

		const other = createClanStore({ usersClan: { byClans: { c2: { entities: { entities: { b: member('b'), leaver: member('leaver') } } } } } });
		mockListUserDecorations.mockImplementationOnce(async () => {
			other.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'c2', userIds: ['leaver'] }));
			return { decorations: [] };
		});
		await other.dispatch(fetchClanUserDecorations('c2'));
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [] });
		other.dispatch(fetchUnknownUserDecorations(['b', 'leaver']));
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['leaver']);
	});

	it('asks by id for Pro members missing from a clan that was fetched recently', async () => {
		type Member = { id: string; user: { id: string; pro_plan?: boolean } };
		const initialMembers: Record<string, Member> = { a: { id: 'a', user: { id: 'a', pro_plan: true } } };
		const usersClan = (
			state = { byClans: { c1: { entities: { entities: initialMembers } } } },
			action: { type: string; payload?: Record<string, Member> }
		) =>
			action.type === 'test/addMembers'
				? { byClans: { c1: { entities: { entities: { ...state.byClans.c1.entities.entities, ...action.payload } } } } }
				: state;
		const store = configureStore({ reducer: { [DECORATIONS_FEATURE_KEY]: decorationsReducer, usersClan } });
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'a', frame: 4 }] });
		await store.dispatch(fetchClanUserDecorations('c1') as never);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, [], 'c1');

		store.dispatch({
			type: 'test/addMembers',
			payload: { u: { id: 'u', user: { id: 'u', pro_plan: true } }, n: { id: 'n', user: { id: 'n', pro_plan: false } } }
		});
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u', frame: 7 }] });
		await store.dispatch(fetchClanUserDecorations('c1') as never);
		await new Promise((r) => setTimeout(r, 0));

		expect(mockListUserDecorations).toHaveBeenCalledTimes(2);
		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['u']);
		expect(selectUserDecorationFrame(store.getState(), 'u')).toBe(7);
		expect(selectUserDecorationFrame(store.getState(), 'n')).toBeUndefined();
	});

	it('keeps a realtime change made while two clan requests are in flight', async () => {
		const store = createStore();
		const resolvers: Array<(value: unknown) => void> = [];
		mockListUserDecorations.mockImplementation(
			() =>
				new Promise((resolve) => {
					resolvers.push(resolve);
				})
		);
		const first = store.dispatch(fetchClanUserDecorations('c1') as never);
		const second = store.dispatch(fetchClanUserDecorations('c2') as never);
		for (let i = 0; i < 5; i += 1) {
			await Promise.resolve();
		}
		expect(resolvers).toHaveLength(2);

		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u', frame: 14 }));
		resolvers[0]({ decorations: [{ user_id: 'u', frame: 3 }] });
		resolvers[1]({ decorations: [{ user_id: 'u', frame: 3 }] });
		await first;
		await second;

		expect(selectUserDecorationFrame(store.getState(), 'u')).toBe(14);
		mockListUserDecorations.mockReset();
	});

	it('uses the roster passed by the caller for a recently fetched clan', async () => {
		const store = configureStore({
			reducer: {
				[DECORATIONS_FEATURE_KEY]: decorationsReducer,
				usersClan: (state = { byClans: { c9: { entities: { entities: { a: { id: 'a', user: { id: 'a', pro_plan: true } } } } } } }) => state
			}
		});
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'a', frame: 4 }] });
		await store.dispatch(fetchClanUserDecorations('c9') as never);

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u', frame: 6 }] });
		await store.dispatch(
			fetchClanUserDecorations({
				clanId: 'c9',
				members: [
					{ id: 'a', user: { id: 'a', pro_plan: true } },
					{ id: 'u', user: { id: 'u', pro_plan: true } }
				]
			}) as never
		);
		await new Promise((r) => setTimeout(r, 0));

		expect(mockListUserDecorations).toHaveBeenLastCalledWith({ token: 't' }, ['u']);
		expect(selectUserDecorationFrame(store.getState(), 'u')).toBe(6);
	});

	it('stores pro from user_ids fetch, clears on reset/logout, and leaves unknown ids undefined', async () => {
		const store = createStore();
		expect(selectUserDecorationPro(store.getState(), 'u-pro')).toBeUndefined();

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{ user_id: 'u-pro', frame: 7, pro_plan: true },
				{ user_id: 'u-free', frame: 0, pro_plan: false }
			]
		});
		await store.dispatch(fetchUserDecorations(['u-pro', 'u-free', 'u-missing']));

		expect(selectUserDecorationPro(store.getState(), 'u-pro')).toBe(true);
		expect(selectUserDecorationPro(store.getState(), 'u-free')).toBe(false);
		expect(selectUserDecorationPro(store.getState(), 'u-missing')).toBe(false);

		store.dispatch({ type: 'auth/setLogout' });
		expect(selectUserDecorationPro(store.getState(), 'u-pro')).toBeUndefined();
		expect(store.getState()[DECORATIONS_FEATURE_KEY].pro).toEqual({});

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-pro-2', frame: 2, pro_plan: true }]
		});
		await store.dispatch(fetchUserDecorations(['u-pro-2']));
		expect(selectUserDecorationPro(store.getState(), 'u-pro-2')).toBe(true);

		store.dispatch(decorationsActions.reset());
		expect(store.getState()[DECORATIONS_FEATURE_KEY].pro).toEqual({});

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-pro-3', frame: 4, pro_plan: true }]
		});
		await store.dispatch(fetchUserDecorations(['u-pro-3']));
		store.dispatch({ type: 'auth/resetSession' });
		expect(store.getState()[DECORATIONS_FEATURE_KEY].pro).toEqual({});
	});

	it('stores pro from clan fetch and sets pro to false for absentZeroIds while keeping absent non-Pro unknown', async () => {
		const store = createClanStore({
			decorations: {
				frames: { 'u-existing': 3 },
				pro: { 'u-existing': true },
				showProBadge: { 'u-existing': false },
				messageClanBadge: {},
				profileClanBadges: {},
				fetchedAt: {},
				stale: {},
				generation: 0
			},
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-pro-zero': { id: 'u-pro-zero', user: { id: 'u-pro-zero', pro_plan: true } },
								'u-existing': { id: 'u-existing', user: { id: 'u-existing', pro_plan: false } },
								'u-absent-free': { id: 'u-absent-free', user: { id: 'u-absent-free', pro_plan: false } }
							}
						}
					}
				}
			}
		});

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-pro-zero', frame: 0, pro_plan: true }]
		});
		await store.dispatch(fetchClanUserDecorations('clan-1'));

		expect(selectUserDecorationPro(store.getState(), 'u-pro-zero')).toBe(true);
		expect(selectUserDecorationFrame(store.getState(), 'u-pro-zero')).toBe(0);
		expect(selectUserDecorationPro(store.getState(), 'u-existing')).toBe(false);
		expect(selectUserDecorationFrame(store.getState(), 'u-existing')).toBe(0);
		expect(selectUserDecorationPro(store.getState(), 'u-absent-free')).toBeUndefined();
	});

	it('updates state on receiveDecorationUpdated when pro_plan flips with the same frame', () => {
		const s1 = decorationsReducer(undefined, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5, pro_plan: false }));
		expect(s1.frames['u-1']).toBe(5);
		expect(s1.pro['u-1']).toBe(false);

		const duplicate = decorationsReducer(s1, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5, pro_plan: false }));
		expect(duplicate).toBe(s1);

		const unlocked = decorationsReducer(s1, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5, pro_plan: true }));
		expect(unlocked).not.toBe(s1);
		expect(unlocked.frames['u-1']).toBe(5);
		expect(unlocked.pro['u-1']).toBe(true);

		const expired = decorationsReducer(unlocked, decorationsActions.receiveDecorationUpdated({ userId: 'u-1', frame: 5, pro_plan: false }));
		expect(expired).not.toBe(unlocked);
		expect(expired.frames['u-1']).toBe(5);
		expect(expired.pro['u-1']).toBe(false);
	});

	it('stamps fetch time on fetched and realtime entries and clears it on reset and logout', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(5_000_000);
		const store = createStore();
		mockListUserDecorations.mockResolvedValueOnce({ decorations: [{ user_id: 'u-1', frame: 4, pro_plan: true }] });
		await store.dispatch(fetchUserDecorations(['u-1', 'u-2']));
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt).toEqual({ 'u-1': 5_000_000, 'u-2': 5_000_000 });

		nowSpy.mockReturnValue(6_000_000);
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-3', frame: 2, pro_plan: false }));
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt['u-3']).toBe(6_000_000);

		store.dispatch({ type: 'auth/setLogout' });
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt).toEqual({});
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-3', frame: 2, pro_plan: false }));
		store.dispatch(decorationsActions.reset());
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt).toEqual({});
		nowSpy.mockRestore();
	});

	it('keeps only complete entries fetched within seven days, newest first up to the cap', () => {
		const now = 100 * DECORATIONS_PERSIST_TTL_MS;
		const picked = pickPersistableDecorations(
			{
				frames: { fresh: 3, old: 1, future: 2, noPro: 5, noBadge: 6, noClanBadge: 7 },
				pro: { fresh: true, old: false, future: false, noBadge: true, noClanBadge: false },
				showProBadge: { fresh: false, old: true, future: true, noClanBadge: false },
				messageClanBadge: { fresh: 'c-1:b-1', old: 'c-2:b-1', future: 'c-3:b-1' },
				profileClanBadges: { fresh: ['c-1:b-1', 'c-2:b-2'], old: [], future: [] },
				fetchedAt: {
					fresh: now - DECORATIONS_PERSIST_TTL_MS + 1,
					old: now - DECORATIONS_PERSIST_TTL_MS,
					future: now + 1,
					noPro: now,
					noBadge: now,
					noClanBadge: now,
					orphan: now
				}
			},
			now
		);
		expect(picked).toEqual({
			frames: { fresh: 3 },
			pro: { fresh: true },
			showProBadge: { fresh: false },
			messageClanBadge: { fresh: 'c-1:b-1' },
			profileClanBadges: { fresh: ['c-1:b-1', 'c-2:b-2'] },
			fetchedAt: { fresh: now - DECORATIONS_PERSIST_TTL_MS + 1 }
		});

		const frames: Record<string, number> = {};
		const pro: Record<string, boolean> = {};
		const showProBadge: Record<string, boolean> = {};
		const messageClanBadge: Record<string, string> = {};
		const profileClanBadges: Record<string, string[]> = {};
		const fetchedAt: Record<string, number> = {};
		for (let i = 0; i < DECORATIONS_PERSIST_MAX_ENTRIES + 2; i += 1) {
			frames[`u-${i}`] = 1;
			pro[`u-${i}`] = false;
			showProBadge[`u-${i}`] = true;
			messageClanBadge[`u-${i}`] = 'c-1:b-1';
			profileClanBadges[`u-${i}`] = ['c-1:b-1'];
			fetchedAt[`u-${i}`] = now - DECORATIONS_PERSIST_MAX_ENTRIES - 2 + i;
		}
		const capped = pickPersistableDecorations({ frames, pro, showProBadge, messageClanBadge, profileClanBadges, fetchedAt }, now);
		expect(Object.keys(capped.frames)).toHaveLength(DECORATIONS_PERSIST_MAX_ENTRIES);
		expect(capped.frames['u-0']).toBeUndefined();
		expect(capped.frames['u-1']).toBeUndefined();
		expect(capped.frames[`u-${DECORATIONS_PERSIST_MAX_ENTRIES + 1}`]).toBe(1);
		expect(capped.showProBadge[`u-${DECORATIONS_PERSIST_MAX_ENTRIES + 1}`]).toBe(false);
		expect(capped.messageClanBadge[`u-${DECORATIONS_PERSIST_MAX_ENTRIES + 1}`]).toBe('c-1:b-1');
	});

	it('writes only persistable entries and rehydrates them under what is already in memory, dropping old v1 persisted state', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(50 * DECORATIONS_PERSIST_TTL_MS);
		const now = Date.now();
		const state = {
			...initialDecorationsState,
			frames: { kept: 2, expired: 4 },
			pro: { kept: true, expired: false },
			showProBadge: { kept: false, expired: true },
			messageClanBadge: { kept: 'c-1:b-1', expired: 'c-2:b-1' },
			profileClanBadges: { kept: ['c-1:b-1'], expired: ['c-2:b-1'] },
			fetchedAt: { kept: now - 1, expired: now - DECORATIONS_PERSIST_TTL_MS },
			stale: { kept: true as const }
		};
		expect(decorationsPersistTransform.in(state.frames, 'frames', state)).toEqual({ kept: 2 });
		expect(decorationsPersistTransform.in(state.pro, 'pro', state)).toEqual({ kept: true });
		expect(decorationsPersistTransform.in(state.showProBadge, 'showProBadge', state)).toEqual({ kept: false });
		expect(decorationsPersistTransform.in(state.messageClanBadge, 'messageClanBadge', state)).toEqual({ kept: 'c-1:b-1' });
		expect(decorationsPersistTransform.in(state.profileClanBadges, 'profileClanBadges', state)).toEqual({ kept: ['c-1:b-1'] });
		expect(decorationsPersistTransform.in(state.fetchedAt, 'fetchedAt', state)).toEqual({ kept: now - 1 });

		const reduced = {
			...initialDecorationsState,
			frames: { live: 9, savedOnly: 6, noPro: 4 },
			pro: { live: false },
			showProBadge: { live: true },
			messageClanBadge: { live: 'c-live:b-live' },
			profileClanBadges: { live: ['c-live:b-live'] },
			fetchedAt: { live: now, savedOnly: now, noPro: now }
		};
		const rehydrated = reconcileRehydratedDecorations(
			{
				frames: { kept: 2, live: 1, expired: 4, savedOnly: 1, legacyOld: 5 },
				pro: { kept: true, live: true, expired: false, savedOnly: true, legacyOld: true },
				showProBadge: { kept: false, live: false, expired: true, savedOnly: false, legacyOld: true },
				badgeClanId: { legacyOld: 'c-old' },
				profileBadgeClanIds: { legacyOld: ['c-old'] },
				messageClanBadge: { kept: 'c-1:b-1', live: 'c-old:b-1', expired: 'c-2:b-1', savedOnly: 'c-3:b-1' },
				profileClanBadges: { kept: ['c-1:b-1'], live: ['c-old:b-1'], expired: ['c-2:b-1'], savedOnly: ['c-3:b-1'] },
				fetchedAt: {
					kept: now - 1,
					live: now - 5,
					expired: now - DECORATIONS_PERSIST_TTL_MS,
					savedOnly: now - DECORATIONS_PERSIST_TTL_MS,
					legacyOld: now - 1
				}
			} as unknown as Parameters<typeof reconcileRehydratedDecorations>[0],
			initialDecorationsState,
			reduced
		);
		expect(rehydrated.frames).toEqual({ kept: 2, live: 9, savedOnly: 6, noPro: 4 });
		expect(rehydrated.pro).toEqual({ kept: true, live: false });
		expect(rehydrated.showProBadge).toEqual({ kept: false, live: true });
		expect(rehydrated.messageClanBadge).toEqual({ kept: 'c-1:b-1', live: 'c-live:b-live' });
		expect(rehydrated.profileClanBadges).toEqual({ kept: ['c-1:b-1'], live: ['c-live:b-live'] });
		expect(rehydrated.fetchedAt).toEqual({ kept: now - 1, live: now, savedOnly: now, noPro: now });
		expect(rehydrated.stale).toEqual({});

		const rehydratedStore = createStore(rehydrated);
		await rehydratedStore.dispatch(fetchUserDecorations(['kept', 'live']));
		expect(mockListUserDecorations).not.toHaveBeenCalled();

		mockListUserDecorations.mockResolvedValueOnce({ decorations: [] });
		await rehydratedStore.dispatch(fetchUserDecorations(['legacyOld']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenCalledWith({ token: 't' }, ['legacyOld']);
		nowSpy.mockRestore();
	});

	it('stores show_pro_badge from user fetch, clan fetch, realtime events, updateUserDecoration, and clears on logout/reset', async () => {
		const store = createStore();
		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{ user_id: 'u-hidden', frame: 5, pro_plan: true, show_pro_badge: false },
				{ user_id: 'u-shown', frame: 2, pro_plan: true, show_pro_badge: true },
				{ user_id: 'u-legacy', frame: 3, pro_plan: true }
			]
		});
		await store.dispatch(fetchUserDecorations(['u-hidden', 'u-shown', 'u-legacy', 'u-absent']));

		expect(selectUserDecorationShowProBadge(store.getState(), 'u-hidden')).toBe(false);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-shown')).toBe(true);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-legacy')).toBe(false);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-absent')).toBe(false);

		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-shown', frame: 2, pro_plan: true, show_pro_badge: false }));
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-shown')).toBe(false);

		const beforeLegacyEvent = store.getState()[DECORATIONS_FEATURE_KEY];
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-shown', frame: 2, pro_plan: true }));
		expect(store.getState()[DECORATIONS_FEATURE_KEY]).toBe(beforeLegacyEvent);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-shown')).toBe(false);

		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 7, pro_plan: true, show_pro_badge: true });
		const okAction = await store.dispatch(updateUserDecoration({ frame: 7, nameBadge: NAME_BADGE_PRO }));
		expect(updateUserDecoration.fulfilled.match(okAction)).toBe(true);
		expect(mockUpdateUserDecoration).toHaveBeenLastCalledWith({ token: 't' }, 7, true, undefined, undefined);
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(7);
		expect(selectUserDecorationShowProBadge(store.getState(), 'self-1')).toBe(true);

		store.dispatch({ type: 'auth/setLogout' });
		expect(store.getState()[DECORATIONS_FEATURE_KEY].showProBadge).toEqual({});
	});

	it('rejects as unsupported (404) when the server did not save the requested badge, and keeps what it did save', async () => {
		const store = createStore();
		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 9, pro_plan: true });
		const pro = await store.dispatch(updateUserDecoration({ frame: 9, nameBadge: NAME_BADGE_PRO }));
		expect(updateUserDecoration.rejected.match(pro)).toBe(true);
		expect(classifyDecorationSaveError(pro.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(9);
		expect(selectUserDecorationShowProBadge(store.getState(), 'self-1')).toBe(false);

		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 10, pro_plan: true, show_pro_badge: true });
		const clan = await store.dispatch(updateUserDecoration({ frame: 10, nameBadge: 'c-1:b-1' }));
		expect(classifyDecorationSaveError(clan.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(10);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'self-1')).toBeUndefined();
	});

	it('formats and parses clan badge refs and rejects invalid or zero values', () => {
		expect(formatClanBadgeRef({ clan_id: 'c-1', badge_id: 'b-2' })).toBe('c-1:b-2');
		expect(formatClanBadgeRef({ clanId: 'c-1', badgeId: 'b-2' })).toBe('c-1:b-2');
		expect(formatClanBadgeRef({ clan_id: '0', badge_id: 'b-2' })).toBe('');
		expect(formatClanBadgeRef({ clan_id: 'c-1', badge_id: '0' })).toBe('');
		expect(formatClanBadgeRef({ clan_id: 'c:1', badge_id: 'b-2' })).toBe('');
		expect(formatClanBadgeRef(undefined)).toBe('');

		expect(parseClanBadgeRef('c-1:b-2')).toEqual({ clanId: 'c-1', badgeId: 'b-2' });
		expect(parseClanBadgeRef('')).toBeNull();
		expect(parseClanBadgeRef('0:b-2')).toBeNull();
		expect(parseClanBadgeRef('c-1:0')).toBeNull();
		expect(parseClanBadgeRef('c-1')).toBeNull();
		expect(parseClanBadgeRef('c-1:b-2:extra')).toBeNull();
	});

	it('stores messageClanBadge and profileClanBadges from user fetch without asking for any clan badge set', async () => {
		const store = createStore();
		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{
					user_id: 'u-none',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: '0', badge_id: '0' },
					profile_clan_badges: [
						{ clan_id: 'c-prof-only', badge_id: 'b-1' },
						{ clan_id: 'c-prof-only', badge_id: 'b-2' }
					]
				}
			]
		});
		await store.dispatch(fetchUserDecorations(['u-none', 'u-absent']));

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-none')).toBeUndefined();
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-absent')).toBeUndefined();
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-none')).toEqual(['c-prof-only:b-1', 'c-prof-only:b-2']);
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-absent')).toEqual([]);
		expect(mockListClanBadges).not.toHaveBeenCalled();

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{
					user_id: 'u-1',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: 'c-msg', badge_id: 'b-msg' },
					profile_clan_badges: [
						{ clan_id: 'c-msg', badge_id: 'b-msg' },
						{ clan_id: 'c-prof-2', badge_id: 'b-9' }
					]
				},
				{
					user_id: 'u-2',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: 'c-msg', badge_id: 'b-other' },
					profile_clan_badges: []
				}
			]
		});
		await store.dispatch(fetchUserDecorations(['u-1', 'u-2']));
		await new Promise((r) => setTimeout(r, 0));

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-1')).toBe('c-msg:b-msg');
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-2')).toBe('c-msg:b-other');
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-1')).toEqual(['c-msg:b-msg', 'c-prof-2:b-9']);
		expect(mockListClanBadges).not.toHaveBeenCalled();
	});

	it('stores messageClanBadge and profileClanBadges from clan fetch, clears absent members, and asks for no clan badge set', async () => {
		const store = createClanStore({
			decorations: {
				frames: { 'u-absent': 2 },
				pro: { 'u-absent': false },
				showProBadge: { 'u-absent': false },
				messageClanBadge: { 'u-absent': 'c-old:b-1' },
				profileClanBadges: { 'u-absent': ['c-old:b-1'] },
				fetchedAt: {},
				stale: {},
				generation: 0
			},
			usersClan: {
				byClans: {
					'clan-1': {
						entities: {
							entities: {
								'u-worn': { id: 'u-worn', user: { id: 'u-worn', pro_plan: false } },
								'u-worn-2': { id: 'u-worn-2', user: { id: 'u-worn-2', pro_plan: false } },
								'u-absent': { id: 'u-absent', user: { id: 'u-absent', pro_plan: false } }
							}
						}
					}
				}
			}
		});

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [
				{
					user_id: 'u-worn',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: 'c-clan', badge_id: 'b-1' },
					profile_clan_badges: [
						{ clan_id: 'c-p1', badge_id: 'b-1' },
						{ clan_id: 'c-p2', badge_id: 'b-2' }
					]
				},
				{
					user_id: 'u-worn-2',
					frame: 0,
					pro_plan: false,
					clan_badge: { clan_id: 'c-clan', badge_id: 'b-2' },
					profile_clan_badges: []
				}
			]
		});
		await store.dispatch(fetchClanUserDecorations('clan-1'));

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-worn')).toBe('c-clan:b-1');
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-worn')).toEqual(['c-p1:b-1', 'c-p2:b-2']);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-absent')).toBeUndefined();
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-absent')).toEqual([]);
		await new Promise((r) => setTimeout(r, 0));
		expect(mockListClanBadges).not.toHaveBeenCalled();
	});

	it('clears messageClanBadge when profile_clan_badges is an array and clan_badge is undefined, and keeps legacy events unchanged', () => {
		const s1 = decorationsReducer(
			undefined,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false,
				clan_badge: { clan_id: 'c-1', badge_id: 'b-1' },
				profile_clan_badges: [
					{ clan_id: 'c-1', badge_id: 'b-1' },
					{ clan_id: 'c-2', badge_id: 'b-2' }
				]
			})
		);
		expect(s1.messageClanBadge['u-1']).toBe('c-1:b-1');
		expect(s1.profileClanBadges['u-1']).toEqual(['c-1:b-1', 'c-2:b-2']);

		const dup = decorationsReducer(
			s1,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false,
				clan_badge: { clan_id: 'c-1', badge_id: 'b-1' },
				profile_clan_badges: [
					{ clan_id: 'c-1', badge_id: 'b-1' },
					{ clan_id: 'c-2', badge_id: 'b-2' }
				]
			})
		);
		expect(dup).toBe(s1);

		const legacyEvent = decorationsReducer(
			s1,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false
			})
		);
		expect(legacyEvent).toBe(s1);

		const unsetMessageBadge = decorationsReducer(
			s1,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false,
				clan_badge: undefined,
				profile_clan_badges: [{ clan_id: 'c-2', badge_id: 'b-2' }]
			})
		);
		expect(unsetMessageBadge.messageClanBadge['u-1']).toBe('');
		expect(unsetMessageBadge.profileClanBadges['u-1']).toEqual(['c-2:b-2']);

		const clearedAll = decorationsReducer(
			s1,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-1',
				frame: 0,
				pro_plan: false,
				profile_clan_badges: []
			})
		);
		expect(clearedAll.messageClanBadge['u-1']).toBe('');
		expect(clearedAll.profileClanBadges['u-1']).toEqual([]);

		const legacyState = {
			frames: { 'u-legacy': 1 },
			pro: { 'u-legacy': true },
			showProBadge: { 'u-legacy': false },
			fetchedAt: {},
			stale: {},
			generation: 0
		} as unknown as ReturnType<typeof decorationsReducer>;
		const afterLegacyStateEvent = decorationsReducer(
			legacyState,
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-legacy',
				frame: 1,
				pro_plan: true,
				clan_badge: { clan_id: 'c-9', badge_id: 'b-9' },
				profile_clan_badges: [{ clan_id: 'c-9', badge_id: 'b-9' }]
			})
		);
		expect(afterLegacyStateEvent.messageClanBadge['u-legacy']).toBe('c-9:b-9');
		expect(afterLegacyStateEvent.profileClanBadges['u-legacy']).toEqual(['c-9:b-9']);

		const afterLogout = decorationsReducer(afterLegacyStateEvent, { type: 'auth/setLogout' });
		expect(afterLogout.messageClanBadge).toEqual({});
		expect(afterLogout.profileClanBadges).toEqual({});
	});

	it('re-asks old persisted state without new badge fields', async () => {
		const now = 10_000_000;
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);

		const oldPersistedPicked = pickPersistableDecorations(
			{
				frames: { 'u-old': 2 },
				pro: { 'u-old': true },
				showProBadge: { 'u-old': true },
				fetchedAt: { 'u-old': now }
			},
			now
		);
		expect(oldPersistedPicked.frames).toEqual({});

		const rehydratedOldStore = createStore(reconcileRehydratedDecorations(oldPersistedPicked, initialDecorationsState, initialDecorationsState));
		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-old', frame: 2, pro_plan: true, show_pro_badge: true }]
		});
		await rehydratedOldStore.dispatch(fetchUserDecorations(['u-old']));
		expect(mockListUserDecorations).toHaveBeenCalledTimes(1);
		expect(mockListUserDecorations).toHaveBeenCalledWith({ token: 't' }, ['u-old']);
		mockListUserDecorations.mockReset();
		nowSpy.mockRestore();
	});

	it('drops every ref whose clan matches from messageClanBadge and profileClanBadges without touching other fields or non-removed users', async () => {
		const store = createStore({
			...initialDecorationsState,
			frames: { 'u-1': 7, 'u-2': 3, 'u-3': 5 },
			pro: { 'u-1': true, 'u-2': false, 'u-3': true },
			showProBadge: { 'u-1': true, 'u-2': false, 'u-3': false },
			messageClanBadge: { 'u-1': 'clan-x:b-1', 'u-2': 'clan-y:b-1', 'u-3': 'clan-x:b-2' },
			profileClanBadges: {
				'u-1': ['clan-x:b-1', 'clan-y:b-1', 'clan-x:b-2'],
				'u-2': ['clan-x:b-1', 'clan-x:b-3'],
				'u-3': ['clan-x:b-1']
			},
			fetchedAt: { 'u-1': 1000, 'u-2': 2000, 'u-3': 3000 },
			stale: { 'u-1': true }
		});

		let resolveInFlight!: (val: unknown) => void;
		mockListUserDecorations.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveInFlight = resolve;
				})
		);
		const inFlight = store.dispatch(fetchUserDecorations(['u-1']));
		await new Promise((r) => setTimeout(r, 0));

		store.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'clan-x', userIds: ['u-1', 'u-2'] }));

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-1')).toBeUndefined();
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-1')).toEqual(['clan-y:b-1']);
		expect(selectUserDecorationFrame(store.getState(), 'u-1')).toBe(7);
		expect(selectUserDecorationPro(store.getState(), 'u-1')).toBe(true);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-1')).toBe(false);
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt['u-1']).toBe(1000);

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-2')).toBe('clan-y:b-1');
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-2')).toEqual([]);
		expect(selectUserDecorationFrame(store.getState(), 'u-2')).toBe(3);
		expect(selectUserDecorationPro(store.getState(), 'u-2')).toBe(false);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-2')).toBe(false);
		expect(store.getState()[DECORATIONS_FEATURE_KEY].fetchedAt['u-2']).toBe(2000);

		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-3')).toBe('clan-x:b-2');
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-3')).toEqual(['clan-x:b-1']);

		resolveInFlight({
			decorations: [
				{
					user_id: 'u-1',
					frame: 7,
					pro_plan: true,
					show_pro_badge: true,
					clan_badge: { clan_id: 'clan-x', badge_id: 'b-1' },
					profile_clan_badges: [
						{ clan_id: 'clan-x', badge_id: 'b-1' },
						{ clan_id: 'clan-y', badge_id: 'b-1' }
					]
				}
			]
		});
		await inFlight;
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-1')).toBeUndefined();
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'u-1')).toEqual(['clan-y:b-1']);
	});

	it('saves the frame, the badge next to the name and the profile badges in one request and sends only what is given', async () => {
		const store = createStore();
		const ref = (value: string) => ({ clan_id: value.split(':')[0], badge_id: value.split(':')[1] });
		const none = undefined;
		for (const { arg, sent, saved } of [
			{
				arg: { frame: 12, nameBadge: 'c-2:b-2', profileClanBadges: ['c-2:b-2', 'c-1:b-1'] },
				sent: [12, none, ref('c-2:b-2'), [ref('c-2:b-2'), ref('c-1:b-1')]],
				saved: { show_pro_badge: false, clan_badge: ref('c-2:b-2'), profile_clan_badges: [ref('c-2:b-2'), ref('c-1:b-1')] }
			},
			{
				arg: { frame: 12, nameBadge: NAME_BADGE_PRO },
				sent: [12, true, none, none],
				saved: { show_pro_badge: true, profile_clan_badges: [ref('c-2:b-2')] }
			},
			{ arg: { frame: 12, nameBadge: '' }, sent: [12, false, null, none], saved: { show_pro_badge: false, profile_clan_badges: [] } },
			{ arg: { frame: 3, profileClanBadges: [] }, sent: [3, none, none, []], saved: { show_pro_badge: false, profile_clan_badges: [] } },
			{ arg: { frame: 4 }, sent: [4, none, none, none], saved: { show_pro_badge: false, profile_clan_badges: [] } }
		]) {
			mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: arg.frame, pro_plan: true, ...saved });
			const action = await store.dispatch(updateUserDecoration(arg));
			expect(updateUserDecoration.fulfilled.match(action)).toBe(true);
			expect(mockUpdateUserDecoration).toHaveBeenLastCalledWith({ token: 't' }, ...sent);
			const state = store.getState();
			expect(selectUserDecorationFrame(state, 'self-1')).toBe(arg.frame);
			expect(selectUserDecorationShowProBadge(state, 'self-1')).toBe(saved.show_pro_badge);
			expect(selectUserDecorationMessageClanBadge(state, 'self-1')).toBe(saved.clan_badge ? 'c-2:b-2' : undefined);
			expect(selectUserDecorationProfileClanBadges(state, 'self-1')).toHaveLength(saved.profile_clan_badges.length);
		}

		mockUpdateUserDecoration.mockRejectedValueOnce({ status: 429, json: async () => ({ code: 8 }) });
		const rateErr = await store.dispatch(updateUserDecoration({ frame: 4, nameBadge: 'c-1:b-1' }));
		expect(classifyDecorationSaveError(rateErr.payload)).toBe('rateLimited');
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'self-1')).toBeUndefined();
	});

	it('rejects as unsupported (404) when an older server ignores profile_clan_badges, while keeping saved fields', async () => {
		const store = createStore();
		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 11, pro_plan: true });
		const profileOnly = await store.dispatch(updateUserDecoration({ frame: 11, profileClanBadges: ['c-1:b-1'] }));
		expect(updateUserDecoration.rejected.match(profileOnly)).toBe(true);
		expect(classifyDecorationSaveError(profileOnly.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(11);
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'self-1')).toEqual([]);

		mockUpdateUserDecoration.mockResolvedValueOnce({ user_id: 'self-1', frame: 12, pro_plan: true, show_pro_badge: true });
		const proAndProfile = await store.dispatch(
			updateUserDecoration({ frame: 12, nameBadge: NAME_BADGE_PRO, profileClanBadges: ['c-1:b-1'] })
		);
		expect(updateUserDecoration.rejected.match(proAndProfile)).toBe(true);
		expect(classifyDecorationSaveError(proAndProfile.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(12);
		expect(selectUserDecorationShowProBadge(store.getState(), 'self-1')).toBe(true);
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'self-1')).toEqual([]);

		mockUpdateUserDecoration.mockResolvedValueOnce({
			user_id: 'self-1',
			frame: 13,
			pro_plan: true,
			profile_clan_badges: [{ clan_id: 'c-1', badge_id: 'b-1' }]
		});
		const clearProfile = await store.dispatch(updateUserDecoration({ frame: 13, profileClanBadges: [] }));
		expect(updateUserDecoration.rejected.match(clearProfile)).toBe(true);
		expect(classifyDecorationSaveError(clearProfile.payload)).toBe('unsupported');
		expect(selectUserDecorationFrame(store.getState(), 'self-1')).toBe(13);
		expect(selectUserDecorationProfileClanBadges(store.getState(), 'self-1')).toEqual(['c-1:b-1']);
	});

	it('keeps a clan badge exclusive over showProBadge across persist, load, events, and clan removal', async () => {
		const now = 50 * DECORATIONS_PERSIST_TTL_MS;
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(now);

		const mixedState = {
			...initialDecorationsState,
			frames: { 'u-both': 4 },
			pro: { 'u-both': true },
			showProBadge: { 'u-both': true },
			messageClanBadge: { 'u-both': 'c-1:b-1' },
			profileClanBadges: { 'u-both': ['c-1:b-1'] },
			fetchedAt: { 'u-both': now - 1 }
		};
		const picked = pickPersistableDecorations(mixedState, now);
		expect(picked.showProBadge['u-both']).toBe(false);
		expect(picked.messageClanBadge['u-both']).toBe('c-1:b-1');

		const rehydrated = reconcileRehydratedDecorations(picked, initialDecorationsState, initialDecorationsState);
		expect(rehydrated.showProBadge['u-both']).toBe(false);

		const rawMixedRoot = { [DECORATIONS_FEATURE_KEY]: mixedState };
		expect(selectUserDecorationShowProBadge(rawMixedRoot, 'u-both')).toBe(false);

		const rehydratedStore = createStore(rehydrated);
		expect(selectUserDecorationMessageClanBadge(rehydratedStore.getState(), 'u-both')).toBe('c-1:b-1');
		rehydratedStore.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'c-1', userIds: ['u-both'] }));
		expect(selectUserDecorationMessageClanBadge(rehydratedStore.getState(), 'u-both')).toBeUndefined();
		expect(selectUserDecorationShowProBadge(rehydratedStore.getState(), 'u-both')).toBe(false);

		const proUserStore = createStore({
			...initialDecorationsState,
			frames: { 'u-pro': 2 },
			pro: { 'u-pro': true },
			showProBadge: { 'u-pro': true },
			messageClanBadge: { 'u-pro': '' },
			profileClanBadges: { 'u-pro': ['c-1:b-1'] },
			fetchedAt: { 'u-pro': now }
		});
		proUserStore.dispatch(decorationsActions.removeClanBadgesForUsers({ clanId: 'c-1', userIds: ['u-pro'] }));
		expect(selectUserDecorationShowProBadge(proUserStore.getState(), 'u-pro')).toBe(true);
		expect(selectUserDecorationProfileClanBadges(proUserStore.getState(), 'u-pro')).toEqual([]);

		const store = createClanStore({
			usersClan: {
				byClans: {
					'c-1': { entities: { entities: { 'u-c': { id: 'u-c', user: { id: 'u-c', pro_plan: true } } } } }
				}
			}
		});
		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-f', frame: 1, pro_plan: true, show_pro_badge: true, clan_badge: { clan_id: 'c-1', badge_id: 'b-1' } }]
		});
		await store.dispatch(fetchUserDecorations(['u-f']));
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-f')).toBe(false);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-f')).toBe('c-1:b-1');

		mockListUserDecorations.mockResolvedValueOnce({
			decorations: [{ user_id: 'u-c', frame: 1, pro_plan: true, show_pro_badge: true, clan_badge: { clan_id: 'c-1', badge_id: 'b-1' } }]
		});
		await store.dispatch(fetchClanUserDecorations('c-1'));
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-c')).toBe(false);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-c')).toBe('c-1:b-1');

		store.dispatch(
			decorationsActions.receiveDecorationUpdated({
				userId: 'u-e',
				frame: 2,
				pro_plan: true,
				show_pro_badge: true,
				clan_badge: { clan_id: 'c-1', badge_id: 'b-1' }
			})
		);
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-e')).toBe(false);
		store.dispatch(decorationsActions.receiveDecorationUpdated({ userId: 'u-e', frame: 3, pro_plan: true, show_pro_badge: true }));
		expect(selectUserDecorationShowProBadge(store.getState(), 'u-e')).toBe(false);
		expect(selectUserDecorationMessageClanBadge(store.getState(), 'u-e')).toBe('c-1:b-1');

		mockUpdateUserDecoration.mockResolvedValueOnce({
			user_id: 'self-1',
			frame: 5,
			pro_plan: true,
			show_pro_badge: true,
			clan_badge: { clan_id: 'c-1', badge_id: 'b-1' }
		});
		await store.dispatch(updateUserDecoration({ frame: 5, nameBadge: 'c-1:b-1' }));
		expect(selectUserDecorationShowProBadge(store.getState(), 'self-1')).toBe(false);

		nowSpy.mockRestore();
	});
});
