import { selectUserMessageBadgeClanId, selectUserMessageClanBadge, useAppSelector } from '@mezon/store';
import { memo } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';
import { ProNameBadge } from './ProfileBadges';
import { useClanBadgesInView } from './useClanBadgesInView';
import { resolveEffectiveUserId } from './useUserDecor';

export type UserMessageClanBadgeProps = {
	userId?: string;
	anonymous?: boolean;
	className?: string;
};

const WornClanBadge = ({ userId, clanId, className }: { userId: string; clanId: string; className?: string }) => {
	const badge = useAppSelector((state) => selectUserMessageClanBadge(state, userId));
	useClanBadgesInView([clanId]);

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
