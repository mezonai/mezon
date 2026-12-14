import { useAppNavigation } from '@mezon/core';
import {
	selectNoiseSuppressionEnabled,
	selectNoiseSuppressionReady,
	selectShowCamera,
	selectShowMicrophone,
	selectShowScreen,
	selectVoiceInfo,
	useAppDispatch,
	voiceActions
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { generateE2eId, useMediaPermissions } from '@mezon/utils';
import Tooltip from 'rc-tooltip';
import type { ReactNode } from 'react';
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { ButtonCopy } from '../../../components';

const SfuVoiceInfo = React.memo(() => {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const { toChannelPage, navigate } = useAppNavigation();

	const currentVoiceInfo = useSelector(selectVoiceInfo);
	const isAudience = currentVoiceInfo?.joinRole === 'audience';
	const [pushToTalkActive, setPushToTalkActive] = useState(false);

	const redirectToVoice = () => {
		if (currentVoiceInfo) {
			const channelUrl = toChannelPage(currentVoiceInfo.channelId as string, currentVoiceInfo.clanId as string);
			navigate(channelUrl);
		}
	};

	const leaveVoice = async () => {
		const leaveButton = document.getElementById('btn-meet-leave');
		if (leaveButton) {
			leaveButton.click();
			return;
		}
		if (currentVoiceInfo) {
			dispatch(voiceActions.resetVoiceControl());
		}
	};

	const voiceAddress = `${currentVoiceInfo?.channelLabel} / ${currentVoiceInfo?.clanName}`;

	const showScreen = useSelector(selectShowScreen);
	const showCamera = useSelector(selectShowCamera);
	const showMicrophone = useSelector(selectShowMicrophone);

	const { hasCameraAccess, hasMicrophoneAccess, microphonePermissionState, cameraPermissionState } = useMediaPermissions();
	const microphoneWarning = microphonePermissionState === 'denied' || hasMicrophoneAccess === false;
	const cameraWarning = cameraPermissionState === 'denied' || hasCameraAccess === false;
	const handleToggleShareScreen = useCallback(() => {
		document.getElementById('btn-meet-screen')?.click();
	}, []);

	const handleToggleShareCamera = useCallback(() => {
		const btnControl = document.getElementById('btn-meet-camera');
		btnControl?.click();
	}, []);

	const handleToggleOpenMicro = useCallback(() => {
		const btnControl = document.getElementById('btn-meet-micro');
		btnControl?.click();
	}, []);

	const setPushToTalk = useCallback((active: boolean) => {
		setPushToTalkActive(active);
		window.dispatchEvent(new CustomEvent('mezon-sfu-push-to-talk', { detail: { active } }));
	}, []);

	useEffect(() => {
		const handlePushToTalkChanged = (event: Event) => {
			const { active } = (event as CustomEvent<{ active?: boolean }>).detail || {};
			if (typeof active === 'boolean') setPushToTalkActive(active);
		};

		window.addEventListener('mezon-sfu-push-to-talk-changed', handlePushToTalkChanged);
		return () => window.removeEventListener('mezon-sfu-push-to-talk-changed', handlePushToTalkChanged);
	}, []);

	const linkVoice = useMemo(() => {
		if (currentVoiceInfo) {
			return `${process.env.NX_DOMAIN_URL}/chat/clans/${currentVoiceInfo.clanId}/channels/${currentVoiceInfo.channelId}`;
		}
	}, [currentVoiceInfo]);
	return (
		<div
			className="mz-footer-dock-section flex flex-col gap-2 rounded-t-lg border-b border-color-primary px-4 py-2 shadow-sm transition bg-theme-chat text-theme-primary w-full group"
			data-e2e={generateE2eId('modal.voice_management')}
		>
			<div className="flex justify-between items-center">
				<div className="flex flex-col max-w-[200px]">
					<div className="flex items-center gap-1">
						<MezonIcon icon={MzIcons16.mzWifi} className="text-[var(--mz-online)]" />
						<span className="text-theme-primary-active font-medium text-base">{t(showCamera ? 'videoConnected' : 'voiceConnected')}</span>
					</div>
					<button className="w-fit" onClick={redirectToVoice}>
						<div className="hover:underline font-medium text-xs text-theme-muted">
							{voiceAddress.length > 30 ? `${voiceAddress.substring(0, 30)}...` : voiceAddress}
						</div>
					</button>
				</div>
				<div className="flex items-center gap-2">
					<ButtonNoiseControl />
					<ButtonCopy copyText={linkVoice} key={linkVoice} />
				</div>
			</div>
			<div className="flex items-center gap-4 justify-between">
				{isAudience && (
					<ButtonControlVoice
						active={pushToTalkActive}
						overlay={
							<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
								Push to talk
							</span>
						}
						onPointerDown={(event) => {
							const btnControl = document.getElementById('btn-meet-push-to-talk');
							if (btnControl) {
								btnControl.dispatchEvent(new PointerEvent('pointerdown', { pointerId: event.pointerId, bubbles: true }));
							}
							event.currentTarget.setPointerCapture(event.pointerId);
							setPushToTalk(true);
						}}
						onPointerUp={() => setPushToTalk(false)}
						onPointerCancel={() => setPushToTalk(false)}
						onLostPointerCapture={() => setPushToTalk(false)}
						icon={<MezonIcon icon={MzIcons20.mzPtt} />}
						showWarning={microphoneWarning}
					/>
				)}

				{!isAudience && (
					<ButtonControlVoice
						overlay={
							<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
								{microphoneWarning
									? t('mediaPermission.needed.microphone')
									: t(showMicrophone ? 'turnOffMicrophone' : 'turnOnMicrophone')}
							</span>
						}
						onClick={handleToggleOpenMicro}
						icon={showMicrophone ? <MezonIcon icon={MzIcons20.mzMic} /> : <MezonIcon icon={MzIcons20.mzMicOff} />}
						showWarning={microphoneWarning}
					/>
				)}

				{!isAudience && (
					<ButtonControlVoice
						overlay={
							<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
								{t(cameraWarning ? 'mediaPermission.needed.camera' : showCamera ? 'turnOffCamera' : 'turnOnCamera')}
							</span>
						}
						onClick={handleToggleShareCamera}
						icon={showCamera ? <MezonIcon icon={MzIcons20.mzVideo} /> : <MezonIcon icon={MzIcons20.mzVideoOff} />}
						showWarning={cameraWarning}
					/>
				)}

				{!isAudience && (
					<ButtonControlVoice
						active={showScreen}
						activeVariant="blue"
						overlay={
							<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
								{t(showScreen ? 'stopScreenShare' : 'shareYourScreen')}
							</span>
						}
						onClick={handleToggleShareScreen}
						icon={showScreen ? <MezonIcon icon={MzIcons20.mzScreenShareOff} /> : <MezonIcon icon={MzIcons20.mzScreenShare} />}
					/>
				)}
				<ButtonControlVoice
					danger={true}
					overlay={
						<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
							{t('disconnect')}
						</span>
					}
					onClick={leaveVoice}
					icon={<MezonIcon icon={MzIcons20.mzCallEnd} data-e2e={generateE2eId('icon.end_call')} />}
				/>
			</div>
		</div>
	);
});
interface ButtonControlVoiceProps {
	onClick?: () => void;
	onPointerDown?: React.PointerEventHandler<HTMLButtonElement>;
	onPointerUp?: React.PointerEventHandler<HTMLButtonElement>;
	onPointerCancel?: React.PointerEventHandler<HTMLButtonElement>;
	onLostPointerCapture?: React.PointerEventHandler<HTMLButtonElement>;
	overlay: ReactNode;
	danger?: boolean;
	active?: boolean;
	activeVariant?: 'green' | 'blue';
	icon: ReactNode;
	showWarning?: boolean;
	disabled?: boolean;
}

const TOOLTIP_OVERLAY_STYLE = { background: 'none', boxShadow: 'none' };

const ButtonControlVoice = memo(
	({
		onClick,
		onPointerDown,
		onPointerUp,
		onPointerCancel,
		onLostPointerCapture,
		overlay,
		danger = false,
		active = false,
		activeVariant = 'green',
		icon,
		showWarning = false,
		disabled = false
	}: ButtonControlVoiceProps) => {
		return (
			<div className="flex-1 relative">
				<Tooltip
					showArrow={{ className: '!bottom-1' }}
					placement="top"
					overlay={overlay}
					overlayInnerStyle={TOOLTIP_OVERLAY_STYLE}
					overlayClassName="whitespace-nowrap z-50 !p-0 !pt-5"
					destroyTooltipOnHide
				>
					<button
						className={`flex h-9 w-full justify-center items-center transition-colors ${
							danger
								? 'bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)]'
								: active
									? activeVariant === 'blue'
										? 'btn-primary btn-primary-hover'
										: 'bg-[var(--mz-online)] text-white hover:brightness-110'
									: 'bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active'
						} p-[6px] rounded-md`}
						disabled={disabled}
						onClick={onClick}
						onPointerDown={onPointerDown}
						onPointerUp={onPointerUp}
						onPointerCancel={onPointerCancel}
						onLostPointerCapture={onLostPointerCapture}
						data-e2e={generateE2eId('modal.voice_management.button.control_item')}
					>
						{icon}
					</button>
				</Tooltip>
				{showWarning && (
					<div className="absolute -top-1 -right-1 w-4 h-4 bg-[var(--mz-idle)] rounded-full flex items-center justify-center z-10 pointer-events-none">
						<span className="text-[var(--mz-chat)] text-[10px] font-bold">!</span>
					</div>
				)}
			</div>
		);
	}
);

const ButtonNoiseControl = memo(() => {
	const dispatch = useAppDispatch();

	const noiseSuppressionEnabled = useSelector(selectNoiseSuppressionEnabled);
	const noiseSuppressionReady = useSelector(selectNoiseSuppressionReady);
	const preparing = noiseSuppressionEnabled && !noiseSuppressionReady;
	const toggleNoiseSuppression = useCallback(() => {
		dispatch(voiceActions.setNoiseSuppressionEnabled(!noiseSuppressionEnabled));
	}, [dispatch, noiseSuppressionEnabled, noiseSuppressionReady]);
	return (
		<Tooltip
			placement="top"
			overlay={
				<span className="bg-tooltip-channelapp text-tooltip-app border border-theme-primary px-2 py-1 text-xs rounded-md">
					{preparing ? 'Applying noise suppression…' : 'Noise Suppression'}
				</span>
			}
			overlayInnerStyle={TOOLTIP_OVERLAY_STYLE}
			overlayClassName="whitespace-nowrap z-50 !p-0 !pt-5"
			destroyTooltipOnHide
		>
			<button
				onClick={toggleNoiseSuppression}
				aria-label={
					preparing ? 'Preparing noise suppression' : noiseSuppressionEnabled ? 'Turn off noise suppression' : 'Turn on noise suppression'
				}
				aria-busy={preparing}
				aria-pressed={noiseSuppressionEnabled && noiseSuppressionReady}
				className="flex items-center rounded-sm bg-item-hover text-theme-primary gap-2 p-[2px] text-sm transition-colors"
			>
				<MezonIcon
					icon={noiseSuppressionEnabled ? MzIcons16.mzNoiseSuppression : MzIcons16.mzNoiseSuppressionOff}
					className={`${noiseSuppressionEnabled && noiseSuppressionReady ? 'text-[var(--mz-icon-selected)]' : 'text-[var(--mz-danger)]'}`}
				/>
			</button>
		</Tooltip>
	);
});

export default SfuVoiceInfo;
