import { ChannelList, ClanHeader, PanelResizeHandle } from '@mezon/components';
import { useApp } from '@mezon/core';
import {
	gifsStickerEmojiActions,
	onboardingActions,
	selectAllAccount,
	selectCloseMenu,
	selectCurrentChannelId,
	selectCurrentChannelType,
	selectCurrentClanBanner,
	selectCurrentClanId,
	selectCurrentClanIsOnboarding,
	selectCurrentClanName,
	selectIsShowChatStream,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectStatusMenu,
	selectVoiceFullScreen,
	threadsActions,
	topicsActions,
	useAppDispatch
} from '@mezon/store';
import { SubPanelName } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { Outlet, useLocation } from 'react-router-dom';
import { ChannelAppModalHost } from '../pages/channel/ChannelAppModalHost';
import ChatStream from '../pages/chatStream';
import Setting from '../pages/setting';
import ThreadsMain from '../pages/thread';
import TopicDiscussionMain from '../pages/topicDiscussion';

function getClanSidePanelState(isShowCreateThread: boolean, isShowCreateTopic: boolean, currentChannelType: number | undefined) {
	const isThreadPanelOpen = isShowCreateThread && !isShowCreateTopic;
	const isTopicPanelOpen =
		isShowCreateTopic &&
		!isShowCreateThread &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_STREAMING &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_MEZON_VOICE;

	return {
		isThreadPanelOpen,
		isTopicPanelOpen,
		isSidePanelVisible: isThreadPanelOpen || isTopicPanelOpen
	};
}

const ClanEffects: React.FC<{
	isShowCreateThread: boolean;
	isShowCreateTopic: boolean;
	currentChannelType: number | undefined;
	userId?: string;
	username?: string;
}> = ({ isShowCreateThread, isShowCreateTopic, currentChannelType }) => {
	// move code thanh.levan
	const { setIsShowMemberList, isShowMemberList } = useApp();

	const { isSidePanelVisible: isPanelOpen } = getClanSidePanelState(isShowCreateThread, isShowCreateTopic, currentChannelType);
	const isPanelOpenRef = useRef(isPanelOpen);
	const previousMemberListState = useRef<boolean>(isShowMemberList);

	useEffect(() => {
		if (isPanelOpen && !isPanelOpenRef.current) {
			previousMemberListState.current = isShowMemberList;
			setIsShowMemberList(false);
		} else if (!isPanelOpen && isPanelOpenRef.current) {
			setIsShowMemberList(previousMemberListState.current);
		}
		isPanelOpenRef.current = isPanelOpen;
	}, [isPanelOpen, isShowMemberList, setIsShowMemberList]);

	return null;
};

const ClanLayout = () => {
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClanName = useSelector(selectCurrentClanName);
	const currentClanBanner = useSelector(selectCurrentClanBanner);
	const currentClanIsOnboarding = useSelector(selectCurrentClanIsOnboarding);
	const userProfile = useSelector(selectAllAccount);
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const isShowChatStream = useSelector(selectIsShowChatStream);
	const location = useLocation();
	const currentURL = location.pathname;
	const memberPath = `/chat/clans/${currentClanId}/member-safety`;
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentChannelType = useSelector(selectCurrentChannelType);
	const isShowCreateThread = useSelector((state) => selectIsShowCreateThread(state, currentChannelId as string));
	const isShowCreateTopic = useSelector(selectIsShowCreateTopic);
	const dispatch = useAppDispatch();
	const onMouseDownTopicBox = () => {
		dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
		dispatch(topicsActions.setFocusTopicBox(true));
		dispatch(threadsActions.setFocusThreadBox(false));
	};
	const onMouseDownThreadBox = () => {
		dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
		dispatch(topicsActions.setFocusTopicBox(false));
		dispatch(threadsActions.setFocusThreadBox(true));
	};
	const isVoiceFullScreen = useSelector(selectVoiceFullScreen);

	useEffect(() => {
		if (!currentClanId) return;
		dispatch(onboardingActions.fetchOnboarding({ clan_id: currentClanId }));
		if (currentClanIsOnboarding) {
			dispatch(onboardingActions.fetchProcessingOnboarding({ clan_id: currentClanId }));
		}
	}, [currentClanIsOnboarding, currentClanId, dispatch]);

	const { isThreadPanelOpen, isTopicPanelOpen } = getClanSidePanelState(isShowCreateThread, isShowCreateTopic, currentChannelType);

	return (
		<>
			<div
				className={`mz-sidebar-island select-none h-dvh flex-col flex max-w-[272px] bg-theme-direct-message  relative overflow-hidden min-w-widthMenuMobile sbm:min-w-[272px]  ${closeMenu ? (statusMenu ? 'flex' : 'hidden') : ''}`}
			>
				<ClanHeader name={currentClanName} type="CHANNEL" bannerImage={currentClanBanner} />
				<ChannelList />
			</div>
			<div
				className={`mz-chat-stage-wrap flex flex-1 shrink min-w-0 bg-theme-chat h-heightWithoutTopBar mt-[calc(50px_+_var(--mz-audio-bar-shift,0px))] ${isVoiceFullScreen ? 'z-20' : ''} ${currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && memberPath !== currentURL ? 'bg-theme-secondary' : ''}`}
			>
				<div
					className={`mz-chat-island flex flex-col flex-1 shrink ${isShowChatStream && currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && memberPath !== currentURL ? 'max-sm:hidden' : ''} min-w-0 bg-transparent h-heightWithoutTopBar overflow-visible }`}
				>
					{(currentChannelType !== ChannelType.CHANNEL_TYPE_STREAMING || memberPath === currentURL) && <Outlet />}
				</div>

				{isShowChatStream && currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && memberPath !== currentURL && (
					<div className="mz-side-island z-20 flex h-full xl:relative xl:w-[var(--mz-stream-panel-w,500px)] max-w-full flex-shrink-0 flex-col overflow-hidden border-l border-border bg-bgPrimary dark:border-bgTertiary sbm:-mt-[50px] sbm:h-[calc(100dvh_-_var(--mz-audio-bar-h,0px))] xl:-mt-[calc(50px_+_var(--mz-audio-bar-shift,0px))] xl:h-dvh max-xl:w-full max-xl:border-l-0">
						<PanelResizeHandle panel="stream" />
						<ChatStream />
					</div>
				)}
			</div>

			{isThreadPanelOpen && (
				<div
					onMouseDown={onMouseDownThreadBox}
					className="mz-side-island w-[510px] xl:relative xl:w-[var(--mz-thread-panel-w,510px)] rounded-l-lg"
				>
					<PanelResizeHandle panel="thread" />
					<ThreadsMain />
				</div>
			)}

			{isTopicPanelOpen && (
				<div
					onMouseDown={onMouseDownTopicBox}
					className="mz-side-island w-[500px] xl:relative xl:w-[var(--mz-topic-panel-w,500px)] rounded-l-lg"
				>
					<PanelResizeHandle panel="topic" />
					<TopicDiscussionMain />
				</div>
			)}

			{/* update later */}
			<Setting isDM={false} />
			<ChannelAppModalHost />

			<ClanEffects
				isShowCreateThread={isShowCreateThread}
				isShowCreateTopic={isShowCreateTopic}
				currentChannelType={currentChannelType}
				userId={userProfile?.user?.id || ''}
				username={userProfile?.user?.username || ''}
			/>
		</>
	);
};

export default ClanLayout;
