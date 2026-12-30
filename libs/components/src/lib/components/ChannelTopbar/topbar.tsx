import { useAppParams, usePathMatch } from '@mezon/core';
import {
	selectCloseMenu,
	selectCurrentChannelChannelId,
	selectCurrentChannelClanId,
	selectCurrentChannelId,
	selectCurrentChannelType,
	selectCurrentClanId,
	selectCurrentDM,
	selectIsShowChatStream,
	selectIsShowCreateThread,
	selectIsShowCreateTopic,
	selectIsUseProfileDM,
	selectStatusMenu,
	selectVoiceInfo,
	selectVoiceJoined,
	useAppSelector
} from '@mezon/store';
import { getSurfaceMaterial, subscribeSurfaceMaterial } from '@mezon/themes';
import type { IChannel } from '@mezon/utils';
import { isRealClanId } from '@mezon/utils';
import type { ChannelStreamMode } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSelector } from 'react-redux';
import ChannelTopbar from '.';
import { AudioPlayerBar } from '../AudioPlayer/AudioPlayerBar';

export type ChannelTopbarProps = {
	readonly channel?: Readonly<IChannel> | null;
	isChannelVoice?: boolean;
	mode?: ChannelStreamMode;
	isMemberPath?: boolean;
	isChannelPath?: boolean;
	isHidden?: boolean;
};

const Topbar = memo(({ isHidden = false, children }: { isHidden?: boolean; children?: ReactNode }) => {
	const closeMenu = useSelector(selectCloseMenu);
	const statusMenu = useSelector(selectStatusMenu);
	const isJoined = useSelector(selectVoiceJoined);
	const voiceInfo = useSelector(selectVoiceInfo);
	const currentChannelClanId = useSelector(selectCurrentChannelClanId);
	const currentChannelChannelId = useSelector(selectCurrentChannelChannelId);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentClanId = useSelector(selectCurrentClanId);
	const currentChannelType = useSelector(selectCurrentChannelType);
	const isShowCreateTopic = useSelector(selectIsShowCreateTopic);
	const isShowChatStream = useSelector(selectIsShowChatStream);
	const currentDmGroup = useSelector(selectCurrentDM);
	const isUseProfileDM = useSelector(selectIsUseProfileDM);
	const { directId } = useAppParams();
	const { isFriendPath, isMemberPath } = usePathMatch({
		isFriendPath: `/chat/direct/friends`,
		isMemberPath: `/chat/clans/${currentClanId}/member-safety`
	});
	// Thread panel flag is keyed by routing channel id (ClanLayout / useThreads), not voice channel_id.
	const channelIdForThreadPanel = currentChannelId ?? currentChannelChannelId ?? '';
	const isShowCreateThread = useAppSelector((state) => selectIsShowCreateThread(state, channelIdForThreadPanel));

	// Mirror exactly the two panel conditions used in ClanLayout:
	//   thread panel: isShowCreateThread && !isShowCreateTopic (no channel-type guard)
	//   topic panel:  isShowCreateTopic && !isShowCreateThread && not streaming/voice
	const isThreadPanelOpen = isRealClanId(currentClanId) && isShowCreateThread && !isShowCreateTopic;

	const isTopicPanelOpen =
		isRealClanId(currentClanId) &&
		isShowCreateTopic &&
		!isShowCreateThread &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_STREAMING &&
		currentChannelType !== ChannelType.CHANNEL_TYPE_MEZON_VOICE;

	const isSidePanelOpen = isThreadPanelOpen || isTopicPanelOpen;
	const isStreamChatOpen = isShowChatStream && currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING && !isMemberPath;

	const isInCurrentVoiceChannel = useMemo(() => {
		return isJoined && voiceInfo?.clanId === currentChannelClanId && voiceInfo?.channelId === currentChannelChannelId;
	}, [isJoined, voiceInfo, currentChannelClanId, currentChannelChannelId]);

	const isTopbarHidden = Boolean(isFriendPath || isHidden || (closeMenu && statusMenu) || isInCurrentVoiceChannel);

	const isDmProfilePanelOpen =
		!isRealClanId(currentClanId) && !isFriendPath && Boolean(directId) && currentDmGroup?.type === ChannelType.CHANNEL_TYPE_DM && isUseProfileDM;
	const topbarRef = useRef<HTMLDivElement>(null);
	const [isLiquidGlass, setIsLiquidGlass] = useState(() => getSurfaceMaterial().mode === 'liquid-glass');
	const [topbarTightMode, setTopbarTightMode] = useState<'' | 'compact' | 'ultra'>('');
	const isTightTopbar = topbarTightMode !== '';

	useEffect(() => {
		setIsLiquidGlass(getSurfaceMaterial().mode === 'liquid-glass');
		return subscribeSurfaceMaterial(() => {
			setIsLiquidGlass(getSurfaceMaterial().mode === 'liquid-glass');
		});
	}, []);

	useEffect(() => {
		if (!isLiquidGlass || isTopbarHidden) {
			setTopbarTightMode('');
			return;
		}
		const el = topbarRef.current;
		if (!el || typeof ResizeObserver === 'undefined') return;
		const updateTight = (width: number) => {
			const next: '' | 'compact' | 'ultra' = width > 0 && width < 520 ? 'ultra' : width >= 520 && width < 720 ? 'compact' : '';
			setTopbarTightMode((prev) => (prev === next ? prev : next));
		};
		updateTight(el.getBoundingClientRect().width);
		const observer = new ResizeObserver((entries) => {
			const w = entries[0]?.borderBoxSize?.[0]?.inlineSize ?? entries[0]?.contentRect?.width;
			if (typeof w === 'number') {
				updateTight(w);
			}
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [isLiquidGlass, isTopbarHidden]);
	const sidePanelType = isThreadPanelOpen
		? 'thread'
		: isTopicPanelOpen
			? 'topic'
			: isStreamChatOpen
				? 'stream'
				: isDmProfilePanelOpen
					? 'dm-profile'
					: 'none';

	return (
		<>
			<AudioPlayerBar sidePanel={sidePanelType} />
			<div
				ref={topbarRef}
				data-side-panel={sidePanelType}
				data-tight={isLiquidGlass && topbarTightMode ? topbarTightMode : undefined}
				className={`mz-topbar-float mt-[var(--mz-audio-bar-shift,0px)] ${isTopbarHidden ? 'hidden' : 'flex'} border-b-theme-primary bg-theme-chat max-sbm:bg-transparent max-sbm:z-20 h-heightTopBar p-3 min-w-0 items-center ${
					isSidePanelOpen
						? `sbm:left-[344px] ${isTopicPanelOpen ? 'sbm:right-[500px]' : 'sbm:right-[510px]'} sbm:w-auto`
						: `sbm:right-0 sbm:w-widthThumnailAttachment ${isStreamChatOpen ? 'xl:left-[344px] xl:right-[500px] xl:w-auto' : ''}`
				} max-sbm:w-full max-sbm:h-[50px] max-sbm:right-0 flex-shrink fixed z-10 border-b-theme-nav text-theme-primary`}
			>
				<div
					aria-hidden="true"
					className="mz-topbar-glass-bg mz-glass-surface mz-glass-bar pointer-events-none absolute inset-0 rounded-[inherit]"
				/>
				<ChannelTopbar isSidePanelOpen={isLiquidGlass && isSidePanelOpen} isCompact={isLiquidGlass && (isSidePanelOpen || isTightTopbar)}>
					{children}
				</ChannelTopbar>
			</div>
		</>
	);
});

export default Topbar;
