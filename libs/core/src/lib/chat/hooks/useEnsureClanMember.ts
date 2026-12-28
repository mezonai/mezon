import { isProfileNotFoundFreshInClan, selectMemberByIdAndClanId, useAppDispatch, useAppSelector, usersClanActions } from '@mezon/store';
import { isRealClanId } from '@mezon/utils';
import { useEffect, useMemo } from 'react';

export const useEnsureClanMember = (clanId?: string | null, userId?: string | null, enabled = true) => {
	const dispatch = useAppDispatch();
	const valid = Boolean(enabled && isRealClanId(clanId) && userId && userId !== '0');
	const member = useAppSelector((state) => (valid ? selectMemberByIdAndClanId(state, clanId as string, userId as string) : null));
	const notFound = useAppSelector((state) => (valid ? isProfileNotFoundFreshInClan(state, clanId as string, userId as string) : false));

	useEffect(() => {
		if (!valid || member || notFound) return;
		dispatch(usersClanActions.fetchClanUserById({ clanId: clanId as string, userId: userId as string }));
	}, [dispatch, valid, clanId, userId, member, notFound]);

	return member;
};

export const useEnsureClanMembers = (clanId?: string | null, userIds?: ReadonlyArray<string | null | undefined>, enabled = true) => {
	const dispatch = useAppDispatch();
	const userIdsKey = useMemo(() => {
		if (!enabled || !isRealClanId(clanId) || !userIds?.length) return '';
		const unique = new Set<string>();
		for (const id of userIds) {
			if (id && id !== '0') unique.add(id);
		}
		return Array.from(unique).sort().join(',');
	}, [clanId, enabled, userIds]);

	useEffect(() => {
		if (!userIdsKey || !isRealClanId(clanId)) return;
		dispatch(usersClanActions.fetchMissingClanMembers({ clanId, userIds: userIdsKey.split(',') }));
	}, [dispatch, clanId, userIdsKey]);
};

export const useEnsureClanMembersByClan = (entries?: ReadonlyArray<{ clanId?: string | null; userId?: string | null }>, enabled = true) => {
	const dispatch = useAppDispatch();
	const lookupKey = useMemo(() => {
		if (!enabled || !entries?.length) return '';
		const byClan = new Map<string, Set<string>>();
		for (const { clanId, userId } of entries) {
			if (!isRealClanId(clanId) || !userId || userId === '0') continue;
			let set = byClan.get(clanId);
			if (!set) {
				set = new Set<string>();
				byClan.set(clanId, set);
			}
			set.add(userId);
		}
		return Array.from(byClan.entries())
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([clanId, ids]) => `${clanId}:${Array.from(ids).sort().join(',')}`)
			.join('|');
	}, [enabled, entries]);

	useEffect(() => {
		if (!lookupKey) return;
		for (const group of lookupKey.split('|')) {
			const [clanId, idsStr] = group.split(':');
			if (clanId && idsStr) {
				dispatch(usersClanActions.fetchMissingClanMembers({ clanId, userIds: idsStr.split(',') }));
			}
		}
	}, [dispatch, lookupKey]);
};
