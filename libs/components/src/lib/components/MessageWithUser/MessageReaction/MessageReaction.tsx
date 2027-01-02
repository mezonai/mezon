import { useIdleRender, useQuickReactionEmoji } from '@mezon/core';
import {
	quickReactionActions,
	selectBanMeInChannel,
	selectIsQuickReactionEnabled,
	selectMessageByMessageId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { EmojiDataOptionals, IMessageWithUser } from '@mezon/utils';
import type { CSSProperties } from 'react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactionItem from '../../ContextMenu/ReactionItem';
import ItemEmoji, { REACTION_POP_KEYFRAMES } from './ItemEmoji';
import ItemEmojiSkeleton from './ItemEmojiSkeleton';
import ReactionBottom from './ReactionBottom';

type MessageReactionProps = {
	message: IMessageWithUser;
	isTopic: boolean;
	isQuickReactionTarget?: boolean;
};

const QUICK_REACTION_BURST = Array.from({ length: 8 }, (_, index) => {
	const angle = (index * Math.PI) / 4 - Math.PI / 2;
	const distance = index % 2 ? 20 : 28;
	return { x: Math.round(Math.cos(angle) * distance), y: Math.round(Math.sin(angle) * distance) };
});

type QuickReactionProps = {
	message: IMessageWithUser;
	isTopic: boolean;
	reactions?: EmojiDataOptionals[];
};

export const QuickReaction = ({ message, isTopic, reactions }: QuickReactionProps) => {
	const quickReaction = useQuickReactionEmoji();
	const isBanned = useAppSelector((state) => selectBanMeInChannel(state, message.channel_id));
	const isEnabled = useAppSelector(selectIsQuickReactionEnabled);
	const popRef = useRef<HTMLSpanElement>(null);
	const imageRef = useRef<HTMLImageElement>(null);
	const [burst, setBurst] = useState<{ key: number; src: string; left: number; top: number } | null>(null);
	const dispatch = useAppDispatch();

	useEffect(() => {
		dispatch(quickReactionActions.fetchQuickReactionSetting());
	}, [dispatch]);

	if (!quickReaction?.id || isBanned || !isEnabled) {
		return null;
	}

	const isReacted = !!reactions?.some(({ emojiId }) => emojiId === quickReaction.id);

	const handleClick = (event: React.MouseEvent<HTMLElement>) => {
		event.stopPropagation();
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		popRef.current?.animate(REACTION_POP_KEYFRAMES, { duration: 420, easing: 'ease-out' });
		const image = imageRef.current;
		if (!image?.naturalWidth) return;
		const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = event.currentTarget;
		setBurst({
			key: Date.now(),
			src: image.currentSrc || image.src,
			left: offsetLeft + offsetWidth / 2,
			top: offsetTop + offsetHeight / 2
		});
	};

	return (
		<>
			{!isReacted && (
				<span ref={popRef} className="flex select-none" onClick={handleClick}>
					<ReactionItem
						imageRef={imageRef}
						emojiShortCode={quickReaction.shortname || ''}
						emojiId={quickReaction.id}
						messageId={message.id}
						isOption={!reactions}
						message={message}
						isTopic={isTopic}
						openSettingOnLongPress
						className={
							reactions
								? 'mz-reaction-add w-6 h-6 rounded-md flex items-center justify-center cursor-pointer bg-theme-primary [&>*]:w-4 [&>*]:h-4 [&>*]:grayscale [&>*]:opacity-60'
								: undefined
						}
					/>
				</span>
			)}
			{burst && (
				<span key={burst.key} className="pointer-events-none absolute" style={{ left: burst.left, top: burst.top }}>
					{QUICK_REACTION_BURST.map(({ x, y }, index) => (
						<img
							key={index}
							src={burst.src}
							alt=""
							className="absolute z-[100] left-0 top-0 w-3.5 h-3.5 max-w-none object-scale-down animate-reaction_burst"
							style={{ '--reaction-burst-x': `${x}px`, '--reaction-burst-y': `${y}px` } as CSSProperties}
							onAnimationEnd={index === 0 ? () => setBurst(null) : undefined}
						/>
					))}
				</span>
			)}
		</>
	);
};

const ReactionContent: React.FC<MessageReactionProps> = ({ message, isTopic, isQuickReactionTarget }) => {
	const smileButtonRef = useRef<HTMLDivElement | null>(null);
	const [showIconSmile, setShowIconSmile] = useState<boolean>(false);
	const shouldRender = useIdleRender();

	return (
		<div
			className="pl-[72px] w-fit flex flex-wrap gap-2 whitespace-pre-wrap"
			onMouseEnter={() => setShowIconSmile(true)}
			onMouseLeave={() => setShowIconSmile(false)}
		>
			{!shouldRender && message?.reactions?.map((emoji, index) => <ItemEmojiSkeleton key={`${index}-${message.id}`} />)}
			{shouldRender &&
				message?.reactions?.map((emoji, index) => (
					<ItemEmoji key={`${index}-${message.id}`} message={message} emoji={emoji as any} isTopic={isTopic} />
				))}
			{isQuickReactionTarget && (
				<QuickReaction message={message} isTopic={isTopic} reactions={message.reactions as unknown as EmojiDataOptionals[]} />
			)}
			{showIconSmile && !!message.reactions?.length && (
				<div className="mz-reaction-add w-6 h-6 flex justify-center items-center cursor-pointer relative bg-item-hover hover:bg-item-theme rounded-md text-theme-primary text-theme-primary-hover">
					<ReactionBottom messageIdRefReaction={message.id} smileButtonRef={smileButtonRef} />
				</div>
			)}
		</div>
	);
};

const MessageReaction: React.FC<MessageReactionProps> = ({ message, isTopic, isQuickReactionTarget }) => {
	const messageReaction = useAppSelector((state) => selectMessageByMessageId(state, message.channel_id, message.id));

	const combinedReactions = useMemo(() => {
		if (!messageReaction?.reactions || messageReaction.reactions.length === 0) {
			return null;
		}
		return combineMessageReactions(messageReaction.reactions, message.id);
	}, [messageReaction?.reactions, message.id]);

	const messageWithReactions = useMemo(() => {
		if (!combinedReactions && !isQuickReactionTarget) {
			return null;
		}
		return { ...message, reactions: combinedReactions ?? [] };
	}, [message, combinedReactions, isQuickReactionTarget]);

	if (messageWithReactions) {
		return <ReactionContent message={messageWithReactions} isTopic={isTopic} isQuickReactionTarget={isQuickReactionTarget} />;
	}
	return null;
};

export default MessageReaction;

export function combineMessageReactions(reactions: any[], message_id: string): any[] {
	const dataCombined: Record<string, EmojiDataOptionals> = {};

	for (const reaction of reactions) {
		const emojiId = reaction.emoji_id || ('' as string);
		const emoji = reaction.emoji || ('' as string);

		if (reaction.count < 1) {
			continue;
		}

		if (!dataCombined[emojiId]) {
			dataCombined[emojiId] = {
				emojiId,
				emoji,
				senders: [],
				action: false,
				message_id,
				id: '',
				channel_id: ''
			};
		}
		//if (!reaction.sender_name) continue;
		const newSender = {
			sender_id: reaction.sender_id,
			count: reaction.count,
			...(reaction.sender_name ? { sender_name: reaction.sender_name } : {}),
			...(reaction.sender_avatar ? { sender_avatar: reaction.sender_avatar } : {})
		};

		const reactionData = dataCombined[emojiId];
		const senderIndex = reactionData.senders.findIndex((sender) => sender.sender_id === newSender.sender_id);

		if (senderIndex === -1) {
			reactionData.senders.push(newSender);
		} else if (reactionData?.senders[senderIndex]) {
			reactionData.senders[senderIndex].count = newSender.count;
			if (newSender.sender_name) {
				reactionData.senders[senderIndex].sender_name = newSender.sender_name;
			}
			if (newSender.sender_avatar) {
				reactionData.senders[senderIndex].sender_avatar = newSender.sender_avatar;
			}
		}
	}

	const dataCombinedArray = Object.values(dataCombined);

	return dataCombinedArray;
}
