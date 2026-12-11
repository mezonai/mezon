export interface RosterMissedAuthorGateInput {
	isFooterProfile?: boolean;
	isDM?: boolean;
	hasRosterMember: boolean;
	isRosterCapped: boolean;
	userId?: string;
	messageSenderId?: string;
	checkAnonymous?: boolean;
	isUserRemoved?: boolean;
	isBlocked?: boolean;
	currentUserId?: string;
}

export interface RosterMissedAuthorMessageMeta {
	clan_nick?: string;
	display_name?: string;
	username?: string;
	clan_avatar?: string;
	avatar?: string;
}

export interface RosterMissedAuthorDmMeta {
	displayName?: string;
	avatar?: string;
}

export const isRosterMissedMessageAuthor = ({
	isFooterProfile,
	isDM,
	hasRosterMember,
	isRosterCapped,
	userId,
	messageSenderId,
	checkAnonymous,
	isUserRemoved,
	isBlocked,
	currentUserId
}: RosterMissedAuthorGateInput): boolean => {
	if (isFooterProfile || isDM || hasRosterMember || !isRosterCapped || checkAnonymous || isUserRemoved || isBlocked) {
		return false;
	}
	if (!userId || userId === '0') {
		return false;
	}
	if (!messageSenderId || userId !== messageSenderId) {
		return false;
	}
	if (currentUserId && userId === currentUserId) {
		return false;
	}
	return true;
};

export const getRosterMissedAuthorDmMeta = (message?: RosterMissedAuthorMessageMeta): RosterMissedAuthorDmMeta => {
	const displayName = message?.clan_nick || message?.display_name || message?.username || undefined;
	const avatar = message?.clan_avatar || message?.avatar || undefined;
	return {
		displayName,
		avatar
	};
};
