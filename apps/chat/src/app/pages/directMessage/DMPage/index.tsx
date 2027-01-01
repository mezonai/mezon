import {
	ContactLinkReminderBar,
	DirectMessageBox,
	DirectMessageContextMenuProvider,
	DMCT_GROUP_CHAT_ID,
	FileUploadByDnD,
	GifStickerEmojiPopup,
	MemberListGroupChat,
	ModalInputMessageBuzz,
	ModalUserProfile,
	SearchMessageChannelRender
} from '@mezon/components';
import {
	EmojiSuggestionProvider,
	useApp,
	useAppParams,
	useAuth,
	useDragAndDrop,
	useGifsStickersEmoji,
	useSearchMessages,
	useSeenMessagePool
} from '@mezon/core';
import type { DirectEntity } from '@mezon/store';
import {
	channelMetaActions,
	directActions,
	directMetaActions,
	e2eeActions,
	EStateFriend,
	getStore,
	gifsStickerEmojiActions,
	selectAudioDialTone,
	selectCloseMenu,
	selectCurrentChannelId,
	selectCurrentDM,
	selectDirectById,
	selectDirectLoadingStatus,
	selectDmGroupById,
	selectDmGroupCurrentId,
	selectFriendById,
	selectHasKeyE2ee,
	selectIsChannelManuallyUnread,
	selectIsSearchMessage,
	selectIsShowCreateThread,
	selectIsShowMemberListDM,
	selectIsUseProfileDM,
	selectLastMessageViewportByChannelId,
	selectLastSeenMessageIdDM,
	selectLastSentMessageStateByChannelId,
	selectPositionEmojiButtonSmile,
	selectReactionTopState,
	selectSearchMessagesLoadingStatus,
	selectSignalingDataByUserId,
	selectStatusMenu,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import { EmojiPlaces, generateE2eId, isBackgroundModeActive, SubPanelName, useBackgroundMode } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { DragEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useComposerDockHeight } from '../../../hooks/useComposerDockHeight';
import ChannelMessages from '../../channel/ChannelMessages';
import { ChannelTyping } from '../../channel/ChannelTyping';

const ChannelSeen = memo(({ channelId }: { channelId: string }) => {
	const dispatch = useAppDispatch();
	const lastMessageViewport = useAppSelector((state) => selectLastMessageViewportByChannelId(state, channelId));
	const lastMessageChannel = useAppSelector((state) => selectLastSentMessageStateByChannelId(state, channelId));
	const lastSeenMessageId = useAppSelector((state) => selectLastSeenMessageIdDM(state, channelId));
	const isManuallyUnread = useAppSelector((state) => selectIsChannelManuallyUnread(state, channelId));
	const { markAsReadSeen } = useSeenMessagePool();

	const isMounted = useRef(false);
	const isWindowFocused = !isBackgroundModeActive();

	const markMessageAsRead = useCallback(() => {
		if (isManuallyUnread) return;
		if (!lastMessageViewport || !lastMessageChannel || lastMessageViewport?.isSending) return;
		const store = getStore();
		const state = store.getState();
		const currentDmGroup = selectDmGroupById(state, channelId ?? '');
		const mode = currentDmGroup?.type === ChannelType.CHANNEL_TYPE_GROUP ? ChannelStreamMode.STREAM_MODE_GROUP : ChannelStreamMode.STREAM_MODE_DM;
		if (lastSeenMessageId && lastMessageViewport?.id) {
			try {
				const distance = Math.round(Number((BigInt(lastMessageViewport.id) >> BigInt(22)) - (BigInt(lastSeenMessageId) >> BigInt(22))));
				if (distance > 0) {
					dispatch(directMetaActions.updateLastSeenTime(lastMessageViewport));
					markAsReadSeen(lastMessageViewport, mode, 0);
					return;
				}
			} catch (error) {
				//
			}
		}

		const isLastMessage = lastMessageViewport.id === lastMessageChannel.id;

		if (isLastMessage || lastSeenMessageId === undefined) {
			dispatch(directMetaActions.updateLastSeenTime(lastMessageViewport));
			markAsReadSeen(lastMessageViewport, mode, 0);
		}
	}, [lastMessageViewport, lastMessageChannel, lastSeenMessageId, isManuallyUnread, markAsReadSeen, dispatch, channelId]);

	const updateChannelSeenState = useCallback(
		(channelId: string) => {
			dispatch(directActions.setActiveDirect({ directId: channelId }));
		},
		[dispatch]
	);

	useEffect(() => {
		dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
	}, [dispatch, channelId]);

	useEffect(() => {
		if (lastMessageViewport && isWindowFocused && !isManuallyUnread) {
			markMessageAsRead();
		}
	}, [lastMessageViewport, isWindowFocused, isManuallyUnread, markMessageAsRead, dispatch, channelId, lastSeenMessageId]);

	useEffect(() => {
		return () => {
			if (channelId) {
				dispatch(channelMetaActions.setChannelManuallyUnread({ channelId, messageId: null, keepMarker: true }));
			}
		};
	}, [channelId, dispatch]);

	useEffect(() => {
		if (isMounted.current || !lastMessageViewport) return;
		isMounted.current = true;
		updateChannelSeenState(channelId);
	}, [channelId, lastMessageViewport, updateChannelSeenState]);

	useBackgroundMode(undefined, markMessageAsRead);

	return null;
});

function DirectSeenListener({
	channelId,
	mode,
	currentChannel,
	isBlocked
}: {
	channelId: string;
	mode: number;
	currentChannel: DirectEntity | null;
	isBlocked: boolean;
}) {
	return (
		<>
			<ChannelSeen channelId={channelId} />
			<KeyPressListener currentChannel={currentChannel} mode={mode} isBlocked={isBlocked} />
		</>
	);
}

const DirectMessage = () => {
	const { t } = useTranslation('message');
	const currentDirect = useSelector(selectCurrentDM);
	const currentDirectId = useSelector(selectDmGroupCurrentId);
	const { directId: routeDirectId = '', type: routeType } = useAppParams();
	const directId = currentDirect?.id;
	const resolvedDirectId = directId ?? currentDirectId ?? routeDirectId;
	const { draggingState, setDraggingState } = useDragAndDrop();
	const isShowMemberListDM = useSelector(selectIsShowMemberListDM);
	const isUseProfileDM = useSelector(selectIsUseProfileDM);
	const isSearchMessage = useAppSelector((state) => selectIsSearchMessage(state, resolvedDirectId));
	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const { userId } = useAuth();
	const directMessage = useAppSelector((state) => selectDirectById(state, resolvedDirectId));
	const hasKeyE2ee = useSelector(selectHasKeyE2ee);
	const loadingStatus = useSelector(selectDirectLoadingStatus);
	const loadedChannelsRef = useRef<Set<string>>(new Set());

	const messagesContainerRef = useRef<HTMLDivElement>(null);
	const { setMainColRef, setComposerDockRef } = useComposerDockHeight();

	const currentDmGroup = useSelector((state) => selectDmGroupById(state, resolvedDirectId));

	const resolvedChannelType = useMemo(() => {
		const fromEntity = currentDmGroup?.type;
		if (fromEntity !== undefined && fromEntity !== null) return fromEntity;
		const parsed = Number(routeType);
		return Number.isFinite(parsed) ? parsed : ChannelType.CHANNEL_TYPE_DM;
	}, [currentDmGroup?.type, routeType]);

	const [detailLoadFailed, setDetailLoadFailed] = useState(false);

	useEffect(() => {
		if (!resolvedDirectId) {
			setDetailLoadFailed(false);
			return;
		}
		if (currentDmGroup) {
			setDetailLoadFailed(false);
			return;
		}
		if (loadingStatus !== 'loaded') {
			return;
		}
		const isActiveDmSelection = Boolean(currentDirectId) && currentDirectId === resolvedDirectId;
		if (!isActiveDmSelection) {
			setDetailLoadFailed(true);
			if (routeDirectId) {
				navigate('/chat/direct/friends', { replace: true });
			}
			return;
		}
		setDetailLoadFailed(false);
		let cancelled = false;
		void dispatch(directActions.fetchDirectDetail({ directId: resolvedDirectId }))
			.unwrap()
			.catch(() => {
				if (!cancelled) setDetailLoadFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [resolvedDirectId, currentDmGroup, currentDirectId, dispatch, loadingStatus, navigate, routeDirectId]);

	const reactionTopState = useSelector(selectReactionTopState);
	const { subPanelActive } = useGifsStickersEmoji();
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const isShowCreateThread = useSelector((state) => selectIsShowCreateThread(state, currentChannelId as string));
	const { isShowMemberList, setIsShowMemberList } = useApp();
	const positionOfSmileButton = useSelector(selectPositionEmojiButtonSmile);
	const isPlayDialTone = useSelector(selectAudioDialTone);
	const signalingData = useAppSelector((state) => selectSignalingDataByUserId(state, userId || ''));
	const isHaveCallInChannel = useMemo(() => {
		return currentDmGroup?.user_ids?.some((i) => i === signalingData?.[0]?.callerId);
	}, [currentDmGroup?.user_ids, signalingData]);

	const HEIGHT_EMOJI_PANEL = 457;
	const WIDTH_EMOJI_PANEL = 500;

	const distanceToBottom = window.innerHeight - positionOfSmileButton.bottom;
	const distanceToRight = window.innerWidth - positionOfSmileButton.right;
	let topPositionEmojiPanel: string;

	if (distanceToBottom < HEIGHT_EMOJI_PANEL) {
		topPositionEmojiPanel = 'auto';
	} else if (positionOfSmileButton.top < 100) {
		topPositionEmojiPanel = `${positionOfSmileButton.top}px`;
	} else {
		topPositionEmojiPanel = `${positionOfSmileButton.top - 100}px`;
	}
	const handleDragEnter = (e: DragEvent) => {
		e.preventDefault();
		e.stopPropagation();
		if (!isBlocked && e.dataTransfer?.types.includes('Files')) {
			setDraggingState(true);
		}
	};
	const checkTypeDm = useMemo(
		() => (resolvedChannelType === ChannelType.CHANNEL_TYPE_GROUP ? isShowMemberListDM : isUseProfileDM),
		[isShowMemberListDM, isUseProfileDM, resolvedChannelType]
	);
	useEffect(() => {
		if (isShowCreateThread) {
			setIsShowMemberList(false);
		}
	}, [isShowCreateThread, setIsShowMemberList]);

	const messagesContainerRect =
		subPanelActive === SubPanelName.EMOJI_REACTION_RIGHT ? messagesContainerRef.current?.getBoundingClientRect() : undefined;
	const setMarginleft = messagesContainerRect ? window.innerWidth - messagesContainerRect.right + 155 : 0;

	const isDmChannel = useMemo(
		() => (currentDmGroup?.type ?? resolvedChannelType) !== ChannelType.CHANNEL_TYPE_GROUP,
		[currentDmGroup?.type, resolvedChannelType]
	);
	const dmPeerId = currentDmGroup?.user_ids?.find((id) => id !== userId) || '';
	const dmFriendState = useAppSelector((state) => selectFriendById(state, dmPeerId)?.state);
	const isBlocked = resolvedChannelType === ChannelType.CHANNEL_TYPE_DM && dmFriendState === EStateFriend.BLOCK;
	useEffect(() => {
		if (!isBlocked) return;
		setDraggingState(false);
		dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
	}, [isBlocked, setDraggingState, dispatch]);

	const isDmWithoutParticipants = useMemo(() => {
		return currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM && (!currentDmGroup.user_ids || currentDmGroup.user_ids.length === 0);
	}, [currentDmGroup?.type, currentDmGroup?.user_ids]);

	// eslint-disable-next-line @typescript-eslint/no-empty-function
	const handleClose = useCallback(() => {}, []);

	const mode = useMemo(() => {
		const t = currentDmGroup?.type ?? resolvedChannelType;
		return t === ChannelType.CHANNEL_TYPE_GROUP ? ChannelStreamMode.STREAM_MODE_GROUP : ChannelStreamMode.STREAM_MODE_DM;
	}, [currentDmGroup?.type, resolvedChannelType]);

	const dmUploadChannelId = useMemo(() => {
		if (!currentDmGroup) {
			return '';
		}
		return currentDmGroup.channel_id || currentDmGroup.id || '';
	}, [currentDmGroup]);

	useEffect(() => {
		if (directMessage && directMessage?.e2ee && !hasKeyE2ee) {
			dispatch(e2eeActions.setOpenModalE2ee(true));
		}
	}, [directMessage, dispatch, hasKeyE2ee]);

	if (loadingStatus === 'loaded' && resolvedDirectId) {
		loadedChannelsRef.current.add(resolvedDirectId);
	}

	const isWaitingForDmListOnly =
		(loadingStatus === 'loading' || loadingStatus === 'not loaded') && !loadedChannelsRef.current.has(resolvedDirectId) && !resolvedDirectId;

	if (isWaitingForDmListOnly) {
		return null;
	}

	const waitingForDmHydration = Boolean(resolvedDirectId) && !currentDmGroup && loadingStatus === 'loaded' && !detailLoadFailed;
	if (waitingForDmHydration) {
		return null;
	}

	return (
		<>
			{!isBlocked && draggingState && dmUploadChannelId ? <FileUploadByDnD currentId={dmUploadChannelId} /> : null}
			<div
				className={`mz-chat-island flex flex-col flex-1 shrink min-w-0 bg-transparent h-heightWithoutTopBar overflow-visible relative mt-[calc(50px_+_var(--mz-audio-bar-shift,0px))] bg-theme-chat text-theme-text`}
				onDragEnter={handleDragEnter}
			>
				<div
					className={`cotain-strict flex flex-row flex-1 w-full ${isHaveCallInChannel || isPlayDialTone ? 'h-heightCallDm' : 'h-heightWithoutTopBar mz-chat-body-row'}`}
				>
					<div
						ref={setMainColRef}
						className={`mz-chat-main-col flex-col flex-1 h-full max-h-messageViewChatDM ${isUseProfileDM || isShowMemberListDM ? 'w-widthDmProfile' : isSearchMessage ? 'w-widthSearchMessage' : 'w-full'} ${checkTypeDm ? 'sbm:flex hidden' : 'flex'}`}
					>
						<div className="mz-chat-stage-card flex min-h-0 flex-shrink flex-col">
							<div className="mz-banner-below-topbar flex-shrink-0">
								<ContactLinkReminderBar />
							</div>
							<div
								className={`mz-chat-scroll-stage relative overflow-y-auto  h-heightMessageViewChatDM flex-shrink`}
								ref={messagesContainerRef}
							>
								{
									<ChannelMessages
										clanId="0"
										isDM={true}
										isBlocked={isBlocked}
										channelId={resolvedDirectId}
										isPrivate={currentDmGroup?.channel_private}
										channelLabel={currentDmGroup?.channel_label}
										username={isDmChannel ? currentDmGroup?.usernames?.at(-1) : undefined}
										type={isDmChannel ? ChannelType.CHANNEL_TYPE_DM : ChannelType.CHANNEL_TYPE_GROUP}
										mode={mode}
										avatarDM={isDmChannel ? currentDmGroup?.avatars?.at(-1) : '/assets/images/avatar-group.png'}
									/>
								}
							</div>
						</div>

						{subPanelActive === SubPanelName.EMOJI_REACTION_RIGHT && (
							<div
								id="emojiPicker"
								className={`z-20 fixed size-[500px] max-sm:hidden right-1 ${closeMenu && !statusMenu && 'w-[370px]'} ${reactionTopState ? 'top-[calc(5rem_+_var(--mz-audio-bar-h,0px))]' : 'bottom-20'} ${isShowCreateThread && 'ssm:right-[650px]'} ${isShowMemberList && 'ssm:right-[420px]'} ${!isShowCreateThread && !isShowMemberList && 'ssm:right-44'}`}
								style={{
									right: setMarginleft
								}}
							>
								<div className="mb-0 z-10 h-full">
									<GifStickerEmojiPopup mode={mode} emojiAction={EmojiPlaces.EMOJI_REACTION} />
								</div>
							</div>
						)}
						{subPanelActive === SubPanelName.EMOJI_REACTION_BOTTOM && (
							<div
								className={`fixed z-50 max-sm:hidden duration-300 ease-in-out animate-fly_in`}
								style={{
									top: topPositionEmojiPanel,
									bottom: distanceToBottom < HEIGHT_EMOJI_PANEL ? '0' : 'auto',
									left:
										distanceToRight < WIDTH_EMOJI_PANEL
											? `${positionOfSmileButton.left - WIDTH_EMOJI_PANEL}px`
											: `${positionOfSmileButton.right}px`
								}}
							>
								<div className="mb-0 z-50 h-full ">
									<GifStickerEmojiPopup mode={mode} emojiAction={EmojiPlaces.EMOJI_REACTION} />
								</div>
							</div>
						)}

						<div ref={setComposerDockRef} className="mz-composer-dock flex-shrink-0 flex flex-col bg-theme-chat  h-auto relative">
							{currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM && (isDmWithoutParticipants || isBlocked) ? (
								<div
									className="mz-glass-surface mz-composer-notice relative h-11 opacity-80 bg-theme-input ml-4 mb-4 p-2 w-widthInputViewChannelPermission text-theme-primary rounded"
									data-e2e={generateE2eId('chat.message_box.input.no_permission')}
								>
									<p className="truncate">{t('noSendMessagePermission')}</p>
								</div>
							) : (
								<>
									<DirectMessageBox direct={currentDmGroup} mode={mode} />
									{resolvedDirectId && <ChannelTyping channelId={resolvedDirectId} mode={mode} isPublic={false} isDM={true} />}
								</>
							)}
						</div>
					</div>
					{resolvedChannelType === ChannelType.CHANNEL_TYPE_GROUP && isShowMemberListDM && (
						<DirectMessageContextMenuProvider
							contextMenuId={DMCT_GROUP_CHAT_ID}
							dataMemberCreate={{ createId: currentDmGroup?.creator_id || '' }}
						>
							<div
								className={`mz-right-subpanel mz-dm-member-subpanel contain-strict text-theme-primary bg-active-friend-list overflow-y-scroll h-[calc(100vh_-_50px_-_var(--mz-audio-bar-h,0px))] thread-scroll ${isShowMemberListDM ? 'flex' : 'hidden'} ${closeMenu ? 'w-full' : 'w-[241px]'}`}
							>
								<MemberListGroupChat directMessageId={resolvedDirectId} createId={currentDmGroup?.creator_id} />
							</div>
						</DirectMessageContextMenuProvider>
					)}

					{resolvedChannelType === ChannelType.CHANNEL_TYPE_DM && isUseProfileDM && (
						<div
							className={`mz-right-subpanel mz-dm-profile-subpanel bg-active-friend-list ${isUseProfileDM ? 'flex' : 'hidden'} ${closeMenu ? 'w-full' : 'w-widthDmProfile'}`}
						>
							<ModalUserProfile
								onClose={handleClose}
								userID={Array.isArray(currentDmGroup?.user_ids) ? currentDmGroup?.user_ids[0] : currentDmGroup?.user_ids}
								classWrapper="w-full"
								classBanner="h-[120px]"
								showNote={true}
								showPopupLeft={true}
								avatar={
									(currentDmGroup?.type ?? resolvedChannelType) === ChannelType.CHANNEL_TYPE_GROUP
										? currentDmGroup?.channel_avatar
										: currentDmGroup?.avatars?.at(-1)
								}
								isDM={true}
							/>
						</div>
					)}
					{isSearchMessage && <SearchMessageChannel channelId={resolvedDirectId} />}
				</div>
			</div>
			<DirectSeenListener channelId={resolvedDirectId} mode={mode} currentChannel={currentDmGroup ?? null} isBlocked={isBlocked} />
		</>
	);
};

const SearchMessageChannel = ({ channelId }: { channelId: string }) => {
	const { totalResult, currentPage, messageSearchByChannelId } = useSearchMessages();
	const isLoading = useAppSelector(selectSearchMessagesLoadingStatus) === 'loading';

	return (
		<SearchMessageChannelRender
			searchMessages={messageSearchByChannelId}
			currentPage={currentPage}
			totalResult={totalResult}
			channelId={channelId || ''}
			isDm
			isLoading={isLoading}
		/>
	);
};

type KeyPressListenerProps = {
	currentChannel: DirectEntity | null;
	mode: ChannelStreamMode;
	isBlocked: boolean;
};

const KeyPressListener = ({ currentChannel, mode, isBlocked }: KeyPressListenerProps) => {
	const isListenerAttached = useRef(false);
	const isBlockedRef = useRef(isBlocked);
	isBlockedRef.current = isBlocked;

	const [openModalBuzz, closeModalBuzz] = useModal(
		() => (
			<EmojiSuggestionProvider>
				<ModalInputMessageBuzz currentChannel={currentChannel} mode={mode} closeBuzzModal={closeModalBuzz} />
			</EmojiSuggestionProvider>
		),
		[currentChannel]
	);
	useEffect(() => {
		if (isBlocked) closeModalBuzz();
	}, [isBlocked, closeModalBuzz]);

	useEffect(() => {
		if (isListenerAttached.current) return;
		isListenerAttached.current = true;

		const handleKeyPress = (event: KeyboardEvent) => {
			if ((event.ctrlKey || event.metaKey) && (event.key === 'g' || event.key === 'G')) {
				event.preventDefault();
				if (!isBlockedRef.current) {
					openModalBuzz();
				}
			}
		};

		window.addEventListener(WINDOW_EVENTS.keyDown, handleKeyPress);

		return () => {
			window.removeEventListener(WINDOW_EVENTS.keyDown, handleKeyPress);
			isListenerAttached.current = false;
		};
	}, [openModalBuzz]);

	return null;
};
export default memo(DirectMessage);
