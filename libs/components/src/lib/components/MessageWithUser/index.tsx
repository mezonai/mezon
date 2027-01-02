/* eslint-disable @typescript-eslint/no-empty-function */
import { startCreateTopicFromMessage } from '@mezon/core';
import type { MessagesEntity, RootState } from '@mezon/store';
import {
	getPoll,
	getStore,
	hasE2EEContent,
	hasSpoilerMarkup,
	selectBanMeInChannel,
	selectDirectById,
	selectMessageTranslationById,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IExtendedMessage, IMentionOnMessage, ObserveFn, UsersClanEntity } from '@mezon/utils';
import {
	HEIGHT_PANEL_PROFILE,
	HEIGHT_PANEL_PROFILE_DM,
	ID_MENTION_HERE,
	TOPIC_MAX_WIDTH,
	TypeMessage,
	WIDTH_CHANNEL_LIST_BOX,
	WIDTH_CLAN_SIDE_BAR,
	WIDTH_PANEL_PROFILE,
	addMention,
	convertDateStringI18n,
	convertTimeHour,
	convertTimestampToTimeRemainingI18n,
	generateE2eId,
	parseLocationFromMessage
} from '@mezon/utils';
import classNames from 'classnames';
import { ChannelStreamMode, safeJSONParse } from 'mezon-js';
import type { ReactNode } from 'react';
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import CallLogMessage from '../CallLogMessage/CallLogMessage';
import { EmbedMessageWrap } from '../EmbedMessage/EmbedMessageWrap';
import { MessageActionsPanel } from '../MessageActionsPanel';
import ModalUserProfile from '../ModalUserProfile';
import TokenTransactionMessage from '../TokenTransactionMsg/TokenTransactionMsg';
import BankTransferCard from './BankTransferCard';
import CalendarEventButton from './CalendarEventButton';
import MessageAttachment from './MessageAttachment';
import MessageAvatar from './MessageAvatar';
import MessageContent, { TopicViewButton } from './MessageContent';
import MessageHead from './MessageHead';
import MessageInput from './MessageInput';
import MessageLocationCard from './MessageLocationCard';
import MessageReaction, { QuickReaction } from './MessageReaction/MessageReaction';
import MessageReply from './MessageReply/MessageReply';
import MessageTranslation from './MessageTranslation';
import { PollMessage } from './PollMessage';

const NX_CHAT_APP_ANNONYMOUS_USER_ID = process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID || 'anonymous';

const MessageHoverContext = createContext(false);

export type ReactedOutsideOptional = {
	id: string;
	emoji?: string;
	messageId: string;
};

export type MessageWithUserProps = {
	message: MessagesEntity;
	mode: number;
	isMention?: boolean;
	isEditing?: boolean;
	isShowFull?: boolean;
	isHighlight?: boolean;
	editor?: JSX.Element;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	popup?: () => ReactNode;
	isSearchMessage?: boolean;
	allowDisplayShortProfile: boolean;
	isCombine?: boolean;
	showDivider?: boolean;
	channelLabel?: string;
	checkMessageTargetToMoved?: boolean;
	messageReplyHighlight?: boolean;
	isTopic?: boolean;
	observeIntersectionForLoading?: ObserveFn;
	user: UsersClanEntity;
	isSelected?: boolean;
	previousMessage?: MessagesEntity;
	channelId?: string;
	isPreview?: boolean;
	allowTranslation?: boolean;
};

const PollMessageWrapper = ({
	message,
	observeIntersectionForLoading,
	interactionDisabled,
	isDirect,
	quickReaction
}: {
	message: MessagesEntity;
	observeIntersectionForLoading?: ObserveFn;
	interactionDisabled?: boolean;
	isDirect?: boolean;
	quickReaction?: ReactNode;
}) => {
	const dispatch = useAppDispatch();
	const { t } = useTranslation();
	const containerRef = useRef<HTMLDivElement>(null);
	const hasFetched = useRef(false);

	const pollContent = message?.content as unknown as Record<string, unknown> | undefined;
	const hasPollData = pollContent && ('poll_id' in pollContent || 'question' in pollContent || 'answer_counts' in pollContent);

	useEffect(() => {
		if (hasPollData || hasFetched.current || !message.channel_id) return;

		const el = containerRef.current;
		if (!el || !observeIntersectionForLoading) {
			hasFetched.current = true;
			dispatch(getPoll({ message_id: message.id, channel_id: message.channel_id }));
			return;
		}

		return observeIntersectionForLoading(el, (entry) => {
			if (entry.isIntersecting && !hasFetched.current) {
				hasFetched.current = true;
				dispatch(getPoll({ message_id: message.id, channel_id: message.channel_id }));
			}
		});
	}, [dispatch, message.id, message.channel_id, hasPollData, observeIntersectionForLoading]);

	const answerCount = useMemo(() => {
		const content = message?.content?.t;
		if (!content) return 2;
		const lines = content.split('\n');
		return lines.filter((line: string) => /^\d+\.\s/.test(line.trim())).length || 2;
	}, [message?.content?.t]);

	if (!hasPollData) {
		const placeholderHeight = 80 + answerCount * 44;
		return <div ref={containerRef} style={{ minHeight: `${placeholderHeight}px` }} />;
	}

	const answers =
		(pollContent?.answers as Array<string | { label?: string }> | undefined)?.map((a) => (typeof a === 'string' ? a : (a?.label ?? ''))) ?? [];
	const duration = pollContent?.expire_at ? convertTimestampToTimeRemainingI18n(Number(pollContent.expire_at), t) : '';

	return (
		<PollMessage
			question={String(pollContent?.question || '')}
			answers={answers}
			duration={duration}
			allowMultipleAnswers={pollContent?.type === 1}
			messageId={message.id}
			channelId={message.channel_id}
			interactionDisabled={interactionDisabled}
			isDirect={isDirect}
			quickReaction={quickReaction}
		/>
	);
};

function MessageWithUser({
	message,
	mode,
	isMention,
	onContextMenu,
	isEditing,
	isHighlight,
	popup,
	isShowFull,
	isSearchMessage,
	allowDisplayShortProfile = true,
	isCombine,
	showDivider,
	channelLabel,
	checkMessageTargetToMoved,
	messageReplyHighlight,
	isTopic,
	user,
	observeIntersectionForLoading,
	isSelected,
	previousMessage,
	channelId,
	isPreview,
	allowTranslation
}: Readonly<MessageWithUserProps>) {
	const shouldShowTranslation = Boolean(allowTranslation && !isPreview && !isSearchMessage);
	const translationEntry = useAppSelector((state) => {
		if (!shouldShowTranslation) {
			return undefined;
		}
		const entry = selectMessageTranslationById(state, message?.id, message?.channel_id);
		if (!entry) {
			return undefined;
		}
		if (
			state.direct &&
			((message?.channel_id && selectDirectById(state, message.channel_id)?.e2ee) || (channelId && selectDirectById(state, channelId)?.e2ee))
		) {
			return undefined;
		}
		return entry;
	});
	const parsedMessageContent = typeof message?.content === 'string' ? safeJSONParse(message.content) : message?.content;
	const originalText = typeof parsedMessageContent?.t === 'string' ? parsedMessageContent.t : undefined;
	const isTranslationVisible = Boolean(
		shouldShowTranslation &&
			translationEntry?.visible &&
			originalText?.trim() &&
			translationEntry.sourceText === originalText &&
			!hasE2EEContent(parsedMessageContent) &&
			!hasSpoilerMarkup(parsedMessageContent)
	);
	const activeTranslatedText =
		isTranslationVisible && !translationEntry?.showingOriginal && translationEntry?.status === 'succeeded' && translationEntry.translatedText
			? translationEntry.translatedText
			: undefined;
	const activeTranslatedContent = activeTranslatedText ? (translationEntry?.translatedContent as IExtendedMessage | undefined) : undefined;
	const translationRichContent = useMemo(
		() =>
			isTranslationVisible && parsedMessageContent
				? addMention(parsedMessageContent, (message?.mentions as IMentionOnMessage[]) ?? [])
				: undefined,
		[isTranslationVisible, message?.mentions, parsedMessageContent]
	);
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const userId = user?.user?.id as string;
	const positionShortUser = useRef<{ top: number; left: number } | null>(null);
	const shortUserId = useRef('');
	const isClickReply = useRef(false);
	const checkAnonymous = message?.sender_id === NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const checkAnonymousOnReplied = message?.references && message?.references[0]?.message_sender_id === NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const showMessageHead = !(message?.references?.length === 0 && isCombine && !isShowFull);

	const shouldShowForwardedText = useMemo(() => {
		if (!message?.content?.fwd) return false;

		if (!previousMessage) return true;

		if (!previousMessage?.content?.fwd) return true;

		const timeDiff = (message.create_time_seconds || 0) - (previousMessage.create_time_seconds || 0);
		const isDifferentSender = message.sender_id !== previousMessage.sender_id;
		const isTimeGap = timeDiff > 600000;

		return isDifferentSender || isTimeGap;
	}, [message, previousMessage]);

	const checkReplied = userId && message?.references && message?.references[0]?.message_sender_id === userId;

	const hasIncludeMention = (() => {
		if (!userId || message?.content?.fwd) return false;
		if (!checkAnonymous && typeof message?.content?.t == 'string') {
			if (Array.isArray(message?.mentions) && message?.mentions?.some((mention) => mention?.user_id === ID_MENTION_HERE)) return true;
		}
		if (!Array.isArray(message?.mentions)) {
			return false;
		}
		const userIdMention = userId;
		const includesUser = message?.mentions?.some((mention) => mention?.user_id === userIdMention);
		const includesRole = message?.mentions?.some((item) => user?.role_id?.includes(item?.role_id as string));
		return includesUser || includesRole;
	})();

	const checkMessageHasReply =
		!!message?.references?.length &&
		(message?.code === TypeMessage.Chat || message?.code === TypeMessage.CalendarEvent || message?.code === TypeMessage.Topic);
	const isEphemeralMessage = message?.code === TypeMessage.Ephemeral;

	const shouldRenderMessageReply = checkMessageHasReply && !isEphemeralMessage;

	const location = useMemo(() => parseLocationFromMessage(message?.code, message?.content?.t), [message?.code, message?.content?.t]);

	const quickReactionTarget = (() => {
		if (!popup || isEphemeralMessage || isSearchMessage || message?.isError) return undefined;
		if (message?.code === TypeMessage.Poll) return 'poll';
		if (message?.content?.callLog?.callLogType) return 'callLog';
		if (message?.code === TypeMessage.SendToken) return 'token';
		if (location) return 'location';
		if (!isTopic && message?.code === TypeMessage.Topic) return 'topic';
		if (message?.content?.embed?.length) return 'embed';
		if (message?.attachments?.length) return 'attachment';
		if (message?.content?.t?.trim()) return 'text';
		return undefined;
	})();

	const isQuickReactionBurstingRef = useRef(false);
	const renderQuickReaction = (target: typeof quickReactionTarget, className: string) =>
		quickReactionTarget === target ? (
			<MessageHoverContext.Consumer>
				{(isHover) =>
					(isHover || isQuickReactionBurstingRef.current) && (
						<QuickReaction message={message} isTopic={!!isTopic} className={className} isBurstingRef={isQuickReactionBurstingRef} />
					)
				}
			</MessageHoverContext.Consumer>
		) : undefined;

	const handleOpenShortUser = useCallback(
		(e: React.MouseEvent<HTMLImageElement, MouseEvent>, userId: string, isClickOnReply = false) => {
			if (!allowDisplayShortProfile) return;
			setIsAnonymousOnModal(isClickOnReply);
			shortUserId.current = userId;
			const heightPanel =
				mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD
					? HEIGHT_PANEL_PROFILE
					: HEIGHT_PANEL_PROFILE_DM;
			const messageRowLeft =
				e.currentTarget.closest<HTMLElement>('.fullBoxText')?.getBoundingClientRect().left ?? WIDTH_CLAN_SIDE_BAR + WIDTH_CHANNEL_LIST_BOX;
			const left = Math.min(messageRowLeft + e.currentTarget.offsetWidth + 24, window.innerWidth - WIDTH_PANEL_PROFILE);
			if (window.innerHeight - e.clientY > heightPanel) {
				positionShortUser.current = {
					top: e.clientY,
					left
				};
			} else {
				positionShortUser.current = {
					top: window.innerHeight - heightPanel,
					left
				};
			}
			openProfileItem();
		},
		[mode, allowDisplayShortProfile]
	);

	const handleLeaveComment = useCallback(() => {
		startCreateTopicFromMessage(message, dispatch, t, message, channelId);
	}, [dispatch, message, channelId, t]);

	const isDM = mode === ChannelStreamMode.STREAM_MODE_GROUP || mode === ChannelStreamMode.STREAM_MODE_DM;

	const [isAnonymousOnModal, setIsAnonymousOnModal] = useState<boolean>(false);
	const [isNameHovered, setIsNameHovered] = useState(false);

	const [openProfileItem, closeProfileItem] = useModal(() => {
		return (
			<div
				className={`mz-glass-elevated mz-profile-panel fixed z-50 max-[480px]:!left-16 max-[700px]:!left-9  w-[300px] max-w-[89vw] rounded-xl flex flex-col duration-300 ease-in-out animate-fly_in border-theme-primary bg-outside-footer `}
				style={{
					top: `${positionShortUser.current?.top}px`,
					left: `${positionShortUser.current?.left}px`
				}}
			>
				<ModalUserProfile
					onClose={() => {
						closeProfileItem();
					}}
					userID={shortUserId.current}
					classBanner="rounded-tl-lg rounded-tr-lg h-[105px]"
					message={message}
					mode={mode}
					avatar={isClickReply.current ? message?.references?.[0]?.message_sender_avatar : message?.clan_avatar || message?.avatar}
					name={message?.clan_nick || message?.display_name || message?.username}
					isDM={isDM}
					checkAnonymous={isAnonymousOnModal}
				/>
			</div>
		);
	}, [message]);

	// (message?.content as any)?.isCard

	return (
		<>
			{message && showDivider && <MessageDateDivider message={message} />}
			{message && (
				<HoverStateWrapper
					isSearchMessage={isSearchMessage}
					popup={!isEphemeralMessage ? popup : undefined}
					onContextMenu={!isEphemeralMessage ? onContextMenu : () => {}}
					messageId={message.id}
					channelId={channelId || message.channel_id}
					className={classNames(
						'fullBoxText relative group dark:font-normal font-medium',
						{
							'mt-[10px]': !isCombine
						},
						{
							'pt-3': !isCombine || (message.code !== TypeMessage.CreatePin && message.references?.[0]?.message_ref_id)
						},
						{
							'bg-highlight-no-hover':
								(hasIncludeMention || checkReplied) && !messageReplyHighlight && !checkMessageTargetToMoved && !isEphemeralMessage
						},
						{ '!bg-bgMessageReplyHighline': messageReplyHighlight },
						{ 'bg-highlight': isHighlight },
						{ '!bg-[#eab30833]': checkMessageTargetToMoved },
						{
							' bg-item-theme border-l-4  border-[#A78BFA] ': isEphemeralMessage
						},
						{ 'bg-item-msg-selected': isSelected },
						{ 'pointer-events-none': message.isSending },
						{ 'is-error': message.isError },
						{
							'max-w-[37rem] bg-tertiary border-theme-primary rounded-lg mx-2 my-1 p-3': message.content?.isCard
						}
					)}
					create_time={new Date((message.create_time_seconds || 0) * 1000).toISOString()}
					showMessageHead={showMessageHead}
				>
					{shouldRenderMessageReply && (
						<MessageReply
							message={message}
							mode={mode}
							onClick={
								!allowDisplayShortProfile || checkAnonymousOnReplied
									? undefined
									: (e) => {
											isClickReply.current = true;
											handleOpenShortUser(e, message?.references?.[0]?.message_sender_id as string, checkAnonymousOnReplied);
										}
							}
							isAnonymousReplied={checkAnonymousOnReplied}
							isTopic={isTopic}
						/>
					)}
					<div
						className={`pl-[72px] justify-start inline-flex flex-wrap w-full mb-1 relative h-fit overflow-visible ${isSearchMessage ? 'pr-4 [&>*]:min-w-0' : 'pr-12'}`}
						data-e2e={generateE2eId('base_profile.anonymous')}
					>
						{showMessageHead && (
							<>
								<MessageAvatar
									message={message}
									isEditing={isEditing}
									mode={mode}
									frameHovered={isNameHovered}
									onClick={
										!allowDisplayShortProfile || checkAnonymous
											? undefined
											: (e) => {
													isClickReply.current = false;
													handleOpenShortUser(e, message?.sender_id);
												}
									}
								/>
								<MessageHead
									message={message}
									mode={mode}
									isSearchMessage={isSearchMessage}
									onClick={
										!allowDisplayShortProfile || checkAnonymous
											? undefined
											: (e) => {
													isClickReply.current = false;
													handleOpenShortUser(e, message?.sender_id);
												}
									}
									isDM={isDM}
									onNameHoverChange={setIsNameHovered}
								/>
							</>
						)}
						{!!message?.content?.fwd && (
							<div
								style={{ height: `${!isCombine ? 'calc(100% - 50px)' : '100%'}` }}
								className="border-l-4 border-[var(--text-theme-primary)]  rounded absolute left-[58px] bottom-0"
							></div>
						)}
						{!!message?.content?.fwd && shouldShowForwardedText && (
							<div className="flex gap-1 items-center italic font-medium w-full text-theme-primary opacity-60">
								<MezonIcon icon={MzIcons16.mzForward} className="text-[var(--mz-icon)]" />
								<p>{t('forwarded')}</p>
							</div>
						)}{' '}
						{isEditing && (
							<MessageInput
								messageId={message?.id}
								channelId={message?.channel_id}
								mode={mode}
								channelLabel={channelLabel as string}
								message={message}
								isTopic={!!isTopic}
							/>
						)}
						{!isEditing && !message?.content?.callLog?.callLogType && !(message.code === TypeMessage.SendToken) && !location && (
							<>
								<MessageContent
									message={message}
									isSending={message?.isSending}
									isError={message?.isError}
									mode={mode}
									isSearchMessage={isSearchMessage}
									isPreview={isPreview}
									isInTopic={isTopic}
									isEphemeral={isEphemeralMessage}
									onContextMenu={onContextMenu}
									quickReaction={renderQuickReaction('text', 'left-1 -top-3 z-[2]')}
									activeTranslatedText={activeTranslatedText}
									activeTranslatedContent={activeTranslatedContent}
								/>
								{isTranslationVisible && translationEntry && (
									<MessageTranslation
										channelId={message.channel_id}
										messageId={message.id}
										originalText={originalText}
										entry={translationEntry}
										richContent={translationRichContent}
									/>
								)}
								{!isPreview && message?.code !== TypeMessage.Poll && Boolean(parsedMessageContent?.cal) && (
									<CalendarEventButton message={message} isDM={isDM} />
								)}
								{!isPreview && !isSearchMessage && message?.code !== TypeMessage.Poll && Boolean(parsedMessageContent?.bk) && (
									<BankTransferCard content={parsedMessageContent} text={originalText} />
								)}
							</>
						)}
						{!isEditing && !message?.content?.callLog?.callLogType && !(message.code === TypeMessage.SendToken) && location && (
							<MessageLocationCard
								message={message}
								isMe={message.sender_id === userId}
								onContextMenu={onContextMenu}
								quickReaction={renderQuickReaction('location', '-right-3 -bottom-3 z-[2]')}
							/>
						)}
						{(message?.attachments?.length as number) > 0 && (
							<MessageAttachment
								observeIntersectionForLoading={observeIntersectionForLoading}
								mode={mode}
								message={message}
								channelId={channelId || message.channel_id}
								onContextMenu={onContextMenu}
								isInSearchMessage={isSearchMessage}
								isTopic={isTopic}
								defaultMaxWidth={isTopic ? TOPIC_MAX_WIDTH : undefined}
								isPreview={isPreview}
								quickReaction={renderQuickReaction('attachment', '-right-2 -bottom-2 z-[2]')}
							/>
						)}
						{Array.isArray(message?.content?.embed) && (
							<EmbedMessageWrap
								observeIntersectionForLoading={observeIntersectionForLoading}
								embeds={message.content.embed}
								senderId={message?.sender_id}
								messageId={message?.id}
								channelId={message.channel_id}
								code={message?.code}
								quickReaction={renderQuickReaction('embed', '-right-3 -bottom-3 z-[2]')}
							/>
						)}
						{!isTopic && message?.code === TypeMessage.Topic && (
							<div className="w-full flex">
								<TopicViewButton message={message} quickReaction={renderQuickReaction('topic', '-right-2 -bottom-2 z-[2]')} />
							</div>
						)}
						{!!message?.content?.callLog?.callLogType && (
							<div className="w-full">
								<div className={quickReactionTarget === 'callLog' ? 'relative w-fit max-w-full' : ''}>
									<CallLogMessage
										userId={userId || ''}
										username={message?.display_name || message?.username || ''}
										channelId={message?.channel_id}
										messageId={message?.id}
										senderId={message?.sender_id}
										callLog={message?.content?.callLog}
										contentMsg={message?.content?.t || ''}
									/>
									{renderQuickReaction('callLog', '-right-3 -bottom-3 z-[2]')}
								</div>
							</div>
						)}
						{message.code === TypeMessage.Poll && (
							<PollMessageWrapper
								message={message}
								observeIntersectionForLoading={observeIntersectionForLoading}
								interactionDisabled={!!isSearchMessage}
								isDirect={isDM}
								quickReaction={renderQuickReaction('poll', '-right-3 -bottom-3 z-[2]')}
							/>
						)}
						{!!(message.code === TypeMessage.SendToken) && (
							<TokenTransactionMessage message={message} quickReaction={renderQuickReaction('token', '-right-3 -bottom-3 z-[2]')} />
						)}
						{message?.content?.components &&
							message?.content.components.map((actionRow, index) => (
								<div className={'flex flex-col w-full'} key={index}>
									<MessageActionsPanel
										actionRow={actionRow}
										messageId={message?.id}
										senderId={message?.sender_id}
										channelId={message.channel_id}
										observeIntersectionForLoading={observeIntersectionForLoading}
									/>
								</div>
							))}
						{isEphemeralMessage && (
							<div className="flex items-center gap-1 mt-1 mb-1 w-full text-xs italic text-theme-primary opacity-60">
								<MezonIcon icon={MzIcons16.mzEyeOff} className="text-[var(--mz-icon)]" />
								<span>{t('onlyVisibleToRecipient')}</span>
							</div>
						)}
					</div>
					{!isEphemeralMessage && !isSearchMessage && <MessageReaction message={message} isTopic={!!isTopic} />}

					{!isTopic && message?.content?.isCard && !isEphemeralMessage && message?.code !== TypeMessage.Topic && (
						<div
							className="mz-hover border-t-theme-primary border-divider mt-3 pt-3 flex items-center justify-between cursor-pointer hover:bg-accent transition-colors duration-150 rounded-b-lg -mx-3 -mb-3 px-3 py-2"
							onClick={handleLeaveComment}
						>
							<div className="flex items-center gap-2 text-sm text-theme-primary opacity-75">
								<MezonIcon icon={MzIcons20.mzChat} className="text-[#92B8FF]" />
								<span>{t('goToTopic')}</span>
							</div>
							<MezonIcon icon={MzIcons16.mzChevronRight} className="text-[var(--mz-icon)] opacity-50" />
						</div>
					)}
				</HoverStateWrapper>
			)}
		</>
	);
}

const MessageDateDivider = ({ message }: { message: MessagesEntity }) => {
	const { t, i18n } = useTranslation('common');
	const messageDate = message.create_time_seconds ? convertDateStringI18n((message?.create_time_seconds || 0) * 1000, t, i18n.language) : '';
	return (
		<div className="mt-5 mb-2  w-full h-px flex items-center justify-center border-b-theme-primary">
			<span className="px-4 bg-item text-theme-primary text-xs font-semibold bg-theme-primary rounded-lg ">{messageDate}</span>
		</div>
	);
};

interface HoverStateWrapperProps {
	children: ReactNode;
	popup?: () => ReactNode;
	isSearchMessage?: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	messageId?: string;
	className?: string;
	create_time?: string;
	showMessageHead?: boolean;
	channelId: string;
}
const HoverStateWrapper: React.FC<HoverStateWrapperProps> = ({
	children,
	popup,
	isSearchMessage,
	onContextMenu,
	messageId,
	className,
	create_time,
	showMessageHead,
	channelId
}) => {
	const [isHover, setIsHover] = useState(false);
	const hoverTimeout = useRef<NodeJS.Timeout | null>(null);

	const handleMouseEnter = () => {
		if (hoverTimeout.current) {
			clearTimeout(hoverTimeout.current);
		}
		hoverTimeout.current = setTimeout(() => {
			setIsHover(true);
		}, 200);
	};

	const handleMouseLeave = () => {
		if (hoverTimeout.current) {
			clearTimeout(hoverTimeout.current);
		}
		hoverTimeout.current = setTimeout(() => {
			setIsHover(false);
		}, 100);
	};

	const renderPopup = () => {
		const store = getStore();
		const appState = store.getState() as RootState;
		const isBanned = selectBanMeInChannel(appState, channelId);

		if (isBanned || !popup) {
			return null;
		}
		return popup();
	};

	return (
		<div
			className={classNames(
				'message-list-item relative message-container transition-colors duration-150',
				{
					'w-full min-w-0': isSearchMessage,
					'bg-item-hover': !isSearchMessage
				},
				className
			)}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={handleMouseLeave}
			onContextMenu={onContextMenu}
			id={`msg-${messageId}`}
			data-e2e={generateE2eId(`message.item`)}
		>
			<MessageHoverContext.Provider value={isHover}>{children}</MessageHoverContext.Provider>
			{isHover && (
				<>
					{!showMessageHead && create_time && (
						<span className="absolute text-theme-primary left-[24px] top-[4px] text-[11px] select-none">
							{convertTimeHour(create_time)}
						</span>
					)}
					{renderPopup()}
				</>
			)}
		</div>
	);
};

export default MessageWithUser;
