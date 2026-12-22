import { generateE2eId } from '@mezon/utils';
import { useEffect, useState } from 'react';
import type { ScreenDrawMode } from '../MyVideoConference/ScreenAnnotation/useScreenDraw';
import type { ScreenShareMode } from '../MyVideoConference/screenShareQuality';
import { RecordingControl } from '../Recording/RecordingControl';
import { SfuAgentControl } from './AgentControl';
import { BreakoutControl } from './BreakoutControl';
import { CallSettingsControl } from './CallSettingsControl';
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
import { SoundReactionControl } from './SoundReactionControl';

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
	const showPushToTalkHint = joinRole === 'audience' && !pushToTalkHintDismissed && !deviceMenuOpen;
	const showAgentHint = !agentHintDismissed && !showNetworkWarning && !deviceMenuOpen && !(joinRole === 'audience' && !pushToTalkHintDismissed);
	return (
		<footer className="mz-sfu-control-bar relative z-20 flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-theme-setting-nav px-3 h-[70px] max-md:h-auto max-md:flex max-md:flex-col max-md:justify-center max-md:gap-3 max-md:px-2 max-md:py-2">
			<div
				aria-hidden="true"
				className="mz-sfu-control-bar-glass-bg mz-glass-surface mz-glass-bar pointer-events-none absolute inset-0 rounded-[inherit]"
			/>
			<div className="flex flex-1 basis-0 min-w-max items-center justify-start gap-2.5 2xl:gap-4 max-md:flex-none max-md:basis-auto max-md:justify-center max-md:gap-3">
				{!isExternalCalling && (
					<>
						<div className="max-md:hidden">
							<EmojiReactionControl
								isGridView={isGridView}
								showEmojiPanel={showEmojiPanel}
								onVisibleChange={onEmojiPanelChange}
								onEmojiSelect={onEmojiSelect}
							/>
						</div>
						<div className="max-md:hidden">
							<SoundReactionControl
								isGridView={isGridView}
								showSoundPanel={showSoundPanel}
								onVisibleChange={onSoundPanelChange}
								onSoundSelect={onSoundSelect}
							/>
						</div>
						{!isFullScreen && onToggleComment && (
							<div className="max-md:hidden">
								<CommentControl
									active={showCommentInput}
									hidden={commentsHidden}
									hasUnseen={hasUnseenComments}
									onToggle={onToggleComment}
								/>
							</div>
						)}
					</>
				)}
				<div className="max-md:hidden">
					<RecordingControl channelLabel={channelLabel} />
				</div>
			</div>
			<div
				className="flex shrink-0 items-center justify-center gap-1.5 2xl:gap-3 max-md:gap-2"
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
					<div className="max-md:hidden">
						<ScreenShareControl
							active={screenSharing}
							onToggle={onScreenShareToggle}
							mode={screenShareMode}
							changingMode={changingScreenShareMode}
							onModeChange={onScreenShareModeChange}
						/>
					</div>
				)}
				<SfuAgentControl
					roomId={roomId}
					isExternalCalling={isExternalCalling}
					active={agentActive}
					showHint={showAgentHint}
					onDismissHint={onDismissAgentHint}
				/>
				{!isExternalCalling && <SfuRaisingHandControl active={raisingHand.active} onToggle={raisingHand.onToggle} />}
				{!isExternalCalling && onToggleBreakoutModal && (
					<BreakoutControl isExternalCalling={isExternalCalling} isOpen={showBreakoutModal} onToggleModal={onToggleBreakoutModal} />
				)}
				<LeaveButton onLeave={onLeaveRoom} />
			</div>
			<div className="flex flex-1 basis-0 min-w-max items-center justify-end gap-1.5 pr-0.5 max-md:hidden">
				{screenDrawMode && onScreenDrawToggle && (
					<ScreenDrawControl mode={screenDrawMode} active={screenDrawActive} onToggle={onScreenDrawToggle} />
				)}
				{onOpenCallSettings && <CallSettingsControl onOpen={onOpenCallSettings} />}
				{showPopout && <PopoutControl active={isPopoutOpen} label={popoutLabel} onToggle={onTogglePopout} />}
				{showFullScreen && <FullscreenControl active={isFullScreen} onToggle={onFullScreen} />}
			</div>
		</footer>
	);
};
