/* eslint-disable react-hooks/exhaustive-deps */
import {
	AgeRestricted,
	Canvas,
	ChannelTopicPinBanner,
	ContactLinkReminderBar,
	FileUploadByDnD,
	MemberList,
	SearchMessageChannelRender
} from '@mezon/components';
import { useAppNavigation, useAuth, useDragAndDrop, usePermissionChecker, useSearchMessages, useSeenMessagePool } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	ETypeMission,
	appActions,
	channelAppActions,
	channelMetaActions,
	channelsActions,
	getStore,
	gifsStickerEmojiActions,
	onboardingActions,
	selectAppChannelById,
	selectBanMeInChannel,
	selectChannelAppChannelId,
	selectChannelAppClanId,
	selectChannelById,
	selectClanById,
	selectCloseMenu,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectCurrentClanIsOnboarding,
	selectIsChannelManuallyUnread,
	selectIsSearchMessage,
	selectIsShowCanvas,
	selectIsShowCreateThread,
	selectIsShowMemberList,
	selectLastMessageViewportByChannelId,
	selectLastSeenMessageId,
	selectLastSentMessageStateByChannelId,
	selectMediaChannelViewMode,
	selectMissionDone,
	selectMissionSum,
	selectOnboardingByClan,
	selectOnboardingMode,
	selectProcessingByClan,
	selectSearchMessagesLoadingStatus,
	selectStatusMenu,
	selectTimelineViewMode,
	selectToCheckAppIsOpening,
	selectVoiceInfo,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { MezonIcon, MzIcons20, MzIcons24, MzIcons32 } from '@mezon/ui';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import {
	DONE_ONBOARDING_STATUS,
	EOverriddenPermission,
	FOR_10_MINUTES_SEC,
	FOR_1_HOUR_SEC,
	FOR_24_HOURS_SEC,
	ONE_MILISECONDS,
	ONE_MINUTE_MS,
	SubPanelName,
	ThreadStatus,
	buildChannelAppLaunchUrl,
	generateE2eId,
	isBackgroundModeActive,
	isCappChannelApp,
	isHttpOrHttpsUrl,
	titleMission,
	useBackgroundMode
} from '@mezon/utils';
import type { ApiOnboardingItem } from 'mezon-js';
import { ChannelStreamMode, ChannelType, safeJSONParse } from 'mezon-js';
import type { DragEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useDispatch, useSelector } from 'react-redux';
import { useComposerDockHeight } from '../../hooks/useComposerDockHeight';
import { isLinkedChatChannel } from '../../loaders/channelLoader';
import { ChannelMedia } from './ChannelMedia';
import { ChannelMessageBox } from './ChannelMessageBox';
import { ChannelTyping } from './ChannelTyping';

function useChannelSeen(channelId: string, isVoiceChatPanel: boolean) {
	const dispatch = useAppDispatch();
	const currentChannel = useAppSelector((state) => selectChannelById(state, channelId)) || {};
	const lastMessageViewport = useAppSelector((state) => selectLastMessageViewportByChannelId(state, channelId));
	const lastMessageChannel = useAppSelector((state) => selectLastSentMessageStateByChannelId(state, channelId));
	const lastSeenMessageId = useAppSelector((state) => selectLastSeenMessageId(state, channelId));
	const isManuallyUnread = useAppSelector((state) => selectIsChannelManuallyUnread(state, channelId));
	const { markAsReadSeen } = useSeenMessagePool();

	const isMounted = useRef(false);
	const isWindowFocused = !isBackgroundModeActive();

	const mode =
		currentChannel?.type === ChannelType.CHANNEL_TYPE_CHANNEL || currentChannel?.type === ChannelType.CHANNEL_TYPE_STREAMING
			? ChannelStreamMode.STREAM_MODE_CHANNEL
			: ChannelStreamMode.STREAM_MODE_THREAD;

	const markMessageAsRead = useCallback(() => {
		if (isManuallyUnread) return;
		if (!lastMessageViewport || !lastMessageChannel || lastMessageViewport?.isSending) return;
		if (lastSeenMessageId && lastMessageViewport?.id) {
			try {
				const distance = Math.round(Number((BigInt(lastMessageViewport.id) >> BigInt(22)) - (BigInt(lastSeenMessageId) >> BigInt(22))));
				if (distance > 0) {
					markAsReadSeen(lastMessageViewport, mode, currentChannel?.count_mess_unread || 0);
					return;
				}
			} catch (error) {
				//
			}
			return;
		}

		const isLastMessage = lastMessageViewport.id === lastMessageChannel.id;
		if (isLastMessage || lastSeenMessageId === undefined) {
			markAsReadSeen(lastMessageViewport, mode, currentChannel?.count_mess_unread || 0);
		}
	}, [lastMessageViewport, lastMessageChannel, lastSeenMessageId, isManuallyUnread, markAsReadSeen, currentChannel, mode]);

	const updateChannelSeenState = useCallback(
		(_channelId: string) => {
			if (currentChannel.type === ChannelType.CHANNEL_TYPE_THREAD && currentChannel.active === ThreadStatus.archived) {
				const channelWithActive = { ...currentChannel };
				dispatch(
					channelsActions.upsertOne({
						clanId: currentChannel?.clan_id || '0',
						channel: channelWithActive as ChannelsEntity
					})
				);
			}
		},
		[dispatch, currentChannel]
	);

	useEffect(() => {
		dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
		const voiceInfo = selectVoiceInfo(getStore().getState());
		if (!isVoiceChatPanel && !isLinkedChatChannel(channelId) && voiceInfo?.channelId && channelId !== voiceInfo.channelId) {
			dispatch(appActions.setIsShowChatVoice(false));
		}
	}, [dispatch, channelId, isVoiceChatPanel]);

	useEffect(() => {
		if (lastMessageViewport && isWindowFocused && !isManuallyUnread) {
			markMessageAsRead();
		}
	}, [lastMessageViewport, isWindowFocused, isManuallyUnread, markMessageAsRead, channelId]);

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
}

const ChannelSeenListener = memo(({ channelId, isVoiceChatPanel }: { channelId: string; isVoiceChatPanel: boolean }) => {
	useChannelSeen(channelId, isVoiceChatPanel);
	return null;
});

type ChannelMainContentTextProps = {
	channelId: string;
	canSendMessage?: boolean;
};

const ChannelMainContentText = ({ channelId, canSendMessage }: ChannelMainContentTextProps) => {
	const { t } = useTranslation('common');
	const currentChannel = useAppSelector((state) => selectChannelById(state, channelId ?? '')) || {};
	const isShowMemberList = useSelector(selectIsShowMemberList);
	const { userId } = useAuth();
	const mode =
		currentChannel?.type === ChannelType.CHANNEL_TYPE_CHANNEL ||
		currentChannel?.type === ChannelType.CHANNEL_TYPE_STREAMING ||
		currentChannel?.type === ChannelType.CHANNEL_TYPE_APP ||
		currentChannel?.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE
			? ChannelStreamMode.STREAM_MODE_CHANNEL
			: ChannelStreamMode.STREAM_MODE_THREAD;

	const isAppChannel = currentChannel?.type === ChannelType.CHANNEL_TYPE_APP;
	const isTimelineViewMode = useAppSelector(selectTimelineViewMode);
	const isMediaChannelViewMode = useAppSelector(selectMediaChannelViewMode);
	const isSpecialViewMode = isTimelineViewMode || isMediaChannelViewMode;

	const currentClanId = useSelector(selectCurrentClanId);
	const launchClan = useAppSelector(selectClanById(currentChannel?.clan_id ?? ''));
	const launchClanName = launchClan?.clan_name ?? '';
	const currentClanIsOnboarding = useSelector(selectCurrentClanIsOnboarding);
	const missionDone = useSelector((state) => selectMissionDone(state, currentClanId as string));
	const missionSum = useSelector((state) => selectMissionSum(state, currentClanId as string));
	const onboardingClan = useAppSelector((state) => selectOnboardingByClan(state, currentChannel.clan_id as string));
	const appIsOpen = useAppSelector((state) => selectToCheckAppIsOpening(state, channelId));
	const appButtonLabel = appIsOpen ? t('resetApp') : t('launchApp');

	const currentMission = useMemo(() => {
		return onboardingClan.mission[missionDone || 0];
	}, [missionDone, channelId, onboardingClan.mission]);
	const selectUserProcessing = useSelector((state) => selectProcessingByClan(state, currentClanId as string));
	const isBanned = useAppSelector((state) => selectBanMeInChannel(state, currentChannel.id));

	const dispatch = useAppDispatch();

	const previewMode = useSelector(selectOnboardingMode);
	const showPreviewMode = useMemo(() => {
		if (selectUserProcessing?.onboarding_step === undefined) {
			return false;
		}
		if (previewMode?.open && previewMode.clanId === currentClanId) {
			return true;
		}
		return selectUserProcessing?.onboarding_step !== DONE_ONBOARDING_STATUS && currentClanIsOnboarding;
	}, [selectUserProcessing?.onboarding_step, currentClanIsOnboarding, previewMode, currentClanId]);

	if (!canSendMessage) {
		return (
			<div
				className="mz-glass-surface mz-composer-notice h-11 opacity-80 bg-theme-input text-theme-primary ml-4 mb-4 p-2 w-widthInputViewChannelPermission rounded"
				data-e2e={generateE2eId('chat.message_box.input.no_permission')}
			>
				<p className="truncate">{canSendMessage === false && t('noPermissionToSendMessage')}</p>
			</div>
		);
	}
	if (isBanned) {
		return (
			<BanCountDown
				userId={userId || ''}
				clanId={currentClanId || ''}
				channelId={currentChannel.id}
				banTime={isBanned.ban_time ? isBanned.ban_time - Date.now() : Infinity}
			/>
		);
	}

	const handleLaunchApp = async () => {
		if (isAppChannel) {
			const store = getStore();
			const appChannel = selectAppChannelById(store.getState(), channelId) as ApiChannelAppResponseExtend | undefined;
			if (appChannel && isCappChannelApp(appChannel)) {
				const targetClanId = appChannel.clan_id || currentChannel?.clan_id || currentClanId || '';
				dispatch(
					channelsActions.setAppChannelsListShowOnPopUp({
						clanId: targetClanId,
						channelId,
						appChannel: {
							...appChannel,
							channel_id: appChannel.channel_id || channelId,
							clan_id: targetClanId
						}
					})
				);
				return;
			}
			if (appChannel?.app_id && isHttpOrHttpsUrl(appChannel.app_url)) {
				const hashData = await dispatch(
					channelAppActions.generateAppUserHash({
						appId: appChannel.app_id
					})
				).unwrap();
				if (hashData.web_app_data) {
					const urlWithHash = buildChannelAppLaunchUrl(appChannel.app_url, {
						webAppData: hashData.web_app_data,
						clanId: currentChannel?.clan_id ?? '',
						clanName: launchClanName
					});
					if (urlWithHash) {
						window.open(urlWithHash, currentChannel?.channel_label, 'width=900,height=700,noopener,noreferrer');
					}
				}
			}
		}
	};

	return (
		<div className={`flex-shrink flex flex-col bg-theme-chat h-auto relative ${isShowMemberList && !isSpecialViewMode ? 'w-full' : ''}`}>
			{showPreviewMode && <OnboardingGuide currentMission={currentMission} missionSum={missionSum} missionDone={missionDone} />}
			{!isSpecialViewMode && currentChannel && <ChannelMessageBox clanId={currentChannel?.clan_id} channel={currentChannel} mode={mode} />}
			{!isSpecialViewMode && isAppChannel && (
				<div className="mz-composer-app-actions flex gap-2 px-3 pt-2 text-theme-primary">
					<div
						onClick={handleLaunchApp}
						className="mz-hover group/mzi w-[calc(50%_-_4px)] border-theme-primary flex gap-1 items-center justify-center bg-item-theme py-2 px-2 rounded-md cursor-pointer font-medium text-theme-primary-hover"
					>
						<MezonIcon icon={MzIcons24.mzGamepad} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						<div>{appButtonLabel}</div>
					</div>
					<div className="mz-hover group/mzi w-[calc(50%_-_4px)] border-theme-primary flex gap-1 items-center justify-center bg-item-theme py-2 px-2 rounded-md cursor-pointer font-medium text-theme-primary-hover">
						<MezonIcon icon={MzIcons24.mzGuide} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						<div>{t('help')}</div>
					</div>
				</div>
			)}
			{!isSpecialViewMode && currentChannel && currentChannel?.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE ? (
				<ChannelTyping channelId={currentChannel?.id} mode={mode} isPublic={currentChannel ? !currentChannel?.channel_private : false} />
			) : (
				<div className="mz-composer-typing-spacer h-4"></div>
			)}
		</div>
	);
};

type ChannelMainContentProps = {
	channelId: string;
	isVoiceChatPanel: boolean;
};

const ChannelMainContent = ({ channelId, isVoiceChatPanel }: ChannelMainContentProps) => {
	const dispatch = useAppDispatch();
	const { setMainColRef, setComposerDockRef } = useComposerDockHeight();
	const currentChannel = useAppSelector((state) => selectChannelById(state, channelId)) || {};
	const { draggingState, setDraggingState } = useDragAndDrop();
	const isSearchMessage = useAppSelector((state) => selectIsSearchMessage(state, channelId));
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const isShowMemberList = useSelector(selectIsShowMemberList);
	const isShowCanvas = useSelector(selectIsShowCanvas);
	const isTimelineView = useAppSelector(selectTimelineViewMode);
	const isMediaChannelView = useAppSelector(selectMediaChannelViewMode);
	const isSpecialView = isTimelineView || isMediaChannelView;
	const [isShowAgeRestricted, setIsShowAgeRestricted] = useState(false);

	const [canSendMessage] = usePermissionChecker([EOverriddenPermission.sendMessage], channelId);
	const { userProfile } = useAuth();
	const currentChannelAppClanId = useSelector(selectChannelAppClanId);
	const currentChannelAppId = useSelector(selectChannelAppChannelId);
	const closeAgeRestricted = () => {
		setIsShowAgeRestricted(false);
	};
	const isShowCreateThread = useSelector((state) => selectIsShowCreateThread(state, currentChannel?.id));

	const appChannel = useAppSelector((state) => selectAppChannelById(state, channelId as string));

	const [openUploadFileModal, closeUploadFileModal] = useModal(() => {
		return <FileUploadByDnD currentId={currentChannel?.channel_id ?? ''} />;
	}, [currentChannel]);

	const handleDragEnter = (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		e.stopPropagation();
		if (isShowCanvas) return;
		if (e.dataTransfer?.types.includes('Files')) {
			setDraggingState(true);
		}
	};

	useEffect(() => {
		if (!isShowCanvas && !isShowAgeRestricted && draggingState) {
			openUploadFileModal();
		}

		if (!draggingState) {
			closeUploadFileModal();
		}
	}, [draggingState]);

	useEffect(() => {
		if (currentChannelAppId && currentChannelAppClanId) {
			dispatch(channelAppActions.setJoinChannelAppData({ dataUpdate: undefined }));
		}
		dispatch(channelAppActions.setRoomId({ channelId, roomId: null }));

		if (isChannelApp) {
			dispatch(channelAppActions.setChannelId(channelId));
			dispatch(channelAppActions.setClanId(currentChannel?.clan_id || null));
		} else {
			dispatch(channelAppActions.setChannelId(null));
			dispatch(channelAppActions.setClanId(null));
		}
	}, [appChannel]);

	useEffect(() => {
		const validDate = userProfile?.user?.dob_seconds && new Date().getFullYear() - new Date(userProfile?.user?.dob_seconds).getFullYear() >= 18;
		if (validDate) {
			return;
		}
		const savedChannelIds = safeJSONParse(localStorage.getItem('agerestrictedchannelIds') || '{"t":[]}')?.t;
		if (Array.isArray(savedChannelIds) && !savedChannelIds.includes(currentChannel.channel_id) && currentChannel.age_restricted === 1) {
			setIsShowAgeRestricted(true);
		} else {
			setIsShowAgeRestricted(false);
		}
	}, [currentChannel]);

	const isChannelMezonVoice = currentChannel?.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE;
	const isChannelApp = currentChannel?.type === ChannelType.CHANNEL_TYPE_APP;
	const isChannelStream = currentChannel?.type === ChannelType.CHANNEL_TYPE_STREAMING;

	return (
		<div className={`w-full h-full max-h-full overflow-hidden`}>
			<div
				className="flex flex-col flex-1 shrink min-w-0 bg-transparent h-full max-h-full overflow-hidden z-10"
				id="mainChat"
				// eslint-disable-next-line @typescript-eslint/no-empty-function
				onDragEnter={canSendMessage ? handleDragEnter : () => {}}
			>
				<div className="flex flex-row h-full max-h-full w-full">
					{!isShowCanvas && !isShowAgeRestricted && (isVoiceChatPanel || currentChannel?.type !== ChannelType.CHANNEL_TYPE_MEZON_VOICE) && (
						<div
							ref={setMainColRef}
							className={`mz-chat-main-col flex flex-col flex-1 min-w-60 h-full max-h-full overflow-hidden ${isShowMemberList && !isSpecialView ? 'w-widthMessageViewChat' : isShowCreateThread ? 'w-widthMessageViewChatThread' : isSearchMessage ? 'w-widthSearchMessage' : 'w-widthThumnailAttachment'} ${closeMenu && !statusMenu && isShowMemberList && !isChannelStream && 'hidden'} z-10`}
						>
							<div className="mz-chat-stage-card flex min-h-0 flex-1 flex-col overflow-hidden">
								<div className="mz-banner-below-topbar flex-shrink-0">
									{!isVoiceChatPanel && <ContactLinkReminderBar />}
									<ChannelTopicPinBanner channelId={channelId} />
								</div>
								<div className="mz-chat-scroll-stage relative overflow-y-auto flex-1 min-h-0">
									<ChannelMedia currentChannel={currentChannel} />
								</div>
							</div>
							<div ref={setComposerDockRef} className="mz-composer-dock flex-shrink-0">
								<ChannelMainContentText canSendMessage={canSendMessage} channelId={channelId} />
							</div>
						</div>
					)}
					{isShowCanvas && !isShowAgeRestricted && !isChannelMezonVoice && !isChannelStream && (
						<div className={`mz-right-subpanel flex flex-1 justify-center thread-scroll overflow-x-hidden scroll-big`}>
							<Canvas />
						</div>
					)}

					{!isShowCanvas && isShowAgeRestricted && !isChannelMezonVoice && !isChannelStream && (
						<div className={`mz-right-subpanel flex flex-1 justify-center overflow-x-hidden`}>
							<AgeRestricted closeAgeRestricted={closeAgeRestricted} />
						</div>
					)}
					{isShowMemberList && !isChannelMezonVoice && !isChannelStream && !isSpecialView && (
						<div
							onContextMenu={(event) => event.preventDefault()}
							className={`mz-right-subpanel border-l border-solid border-color-primary text-theme-primary relative overflow-y-scroll hide-scrollbar flex} ${closeMenu && !statusMenu && isShowMemberList ? 'w-full' : 'w-widthMemberList'}`}
							id="memberList"
							data-e2e={generateE2eId('clan_page.secondary_side_bar')}
						>
							<MemberList />
						</div>
					)}

					{isSearchMessage && !isChannelMezonVoice && !isChannelStream && <SearchMessageChannel />}
				</div>
			</div>
		</div>
	);
};

interface IChannelMainProps {
	topicChannelId?: string;
}

export default function ChannelMain({ topicChannelId }: IChannelMainProps) {
	const currentChannelId = useSelector(selectCurrentChannelId);
	const chlId = topicChannelId || currentChannelId;

	if (!chlId) {
		return null;
	}
	return (
		<>
			<ChannelMainContent channelId={chlId} isVoiceChatPanel={!!topicChannelId} />
			<ChannelSeenListener channelId={chlId} isVoiceChatPanel={!!topicChannelId} />
		</>
	);
}

const SearchMessageChannel = () => {
	const { totalResult, currentPage, searchMessages } = useSearchMessages();
	const currentChannelId = useSelector(selectCurrentChannelId);
	const isLoading = useAppSelector(selectSearchMessagesLoadingStatus) === 'loading';

	return (
		<SearchMessageChannelRender
			searchMessages={searchMessages}
			currentPage={currentPage}
			totalResult={totalResult}
			channelId={currentChannelId || ''}
			isDm={false}
			isLoading={isLoading}
		/>
	);
};

const OnboardingGuide = ({
	currentMission,
	missionDone,
	missionSum
}: {
	currentMission: ApiOnboardingItem;
	missionDone: number;
	missionSum: number;
}) => {
	const { navigate, toChannelPage } = useAppNavigation();
	const dispatch = useAppDispatch();

	const handleDoNextMission = useCallback(() => {
		if (currentMission) {
			switch (currentMission.task_type) {
				case ETypeMission.SEND_MESSAGE: {
					const link = toChannelPage(currentMission.channel_id as string, currentMission.clan_id as string);
					navigate(link);
					break;
				}
				case ETypeMission.VISIT: {
					const linkChannel = toChannelPage(currentMission.channel_id as string, currentMission.clan_id as string);
					navigate(linkChannel);
					dispatch(onboardingActions.doneMission({ clan_id: currentMission.clan_id as string }));
					doneAllMission();
					break;
				}
				case ETypeMission.DOSOMETHING: {
					dispatch(onboardingActions.doneMission({ clan_id: currentMission.clan_id as string }));
					doneAllMission();
					break;
				}
				default:
					break;
			}
		}
	}, [currentMission?.id, missionDone]);

	const channelMission = useSelector((state) => selectChannelById(state, currentMission?.channel_id as string));
	const doneAllMission = useCallback(() => {
		if (missionDone + 1 === missionSum) {
			dispatch(onboardingActions.doneOnboarding({ clan_id: currentMission?.clan_id as string }));
		}
	}, [missionDone]);
	return (
		// eslint-disable-next-line react/jsx-no-useless-fragment
		<>
			{(missionDone || 0) < missionSum && currentMission ? (
				<div
					className="mz-onboarding-guide relative rounded-t-md w-[calc(100%_-_32px)] h-14 left-4 bu bg-theme-contexify top-2 flex pt-2 px-4 pb-4 items-center gap-3"
					onClick={handleDoNextMission}
				>
					<MezonIcon icon={MzIcons20.mzChannel} className="text-[var(--mz-icon)]" />
					<div className=" flex flex-col w-full overflow-hidden">
						<div className="text-base font-semibold text-theme-primary w-full truncate">{currentMission.title} </div>
						<div className="text-[10px] font-normal text-theme-primary">
							{' '}
							{titleMission[currentMission.task_type ? currentMission.task_type - 1 : 0]}{' '}
							<strong className="text-theme-primary">#{channelMission?.channel_label}</strong>{' '}
						</div>
					</div>
				</div>
			) : null}
		</>
	);
};

export const BanCountDown = ({ banTime, clanId, channelId, userId }: { banTime: number; clanId: string; channelId: string; userId: string }) => {
	const dispatch = useDispatch();
	const { t } = useTranslation('common');
	const [time, setTime] = useState<number | null>(null);
	const countdown = useMemo(() => {
		if (banTime > FOR_24_HOURS_SEC) {
			return t('timeFormat.timeAgo.days', { count: Math.round(banTime / FOR_24_HOURS_SEC) });
		}
		if (banTime < FOR_10_MINUTES_SEC * 6) {
			return t('timeFormat.timeAgo.minutes', { count: Math.round(banTime / 60) });
		}
		if (banTime > FOR_1_HOUR_SEC) {
			return t('timeFormat.timeAgo.hours', { count: Math.round(banTime / FOR_1_HOUR_SEC) });
		}
		return null;
	}, [banTime, t]);

	useEffect(() => {
		if (banTime < 0) {
			dispatch(
				usersClanActions.removeBannedUser({
					clanId,
					channelId,
					userIds: [userId]
				})
			);
			return;
		}
		if (banTime < FOR_10_MINUTES_SEC) {
			const timer = setTimeout(
				() => {
					setTime(banTime < 60 ? banTime : 60);
				},
				banTime * ONE_MILISECONDS - ONE_MINUTE_MS
			);
			return () => clearTimeout(timer);
		}
	}, []);

	useEffect(() => {
		if (time === null) return;
		if (time <= 0) {
			dispatch(
				usersClanActions.removeBannedUser({
					clanId,
					channelId,
					userIds: [userId]
				})
			);
			return;
		}

		const timer = setTimeout(() => {
			setTime(time - 1);
		}, 1000);

		return () => clearTimeout(timer);
	}, [time]);

	return (
		<div
			className="mz-glass-surface mz-composer-notice relative flex h-12 gap-3 items-center opacity-80 bg-theme-contexify text-theme-primary-active ml-4 mb-4 p-2 w-widthInputViewChannelPermission rounded"
			data-e2e={generateE2eId('mention.banned')}
		>
			<MezonIcon icon={MzIcons32.mzClock} className="text-[#e03c47]" />
			<div className="flex flex-col gap-1 flex-1 min-w-0">
				<span className="leading-[14px] font-semibold text-sm">{t('timeout')}</span>
				<span className="leading-4 text-xs truncate">{t('timeoutDesc')}</span>
			</div>

			<span data-e2e={generateE2eId('mention.banned.time')}>{time ? `${time}s` : banTime !== Infinity && countdown}</span>
		</div>
	);
};
