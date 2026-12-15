import { captureSentryError } from '@mezon/logger';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx } from '../helpers';

export const CLAN_BADGES_FEATURE_KEY = 'clanBadges';
export const CLAN_BADGES_CHUNK_SIZE = 100;
export const CLAN_BADGES_RETRY_PAUSE_MS = 10_000;
export const CLAN_BADGES_MAX_ATTEMPTS = 3;
export const CLAN_BADGES_TTL_MS = 30 * 60 * 1000;

export interface ClanBadge {
	id: string;
	clanId: string;
	name: string;
	icon: number;
	color: number;
}

export interface ClanBadgeRef {
	clanId: string;
	badgeId: string;
}

export interface ClanBadgesState {
	byClan: Record<string, ClanBadge[] | null>;
	fetchedAt: Record<string, number>;
	failed: Record<string, number>;
	invalidated: Record<string, number>;
	generation: number;
}

export const initialClanBadgesState: ClanBadgesState = {
	byClan: {},
	fetchedAt: {},
	failed: {},
	invalidated: {},
	generation: 0
};

export type ClanBadgeSaveErrorReason = 'invalidName' | 'notPro' | 'notFound' | 'rateLimited' | 'forbidden' | 'failed';

type ClanBadgesRootState = {
	[CLAN_BADGES_FEATURE_KEY]?: ClanBadgesState;
	decorations?: {
		messageClanBadge?: Record<string, string>;
	};
};

const inFlightIds = new Map<string, number>();
const failedUntilById = new Map<string, number>();
let fetchSeq = 0;
let mutationSeq = 0;
const clanMutationSeq = new Map<string, number>();

const recordClanMutation = (clanId: string) => {
	mutationSeq += 1;
	clanMutationSeq.set(clanId, mutationSeq);
};

const resetTracking = () => {
	inFlightIds.clear();
	failedUntilById.clear();
	clanMutationSeq.clear();
};

const mapHttpOrEnvelopeCode = (code: number): ClanBadgeSaveErrorReason | undefined => {
	switch (code) {
		case 400:
		case 3:
			return 'invalidName';
		case 412:
		case 9:
			return 'notPro';
		case 404:
		case 5:
			return 'notFound';
		case 429:
		case 8:
			return 'rateLimited';
		case 403:
		case 7:
			return 'forbidden';
		default:
			return undefined;
	}
};

export const classifyClanBadgeSaveError = (error: unknown): ClanBadgeSaveErrorReason => {
	const errObj = error as { code?: unknown; status?: unknown; error?: { code?: unknown } } | null | undefined;
	const innerCode = errObj?.error?.code;
	if (typeof innerCode === 'number') {
		const mapped = mapHttpOrEnvelopeCode(innerCode);
		if (mapped) return mapped;
	}
	const topCode = errObj?.code;
	if (typeof topCode === 'number' && topCode !== 0) {
		const mapped = mapHttpOrEnvelopeCode(topCode);
		if (mapped) return mapped;
	}
	const status = errObj?.status;
	if (typeof status === 'number') {
		const mapped = mapHttpOrEnvelopeCode(status);
		if (mapped) return mapped;
	}
	return 'failed';
};

export const formatClanBadgeRef = (ref?: { clan_id?: string; badge_id?: string } | ClanBadgeRef | null): string => {
	if (!ref) {
		return '';
	}
	const clanId = 'clanId' in ref ? ref.clanId : ref.clan_id;
	const badgeId = 'badgeId' in ref ? ref.badgeId : ref.badge_id;
	if (
		typeof clanId !== 'string' ||
		typeof badgeId !== 'string' ||
		!clanId ||
		!badgeId ||
		clanId === '0' ||
		badgeId === '0' ||
		clanId.includes(':') ||
		badgeId.includes(':')
	) {
		return '';
	}
	return `${clanId}:${badgeId}`;
};

export const parseClanBadgeRef = (value?: string): ClanBadgeRef | null => {
	if (typeof value !== 'string' || !value) {
		return null;
	}
	const sepIdx = value.indexOf(':');
	if (sepIdx <= 0 || sepIdx === value.length - 1 || value.indexOf(':', sepIdx + 1) !== -1) {
		return null;
	}
	const clanId = value.slice(0, sepIdx);
	const badgeId = value.slice(sepIdx + 1);
	if (clanId === '0' || badgeId === '0') {
		return null;
	}
	return { clanId, badgeId };
};

export const getClanBadgesState = (rootState: ClanBadgesRootState): ClanBadgesState => rootState[CLAN_BADGES_FEATURE_KEY] ?? initialClanBadgesState;

const areBadgesEqual = (a: ClanBadge, b: ClanBadge): boolean =>
	a.id === b.id && a.clanId === b.clanId && a.name === b.name && a.icon === b.icon && a.color === b.color;

const normalizeApiBadges = (
	clanId: string,
	badges?: ReadonlyArray<{ id?: string; name?: string; icon?: number; color?: number }> | null
): ClanBadge[] | null => {
	if (!Array.isArray(badges) || badges.length === 0) {
		return null;
	}
	const normalized: ClanBadge[] = [];
	for (const item of badges) {
		if (!item?.id || item.id === '0' || !item.name) {
			continue;
		}
		normalized.push({
			id: item.id,
			clanId,
			name: item.name,
			icon: typeof item.icon === 'number' ? item.icon : 0,
			color: typeof item.color === 'number' ? item.color : 0
		});
	}
	return normalized.length > 0 ? normalized : null;
};

const applyClanBadgeSet = (state: ClanBadgesState, clanId: string, nextBadges: ClanBadge[] | null, fetchedAt: number) => {
	delete state.failed[clanId];
	if (nextBadges === null || nextBadges.length === 0) {
		if (state.byClan[clanId] !== null) {
			state.byClan[clanId] = null;
		}
		state.fetchedAt[clanId] = fetchedAt;
		return;
	}

	const existing = state.byClan[clanId];
	if (Array.isArray(existing)) {
		const existingById = new Map<string, ClanBadge>();
		for (const item of existing) {
			existingById.set(item.id, item);
		}
		let allMatchAtIndex = existing.length === nextBadges.length;
		const merged = nextBadges.map((nextBadge, idx) => {
			const prev = existingById.get(nextBadge.id);
			if (prev && areBadgesEqual(prev, nextBadge)) {
				if (allMatchAtIndex && existing[idx] !== prev) {
					allMatchAtIndex = false;
				}
				return prev;
			}
			allMatchAtIndex = false;
			return nextBadge;
		});
		if (!allMatchAtIndex) {
			state.byClan[clanId] = merged;
		}
	} else {
		state.byClan[clanId] = nextBadges;
	}
	state.fetchedAt[clanId] = fetchedAt;
};

const resetState = (state: ClanBadgesState) => {
	resetTracking();
	state.byClan = {};
	state.fetchedAt = {};
	state.failed = {};
	state.invalidated = {};
	state.generation += 1;
};

const invalidateClanBadges = (state: ClanBadgesState, clanId: string) => {
	delete state.fetchedAt[clanId];
	failedUntilById.delete(clanId);
	state.invalidated[clanId] = (state.invalidated[clanId] ?? 0) + 1;
};

const allowRetries = (state: ClanBadgesState, clanId: string) => {
	if (state.failed[clanId]) {
		state.failed[clanId] = 0;
	}
};

const applyProPlanChange = (state: ClanBadgesState, clanId: string, proPlan: boolean) => {
	if (!clanId || clanId === '0') {
		return;
	}
	inFlightIds.delete(clanId);
	recordClanMutation(clanId);
	if (proPlan) {
		allowRetries(state, clanId);
		invalidateClanBadges(state, clanId);
	} else {
		applyClanBadgeSet(state, clanId, null, Date.now());
	}
};

export const fetchClanBadges = createAsyncThunk<
	{
		badges: Record<string, ClanBadge[] | null>;
		failedIds: string[];
		fetchedAt: number;
		generation: number;
		startMutationSeq: number;
	},
	string[]
>('clanBadges/fetchClanBadges', async (rawIds, thunkAPI) => {
	const badgeState = getClanBadgesState(thunkAPI.getState() as ClanBadgesRootState);
	const startGeneration = badgeState.generation;
	const startMutationSeq = mutationSeq;
	const fetchToken = ++fetchSeq;
	const now = Date.now();
	const seen = new Set<string>();
	const idsToFetch: string[] = [];

	for (const id of rawIds) {
		if (!id || id === '0' || seen.has(id)) {
			continue;
		}
		seen.add(id);
		if (Object.prototype.hasOwnProperty.call(badgeState.byClan, id)) {
			const lastFetched = badgeState.fetchedAt[id];
			if (typeof lastFetched === 'number' && now >= lastFetched && now - lastFetched < CLAN_BADGES_TTL_MS) {
				continue;
			}
		}
		if (inFlightIds.has(id)) {
			continue;
		}
		if ((failedUntilById.get(id) ?? 0) > now) {
			continue;
		}
		idsToFetch.push(id);
	}

	if (idsToFetch.length === 0) {
		return { badges: {}, failedIds: [], fetchedAt: now, generation: startGeneration, startMutationSeq };
	}

	for (const id of idsToFetch) {
		inFlightIds.set(id, fetchToken);
	}

	const fetchedBadges: Record<string, ClanBadge[] | null> = {};

	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		for (let offset = 0; offset < idsToFetch.length; offset += CLAN_BADGES_CHUNK_SIZE) {
			if (getClanBadgesState(thunkAPI.getState() as ClanBadgesRootState).generation !== startGeneration) {
				break;
			}
			const chunk = idsToFetch.slice(offset, offset + CLAN_BADGES_CHUNK_SIZE);
			try {
				const response = await mezon.client.listClanBadges(mezon.session, chunk);
				for (const id of chunk) {
					fetchedBadges[id] = null;
					if (inFlightIds.get(id) === fetchToken) {
						failedUntilById.delete(id);
					}
				}
				for (const set of response?.sets ?? []) {
					if (set?.clan_id && set.clan_id !== '0') {
						fetchedBadges[set.clan_id] = normalizeApiBadges(set.clan_id, set.badges);
					}
				}
			} catch {
				if (getClanBadgesState(thunkAPI.getState() as ClanBadgesRootState).generation === startGeneration) {
					const retryAt = Date.now() + CLAN_BADGES_RETRY_PAUSE_MS;
					for (const id of chunk) {
						if (inFlightIds.get(id) === fetchToken) {
							failedUntilById.set(id, retryAt);
						}
					}
				}
			}
		}
	} catch {
		if (getClanBadgesState(thunkAPI.getState() as ClanBadgesRootState).generation === startGeneration) {
			const retryAt = Date.now() + CLAN_BADGES_RETRY_PAUSE_MS;
			for (const id of idsToFetch) {
				if (inFlightIds.get(id) === fetchToken) {
					failedUntilById.set(id, retryAt);
				}
			}
		}
	} finally {
		for (const id of idsToFetch) {
			if (inFlightIds.get(id) === fetchToken) {
				inFlightIds.delete(id);
			}
		}
	}

	const failedIds = idsToFetch.filter((id) => fetchedBadges[id] === undefined);
	const retryAtById = new Map(failedIds.map((id) => [id, failedUntilById.get(id)]));
	if (failedIds.length > 0) {
		setTimeout(() => {
			const clanIds = failedIds.filter((id) => retryAtById.get(id) && retryAtById.get(id) === failedUntilById.get(id));
			if (clanIds.length > 0) {
				thunkAPI.dispatch(clanBadgesSlice.actions.retryFailed({ clanIds, generation: startGeneration }));
			}
		}, CLAN_BADGES_RETRY_PAUSE_MS);
	}

	return {
		badges: fetchedBadges,
		failedIds,
		fetchedAt: Date.now(),
		generation: startGeneration,
		startMutationSeq
	};
});

const clanIdsInView = new Set<string>();

export const requestClanBadgesInView = (clanIds: readonly string[]) => (dispatch: (action: unknown) => unknown, getState: () => unknown) => {
	const { fetchedAt } = getClanBadgesState(getState() as ClanBadgesRootState);
	const now = Date.now();
	const missing = clanIds.filter((id) => fetchedAt[id] === undefined || now - fetchedAt[id] >= CLAN_BADGES_TTL_MS);
	if (missing.length === 0) {
		return;
	}
	if (clanIdsInView.size === 0) {
		queueMicrotask(() => {
			const batch = Array.from(clanIdsInView);
			clanIdsInView.clear();
			dispatch(fetchClanBadges(batch));
		});
	}
	for (const id of missing) {
		clanIdsInView.add(id);
	}
};

export interface ClanBadgeDraftInput {
	id: string;
	name: string;
	icon: number;
	color: number;
}

export interface UpdateClanBadgesArg {
	clanId: string;
	badges: ClanBadgeDraftInput[];
}

export const updateClanBadges = createAsyncThunk<
	{ clanId: string; badges: ClanBadge[] | null; fetchedAt: number; generation: number; startMutationSeq: number },
	UpdateClanBadgesArg,
	ThunkConfigWithError
>('clanBadges/updateClanBadges', async ({ clanId, badges }, thunkAPI) => {
	const startGeneration = getClanBadgesState(thunkAPI.getState() as ClanBadgesRootState).generation;
	const startMutationSeq = mutationSeq;
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.updateClanBadges(mezon.session, {
			clan_id: clanId,
			badges: badges.map((badge) => ({
				id: badge.id || '0',
				name: badge.name,
				icon: badge.icon,
				color: badge.color
			}))
		});
		if (response?.clan_id !== clanId) {
			return thunkAPI.rejectWithValue({ status: 500 }, { error: { toast: false } });
		}
		return {
			clanId,
			badges: normalizeApiBadges(clanId, response.badges),
			fetchedAt: Date.now(),
			generation: startGeneration,
			startMutationSeq
		};
	} catch (error) {
		if (classifyClanBadgeSaveError(error) === 'failed') {
			captureSentryError(error, 'clanBadges/updateClanBadges');
		}
		if (error && typeof (error as { json?: unknown }).json === 'function') {
			const body = await (error as { json: () => Promise<{ code?: unknown }> }).json().catch(() => null);
			const status = (error as { status?: unknown }).status;
			if (body && typeof body.code === 'number') {
				return thunkAPI.rejectWithValue({ code: body.code, ...(typeof status === 'number' ? { status } : {}) }, { error: { toast: false } });
			}
			if (typeof status === 'number') {
				return thunkAPI.rejectWithValue({ status }, { error: { toast: false } });
			}
		}
		return thunkAPI.rejectWithValue(error ?? null, { error: { toast: false } });
	}
});

export const clanBadgesSlice = createSlice({
	name: CLAN_BADGES_FEATURE_KEY,
	initialState: initialClanBadgesState,
	reducers: {
		receiveClanBadgesUpdated: {
			reducer(
				state,
				action: PayloadAction<{
					clanId: string;
					badges: ReadonlyArray<{ id?: string; name?: string; icon?: number; color?: number }>;
					fetchedAt: number;
				}>
			) {
				const { clanId, badges, fetchedAt } = action.payload;
				if (!clanId || clanId === '0') {
					return;
				}
				recordClanMutation(clanId);
				failedUntilById.delete(clanId);
				applyClanBadgeSet(state, clanId, normalizeApiBadges(clanId, badges), fetchedAt);
			},
			prepare(payload: { clanId: string; badges: ReadonlyArray<{ id?: string; name?: string; icon?: number; color?: number }> }) {
				return { payload: { ...payload, fetchedAt: Date.now() } };
			}
		},
		handleClanProChanged(state, action: PayloadAction<{ clanId: string; proPlan: boolean }>) {
			applyProPlanChange(state, action.payload.clanId, action.payload.proPlan);
		},
		retryFailed(state, action: PayloadAction<{ clanIds: string[]; generation: number }>) {
			if (action.payload.generation !== state.generation) {
				return;
			}
			for (const clanId of action.payload.clanIds) {
				if ((state.failed[clanId] ?? CLAN_BADGES_MAX_ATTEMPTS) < CLAN_BADGES_MAX_ATTEMPTS) {
					invalidateClanBadges(state, clanId);
				}
			}
		},
		reset: resetState
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchClanBadges.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation) {
					return;
				}
				const { badges, failedIds, fetchedAt, startMutationSeq } = action.payload;
				for (const [clanId, badgeSet] of Object.entries(badges)) {
					if ((clanMutationSeq.get(clanId) ?? 0) > startMutationSeq) {
						continue;
					}
					applyClanBadgeSet(state, clanId, badgeSet, fetchedAt);
				}
				for (const clanId of failedIds) {
					if ((clanMutationSeq.get(clanId) ?? 0) <= startMutationSeq) {
						state.failed[clanId] = (state.failed[clanId] ?? 0) + 1;
					}
				}
			})
			.addCase(updateClanBadges.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation) {
					return;
				}
				const { clanId, badges, fetchedAt, startMutationSeq } = action.payload;
				if ((clanMutationSeq.get(clanId) ?? 0) > startMutationSeq) {
					return;
				}
				recordClanMutation(clanId);
				failedUntilById.delete(clanId);
				applyClanBadgeSet(state, clanId, badges, fetchedAt);
			})
			.addCase(updateClanBadges.rejected, (state, action) => {
				const clanId = action.meta.arg.clanId;
				if (clanId && clanId !== '0' && classifyClanBadgeSaveError(action.payload) === 'notFound') {
					invalidateClanBadges(state, clanId);
				}
			})
			.addCase('clans/setClanProPlan', (state, action) => {
				const payload = (action as PayloadAction<{ clanId?: string; proPlan?: boolean }>).payload;
				if (payload?.clanId && typeof payload.proPlan === 'boolean') {
					applyProPlanChange(state, payload.clanId, payload.proPlan);
				}
			})
			.addCase('auth/setLogout', resetState)
			.addCase('auth/resetSession', resetState)
			.addCase('decorations/markAllStale', (state) => {
				state.fetchedAt = {};
				state.generation += 1;
				for (const clanId of Object.keys(state.failed)) {
					allowRetries(state, clanId);
				}
				failedUntilById.clear();
				inFlightIds.clear();
			});
	}
});

export const clanBadgesReducer = clanBadgesSlice.reducer;

export const clanBadgesActions = {
	...clanBadgesSlice.actions,
	fetchClanBadges,
	requestClanBadgesInView,
	updateClanBadges
};

const EMPTY_CLAN_BADGES_BY_CLAN: Record<string, ClanBadge[] | null> = {};

export const selectClanBadgesByClan = (rootState: ClanBadgesRootState): Record<string, ClanBadge[] | null> =>
	rootState[CLAN_BADGES_FEATURE_KEY]?.byClan ?? EMPTY_CLAN_BADGES_BY_CLAN;

export const selectClanBadges = (rootState: ClanBadgesRootState, clanId?: string): ClanBadge[] | null | undefined =>
	clanId && clanId !== '0' ? rootState[CLAN_BADGES_FEATURE_KEY]?.byClan?.[clanId] : undefined;

export const selectUserMessageBadgeClanId = (rootState: ClanBadgesRootState, userId?: string): string =>
	(userId && parseClanBadgeRef(rootState.decorations?.messageClanBadge?.[userId])?.clanId) || '';

export const selectClanBadgesRequestKey = (rootState: ClanBadgesRootState, clanIds: readonly string[]): string => {
	const { fetchedAt, invalidated, generation } = getClanBadgesState(rootState);
	return clanIds.map((id) => (fetchedAt[id] === undefined ? `${id}:${generation}:${invalidated[id] ?? 0}` : id)).join();
};

export const selectUserMessageClanBadge = (rootState: ClanBadgesRootState, userId?: string): ClanBadge | null | undefined => {
	if (!userId) {
		return null;
	}
	const ref = rootState.decorations?.messageClanBadge?.[userId];
	if (!ref) {
		return null;
	}
	const parsed = parseClanBadgeRef(ref);
	if (!parsed) {
		return null;
	}
	const clanBadges = rootState[CLAN_BADGES_FEATURE_KEY];
	const set = clanBadges?.byClan?.[parsed.clanId];
	if (set === undefined && clanBadges?.failed?.[parsed.clanId] === undefined) {
		return undefined;
	}
	return set?.find((badge) => badge.id === parsed.badgeId) ?? null;
};
