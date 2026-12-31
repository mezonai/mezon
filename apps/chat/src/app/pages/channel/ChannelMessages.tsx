import type { IBeforeRenderCb } from '@mezon/chat-scroll';
import { ELoadMoreDirection } from '@mezon/chat-scroll';
import { MessageContextMenuProvider, MessageWithUser, useMessageContextMenu } from '@mezon/components';
import { useMessageObservers, usePermissionChecker, useQuickReactionEmoji } from '@mezon/core';
import type { MessagesEntity, RootState } from '@mezon/store';
import {
	channelMetaActions,
	channelsActions,
	getStore,
	messagesActions,
	selectAllAccount,
	selectBanMeInChannel,
	selectChannelDraftMessage,
	selectChannelMessageCache,
	selectCurrentChannelId,
	selectCurrentUserId,
	selectDataReferences,
	selectFirstMessageOfCurrentTopic,
	selectHasMoreBottomByChannelId,
	selectHasMoreMessageByChannelId,
	selectIdMessageRefEdit,
	selectIdMessageToJump,
	selectIsChannelManuallyUnread,
	selectIsMessageIdExist,
	selectIsQuickReactionEnabled,
	selectLastMessageByChannelId,
	selectLastSentMessageStateByChannelId,
	selectLatestMessageId,
	selectManualUnreadMessageId,
	selectMemberClanByUserId,
	selectMessageEntitiesByChannelId,
	selectMessageIsLoadingByChannelId,
	selectMessageNotified,
	selectMessageViewportIdsByChannelId,
	selectOpenEditMessageState,
	selectScrollPositionByChannelId,
	selectShowScrollDownButton,
	selectTheme,
	selectUnreadMessageIdByChannelId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { BooleanToVoidFunction, ChannelMembersEntity } from '@mezon/utils';
import {
	Direction_Mode,
	EOverriddenPermission,
	LoadMoreDirection,
	TypeMessage,
	animateScroll,
	buildClassName,
	debounce,
	forceMeasure,
	isAnimatingScroll,
	isBackgroundModeActive,
	isDMStreamMode,
	requestForcedReflow,
	requestMeasure,
	resetScroll,
	toggleDisableHover,
	useContainerHeight,
	useLastCallback,
	useLayoutEffectWithPrevDeps,
	useScrollHooks,
	useStateRef,
	useSyncEffect
} from '@mezon/utils';
import type { ApiMessageRef, ChannelType } from 'mezon-js';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { ChannelMessage, MemorizedChannelMessage } from './ChannelMessage';
import { NotiTopicButton } from './NotiTopicButton';

const useSafeTimeout = () => {
	const timeoutsRef = useRef<Set<number>>(new Set());

	const clearSafeTimeout = useCallback((timeoutId?: number | null) => {
		if (timeoutId === undefined || timeoutId === null) {
			return;
		}
		clearTimeout(timeoutId);
		timeoutsRef.current.delete(timeoutId);
	}, []);

	const setSafeTimeout = useCallback((fn: () => void, delay: number) => {
		const timeoutId = window.setTimeout(() => {
			timeoutsRef.current.delete(timeoutId);
			fn();
		}, delay);
		timeoutsRef.current.add(timeoutId);
		return timeoutId;
	}, []);

	useEffect(() => {
		const timeouts = timeoutsRef.current;
		return () => {
			timeouts.forEach((timeoutId) => clearTimeout(timeoutId));
			timeouts.clear();
		};
	}, []);

	return { setSafeTimeout, clearSafeTimeout };
};

const WHEEL_DEBOUNCE = 100;
const runDebouncedForWheel = debounce((cb) => cb(), WHEEL_DEBOUNCE, false);

type ChannelMessagesProps = {
	clanId: string;
	channelId: string;
	type: ChannelType;
	channelLabel?: string;
	avatarDM?: string;
	mode: number;
	username?: string;
	userIdsFromThreadBox?: string[];
	userIdsFromTopicBox?: string[] | ChannelMembersEntity[];
	isThreadBox?: boolean;
	isTopicBox?: boolean;
	topicId?: string;
	isDM?: boolean;
	isBlocked?: boolean;
	isPrivate?: number;
};

const MESSAGE_LIST_SLICE = 50;
const MESSAGE_ANIMATION_DURATION = 500;
const BOTTOM_THRESHOLD = 100;
const BOTTOM_FOCUS_MARGIN = 20;
const QUICK_REACTION_SETTLE_DELAY = 1500;
const QUICK_REACTION_OLD_MESSAGE = 60000;
const QUICK_REACTION_BOTTOM_THRESHOLD = 48;
const NO_QUICK_REACTION_CODES = [
	TypeMessage.Indicator,
	TypeMessage.Welcome,
	TypeMessage.CreateThread,
	TypeMessage.DeleteThread,
	TypeMessage.CreatePin,
	TypeMessage.AuditLog,
	TypeMessage.UpcomingEvent,
	TypeMessage.SendToken,
	TypeMessage.Ephemeral,
	TypeMessage.Poll
];
const hasScrolledToUnreadMap = new Map<string, boolean>();

export const isOwnMessage = (entities: Record<string, MessagesEntity>, messageIds: string[], index: number, userId?: string) => {
	const message = entities[messageIds[index]];
	if (message?.isMe || message?.sender_id === userId) return true;
	if (!message?.isAnonymous) return false;
	return messageIds.slice(index + 1).some((id) => {
		const pending = entities[id];
		return (
			pending?.isAnonymous &&
			pending.isSending &&
			pending.content?.t === message.content?.t &&
			pending.attachments?.[0]?.url === message.attachments?.[0]?.url
		);
	});
};

export const getQuickReactionCandidateId = (entities: Record<string, MessagesEntity>, messageIds: string[], userId?: string) => {
	const index = messageIds.length - 1;
	const message = entities[messageIds[index]];
	if (
		!userId ||
		!message ||
		message.isSending ||
		message.isError ||
		NO_QUICK_REACTION_CODES.includes(message.code) ||
		message.content?.callLog?.callLogType ||
		isOwnMessage(entities, messageIds, index, userId)
	) {
		return undefined;
	}
	return message.id;
};

const DMMessageWrapper = ({ channelId, children }: { channelId: string; children: React.ReactNode }) => {
	return <MessageContextMenuProvider channelId={channelId}>{children}</MessageContextMenuProvider>;
};

const HasmoreBottomTracker = memo(({ channelId, topicId }: { channelId: string; topicId?: string }) => {
	const dispatch = useAppDispatch();
	const hasMoreBottom = useAppSelector((state) => selectHasMoreBottomByChannelId(state, channelId));

	useEffect(() => {
		if (!hasMoreBottom) return;
		dispatch(
			channelsActions.setScrollDownVisibility({
				channelId: topicId || channelId,
				isVisible: hasMoreBottom
			})
		);
	}, [hasMoreBottom, channelId, dispatch]);
	return null;
});

const FirstJoinLoadTracker = memo(({ channelId, isFirstJoinLoadRef }: { channelId: string; isFirstJoinLoadRef: React.MutableRefObject<boolean> }) => {
	const channelCache = useAppSelector((state) => selectChannelMessageCache(state, channelId));

	useEffect(() => {
		if (channelCache) {
			isFirstJoinLoadRef.current = true;
		}
	}, [channelCache, channelId, isFirstJoinLoadRef]);

	return null;
});

const ClanMessageWrapper = ({ channelId, children }: { channelId: string; children: React.ReactNode }) => {
	return <MessageContextMenuProvider channelId={channelId}>{children}</MessageContextMenuProvider>;
};

function ChannelMessages({
	clanId,
	channelId,
	channelLabel,
	avatarDM,
	username,
	mode,
	userIdsFromThreadBox,
	userIdsFromTopicBox,
	isThreadBox = false,
	isTopicBox,
	isDM,
	isBlocked,
	topicId,
	isPrivate
}: ChannelMessagesProps) {
	const effectiveChannelId = topicId || channelId;

	const appearanceTheme = useSelector(selectTheme);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const messageIds = useAppSelector((state) => selectMessageViewportIdsByChannelId(state, effectiveChannelId));
	const idMessageNotified = useSelector(selectMessageNotified);
	const lastMessage = useAppSelector((state) => selectLastSentMessageStateByChannelId(state, effectiveChannelId));
	const dataReferences = useAppSelector((state) => selectDataReferences(state, effectiveChannelId ?? ''));
	const lastMessageId = lastMessage?.id;

	const dispatch = useAppDispatch();
	const chatRef = useRef<HTMLDivElement | null>(null);

	const skipCalculateScroll = useRef<boolean>(false);
	const isScrollTopJustUpdatedRef = useRef(false);

	const anchorIdRef = useRef<string | null>(null);
	const anchorTopRef = useRef<number | null>(null);
	const setAnchor = useRef<number | null>(null);
	const isFirstJoinLoadRef = useRef<boolean>(true);
	const lastSeenAtBottomRef = useRef<string | null>(null);
	const isJumpingToPresentRef = useRef<boolean>(false);

	useSyncEffect(() => {
		skipCalculateScroll.current = false;
		isScrollTopJustUpdatedRef.current = false;
		anchorIdRef.current = null;
		anchorTopRef.current = null;
		isFirstJoinLoadRef.current = true;
		lastSeenAtBottomRef.current = null;
		isJumpingToPresentRef.current = false;

		return () => {
			if (!effectiveChannelId) return;

			const state = getStore()?.getState();
			const currentMessageIds = selectMessageViewportIdsByChannelId(state, effectiveChannelId);
			const lastMessageViewport = currentMessageIds?.at(-1);
			const isManuallyUnread = selectIsChannelManuallyUnread(state, effectiveChannelId);

			if (lastMessageViewport && !isManuallyUnread) {
				const lastSeenMessageId = selectUnreadMessageIdByChannelId(state, effectiveChannelId);
				const hasManualUnreadMarker = Boolean(selectManualUnreadMessageId(state, effectiveChannelId));

				let shouldUpdate = true;
				if (lastSeenMessageId) {
					try {
						const distance = Math.round(Number((BigInt(lastMessageViewport) >> BigInt(22)) - (BigInt(lastSeenMessageId) >> BigInt(22))));
						shouldUpdate = distance >= 0;
					} catch (e) {
						shouldUpdate = true;
					}
				}

				if (shouldUpdate) {
					queueMicrotask(() => {
						dispatch(
							messagesActions.UpdateChannelLastMessage({
								channelId: effectiveChannelId,
								messageId: lastMessageViewport
							})
						);
						if (hasManualUnreadMarker) {
							dispatch(channelMetaActions.clearManualUnreadMarker({ channelId: effectiveChannelId }));
						}
					});
				}
			}

			const scrollPosition = selectScrollPositionByChannelId(state, effectiveChannelId);
			if (!scrollPosition?.messageId && lastMessageViewport) {
				queueMicrotask(() => {
					dispatch(
						channelsActions.setScrollPosition({
							channelId: effectiveChannelId,
							messageId: lastMessageViewport
						})
					);
				});
			}
		};
	}, [dispatch, effectiveChannelId]);

	const loadMoreMessage = useCallback(
		async (direction: ELoadMoreDirection, cb?: IBeforeRenderCb) => {
			const store = getStore();
			const state = store.getState();
			const isFetching = selectMessageIsLoadingByChannelId(state as RootState, effectiveChannelId);
			if (isFetching) {
				return;
			}

			if (direction === ELoadMoreDirection.bottom) {
				const hasMoreBottom = selectHasMoreBottomByChannelId(state as RootState, effectiveChannelId);
				if (!hasMoreBottom) {
					dispatch(messagesActions.setViewingOlder({ channelId: effectiveChannelId, status: false }));
					return;
				}
			}

			if (direction === ELoadMoreDirection.top) {
				const hasMoreTop = selectHasMoreMessageByChannelId(state as RootState, effectiveChannelId);
				if (!hasMoreTop) {
					return;
				}
			}

			if (typeof cb === 'function') {
				cb();
			}

			if (direction === ELoadMoreDirection.bottom) {
				isLoadingMoreBottomRef.current = true;

				//load more in topic
				if (isTopicBox) {
					await dispatch(
						messagesActions.loadMoreMessage({
							clanId,
							channelId: currentChannelId as string,
							direction: Direction_Mode.AFTER_TIMESTAMP,
							topicId
						})
					);
					return true;
				}

				await dispatch(messagesActions.loadMoreMessage({ clanId, channelId, direction: Direction_Mode.AFTER_TIMESTAMP }));

				dispatch(messagesActions.resetLoading());
				// dispatch(messagesActions.setViewingOlder({ channelId, status: true }));
				return true;
			}

			//load more in topic
			if (isTopicBox) {
				await dispatch(
					messagesActions.loadMoreMessage({
						clanId,
						channelId: currentChannelId as string,
						direction: Direction_Mode.BEFORE_TIMESTAMP,
						topicId
					})
				);
				return true;
			}

			await dispatch(messagesActions.loadMoreMessage({ clanId, channelId, direction: Direction_Mode.BEFORE_TIMESTAMP }));

			dispatch(messagesActions.resetLoading());

			return true;
		},
		[isTopicBox, dispatch, clanId, channelId, currentChannelId, topicId, effectiveChannelId]
	);

	const getChatScrollBottomOffset = useCallback(() => {
		const element = chatRef.current;
		if (!element) {
			return 0;
		}
		return Math.abs(element?.scrollHeight - element?.clientHeight - element?.scrollTop);
	}, []);

	const isLoadMore = useRef<boolean>(false);
	const currentScrollDirection = useRef<ELoadMoreDirection | null>(null);
	const isLoadingMoreBottomRef = useRef<boolean>(false);

	const handleOnChange = useCallback(
		async (direction: LoadMoreDirection) => {
			if (isLoadMore.current || !chatRef.current?.scrollHeight) return;

			isLoadMore.current = true;
			try {
				switch (direction) {
					case LoadMoreDirection.Backwards:
						currentScrollDirection.current = ELoadMoreDirection.top;
						await loadMoreMessage(ELoadMoreDirection.top);
						break;
					case LoadMoreDirection.Forwards:
						currentScrollDirection.current = ELoadMoreDirection.bottom;
						await loadMoreMessage(ELoadMoreDirection.bottom);
						break;
				}
			} finally {
				isLoadMore.current = false;
			}
		},
		[loadMoreMessage]
	);

	const scrollToLastMessage = useCallback(() => {
		anchorIdRef.current = null;
		anchorTopRef.current = null;

		return new Promise((rs) => {
			if (isLoadMore.current) return rs(true);
			chatRef.current && (chatRef.current.scrollTop = chatRef.current.scrollHeight);
			rs(true);
		});
	}, []);

	useEffect(() => {
		if (dataReferences?.message_ref_id && getChatScrollBottomOffset() <= 100) {
			scrollToLastMessage();
		}
	}, [dataReferences, lastMessage, scrollToLastMessage, getChatScrollBottomOffset]);

	const handleScrollDownVisibilityChange = useCallback(
		(isVisible: boolean) => {
			const store = getStore();

			const hasMoreBottom = selectHasMoreBottomByChannelId(store.getState(), effectiveChannelId);

			if (hasMoreBottom) return;

			const showFAB = selectShowScrollDownButton(store.getState(), effectiveChannelId);
			if (showFAB === isVisible) return;

			dispatch(
				channelsActions.setScrollDownVisibility({
					channelId: effectiveChannelId,
					isVisible
				})
			);
		},
		[effectiveChannelId, dispatch]
	);

	const [isNotchShown, setIsNotchShown] = useState<boolean | undefined>();

	return (
		<>
			{isDM ? (
				<DMMessageWrapper channelId={channelId}>
					<ChatMessageList
						key={effectiveChannelId}
						isBlocked={isBlocked}
						messageIds={messageIds}
						chatRef={chatRef}
						isLoadingMoreBottomRef={isLoadingMoreBottomRef}
						isFirstJoinLoadRef={isFirstJoinLoadRef}
						isScrollTopJustUpdatedRef={isScrollTopJustUpdatedRef}
						appearanceTheme={appearanceTheme}
						lastMessageId={lastMessageId as string}
						dataReferences={dataReferences}
						idMessageNotified={idMessageNotified}
						avatarDM={avatarDM}
						username={username}
						channelId={channelId}
						topicId={topicId}
						mode={mode}
						channelLabel={channelLabel}
						onChange={handleOnChange}
						isTopic={isTopicBox}
						skipCalculateScroll={skipCalculateScroll}
						anchorIdRef={anchorIdRef}
						anchorTopRef={anchorTopRef}
						setAnchor={setAnchor}
						isPrivate={isPrivate}
						onScrollDownToggle={handleScrollDownVisibilityChange}
						onNotchToggle={setIsNotchShown}
						lastSeenAtBottomRef={lastSeenAtBottomRef}
						isJumpingToPresentRef={isJumpingToPresentRef}
					/>
				</DMMessageWrapper>
			) : (
				<ClanMessageWrapper channelId={currentChannelId || channelId}>
					<ChatMessageList
						key={effectiveChannelId}
						messageIds={messageIds}
						chatRef={chatRef}
						isLoadingMoreBottomRef={isLoadingMoreBottomRef}
						isFirstJoinLoadRef={isFirstJoinLoadRef}
						isScrollTopJustUpdatedRef={isScrollTopJustUpdatedRef}
						appearanceTheme={appearanceTheme}
						lastMessageId={lastMessageId as string}
						dataReferences={dataReferences}
						idMessageNotified={idMessageNotified}
						avatarDM={avatarDM}
						username={username}
						channelId={isTopicBox ? currentChannelId || channelId : channelId}
						topicId={topicId}
						mode={mode}
						channelLabel={channelLabel}
						onChange={handleOnChange}
						isTopic={isTopicBox}
						skipCalculateScroll={skipCalculateScroll}
						anchorIdRef={anchorIdRef}
						anchorTopRef={anchorTopRef}
						setAnchor={setAnchor}
						isPrivate={isPrivate}
						onScrollDownToggle={handleScrollDownVisibilityChange}
						onNotchToggle={setIsNotchShown}
						lastSeenAtBottomRef={lastSeenAtBottomRef}
						isJumpingToPresentRef={isJumpingToPresentRef}
					/>
				</ClanMessageWrapper>
			)}
			<ScrollDownButton
				key={effectiveChannelId}
				channelId={channelId}
				parentChannelId={currentChannelId || channelId}
				effectiveChannelId={effectiveChannelId}
				clanId={clanId}
				topicId={topicId}
				messageIds={messageIds}
				chatRef={chatRef}
				lastSeenAtBottomRef={lastSeenAtBottomRef}
				isScrollTopJustUpdatedRef={isScrollTopJustUpdatedRef}
				isJumpingToPresentRef={isJumpingToPresentRef}
				setAnchor={setAnchor}
			/>
			<NotiTopicButton channelId={channelId} />
			<HasmoreBottomTracker channelId={channelId} topicId={topicId} />
			<FirstJoinLoadTracker channelId={channelId} isFirstJoinLoadRef={isFirstJoinLoadRef} />
		</>
	);
}

const ScrollDownButton = memo(
	({
		channelId,
		parentChannelId,
		effectiveChannelId,
		clanId,
		topicId,
		messageIds,
		chatRef,
		lastSeenAtBottomRef,
		isScrollTopJustUpdatedRef,
		isJumpingToPresentRef,
		setAnchor
	}: {
		channelId: string;
		parentChannelId: string;
		effectiveChannelId: string;
		clanId: string;
		topicId?: string;
		messageIds: string[];
		chatRef: React.RefObject<HTMLDivElement>;
		lastSeenAtBottomRef: React.MutableRefObject<string | null>;
		isScrollTopJustUpdatedRef: React.MutableRefObject<boolean>;
		isJumpingToPresentRef: React.MutableRefObject<boolean>;
		setAnchor: React.MutableRefObject<number | null>;
	}) => {
		const dispatch = useAppDispatch();

		const { setSafeTimeout, clearSafeTimeout } = useSafeTimeout();
		const jumpToPresentTimeoutRef = useRef<number | null>(null);

		const isVisible = useAppSelector((state) => selectShowScrollDownButton(state, effectiveChannelId));
		const lastMessageUnreadId = useAppSelector((state) => selectUnreadMessageIdByChannelId(state, effectiveChannelId));
		const lastSent = useAppSelector((state) => selectLastSentMessageStateByChannelId(state, effectiveChannelId));
		const currentUserId = useAppSelector(selectCurrentUserId);

		const unreadCount = useMemo(() => {
			if (lastSent?.sender_id === currentUserId) {
				return 0;
			}

			let count = 0;
			const baseMessageId = lastSeenAtBottomRef.current || lastMessageUnreadId;

			if (baseMessageId && lastSent?.id) {
				try {
					count = Math.max(0, Math.round(Number((BigInt(lastSent.id) >> BigInt(22)) - (BigInt(baseMessageId) >> BigInt(22)))));
				} catch (e) {
					count = 0;
				}
			}
			return count;
		}, [lastSeenAtBottomRef.current, lastMessageUnreadId, lastSent, currentUserId]);

		const handleJumpToPresent = async () => {
			isJumpingToPresentRef.current = true;
			const isTopicContext = !!topicId;
			await dispatch(
				messagesActions.fetchMessages({
					clanId,
					channelId: isTopicContext ? parentChannelId : channelId,
					topicId: isTopicContext ? topicId : undefined,
					isFetchingLatestMessages: true,
					noCache: true,
					isClearMessage: true,
					toPresent: true
				})
			);
		};

		const handleScrollDownClick = useLastCallback(async () => {
			const messagesContainer = chatRef.current;
			if (!messagesContainer) return;
			const state = getStore().getState();

			const lastSentMessageId = selectLatestMessageId(state, effectiveChannelId);

			const jumpPresent = !!lastSentMessageId && !messageIds.includes(lastSentMessageId as string) && messageIds.length >= 20;

			if (jumpPresent) {
				await handleJumpToPresent();
			}

			requestAnimationFrame(() => {
				if (chatRef.current !== messagesContainer) return;
				const messageElements = messagesContainer.querySelectorAll<HTMLDivElement>('.message-list-item');
				const lastMessageElement = messageElements[messageElements.length - 1];
				if (!lastMessageElement) {
					return;
				}

				dispatch(messagesActions.jumToPresent({ channelId }));

				isScrollTopJustUpdatedRef.current = true;
				const wrap = messagesContainer.querySelector<HTMLElement>('.messages-wrap');
				const wrapPadBottom = wrap ? parseFloat(getComputedStyle(wrap).paddingBottom) || 0 : 0;
				animateScroll({
					container: messagesContainer,
					element: lastMessageElement,
					position: 'end',
					margin: BOTTOM_FOCUS_MARGIN + wrapPadBottom
				});
				if (jumpToPresentTimeoutRef.current) {
					clearSafeTimeout(jumpToPresentTimeoutRef.current);
				}
				jumpToPresentTimeoutRef.current = setSafeTimeout(() => {
					isScrollTopJustUpdatedRef.current = false;
					isJumpingToPresentRef.current = false;
					dispatch(
						channelsActions.setScrollPosition({
							channelId: effectiveChannelId,
							messageId: lastSentMessageId
						})
					);
					setAnchor.current = new Date().getTime();
					lastSeenAtBottomRef.current = lastSentMessageId;
					jumpToPresentTimeoutRef.current = null;
				}, 200);
			});
		});

		return (
			<button
				onClick={handleScrollDownClick}
				className={`mz-jump-fab mz-glass-surface mz-glass-pill bg-theme-primary ${
					isVisible ? 'opacity-100' : 'opacity-0'
				} cursor-pointer absolute z-10 rounded-full bg-clip-padding border border-token-border-light w-8 h-8 flex items-center justify-center bottom-5 right-[12px] transition-all duration-200 hover:scale-105 active:scale-95 active:shadow-inner`}
			>
				{unreadCount > 0 && (
					<div className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1 font-semibold">
						{unreadCount > 99 ? '99+' : unreadCount}
					</div>
				)}
				<MezonIcon icon={MzIcons20.mzArrowDown} className="text-[var(--mz-icon)]" />
			</button>
		);
	}
);

ChannelMessages.Skeleton = () => {
	if (ChannelMessage.Skeleton) {
		return <></>;
	}
};

type ChatMessageListProps = {
	messageIds: string[];
	chatRef: React.RefObject<HTMLDivElement>;
	isLoadingMoreBottomRef: React.MutableRefObject<boolean>;
	isFirstJoinLoadRef: React.MutableRefObject<boolean>;
	isScrollTopJustUpdatedRef: React.MutableRefObject<boolean>;
	skipCalculateScroll: React.MutableRefObject<boolean>;
	appearanceTheme: string;
	lastMessageId: string;
	dataReferences: ApiMessageRef;
	idMessageNotified: string;
	avatarDM?: string;
	username?: string;
	isBlocked?: boolean;
	isPrivate?: number;
	channelId: string;
	topicId?: string;
	mode: number;
	channelLabel?: string;
	onChange: (direction: LoadMoreDirection) => Promise<void>;
	isTopic?: boolean;
	anchorIdRef: React.MutableRefObject<string | null>;
	anchorTopRef: React.MutableRefObject<number | null>;
	setAnchor: React.MutableRefObject<number | null>;
	onScrollDownToggle: BooleanToVoidFunction;
	onNotchToggle: BooleanToVoidFunction;
	lastSeenAtBottomRef: React.MutableRefObject<string | null>;
	isJumpingToPresentRef: React.MutableRefObject<boolean>;
};

export function resolveShouldShowUnreadBreak({
	manualUnreadMessageId,
	messageId,
	previousMessageId,
	baseUnreadMessageId,
	lastMessageId,
	senderId,
	currentUserId
}: {
	manualUnreadMessageId?: string;
	messageId: string;
	previousMessageId?: string;
	baseUnreadMessageId?: string;
	lastMessageId?: string;
	senderId?: string;
	currentUserId?: string;
}): boolean {
	if (manualUnreadMessageId) {
		return messageId === manualUnreadMessageId;
	}
	const isPreviousMessageLastSeen = Boolean(
		baseUnreadMessageId && previousMessageId === baseUnreadMessageId && previousMessageId !== lastMessageId
	);
	return isPreviousMessageLastSeen && senderId !== currentUserId;
}

const ChatMessageList: React.FC<ChatMessageListProps> = memo(
	({
		messageIds,
		chatRef,
		isLoadingMoreBottomRef,
		isFirstJoinLoadRef,
		isScrollTopJustUpdatedRef,
		appearanceTheme,
		lastMessageId,
		dataReferences,
		idMessageNotified,

		avatarDM,
		username,
		channelId,
		topicId,
		mode,
		channelLabel,
		onChange,
		isTopic,
		skipCalculateScroll,
		anchorIdRef,
		anchorTopRef,
		setAnchor,
		isBlocked,
		isPrivate,
		onScrollDownToggle,
		onNotchToggle,
		lastSeenAtBottomRef,
		isJumpingToPresentRef
	}) => {
		const effectiveChannelId = topicId || channelId;
		const isScrollToPresentRequested = useAppSelector((state) => !!state.messages.isJumpingToPresent[effectiveChannelId]);
		const isHistoryLoading = useAppSelector((state) => selectMessageIsLoadingByChannelId(state, effectiveChannelId));
		const hasMoreTop = useAppSelector((state) => selectHasMoreMessageByChannelId(state, effectiveChannelId));
		const hasMoreBottom = useAppSelector((state) => selectHasMoreBottomByChannelId(state, effectiveChannelId));

		const dispatch = useAppDispatch();
		const { setSafeTimeout, clearSafeTimeout } = useSafeTimeout();
		const removeForceScrollTimeoutRef = useRef<number | null>(null);
		const user = useSelector(selectAllAccount);
		const currentClanUser = useAppSelector((state) => selectMemberClanByUserId(state, user?.user?.id as string));
		const lastMessage = useAppSelector((state) => selectLastMessageByChannelId(state, effectiveChannelId));
		const idMessageToJump = useSelector(selectIdMessageToJump);
		const entities = useAppSelector((state) => selectMessageEntitiesByChannelId(state, effectiveChannelId));
		const firstMsgOfThisTopic = useAppSelector((state) => selectFirstMessageOfCurrentTopic(state, channelId));
		const lastMessageUnreadId = useAppSelector((state) => selectUnreadMessageIdByChannelId(state, effectiveChannelId));

		const openEditMessageState = useSelector(selectOpenEditMessageState);
		const idMessageRefEdit = useSelector(selectIdMessageRefEdit);
		const channelDraftMessage = useAppSelector((state) => selectChannelDraftMessage(state, effectiveChannelId));

		const getIsEditing = useCallback(
			(messageId: string) => {
				return channelDraftMessage?.message_id === messageId ? openEditMessageState : openEditMessageState && idMessageRefEdit === messageId;
			},
			[channelDraftMessage?.message_id, openEditMessageState, idMessageRefEdit]
		);

		const scrollPositionRef = useRef<{ messageId?: string; offset?: number } | null>(null);

		const prevScrollHeightRef = useRef<number | null>(null);
		const prevScrollTopRef = useRef<number>(0);

		useSyncEffect(() => {
			const store = getStore();
			const state = store.getState();
			let scrollPosition = selectScrollPositionByChannelId(state, effectiveChannelId);
			if (!scrollPosition?.messageId) {
				if (lastMessageUnreadId && !hasScrolledToUnreadMap.get(effectiveChannelId) && messageIds?.length > 0) {
					scrollPosition = { messageId: lastMessageUnreadId };
					hasScrolledToUnreadMap.set(effectiveChannelId, true);
				}
			}

			scrollPositionRef.current = scrollPosition;
		}, [effectiveChannelId, lastMessageUnreadId, messageIds?.length]);

		const [getContainerHeight, prevContainerHeightRef] = useContainerHeight(chatRef, true);

		const isViewportNewest = true;
		const isUnread = true;
		const isReady = useRef(false);
		useEffect(() => {
			if (messageIds?.length > 0) {
				isReady.current = true;
			}
			return () => {
				isReady.current = false;
			};
		}, [messageIds]);

		const [forceRender, setForceRender] = useState<boolean>(false);

		const { withHistoryTriggers, backwardsTriggerRef, forwardsTriggerRef, fabTriggerRef } = useScrollHooks(
			'thread',
			chatRef,
			messageIds,
			getContainerHeight,
			isViewportNewest,
			isUnread,
			onScrollDownToggle,
			onNotchToggle,
			isReady,
			(event: { direction: LoadMoreDirection }) => {
				return onChange(event.direction);
			},
			{
				scopeId: effectiveChannelId,
				isLoading: isHistoryLoading,
				isJumping: !!idMessageToJump || isScrollToPresentRequested,
				hasMoreTop,
				hasMoreBottom
			}
		);

		const { observeIntersectionForLoading } = useMessageObservers('thread', chatRef, null, null, channelId);

		const listItemElementsRef = useRef<HTMLDivElement[]>();

		useSyncEffect(() => {
			if (idMessageToJump) {
				skipCalculateScroll.current = true;
				anchorIdRef.current = null;
				anchorTopRef.current = null;
			}
		}, [idMessageToJump]);

		const updateScrollPosition = useLastCallback(() => {
			const container = chatRef.current;
			if (!container) return;

			const isAtBottom =
				chatRef?.current &&
				Math.abs(chatRef.current.scrollHeight - chatRef.current.clientHeight - chatRef.current.scrollTop) <= BOTTOM_THRESHOLD;

			if (isAtBottom) {
				onChange(LoadMoreDirection.Forwards);
				const store = getStore();
				const hasMoreBottom = selectHasMoreBottomByChannelId(store.getState(), effectiveChannelId);
				const lastMsgId = messageIds?.at(-1);
				if (lastMsgId) {
					const message = entities[lastMsgId];

					if (message && !message?.isSending) {
						dispatch(
							channelsActions.setScrollPosition({
								channelId: effectiveChannelId,
								messageId: lastMsgId
							})
						);
						if (lastMsgId && !hasMoreBottom) {
							lastSeenAtBottomRef.current = lastMsgId;
						}
					}
				}

				if (hasMoreBottom) return;
				const showFAB = selectShowScrollDownButton(store.getState(), effectiveChannelId);
				if (!showFAB) return;
				dispatch(
					channelsActions.setScrollDownVisibility({
						channelId: effectiveChannelId,
						isVisible: false
					})
				);
				return;
			}

			const containerRect = container.getBoundingClientRect();
			const containerTop = containerRect.top;
			const containerBottom = containerRect.bottom;

			const messageElements = Array.from(container.querySelectorAll<HTMLDivElement>('.message-list-item'));
			let visibleMessageId: string | null = null;

			for (const msgElement of messageElements) {
				const rect = msgElement.getBoundingClientRect();

				if (rect.top >= containerTop && rect.top <= containerBottom) {
					visibleMessageId = msgElement.id.replace('msg-', '');
					break;
				}

				if (rect.top > containerBottom) {
					break;
				}
			}

			if (visibleMessageId) {
				dispatch(
					channelsActions.setScrollPosition({
						channelId: effectiveChannelId,
						messageId: visibleMessageId
					})
				);
			}
		});

		useLayoutEffectWithPrevDeps(
			([prevMessageIds, prevIsViewportNewest]) => {
				if (skipCalculateScroll.current) return;
				const container = chatRef.current!;
				if (!container) return;
				const containerHeight = getContainerHeight();
				const prevContainerHeight = prevContainerHeightRef.current;
				prevContainerHeightRef.current = containerHeight;

				if (
					messageIds === prevMessageIds &&
					isViewportNewest === prevIsViewportNewest &&
					containerHeight !== prevContainerHeight &&
					prevContainerHeight === undefined
				) {
					return;
				}

				listItemElementsRef.current = Array.from(container.querySelectorAll<HTMLDivElement>('.message-list-item'));

				const lastItemElement = listItemElementsRef.current[listItemElementsRef.current.length - 1];

				const hasLastMessageChanged =
					messageIds && prevMessageIds && messageIds[messageIds.length - 1] !== prevMessageIds[prevMessageIds.length - 1];
				const hasViewportShifted = messageIds?.[0] !== prevMessageIds?.[0] && messageIds?.length === MESSAGE_LIST_SLICE / 2 + 1;
				const wasMessageAdded = hasLastMessageChanged && !hasViewportShifted;

				if (
					isViewportNewest &&
					wasMessageAdded &&
					messageIds &&
					messageIds.length < MESSAGE_LIST_SLICE / 2 &&
					!container.parentElement!.classList.contains('force-messages-scroll') &&
					forceMeasure(() => (container.firstElementChild as HTMLDivElement)!.clientHeight <= container.offsetHeight * 2)
				) {
					container.parentElement!.classList.add('force-messages-scroll');

					if (removeForceScrollTimeoutRef.current) {
						clearSafeTimeout(removeForceScrollTimeoutRef.current);
					}
					removeForceScrollTimeoutRef.current = setSafeTimeout(() => {
						if (container.parentElement) {
							container.parentElement!.classList.remove('force-messages-scroll');
						}
						removeForceScrollTimeoutRef.current = null;
					}, MESSAGE_ANIMATION_DURATION);
				}

				requestForcedReflow(() => {
					const { scrollTop, scrollHeight } = container;

					const store = getStore();
					const isAtBottom = isTopic
						? Math.abs(scrollHeight - container.clientHeight - scrollTop) <= BOTTOM_THRESHOLD
						: !selectShowScrollDownButton(store.getState(), effectiveChannelId);

					const isAlreadyFocusing = false;
					if (isAtBottom && !isAlreadyFocusing) {
						if (!lastItemElement) return;

						requestMeasure(() => {
							const shouldScrollToBottom = !isBackgroundModeActive();
							if (!shouldScrollToBottom) return;
						});
					}

					const isResized = prevContainerHeight !== undefined && prevContainerHeight !== containerHeight;
					if (isResized && isAnimatingScroll()) {
						return undefined;
					}

					const anchor = anchorIdRef.current && container.querySelector(`#${anchorIdRef.current}`);

					let newScrollTop!: number;
					let shouldUpdateScrollPosition = false;

					const lastMsgId = messageIds?.at(-1) || '';
					const message = entities[lastMsgId];

					if (
						isJumpingToPresentRef.current ||
						(!isLoadingMoreBottomRef.current && !isFirstJoinLoadRef.current && isAtBottom) ||
						(user?.user?.id === lastMessage?.sender_id &&
							lastMessage?.create_time_seconds &&
							new Date().getTime() - lastMessage.create_time_seconds * 1000 < 1000)
					) {
						newScrollTop = scrollHeight;
						shouldUpdateScrollPosition = !message?.isSending;
					} else if (anchor && !isScrollTopJustUpdatedRef.current) {
						const newAnchorTop = anchor.getBoundingClientRect().top;
						newScrollTop = scrollTop + (newAnchorTop - (anchorTopRef.current || 0));
					} else if (isTopic && prevScrollHeightRef.current !== null && !isScrollTopJustUpdatedRef.current) {
						newScrollTop = prevScrollTopRef.current + (scrollHeight - prevScrollHeightRef.current);
					} else if (scrollPositionRef.current?.messageId && !isScrollTopJustUpdatedRef.current) {
						const savedMessageElement = container.querySelector(`#msg-${scrollPositionRef.current.messageId}`);
						if (savedMessageElement) {
							const savedMessageRect = savedMessageElement.getBoundingClientRect();
							const containerRect = container.getBoundingClientRect();
							newScrollTop = scrollTop + (savedMessageRect.top - containerRect.top);
						} else {
							const hasMoreBottom = selectHasMoreBottomByChannelId(store.getState() as RootState, effectiveChannelId);
							newScrollTop = scrollHeight - (hasMoreBottom ? 1000 : 0);
							shouldUpdateScrollPosition = !message?.isSending;
						}
					} else {
						const hasMoreBottom = selectHasMoreBottomByChannelId(store.getState() as RootState, effectiveChannelId);
						newScrollTop = scrollHeight - (hasMoreBottom ? 1000 : 0);
						shouldUpdateScrollPosition = !message?.isSending;
					}

					return () => {
						resetScroll(container, Math.ceil(newScrollTop));

						if (message && shouldUpdateScrollPosition) {
							dispatch(
								channelsActions.setScrollPosition({
									channelId: effectiveChannelId,
									messageId: lastMsgId
								})
							);
						}

						if (isJumpingToPresentRef.current) {
							isJumpingToPresentRef.current = false;
						}

						isLoadingMoreBottomRef.current = false;
						isFirstJoinLoadRef.current = false;
					};
				});
			},
			[messageIds, isViewportNewest, getContainerHeight, prevContainerHeightRef, effectiveChannelId]
		);

		useLayoutEffect(() => {
			const container = chatRef.current;
			if (!isScrollToPresentRequested || !container) return;

			let cancelled = false;
			requestForcedReflow(() => {
				if (cancelled || chatRef.current !== container) return;

				return () => {
					if (cancelled || chatRef.current !== container) return;
					// Read the height after earlier layout mutations have finished.
					resetScroll(container, container.scrollHeight);
					anchorIdRef.current = null;
					anchorTopRef.current = null;
					scrollPositionRef.current = null;
					const lastId = messageIds.at(-1);
					if (lastId && !entities[lastId]?.isSending) {
						lastSeenAtBottomRef.current = lastId;
						dispatch(channelsActions.setScrollPosition({ channelId: effectiveChannelId, messageId: lastId }));
					}
					dispatch(channelsActions.setScrollDownVisibility({ channelId: effectiveChannelId, isVisible: false }));
					dispatch(messagesActions.setIsJumpingToPresent({ channelId: effectiveChannelId, status: false }));
				};
			});

			return () => {
				cancelled = true;
			};
		}, [chatRef, isScrollToPresentRequested, messageIds, entities, effectiveChannelId, dispatch, anchorIdRef, anchorTopRef, lastSeenAtBottomRef]);

		const rememberScrollPositionRef = useStateRef(() => {
			if (!messageIds || !listItemElementsRef.current || isFirstJoinLoadRef.current) {
				return;
			}

			const preservedItemElements = listItemElementsRef.current.filter((element) => messageIds.includes(element.id?.replace('msg-', '')));

			const anchor = preservedItemElements[1] || preservedItemElements[0];

			if (!anchor) {
				return;
			}
			anchorIdRef.current = anchor.id;
			anchorTopRef.current = anchor.getBoundingClientRect().top;
		});

		useEffect(() => {
			if (!setAnchor?.current) return;
			const container = chatRef?.current;
			if (!container) return;

			listItemElementsRef.current = Array.from(container.querySelectorAll<HTMLDivElement>('.message-list-item'));
			rememberScrollPositionRef.current();
		}, [setAnchor?.current, rememberScrollPositionRef]);

		useSyncEffect(
			() =>
				forceMeasure(() => {
					if (isTopic) {
						const container = chatRef?.current;
						if (container) {
							prevScrollHeightRef.current = container.scrollHeight;
							prevScrollTopRef.current = container.scrollTop;
						}
					}
					rememberScrollPositionRef.current();
				}),
			[messageIds, isViewportNewest, rememberScrollPositionRef, isTopic, chatRef]
		);

		useEffect(() => rememberScrollPositionRef.current(), [getContainerHeight, rememberScrollPositionRef]);

		const msgIdJumpHightlight = useRef<string | null>(null);
		const jumpHighlightTimeoutRef = useRef<number | null>(null);

		useEffect(() => {
			if (!idMessageToJump?.id) {
				if (skipCalculateScroll.current) {
					skipCalculateScroll.current = false;
				}
				return;
			}

			const scrollToMessage = (messageId: string) => {
				const messageElement = chatRef.current?.querySelector(`#msg-${messageId}`);
				if (messageElement) {
					setAnchor.current = new Date().getTime();
					isScrollTopJustUpdatedRef.current = true;
					messageElement.scrollIntoView({ behavior: 'auto', block: 'center' });
					requestAnimationFrame(() => {
						isScrollTopJustUpdatedRef.current = false;
					});
				}
			};
			const store = getStore();
			const isMessageExist = selectIsMessageIdExist(store.getState() as RootState, effectiveChannelId, idMessageToJump?.id);

			if (idMessageToJump && isMessageExist) {
				if (idMessageToJump.id === 'temp') return;
				scrollToMessage(idMessageToJump.id);
				msgIdJumpHightlight.current = idMessageToJump.id;
				dispatch(messagesActions.setIdMessageToJump(null));

				if (jumpHighlightTimeoutRef.current) {
					clearSafeTimeout(jumpHighlightTimeoutRef.current);
				}
				jumpHighlightTimeoutRef.current = setSafeTimeout(() => {
					msgIdJumpHightlight.current = null;
					setForceRender((prev) => !prev);
					jumpHighlightTimeoutRef.current = null;
				}, 1000);
			}
		}, [
			idMessageToJump,
			effectiveChannelId,
			clearSafeTimeout,
			dispatch,
			setSafeTimeout,
			chatRef,
			isScrollTopJustUpdatedRef,
			setAnchor,
			skipCalculateScroll
		]);

		const quickReaction = useQuickReactionEmoji();
		const isQuickReactionEnabled = useSelector(selectIsQuickReactionEnabled);
		const isBanned = useAppSelector((state) => selectBanMeInChannel(state, channelId));
		const [canSendMessage] = usePermissionChecker([EOverriddenPermission.sendMessage], channelId);
		const canReact = isDMStreamMode(mode) ? !isBlocked : canSendMessage;
		const canQuickReact = isQuickReactionEnabled && !!quickReaction?.id && canReact && !isBanned && !hasMoreBottom;
		const quickReactionCandidateId = canQuickReact ? getQuickReactionCandidateId(entities, messageIds, user?.user?.id) : undefined;
		const [settledQuickReactionId, setSettledQuickReactionId] = useState(quickReactionCandidateId);
		const isQuickReactionSettled =
			!quickReactionCandidateId ||
			quickReactionCandidateId === settledQuickReactionId ||
			Date.now() - (entities[quickReactionCandidateId].create_time_seconds ?? 0) * 1000 >= QUICK_REACTION_OLD_MESSAGE;
		const quickReactionTargetId = isQuickReactionSettled ? quickReactionCandidateId : undefined;

		useEffect(() => {
			if (isQuickReactionSettled) return;
			const timeoutId = setTimeout(() => setSettledQuickReactionId(quickReactionCandidateId), QUICK_REACTION_SETTLE_DELAY);
			return () => clearTimeout(timeoutId);
		}, [isQuickReactionSettled, quickReactionCandidateId]);

		useLayoutEffect(() => {
			const container = chatRef.current;
			if (!quickReactionTargetId || !container) return;
			if (container.scrollHeight - container.clientHeight - container.scrollTop <= QUICK_REACTION_BOTTOM_THRESHOLD) {
				resetScroll(container, container.scrollHeight);
			}
		}, [chatRef, quickReactionTargetId]);

		const { showMessageContextMenu, selectedMessageId } = useMessageContextMenu();
		const manualUnreadMessageId = useAppSelector((state) => selectManualUnreadMessageId(state, effectiveChannelId));

		const renderedMessages = useMemo(() => {
			const baseUnreadMessageId = lastSeenAtBottomRef.current || lastMessageUnreadId;
			return messageIds.map((messageId, index) => {
				const checkMessageTargetToMoved = msgIdJumpHightlight.current === messageId && messageId !== lastMessageId;
				const messageReplyHighlight = (dataReferences?.message_ref_id && dataReferences?.message_ref_id === messageId) || false;
				const isSelected = selectedMessageId === messageId;
				const isEditing = getIsEditing(messageId);
				const previousMessageId = messageIds[index - 1];
				const isUnreadBreak = resolveShouldShowUnreadBreak({
					manualUnreadMessageId,
					messageId,
					previousMessageId,
					baseUnreadMessageId,
					lastMessageId,
					senderId: entities[messageId]?.sender_id,
					currentUserId: user?.user?.id
				});
				const shouldShowUnreadBreak =
					isUnreadBreak && (Boolean(manualUnreadMessageId) || !isOwnMessage(entities, messageIds, index, user?.user?.id));

				return (
					<MemorizedChannelMessage
						key={entities[messageId]?.temp_id || messageId}
						index={index}
						message={entities[messageId]}
						previousMessage={entities[messageIds[index - 1]]}
						avatarDM={avatarDM}
						username={username}
						messageId={messageId}
						nextMessageId={messageIds[index + 1]}
						channelId={channelId}
						isHighlight={messageId === idMessageNotified}
						mode={mode}
						channelLabel={channelLabel ?? ''}
						isPrivate={isPrivate}
						checkMessageTargetToMoved={checkMessageTargetToMoved}
						messageReplyHighlight={messageReplyHighlight}
						isTopic={isTopic}
						canSendMessage={canSendMessage}
						observeIntersectionForLoading={observeIntersectionForLoading}
						user={currentClanUser || user}
						showMessageContextMenu={showMessageContextMenu}
						isSelected={isSelected}
						isEditing={isEditing}
						shouldShowUnreadBreak={!!shouldShowUnreadBreak}
						isQuickReactionTarget={messageId === quickReactionTargetId}
					/>
				);
			});
		}, [
			messageIds,
			avatarDM,
			canSendMessage,
			channelId,
			channelLabel,
			dataReferences?.message_ref_id,
			entities,
			idMessageNotified,
			idMessageToJump?.id,
			isTopic,
			lastMessageId,
			lastMessageUnreadId,
			manualUnreadMessageId,
			mode,
			username,
			selectedMessageId,
			getIsEditing,
			forceRender,
			currentClanUser,
			user,
			observeIntersectionForLoading,
			showMessageContextMenu,
			isPrivate,
			quickReactionTargetId
		]);

		useEffect(() => {
			const container = chatRef.current;
			if (!container) return;

			const onScrollEnd = () => {
				requestMeasure(() => {
					if (isScrollTopJustUpdatedRef.current) return;
					updateScrollPosition();
				});
			};

			container.addEventListener('scrollend', onScrollEnd);
			return () => {
				container.removeEventListener('scrollend', onScrollEnd);
			};
		}, [chatRef, isScrollTopJustUpdatedRef, updateScrollPosition]);

		const scrollTimeoutId2 = useRef<NodeJS.Timeout | null>(null);
		const handleWheel = useLastCallback(() => {
			toggleDisableHover(chatRef.current, scrollTimeoutId2);
		});

		return (
			<div className="w-full h-full relative messages-container select-text bg-theme-chat ">
				<StickyLoadingIndicator channelId={topicId || channelId} messageCount={messageIds?.length} />
				<div onWheelCapture={handleWheel} ref={chatRef} className={'messages-scroll outline-none w-full scroll-big'}>
					<div className="messages-wrap flex flex-col min-h-full mt-auto justify-end">
						{isTopic && firstMsgOfThisTopic && (
							<div className={`fullBoxText relative group ${firstMsgOfThisTopic?.references?.[0]?.message_ref_id ? 'pt-3' : ''}`}>
								<MessageWithUser
									isTopic={isTopic}
									allowDisplayShortProfile={true}
									message={firstMsgOfThisTopic}
									mode={mode}
									user={currentClanUser || user}
								/>
							</div>
						)}
						{withHistoryTriggers && <div ref={backwardsTriggerRef} key="backwards-trigger" className="backwards-trigger" />}
						{messageIds?.[0] && <LoadingSkeletonMessages channelId={channelId} isTopic={isTopic} topicId={topicId} />}
						{renderedMessages}
						{withHistoryTriggers && <div ref={forwardsTriggerRef} key="forwards-trigger" className="forwards-trigger" />}

						<div ref={fabTriggerRef} key="fab-trigger" className="fab-trigger"></div>
						<div className="mz-messages-bottom-spacer h-[20px] w-[1px] pointer-events-none"></div>
					</div>
				</div>
			</div>
		);
	},
	(prev, curr) => {
		return (
			prev.channelId === curr.channelId &&
			prev.messageIds === curr.messageIds &&
			prev.lastMessageId === curr.lastMessageId &&
			prev.dataReferences === curr.dataReferences &&
			prev.idMessageNotified === curr.idMessageNotified &&
			prev.appearanceTheme === curr.appearanceTheme &&
			prev.avatarDM === curr.avatarDM &&
			prev.channelLabel === curr.channelLabel &&
			prev.isBlocked === curr.isBlocked
		);
	}
);

const MemoizedChannelMessages = memo(
	ChannelMessages,
	(prev, cur) =>
		prev.channelId === cur.channelId &&
		prev.topicId === cur.topicId &&
		prev.avatarDM === cur.avatarDM &&
		prev.channelLabel === cur.channelLabel &&
		prev.isBlocked === cur.isBlocked
) as unknown as typeof ChannelMessages & {
	Skeleton: typeof ChannelMessages.Skeleton;
};

export default MemoizedChannelMessages;

(MemoizedChannelMessages as any).displayName = 'MemoizedChannelMessages';

/**
 * Long enough that a channel whose history is already cached never flashes a
 * skeleton it does not need, short enough that a channel being fetched shows one
 * instead of an empty page. The old second-long wait outlasted most fetches, so
 * opening a channel just went blank and then filled in — the skeleton was there
 * but almost never on screen.
 */
const LOAD_SKELETON_DELAY_MS = 120;

const StickyLoadingIndicator = memo(({ channelId, messageCount }: { channelId: string; messageCount: number }) => {
	const isLoading = useAppSelector((state) => selectMessageIsLoadingByChannelId(state, channelId));
	const [showLoading, setShowLoading] = useState(false);

	useEffect(() => {
		let timeoutId: NodeJS.Timeout;
		if (isLoading && !messageCount) {
			timeoutId = setTimeout(() => {
				setShowLoading(true);
			}, LOAD_SKELETON_DELAY_MS);
		} else {
			setShowLoading(false);
		}

		return () => {
			if (timeoutId) {
				clearTimeout(timeoutId);
			}
		};
	}, [isLoading, messageCount]);

	if (!showLoading) return null;

	return <MessageSkeleton className="mr-auto" randomKey={`StickyLoadingIndicator`} />;
});

StickyLoadingIndicator.displayName = 'StickyLoadingIndicator';

interface MessageSkeletonProps {
	count?: number;
	className?: string;
	randomKey?: string;
}

const LoadingSkeletonMessages = memo(
	({ channelId, isTopic, topicId }: { channelId: string; isTopic?: boolean; topicId?: string }) => {
		const scopeId = isTopic ? topicId || channelId : channelId;
		const hasMoreTop = useAppSelector((state) => selectHasMoreMessageByChannelId(state, scopeId));
		const isLoading = useAppSelector((state) => selectMessageIsLoadingByChannelId(state, scopeId));
		if (!hasMoreTop || !isLoading) return null;
		return (
			<div id="msg-loading-top" className="py-2">
				<MessageSkeleton randomKey={scopeId} />
			</div>
		);
	},
	(prev, next) => {
		return prev.channelId === next.channelId && prev.isTopic === next.isTopic && prev.topicId === next.topicId;
	}
);

LoadingSkeletonMessages.displayName = 'LoadingSkeletonMessages';

const SKELETON_ITEMS = [
	{ line1: [75, 68, 82, 91, 77], line2: [88, 71, 94, 83, 69], image: 180 },
	{ line1: [82, 95, 73, 87, 91], line2: [76, 89, 84, 78, 93], image: 220 },
	{ line1: [68, 84, 92, 77, 85], line2: [91, 73, 88, 95, 81], image: 150 },
	{ line1: [91, 72, 86, 94, 79], line2: [84, 97, 76, 89, 85], image: 200 },
	{ line1: [77, 89, 81, 93, 88], line2: [79, 92, 87, 74, 96], image: 170 }
] as const;

// Pre-compute style objects to avoid recreating them on every render
const SKELETON_LINE_STYLES = SKELETON_ITEMS.map((item) => ({
	line1: item.line1.map((width) => ({ width: `${width}%` })),
	line2: item.line2.map((width) => ({ width: `${width}%` })),
	image: { width: item.image, height: 120, maxWidth: '100%' }
}));

export const MessageSkeleton = memo(
	function MessageSkeleton({ className, randomKey = 'skeleton' }: MessageSkeletonProps) {
		return (
			<div className={buildClassName('flex flex-col px-4 py-2 w-[60%] h-[1000px] overflow-hidden', className)}>
				{SKELETON_ITEMS.map((item, index) => {
					const styles = SKELETON_LINE_STYLES[index];
					return (
						<div key={`${randomKey}-${index}`} className="flex items-start gap-3 pb-4">
							<div className="rounded-full dark:bg-skeleton-dark bg-skeleton-white h-10 w-10 flex-shrink-0" />

							<div className="flex-1 py-2">
								<div className="flex items-center gap-2 pb-2">
									<div className="h-4 dark:bg-skeleton-dark bg-skeleton-white rounded w-24" />
									<div className="h-3 dark:bg-skeleton-dark bg-skeleton-white rounded w-16" />
								</div>

								<div className="flex gap-2">
									{item.line1.map((_, i) => (
										<div key={i} className="h-4 dark:bg-skeleton-dark bg-skeleton-white rounded" style={styles.line1[i]} />
									))}
								</div>

								<div className="flex gap-2 pt-2">
									{item.line2.map((_, i) => (
										<div key={i} className="h-4 dark:bg-skeleton-dark bg-skeleton-white rounded" style={styles.line2[i]} />
									))}
								</div>

								<div className="dark:bg-skeleton-dark bg-skeleton-white rounded-md mt-2" style={styles.image} />
							</div>
						</div>
					);
				})}
			</div>
		);
	},
	(prevProps, nextProps) => {
		return prevProps.randomKey === nextProps.randomKey;
	}
);
