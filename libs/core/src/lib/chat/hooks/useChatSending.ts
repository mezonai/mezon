import type { RootState } from '@mezon/store';
import {
	getStore,
	messagesActions,
	selectAllAccount,
	selectAllChannelsInAllClans,
	selectAnonymousMode,
	selectChannelDetailById,
	selectCurrentTopicId,
	selectInitTopicMessageId,
	selectMemberClanByUserId,
	selectMessageByMessageId,
	selectSearchChannelById,
	selectTopicAnonymousMode,
	topicsActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { useMezon } from '@mezon/transport';
import type { CalendarExcludedSpan, IExtendedMessage, IMessageSendPayload } from '@mezon/utils';
import {
	EBacktickType,
	MAX_CALENDAR_INTENT_MESSAGE_LENGTH,
	TypeMessage,
	applyTextBankTransfer,
	detectBankTransferInPayload,
	detectCalendarIntentInText,
	extractImageBankTransfer,
	getMessageCreateTimeSeconds,
	hasImageQrFlag,
	isDMStreamMode,
	isDmOrGroupChannelType,
	isRealClanId,
	normalizeCalendarUnixSeconds,
	withBankTransfer,
	withCreateTimeSecondsInUpdateContent,
	withImageQrFlag
} from '@mezon/utils';
import type { ApiChannelDescription, ApiMessageAttachment, ApiMessageMention, ApiMessageRef, ApiSdTopic, ApiSdTopicRequest } from 'mezon-js';
import { ChannelStreamMode } from 'mezon-js';
import React, { useCallback, useMemo, useRef } from 'react';
import { useSelector } from 'react-redux';

export type UseChatSendingOptions = {
	mode: number;
	channelOrDirect: ApiChannelDescription | undefined;
	fromTopic?: boolean;
};

function isDispatchFailed(result: { meta: { requestStatus: string }; payload?: unknown }): boolean {
	return result.meta.requestStatus === 'rejected' || result.payload === false;
}

/** Returns whether message content (parsed object or JSON string) carries a truthy `e2ee` flag. */
function hasE2EEFlag(content: IMessageSendPayload | string | undefined): boolean {
	if (typeof content === 'string') {
		try {
			const parsed = JSON.parse(content) as { e2ee?: unknown } | null;
			return Boolean(parsed?.e2ee);
		} catch {
			return false;
		}
	}
	return Boolean(content?.e2ee);
}

// TODO: separate this hook into 2 hooks for send and edit message
export function useChatSending({ mode, channelOrDirect, fromTopic = false }: UseChatSendingOptions) {
	const dispatch = useAppDispatch();
	const getClanId = channelOrDirect?.clan_id;
	const isClanChannel = !isDMStreamMode(mode) && !isDmOrGroupChannelType(channelOrDirect?.type) && isRealClanId(getClanId);
	const effectiveClanId = isClanChannel ? getClanId : '0';
	const isPublic = !channelOrDirect?.channel_private;
	const channelIdOrDirectId = channelOrDirect?.channel_id;
	const currentTopicId = useSelector(selectCurrentTopicId);

	const userProfile = useSelector(selectAllAccount);

	const profileInTheClan = useAppSelector((state) => selectMemberClanByUserId(state, userProfile?.user?.id ?? ''));
	const priorityAvatar =
		mode === ChannelStreamMode.STREAM_MODE_THREAD || mode === ChannelStreamMode.STREAM_MODE_CHANNEL
			? profileInTheClan?.clan_avatar
				? profileInTheClan?.clan_avatar
				: userProfile?.user?.avatar_url
			: userProfile?.user?.avatar_url;

	const priorityDisplayName = userProfile?.user?.display_name ? userProfile?.user?.display_name : userProfile?.user?.username;
	const priorityNameToShow =
		mode === ChannelStreamMode.STREAM_MODE_THREAD || mode === ChannelStreamMode.STREAM_MODE_CHANNEL
			? profileInTheClan?.clan_nick
				? profileInTheClan?.clan_nick
				: priorityDisplayName
			: priorityDisplayName;

	const currentUserId = userProfile?.user?.id || '';
	const anonymousMode = useSelector((state) => selectAnonymousMode(state, channelOrDirect?.channel_id as string));
	const topicAnonymousMode = useSelector(selectTopicAnonymousMode);
	const isAnonymousSend = isClanChannel && (fromTopic ? !!currentTopicId && topicAnonymousMode : anonymousMode);
	const initTopicMessageId = useSelector(selectInitTopicMessageId);
	const { clientRef, sessionRef } = useMezon();
	const isCreatingTopicRef = useRef(false);

	const createTopic = useCallback(async () => {
		const body: ApiSdTopicRequest = {
			clan_id: getClanId as string,
			channel_id: channelIdOrDirectId as string,
			message_id: initTopicMessageId as string
		};

		const topic = (await dispatch(topicsActions.createTopic(body))).payload as ApiSdTopic;
		return topic;
	}, [channelIdOrDirectId, dispatch, getClanId, initTopicMessageId]);

	const sendMessage = React.useCallback(
		async (
			content: IMessageSendPayload,
			mentions?: Array<ApiMessageMention>,
			attachments?: Array<ApiMessageAttachment>,
			references?: Array<ApiMessageRef>,
			_anonymous?: boolean,
			mentionEveryone?: boolean,
			isMobile?: boolean,
			code?: number,
			ephemeralReceiverId?: string
		) => {
			const moreContent = content;

			addChannelLinkDetails(moreContent);

			if (ephemeralReceiverId) {
				const result = await dispatch(
					messagesActions.sendEphemeralMessage({
						receiverId: ephemeralReceiverId,
						channelId: channelIdOrDirectId ?? '',
						clanId: effectiveClanId,
						mode,
						isPublic,
						content,
						mentions,
						attachments,
						references,
						senderId: currentUserId,
						avatar: priorityAvatar,
						username: priorityNameToShow
					})
				);
				if (isDispatchFailed(result)) {
					return false;
				}
				return;
			}

			if (code === TypeMessage.MessageBuzz && isAnonymousSend) {
				return;
			}

			let outgoingContent = moreContent;
			let outgoingCode = code;
			const hasBankTransfer = Boolean(moreContent?.bk || detectBankTransferInPayload(moreContent, mentions));
			if (
				(outgoingCode === undefined || outgoingCode === TypeMessage.Chat) &&
				typeof moreContent?.t === 'string' &&
				moreContent.t.length < MAX_CALENDAR_INTENT_MESSAGE_LENGTH &&
				moreContent.t.trim().length > 0 &&
				!moreContent.cal &&
				!hasBankTransfer
			) {
				const excludedSpans = buildCalendarExcludedSpans(moreContent, mentions);
				const cal = detectCalendarIntentInText(moreContent.t, excludedSpans);
				if (cal) {
					outgoingContent = { ...moreContent, cal };
					outgoingCode = TypeMessage.CalendarEvent;
				}
			}

			if (fromTopic) {
				if (!currentTopicId) {
					if (isCreatingTopicRef.current) {
						return;
					}
					isCreatingTopicRef.current = true;

					try {
						const topic = (await createTopic()) as ApiSdTopic;
						if (!topic?.id) {
							return false;
						}

						dispatch(topicsActions.setCurrentTopicId(topic.id as string));
						const result = await dispatch(
							topicsActions.handleSendTopic({
								clanId: getClanId as string,
								channelId: channelIdOrDirectId as string,
								mode,
								anonymous: false,
								attachments,
								code: outgoingCode ?? 0,
								content: outgoingContent,
								isMobile,
								isPublic,
								mentionEveryone,
								mentions,
								references,
								topicId: topic?.id as string,
								isFirstTopicMessage: true,
								senderId: currentUserId,
								avatar: priorityAvatar,
								username: priorityNameToShow
							})
						);
						if (isDispatchFailed(result)) {
							return false;
						}
						return;
					} finally {
						isCreatingTopicRef.current = false;
					}
				}

				const result = await dispatch(
					topicsActions.handleSendTopic({
						clanId: getClanId as string,
						channelId: channelIdOrDirectId as string,
						mode,
						anonymous: isClanChannel ? topicAnonymousMode : false,
						attachments,
						code: outgoingCode ?? 0,
						content: outgoingContent,
						isMobile,
						isPublic,
						mentionEveryone: isAnonymousSend ? false : mentionEveryone,
						mentions: isAnonymousSend ? [] : mentions,
						references,
						topicId: currentTopicId as string,
						senderId: currentUserId,
						avatar: priorityAvatar,
						username: priorityNameToShow
					})
				);
				if (isDispatchFailed(result)) {
					return false;
				}
				return;
			}

			const result = await dispatch(
				messagesActions.sendMessage({
					channelId: channelIdOrDirectId ?? '',
					clanId: effectiveClanId,
					mode,
					isPublic,
					content: outgoingContent,
					mentions: isAnonymousSend ? [] : mentions,
					attachments,
					references,
					anonymous: isClanChannel ? anonymousMode : false,
					mentionEveryone: isAnonymousSend ? false : mentionEveryone,
					senderId: currentUserId,
					avatar: priorityAvatar,
					username: priorityNameToShow,
					code: outgoingCode
				})
			);
			if (isDispatchFailed(result)) {
				return false;
			}
		},
		[
			fromTopic,
			dispatch,
			channelIdOrDirectId,
			getClanId,
			isClanChannel,
			effectiveClanId,
			mode,
			isPublic,
			currentUserId,
			priorityAvatar,
			priorityNameToShow,
			currentTopicId,
			createTopic,
			anonymousMode,
			topicAnonymousMode,
			isAnonymousSend
		]
	);

	const sendMessageTyping = React.useCallback(async () => {
		if (!anonymousMode) {
			dispatch(
				messagesActions.sendTypingUser({
					clanId: effectiveClanId,
					channelId: channelIdOrDirectId ?? '0',
					mode,
					isPublic,
					username: priorityNameToShow || '',
					topicId: fromTopic ? currentTopicId || undefined : undefined
				})
			);
		}
	}, [anonymousMode, dispatch, effectiveClanId, channelIdOrDirectId, mode, isPublic, priorityNameToShow, fromTopic, currentTopicId]);

	// Move this function to to a new action of messages slice
	const editSendMessage = React.useCallback(
		async (
			content: IMessageSendPayload,
			messageId: string,
			mentions: ApiMessageMention[],
			attachments?: ApiMessageAttachment[],
			hide_editted?: boolean,
			topic_id?: string,
			isTopic?: boolean
		) => {
			const session = sessionRef.current;
			const client = clientRef.current;
			if (!client || !session || !channelOrDirect) {
				throw new Error('Client is not initialized');
			}
			const finalTopicId = topic_id || (isTopic ? currentTopicId || '0' : '0');
			const messageLookupChannelId = finalTopicId !== '0' ? finalTopicId : (channelIdOrDirectId ?? '');
			const existingMessage = selectMessageByMessageId(getStore().getState(), messageLookupChannelId, messageId);
			if (TypeMessage.SendToken !== undefined && existingMessage?.code === TypeMessage.SendToken) {
				return false;
			}
			const isAttachmentFieldUpdate = attachments !== undefined;
			const hasExistingAttachments = (existingMessage?.attachments?.length ?? 0) > 0;
			const messageCreateTimeSeconds = getMessageCreateTimeSeconds(existingMessage ?? {});

			const { cal: _staleCal, ...contentWithoutCal } = content;
			let trimContent: IMessageSendPayload = {
				...contentWithoutCal,
				t: content.t?.trim()
			};
			addChannelLinkDetails(trimContent);
			trimContent = applyTextBankTransfer(trimContent, mentions);
			const hasBankTransfer = Boolean((trimContent as Record<string, unknown>)?.bk);
			const isE2EEMessage = Boolean(trimContent?.e2ee) || hasE2EEFlag(existingMessage?.content) || Boolean(channelOrDirect?.e2ee);
			const canDetectCalendarOnEdit =
				!existingMessage ||
				existingMessage.code === undefined ||
				existingMessage.code === TypeMessage.Chat ||
				existingMessage.code === TypeMessage.ChatUpdate ||
				existingMessage.code === TypeMessage.CalendarEvent;
			if (
				!isE2EEMessage &&
				canDetectCalendarOnEdit &&
				!hasBankTransfer &&
				trimContent.t &&
				trimContent.t.length < MAX_CALENDAR_INTENT_MESSAGE_LENGTH
			) {
				const excludedSpans = buildCalendarExcludedSpans(trimContent, mentions);
				const anchorSeconds = normalizeCalendarUnixSeconds(messageCreateTimeSeconds);
				const anchorDate = anchorSeconds > 0 ? new Date(anchorSeconds * 1000) : new Date();
				const cal = detectCalendarIntentInText(trimContent.t, excludedSpans, anchorDate);
				if (cal) {
					trimContent = { ...trimContent, cal };
				}
			}
			if (hasExistingAttachments && !isAttachmentFieldUpdate) {
				trimContent = withCreateTimeSecondsInUpdateContent(trimContent, messageCreateTimeSeconds);
				if (hasImageQrFlag(existingMessage?.content)) {
					trimContent = withImageQrFlag(trimContent);
					const imageBk = trimContent.e2ee ? undefined : extractImageBankTransfer(existingMessage?.content, existingMessage?.mentions);
					if (imageBk) {
						trimContent = withBankTransfer(trimContent, imageBk);
					}
				}
			}
			const updateAttachments = isAttachmentFieldUpdate ? attachments : undefined;
			try {
				await client.updateChannelMessage(
					session,
					effectiveClanId,
					channelIdOrDirectId ?? '0',
					mode,
					isPublic,
					messageId || '0',
					JSON.stringify(trimContent),
					mentions,
					updateAttachments,
					messageCreateTimeSeconds,
					hide_editted,
					finalTopicId,
					!!isTopic
				);
			} catch (e) {
				console.error(e);
			}
		},
		[sessionRef, clientRef, channelOrDirect, dispatch, effectiveClanId, channelIdOrDirectId, mode, isPublic, currentTopicId]
	);

	return useMemo(
		() => ({
			sendMessage,
			sendMessageTyping,
			editSendMessage,
			isAnonymousSend
		}),
		[sendMessage, sendMessageTyping, editSendMessage, isAnonymousSend]
	);
}

function findLinkedChannel(state: RootState, channelId: string): ApiChannelDescription | null | undefined {
	const clans = selectAllChannelsInAllClans(state);
	for (const clanId in clans) {
		const channel = clans[clanId]?.entities?.entities?.[channelId];
		if (channel) return channel;
	}
	return selectSearchChannelById(state, channelId) || selectChannelDetailById(state, channelId);
}

function channelLinkDetails(channel: ApiChannelDescription | null | undefined) {
	if (
		!channel?.channel_id ||
		isDmOrGroupChannelType(channel.type) ||
		!isRealClanId(channel.clan_id) ||
		!channel.channel_label ||
		channel.channel_private
	)
		return undefined;
	return {
		clanId: channel.clan_id,
		channelLabel: channel.channel_label,
		channelId: channel.channel_id,
		...(channel.type !== undefined && { channelType: channel.type }),
		...(channel.parent_id && channel.parent_id !== '0' && { parentId: channel.parent_id })
	};
}

function addChannelLinkDetails(content: IMessageSendPayload) {
	if (!content.t || (!content.mk?.length && !content.hg?.length)) return;
	const text = content.t;
	const state = getStore().getState() as RootState;
	if (content.mk?.length) {
		content.mk = content.mk.map((item) => {
			const channelId = isValidChatChannel(text.slice(item.s, item.e));
			const details = channelId ? channelLinkDetails(findLinkedChannel(state, channelId)) : undefined;
			return details ? { ...item, ...details } : item;
		});
	}
	if (content.hg?.length) {
		content.hg = content.hg.map((item) => {
			const details = item.channelId ? channelLinkDetails(findLinkedChannel(state, item.channelId)) : undefined;
			return details ? { ...item, ...details } : item;
		});
	}
}

function isValidChatChannel(link: string) {
	const pattern = 'chat/clans/';
	const patternPos = link.indexOf(pattern);
	if (patternPos === -1) return false;

	const clanStart = patternPos + pattern.length;

	if (link.length < clanStart + 19 + 10 + 19) return false;

	const clanId = link.substring(clanStart, clanStart + 19);
	if (isNaN(Number(clanId))) return false;

	const channelsKeyword = '/channels/';
	const channelsStart = clanStart + 19;
	for (let k = 0; k < channelsKeyword.length; k++) {
		if (link[channelsStart + k] !== channelsKeyword[k]) return false;
	}

	const channelIdStart = channelsStart + channelsKeyword.length;
	const channelId = link.substring(channelIdStart, channelIdStart + 19);
	if (isNaN(Number(channelId))) return false;

	return channelId;
}

const EXCLUDED_CALENDAR_MARKDOWN_TYPES = new Set<string>([
	EBacktickType.TRIPLE,
	EBacktickType.SINGLE,
	EBacktickType.PRE,
	EBacktickType.CODE,
	'code',
	EBacktickType.LINK,
	EBacktickType.VOICE_LINK,
	EBacktickType.LINKYOUTUBE,
	EBacktickType.LINKFACEBOOK,
	EBacktickType.LINKTIKTOK,
	EBacktickType.OGP_PREVIEW,
	EBacktickType.SPOILER
]);

function appendExcludedSpans(spans: CalendarExcludedSpan[], items?: ReadonlyArray<{ s?: number; e?: number }>) {
	if (!items?.length) return;
	for (const item of items) {
		if (typeof item?.s === 'number' && typeof item?.e === 'number' && item.e > item.s) {
			spans.push([item.s, item.e]);
		}
	}
}

function buildCalendarExcludedSpans(content: IMessageSendPayload, mentions?: Array<ApiMessageMention>): CalendarExcludedSpan[] {
	const spans: CalendarExcludedSpan[] = [];
	if (content.mk?.length) {
		for (const item of content.mk) {
			if (
				(!item.type || EXCLUDED_CALENDAR_MARKDOWN_TYPES.has(item.type)) &&
				typeof item.s === 'number' &&
				typeof item.e === 'number' &&
				item.e > item.s
			) {
				spans.push([item.s, item.e]);
			}
		}
	}
	appendExcludedSpans(spans, content.lk);
	appendExcludedSpans(spans, content.vk);
	appendExcludedSpans(spans, content.pre);
	appendExcludedSpans(spans, content.hg);
	appendExcludedSpans(spans, content.ej);
	appendExcludedSpans(spans, mentions);
	appendExcludedSpans(spans, (content as IExtendedMessage).mentions);
	return spans;
}
