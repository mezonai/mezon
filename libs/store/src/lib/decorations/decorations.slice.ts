import { captureSentryError } from '@mezon/logger';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { createTransform } from 'redux-persist';
import { fetchClanBadges, formatClanBadgeRef, parseClanBadgeRef } from '../clanBadges/clanBadges.slice';
import type { ThunkConfigWithError } from '../errors';
import { ensureSession, getMezonCtx } from '../helpers';
import type { RootState } from '../store';

export const DECORATIONS_FEATURE_KEY = 'decorations';
export const DECORATIONS_CHUNK_SIZE = 500;
export const DECORATIONS_RETRY_PAUSE_MS = 10_000;
export const DECORATIONS_CLAN_FRESHNESS_MS = 5 * 60 * 1000;
export const DECORATIONS_PERSIST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DECORATIONS_PERSIST_MAX_ENTRIES = 4096;

const EMPTY_PROFILE_CLAN_BADGES: string[] = [];

const normalizeClanBadgeRefString = (value?: string): string => (parseClanBadgeRef(value) ? (value as string) : '');

const normalizeClanBadgeRefStrings = (values?: readonly string[]): string[] => {
	if (!Array.isArray(values) || values.length === 0) {
		return EMPTY_PROFILE_CLAN_BADGES;
	}
	const filtered = values.filter((val): val is string => Boolean(parseClanBadgeRef(val)));
	return filtered.length > 0 ? filtered : EMPTY_PROFILE_CLAN_BADGES;
};

const normalizeApiClanBadgeRefs = (values?: ReadonlyArray<{ clan_id?: string; badge_id?: string }>): string[] => {
	if (!Array.isArray(values) || values.length === 0) {
		return EMPTY_PROFILE_CLAN_BADGES;
	}
	const filtered: string[] = [];
	for (const item of values) {
		const formatted = formatClanBadgeRef(item);
		if (formatted) {
			filtered.push(formatted);
		}
	}
	return filtered.length > 0 ? filtered : EMPTY_PROFILE_CLAN_BADGES;
};

const toApiClanBadgeRef = (value?: string): { clan_id: string; badge_id: string } | undefined => {
	const parsed = parseClanBadgeRef(value);
	return parsed ? { clan_id: parsed.clanId, badge_id: parsed.badgeId } : undefined;
};

const areStringArraysEqual = (a: string[] | undefined, b: string[]): boolean => {
	if (a === b) {
		return true;
	}
	if (!a || a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) {
			return false;
		}
	}
	return true;
};

export interface DecorationsState {
	frames: Record<string, number>;
	pro: Record<string, boolean>;
	showProBadge: Record<string, boolean>;
	messageClanBadge: Record<string, string>;
	profileClanBadges: Record<string, string[]>;
	fetchedAt: Record<string, number>;
	stale: Record<string, true>;
	generation: number;
}

export const initialDecorationsState: DecorationsState = {
	frames: {},
	pro: {},
	showProBadge: {},
	messageClanBadge: {},
	profileClanBadges: {},
	fetchedAt: {},
	stale: {},
	generation: 0
};

type PersistedDecorations = Pick<DecorationsState, 'frames' | 'pro' | 'showProBadge' | 'messageClanBadge' | 'profileClanBadges' | 'fetchedAt'>;

export const pickPersistableDecorations = (state: Partial<PersistedDecorations>, now: number): PersistedDecorations => {
	const frames = state.frames ?? {};
	const pro = state.pro ?? {};
	const showProBadge = state.showProBadge ?? {};
	const messageClanBadge = state.messageClanBadge ?? {};
	const profileClanBadges = state.profileClanBadges ?? {};
	const fetchedAt = state.fetchedAt ?? {};
	const ids = Object.keys(fetchedAt).filter((id) => {
		const at = fetchedAt[id];
		return (
			typeof at === 'number' &&
			at <= now &&
			now - at < DECORATIONS_PERSIST_TTL_MS &&
			typeof frames[id] === 'number' &&
			typeof pro[id] === 'boolean' &&
			typeof showProBadge[id] === 'boolean' &&
			typeof messageClanBadge[id] === 'string' &&
			Array.isArray(profileClanBadges[id])
		);
	});
	if (ids.length > DECORATIONS_PERSIST_MAX_ENTRIES) {
		ids.sort((a, b) => fetchedAt[b] - fetchedAt[a]);
		ids.length = DECORATIONS_PERSIST_MAX_ENTRIES;
	}
	const picked: PersistedDecorations = {
		frames: {},
		pro: {},
		showProBadge: {},
		messageClanBadge: {},
		profileClanBadges: {},
		fetchedAt: {}
	};
	for (const id of ids) {
		picked.frames[id] = frames[id];
		picked.pro[id] = pro[id];
		picked.showProBadge[id] = showProBadge[id];
		picked.messageClanBadge[id] = normalizeClanBadgeRefString(messageClanBadge[id]);
		picked.profileClanBadges[id] = normalizeClanBadgeRefStrings(profileClanBadges[id]);
		picked.fetchedAt[id] = fetchedAt[id];
	}
	return picked;
};

let persistSource: PersistedDecorations | undefined;
let persistPicked: PersistedDecorations = {
	frames: {},
	pro: {},
	showProBadge: {},
	messageClanBadge: {},
	profileClanBadges: {},
	fetchedAt: {}
};

const persistableDecorationsOf = (state: DecorationsState): PersistedDecorations => {
	if (
		persistSource?.frames !== state.frames ||
		persistSource.pro !== state.pro ||
		persistSource.showProBadge !== state.showProBadge ||
		persistSource.messageClanBadge !== state.messageClanBadge ||
		persistSource.profileClanBadges !== state.profileClanBadges ||
		persistSource.fetchedAt !== state.fetchedAt
	) {
		persistSource = {
			frames: state.frames,
			pro: state.pro,
			showProBadge: state.showProBadge,
			messageClanBadge: state.messageClanBadge,
			profileClanBadges: state.profileClanBadges,
			fetchedAt: state.fetchedAt
		};
		persistPicked = pickPersistableDecorations(state, Date.now());
	}
	return persistPicked;
};

export const DECORATIONS_PERSISTED_KEYS: Array<keyof PersistedDecorations> = [
	'frames',
	'pro',
	'showProBadge',
	'messageClanBadge',
	'profileClanBadges',
	'fetchedAt'
];

export const decorationsPersistTransform = createTransform<unknown, unknown, DecorationsState>(
	(_subState, key, state) => persistableDecorationsOf(state)[key as keyof PersistedDecorations],
	null,
	{ whitelist: DECORATIONS_PERSISTED_KEYS }
);

export const reconcileRehydratedDecorations = (
	inbound: Partial<PersistedDecorations>,
	_original: DecorationsState,
	reduced: DecorationsState
): DecorationsState => {
	const restored = pickPersistableDecorations(inbound, Date.now());
	return {
		...reduced,
		frames: { ...restored.frames, ...reduced.frames },
		pro: { ...restored.pro, ...reduced.pro },
		showProBadge: { ...restored.showProBadge, ...reduced.showProBadge },
		messageClanBadge: { ...restored.messageClanBadge, ...reduced.messageClanBadge },
		profileClanBadges: { ...restored.profileClanBadges, ...reduced.profileClanBadges },
		fetchedAt: { ...restored.fetchedAt, ...reduced.fetchedAt }
	};
};

export type DecorationSaveErrorReason = 'notPro' | 'rateLimited' | 'unsupported' | 'failed';
export type MyClanBadgesSaveErrorReason = 'notEligible' | 'rateLimited' | 'failed';

type DecorationsRootState = { [DECORATIONS_FEATURE_KEY]?: DecorationsState };

const inFlightIds = new Map<string, number>();
let fetchSeq = 0;
let staleEpoch = 0;
const failedUntilById = new Map<string, number>();
const inFlightClans = new Map<string, number>();
const clanFetchedAt = new Map<string, number>();
const clanAnswerUserIds = new Map<string, Set<string>>();
const clanRequestUserIds = new Map<string, Set<string>>();
const ownIdsReadThisSession = new Set<string>();
const failedUntilByClan = new Map<string, number>();
let mutationSeq = 0;
const userMutationSeq = new Map<string, number>();

const recordUserMutation = (userId: string) => {
	mutationSeq += 1;
	userMutationSeq.set(userId, mutationSeq);
};

const collectUncachedClanProIds = (
	rootState: RootState,
	clanId: string,
	decoState: DecorationsState,
	freshMembers?: Array<{ id?: string; user?: { id?: string; pro_plan?: boolean } }>
): string[] => {
	const clanEntities = freshMembers ?? rootState.usersClan?.byClans?.[clanId]?.entities?.entities;
	if (!clanEntities) {
		return [];
	}
	const accountProfile = rootState.account?.userProfile as { pro_plan?: boolean; user?: { id?: string; pro_plan?: boolean } } | null | undefined;
	const ownUserId = accountProfile?.user?.id;
	const ownIsPro = Boolean(accountProfile?.pro_plan || accountProfile?.user?.pro_plan);
	const missing: string[] = [];
	for (const member of Object.values(clanEntities)) {
		const memberUser = member?.user as { id?: string; pro_plan?: boolean } | undefined;
		const memberId = memberUser?.id || member?.id;
		if (!memberId || memberId === '0') {
			continue;
		}
		const isPro = memberId === ownUserId ? ownIsPro : Boolean(memberUser?.pro_plan);
		const known = Object.prototype.hasOwnProperty.call(decoState.frames, memberId) && !decoState.stale[memberId];
		if (isPro && !known) {
			missing.push(memberId);
		}
	}
	return missing;
};

const resetTracking = () => {
	inFlightIds.clear();
	failedUntilById.clear();
	inFlightClans.clear();
	clanFetchedAt.clear();
	clanAnswerUserIds.clear();
	clanRequestUserIds.clear();
	ownIdsReadThisSession.clear();
	failedUntilByClan.clear();
	userMutationSeq.clear();
};

const mapHttpOrEnvelopeCode = (code: number): DecorationSaveErrorReason | undefined => {
	switch (code) {
		case 404:
		case 5:
			return 'unsupported';
		case 429:
		case 8:
			return 'rateLimited';
		case 412:
		case 9:
			return 'notPro';
		default:
			return undefined;
	}
};

export const classifyDecorationSaveError = (error: unknown): DecorationSaveErrorReason => {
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

export const classifyMyClanBadgesSaveError = (error: unknown): MyClanBadgesSaveErrorReason => {
	const reason = classifyDecorationSaveError(error);
	if (reason === 'rateLimited') {
		return 'rateLimited';
	}
	if (reason === 'notPro') {
		return 'notEligible';
	}
	return 'failed';
};

export const getDecorationsState = (rootState: DecorationsRootState): DecorationsState =>
	rootState[DECORATIONS_FEATURE_KEY] ?? initialDecorationsState;

export const fetchUserDecorations = createAsyncThunk<
	{
		frames: Record<string, number>;
		pro: Record<string, boolean>;
		showProBadge: Record<string, boolean>;
		messageClanBadge: Record<string, string>;
		profileClanBadges: Record<string, string[]>;
		fetchedAt: number;
		generation: number;
		startEpoch: number;
		startMutationSeq: number;
	},
	string[]
>('decorations/fetchUserDecorations', async (rawIds, thunkAPI) => {
	const decoState = getDecorationsState(thunkAPI.getState() as DecorationsRootState);
	const startGeneration = decoState.generation;
	const startEpoch = staleEpoch;
	const startMutationSeq = mutationSeq;
	const fetchToken = ++fetchSeq;
	const now = Date.now();
	const seen = new Set<string>();
	const idsToFetch: string[] = [];
	const knownBadgeClanIds = new Set<string>();

	for (const id of rawIds) {
		if (!id || id === '0' || seen.has(id)) {
			continue;
		}
		seen.add(id);
		if (Object.prototype.hasOwnProperty.call(decoState.frames, id) && !decoState.stale[id]) {
			const existingRef = parseClanBadgeRef(decoState.messageClanBadge?.[id]);
			if (existingRef) {
				knownBadgeClanIds.add(existingRef.clanId);
			}
			continue;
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
		if (knownBadgeClanIds.size > 0) {
			thunkAPI.dispatch(fetchClanBadges(Array.from(knownBadgeClanIds)));
		}
		return {
			frames: {},
			pro: {},
			showProBadge: {},
			messageClanBadge: {},
			profileClanBadges: {},
			fetchedAt: now,
			generation: startGeneration,
			startEpoch,
			startMutationSeq
		};
	}

	for (const id of idsToFetch) {
		inFlightIds.set(id, fetchToken);
	}

	const fetchedFrames: Record<string, number> = {};
	const fetchedPro: Record<string, boolean> = {};
	const fetchedShowProBadge: Record<string, boolean> = {};
	const fetchedMessageClanBadge: Record<string, string> = {};
	const fetchedProfileClanBadges: Record<string, string[]> = {};
	const wornBadgeClanIds = new Set<string>(knownBadgeClanIds);

	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));

		for (let offset = 0; offset < idsToFetch.length; offset += DECORATIONS_CHUNK_SIZE) {
			if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation !== startGeneration || staleEpoch !== startEpoch) {
				break;
			}
			const chunk = idsToFetch.slice(offset, offset + DECORATIONS_CHUNK_SIZE);
			try {
				const response = await mezon.client.listUserDecorations(mezon.session, chunk);
				for (const id of chunk) {
					fetchedFrames[id] = 0;
					fetchedPro[id] = false;
					fetchedShowProBadge[id] = false;
					fetchedMessageClanBadge[id] = '';
					fetchedProfileClanBadges[id] = EMPTY_PROFILE_CLAN_BADGES;
					failedUntilById.delete(id);
				}
				for (const item of response?.decorations ?? []) {
					if (item?.user_id) {
						fetchedFrames[item.user_id] = typeof item.frame === 'number' ? item.frame : 0;
						fetchedPro[item.user_id] = Boolean(item.pro_plan);
						fetchedShowProBadge[item.user_id] = item.show_pro_badge ?? false;
						const normalizedRef = formatClanBadgeRef(item.clan_badge);
						fetchedMessageClanBadge[item.user_id] = normalizedRef;
						fetchedProfileClanBadges[item.user_id] = normalizeApiClanBadgeRefs(item.profile_clan_badges);
						const parsed = parseClanBadgeRef(normalizedRef);
						if (parsed) {
							wornBadgeClanIds.add(parsed.clanId);
						}
					}
				}
			} catch {
				if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation === startGeneration && staleEpoch === startEpoch) {
					const retryAt = Date.now() + DECORATIONS_RETRY_PAUSE_MS;
					for (const id of chunk) {
						failedUntilById.set(id, retryAt);
					}
				}
			}
		}
	} catch {
		if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation === startGeneration && staleEpoch === startEpoch) {
			const retryAt = Date.now() + DECORATIONS_RETRY_PAUSE_MS;
			for (const id of idsToFetch) {
				failedUntilById.set(id, retryAt);
			}
		}
	} finally {
		for (const id of idsToFetch) {
			if (inFlightIds.get(id) === fetchToken) {
				inFlightIds.delete(id);
			}
		}
	}

	if (staleEpoch !== startEpoch) {
		return {
			frames: {},
			pro: {},
			showProBadge: {},
			messageClanBadge: {},
			profileClanBadges: {},
			fetchedAt: Date.now(),
			generation: startGeneration,
			startEpoch,
			startMutationSeq
		};
	}
	if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation === startGeneration && wornBadgeClanIds.size > 0) {
		thunkAPI.dispatch(fetchClanBadges(Array.from(wornBadgeClanIds)));
	}
	return {
		frames: fetchedFrames,
		pro: fetchedPro,
		showProBadge: fetchedShowProBadge,
		messageClanBadge: fetchedMessageClanBadge,
		profileClanBadges: fetchedProfileClanBadges,
		fetchedAt: Date.now(),
		generation: startGeneration,
		startEpoch,
		startMutationSeq
	};
});

export const fetchUnknownUserDecorations = (rawIds: string[]) => (dispatch: (action: unknown) => unknown) => {
	const answers = Array.from(clanAnswerUserIds.values());
	const ids = rawIds.filter((id) => !answers.some((userIds) => userIds.has(id)));
	if (ids.length > 0) {
		dispatch(fetchUserDecorations(ids));
	}
};

export const fetchOwnDecoration = (ownUserId: string, isOwnPro: boolean) => (dispatch: (action: unknown) => unknown, getState: () => unknown) => {
	const isRestored = getDecorationsState(getState() as DecorationsRootState).frames[ownUserId] !== undefined;
	if (isRestored && !ownIdsReadThisSession.has(ownUserId)) {
		dispatch(decorationsSlice.actions.markUserStale(ownUserId));
	}
	if (isOwnPro || isRestored) {
		ownIdsReadThisSession.add(ownUserId);
		dispatch(fetchUserDecorations([ownUserId]));
	}
};

export const fetchClanUserDecorations = createAsyncThunk<
	{
		clanId: string;
		frames: Record<string, number>;
		pro: Record<string, boolean>;
		showProBadge: Record<string, boolean>;
		messageClanBadge: Record<string, string>;
		profileClanBadges: Record<string, string[]>;
		absentZeroIds: string[];
		fetchedAt: number;
		generation: number;
		startEpoch: number;
		startMutationSeq: number;
	},
	string | { clanId: string; members?: Array<{ id?: string; user?: { id?: string; pro_plan?: boolean } }> }
>('decorations/fetchClanUserDecorations', async (arg, thunkAPI) => {
	const clanId = typeof arg === 'string' ? arg : arg.clanId;
	const freshMembers = typeof arg === 'string' ? undefined : arg.members;
	const decoState = getDecorationsState(thunkAPI.getState() as DecorationsRootState);
	const startGeneration = decoState.generation;
	const startEpoch = staleEpoch;
	const startMutationSeq = mutationSeq;
	const emptyResult = {
		clanId,
		frames: {},
		pro: {},
		showProBadge: {},
		messageClanBadge: {},
		profileClanBadges: {},
		absentZeroIds: [],
		fetchedAt: Date.now(),
		generation: startGeneration,
		startEpoch,
		startMutationSeq
	};

	if (!clanId || clanId === '0') {
		return emptyResult;
	}

	const now = Date.now();
	const lastFetchedAt = clanFetchedAt.get(clanId);
	if (lastFetchedAt !== undefined && now >= lastFetchedAt && now - lastFetchedAt < DECORATIONS_CLAN_FRESHNESS_MS) {
		const missingProIds = collectUncachedClanProIds(thunkAPI.getState() as RootState, clanId, decoState, freshMembers);
		if (missingProIds.length > 0) {
			thunkAPI.dispatch(fetchUserDecorations(missingProIds));
		}
		return emptyResult;
	}
	if (inFlightClans.has(clanId)) {
		return emptyResult;
	}
	if ((failedUntilByClan.get(clanId) ?? 0) > now) {
		return emptyResult;
	}

	const fetchToken = ++fetchSeq;
	inFlightClans.set(clanId, fetchToken);
	const members = freshMembers ?? Object.values((thunkAPI.getState() as RootState).usersClan?.byClans?.[clanId]?.entities?.entities ?? {});
	const askedUserIds = new Set(members.map((member) => member?.user?.id || member?.id || ''));
	clanRequestUserIds.set(clanId, askedUserIds);

	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation !== startGeneration || staleEpoch !== startEpoch) {
			return emptyResult;
		}
		const response = await mezon.client.listUserDecorations(mezon.session, [], clanId);
		const rootState = thunkAPI.getState() as RootState;
		const currentDecoState = getDecorationsState(rootState as DecorationsRootState);
		if (currentDecoState.generation !== startGeneration || staleEpoch !== startEpoch) {
			return emptyResult;
		}

		clanFetchedAt.set(clanId, Date.now());
		clanAnswerUserIds.set(clanId, askedUserIds);
		failedUntilByClan.delete(clanId);

		const returnedFrames: Record<string, number> = {};
		const returnedPro: Record<string, boolean> = {};
		const returnedShowProBadge: Record<string, boolean> = {};
		const returnedMessageClanBadge: Record<string, string> = {};
		const returnedProfileClanBadges: Record<string, string[]> = {};
		const wornBadgeClanIds = new Set<string>();
		for (const item of response?.decorations ?? []) {
			if (item?.user_id && item.user_id !== '0') {
				returnedFrames[item.user_id] = typeof item.frame === 'number' ? item.frame : 0;
				returnedPro[item.user_id] = Boolean(item.pro_plan);
				returnedShowProBadge[item.user_id] = item.show_pro_badge ?? false;
				const normalizedRef = formatClanBadgeRef(item.clan_badge);
				returnedMessageClanBadge[item.user_id] = normalizedRef;
				returnedProfileClanBadges[item.user_id] = normalizeApiClanBadgeRefs(item.profile_clan_badges);
				const parsed = parseClanBadgeRef(normalizedRef);
				if (parsed) {
					wornBadgeClanIds.add(parsed.clanId);
				}
			}
		}

		if (wornBadgeClanIds.size > 0) {
			thunkAPI.dispatch(fetchClanBadges(Array.from(wornBadgeClanIds)));
		}

		const absentZeroIds: string[] = [];
		const accountProfile = rootState.account?.userProfile as
			| { pro_plan?: boolean; user?: { id?: string; pro_plan?: boolean } }
			| null
			| undefined;
		const ownUserId = accountProfile?.user?.id;
		const ownIsPro = Boolean(accountProfile?.pro_plan || accountProfile?.user?.pro_plan);
		const clanEntities = rootState.usersClan?.byClans?.[clanId]?.entities?.entities;
		if (clanEntities) {
			for (const member of Object.values(clanEntities)) {
				const memberUser = member?.user as { id?: string; pro_plan?: boolean } | undefined;
				const memberId = memberUser?.id || member?.id;
				if (!memberId || memberId === '0') {
					continue;
				}
				if (Object.prototype.hasOwnProperty.call(returnedFrames, memberId)) {
					continue;
				}
				const isPro = memberId === ownUserId && accountProfile ? ownIsPro : Boolean(memberUser?.pro_plan);
				const hasExistingEntry = Object.prototype.hasOwnProperty.call(currentDecoState.frames, memberId);
				if (isPro || hasExistingEntry) {
					absentZeroIds.push(memberId);
				}
			}
		}

		return {
			clanId,
			frames: returnedFrames,
			pro: returnedPro,
			showProBadge: returnedShowProBadge,
			messageClanBadge: returnedMessageClanBadge,
			profileClanBadges: returnedProfileClanBadges,
			absentZeroIds,
			fetchedAt: Date.now(),
			generation: startGeneration,
			startEpoch,
			startMutationSeq
		};
	} catch {
		if (getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation === startGeneration && staleEpoch === startEpoch) {
			failedUntilByClan.set(clanId, Date.now() + DECORATIONS_RETRY_PAUSE_MS);
		}
		return emptyResult;
	} finally {
		if (inFlightClans.get(clanId) === fetchToken) {
			inFlightClans.delete(clanId);
		}
	}
});

export type UpdateUserDecorationArg = number | { frame: number; showProBadge?: boolean };

export const updateUserDecoration = createAsyncThunk<
	{ userId: string; frame: number; showProBadge?: boolean; fetchedAt: number; generation: number },
	UpdateUserDecorationArg,
	ThunkConfigWithError
>('decorations/updateUserDecoration', async (arg, thunkAPI) => {
	const frame = typeof arg === 'number' ? arg : arg.frame;
	const requestedShowProBadge = typeof arg === 'number' ? undefined : arg.showProBadge;
	const startGeneration = getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation;
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.updateUserDecoration(mezon.session, frame, requestedShowProBadge);
		if (!response?.user_id || response.user_id === '0') {
			return thunkAPI.rejectWithValue({ code: 404 }, { error: { toast: false } });
		}
		const ownUserId = (thunkAPI.getState() as RootState).account?.userProfile?.user?.id || '';
		const userId = response.user_id || ownUserId;
		const savedFrame = typeof response.frame === 'number' ? response.frame : frame;
		if (requestedShowProBadge !== undefined && typeof response.show_pro_badge !== 'boolean') {
			return thunkAPI.rejectWithValue(
				{
					code: 404,
					appliedUserId: userId,
					appliedFrame: savedFrame,
					fetchedAt: Date.now(),
					generation: startGeneration
				},
				{ error: { toast: false } }
			);
		}
		return {
			userId,
			frame: savedFrame,
			...(typeof response.show_pro_badge === 'boolean' ? { showProBadge: response.show_pro_badge } : {}),
			fetchedAt: Date.now(),
			generation: startGeneration
		};
	} catch (error) {
		if (classifyDecorationSaveError(error) === 'failed') {
			captureSentryError(error, 'decorations/updateUserDecoration');
		}
		if (error && typeof (error as { json?: unknown }).json === 'function') {
			const body = await (error as { json: () => Promise<{ code?: unknown }> }).json().catch(() => null);
			const status = (error as { status?: unknown }).status;
			if (body && typeof body.code === 'number') {
				return thunkAPI.rejectWithValue({ code: body.code, ...(typeof status === 'number' ? { status } : {}) }, { error: { toast: false } });
			}
		}
		return thunkAPI.rejectWithValue(error ?? null, { error: { toast: false } });
	}
});

export interface UpdateMyClanBadgesArg {
	messageClanBadge: string;
	profileClanBadges: string[];
}

export const updateMyClanBadges = createAsyncThunk<
	{
		userId: string;
		frame?: number;
		pro?: boolean;
		showProBadge?: boolean;
		messageClanBadge: string;
		profileClanBadges: string[];
		fetchedAt: number;
		generation: number;
	},
	UpdateMyClanBadgesArg,
	ThunkConfigWithError
>('decorations/updateMyClanBadges', async (arg, thunkAPI) => {
	const startGeneration = getDecorationsState(thunkAPI.getState() as DecorationsRootState).generation;
	const clanBadgeRef = toApiClanBadgeRef(arg.messageClanBadge);
	const profileRefs = (Array.isArray(arg.profileClanBadges) ? arg.profileClanBadges : [])
		.map(toApiClanBadgeRef)
		.filter((ref): ref is { clan_id: string; badge_id: string } => Boolean(ref));
	try {
		const mezon = await ensureSession(getMezonCtx(thunkAPI));
		const response = await mezon.client.updateMyClanBadges(mezon.session, {
			...(clanBadgeRef ? { clan_badge: clanBadgeRef } : {}),
			profile_clan_badges: profileRefs
		});
		if (!response?.user_id || response.user_id === '0') {
			return thunkAPI.rejectWithValue({ code: 404 }, { error: { toast: false } });
		}
		const ownUserId = (thunkAPI.getState() as RootState).account?.userProfile?.user?.id || '';
		const userId = response.user_id || ownUserId;
		return {
			userId,
			...(typeof response.frame === 'number' ? { frame: response.frame } : {}),
			...(typeof response.pro_plan === 'boolean' ? { pro: response.pro_plan } : {}),
			...(typeof response.show_pro_badge === 'boolean' ? { showProBadge: response.show_pro_badge } : {}),
			messageClanBadge: formatClanBadgeRef(response.clan_badge),
			profileClanBadges: normalizeApiClanBadgeRefs(response.profile_clan_badges),
			fetchedAt: Date.now(),
			generation: startGeneration
		};
	} catch (error) {
		if (classifyMyClanBadgesSaveError(error) === 'failed') {
			captureSentryError(error, 'decorations/updateMyClanBadges');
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

export const decorationsSlice = createSlice({
	name: DECORATIONS_FEATURE_KEY,
	initialState: initialDecorationsState,
	reducers: {
		receiveDecorationUpdated: {
			reducer(
				state,
				action: PayloadAction<{
					userId: string;
					frame: number;
					pro_plan: boolean;
					show_pro_badge?: boolean;
					clan_badge?: { clan_id?: string; badge_id?: string };
					profile_clan_badges?: Array<{ clan_id?: string; badge_id?: string }>;
					fetchedAt: number;
				}>
			) {
				const { userId, frame, pro_plan, show_pro_badge, clan_badge, profile_clan_badges, fetchedAt } = action.payload;
				if (!userId || typeof frame !== 'number') {
					return;
				}
				recordUserMutation(userId);
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				const nextShowProBadge = show_pro_badge ?? state.showProBadge[userId] ?? false;
				const hasBadgeFields = clan_badge !== undefined || Array.isArray(profile_clan_badges);
				const nextMessageClanBadge = hasBadgeFields ? formatClanBadgeRef(clan_badge) : (state.messageClanBadge[userId] ?? '');
				const nextProfileClanBadges = Array.isArray(profile_clan_badges)
					? normalizeApiClanBadgeRefs(profile_clan_badges)
					: (state.profileClanBadges[userId] ?? EMPTY_PROFILE_CLAN_BADGES);
				if (
					state.frames[userId] === frame &&
					state.pro[userId] === pro_plan &&
					state.showProBadge[userId] === nextShowProBadge &&
					state.messageClanBadge[userId] === nextMessageClanBadge &&
					areStringArraysEqual(state.profileClanBadges[userId], nextProfileClanBadges) &&
					!state.stale[userId]
				) {
					return;
				}
				state.frames[userId] = frame;
				state.pro[userId] = pro_plan;
				state.showProBadge[userId] = nextShowProBadge;
				state.messageClanBadge[userId] = nextMessageClanBadge;
				if (!areStringArraysEqual(state.profileClanBadges[userId], nextProfileClanBadges)) {
					state.profileClanBadges[userId] = nextProfileClanBadges;
				}
				state.fetchedAt[userId] = fetchedAt;
				delete state.stale[userId];
				failedUntilById.delete(userId);
			},
			prepare(payload: {
				userId: string;
				frame: number;
				pro_plan: boolean;
				show_pro_badge?: boolean;
				clan_badge?: { clan_id?: string; badge_id?: string };
				profile_clan_badges?: Array<{ clan_id?: string; badge_id?: string }>;
			}) {
				return { payload: { ...payload, fetchedAt: Date.now() } };
			}
		},
		removeClanBadgesForUsers(state, action: PayloadAction<{ clanId: string; userIds: string[] }>) {
			const { clanId, userIds } = action.payload;
			if (!clanId || clanId === '0' || !Array.isArray(userIds) || userIds.length === 0) {
				return;
			}
			for (const userId of userIds) {
				if (!userId || userId === '0') {
					continue;
				}
				clanAnswerUserIds.get(clanId)?.delete(userId);
				clanRequestUserIds.get(clanId)?.delete(userId);
				let mutated = false;
				if (parseClanBadgeRef(state.messageClanBadge?.[userId])?.clanId === clanId) {
					state.messageClanBadge[userId] = '';
					mutated = true;
				}
				const profileRefs = state.profileClanBadges?.[userId];
				if (Array.isArray(profileRefs) && profileRefs.some((ref) => parseClanBadgeRef(ref)?.clanId === clanId)) {
					const nextProfileRefs = profileRefs.filter((ref) => parseClanBadgeRef(ref)?.clanId !== clanId);
					state.profileClanBadges[userId] = nextProfileRefs.length > 0 ? nextProfileRefs : EMPTY_PROFILE_CLAN_BADGES;
					mutated = true;
				}
				if (mutated) {
					recordUserMutation(userId);
				}
			}
		},
		markUserStale(state, action: PayloadAction<string>) {
			if (state.frames[action.payload] !== undefined) {
				state.stale[action.payload] = true;
			}
		},
		markAllStale(state) {
			failedUntilById.clear();
			inFlightIds.clear();
			failedUntilByClan.clear();
			inFlightClans.clear();
			clanFetchedAt.clear();
			clanAnswerUserIds.clear();
			staleEpoch += 1;
			const nextStale: Record<string, true> = {};
			for (const userId of Object.keys(state.frames)) {
				nextStale[userId] = true;
			}
			state.stale = nextStale;
		},
		reset(state) {
			resetTracking();
			state.frames = {};
			state.pro = {};
			state.showProBadge = {};
			state.messageClanBadge = {};
			state.profileClanBadges = {};
			state.fetchedAt = {};
			state.stale = {};
			state.generation += 1;
		}
	},
	extraReducers: (builder) => {
		builder
			.addCase(fetchUserDecorations.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation || action.payload.startEpoch !== staleEpoch) {
					return;
				}
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				const { frames, pro, showProBadge, messageClanBadge, profileClanBadges, fetchedAt, startMutationSeq } = action.payload;
				for (const [userId, frame] of Object.entries(frames)) {
					if ((userMutationSeq.get(userId) ?? 0) > startMutationSeq) {
						continue;
					}
					if (state.frames[userId] !== frame) {
						state.frames[userId] = frame;
					}
					const nextPro = Boolean(pro[userId]);
					if (state.pro[userId] !== nextPro) {
						state.pro[userId] = nextPro;
					}
					const nextShowProBadge = showProBadge[userId] ?? false;
					if (state.showProBadge[userId] !== nextShowProBadge) {
						state.showProBadge[userId] = nextShowProBadge;
					}
					const nextMessageClanBadge = messageClanBadge[userId] ?? '';
					if (state.messageClanBadge[userId] !== nextMessageClanBadge) {
						state.messageClanBadge[userId] = nextMessageClanBadge;
					}
					const nextProfileClanBadges = profileClanBadges[userId] ?? EMPTY_PROFILE_CLAN_BADGES;
					if (!areStringArraysEqual(state.profileClanBadges[userId], nextProfileClanBadges)) {
						state.profileClanBadges[userId] = nextProfileClanBadges;
					}
					state.fetchedAt[userId] = fetchedAt;
					delete state.stale[userId];
				}
			})
			.addCase(fetchClanUserDecorations.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation || action.payload.startEpoch !== staleEpoch) {
					return;
				}
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				const { frames, pro, showProBadge, messageClanBadge, profileClanBadges, absentZeroIds, fetchedAt, startMutationSeq } = action.payload;
				for (const [userId, frame] of Object.entries(frames)) {
					if ((userMutationSeq.get(userId) ?? 0) > startMutationSeq) {
						continue;
					}
					if (state.frames[userId] !== frame) {
						state.frames[userId] = frame;
					}
					const nextPro = Boolean(pro[userId]);
					if (state.pro[userId] !== nextPro) {
						state.pro[userId] = nextPro;
					}
					const nextShowProBadge = showProBadge[userId] ?? false;
					if (state.showProBadge[userId] !== nextShowProBadge) {
						state.showProBadge[userId] = nextShowProBadge;
					}
					const nextMessageClanBadge = messageClanBadge[userId] ?? '';
					if (state.messageClanBadge[userId] !== nextMessageClanBadge) {
						state.messageClanBadge[userId] = nextMessageClanBadge;
					}
					const nextProfileClanBadges = profileClanBadges[userId] ?? EMPTY_PROFILE_CLAN_BADGES;
					if (!areStringArraysEqual(state.profileClanBadges[userId], nextProfileClanBadges)) {
						state.profileClanBadges[userId] = nextProfileClanBadges;
					}
					state.fetchedAt[userId] = fetchedAt;
					delete state.stale[userId];
					failedUntilById.delete(userId);
				}
				for (const userId of absentZeroIds) {
					if ((userMutationSeq.get(userId) ?? 0) > startMutationSeq) {
						continue;
					}
					if (state.frames[userId] !== 0) {
						state.frames[userId] = 0;
					}
					if (state.pro[userId] !== false) {
						state.pro[userId] = false;
					}
					if (state.showProBadge[userId] !== false) {
						state.showProBadge[userId] = false;
					}
					if (state.messageClanBadge[userId] !== '') {
						state.messageClanBadge[userId] = '';
					}
					if (!areStringArraysEqual(state.profileClanBadges[userId], EMPTY_PROFILE_CLAN_BADGES)) {
						state.profileClanBadges[userId] = EMPTY_PROFILE_CLAN_BADGES;
					}
					state.fetchedAt[userId] = fetchedAt;
					delete state.stale[userId];
					failedUntilById.delete(userId);
				}
			})
			.addCase(updateUserDecoration.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation) {
					return;
				}
				const { userId, frame, showProBadge, fetchedAt } = action.payload;
				if (!userId) {
					return;
				}
				recordUserMutation(userId);
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				if (state.frames[userId] !== frame) {
					state.frames[userId] = frame;
				}
				if (showProBadge !== undefined && state.showProBadge[userId] !== showProBadge) {
					state.showProBadge[userId] = showProBadge;
				}
				state.fetchedAt[userId] = fetchedAt;
				if (state.messageClanBadge[userId] === undefined) {
					state.stale[userId] = true;
				}
				failedUntilById.delete(userId);
			})
			.addCase(updateUserDecoration.rejected, (state, action) => {
				const payload = action.payload as
					| { appliedUserId?: string; appliedFrame?: number; fetchedAt?: number; generation?: number }
					| null
					| undefined;
				if (!payload?.appliedUserId || typeof payload.appliedFrame !== 'number' || payload.generation !== state.generation) {
					return;
				}
				recordUserMutation(payload.appliedUserId);
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				if (state.frames[payload.appliedUserId] !== payload.appliedFrame) {
					state.frames[payload.appliedUserId] = payload.appliedFrame;
				}
				if (state.showProBadge[payload.appliedUserId] === undefined) {
					state.showProBadge[payload.appliedUserId] = false;
				}
				state.fetchedAt[payload.appliedUserId] = payload.fetchedAt ?? Date.now();
				if (state.messageClanBadge[payload.appliedUserId] === undefined) {
					state.stale[payload.appliedUserId] = true;
				}
				failedUntilById.delete(payload.appliedUserId);
			})
			.addCase(updateMyClanBadges.fulfilled, (state, action) => {
				if (action.payload.generation !== state.generation) {
					return;
				}
				const { userId, frame, pro, showProBadge, messageClanBadge, profileClanBadges, fetchedAt } = action.payload;
				if (!userId) {
					return;
				}
				recordUserMutation(userId);
				if (!state.showProBadge) {
					state.showProBadge = {};
				}
				if (!state.messageClanBadge) {
					state.messageClanBadge = {};
				}
				if (!state.profileClanBadges) {
					state.profileClanBadges = {};
				}
				if (typeof frame === 'number' && state.frames[userId] !== frame) {
					state.frames[userId] = frame;
				} else if (state.frames[userId] === undefined) {
					state.frames[userId] = 0;
				}
				if (typeof pro === 'boolean' && state.pro[userId] !== pro) {
					state.pro[userId] = pro;
				} else if (state.pro[userId] === undefined) {
					state.pro[userId] = false;
				}
				if (typeof showProBadge === 'boolean' && state.showProBadge[userId] !== showProBadge) {
					state.showProBadge[userId] = showProBadge;
				} else if (state.showProBadge[userId] === undefined) {
					state.showProBadge[userId] = false;
				}
				if (state.messageClanBadge[userId] !== messageClanBadge) {
					state.messageClanBadge[userId] = messageClanBadge;
				}
				if (!areStringArraysEqual(state.profileClanBadges[userId], profileClanBadges)) {
					state.profileClanBadges[userId] = profileClanBadges;
				}
				state.fetchedAt[userId] = fetchedAt;
				delete state.stale[userId];
				failedUntilById.delete(userId);
			})
			.addCase('auth/setLogout', (state) => {
				resetTracking();
				state.frames = {};
				state.pro = {};
				state.showProBadge = {};
				state.messageClanBadge = {};
				state.profileClanBadges = {};
				state.fetchedAt = {};
				state.stale = {};
				state.generation += 1;
			})
			.addCase('auth/resetSession', (state) => {
				resetTracking();
				state.frames = {};
				state.pro = {};
				state.showProBadge = {};
				state.messageClanBadge = {};
				state.profileClanBadges = {};
				state.fetchedAt = {};
				state.stale = {};
				state.generation += 1;
			});
	}
});

export const decorationsReducer = decorationsSlice.reducer;

export const decorationsActions = {
	...decorationsSlice.actions,
	fetchUserDecorations,
	fetchUnknownUserDecorations,
	fetchClanUserDecorations,
	updateUserDecoration,
	updateMyClanBadges
};

export const selectUserDecorationFrame = (rootState: DecorationsRootState, userId?: string): number | undefined =>
	userId ? rootState[DECORATIONS_FEATURE_KEY]?.frames[userId] : undefined;

export const selectUserDecorationPro = (rootState: DecorationsRootState, userId?: string): boolean | undefined =>
	userId ? rootState[DECORATIONS_FEATURE_KEY]?.pro?.[userId] : undefined;

export const selectUserDecorationShowProBadge = (rootState: DecorationsRootState, userId?: string): boolean | undefined =>
	userId ? rootState[DECORATIONS_FEATURE_KEY]?.showProBadge?.[userId] : undefined;

export const selectUserDecorationMessageClanBadge = (rootState: DecorationsRootState, userId?: string): string | undefined => {
	const value = userId ? rootState[DECORATIONS_FEATURE_KEY]?.messageClanBadge?.[userId] : undefined;
	return value && parseClanBadgeRef(value) ? value : undefined;
};

export const selectUserDecorationClanBadgesLoaded = (rootState: DecorationsRootState, userId = ''): boolean => {
	const decorations = rootState[DECORATIONS_FEATURE_KEY];
	return decorations?.messageClanBadge?.[userId] !== undefined && !decorations.stale?.[userId];
};

export const selectUserDecorationProfileClanBadges = (rootState: DecorationsRootState, userId?: string): readonly string[] =>
	(userId && rootState[DECORATIONS_FEATURE_KEY]?.profileClanBadges?.[userId]) || EMPTY_PROFILE_CLAN_BADGES;

export const collectShownDecorationUserIds = (state: RootState): string[] => {
	const ids = new Set<string>();
	const accountProfile = state.account?.userProfile as { pro_plan?: boolean; user?: { id?: string; pro_plan?: boolean } } | null | undefined;
	const ownUserId = accountProfile?.user?.id;
	const currentDmId = state.direct?.currentDirectMessageId;
	if (ownUserId && (currentDmId || accountProfile?.pro_plan || accountProfile?.user?.pro_plan)) {
		ids.add(ownUserId);
	}

	if (currentDmId) {
		const groupUserIds = state.allUsersByAddChannel?.entities?.[currentDmId]?.user_ids;
		if (groupUserIds) {
			for (const id of groupUserIds) {
				if (id) ids.add(id);
			}
		}
		const dmUserIds = state.direct?.entities?.[currentDmId]?.user_ids;
		if (dmUserIds) {
			for (const id of dmUserIds) {
				if (id) ids.add(id);
			}
		}
	}

	const currentClanId = state.clans?.currentClanId;
	if (currentClanId && currentClanId !== '0') {
		const clanEntities = state.usersClan?.byClans?.[currentClanId]?.entities?.entities;
		if (clanEntities) {
			for (const [entityKey, member] of Object.entries(clanEntities)) {
				const memberUser = member?.user as { id?: string } | undefined;
				const memberId = memberUser?.id || member?.id || entityKey;
				if (memberId) {
					ids.delete(memberId);
				}
				if (entityKey) {
					ids.delete(entityKey);
				}
			}
		}
	}

	return Array.from(ids);
};
