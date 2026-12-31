import type { MessageContextMenuProps } from '@mezon/components';
import { ChannelMessageOpt, ChatWelcome, MessageWithSystem, MessageWithUser, OnBoardWelcome, UnreadMessageBreak } from '@mezon/components';
import type { MessagesEntity } from '@mezon/store';
import type { ObserveFn, UsersClanEntity } from '@mezon/utils';
import { TIME_COMBINE_SECOND, TypeMessage } from '@mezon/utils';
import { isSameDay } from 'date-fns';
import { ChannelStreamMode } from 'mezon-js';
import React, { memo, useCallback } from 'react';

export type MessageProps = {
	channelId: string;
	messageId: string;
	nextMessageId?: string;
	mode: number;
	isHighlight?: boolean;
	channelLabel: string;
	avatarDM?: string;
	username?: string;
	isPrivate?: number;
	index: number;
	checkMessageTargetToMoved?: boolean;
	messageReplyHighlight?: boolean;
	message: MessagesEntity;
	previousMessage: MessagesEntity;
	isTopic?: boolean;
	canSendMessage: boolean;
	wrapperClassName?: string;
	user: UsersClanEntity;
	observeIntersectionForLoading?: ObserveFn;
	showMessageContextMenu: (
		event: React.MouseEvent<HTMLElement>,
		messageId: string,
		mode: ChannelStreamMode,
		isTopic: boolean,
		props?: Partial<MessageContextMenuProps>
	) => void;
	isSelected?: boolean;
	isEditing?: boolean;
	shouldShowUnreadBreak?: boolean;
	isQuickReactionTarget?: boolean;
};

export type MessageRef = {
	scrollIntoView: (options?: ScrollIntoViewOptions) => void;
	messageId: string;
	index: number;
};

type ChannelMessageComponent = React.FC<MessageProps> & {
	Skeleton?: () => JSX.Element;
};

export const ChannelMessage: ChannelMessageComponent = ({
	messageId,
	channelId,
	mode,
	channelLabel,
	isHighlight,
	avatarDM,
	username,
	isPrivate,
	nextMessageId,
	checkMessageTargetToMoved,
	messageReplyHighlight,
	message,
	previousMessage,
	isTopic = false,
	canSendMessage,
	user,
	observeIntersectionForLoading,
	showMessageContextMenu,
	isSelected,
	isEditing,
	shouldShowUnreadBreak,
	isQuickReactionTarget
}: Readonly<MessageProps>) => {
	const isSameUser =
		message?.user?.id === previousMessage?.user?.id &&
		(message?.user?.id !== process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID || message.username === previousMessage.username);
	const isTimeGreaterThan60Minutes =
		!!message?.create_time_seconds && message.create_time_seconds - (previousMessage?.create_time_seconds || 0) < TIME_COMBINE_SECOND;
	const isDifferentDay =
		!!message?.create_time_seconds &&
		!!previousMessage?.create_time_seconds &&
		!isSameDay(new Date(message.create_time_seconds * 1000), new Date(previousMessage?.create_time_seconds * 1000));

	const isCombine = isSameUser && isTimeGreaterThan60Minutes;
	const handleContextMenu = useCallback(
		(event: React.MouseEvent<HTMLElement>, props?: Partial<MessageContextMenuProps>) => {
			showMessageContextMenu(event, messageId, mode, isTopic as boolean, props);
		},
		[showMessageContextMenu, messageId, mode, isTopic]
	);

	const mess = (() => {
		if (typeof message.content === 'object' && typeof (message.content as Record<string, unknown>)?.id === 'string') {
			return message.content;
		}
		return message;
	})();

	const isChannelThreadDmGroup =
		mode === ChannelStreamMode.STREAM_MODE_CHANNEL ||
		mode === ChannelStreamMode.STREAM_MODE_THREAD ||
		mode === ChannelStreamMode.STREAM_MODE_DM ||
		mode === ChannelStreamMode.STREAM_MODE_GROUP;

	const popup = useCallback(() => {
		return (
			<ChannelMessageOpt
				message={message}
				handleContextMenu={handleContextMenu}
				isCombine={isCombine}
				mode={mode}
				isDifferentDay={isDifferentDay}
				hasPermission={isChannelThreadDmGroup || (!isTopic ? !!canSendMessage : true)}
				isTopic={isTopic}
				canSendMessage={canSendMessage}
			/>
		);
	}, [message, handleContextMenu, isCombine, mode]);

	const isMessageSystem =
		message?.code === TypeMessage.Welcome ||
		message?.code === TypeMessage.UpcomingEvent ||
		message?.code === TypeMessage.CreateThread ||
		message?.code === TypeMessage.DeleteThread ||
		message?.code === TypeMessage.CreatePin ||
		message?.code === TypeMessage.AuditLog;

	const isMessageIndicator = message.code === TypeMessage.Indicator;

	return (
		<>
			{shouldShowUnreadBreak && <UnreadMessageBreak key={`unread-${messageId}`} />}
			{isMessageIndicator && mode === ChannelStreamMode.STREAM_MODE_CHANNEL ? (
				<>
					<OnBoardWelcome nextMessageId={nextMessageId} />
					{isMessageIndicator ? (
						<ChatWelcome isPrivate={isPrivate} key={messageId} name={channelLabel} avatarDM={avatarDM} username={username} mode={mode} />
					) : null}
				</>
			) : isMessageIndicator ? (
				<ChatWelcome isPrivate={isPrivate} key={messageId} name={channelLabel} avatarDM={avatarDM} username={username} mode={mode} />
			) : isMessageSystem ? (
				<MessageWithSystem
					message={mess}
					mode={mode}
					popup={popup}
					onContextMenu={handleContextMenu}
					showDivider={isDifferentDay}
					isTopic={isTopic}
				/>
			) : (
				<MessageWithUser
					allowDisplayShortProfile={true}
					message={mess}
					mode={mode}
					isEditing={isEditing}
					isHighlight={isHighlight}
					popup={popup}
					channelId={channelId}
					onContextMenu={handleContextMenu}
					isCombine={isCombine}
					showDivider={isDifferentDay}
					checkMessageTargetToMoved={checkMessageTargetToMoved}
					messageReplyHighlight={messageReplyHighlight}
					isTopic={isTopic}
					observeIntersectionForLoading={observeIntersectionForLoading}
					user={user}
					isSelected={isSelected}
					previousMessage={previousMessage}
					allowTranslation={true}
					isQuickReactionTarget={isQuickReactionTarget}
				/>
			)}
		</>
	);
};

export const MemorizedChannelMessage = memo(ChannelMessage, (prev, curr) => {
	return (
		prev.messageId + prev?.message?.update_time === curr.messageId + curr?.message?.update_time &&
		prev.channelId === curr.channelId &&
		prev.messageReplyHighlight === curr.messageReplyHighlight &&
		prev.checkMessageTargetToMoved === curr.checkMessageTargetToMoved &&
		prev.previousMessage?.id === curr.previousMessage?.id &&
		prev.message?.code === curr.message?.code &&
		prev.message?.references?.[0]?.content === curr.message?.references?.[0]?.content &&
		prev.message?.references?.[0]?.message_ref_id === curr.message?.references?.[0]?.message_ref_id &&
		prev.avatarDM === curr.avatarDM &&
		prev.channelLabel === curr.channelLabel &&
		prev.isHighlight === curr.isHighlight &&
		prev.isSelected === curr.isSelected &&
		prev.isEditing === curr.isEditing &&
		prev.message?.isError === curr.message?.isError &&
		prev.shouldShowUnreadBreak === curr.shouldShowUnreadBreak &&
		prev.isQuickReactionTarget === curr.isQuickReactionTarget
	);
});

MemorizedChannelMessage.displayName = 'MemorizedChannelMessage';
