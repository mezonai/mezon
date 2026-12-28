import type { ChannelsEntity, RootState, WriteMessageReactionArgs } from '@mezon/store';
import {
	channelMetaActions,
	channelUsersActions,
	getActiveMode,
	getStore,
	reactionActions,
	selectAllAccount,
	selectAllChannelMembers,
	selectAllEmojiRecent,
	selectChannelById,
	selectCurrentChannel,
	selectLastEmojiRecent,
	selectMemberByIdAndClanId,
	useAppDispatch
} from '@mezon/store';
import { isDMStreamMode, isPublicChannel, isRealClanId, transformPayloadWriteSocket } from '@mezon/utils';
import type { ApiClanEmoji } from 'mezon-js';
import { useCallback, useMemo } from 'react';
import { useSelector } from 'react-redux';
export type UseMessageReactionOption = {
	currentChannelId?: string | null | undefined;
};
interface ChatReactionProps {
	isMobile?: boolean;
	isClanViewMobile?: boolean;
}

// check and fix it

interface ReactionMessageDispatchParams {
	id: string;
	messageId: string;
	emoji_id: string;
	emoji: string;
	count: number;
	message_sender_id: string;
	action_delete: boolean;
	is_public: boolean;
	clanId: string;
	channelId: string;
	isFocusTopicBox?: boolean;
	channelIdOnMessage?: string;
}

const REACTION_EFFECT_TTL = 5000;
const pendingReactionEffects = new Map<string, number>();

const markReactionEffect = (messageId: string, emojiId: string) => {
	const now = Date.now();
	pendingReactionEffects.forEach((markedAt, key) => {
		if (now - markedAt > REACTION_EFFECT_TTL) pendingReactionEffects.delete(key);
	});
	pendingReactionEffects.set(`${messageId}_${emojiId}`, now);
};

export const consumeReactionEffect = (messageId: string, emojiId: string) => {
	const key = `${messageId}_${emojiId}`;
	const markedAt = pendingReactionEffects.get(key);
	if (!markedAt) return false;
	pendingReactionEffects.delete(key);
	return Date.now() - markedAt <= REACTION_EFFECT_TTL;
};

export function useChatReaction({ isMobile = false, isClanViewMobile = undefined }: ChatReactionProps = {}) {
	const dispatch = useAppDispatch();
	const userProfile = useSelector(selectAllAccount);

	const userId = useMemo(() => {
		return userProfile?.user?.id as string;
	}, [userProfile?.user?.id]);

	const userName = useMemo(() => {
		return userProfile?.user?.display_name || userProfile?.user?.username;
	}, [userProfile?.user?.display_name, userProfile?.user?.username]);

	const updateChannelUsers = useCallback(async (currentChannel: ChannelsEntity | null, userIds: string[], clanId: string) => {
		const timestamp = Date.now() / 1000;

		const body = {
			channelId: currentChannel?.channel_id as string,
			channelType: currentChannel?.type,
			userIds,
			clanId
		};

		await dispatch(channelUsersActions.addChannelUsers(body));
		dispatch(
			channelMetaActions.updateBulkChannelMetadata({
				data: [
					{
						id: currentChannel?.channel_id ?? '',
						lastSeenTimestamp: timestamp,
						lastSentTimestamp: timestamp,
						clanId: currentChannel?.clan_id ?? '',
						isMute: false,
						senderId: currentChannel?.last_sent_message?.sender_id ?? ''
					}
				],
				clanId: currentChannel?.clan_id ?? ''
			})
		);
	}, []);

	const addMemberToThread = useCallback(async (userId: string) => {
		const store = getStore();
		const state = store.getState();
		const channel = selectCurrentChannel(state);
		if (!channel || !channel.parent_id || channel.parent_id === '0') return;
		const parentChannel = selectChannelById(state, channel.parent_id);
		const isParentPublic = parentChannel ? isPublicChannel(parentChannel) : !channel.channel_private;
		const membersOfChild = selectAllChannelMembers(state, channel?.id as string);
		const membersOfParent = selectAllChannelMembers(state, channel?.parent_id as string);

		const existingUserIdOfParent =
			membersOfParent?.some((member) => member.id === userId) ||
			Boolean(isParentPublic && channel.clan_id && selectMemberByIdAndClanId(state, channel.clan_id, userId));
		const existingUserIdOfChild = membersOfChild?.some((member) => member.id === userId);
		if (existingUserIdOfParent && !existingUserIdOfChild) {
			await updateChannelUsers(channel, [userId], channel?.clan_id as string);
		}
	}, []);

	const emojiRecentId = useCallback(async (emoji_id: string) => {
		const store = getStore();
		const allEmojiRecent = selectAllEmojiRecent(store.getState());
		const lastEmojiRecent = selectLastEmojiRecent(store.getState() as unknown as RootState);
		if (lastEmojiRecent.emoji_id === emoji_id) {
			return '';
		}
		const foundEmoji = allEmojiRecent.find((emoji) => emoji.id === emoji_id) as ApiClanEmoji & { emoji_recents_id?: string };
		if (foundEmoji) {
			return foundEmoji?.emoji_recents_id || '';
		}
		return '0';
	}, []);

	const reactionMessageDispatch = useCallback(
		async ({
			id,
			messageId,
			emoji_id,
			emoji,
			count,
			message_sender_id,
			action_delete,
			is_public,
			clanId,
			channelId,
			isFocusTopicBox,
			channelIdOnMessage
		}: ReactionMessageDispatchParams) => {
			const mode = getActiveMode(channelId);
			const checkIsClanView = !isDMStreamMode(mode) && isRealClanId(clanId);
			const isClanView = isClanViewMobile !== undefined ? isClanViewMobile : checkIsClanView;

			isClanView && addMemberToThread(userId || '');
			const payload = transformPayloadWriteSocket({
				clanId,
				isPublicChannel: is_public,
				isClanView: isClanView as boolean
			});
			const emoji_recent_id = await emojiRecentId(emoji_id);

			const payloadDispatchReaction: WriteMessageReactionArgs = {
				id,
				clanId,
				channelId,
				mode,
				messageId,
				emoji_id,
				emoji,
				count,
				messageSenderId: message_sender_id,
				actionDelete: action_delete,
				isPublic: payload.is_public,
				userId: userId as string,
				topic_id: isFocusTopicBox ? channelIdOnMessage : '0',
				emoji_recent_id,
				sender_name: userName
			};
			if (!action_delete) markReactionEffect(messageId, emoji_id);
			return dispatch(reactionActions.writeMessageReaction(payloadDispatchReaction)).unwrap();
		},
		[userId, userName, emojiRecentId, addMemberToThread]
	);

	return useMemo(
		() => ({
			reactionMessageDispatch
		}),
		[reactionMessageDispatch]
	);
}
