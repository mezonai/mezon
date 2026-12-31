import {
	getStore,
	getUsersClanState,
	selectAllAccount,
	selectClanMemberByClanId,
	selectClanRosterCapped,
	selectCurrentClanId,
	selectMemberByIdAndClanId,
	selectStreamMembersByChannelId
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import type { VoiceReactionSend } from 'mezon-js';
import { useCallback, useEffect, useRef } from 'react';
import {
	MAX_STREAM_COMMENT_LENGTH,
	canAcceptLiveCommentSender,
	findMemberInAnyLoadedClan,
	formatStreamCommentToken,
	isClanRosterLoaded,
	parseStreamCommentToken,
	resolveLiveCommentSender
} from './liveCommentSender';
import { useLiveCommentQueue } from './useLiveCommentQueue';
import { subscribeVoiceReaction } from './voiceReactionFanout';

const EMOJI_THROTTLE_MS = 150;

export const useStreamComments = (channelId: string, clanId?: string) => {
	const { clientRef, sessionRef } = useMezon();
	const lastEmojiSentRef = useRef(0);
	const { comments, hidden, hasUnseen, add, hide, show, toggle, reset } = useLiveCommentQueue();

	useEffect(() => {
		reset();
	}, [channelId, reset]);

	useEffect(() => {
		const currentSocket = clientRef.current;
		if (!currentSocket || !channelId || channelId === '0') return;

		return subscribeVoiceReaction(currentSocket, (message: VoiceReactionSend) => {
			if (message.channel_id !== channelId) return;
			const firstToken = message.emojis?.[0];
			const content = parseStreamCommentToken(firstToken);
			if (!content) return;

			const state = getStore().getState();
			const senderId = typeof message.sender_id === 'string' ? message.sender_id.trim() : '';
			const resolvedClanId = clanId && clanId !== '0' ? clanId : selectCurrentClanId(state) || '';
			const hasClanId = Boolean(resolvedClanId && resolvedClanId !== '0');
			const clanRoster = hasClanId ? selectClanMemberByClanId(state, resolvedClanId) : undefined;
			const rosterLoaded = isClanRosterLoaded(clanRoster);
			const rosterCapped = hasClanId ? selectClanRosterCapped(state, resolvedClanId) : false;
			const clanMember = hasClanId ? selectMemberByIdAndClanId(state, resolvedClanId, senderId) : null;
			if (!canAcceptLiveCommentSender({ userId: senderId, inClanRoster: Boolean(clanMember), rosterLoaded, rosterCapped })) return;

			const account = selectAllAccount(state);
			const fallbackMember = clanMember
				? null
				: (findMemberInAnyLoadedClan(getUsersClanState(state)?.byClans, senderId, resolvedClanId) ??
					(account?.user?.id === senderId ? { user: account.user } : null));
			const streamMember = clanMember ? undefined : selectStreamMembersByChannelId(state, channelId).find((item) => item.user_id === senderId);
			const fallbackName = streamMember?.user_name || streamMember?.participant;
			const sender = resolveLiveCommentSender({
				userId: senderId,
				clanMember,
				rosterLoaded,
				rosterCapped,
				fallbackMember,
				fallbackName,
				fallbackAvatar: streamMember?.user_avatar
			});
			if (!sender) return;

			add({
				senderId: sender.userId,
				name: sender.name,
				avatar: sender.avatar,
				content
			});
		});
	}, [add, channelId, clanId, clientRef]);

	const sendComment = useCallback(
		async (rawText: string): Promise<boolean> => {
			const token = formatStreamCommentToken(rawText, MAX_STREAM_COMMENT_LENGTH);
			const client = clientRef.current;
			const session = sessionRef.current;
			if (!token || !channelId || channelId === '0' || !client || !session) return false;
			try {
				await client.writeVoiceReaction(session, [token], channelId);
				return true;
			} catch (error) {
				console.error('Failed to send stream comment:', error);
				return false;
			}
		},
		[channelId, clientRef, sessionRef]
	);

	const sendEmoji = useCallback(
		async (emojiId: string): Promise<boolean> => {
			const trimmedEmojiId = emojiId.trim();
			const client = clientRef.current;
			const session = sessionRef.current;
			if (!trimmedEmojiId || !channelId || channelId === '0' || !client || !session) return false;
			const now = Date.now();
			if (now - lastEmojiSentRef.current < EMOJI_THROTTLE_MS) return false;
			lastEmojiSentRef.current = now;
			try {
				await client.writeVoiceReaction(session, [trimmedEmojiId], channelId);
				return true;
			} catch (error) {
				console.error('Failed to send stream emoji:', error);
				return false;
			}
		},
		[channelId, clientRef, sessionRef]
	);

	return {
		comments,
		hidden,
		hasUnseen,
		hide,
		show,
		toggle,
		reset,
		sendComment,
		sendEmoji
	};
};
