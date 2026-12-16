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
import { WINDOW_EVENTS } from '@mezon/transport';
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
		window.dispatchEvent(new CustomEvent(WINDOW_EVENTS.mezonSfuPushToTalk, { detail: { active } }));
	}, []);

	useEffect(() => {
		const handlePushToTalkChanged = (event: Event) => {
			const { active } = (event as CustomEvent<{ active?: boolean }>).detail || {};
			if (typeof active === 'boolean') setPushToTalkActive(active);
		};

		window.addEventListener(WINDOW_EVENTS.mezonSfuPushToTalkChanged, handlePushToTalkChanged);
		return () => window.removeEventListener(WINDOW_EVENTS.mezonSfuPushToTalkChanged, handlePushToTalkChanged);
	}, []);

	const linkVoice = useMemo(() => {
		if (currentVoiceInfo) {
			return `${process.env.NX_DOMAIN_URL}/chat/clans/${currentVoiceInfo.clanId}/channels/${currentVoiceInfo.channelId}`;
		}
	}, [currentVoiceInfo]);
	return (
		<div
			className={`flex flex-col gap-2 rounded-t-lg border-b-2 border-theme-primary px-4 py-2 hover:bg-gray-550/[0.16] shadow-sm transition bg-theme-chat w-full group`}
			data-e2e={generateE2eId('modal.voice_management')}
		>
			<div className="flex justify-between items-center">
				<div className="flex flex-col max-w-[200px]">
					<div className="flex items-center gap-1">
						<MezonIcon icon={MzIcons16.mzWifi} className="text-[green]" />
						<span className="text-green-600 font-medium text-base">{t(showCamera ? 'videoConnected' : 'voiceConnected')}</span>
					</div>
					<button className="w-fit" onClick={redirectToVoice}>
						<div className="hover:underline font-medium text-xs text-theme-primary">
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
						overlay={<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">Push to talk</span>}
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
							<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">
								{microphoneWarning
									? t('mediaPermission.needed.microphone')
									: t(showMicrophone ? 'turnOffMicrophone' : 'turnOnMicrophone')}
							</span>
						}
						onClick={handleToggleOpenMicro}
						icon={
							showMicrophone ? (
								<MezonIcon icon={MzIcons20.mzMic} className="text-white" />
							) : (
								<MezonIcon icon={MzIcons20.mzMicOff} className="text-white" />
							)
						}
						showWarning={microphoneWarning}
					/>
				)}

				{!isAudience && (
					<ButtonControlVoice
						overlay={
							<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">
								{t(cameraWarning ? 'mediaPermission.needed.camera' : showCamera ? 'turnOffCamera' : 'turnOnCamera')}
							</span>
						}
						onClick={handleToggleShareCamera}
						icon={
							showCamera ? (
								<MezonIcon icon={MzIcons20.mzVideo} className="text-white" />
							) : (
								<MezonIcon icon={MzIcons20.mzVideoOff} className="text-white" />
							)
						}
						showWarning={cameraWarning}
					/>
				)}

				{!isAudience && (
					<ButtonControlVoice
						active={showScreen}
						activeVariant="blue"
						overlay={
							<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">{t(showScreen ? 'stopScreenShare' : 'shareYourScreen')}</span>
						}
						onClick={handleToggleShareScreen}
						icon={
							showScreen ? (
								<MezonIcon icon={MzIcons20.mzScreenShareOff} className="text-white" />
							) : (
								<MezonIcon icon={MzIcons20.mzScreenShare} className="text-white" />
							)
						}
					/>
				)}
				<ButtonControlVoice
					danger={true}
					overlay={<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">{t('disconnect')}</span>}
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
						className={`flex h-9 w-full justify-center items-center ${
							danger
								? 'bg-[#da373c]'
								: active
									? activeVariant === 'blue'
										? 'bg-[#3B82F6] hover:bg-[#2563EB]'
										: 'bg-green-600'
									: 'bg-buttonSecondary hover:bg-buttonSecondaryHover'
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
					<div className="absolute -top-1 -right-1 w-4 h-4 bg-yellow-500 rounded-full flex items-center justify-center z-10 pointer-events-none">
						<span className="text-black text-[10px] font-bold">!</span>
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
				<span className="bg-[#2B2B2B] p-[6px] text-[14px] rounded">{preparing ? 'Applying noise suppression…' : 'Noise Suppression'}</span>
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
				className="flex items-center rounded-sm bg-bgSecondary bg-item-theme-hover text-theme-primary gap-2 p-[2px] text-sm bg-transparent bg-item-theme-hover"
			>
				<MezonIcon
					icon={noiseSuppressionEnabled ? MzIcons16.mzNoiseSuppression : MzIcons16.mzNoiseSuppressionOff}
					className={`${noiseSuppressionEnabled && noiseSuppressionReady ? 'text-[var(--mz-icon-selected)]' : 'text-red-500'}`}
				/>
			</button>
		</Tooltip>
	);
});

export default SfuVoiceInfo;
