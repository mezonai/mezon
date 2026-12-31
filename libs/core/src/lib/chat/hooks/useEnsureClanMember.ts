import {
	CLAN_PROFILE_LOOKUP_MAX,
	isProfileNotFoundFreshInClan,
	selectMemberByIdAndClanId,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { isRealClanId } from '@mezon/utils';
import { useEffect, useMemo, useRef } from 'react';

const DEFAULT_PROFILE_LOOKUP_BATCH_SIZE = 100;

const getProfileLookupBatchSize = (requestedBatchSize?: number) => {
	const maxBatchSize =
		typeof CLAN_PROFILE_LOOKUP_MAX === 'number' && CLAN_PROFILE_LOOKUP_MAX > 0 ? CLAN_PROFILE_LOOKUP_MAX : DEFAULT_PROFILE_LOOKUP_BATCH_SIZE;
	if (typeof requestedBatchSize === 'number' && Number.isFinite(requestedBatchSize)) {
		const normalized = Math.floor(requestedBatchSize);
		if (normalized > 0) {
			return Math.min(maxBatchSize, normalized);
		}
	}
	return maxBatchSize;
};

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> => Boolean(value && typeof (value as PromiseLike<unknown>).then === 'function');

const dispatchMissingMemberBatches = async (
	dispatch: ReturnType<typeof useAppDispatch>,
	clanId: string,
	userIds: string[],
	isCancelled: () => boolean,
	requestedBatchSize?: number
) => {
	const batchSize = getProfileLookupBatchSize(requestedBatchSize);
	for (let offset = 0; offset < userIds.length; offset += batchSize) {
		if (isCancelled()) return;
		const result = dispatch(
			usersClanActions.fetchMissingClanMembers({
				clanId,
				userIds: userIds.slice(offset, offset + batchSize)
			})
		) as unknown;
		if (isPromiseLike(result)) {
			await result;
		}
	}
};

export const useEnsureClanMember = (clanId?: string | null, userId?: string | null, enabled = true) => {
	const dispatch = useAppDispatch();
	const valid = Boolean(enabled && isRealClanId(clanId) && userId && userId !== '0');
	const member = useAppSelector((state) => (valid ? selectMemberByIdAndClanId(state, clanId as string, userId as string) : null));
	const isPartial = useAppSelector((state) =>
		valid ? Boolean(state?.usersClan?.byClans?.[clanId as string]?.partialProfileIds?.[userId as string]) : false
	);
	const notFound = useAppSelector((state) => (valid ? isProfileNotFoundFreshInClan(state, clanId as string, userId as string) : false));
	const cacheEpochKey = useAppSelector((state) => {
		const reconnectEpoch = state?.usersClan?.reconnectEpoch ?? 0;
		const clanEpoch = valid ? (state?.usersClan?.byClans?.[clanId as string]?.profileCacheEpoch ?? 0) : 0;
		return `${reconnectEpoch}:${clanEpoch}`;
	});

	useEffect(() => {
		if (!valid || (member && !isPartial) || notFound) return;
		dispatch(usersClanActions.fetchClanUserById({ clanId: clanId as string, userId: userId as string }));
	}, [dispatch, valid, clanId, userId, member, isPartial, notFound, cacheEpochKey]);

	return member;
};

export const useEnsureClanMembers = (
	clanId?: string | null,
	userIds?: ReadonlyArray<string | null | undefined>,
	enabled = true,
	batchSize?: number
) => {
	const dispatch = useAppDispatch();
	const effectiveBatchSize = getProfileLookupBatchSize(batchSize);
	const { userIdsKey, orderedIds } = useMemo(() => {
		if (!enabled || !isRealClanId(clanId) || !userIds?.length) {
			return { userIdsKey: '', orderedIds: [] as string[] };
		}
		const seen = new Set<string>();
		const ordered: string[] = [];
		for (const id of userIds) {
			if (id && id !== '0' && !seen.has(id)) {
				seen.add(id);
				ordered.push(id);
			}
		}
		return {
			userIdsKey: [...ordered].sort().join(','),
			orderedIds: ordered
		};
	}, [clanId, enabled, userIds]);
	const orderedIdsRef = useRef(orderedIds);
	orderedIdsRef.current = orderedIds;

	const cacheEpochKey = useAppSelector((state) => {
		const reconnectEpoch = state?.usersClan?.reconnectEpoch ?? 0;
		const clanEpoch = isRealClanId(clanId) ? (state?.usersClan?.byClans?.[clanId]?.profileCacheEpoch ?? 0) : 0;
		return `${reconnectEpoch}:${clanEpoch}`;
	});

	useEffect(() => {
		if (!userIdsKey || !isRealClanId(clanId)) return;
		let cancelled = false;
		void dispatchMissingMemberBatches(dispatch, clanId, orderedIdsRef.current, () => cancelled, effectiveBatchSize);
		return () => {
			cancelled = true;
		};
	}, [dispatch, clanId, userIdsKey, cacheEpochKey, effectiveBatchSize]);
};

export const useEnsureClanMembersByClan = (entries?: ReadonlyArray<{ clanId?: string | null; userId?: string | null }>, enabled = true) => {
	const dispatch = useAppDispatch();
	const { lookupKey, clanIds, groups } = useMemo(() => {
		if (!enabled || !entries?.length) {
			return { lookupKey: '', clanIds: [] as string[], groups: [] as Array<{ clanId: string; userIds: string[] }> };
		}
		const byClan = new Map<string, { seen: Set<string>; ordered: string[] }>();
		for (const { clanId, userId } of entries) {
			if (!isRealClanId(clanId) || !userId || userId === '0') continue;
			let group = byClan.get(clanId);
			if (!group) {
				group = { seen: new Set<string>(), ordered: [] };
				byClan.set(clanId, group);
			}
			if (!group.seen.has(userId)) {
				group.seen.add(userId);
				group.ordered.push(userId);
			}
		}
		const sortedGroups = Array.from(byClan.entries())
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([clanId, group]) => ({ clanId, userIds: group.ordered }));
		return {
			lookupKey: sortedGroups.map(({ clanId, userIds }) => `${clanId}:${[...userIds].sort().join(',')}`).join('|'),
			clanIds: sortedGroups.map((g) => g.clanId),
			groups: sortedGroups
		};
	}, [enabled, entries]);
	const groupsRef = useRef(groups);
	groupsRef.current = groups;

	const cacheEpochKey = useAppSelector((state) => {
		const reconnectEpoch = state?.usersClan?.reconnectEpoch ?? 0;
		if (!clanIds.length) return String(reconnectEpoch);
		return `${reconnectEpoch}|${clanIds.map((id) => state?.usersClan?.byClans?.[id]?.profileCacheEpoch ?? 0).join(',')}`;
	});

	useEffect(() => {
		if (!lookupKey) return;
		let cancelled = false;
		const isCancelled = () => cancelled;
		for (const { clanId, userIds } of groupsRef.current) {
			if (clanId && userIds.length > 0) {
				void dispatchMissingMemberBatches(dispatch, clanId, userIds, isCancelled);
			}
		}
		return () => {
			cancelled = true;
		};
	}, [dispatch, lookupKey, cacheEpochKey]);
};
