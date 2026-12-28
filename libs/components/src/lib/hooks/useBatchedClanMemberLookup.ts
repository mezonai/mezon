import { CLAN_PROFILE_LOOKUP_MAX, useAppDispatch, usersClanActions } from '@mezon/store';
import { isRealClanId } from '@mezon/utils';
import { useEffect, useRef } from 'react';

const DEFAULT_PROFILE_LOOKUP_BATCH_SIZE = 100;

const getProfileLookupBatchSize = () =>
	typeof CLAN_PROFILE_LOOKUP_MAX === 'number' && CLAN_PROFILE_LOOKUP_MAX > 0 ? CLAN_PROFILE_LOOKUP_MAX : DEFAULT_PROFILE_LOOKUP_BATCH_SIZE;

type UseBatchedClanMemberLookupParams = {
	clanId?: string | null;
	missingIdsKey: string;
	scopeKey: string;
	enabled?: boolean;
	resetOnDisabled?: boolean;
};

type LookupState = {
	scopeKey: string;
	attempted: Set<string>;
	pendingQueue: string[];
	inFlight: boolean;
	runId: number;
};

/**
 * Sequentially dispatches `fetchMissingClanMembers` in chunks capped at
 * `CLAN_PROFILE_LOOKUP_MAX`, tracking attempted IDs per batch so >500-entry
 * LRU cache evictions do not re-trigger completed lookups while open.
 */
export const useBatchedClanMemberLookup = ({
	clanId,
	missingIdsKey,
	scopeKey,
	enabled = true,
	resetOnDisabled = false
}: UseBatchedClanMemberLookupParams) => {
	const dispatch = useAppDispatch();
	const stateRef = useRef<LookupState>({
		scopeKey: '',
		attempted: new Set(),
		pendingQueue: [],
		inFlight: false,
		runId: 0
	});

	useEffect(() => {
		const state = stateRef.current;
		return () => {
			state.runId += 1;
			state.pendingQueue = [];
			state.inFlight = false;
		};
	}, []);

	useEffect(() => {
		const state = stateRef.current;

		if (!enabled) {
			if (resetOnDisabled) {
				state.runId += 1;
				state.scopeKey = '';
				state.attempted = new Set();
				state.pendingQueue = [];
				state.inFlight = false;
			}
			return;
		}

		if (!isRealClanId(clanId)) {
			state.pendingQueue = [];
			return;
		}

		if (state.scopeKey !== scopeKey) {
			state.runId += 1;
			state.scopeKey = scopeKey;
			state.attempted = new Set();
			state.pendingQueue = [];
			state.inFlight = false;
		}

		if (!missingIdsKey) {
			state.pendingQueue = [];
			return;
		}

		const nextQueue: string[] = [];
		const seen = new Set<string>();
		for (const id of missingIdsKey.split(',')) {
			if (!id || id === '0' || seen.has(id) || state.attempted.has(id)) continue;
			seen.add(id);
			nextQueue.push(id);
		}
		// Rebuild queue from current missing IDs so partial arrivals drop stale work without spawning parallel batches.
		state.pendingQueue = nextQueue;

		if (state.inFlight || state.pendingQueue.length === 0) {
			return;
		}

		const runId = state.runId;
		const batchSize = getProfileLookupBatchSize();
		state.inFlight = true;

		void (async () => {
			try {
				while (state.runId === runId && state.pendingQueue.length > 0) {
					const batch = state.pendingQueue.splice(0, batchSize);
					for (const id of batch) {
						state.attempted.add(id);
					}
					const result = dispatch(usersClanActions.fetchMissingClanMembers({ clanId, userIds: batch })) as unknown;
					if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
						await result;
					}
				}
			} finally {
				if (state.runId === runId) {
					state.inFlight = false;
				}
			}
		})();
	}, [dispatch, clanId, missingIdsKey, scopeKey, enabled, resetOnDisabled]);
};
