import { EmojiSuggestionProvider, usePermissionChecker } from '@mezon/core';
import type { RootState } from '@mezon/store';
import { selectBreakoutRoom, selectHostedBreakoutByChannelId, selectVoiceInfo, selectVoiceRecording } from '@mezon/store';
import { MezonIcon, MzIcons20, MzIcons24 } from '@mezon/ui';
import { EPermission, EmojiPlaces, generateE2eId } from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import Tooltip from 'rc-tooltip';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { GifStickerEmojiPopup } from '../../GifsStickersEmojis';
import SoundSquare from '../../GifsStickersEmojis/SoundSquare';
import { ScreenDrawPenIcon } from '../MyVideoConference/ScreenAnnotation/screenDrawIcons';
import type { ScreenDrawMode } from '../MyVideoConference/ScreenAnnotation/useScreenDraw';
import type { ScreenShareMode } from '../MyVideoConference/screenShareQuality';
import { RecordingControl } from '../Recording/RecordingControl';
import { sfuCallRecorder } from '../Recording/callRecorder';
import { detectRecorderCapabilities } from '../Recording/capabilities';
import { SfuAgentControl, useSfuAgentToggle } from './AgentControl';
import { BreakoutControl } from './BreakoutControl';
import { CameraControl } from './CameraControl';
import { CommentControl } from './CommentControl';
import { EmojiReactionControl } from './EmojiReactionControl';
import { FullscreenControl } from './FullscreenControl';
import { LeaveButton } from './LeaveButton';
import { MicrophoneControl } from './MicrophoneControl';
import { NetworkWarningHint } from './NetworkWarningHint';
import { PopoutControl } from './PopoutControl';
import { PushToTalkControl } from './PushToTalkControl';
import { PushToTalkHint } from './PushToTalkHint';
import { SfuRaisingHandControl } from './RaisingHandControl';
import { ScreenDrawControl } from './ScreenDrawControl';
import { ScreenShareControl } from './ScreenShareControl';
import { SFU_CONTROL_BUTTON_CLASS } from './controlStyles';
import { foldTools, recordingNeedsOwnRow, type FoldableTool } from './toolbarFold';
import { useStayInRoom } from './useStayInRoom';

const STACKED_BAR_BELOW_WIDTH = 768;

interface SfuControlBarProps {
	joinRole: 'speaker' | 'audience';
	hasMicrophoneAccess: boolean;
	hasCameraAccess: boolean;
	microphonePermissionState?: 'granted' | 'denied' | 'prompt' | null;
	cameraPermissionState?: 'granted' | 'denied' | 'prompt' | null;
	onRequestMicrophonePermission?: () => Promise<void>;
	onRequestCameraPermission?: () => Promise<void>;
	pushToTalkActive: boolean;
	pushToTalkHintDismissed?: boolean;
	onDismissPushToTalkHint?: () => void;
	agentActive?: boolean;
	agentHintDismissed?: boolean;
	onDismissAgentHint?: () => void;
	weakNetwork: boolean;
	microphoneEnabled: boolean;
	cameraEnabled: boolean;
	screenSharing: boolean;
	screenShareMode: ScreenShareMode;
	changingScreenShareMode: boolean;
	onScreenShareModeChange: (mode: ScreenShareMode) => void;
	screenDrawMode?: ScreenDrawMode | null;
	screenDrawActive?: boolean;
	onScreenDrawToggle?: () => void;
	isGridView: boolean;
	showEmojiPanel: boolean;
	showSoundPanel: boolean;
	microphones: MediaDeviceInfo[];
	cameras: MediaDeviceInfo[];
	speakers?: MediaDeviceInfo[];
	selectedMicrophone: string;
	selectedCamera: string;
	selectedSpeaker?: string;
	isPopoutOpen: boolean;
	showPopout: boolean;
	popoutLabel?: string;
	showFullScreen: boolean;
	isFullScreen: boolean;
	isExternalCalling?: boolean;
	channelLabel: string;
	onEmojiPanelChange: (visible: boolean) => void;
	onSoundPanelChange: (visible: boolean) => void;
	onEmojiSelect: (emojiId: string, emoji: string) => void;
	onSoundSelect: (soundId: string, soundUrl: string) => void;
	onPushToTalk: (active: boolean) => void;
	onMicrophoneToggle: () => void;
	onCameraToggle: () => void;
	onScreenShareToggle: () => void;
	onMicrophoneSelect: (deviceId: string) => void;
	onCameraSelect: (deviceId: string) => void;
	onSpeakerSelect?: (deviceId: string) => void;
	onLeaveRoom: () => void;
	onTogglePopout: () => void;
	onFullScreen: () => void;
	onOpenCallSettings?: () => void;
	raisingHand: { active: boolean; onToggle: () => void };
	roomId?: string;
	showBreakoutModal?: boolean;
	onToggleBreakoutModal?: () => void;
	showCommentInput?: boolean;
	commentsHidden?: boolean;
	hasUnseenComments?: boolean;
	onToggleComment?: () => void;
}

export const SfuControlBar = ({
	joinRole,
	hasMicrophoneAccess,
	hasCameraAccess,
	microphonePermissionState,
	cameraPermissionState,
	onRequestMicrophonePermission,
	onRequestCameraPermission,
	pushToTalkActive,
	pushToTalkHintDismissed = false,
	onDismissPushToTalkHint,
	agentActive = false,
	agentHintDismissed = false,
	onDismissAgentHint,
	weakNetwork,
	microphoneEnabled,
	cameraEnabled,
	screenSharing,
	screenShareMode,
	changingScreenShareMode,
	onScreenShareModeChange,
	screenDrawMode,
	screenDrawActive = false,
	onScreenDrawToggle,
	isGridView,
	showEmojiPanel,
	showSoundPanel,
	microphones,
	cameras,
	speakers,
	selectedMicrophone,
	selectedCamera,
	selectedSpeaker,
	isPopoutOpen,
	showPopout,
	popoutLabel,
	showFullScreen,
	isFullScreen,
	isExternalCalling,
	channelLabel,
	onEmojiPanelChange,
	onSoundPanelChange,
	onEmojiSelect,
	onSoundSelect,
	onPushToTalk,
	onMicrophoneToggle,
	onCameraToggle,
	onScreenShareToggle,
	onMicrophoneSelect,
	onCameraSelect,
	onSpeakerSelect,
	onLeaveRoom,
	onTogglePopout,
	onFullScreen,
	onOpenCallSettings,
	raisingHand,
	roomId,
	showBreakoutModal = false,
	onToggleBreakoutModal,
	showCommentInput = false,
	commentsHidden = false,
	hasUnseenComments = false,
	onToggleComment
}: SfuControlBarProps) => {
	const [networkWarningDismissed, setNetworkWarningDismissed] = useState(false);
	useEffect(() => {
		if (!weakNetwork) setNetworkWarningDismissed(false);
	}, [weakNetwork]);
	const showNetworkWarning = weakNetwork && !networkWarningDismissed;
	const dismissNetworkWarning = () => setNetworkWarningDismissed(true);
	const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
	const { t } = useTranslation('channelVoice');
	const [moreOpen, setMoreOpen] = useState(false);
	const [moreMaxHeight, setMoreMaxHeight] = useState<number>();
	const [barWidth, setBarWidth] = useState(Number.POSITIVE_INFINITY);
	const [stackedBar, setStackedBar] = useState(false);
	const footerRef = useRef<HTMLElement>(null);
	const moreRef = useRef<HTMLDivElement>(null);
	const morePanelRef = useRef<HTMLDivElement>(null);
	useStayInRoom(morePanelRef);
	const agentToggle = useSfuAgentToggle(isExternalCalling, roomId, agentActive, onDismissAgentHint);
	const breakoutRoom = useSelector(selectBreakoutRoom);
	const voiceInfo = useSelector(selectVoiceInfo);
	const inBreakoutRoom = Boolean(breakoutRoom && voiceInfo?.channelId === breakoutRoom.roomId);
	const hostedBreakout = useSelector((state: RootState) => selectHostedBreakoutByChannelId(state, voiceInfo?.channelId || ''));
	const [hasManageClanPermission, hasManageChannelPermission] = usePermissionChecker([EPermission.manageClan, EPermission.manageChannel]);
	const recording = useSelector(selectVoiceRecording);
	const canRecord = useMemo(() => detectRecorderCapabilities().supported, []);
	const canShareScreen = useMemo(() => typeof navigator.mediaDevices?.getDisplayMedia === 'function', []);
	useEffect(() => {
		const footer = footerRef.current;
		if (!footer || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(([entry]) => {
			setBarWidth(entry.contentRect.width);
			setStackedBar(window.innerWidth < STACKED_BAR_BELOW_WIDTH);
			const room = footer.parentElement;
			if (!room) return;
			const barSpace = room.getBoundingClientRect().bottom - footer.getBoundingClientRect().top;
			room.parentElement?.style.setProperty('--mz-sfu-bar-space', `${barSpace}px`);
		});
		observer.observe(footer, { box: 'border-box' });
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		if (!moreOpen) return;
		const handlePointerDown = (event: PointerEvent) => {
			if (!footerRef.current?.contains(event.target as Node)) setMoreOpen(false);
		};
		document.addEventListener('pointerdown', handlePointerDown);
		return () => document.removeEventListener('pointerdown', handlePointerDown);
	}, [moreOpen]);
	const showPushToTalkHint = joinRole === 'audience' && !pushToTalkHintDismissed && !deviceMenuOpen;
	const showAgentHint = !agentHintDismissed && !showNetworkWarning && !deviceMenuOpen && !(joinRole === 'audience' && !pushToTalkHintDismissed);
	const recordingActive = recording.status !== 'idle' && recording.status !== 'stopping' && recording.status !== 'error';
	const recordingBusy = recording.status === 'starting' || recording.status === 'stopping';
	const showRecordingBadge = recording.status !== 'idle' && recording.status !== 'starting' && recording.status !== 'error';
	const hostingBreakout = Boolean(hostedBreakout && hostedBreakout.roomIds.length > 0);
	const showComment = !isExternalCalling && !isFullScreen && !!onToggleComment;
	const showBreakoutReturn = inBreakoutRoom && !isExternalCalling && !!onToggleBreakoutModal;
	const availableTools: Record<FoldableTool, boolean> = {
		reactions: !isExternalCalling,
		comment: showComment,
		agent: hasManageChannelPermission || !!isExternalCalling,
		raiseHand: !isExternalCalling,
		draw: !!screenDrawMode && !!onScreenDrawToggle,
		popout: showPopout,
		fullscreen: showFullScreen
	};
	const tools = (Object.keys(availableTools) as FoldableTool[]).filter((tool) => availableTools[tool]);
	const fixedButtonCount = (joinRole === 'speaker' ? 3 : 1) + (showBreakoutReturn ? 1 : 0) + 2;
	const foldedTools = stackedBar ? tools : foldTools(barWidth, fixedButtonCount, tools);
	const recordingOnOwnRow = showRecordingBadge && (stackedBar || recordingNeedsOwnRow(barWidth, fixedButtonCount, tools));
	const recordingOnBar = showRecordingBadge && !recordingOnOwnRow;
	const isFolded = (tool: FoldableTool) => foldedTools.includes(tool);
	const isOnBar = (tool: FoldableTool) => availableTools[tool] && !isFolded(tool);
	const hasSideTools = recordingOnBar || (['reactions', 'comment', 'draw', 'popout', 'fullscreen'] as const).some(isOnBar);
	const showMoreCommentDot = isFolded('comment') && commentsHidden && hasUnseenComments;
	const toggleMore = () => {
		const anchor = moreRef.current;
		const room = footerRef.current?.parentElement;
		if (anchor && room) setMoreMaxHeight(anchor.getBoundingClientRect().top - room.getBoundingClientRect().top - 12);
		setMoreOpen((open) => !open);
	};
	const menuItem = (key: string, icon: ReactNode, label: string, onSelect: () => void, className = '') => (
		<button key={key} type="button" role="menuitem" className={`mz-sfu-more-item ${className}`} onClick={onSelect}>
			{icon}
			<span className="truncate">{label}</span>
		</button>
	);
	const menuSections = [
		[
			isFolded('raiseHand') &&
				menuItem(
					'raise-hand',
					<MezonIcon icon={MzIcons20.mzHandRaise} className="size-4" />,
					t(raisingHand.active ? 'lowerHand' : 'raiseHand'),
					raisingHand.onToggle,
					raisingHand.active ? 'mz-sfu-more-item-active' : ''
				),
			isFolded('agent') && (
				<SfuAgentControl
					key="agent"
					asMenuItem
					isExternalCalling={isExternalCalling}
					active={agentActive}
					loading={agentToggle.loading}
					onToggle={agentToggle.toggle}
				/>
			)
		],
		[
			isFolded('reactions') &&
				menuItem('reactions', <MezonIcon icon={MzIcons20.mzEmoji} className="size-4" />, t('reactions'), () => onEmojiPanelChange(true)),
			isFolded('comment') &&
				menuItem(
					'comment',
					<span className="relative flex">
						<MezonIcon icon={MzIcons20.mzMessageAdd} className="size-4" />
						{showMoreCommentDot && <span className="btn-primary absolute -right-1 -top-1 size-2 rounded-full" />}
					</span>,
					commentsHidden ? t('comment.show') : t('comment.button'),
					() => onToggleComment?.()
				),
			!isExternalCalling &&
				menuItem('soundboard', <MezonIcon icon={MzIcons20.mzSoundboard} className="size-4" />, t('soundboard'), () =>
					onSoundPanelChange(true)
				)
		],
		[
			canRecord &&
				menuItem(
					'record',
					<MezonIcon icon={recordingActive ? MzIcons20.mzStop : MzIcons20.mzRecord} className="size-4" />,
					recordingActive ? t('recording.stop') : t('recording.start'),
					() => {
						if (recordingBusy) return;
						if (recordingActive) void sfuCallRecorder.stop();
						else void sfuCallRecorder.start({ channelLabel });
					},
					recordingActive ? 'mz-sfu-more-item-danger' : ''
				),
			!isExternalCalling &&
				!inBreakoutRoom &&
				hasManageClanPermission &&
				onToggleBreakoutModal &&
				menuItem(
					'breakout',
					<MezonIcon icon={MzIcons20.mzBreakout} className="size-4" />,
					hostingBreakout ? t('breakout.close') : t('breakout.title'),
					onToggleBreakoutModal,
					hostingBreakout || showBreakoutModal ? 'mz-sfu-more-item-active' : ''
				)
		],
		[
			isFolded('draw') &&
				onScreenDrawToggle &&
				menuItem(
					'draw',
					<ScreenDrawPenIcon className="size-4" />,
					screenDrawActive ? t('screenDraw.stopAnnotating') : t('screenDraw.annotateScreen'),
					onScreenDrawToggle,
					screenDrawActive ? 'mz-sfu-more-item-active' : ''
				),
			isFolded('popout') &&
				menuItem(
					'popout',
					<MezonIcon icon={MzIcons20.mzExternalLink} className="size-4" />,
					popoutLabel ?? (isPopoutOpen ? 'Close popout' : 'Popout selected video'),
					onTogglePopout,
					isPopoutOpen ? 'mz-sfu-more-item-active' : ''
				),
			isFolded('fullscreen') &&
				menuItem(
					'fullscreen',
					<MezonIcon icon={isFullScreen ? MzIcons20.mzFullscreenExit : MzIcons20.mzFullscreen} className="size-4" />,
					isFullScreen ? t('exitFullScreen') : t('fullScreen'),
					onFullScreen
				)
		],
		[
			onOpenCallSettings &&
				menuItem('settings', <MezonIcon icon={MzIcons20.mzSettings} className="size-4" />, t('pip.settings'), onOpenCallSettings)
		]
	]
		.map((section) => section.filter(Boolean))
		.filter((section) => section.length > 0);
	return (
		<footer
			ref={footerRef}
			className="mz-sfu-control-bar relative z-20 flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-theme-setting-nav px-4 pt-[var(--mz-sfu-recording-row,0px)] h-[calc(70px_+_var(--mz-sfu-recording-row,0px))] max-md:h-auto max-md:flex max-md:flex-col max-md:justify-center max-md:gap-3 max-md:px-2 max-md:py-2"
		>
			<div
				aria-hidden="true"
				className="mz-sfu-control-bar-glass-bg mz-glass-surface mz-glass-bar pointer-events-none absolute inset-0 rounded-[inherit]"
			/>
			{recordingOnOwnRow && (
				<div className="mz-sfu-recording-row !absolute inset-x-0 top-2.5 flex justify-center max-md:!relative max-md:top-0">
					<RecordingControl channelLabel={channelLabel} showToggle={false} />
				</div>
			)}
			<div className={`flex flex-1 basis-0 min-w-max items-center justify-start gap-3 max-md:hidden ${hasSideTools ? '' : 'hidden'}`}>
				{isOnBar('reactions') && (
					<div className="max-md:hidden">
						<EmojiReactionControl
							isGridView={isGridView}
							showEmojiPanel={showEmojiPanel}
							onVisibleChange={onEmojiPanelChange}
							onEmojiSelect={onEmojiSelect}
						/>
					</div>
				)}
				{isOnBar('comment') && onToggleComment && (
					<div className="max-md:hidden">
						<CommentControl active={showCommentInput} hidden={commentsHidden} hasUnseen={hasUnseenComments} onToggle={onToggleComment} />
					</div>
				)}
				{recordingOnBar && <RecordingControl channelLabel={channelLabel} showToggle={false} />}
			</div>
			<div
				className="flex shrink-0 md:mx-auto items-center justify-center gap-3 max-md:gap-2 max-md:flex-wrap"
				data-e2e={generateE2eId('clan_page.screen.voice_room.control_bar')}
			>
				{joinRole === 'audience' && (
					<div className="relative">
						<PushToTalkControl
							active={pushToTalkActive}
							onChange={onPushToTalk}
							devices={microphones}
							selectedDeviceId={selectedMicrophone}
							onSelect={onMicrophoneSelect}
							onDeviceMenuOpenChange={setDeviceMenuOpen}
							permissionState={microphonePermissionState}
							hasMicrophoneAccess={hasMicrophoneAccess}
							onPermissionRequest={onRequestMicrophonePermission}
							inputDevices={microphones}
							outputDevices={speakers}
							selectedInputDeviceId={selectedMicrophone}
							selectedOutputDeviceId={selectedSpeaker}
							onSelectInput={onMicrophoneSelect}
							onSelectOutput={onSpeakerSelect}
							weakNetwork={weakNetwork}
						/>
						{showNetworkWarning ? (
							<NetworkWarningHint onDismiss={dismissNetworkWarning} />
						) : (
							showPushToTalkHint && <PushToTalkHint active={pushToTalkActive} onDismiss={onDismissPushToTalkHint} />
						)}
					</div>
				)}
				{joinRole === 'speaker' && (
					<div className="relative">
						<MicrophoneControl
							enabled={microphoneEnabled}
							devices={microphones}
							outputDevices={speakers}
							selectedDeviceId={selectedMicrophone}
							selectedOutputDeviceId={selectedSpeaker}
							onToggle={onMicrophoneToggle}
							onSelect={onMicrophoneSelect}
							onSelectOutput={onSpeakerSelect}
							onDeviceMenuOpenChange={setDeviceMenuOpen}
							permissionState={microphonePermissionState}
							hasMicrophoneAccess={hasMicrophoneAccess}
							onPermissionRequest={onRequestMicrophonePermission}
							weakNetwork={weakNetwork}
						/>
						{showNetworkWarning && <NetworkWarningHint onDismiss={dismissNetworkWarning} />}
					</div>
				)}
				{joinRole === 'speaker' && (
					<CameraControl
						enabled={cameraEnabled}
						devices={cameras}
						selectedDeviceId={selectedCamera}
						onToggle={onCameraToggle}
						onSelect={onCameraSelect}
						onDeviceMenuOpenChange={setDeviceMenuOpen}
						permissionState={cameraPermissionState}
						hasCameraAccess={hasCameraAccess}
						onPermissionRequest={onRequestCameraPermission}
					/>
				)}
				{joinRole === 'speaker' && (
					<div className={canShareScreen ? '' : 'max-md:hidden'}>
						<ScreenShareControl
							active={screenSharing}
							onToggle={onScreenShareToggle}
							mode={screenShareMode}
							changingMode={changingScreenShareMode}
							onModeChange={onScreenShareModeChange}
						/>
					</div>
				)}
				{isOnBar('agent') && (
					<SfuAgentControl
						isExternalCalling={isExternalCalling}
						active={agentActive}
						loading={agentToggle.loading}
						onToggle={agentToggle.toggle}
						showHint={showAgentHint}
						onDismissHint={onDismissAgentHint}
					/>
				)}
				{isOnBar('raiseHand') && <SfuRaisingHandControl active={raisingHand.active} onToggle={raisingHand.onToggle} />}
				{showBreakoutReturn && (
					<BreakoutControl isExternalCalling={isExternalCalling} isOpen={showBreakoutModal} onToggleModal={onToggleBreakoutModal} />
				)}
				<div ref={moreRef} className="relative">
					<Tooltip
						placement="top"
						align={{ offset: [0, -12] }}
						trigger={['click']}
						overlayClassName="w-auto text-theme-primary"
						visible={showSoundPanel}
						onVisibleChange={(visible) => !visible && onSoundPanelChange(false)}
						overlay={
							<div className="mz-glass-elevated rounded-lg overflow-hidden shadow-xl">
								<SoundSquare
									mode={ChannelStreamMode.STREAM_MODE_CHANNEL}
									onClose={() => onSoundPanelChange(false)}
									onSoundSelect={onSoundSelect}
								/>
							</div>
						}
						destroyTooltipOnHide
					>
						<div>
							<Tooltip
								placement="top"
								align={{ offset: [0, -12] }}
								trigger={['click']}
								overlayClassName="w-auto"
								visible={isFolded('reactions') && showEmojiPanel}
								onVisibleChange={(visible) => !visible && onEmojiPanelChange(false)}
								overlay={
									<EmojiSuggestionProvider>
										<GifStickerEmojiPopup
											showTabs={{ emojis: true }}
											mode={ChannelStreamMode.STREAM_MODE_CHANNEL}
											emojiAction={EmojiPlaces.EMOJI_REACTION}
											onEmojiSelect={onEmojiSelect}
										/>
									</EmojiSuggestionProvider>
								}
								destroyTooltipOnHide
							>
								<button
									type="button"
									title={t('moreOptions')}
									aria-label={t('moreOptions')}
									aria-haspopup="menu"
									aria-expanded={moreOpen}
									className={`relative ${SFU_CONTROL_BUTTON_CLASS} ${moreOpen ? '!bg-zinc-600' : ''}`}
									onClick={toggleMore}
								>
									<MezonIcon icon={MzIcons24.mzMore} className="text-white" />
									{showMoreCommentDot && !moreOpen && <span className="btn-primary absolute right-1 top-1 size-2 rounded-full" />}
								</button>
							</Tooltip>
						</div>
					</Tooltip>
					{moreOpen && menuSections.length > 0 && (
						<div
							role="menu"
							ref={morePanelRef}
							className="mz-sfu-more-panel"
							style={{ maxHeight: moreMaxHeight }}
							onClick={(event) => (event.target as HTMLElement).closest('button') && setMoreOpen(false)}
						>
							{menuSections.map((section, index) => (
								<div key={index} className="mz-sfu-more-section">
									{section}
								</div>
							))}
						</div>
					)}
				</div>
				<LeaveButton onLeave={onLeaveRoom} />
			</div>
			<div className={`flex flex-1 basis-0 min-w-max items-center justify-end gap-1 max-md:hidden ${hasSideTools ? '' : 'hidden'}`}>
				{isOnBar('draw') && screenDrawMode && onScreenDrawToggle && (
					<ScreenDrawControl mode={screenDrawMode} active={screenDrawActive} onToggle={onScreenDrawToggle} />
				)}
				{isOnBar('popout') && <PopoutControl active={isPopoutOpen} label={popoutLabel} onToggle={onTogglePopout} />}
				{isOnBar('fullscreen') && <FullscreenControl active={isFullScreen} onToggle={onFullScreen} />}
			</div>
		</footer>
	);
};
