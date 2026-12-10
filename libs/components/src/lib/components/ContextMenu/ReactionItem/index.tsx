import { useAuth, useChatReaction, useSettingFooter } from '@mezon/core';
import { selectCurrentChannelId, selectCurrentChannelParentId, selectCurrentChannelPrivate, selectEmojiSrcById, useAppSelector } from '@mezon/store';
import type { IMessageWithUser } from '@mezon/utils';
import { EUserSettings, getSrcEmoji, isPublicChannel } from '@mezon/utils';
import type { MouseEvent, PointerEvent } from 'react';
import { memo, useCallback, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { EmojiImage } from './EmojiImage';

interface IReactionItem {
	emojiShortCode: string;
	emojiId: string;
	messageId: string;
	isOption: boolean;
	isAddReactionPanel?: boolean;
	message: IMessageWithUser;
	isTopic: boolean;
	className?: string;
	openSettingOnLongPress?: boolean;
}

const LONG_PRESS_DELAY = 500;

const ReactionItem: React.FC<IReactionItem> = ({
	emojiShortCode,
	emojiId,
	messageId,
	isOption,
	isAddReactionPanel,
	message,
	isTopic,
	className,
	openSettingOnLongPress
}) => {
	const { reactionMessageDispatch } = useChatReaction();
	const emojiSrc = useAppSelector((state) => selectEmojiSrcById(state, emojiId));
	const getUrl = getSrcEmoji(emojiId, emojiSrc);
	const { userProfile } = useAuth();

	// Select individual channel properties to avoid unnecessary rerenders
	const currentChannelObjectId = useSelector(selectCurrentChannelId);
	const currentChannelParentId = useSelector(selectCurrentChannelParentId);
	const currentChannelPrivate = useSelector(selectCurrentChannelPrivate);

	const handleClickEmoji = useCallback(async () => {
		await reactionMessageDispatch({
			id: emojiId,
			messageId,
			emoji_id: emojiId,
			emoji: emojiShortCode,
			count: 1,
			message_sender_id: (message.sender_id || userProfile?.user?.id) ?? '',
			action_delete: false,
			is_public: isPublicChannel({ parent_id: currentChannelParentId, channel_private: currentChannelPrivate }),
			clanId: message?.clan_id ?? '',
			channelId: isTopic ? currentChannelObjectId || '' : (message?.channel_id ?? ''),
			isFocusTopicBox: isTopic,
			channelIdOnMessage: message?.channel_id
		});
	}, [
		reactionMessageDispatch,
		message,
		emojiId,
		messageId,
		emojiShortCode,
		userProfile,
		currentChannelParentId,
		currentChannelPrivate,
		currentChannelObjectId,
		isTopic
	]);

	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab } = useSettingFooter();
	const longPressTimerRef = useRef<ReturnType<typeof setTimeout>>();
	const isLongPressedRef = useRef(false);

	const cancelLongPress = useCallback(() => clearTimeout(longPressTimerRef.current), []);

	useEffect(() => cancelLongPress, [cancelLongPress]);

	const handlePointerDown = useCallback(
		(event: PointerEvent) => {
			isLongPressedRef.current = false;
			clearTimeout(longPressTimerRef.current);
			if (event.button !== 0) return;
			longPressTimerRef.current = setTimeout(() => {
				isLongPressedRef.current = true;
				setIsShowSettingFooterInitTab(EUserSettings.CHAT);
				setIsShowSettingFooterStatus(true);
			}, LONG_PRESS_DELAY);
		},
		[setIsShowSettingFooterInitTab, setIsShowSettingFooterStatus]
	);

	const handleClick = useCallback(
		(event: MouseEvent) => {
			if (isLongPressedRef.current) {
				isLongPressedRef.current = false;
				event.stopPropagation();
				return;
			}
			handleClickEmoji();
		},
		[handleClickEmoji]
	);

	return (
		<div
			onClick={handleClick}
			onPointerDown={openSettingOnLongPress ? handlePointerDown : undefined}
			onPointerUp={openSettingOnLongPress ? cancelLongPress : undefined}
			onPointerLeave={openSettingOnLongPress ? cancelLongPress : undefined}
			onPointerCancel={openSettingOnLongPress ? cancelLongPress : undefined}
			className={
				className ??
				(isOption
					? 'h-full w-8 p-1 shadow-sm cursor-pointer rounded-lg transform hover:scale-110 transition-transform duration-100 flex items-center justify-center flex-shrink-0'
					: `${isAddReactionPanel ? 'w-5' : 'w-10 h-10 rounded-full flex justify-center items-center  '} cursor-pointer`)
			}
		>
			<EmojiImage src={getUrl} emojiShortCode={emojiShortCode} draggable="false" className="w-5 h-5 flex-shrink-0" />
		</div>
	);
};

export default memo(ReactionItem);
