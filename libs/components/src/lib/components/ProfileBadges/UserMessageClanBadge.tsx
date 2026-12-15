import {
	clanBadgesActions,
	selectAreClanBadgesFetched,
	selectUserMessageBadgeClanId,
	selectUserMessageClanBadge,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { memo, useEffect } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';
import { ProNameBadge } from './ProfileBadges';
import { resolveEffectiveUserId } from './useUserDecor';

export type UserMessageClanBadgeProps = {
	userId?: string;
	anonymous?: boolean;
	className?: string;
};

const WornClanBadge = ({ userId, clanId, className }: { userId: string; clanId: string; className?: string }) => {
	const dispatch = useAppDispatch();
	const badge = useAppSelector((state) => selectUserMessageClanBadge(state, userId));
	const areBadgesFetched = useAppSelector((state) => selectAreClanBadgesFetched(state, clanId));

	useEffect(() => {
		dispatch(clanBadgesActions.requestClanBadgesInView(clanId));
	}, [dispatch, clanId, areBadgesFetched]);

	if (badge === undefined) {
		return null;
	}

	return badge ? <ClanBadgeChip badge={badge} className={className} /> : <ProNameBadge userId={userId} className={className} />;
};

const UserMessageClanBadgeBase = ({ userId, anonymous, className }: UserMessageClanBadgeProps) => {
	const effectiveUserId = resolveEffectiveUserId(userId, { anonymous });
	const clanId = useAppSelector((state) => selectUserMessageBadgeClanId(state, effectiveUserId));

	if (effectiveUserId && clanId) {
		return <WornClanBadge userId={effectiveUserId} clanId={clanId} className={className} />;
	}

	return <ProNameBadge userId={userId} anonymous={anonymous} className={className} />;
};

export const UserMessageClanBadge = memo(UserMessageClanBadgeBase);
