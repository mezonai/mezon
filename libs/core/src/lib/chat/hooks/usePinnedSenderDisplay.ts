import { selectChannelMemberEntitiesByChannelId, selectMemberByGroupId, useAppSelector } from '@mezon/store';
import { NX_CHAT_APP_ANNONYMOUS_USER_ID } from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import { useMemo } from 'react';
import { useGetPriorityNameFromUserClan } from './useGetPriorityNameFromUserClan';
import { getShowName } from './useShowName';

export type PinnedSenderMessageSnapshot = {
	clan_nick?: string;
	display_name?: string;
	username?: string;
	clan_avatar?: string;
	avatar?: string;
};

export type UsePinnedSenderDisplayOptions = {
	senderId: string;
	channelId?: string;
	mode?: number;
	message?: PinnedSenderMessageSnapshot | null;
	pinAvatar?: string;
	pinUsername?: string;
	isAnonymous?: boolean;
};

export function usePinnedSenderDisplay({
	senderId,
	channelId = '',
	mode,
	message,
	pinAvatar,
	pinUsername,
	isAnonymous: isAnonymousOverride
}: UsePinnedSenderDisplayOptions) {
	const { priorityAvatar, namePriority, isAnonymous: isAnonymousSender } = useGetPriorityNameFromUserClan(senderId);
	const isGroup = mode === ChannelStreamMode.STREAM_MODE_GROUP;
	const isDirectMode = mode === ChannelStreamMode.STREAM_MODE_DM || isGroup;
	const isAnonymous = isAnonymousOverride ?? (isAnonymousSender || senderId === NX_CHAT_APP_ANNONYMOUS_USER_ID);

	const directMembers = useAppSelector((state) => (isDirectMode && channelId ? selectMemberByGroupId(state, channelId) : undefined));
	const directUser = useMemo(() => directMembers?.find((item) => String(item.id) === senderId)?.user, [directMembers, senderId]);
	const directName = directUser?.display_name || directUser?.username || '';
	const groupAvatar = isGroup ? directUser?.avatar_url : undefined;

	const channelMemberEntities = useAppSelector((state) =>
		!isDirectMode && !isAnonymous && channelId ? selectChannelMemberEntitiesByChannelId(state, channelId) : undefined
	);
	const channelMember = senderId ? channelMemberEntities?.[senderId] : undefined;
	const channelMemberName = channelMember?.clan_nick || '';
	const channelMemberAvatar = channelMember?.clan_avatar || '';

	const displayName = useMemo(() => {
		const nameFromMessage = getShowName(message?.clan_nick ?? '', message?.display_name ?? '', message?.username ?? '', senderId) || '';

		if (isDirectMode) {
			return nameFromMessage || directName || namePriority || pinUsername || '';
		}

		if (isAnonymous) {
			return nameFromMessage || namePriority || pinUsername || '';
		}

		return message?.clan_nick || namePriority || channelMemberName || pinUsername || message?.display_name || message?.username || '';
	}, [
		message?.clan_nick,
		message?.display_name,
		message?.username,
		senderId,
		isDirectMode,
		isAnonymous,
		directName,
		namePriority,
		channelMemberName,
		pinUsername
	]);

	const displayAvatar = useMemo(() => {
		if (isAnonymous) {
			return message?.avatar || '';
		}
		if (isDirectMode) {
			return groupAvatar || priorityAvatar || message?.avatar || pinAvatar || '';
		}
		return priorityAvatar || message?.clan_avatar || channelMemberAvatar || pinAvatar || message?.avatar || '';
	}, [isAnonymous, isDirectMode, groupAvatar, message?.avatar, message?.clan_avatar, pinAvatar, priorityAvatar, channelMemberAvatar]);

	return {
		displayName,
		displayAvatar,
		isAnonymous
	};
}
