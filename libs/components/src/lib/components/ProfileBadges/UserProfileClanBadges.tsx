import type { ClanBadge } from '@mezon/store';
import {
	clanBadgesActions,
	parseClanBadgeRef,
	selectClanBadgesByClan,
	selectUserDecorationProfileClanBadges,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { memo, useEffect, useMemo } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';
import { resolveEffectiveUserId } from './useUserDecor';

export type UserProfileClanBadgesProps = {
	userId?: string;
	anonymous?: boolean;
	className?: string;
};

const EMPTY_BADGE_REFS: readonly string[] = [];

const UserProfileClanBadgesBase = ({ userId, anonymous, className }: UserProfileClanBadgesProps) => {
	const effectiveUserId = resolveEffectiveUserId(userId, { anonymous });
	const dispatch = useAppDispatch();
	const profileClanBadges = useAppSelector((state) =>
		effectiveUserId ? selectUserDecorationProfileClanBadges(state, effectiveUserId) : EMPTY_BADGE_REFS
	);
	const byClan = useAppSelector(selectClanBadgesByClan);

	const clanIdsToFetch = useMemo(() => {
		if (!effectiveUserId || profileClanBadges.length === 0) {
			return [];
		}
		const distinct = new Set<string>();
		for (const ref of profileClanBadges) {
			const parsed = parseClanBadgeRef(ref);
			if (parsed) {
				distinct.add(parsed.clanId);
			}
		}
		return Array.from(distinct);
	}, [effectiveUserId, profileClanBadges]);

	useEffect(() => {
		if (clanIdsToFetch.length > 0) {
			dispatch(clanBadgesActions.fetchClanBadges(clanIdsToFetch));
		}
	}, [dispatch, clanIdsToFetch]);

	const badges = useMemo(() => {
		if (!effectiveUserId || profileClanBadges.length === 0) {
			return [];
		}
		const seenRefs = new Set<string>();
		const resolved: ClanBadge[] = [];
		for (const ref of profileClanBadges) {
			if (seenRefs.has(ref)) {
				continue;
			}
			const parsed = parseClanBadgeRef(ref);
			if (!parsed) {
				continue;
			}
			seenRefs.add(ref);
			const clanSet = byClan[parsed.clanId];
			const badge = clanSet?.find((item) => item.id === parsed.badgeId);
			if (badge && badge.name) {
				resolved.push(badge);
			}
		}
		return resolved;
	}, [effectiveUserId, profileClanBadges, byClan]);

	if (badges.length === 0) {
		return null;
	}

	return (
		<div className={className ? `flex flex-wrap items-center gap-1 ${className}` : 'flex flex-wrap items-center gap-1'}>
			{badges.map((badge) => (
				<ClanBadgeChip key={`${badge.clanId}:${badge.id}`} badge={badge} />
			))}
		</div>
	);
};

export const UserProfileClanBadges = memo(UserProfileClanBadgesBase);
