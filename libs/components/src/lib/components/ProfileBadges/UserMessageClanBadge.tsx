import { selectUserMessageClanBadge, useAppSelector } from '@mezon/store';
import { memo } from 'react';
import { ClanBadgeChip } from './ClanBadgeChip';
import { ProNameBadge } from './ProfileBadges';
import { resolveEffectiveUserId } from './useUserDecor';

export type UserMessageClanBadgeProps = {
	userId?: string;
	anonymous?: boolean;
	className?: string;
};

const UserMessageClanBadgeBase = ({ userId, anonymous, className }: UserMessageClanBadgeProps) => {
	const effectiveUserId = resolveEffectiveUserId(userId, { anonymous });
	const badge = useAppSelector((state) => (effectiveUserId ? selectUserMessageClanBadge(state, effectiveUserId) : null));

	if (badge === undefined) {
		return null;
	}

	if (badge) {
		return <ClanBadgeChip badge={badge} className={className} />;
	}

	return <ProNameBadge userId={userId} anonymous={anonymous} className={className} />;
};

export const UserMessageClanBadge = memo(UserMessageClanBadgeBase);
