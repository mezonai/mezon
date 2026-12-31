import { useAuth, useEnsureClanMembers } from '@mezon/core';
import type { BreakoutParticipantItem } from '@mezon/store';
import {
	generateMeetToken,
	getStore,
	getUsersClanState,
	selectAllAccount,
	selectClanMemberByClanId,
	selectClanMemberPointEntities,
	selectClanRosterCapped,
	selectMemberByIdAndClanId,
	selectNoiseSuppressionEnabled,
	selectOpenExternalChatBox,
	selectShowCamera,
	selectShowMicrophone,
	selectShowScreen,
	selectUserClanProfileByClanID,
	selectVoiceChannelMembersByChannelId,
	selectVoiceInfo,
	selectVoiceRecording,
	toastActions,
	useAppDispatch,
	useAppSelector,
	voiceActions
} from '@mezon/store';
import { WINDOW_EVENTS } from '@mezon/transport';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import {
	GUEST_NAME,
	OUTPUT_DEVICE_CHANGE_EVENT,
	clearCappRemoteVideoState,
	createImgproxyUrl,
	ensureMediaPermission,
	generateE2eId,
	getAvatarForPrioritize,
	getMezonNsAudioCaptureOptions,
	getNameForPrioritize,
	getNoiseSuppressionAudioCaptureOptions,
	getPreferredInputDeviceId,
	getPreferredOutputDeviceId,
	isPermissionRefusal,
	parseOutputDeviceChangeEventDetail,
	publishCappRemoteVideoState,
	reportMediaAccessError,
	setPreferredInputDeviceId,
	setPreferredOutputDeviceId,
	useMediaPermissions,
	type CappLiveRemoteVideoEntry
} from '@mezon/utils';
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
	type RefObject
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import {
	LiveCommentInput,
	LiveCommentStack,
	canAcceptLiveCommentSender,
	findMemberInAnyLoadedClan,
	isClanRosterLoaded,
	parseRoomComment,
	resolveLiveCommentSender,
	truncateLiveComment,
	useLiveCommentQueue
} from '../../LiveComments';
import { NotificationTooltip } from '../../NotificationList/NotificationTooltip';
import { AvatarFrameArea, ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import { isStreamPipOpen } from '../../StreamPlayer/streamPip';
import { BreakoutRoomsModal } from '../BreakoutRooms/BreakoutRoomsModal';
import { SfuControlBar } from '../ControlBar/SfuControlBar';
import { useRaisingHand } from '../ControlBar/useRaisingHand';
import { CallInPipNotice, CallPipWindow, CallSettingsModal, capturesFullDisplay, useCallPip } from '../PictureInPicture';
import { RecordingIndicator } from '../Recording/RecordingIndicator';
import { selectRecordingTiles } from '../Recording/callRecorder';
import type { RecordingAudioSource, RecordingSceneTile } from '../Recording/types';
import { useRecordingBroadcast } from '../Recording/useRecordingBroadcast';
import { useSfuCallRecorder } from '../Recording/useSfuCallRecorder';
import type { SfuConnectionState as ConnectionState, SfuRemoteMedia as RemoteMedia, SfuPeer, SfuSignalMessage as SignalMessage } from '../types';
import type { ExternalChatRef } from './ChatMeeting';
import ChatStreamExternal, { ExternalChatUnreadBadge } from './ChatMeeting';
import { SfuFocusLayoutContainer } from './FocusLayout/SfuFocusLayoutContainer';
import { SfuGridLayoutContainer } from './GridLayout/SfuGridLayoutContainer';
import { useSfuGridLayout, useSfuPagination } from './GridLayout/useSfuGridLayout';
import { SfuRoomAudioRenderer } from './Media/SfuRoomAudioRenderer';
import { SfuVideo } from './Media/SfuVideo';
import { isIosWebKit, unlockAudioPlayback } from './Media/audioPlayback';
import { MezonNsAudioPipeline, MezonNsUnsupportedError } from './Media/mezonNs/MezonNsAudioPipeline';
import { ScreenAudioMixer, reportedMute } from './Media/screenAudioMixer';
import { SfuParticipantTile, getParticipantTileFrameClass } from './ParticipantTile/SfuParticipantTile';
import { ScreenShareFocusContext, SfuScreenShareTile } from './ParticipantTile/SfuScreenShareTile';
import { ReactionCallHandler, useSendReaction } from './Reaction';
import { ScreenAnnotationCompositor, ScreenDrawLayer, useScreenDraw, type ScreenDrawSession } from './ScreenAnnotation';
import { SfuVoiceContextMenu } from './VoiceContextMenu';
import { SfuVoiceInteractiveLayer } from './VoiceContextMenu/SfuVoiceInteractiveLayer';
import { VoiceWaitingBanner } from './VoiceWaitingBanner';
import { closeExternalChatNotification, externalChatNotificationTag, notifyExternalChatMessage } from './externalChatNotification';
import { meetTokenNeedsRefresh } from './meetToken';
import {
	canReactivateMid,
	getDepartedMids,
	getMsidOccupantsByMidFromSdp,
	getRemoteParticipants,
	getUnnamedVoiceParticipantIds,
	isCurrentSfuPeer,
	isReceivingRemoteTrack,
	isRemoteScreenSharing,
	mergeClanMemberEntities,
	mergeRemotePeerState,
	type RetiredSource
} from './remoteMediaLifecycle';
import { ScreenKeyframeRecovery } from './screenKeyframeRecovery';
import {
	SCREEN_SHARE_PROFILES,
	SfuScreenShareAdaptation,
	applyScreenShareEncoding,
	extractScreenShareBandwidthKbps,
	getScreenShareConstraints,
	isAdaptiveScreenShareMode,
	mungeVideoSectionBitrate,
	updateScreenShareQuality,
	type ScreenShareAdaptiveTier,
	type ScreenShareMode
} from './screenShareQuality';
import { isSelfMuteShortcut, runSelfMuteShortcut } from './selfMuteShortcut';

import {
	AUDIO_SLOT_RELEASE_DRAIN_MS,
	AudioSlotReleaseQueue,
	HOLD_TO_TALK_RELEASE_TAIL_MS,
	PTT_RELEASE_TAIL_MS,
	PushToTalkAckTracker
} from './pttReleaseTail';
import {
	SFU_VIEWPORT_IGNORED_ERRORS,
	SFU_VIEWPORT_SCROLL_DEBOUNCE_MS,
	SfuCameraViewportController,
	applyCameraSenderEncodingParams,
	collectRemoteCameraPeerIds,
	collectVisibleScrollTileIds,
	countRoomActiveCameras,
	hasRemotePeerInState
} from './sfuCameraViewport';
import { SfuCameraUplinkQuality, SfuMediaHealth, SfuNetworkQuality } from './sfuMediaHealth';
import { SFU_DUPLICATE_SESSION_CLOSE_CODE, SfuMuteSync, sfuCloseAction, sfuReconnectDelay, withSfuTimeout } from './sfuReconnect';
import { SFU_MEDIA_POOL_VERSION, SfuSlotAssignments } from './sfuSlotAssignments';
import { isStillSpeaking, isSwappableTile, pickTileToSwapOut, speakerRecency } from './speakerSpotlight';

const isVoiceVideoPipOpen = () => Boolean(document.pictureInPictureElement) && !isStreamPipOpen();

const ICE_RECOVERY_GRACE_MS = 4000;
const NETWORK_QUALITY_INTERVAL_MS = 5000;
const TRANSPORT_CONNECT_DEADLINE_MS = 15_000;
const MAX_TOKEN_REFRESH_ATTEMPTS = 3;
const MAX_RECONNECT_ATTEMPTS = 4;
const MAX_RECOVERY_MS = 120_000;
const SFU_SERVER_RESTART_CLOSE_CODE = 1001;
const SFU_ALONE_TIMEOUT_CLOSE_CODE = 4011;
const AGENT_HINT_DISMISSED_STORAGE_KEY = 'mezon.voice.agentHintDismissed';

const readAgentHintDismissed = () => {
	try {
		return localStorage.getItem(AGENT_HINT_DISMISSED_STORAGE_KEY) === '1';
	} catch {
		return false;
	}
};
const microphoneDeviceConstraint = (deviceId: string) => ({ deviceId: { exact: deviceId } });
const getNativeMicrophoneCaptureOptions = () => {
	const options = getNoiseSuppressionAudioCaptureOptions(true);
	options.voiceIsolation = false;
	return options;
};
const SFU_PARTICIPANT_ACTION_ERRORS = new Set([
	'invalid_token',
	'token_room_mismatch',
	'target_not_found',
	'invalid_participant_action',
	'unsupported_participant_action',
	'auth_not_configured'
]);
const CHAT_BESIDE_CALL_MIN_WIDTH = 1280;
const SFU_HEADER_ICON_BUTTON_CLASS = '[--sfu-header-icon-fill:var(--mz-icon)] hover:[--sfu-header-icon-fill:var(--text-secondary)] transition-colors';
const SFU_MEDIA_REFUSALS = new Map<string, { media: 'camera' | 'screen'; toast: string }>([
	['camera_capacity_full', { media: 'camera', toast: 'toast.cameraLimitReached' }],
	['camera_update_failed', { media: 'camera', toast: 'toast.cameraUpdateFailed' }],
	['screen_share_capacity_full', { media: 'screen', toast: 'toast.screenShareLimitReached' }],
	['screen_share_update_failed', { media: 'screen', toast: 'toast.screenShareUpdateFailed' }]
]);
const SFU_IGNORED_ERRORS = new Set(['stale_mute_revision', 'invalid_camera_active', ...SFU_VIEWPORT_IGNORED_ERRORS]);

const getRemoteParticipantId = (mid: string) => {
	const numericMid = Number(mid);
	return Number.isFinite(numericMid) && numericMid >= 3 ? `peer-${Math.floor((numericMid - 3) / 3)}` : `mid-${mid}`;
};

const getRemoteMediaKind = (mid: string) => {
	const numericMid = Number(mid);
	if (!Number.isFinite(numericMid) || numericMid < 3) return undefined;
	const slot = (numericMid - 3) % 3;
	return slot === 0 ? 'audio' : slot === 1 ? 'camera' : 'screen';
};

const stabilizeInactiveVideoSections = (offerSdp: string, currentRemoteSdp?: string) => {
	if (!currentRemoteSdp) return offerSdp;

	const splitSections = (sdp: string) => {
		const lines = sdp.split(/\r?\n/).filter(Boolean);
		const sessionLines: string[] = [];
		const mediaSections: string[][] = [];
		for (const line of lines) {
			if (line.startsWith('m=')) mediaSections.push([line]);
			else if (mediaSections.length) mediaSections[mediaSections.length - 1].push(line);
			else sessionLines.push(line);
		}
		return { sessionLines, mediaSections };
	};
	const getMid = (section: string[]) => section.find((line) => line.startsWith('a=mid:'))?.slice('a=mid:'.length);
	const isCodecLine = (line: string) => line.startsWith('a=rtpmap:') || line.startsWith('a=fmtp:') || line.startsWith('a=rtcp-fb:');

	const previous = splitSections(currentRemoteSdp);
	const previousByMid = new Map(previous.mediaSections.map((section) => [getMid(section), section]));
	const next = splitSections(offerSdp);
	let changed = false;

	const stabilizedSections = next.mediaSections.map((section) => {
		if (!section[0]?.startsWith('m=video ') || !section.includes('a=inactive')) return section;
		const mid = getMid(section);
		const previousSection = mid ? previousByMid.get(mid) : undefined;
		if (!previousSection?.[0]?.startsWith('m=video ')) return section;

		const previousCodecLines = previousSection.filter(isCodecLine);
		if (!previousCodecLines.length) return section;

		const stabilized = section.filter((line) => !isCodecLine(line));
		stabilized[0] = previousSection[0];
		const codecInsertIndex = stabilized.findIndex((line) => line === 'a=rtcp-mux');
		stabilized.splice(codecInsertIndex >= 0 ? codecInsertIndex + 1 : stabilized.length, 0, ...previousCodecLines);
		changed = true;
		return stabilized;
	});

	if (!changed) return offerSdp;
	return `${[...next.sessionLines, ...stabilizedSections.flat()].join('\r\n')}\r\n`;
};

type SpeakingInfo = {
	speaking: boolean;
	recentlySpokeUntil: number;
	lastSpokeAt: number;
};

const useParticipantsSpeakingMap = (
	localAudioTrack: MediaStreamTrack | undefined,
	localAudioEnabled: boolean,
	remoteParticipants: RemoteMedia[],
	pipWindow: Window | null,
	peerConnectionRef: RefObject<RTCPeerConnection | null>
) => {
	const [speakingMap, setSpeakingMap] = useState<Map<string, SpeakingInfo>>(() => new Map());
	const lastLoudAtRef = useRef(new Map<string, number>());

	const targetMap = useMemo(() => {
		const map = new Map<string, { track: MediaStreamTrack; enabled: boolean }>();
		if (localAudioTrack && localAudioTrack.readyState === 'live') {
			map.set('local', { track: localAudioTrack, enabled: localAudioEnabled });
		}
		for (const p of remoteParticipants) {
			if (p.audio && p.audio.readyState === 'live') {
				const enabled = p.isMute !== true && !p.audio.muted;
				map.set(p.id, { track: p.audio, enabled });
			}
		}
		return map;
	}, [localAudioTrack, localAudioEnabled, remoteParticipants]);

	const tracksKey = useMemo(() => {
		const parts: string[] = [];
		targetMap.forEach((item, id) => {
			parts.push(`${id}:${item.track.id}:${item.enabled}`);
		});
		return parts.join('|');
	}, [targetMap]);

	useEffect(() => {
		const lastSpeakingMap = new Map<string, boolean>();
		const lastLoudAtMap = lastLoudAtRef.current;
		lastLoudAtMap.forEach((_, id) => {
			if (!targetMap.get(id)?.enabled) lastLoudAtMap.delete(id);
		});

		const applySpeakingStates = (now: number) => {
			let changed = false;
			targetMap.forEach((item, id) => {
				const isSpeaking = item.enabled && isStillSpeaking(lastLoudAtMap.get(id), now);
				const prevSpeaking = lastSpeakingMap.get(id);
				if (prevSpeaking === undefined || prevSpeaking !== isSpeaking) {
					lastSpeakingMap.set(id, isSpeaking);
					changed = true;
				}
			});
			if (!changed) return;

			setSpeakingMap((prev) => {
				const next = new Map(prev);
				prev.forEach((prevEntry, id) => {
					if (!targetMap.has(id) && prevEntry.speaking) {
						next.set(id, { ...prevEntry, speaking: false });
					}
				});
				targetMap.forEach((item, id) => {
					const isSpeaking = item.enabled ? (lastSpeakingMap.get(id) ?? false) : false;
					const prevEntry = next.get(id);
					if (isSpeaking) {
						next.set(id, {
							speaking: true,
							recentlySpokeUntil: now + 2500,
							lastSpokeAt: prevEntry?.speaking ? prevEntry.lastSpokeAt || now : now
						});
					} else {
						next.set(id, {
							speaking: false,
							recentlySpokeUntil: prevEntry?.recentlySpokeUntil || 0,
							lastSpokeAt: prevEntry?.lastSpokeAt || 0
						});
					}
				});
				return next;
			});
		};

		const hasEnabledTrack = [...targetMap.values()].some((item) => item.enabled);
		if (!hasEnabledTrack) {
			setSpeakingMap((prev) => {
				let changed = false;
				const next = new Map(prev);
				prev.forEach((prevEntry, id) => {
					if (prevEntry.speaking) {
						changed = true;
						next.set(id, { ...prevEntry, speaking: false });
					}
				});
				return changed ? next : prev;
			});
			return;
		}

		// Feeding remote WebRTC tracks into an AudioContext on iOS/iPadOS WebKit can silence
		// <audio> element playout; inspect WebRTC stats audioLevel instead.
		if (isIosWebKit()) {
			let disposed = false;
			let inFlight = false;
			const statsPoll = async () => {
				if (disposed || inFlight) return;
				const pc = peerConnectionRef.current;
				if (!pc) return;
				inFlight = true;
				try {
					const report = await withSfuTimeout(pc.getStats(), 2000);
					if (disposed || peerConnectionRef.current !== pc) return;
					const participantByTrackId = new Map<string, string>();
					const participantByMid = new Map<string, string>();
					targetMap.forEach((item, id) => {
						if (id !== 'local' && item.enabled) {
							participantByTrackId.set(item.track.id, id);
						}
					});
					for (const transceiver of pc.getTransceivers()) {
						const mid = transceiver.mid;
						const track = transceiver.receiver?.track;
						if (!mid || !track) continue;
						const participantId = participantByTrackId.get(track.id);
						if (participantId) participantByMid.set(mid, participantId);
					}
					const now = Date.now();
					report.forEach((stat: Record<string, unknown>) => {
						const type = stat.type;
						if (type !== 'media-source' && type !== 'inbound-rtp') return;
						const kind = stat.kind || stat.mediaType;
						if (kind !== 'audio') return;
						const audioLevel = stat.audioLevel;
						if (typeof audioLevel !== 'number' || audioLevel <= 0.02) return;
						if (type === 'media-source') {
							if (targetMap.get('local')?.enabled) {
								lastLoudAtMap.set('local', now);
							}
							return;
						}
						const trackIdentifier = typeof stat.trackIdentifier === 'string' ? stat.trackIdentifier : undefined;
						const mid = typeof stat.mid === 'string' ? stat.mid : undefined;
						const participantId = (trackIdentifier && participantByTrackId.get(trackIdentifier)) || (mid && participantByMid.get(mid));
						if (participantId) {
							lastLoudAtMap.set(participantId, now);
						}
					});
					applySpeakingStates(now);
				} catch {
					// Ignore transient stats errors on closing connections.
				} finally {
					inFlight = false;
				}
			};
			void statsPoll();
			const timer = window.setInterval(() => {
				void statsPoll();
			}, 300);
			return () => {
				disposed = true;
				window.clearInterval(timer);
			};
		}

		// A hidden tab gets no animation frames; the PiP window still does.
		const frameWindow = pipWindow ?? window;
		let frameId = 0;
		let audioContext: AudioContext | null = null;
		try {
			audioContext = new AudioContext();
		} catch {
			return;
		}

		const nodeMap = new Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode }>();

		const ctx = audioContext;
		const resumeEvents = ['touchend', 'click', 'keydown'] as const;
		const resumeAudioContext = () => {
			if (ctx.state !== 'running' && ctx.state !== 'closed') {
				void ctx.resume().catch(() => undefined);
			}
		};
		resumeAudioContext();
		for (const eventName of resumeEvents) {
			window.addEventListener(eventName, resumeAudioContext);
		}
		targetMap.forEach((item, id) => {
			if (!item.enabled) return;
			try {
				const source = ctx.createMediaStreamSource(new MediaStream([item.track]));
				const analyser = ctx.createAnalyser();
				analyser.fftSize = 256;
				source.connect(analyser);
				nodeMap.set(id, { source, analyser });
			} catch {} // eslint-disable-line no-empty
		});

		const timeDomainData = new Uint8Array(256);

		const tick = () => {
			const now = Date.now();

			targetMap.forEach((item, id) => {
				const node = nodeMap.get(id);
				if (item.enabled && node) {
					node.analyser.getByteTimeDomainData(timeDomainData);
					let sumSquares = 0;
					for (let i = 0; i < timeDomainData.length; i++) {
						const normalized = (timeDomainData[i] - 128) / 128;
						sumSquares += normalized * normalized;
					}
					const rms = Math.sqrt(sumSquares / timeDomainData.length);
					if (rms > 0.04) {
						lastLoudAtMap.set(id, now);
					}
				}
			});

			applySpeakingStates(now);

			frameId = frameWindow.requestAnimationFrame(tick);
		};

		tick();

		return () => {
			frameWindow.cancelAnimationFrame(frameId);
			for (const eventName of resumeEvents) {
				window.removeEventListener(eventName, resumeAudioContext);
			}
			nodeMap.forEach((node) => {
				try {
					node.source.disconnect();
					node.analyser.disconnect();
				} catch {} // eslint-disable-line no-empty
			});
			if (audioContext) {
				void audioContext.close().catch(() => undefined);
			}
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pipWindow, tracksKey]);

	return speakingMap;
};

const CAMERA_CODEC = 'VP8';
const CAMERA_SCALABILITY_MODE = 'L1T3';
const SCREEN_CODEC = 'VP9';

const CAMERA_TIERS = [
	{ maxCameras: 2, width: 640, height: 360, frameRate: 24, kbps: 1000, uncapped: true },
	{ maxCameras: 4, width: 480, height: 270, frameRate: 24, kbps: 500, uncapped: false },
	{ maxCameras: 8, width: 320, height: 180, frameRate: 20, kbps: 300, uncapped: false },
	{ maxCameras: Number.POSITIVE_INFINITY, width: 320, height: 180, frameRate: 15, kbps: 200, uncapped: false }
];
const UNCAPPED_CAMERA_FRAMERATE = 30;
const CAMERA_TIER_DOWNGRADE_MS = 1500;
const CAMERA_TIER_UPGRADE_MS = 6000;

const cameraTierAt = (index: number) => CAMERA_TIERS[index] ?? CAMERA_TIERS[0];
const cameraTierIndexFor = (cameras: number, margin = 0) => CAMERA_TIERS.findIndex((tier) => cameras <= tier.maxCameras - margin);

const resolveCameraTier = (cameras: number, currentIndex: number) => {
	const target = cameraTierIndexFor(cameras);
	return target >= currentIndex ? target : Math.min(currentIndex, cameraTierIndexFor(cameras, 1));
};

const cameraRange = (value: number, capped: boolean) => (capped ? { ideal: value, max: value } : { ideal: value });

const getCameraConstraints = (index: number): MediaTrackConstraints => {
	const { width, height, frameRate, uncapped } = cameraTierAt(index);
	return { width: cameraRange(width, !uncapped), height: cameraRange(height, !uncapped), frameRate: cameraRange(frameRate, !uncapped) };
};

// Prefers the given camera but still opens another one if it is gone
export const withPreferredCamera = (constraints: MediaTrackConstraints, deviceId?: string): MediaTrackConstraints =>
	deviceId && deviceId !== 'default' ? { ...constraints, deviceId: { ideal: deviceId } } : constraints;

// Cheap webcams can list a mode they cannot start (e.g. "Timeout starting video source"), so retry once in the camera's own default mode.
// No retry when the permission was refused or the camera is gone: the same deviceId would fail again
export const openCameraStream = async (video: MediaTrackConstraints): Promise<MediaStream> => {
	try {
		return await navigator.mediaDevices.getUserMedia({ audio: false, video });
	} catch (cause) {
		const name = (cause as { name?: string } | null)?.name;
		if (isPermissionRefusal(cause) || name === 'OverconstrainedError' || name === 'NotFoundError') throw cause;
		return navigator.mediaDevices.getUserMedia({ audio: false, video: video.deviceId ? { deviceId: video.deviceId } : true });
	}
};

const SCREEN_MIN_BITRATE_KBPS = 200;
const SCREEN_START_BITRATE_KBPS = 800;
const SCREEN_MAX_BITRATE_KBPS = 5000;

type ScreenCaptureController = {
	setFocusBehavior: (behavior: 'focus-capturing-application' | 'focus-captured-surface' | 'no-focus-change') => void;
};

const forceVideoCodec = (transceiver: RTCRtpTransceiver, codecName: string) => {
	if (!transceiver || typeof transceiver.setCodecPreferences !== 'function') return false;
	const capabilities = RTCRtpSender.getCapabilities?.('video');
	if (!capabilities?.codecs) return false;

	const wanted = (codecName || 'VP8').toLowerCase();
	const preferred = capabilities.codecs.filter((c) => c.mimeType.toLowerCase() === `video/${wanted}`);
	const preferredPayloadTypes = new Set(
		preferred.map((c) => (c as { preferredPayloadType?: number }).preferredPayloadType).filter((pt): pt is number => Number.isInteger(pt))
	);
	const havePreferredPayloadTypes = preferredPayloadTypes.size > 0;
	const rtx = capabilities.codecs.filter((c) => {
		if (c.mimeType.toLowerCase() !== 'video/rtx') return false;
		if (!havePreferredPayloadTypes) return true;
		const match = /(?:^|;)\s*apt=(\d+)/i.exec(c.sdpFmtpLine || '');
		return match && preferredPayloadTypes.has(Number(match[1]));
	});

	if (preferred.length > 0) {
		try {
			transceiver.setCodecPreferences([...preferred, ...rtx]);
			return true;
		} catch (e) {
			console.warn(`setCodecPreferences for ${wanted} failed:`, e);
		}
	}
	return false;
};

const mungeVideoBitrates = (sdp: string | undefined, cameraTierIndex: number) => {
	if (!sdp) return sdp;
	const { kbps } = cameraTierAt(cameraTierIndex);
	return sdp
		.split(/(?=^m=)/gm)
		.map((section) => {
			const mid = section.match(/^a=mid:(\S+)/m)?.[1];
			if (mid === '1') {
				return mungeVideoSectionBitrate(section, kbps / 4, kbps / 2, kbps, [CAMERA_CODEC]);
			}
			if (mid === '2') {
				return mungeVideoSectionBitrate(section, SCREEN_MIN_BITRATE_KBPS, SCREEN_START_BITRATE_KBPS, SCREEN_MAX_BITRATE_KBPS, [
					SCREEN_CODEC,
					CAMERA_CODEC
				]);
			}
			return section;
		})
		.join('');
};

const applyVideoEncodingParams = async (pc: RTCPeerConnection, cameraTierIndex: number, demandActive = true) => {
	const uplink =
		pc.getTransceivers().find((t) => t.mid === '1') ||
		pc.getTransceivers().find((t) => t.mid !== '2' && t.sender && t.sender.track && t.sender.track.kind === 'video');
	if (!uplink?.sender || !uplink.sender.track || pc.signalingState !== 'stable') return;

	try {
		const tier = cameraTierAt(cameraTierIndex);
		const result = await applyCameraSenderEncodingParams(uplink.sender, {
			active: demandActive,
			maxBitrate: tier.kbps * 1000,
			maxFramerate: tier.uncapped ? UNCAPPED_CAMERA_FRAMERATE : tier.frameRate,
			scalabilityMode: CAMERA_SCALABILITY_MODE
		});
		if (result === 'ignored') {
			console.warn('Camera scalabilityMode ignored by browser; continuing without temporal layers:', CAMERA_SCALABILITY_MODE);
		}
	} catch (e) {
		console.warn('applyVideoEncodingParams failed:', e);
	}
};

export interface MezonSfuVoiceRoomProps {
	token: string;
	joinRole: 'speaker' | 'audience';
	roomId: string;
	meetingId?: string;
	serverUrl: string;
	channelLabel: string;
	isChatOpen: boolean;
	isFullScreen: boolean;
	isExternalCalling?: boolean;
	isCallInView?: boolean;
	onRefreshToken?: () => Promise<string | undefined>;
	onSfuFailover?: (failedServerUrl: string) => Promise<{ token?: string; url?: string } | undefined>;
	onLeaveRoom: () => void;
	onReconnectRequired?: (networkLost: boolean) => void;
	onFullScreen: () => void;
	onToggleChat: () => void;
	username?: string;
	isPrivateVoice?: boolean;
	customVideoTrack?: MediaStreamTrack | null;
	cameraManagedExternally?: boolean;
	// Camera picked before joining; used whenever the room opens the camera itself
	preferredCameraId?: string;
	// The caller owns the camera behind customVideoTrack, so camera picks go to it while that track is in use
	onSelectCamera?: (deviceId: string) => void;
	headerActions?: ReactNode;
}

type SfuOffer = { sdp: string; offer_generation: number };
const NO_CLAN_MEMBERS: ReturnType<typeof selectClanMemberPointEntities> = {};
const AGENT_AVATAR =
	'https://imgproxy.komu.vn/K0YUZRIosDOcz5lY6qrgC6UIXmQgWzLjZv7VJ1RAA8c/rs:fit:100:100:1/mb:2097152/plain/https://cdn.mezon.vn/0/0/1779484387973271600/1737423959329_undefined173740153013517374015248704886401586613166392.png@webp';
const AGENT_DISPLAY_NAME = 'KOMU Agent';
export function MezonSfuVoiceRoom({
	token,
	joinRole,
	roomId,
	meetingId,
	serverUrl,
	channelLabel,
	isChatOpen,
	isFullScreen,
	isExternalCalling,
	isCallInView = true,
	onRefreshToken,
	onSfuFailover,
	onLeaveRoom,
	onReconnectRequired,
	onFullScreen,
	onToggleChat,
	username,
	isPrivateVoice,
	customVideoTrack,
	cameraManagedExternally = false,
	preferredCameraId,
	onSelectCamera,
	headerActions
}: MezonSfuVoiceRoomProps) {
	const { t } = useTranslation('channelVoice');
	const dispatch = useAppDispatch();
	const { userProfile, userId } = useAuth();
	const currentUserId = userId || '';
	const voiceInfo = useSelector(selectVoiceInfo);
	const activeClanId = voiceInfo?.clanId || '';
	const voiceClan = useAppSelector((state) => (activeClanId ? selectClanMemberByClanId(state, activeClanId) : undefined));
	const currentClanMembers = useSelector(selectClanMemberPointEntities);
	// External meeting people are not members of the clan open in the app: names and avatars come from the call itself
	const clanMembers = useMemo(
		() =>
			isExternalCalling
				? NO_CLAN_MEMBERS
				: activeClanId
					? mergeClanMemberEntities(voiceClan?.entities?.entities, voiceClan?.profileCache)
					: currentClanMembers,
		[activeClanId, currentClanMembers, isExternalCalling, voiceClan?.entities?.entities, voiceClan?.profileCache]
	);
	const microphoneEnabled = useSelector(selectShowMicrophone);
	const cameraEnabled = useSelector(selectShowCamera);
	const screenSharing = useSelector(selectShowScreen);
	const voiceRecording = useSelector(selectVoiceRecording);
	const isLocalRecording = voiceRecording.status === 'starting' || voiceRecording.status === 'recording' || voiceRecording.status === 'paused';
	const noiseSuppressionEnabled = useSelector(selectNoiseSuppressionEnabled);
	const noiseSuppressionEnabledRef = useRef(noiseSuppressionEnabled);
	const { hasMicrophoneAccess, hasCameraAccess, microphonePermissionState, cameraPermissionState } = useMediaPermissions();

	const handleRequestCameraPermission = useCallback(async () => {
		const enableCamera = () => dispatch(voiceActions.setShowCamera(true));
		if (await ensureMediaPermission('camera', enableCamera)) enableCamera();
	}, [dispatch]);
	const wsRef = useRef<WebSocket | null>(null);
	const pcRef = useRef<RTCPeerConnection | null>(null);
	const localStreamRef = useRef<MediaStream | null>(null);
	const localMediaPreparedRef = useRef(false);
	const [localMediaPrepared, setLocalMediaPrepared] = useState(false);
	const mezonNsPipelineRef = useRef<MezonNsAudioPipeline | null>(null);
	const mezonNsGenerationRef = useRef(0);
	const microphoneCaptureModeRef = useRef(new WeakMap<MediaStreamTrack, 'native' | 'mezon-ns'>());
	const preferredMicrophoneIdRef = useRef(getPreferredInputDeviceId());
	const [mezonNsUnavailable, setMezonNsUnavailable] = useState(false);
	const mezonNsUnavailableRef = useRef(mezonNsUnavailable);
	mezonNsUnavailableRef.current = mezonNsUnavailable;
	const getMicrophoneCaptureOptions = useCallback(() => {
		const processing =
			noiseSuppressionEnabledRef.current && !mezonNsUnavailableRef.current
				? getMezonNsAudioCaptureOptions()
				: getNativeMicrophoneCaptureOptions();
		return { ...processing, ...microphoneDeviceConstraint(preferredMicrophoneIdRef.current) };
	}, []);
	const openPreferredMicrophone = useCallback(async (audio: MediaTrackConstraints, video: MediaTrackConstraints | boolean) => {
		try {
			return await navigator.mediaDevices.getUserMedia({ audio, video });
		} catch (cause) {
			if ((cause as { name?: string } | null)?.name !== 'OverconstrainedError') throw cause;
			const preferred = preferredMicrophoneIdRef.current;
			const microphoneIds = (await navigator.mediaDevices.enumerateDevices())
				.filter((device) => device.kind === 'audioinput')
				.map((device) => device.deviceId);
			if (microphoneIds.includes(preferred)) throw cause;
			const systemDefault = preferred !== 'default' && microphoneIds.includes('default') ? { exact: 'default' } : undefined;
			return navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: systemDefault }, video });
		}
	}, []);
	const getOutgoingAudioTrack = useCallback((inputTrack: MediaStreamTrack | null | undefined) => {
		if (!inputTrack) return null;
		const pipeline = mezonNsPipelineRef.current;
		if (noiseSuppressionEnabledRef.current && pipeline?.inputTrack === inputTrack && pipeline.isDenoisingReady) return pipeline.track;
		return microphoneCaptureModeRef.current.get(inputTrack) === 'native' ? inputTrack : null;
	}, []);
	const setAudioTrackEnabled = useCallback((inputTrack: MediaStreamTrack, enabled: boolean) => {
		inputTrack.enabled = enabled;
		const pipeline = mezonNsPipelineRef.current;
		if (pipeline?.inputTrack === inputTrack) pipeline.setOutputEnabled(enabled);
	}, []);
	const screenStreamRef = useRef<MediaStream | null>(null);
	const screenAudioMixerRef = useRef<ScreenAudioMixer | null>(null);
	const routeOutgoingAudio = useCallback((micOutgoing: MediaStreamTrack | null) => {
		const mixer = screenAudioMixerRef.current;
		if (!mixer) return micOutgoing;
		mixer.setMicrophone(micOutgoing);
		return mixer.track;
	}, []);
	const screenAnnotationRef = useRef<ScreenAnnotationCompositor | null>(null);
	const getScreenSendTrack = useCallback(() => {
		const track = screenStreamRef.current?.getVideoTracks()[0] ?? null;
		const annotatedTrack = screenAnnotationRef.current?.track;
		return track && annotatedTrack?.readyState === 'live' ? annotatedTrack : track;
	}, []);
	const stopScreenAnnotationCompositor = useCallback(() => {
		screenAnnotationRef.current?.stop();
		screenAnnotationRef.current = null;
	}, []);
	const screenShareModeRef = useRef<ScreenShareMode>('text');
	const changingScreenShareModeRef = useRef(false);
	const screenAdaptationRef = useRef(new SfuScreenShareAdaptation());
	const screenAdaptGenRef = useRef(0);
	const screenProfileUpdatingRef = useRef(false);
	const screenEncodingNeedsResyncRef = useRef(false);
	const resetScreenAdaptation = useCallback((options?: { preserveResync?: boolean }) => {
		const shouldResync =
			Boolean(options?.preserveResync) &&
			Boolean(screenStreamRef.current) &&
			(screenAdaptationRef.current.tier !== 'high' || screenProfileUpdatingRef.current || screenEncodingNeedsResyncRef.current);
		screenAdaptGenRef.current += 1;
		screenProfileUpdatingRef.current = false;
		screenAdaptationRef.current.reset();
		screenEncodingNeedsResyncRef.current = shouldResync;
	}, []);
	const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
	const cameraQualityTierRef = useRef(0);
	const cameraCountTierRef = useRef(0);
	const localTracksAddedRef = useRef(false);
	const negotiatingRef = useRef(false);
	const joinedRef = useRef(false);
	const pushToTalkRequestedRef = useRef(false);
	const pendingOfferRef = useRef<SfuOffer | null>(null);
	const lastOfferGenerationRef = useRef(-1);
	const retiredMidsRef = useRef(new Map<string, RetiredSource>());
	const userIdsByMidRef = useRef(new Map<string, string>());
	const peerIdsByMidRef = useRef(new Map<string, string>());
	const rolesByMidRef = useRef(new Map<string, 'speaker' | 'audience'>());
	const [selfPeerId, setSelfPeerId] = useState<string>();
	const selfPeerIdRef = useRef<string>();
	const peerStateByIdRef = useRef(new Map<string, SfuPeer>());
	const slotAssignmentsRef = useRef(new SfuSlotAssignments());
	const currentSfuRoleRef = useRef(joinRole);
	const microphonePermissionRevokedRef = useRef(false);
	const desiredMediaRef = useRef({ microphoneEnabled, cameraEnabled });
	const onLeaveRoomRef = useRef(onLeaveRoom);
	const onReconnectRequiredRef = useRef(onReconnectRequired);
	onReconnectRequiredRef.current = onReconnectRequired;
	const requestManualRejoinRef = useRef<() => void>(() => undefined);
	const handleAudioPlaybackFailure = useCallback((track: MediaStreamTrack) => {
		const pc = pcRef.current;
		if (pc?.getReceivers().some((receiver) => receiver.track === track)) requestManualRejoinRef.current();
	}, []);
	const blockedAudioTracksRef = useRef(new Set<string>());
	const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
	const handleAudioPlaybackBlockedChange = useCallback((track: MediaStreamTrack, blocked: boolean) => {
		if (blocked) blockedAudioTracksRef.current.add(track.id);
		else blockedAudioTracksRef.current.delete(track.id);
		setAudioPlaybackBlocked(blockedAudioTracksRef.current.size > 0);
	}, []);
	const onRefreshTokenRef = useRef(onRefreshToken);
	const onSfuFailoverRef = useRef(onSfuFailover);
	onSfuFailoverRef.current = onSfuFailover;
	const tRef = useRef(t);
	const muteSyncRef = useRef(new SfuMuteSync());
	const connectionEpochRef = useRef(0);
	const restartSessionRef = useRef<() => void>(() => undefined);
	const stopScreenShareRef = useRef<() => Promise<void>>(() => Promise.resolve());
	const sendVisibilityRef = useRef<() => void>(() => undefined);
	const pendingForcedMuteRef = useRef<number>();
	const refreshingTokenRef = useRef(false);
	const cameraDemandActiveRef = useRef(true);
	const prevCameraEnabledRef = useRef(cameraEnabled);
	const viewportControllerRef = useRef(new SfuCameraViewportController());
	const pipVisibleCameraPeerIdsRef = useRef<string[] | undefined>(undefined);
	const [isSessionAdmitted, setIsSessionAdmitted] = useState(false);
	const [isDocumentHidden, setIsDocumentHidden] = useState(() => typeof document !== 'undefined' && document.visibilityState === 'hidden');

	useEffect(() => {
		if (typeof document === 'undefined') return;
		const handleVisibilityChange = () => setIsDocumentHidden(document.visibilityState === 'hidden');
		document.addEventListener('visibilitychange', handleVisibilityChange);
		return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
	}, []);

	const syncCameraViewport = useCallback(() => {
		const ws = wsRef.current;
		if (!joinedRef.current || !ws || ws.readyState !== WebSocket.OPEN) return;
		const msg = viewportControllerRef.current.nextSyncMessage({
			admitted: joinedRef.current,
			peersById: peerStateByIdRef.current,
			selfPeerId: selfPeerIdRef.current
		});
		if (!msg) return;
		try {
			ws.send(JSON.stringify(msg));
			viewportControllerRef.current.markSent(msg.camera_peers);
		} catch {
			restartSessionRef.current();
		}
	}, []);

	const sendMute = useCallback((muted: boolean) => {
		const ws = wsRef.current;
		if (!joinedRef.current || ws?.readyState !== WebSocket.OPEN) return;
		if (pendingForcedMuteRef.current !== undefined) window.clearTimeout(pendingForcedMuteRef.current);
		pendingForcedMuteRef.current = undefined;
		try {
			ws.send(JSON.stringify({ type: 'mute', is_mute: muted }));
			muteSyncRef.current.sent(muted, Date.now());
		} catch {
			restartSessionRef.current();
		}
	}, []);

	const isScreenAudioActive = useCallback(() => joinRole === 'speaker' && screenAudioMixerRef.current !== null, [joinRole]);

	const releaseScreenAudio = useCallback(() => {
		const mixer = screenAudioMixerRef.current;
		if (!mixer) return false;
		screenAudioMixerRef.current = null;
		mixer.stop();
		const localAudio = localStreamRef.current?.getAudioTracks()[0];
		const audioSender = pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
		void audioSender?.replaceTrack(desiredMediaRef.current.microphoneEnabled ? getOutgoingAudioTrack(localAudio) : null).catch(() => undefined);
		sendMute(reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive()));
		return true;
	}, [getOutgoingAudioTrack, isScreenAudioActive, sendMute]);

	useEffect(() => {
		onRefreshTokenRef.current = onRefreshToken;
	}, [onRefreshToken]);
	const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
	const [weakNetwork, setWeakNetwork] = useState(false);
	const [cameraUplinkLimited, setCameraUplinkLimited] = useState(false);
	const weakNetworkRef = useRef(weakNetwork);
	weakNetworkRef.current = weakNetwork;
	const [error, setError] = useState<string>();
	const [localPreview, setLocalPreview] = useState<MediaStream>();
	const [localAudioTrack, setLocalAudioTrack] = useState<MediaStreamTrack>();
	const [remoteMedia, setRemoteMedia] = useState<Map<string, RemoteMedia>>(() => new Map());
	const remoteMediaRef = useRef(remoteMedia);
	remoteMediaRef.current = remoteMedia;
	const [screenKeyframeRecovery] = useState(
		() =>
			new ScreenKeyframeRecovery({
				canSend: () =>
					joinedRef.current &&
					!negotiatingRef.current &&
					wsRef.current?.readyState === WebSocket.OPEN &&
					pcRef.current?.connectionState === 'connected' &&
					pcRef.current.signalingState === 'stable',
				isCurrent: (publisherId, track) =>
					String(publisherId) !== selfPeerIdRef.current &&
					[...remoteMediaRef.current.values()].some(
						(participant) =>
							participant.peerId === String(publisherId) && participant.screen === track && isRemoteScreenSharing(participant)
					),
				send: (publisherId) => {
					const ws = wsRef.current;
					if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('SFU signaling is not connected');
					ws.send(JSON.stringify({ type: 'request_keyframe', kind: 'screen', publisher_id: publisherId }));
				}
			})
	);
	useEffect(() => screenKeyframeRecovery.wake(), [remoteMedia, screenKeyframeRecovery]);
	const [roomParticipantCount, setRoomParticipantCount] = useState(1);
	const [screenShareMode, setScreenShareMode] = useState<ScreenShareMode>('text');
	const [changingScreenShareMode, setChangingScreenShareMode] = useState(false);
	const [pushToTalkActive, setPushToTalkActive] = useState(false);
	const [pushToTalkHintDismissed, setPushToTalkHintDismissed] = useState(false);
	useEffect(() => {
		setPushToTalkHintDismissed(false);
	}, [roomId, joinRole]);
	const [agentHintDismissed, setAgentHintDismissed] = useState(readAgentHintDismissed);
	const dismissAgentHint = useCallback(() => {
		setAgentHintDismissed(true);
		try {
			localStorage.setItem(AGENT_HINT_DISMISSED_STORAGE_KEY, '1');
		} catch {
			return;
		}
	}, []);
	const holdToTalkRef = useRef(false);
	const pushToTalkActiveRef = useRef(false);
	pushToTalkActiveRef.current = pushToTalkActive;
	const pushToTalkDrainingRef = useRef(false);
	const pushToTalkReleaseTimerRef = useRef<number | undefined>(undefined);
	const holdToTalkReleaseTimerRef = useRef<number | undefined>(undefined);
	const audioSlotReleaseQueueRef = useRef(new AudioSlotReleaseQueue());
	const pttAckTrackerRef = useRef(new PushToTalkAckTracker());
	const sendPushToTalk = useCallback((ws: WebSocket, active: boolean) => {
		pttAckTrackerRef.current.recordSent(active);
		ws.send(JSON.stringify({ type: 'push_to_talk', active }));
	}, []);
	const clearPushToTalkReleaseTimer = useCallback(() => {
		if (pushToTalkReleaseTimerRef.current !== undefined) {
			window.clearTimeout(pushToTalkReleaseTimerRef.current);
			pushToTalkReleaseTimerRef.current = undefined;
		}
		pushToTalkDrainingRef.current = false;
	}, []);
	const clearHoldToTalkReleaseTimer = useCallback(() => {
		if (holdToTalkReleaseTimerRef.current !== undefined) {
			window.clearTimeout(holdToTalkReleaseTimerRef.current);
			holdToTalkReleaseTimerRef.current = undefined;
		}
	}, []);
	const finalizePushToTalkRelease = useCallback(
		async (epoch: number) => {
			clearPushToTalkReleaseTimer();
			if (connectionEpochRef.current !== epoch || pushToTalkRequestedRef.current) return;
			const audioTrack = localStreamRef.current?.getAudioTracks()[0];
			if (audioTrack) setAudioTrackEnabled(audioTrack, false);
			pushToTalkActiveRef.current = false;
			setPushToTalkActive(false);
			if (wsRef.current?.readyState === WebSocket.OPEN) {
				sendPushToTalk(wsRef.current, false);
				sendMute(reportedMute(true, isScreenAudioActive()));
			}
			const audioTransceiver = pcRef.current?.getTransceivers().find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
			if (audioTransceiver?.sender.track) {
				await audioTransceiver.sender.replaceTrack(null).catch(() => undefined);
			}
		},
		[clearPushToTalkReleaseTimer, isScreenAudioActive, sendMute, sendPushToTalk, setAudioTrackEnabled]
	);
	const microphoneEnabledRef = useRef(microphoneEnabled);
	microphoneEnabledRef.current = microphoneEnabled;
	const microphonePermissionStateRef = useRef(microphonePermissionState);
	microphonePermissionStateRef.current = microphonePermissionState;
	const cameraPermissionStateRef = useRef(cameraPermissionState);
	cameraPermissionStateRef.current = cameraPermissionState;
	const mutedParticipantIds = useMemo(() => new Set<string>(), []);
	const [isGridView, setIsGridView] = useState(true);
	const [pinnedTrackId, setPinnedTrackId] = useState<string>();
	const [autoFocusedTrackId, setAutoFocusedTrackId] = useState<string>();
	const [showFocusThumbnails, setShowFocusThumbnails] = useState(true);
	const [showEmojiPanel, setShowEmojiPanel] = useState(false);
	const [showSoundPanel, setShowSoundPanel] = useState(false);
	const [showBreakoutModal, setShowBreakoutModal] = useState(false);
	const [showCommentInput, setShowCommentInput] = useState(false);
	const {
		comments: liveComments,
		hidden: commentsHidden,
		hasUnseen: hasUnseenComments,
		add: addLiveComment,
		hide: hideLiveComments,
		show: showLiveComments,
		reset: resetLiveComments
	} = useLiveCommentQueue();
	useEffect(() => {
		resetLiveComments();
		setShowCommentInput(false);
	}, [roomId, resetLiveComments]);
	const channelVoiceMembers = useSelector((state) => selectVoiceChannelMembersByChannelId(state, roomId, activeClanId));
	const [isPopoutOpen, setIsPopoutOpen] = useState(false);
	const [popoutTrackId, setPopoutTrackId] = useState<string>();
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const [selectedMicrophone, setSelectedMicrophone] = useState(preferredMicrophoneIdRef.current);
	const [selectedSpeaker, setSelectedSpeaker] = useState(getPreferredOutputDeviceId);
	const [selectedCamera, setSelectedCamera] = useState('default');
	// A ref so changing it never restarts the connection effect that opens the camera on join
	const preferredCameraIdRef = useRef(preferredCameraId);
	// Refs so toggling virtual backgrounds never restarts the connection effect
	const cameraManagedExternallyRef = useRef(cameraManagedExternally);
	cameraManagedExternallyRef.current = cameraManagedExternally;
	const customVideoTrackRef = useRef(customVideoTrack);
	customVideoTrackRef.current = customVideoTrack;
	useEffect(() => {
		if (preferredCameraId) {
			preferredCameraIdRef.current = preferredCameraId;
		}
	}, [preferredCameraId]);
	useEffect(() => {
		const handleOutputDeviceChange = (e: Event) => {
			const nextId = parseOutputDeviceChangeEventDetail((e as CustomEvent).detail);
			setSelectedSpeaker((prev) => (prev !== nextId ? nextId : prev));
		};
		window.addEventListener(OUTPUT_DEVICE_CHANGE_EVENT, handleOutputDeviceChange);
		window.addEventListener(WINDOW_EVENTS.storage, handleOutputDeviceChange);
		return () => {
			window.removeEventListener(OUTPUT_DEVICE_CHANGE_EVENT, handleOutputDeviceChange);
			window.removeEventListener(WINDOW_EVENTS.storage, handleOutputDeviceChange);
		};
	}, []);
	const syncSelectedMicrophone = useCallback((track: MediaStreamTrack) => {
		setSelectedMicrophone(track.getSettings().deviceId || preferredMicrophoneIdRef.current);
	}, []);
	const lastShownErrorRef = useRef<string>();
	const lastGridWheelTimeRef = useRef<number>(0);
	const gridElRef = useRef<HTMLElement>(null);
	const gridTileOrderRef = useRef<string[]>([]);
	const focusTileOrderRef = useRef<string[]>([]);
	const focusThumbnailsRef = useRef<HTMLDivElement>(null);
	const focusVideoContainerRef = useRef<HTMLDivElement>(null);
	const [, renderFocusTileOrder] = useState(0);
	onLeaveRoomRef.current = onLeaveRoom;
	tRef.current = t;
	noiseSuppressionEnabledRef.current = noiseSuppressionEnabled;

	const localScreenTrack = screenSharing ? screenStreamRef.current?.getVideoTracks()[0] : undefined;
	const sharesFullDisplay = capturesFullDisplay(localScreenTrack);
	const callPip = useCallPip({
		connected: connectionState === 'connected',
		failed: connectionState === 'failed',
		sharing: screenSharing,
		sharesFullDisplay,
		callInView: isCallInView
	});
	const { open: openCallPip, close: closeCallPip } = callPip;
	const callPipOpenRef = useRef(false);
	callPipOpenRef.current = callPip.pipWindow !== null;
	useEffect(() => sendVisibilityRef.current(), [callPip.pipWindow]);
	const isLocalRecordingRef = useRef(isLocalRecording);
	isLocalRecordingRef.current = isLocalRecording;
	useEffect(() => sendVisibilityRef.current(), [isLocalRecording]);
	const raisingHand = useRaisingHand();
	const [showCallSettings, setShowCallSettings] = useState(false);
	const closeCallSettings = useCallback(() => setShowCallSettings(false), []);

	const toggleCallPip = useCallback(() => {
		if (callPipOpenRef.current) {
			closeCallPip();
			return;
		}
		openCallPip('user').catch((cause) => {
			console.error('PiP error:', cause);
			dispatch(toastActions.addToast({ message: 'Unable to open picture-in-picture.', type: 'error', autoClose: 3000 }));
		});
	}, [closeCallPip, dispatch, openCallPip]);

	useEffect(() => {
		if (callPip.pipWindow && isFullScreen) onFullScreen();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [callPip.pipWindow]);

	const closePopout = useCallback(async () => {
		if (isVoiceVideoPipOpen()) await document.exitPictureInPicture();
		setIsPopoutOpen(false);
		setPopoutTrackId(undefined);
	}, []);

	const togglePopout = useCallback(
		async (trackId?: string) => {
			try {
				if (isVoiceVideoPipOpen()) {
					await closePopout();
					return;
				}

				let selectedTrackId = trackId;
				let video = focusVideoContainerRef.current?.querySelector('video');
				if (!focusVideoContainerRef.current) {
					const tiles = Array.from(gridElRef.current?.querySelectorAll<HTMLButtonElement>('[data-has-video="true"]') || []);
					const tileWithVideo =
						tiles.find((tile) => tile.dataset.tileId === trackId && tile.querySelector('video')) ||
						tiles.find((tile) => tile.dataset.tileId?.endsWith('-screen') && tile.querySelector('video')) ||
						tiles.find((tile) => tile.querySelector('video'));
					video = tileWithVideo?.querySelector('video');
					selectedTrackId = tileWithVideo?.dataset.tileId;
				}
				if (!video) {
					dispatch(toastActions.addToast({ message: 'Please select a video track to popout!', type: 'warning', autoClose: 3000 }));
					return;
				}

				await video.requestPictureInPicture();
				video.addEventListener(
					'leavepictureinpicture',
					() => {
						setIsPopoutOpen(false);
						setPopoutTrackId(undefined);
					},
					{ once: true }
				);
				setIsPopoutOpen(true);
				setPopoutTrackId(selectedTrackId);
			} catch (popoutError) {
				console.error('PiP error:', popoutError);
				dispatch(toastActions.addToast({ message: 'Unable to open picture-in-picture.', type: 'error', autoClose: 3000 }));
			}
		},
		[closePopout, dispatch]
	);

	useEffect(
		() => () => {
			if (isVoiceVideoPipOpen()) void document.exitPictureInPicture();
		},
		[]
	);

	useEffect(() => {
		if (hasMicrophoneAccess === false && microphoneEnabled) {
			dispatch(voiceActions.setShowMicrophone(false));
		}
		if (hasCameraAccess === false && cameraEnabled) {
			dispatch(voiceActions.setShowCamera(false));
		}
	}, [cameraEnabled, dispatch, hasCameraAccess, hasMicrophoneAccess, microphoneEnabled]);

	useEffect(() => {
		if (!error || lastShownErrorRef.current === error) return;
		lastShownErrorRef.current = error;
		dispatch(toastActions.addToast({ message: error, type: 'error', autoClose: 3000 }));
	}, [dispatch, error]);

	useEffect(() => {
		if (connectionState !== 'connected') {
			setWeakNetwork(false);
			setCameraUplinkLimited(false);
			resetScreenAdaptation({ preserveResync: true });
			return;
		}
		let cancelled = false;
		const quality = new SfuNetworkQuality();
		const uplinkQuality = new SfuNetworkQuality('uplink');
		const cameraUplink = new SfuCameraUplinkQuality();
		const syncScreenEncoding = (pc: RTCPeerConnection, nextTier: ScreenShareAdaptiveTier, forceApply: boolean) => {
			if (!screenStreamRef.current || changingScreenShareModeRef.current || screenProfileUpdatingRef.current) return;
			if (!forceApply && nextTier === screenAdaptationRef.current.tier) return;
			const sender = pc.getTransceivers().find((item) => item.mid === '2')?.sender ?? null;
			const expectedTrack = sender?.track ?? null;
			if (!sender || !expectedTrack) return;
			const adaptGen = screenAdaptGenRef.current;
			const mode = screenShareModeRef.current;
			screenProfileUpdatingRef.current = true;
			void applyScreenShareEncoding(sender, mode, nextTier)
				.then(() => {
					if (
						!cancelled &&
						pcRef.current === pc &&
						screenStreamRef.current &&
						screenAdaptGenRef.current === adaptGen &&
						sender.track === expectedTrack &&
						screenShareModeRef.current === mode
					) {
						if (nextTier !== screenAdaptationRef.current.tier) {
							screenAdaptationRef.current.commit(nextTier, performance.now());
						}
						screenEncodingNeedsResyncRef.current = false;
					}
				})
				.catch((e) => {
					console.warn('adaptive screen encoding update failed:', e);
				})
				.finally(() => {
					screenProfileUpdatingRef.current = false;
				});
		};
		if (screenEncodingNeedsResyncRef.current && pcRef.current) {
			syncScreenEncoding(pcRef.current, screenAdaptationRef.current.tier, true);
		}
		const timer = window.setInterval(() => {
			const pc = pcRef.current;
			if (!pc) return;
			void withSfuTimeout(pc.getStats(), 2000)
				.then((report) => {
					if (cancelled || pcRef.current !== pc) return;
					setWeakNetwork(quality.isWeak(report));
					const uplinkLossy = uplinkQuality.isWeak(report);
					const encoderLimited = cameraUplink.isLimited(report, cameraTierAt(cameraQualityTierRef.current).kbps * 1000);
					setCameraUplinkLimited(uplinkLossy || encoderLimited);
					if (screenStreamRef.current && !changingScreenShareModeRef.current && !screenProfileUpdatingRef.current) {
						if (isAdaptiveScreenShareMode(screenShareModeRef.current)) {
							const effectiveKbps = extractScreenShareBandwidthKbps(report, {
								subtractOtherVideo: desiredMediaRef.current.cameraEnabled
							});
							const nextTier = screenAdaptationRef.current.nextTier(effectiveKbps, performance.now());
							syncScreenEncoding(pc, nextTier, screenEncodingNeedsResyncRef.current);
						} else if (screenEncodingNeedsResyncRef.current) {
							syncScreenEncoding(pc, 'high', true);
						}
					}
				})
				.catch(() => undefined);
		}, NETWORK_QUALITY_INTERVAL_MS);
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [connectionState, resetScreenAdaptation]);

	const findUplinkVideoSender = useCallback((mid = '1') => {
		const pc = pcRef.current;
		if (!pc) return null;
		const transceiver =
			pc.getTransceivers().find((item) => item.mid === mid) ||
			(mid === '1'
				? pc.getTransceivers().find((item) => item.sender.track?.kind === 'video') ||
					pc
						.getTransceivers()
						.find(
							(item) =>
								item.receiver.track.kind === 'video' &&
								(item.direction === 'sendonly' || item.direction === 'sendrecv' || item.direction === 'inactive')
						)
				: undefined);
		return transceiver?.sender || null;
	}, []);

	const applyScreenEncodingParams = useCallback(async (sender: RTCRtpSender) => {
		if (!sender || typeof sender.getParameters !== 'function') return;
		try {
			await applyScreenShareEncoding(sender, screenShareModeRef.current, screenAdaptationRef.current.tier);
			screenEncodingNeedsResyncRef.current = false;
		} catch (e) {
			console.warn('applyScreenEncodingParams failed:', e);
		}
	}, []);

	const changeScreenShareMode = useCallback(
		async (mode: ScreenShareMode) => {
			if (changingScreenShareModeRef.current || mode === screenShareModeRef.current) return;
			changingScreenShareModeRef.current = true;
			setChangingScreenShareMode(true);
			try {
				const track = screenStreamRef.current?.getVideoTracks()[0];
				if (track?.readyState === 'live') {
					const sender = findUplinkVideoSender('2');
					if (!sender) throw new Error('Screen sender is not negotiated');
					screenAdaptGenRef.current += 1;
					const targetTier = isAdaptiveScreenShareMode(mode) ? screenAdaptationRef.current.tier : 'high';
					await updateScreenShareQuality(track, sender, mode, targetTier);
					screenEncodingNeedsResyncRef.current = false;
					if (!isAdaptiveScreenShareMode(mode)) {
						resetScreenAdaptation();
					}
					await screenAnnotationRef.current?.applyScreenShareMode(getScreenShareConstraints(mode), SCREEN_SHARE_PROFILES[mode].contentHint);
				}
				screenShareModeRef.current = mode;
				setScreenShareMode(mode);
			} catch (cause) {
				setError(cause instanceof Error ? cause.message : 'Unable to change screen share mode');
			} finally {
				changingScreenShareModeRef.current = false;
				setChangingScreenShareMode(false);
			}
		},
		[findUplinkVideoSender, resetScreenAdaptation]
	);

	const syncRemoteMedia = useCallback((pc: RTCPeerConnection) => {
		if (pcRef.current !== pc || negotiatingRef.current) return;
		setRemoteMedia((current) => {
			if (pcRef.current !== pc || negotiatingRef.current) return current;
			if (slotAssignmentsRef.current.enabled) {
				const next = new Map<string, RemoteMedia>();
				for (const [peerId, peer] of peerStateByIdRef.current) {
					const id = `sfu-peer-${peerId}`;
					next.set(id, mergeRemotePeerState({ id }, peer));
				}
				for (const [peerId, media] of slotAssignmentsRef.current.getMedia(pc.getTransceivers(), peerStateByIdRef.current)) {
					const previous = next.get(media.id);
					next.set(media.id, { ...previous, ...media, userId: media.userId ?? previous?.userId, peerId });
				}
				return next;
			}
			const next = new Map(current);
			for (const transceiver of pc.getTransceivers()) {
				const mid = transceiver.mid;
				if (!mid || !getRemoteMediaKind(mid)) continue;
				const track = transceiver.receiver.track;
				const id = getRemoteParticipantId(mid);
				const kind = getRemoteMediaKind(mid);
				const field = kind === 'audio' ? 'audio' : kind === 'camera' ? 'video' : 'screen';
				const previous = next.get(id);
				if (retiredMidsRef.current.has(mid) || !isReceivingRemoteTrack(transceiver)) {
					if (previous) {
						const participant = { ...previous, [field]: undefined };
						if (!participant.audio && !participant.video && !participant.screen) next.delete(id);
						else next.set(id, participant);
					}
					continue;
				}
				const peerId = peerIdsByMidRef.current.get(mid) || previous?.peerId;
				const userId = userIdsByMidRef.current.get(mid) || previous?.userId;
				const changedUser = previous?.userId && userId && previous.userId !== userId;
				let participant: RemoteMedia = changedUser ? { id } : { ...previous, id };
				if (peerId) {
					participant = mergeRemotePeerState(
						participant,
						peerStateByIdRef.current.get(peerId) || { peer_id: peerId, user_id: userId, role: rolesByMidRef.current.get(mid) }
					);
				} else {
					participant.userId = userId;
				}
				participant[field] = track;
				next.set(id, participant);
			}
			return next;
		});
	}, []);

	const applySfuPeers = useCallback(
		(peers: SfuPeer[]) => {
			const updatedPeers = peers.map((peer) => {
				const peerId = String(peer.peer_id);
				const updated = { ...peerStateByIdRef.current.get(peerId), ...peer };
				peerStateByIdRef.current.set(peerId, updated);
				return updated;
			});
			const assignedPoolSlots = slotAssignmentsRef.current.seedMembers(peers);
			for (const { kind, slot, peerId } of assignedPoolSlots) {
				if (kind === 'audio') {
					audioSlotReleaseQueueRef.current.observeAssigned(slot, peerId);
				}
			}
			if (slotAssignmentsRef.current.enabled) {
				if (pcRef.current) syncRemoteMedia(pcRef.current);
				return;
			}
			for (const peer of peers) {
				for (const mid of [peer.mid_audio, peer.mid_video, peer.mid_screen].filter((mid) => mid != null && Number(mid) >= 3).map(String)) {
					peerIdsByMidRef.current.set(mid, String(peer.peer_id));
					if (peer.user_id) userIdsByMidRef.current.set(mid, peer.user_id);
					if (peer.role) rolesByMidRef.current.set(mid, peer.role);
				}
			}
			setRemoteMedia((current) => {
				const next = new Map(current);
				for (const peer of updatedPeers) {
					const peerId = String(peer.peer_id);
					const mids = [peer.mid_audio, peer.mid_video, peer.mid_screen]
						.filter((mid) => mid != null && Number(mid) >= 3)
						.map(String)
						.filter((mid) => peerIdsByMidRef.current.get(mid) === peerId);

					const existingEntry = Array.from(next.entries()).find(([, participant]) => participant.peerId === peerId);
					const participantId = existingEntry?.[0] || (mids[0] ? getRemoteParticipantId(mids[0]) : undefined);
					if (!participantId) continue;
					const participant = next.get(participantId) || { id: participantId };
					next.set(participantId, mergeRemotePeerState(participant, peer));
				}
				return next;
			});
			if (pcRef.current) {
				syncRemoteMedia(pcRef.current);
			}
		},
		[syncRemoteMedia]
	);

	const claimRemoteMid = useCallback(
		(mid: string, peerId: string) => {
			peerIdsByMidRef.current.set(mid, peerId);
			const peer = peerStateByIdRef.current.get(peerId);
			const mediaKind = getRemoteMediaKind(mid);
			if (!peer || !mediaKind) return;
			const midPatch: Pick<SfuPeer, 'mid_audio' | 'mid_video' | 'mid_screen'> =
				mediaKind === 'audio' ? { mid_audio: mid } : mediaKind === 'camera' ? { mid_video: mid } : { mid_screen: mid };
			applySfuPeers([{ peer_id: peer.peer_id, ...midPatch }]);
		},
		[applySfuPeers]
	);

	const acquireMicrophoneTrack = useCallback(async () => {
		if (!localMediaPreparedRef.current) return undefined;
		try {
			const usingMezonNsCapture = noiseSuppressionEnabledRef.current && !mezonNsUnavailableRef.current;
			const stream = await openPreferredMicrophone(getMicrophoneCaptureOptions(), false);
			if (!localMediaPreparedRef.current) {
				stream.getTracks().forEach((track) => track.stop());
				return undefined;
			}
			const audioTrack = stream.getAudioTracks()[0];
			if (!audioTrack) return undefined;
			microphoneCaptureModeRef.current.set(audioTrack, usingMezonNsCapture ? 'mezon-ns' : 'native');
			audioTrack.enabled = desiredMediaRef.current.microphoneEnabled;
			const localStream = localStreamRef.current || new MediaStream();
			localStream.getAudioTracks().forEach((track) => {
				localStream.removeTrack(track);
				track.stop();
			});
			localStream.addTrack(audioTrack);
			localStreamRef.current = localStream;
			setLocalAudioTrack(audioTrack);
			syncSelectedMicrophone(audioTrack);
			setLocalPreview(new MediaStream(localStream.getTracks()));
			return audioTrack;
		} catch (cause) {
			if (reportMediaAccessError('microphone', cause)) {
				dispatch(voiceActions.setShowMicrophone(false));
			} else {
				setError(cause instanceof Error ? cause.message : 'Unable to access microphone');
			}
			return undefined;
		}
	}, [dispatch, getMicrophoneCaptureOptions, openPreferredMicrophone, syncSelectedMicrophone]);

	const previousMicrophonePermissionRef = useRef(microphonePermissionState);
	useEffect(() => {
		const previous = previousMicrophonePermissionRef.current;
		previousMicrophonePermissionRef.current = microphonePermissionState;
		if (
			!localMediaPreparedRef.current ||
			previous === null ||
			previous === 'granted' ||
			microphonePermissionState !== 'granted' ||
			!noiseSuppressionEnabled
		)
			return;
		if (localStreamRef.current?.getAudioTracks()[0]?.readyState === 'live') return;
		void acquireMicrophoneTrack();
	}, [acquireMicrophoneTrack, microphonePermissionState, noiseSuppressionEnabled]);

	const handleRequestMicrophonePermission = useCallback(async () => {
		if (joinRole !== 'speaker') {
			await ensureMediaPermission('microphone');
			return;
		}
		const enableMicrophone = () => dispatch(voiceActions.setShowMicrophone(true));
		if (await ensureMediaPermission('microphone', enableMicrophone)) enableMicrophone();
	}, [dispatch, joinRole]);

	useEffect(() => {
		desiredMediaRef.current = { microphoneEnabled, cameraEnabled };
		muteSyncRef.current.cancelInference();
		if (!localMediaPreparedRef.current) return;
		let cancelled = false;
		const pc = pcRef.current;
		const ws = wsRef.current;
		const isCurrent = () => !cancelled && pcRef.current === pc && wsRef.current === ws;
		void (async () => {
			let audioTrack = localStreamRef.current?.getAudioTracks()[0];
			if (microphoneEnabled && audioTrack?.readyState !== 'live') audioTrack = await acquireMicrophoneTrack();
			if (!isCurrent()) return;
			if (audioTrack) {
				setAudioTrackEnabled(audioTrack, desiredMediaRef.current.microphoneEnabled);
				const audioSender = pc?.getTransceivers().find((item) => item.mid === '0')?.sender;
				if (audioSender)
					await audioSender.replaceTrack(
						routeOutgoingAudio(desiredMediaRef.current.microphoneEnabled ? getOutgoingAudioTrack(audioTrack) : null)
					);
			}
			if (isCurrent()) sendMute(reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive()));
		})().catch(() => {
			if (isCurrent()) restartSessionRef.current();
		});
		return () => {
			cancelled = true;
		};
	}, [
		acquireMicrophoneTrack,
		cameraEnabled,
		microphoneEnabled,
		hasMicrophoneAccess,
		getOutgoingAudioTrack,
		isScreenAudioActive,
		localMediaPrepared,
		routeOutgoingAudio,
		setAudioTrackEnabled,
		sendMute
	]);

	useEffect(() => {
		if (!localMediaPreparedRef.current) return;
		const cancelled = false;
		const ws = wsRef.current;
		const pc = pcRef.current;
		const wasCameraEnabled = prevCameraEnabledRef.current;
		prevCameraEnabledRef.current = cameraEnabled;
		if (cameraEnabled && !wasCameraEnabled) {
			cameraDemandActiveRef.current = true;
		}

		void (async () => {
			try {
				let cameraTrack = cameraTrackRef.current;
				const hasLiveCustomTrack = Boolean(customVideoTrack && customVideoTrack.readyState === 'live');
				if (cameraEnabled && (cameraTrack?.readyState !== 'live' || (hasLiveCustomTrack && cameraTrack !== customVideoTrack))) {
					if (hasLiveCustomTrack && customVideoTrack) {
						if (cameraTrack && cameraTrack !== customVideoTrack) {
							cameraTrack.stop();
						}
						cameraTrack = customVideoTrack;
					} else if (!cameraManagedExternally) {
						const video = withPreferredCamera(getCameraConstraints(cameraQualityTierRef.current), preferredCameraIdRef.current);
						const stream = await openCameraStream(video).catch((cause) => {
							if (reportMediaAccessError('camera', cause)) dispatch(voiceActions.setShowCamera(false));
							throw cause;
						});
						// Turned off or handed to external camera management while opening: drop it
						if (cancelled || !desiredMediaRef.current.cameraEnabled || cameraManagedExternallyRef.current) {
							stream.getTracks().forEach((track) => track.stop());
							return;
						}
						// Another run opened a camera meanwhile: keep that one
						const openedMeanwhile = cameraTrackRef.current?.readyState === 'live' ? cameraTrackRef.current : null;
						if (openedMeanwhile) stream.getTracks().forEach((track) => track.stop());
						cameraTrack = openedMeanwhile || stream.getVideoTracks()[0];
					}
					if (cancelled || pcRef.current !== pc || wsRef.current !== ws) return;
					if (cameraTrack) {
						const localStream = localStreamRef.current || new MediaStream();
						localStream.getVideoTracks().forEach((track) => localStream.removeTrack(track));
						localStream.addTrack(cameraTrack);
						localStreamRef.current = localStream;
						cameraTrackRef.current = cameraTrack;
						setSelectedCamera(cameraTrack.getSettings().deviceId || preferredCameraIdRef.current || 'default');
						setLocalPreview(new MediaStream(localStream.getTracks()));
					}
				}

				if (cancelled || pcRef.current !== pc || wsRef.current !== ws) return;
				// Turning the camera off releases a camera the room opened itself so its light goes off; turning it on opens it again.
				// A custom track belongs to the caller (external meeting pre-join), which releases its own camera
				if (!cameraEnabled && cameraTrack && cameraTrack !== customVideoTrack) {
					await findUplinkVideoSender()?.replaceTrack(null);
					// Turned back on meanwhile: the newer run is using this track
					if (desiredMediaRef.current.cameraEnabled) return;
					cameraTrack.stop();
					localStreamRef.current?.removeTrack(cameraTrack);
					cameraTrackRef.current = null;
					if (localStreamRef.current) setLocalPreview(new MediaStream(localStreamRef.current.getTracks()));
					cameraTrack = null;
				}
				if (cameraTrack) {
					cameraTrack.enabled = cameraEnabled;
					if ('contentHint' in cameraTrack && cameraTrack.contentHint !== 'detail') {
						try {
							cameraTrack.contentHint = 'motion';
						} catch {} // eslint-disable-line no-empty
					}
					const videoSender = findUplinkVideoSender();
					if (videoSender) {
						await videoSender.replaceTrack(cameraEnabled ? cameraTrack : null);
						if (cancelled || pcRef.current !== pc || wsRef.current !== ws) return;
						const videoTransceiver = pc?.getTransceivers().find((item) => item.mid === '1');
						if (videoTransceiver && cameraEnabled && videoTransceiver.direction !== 'sendonly') {
							videoTransceiver.direction = 'sendonly';
						}
						if (cameraEnabled && pcRef.current && videoTransceiver) {
							forceVideoCodec(videoTransceiver, CAMERA_CODEC);
							await applyVideoEncodingParams(pcRef.current, cameraQualityTierRef.current, cameraDemandActiveRef.current);
						}
					}
				}
			} catch {} // eslint-disable-line no-empty

			const signal = { type: 'camera', active: cameraEnabled } as const;
			if (!cancelled && wsRef.current === ws && joinRole === 'speaker' && joinedRef.current && ws?.readyState === WebSocket.OPEN) {
				ws.send(JSON.stringify(signal));
			}
		})();
	}, [cameraEnabled, cameraManagedExternally, customVideoTrack, dispatch, findUplinkVideoSender, joinRole, hasCameraAccess, localMediaPrepared]);

	useEffect(() => {
		if (customVideoTrack && customVideoTrack.readyState === 'live') {
			const previousTrack = cameraTrackRef.current;
			if (previousTrack && previousTrack !== customVideoTrack) {
				previousTrack.stop();
			}
			cameraTrackRef.current = customVideoTrack;
			const localStream = localStreamRef.current || new MediaStream();
			localStream.getVideoTracks().forEach((track) => localStream.removeTrack(track));
			localStream.addTrack(customVideoTrack);
			localStreamRef.current = localStream;
			setLocalPreview(new MediaStream(localStream.getTracks()));
			const videoSender = findUplinkVideoSender();
			if (videoSender && cameraEnabled && videoSender.track !== customVideoTrack) {
				const activePc = pcRef.current;
				void videoSender
					.replaceTrack(customVideoTrack)
					.then(() =>
						activePc && pcRef.current === activePc
							? applyVideoEncodingParams(activePc, cameraQualityTierRef.current, cameraDemandActiveRef.current)
							: undefined
					)
					.catch(() => undefined);
			}
		}
	}, [customVideoTrack, cameraEnabled, findUplinkVideoSender, localMediaPrepared]);

	const handleMezonNsFailure = useCallback(
		(cause: unknown, pipeline?: MezonNsAudioPipeline) => {
			if (pipeline && mezonNsPipelineRef.current !== pipeline) return;
			console.warn('[MezonSFU][Mezon-NS] unavailable; restoring native microphone processing', cause);
			if (noiseSuppressionEnabledRef.current) {
				dispatch(
					toastActions.addToast({
						message:
							cause instanceof MezonNsUnsupportedError
								? 'Mezon noise suppression is not supported by this browser version. Please update your browser. Standard noise suppression is used instead.'
								: 'Noise suppression could not start. Standard noise suppression is used instead.',
						type: 'warning',
						autoClose: 5000
					})
				);
			}
			const activePipeline = mezonNsPipelineRef.current;
			activePipeline?.setOutputEnabled(false);
			mezonNsPipelineRef.current = null;
			setMezonNsUnavailable(true);
			dispatch(voiceActions.setNoiseSuppressionReady(false));
			dispatch(voiceActions.setNoiseSuppressionEnabled(false));
			activePipeline?.dispose();
		},
		[dispatch]
	);

	useLayoutEffect(() => {
		const generation = ++mezonNsGenerationRef.current;
		const inputTrack = localStreamRef.current?.getAudioTracks()[0] || localAudioTrack;
		const enabled = noiseSuppressionEnabled;
		let cancelled = false;
		let candidate: MezonNsAudioPipeline | null = null;
		let pendingInput: MediaStreamTrack | null = null;
		const isCurrent = () => !cancelled && mezonNsGenerationRef.current === generation;
		const currentPipeline = mezonNsPipelineRef.current;
		if (enabled && mezonNsUnavailable) {
			setMezonNsUnavailable(false);
			return;
		}
		if (enabled && currentPipeline?.inputTrack === inputTrack && currentPipeline?.isDenoisingReady) return;
		if (!enabled && !currentPipeline && inputTrack?.readyState === 'live' && microphoneCaptureModeRef.current.get(inputTrack) === 'native') {
			dispatch(voiceActions.setNoiseSuppressionReady(false));
			const sender = pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
			const outgoing = routeOutgoingAudio(inputTrack.enabled ? inputTrack : null);
			if (sender && sender.track !== outgoing) {
				void sender.replaceTrack(outgoing).catch((cause) => console.warn('[MezonSFU][Mezon-NS] cannot restore native audio', cause));
			}
			return;
		}
		dispatch(voiceActions.setNoiseSuppressionReady(false));
		currentPipeline?.setOutputEnabled(false);

		const sender = () => pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
		const openMicrophone = async (audio: MediaTrackConstraints) => {
			const liveDeviceId = inputTrack?.readyState === 'live' ? inputTrack.getSettings().deviceId : undefined;
			const open = () =>
				liveDeviceId
					? navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: liveDeviceId } }, video: false })
					: openPreferredMicrophone(audio, false);
			try {
				return await open();
			} catch (cause) {
				if (!(cause instanceof DOMException) || cause.name !== 'OverconstrainedError' || inputTrack?.readyState !== 'live' || !isCurrent())
					throw cause;
				inputTrack.stop();
				return open();
			}
		};
		void (async () => {
			try {
				const activeSender = sender();
				if (activeSender && !enabled) await activeSender.replaceTrack(routeOutgoingAudio(null));
				if (!isCurrent()) return;
				currentPipeline?.dispose();
				if (mezonNsPipelineRef.current === currentPipeline) mezonNsPipelineRef.current = null;
				if (!inputTrack) return;
				let nextTrack = inputTrack;
				const capture = inputTrack.getSettings() as MediaTrackSettings & { voiceIsolation?: boolean };
				const device = microphoneDeviceConstraint(preferredMicrophoneIdRef.current);
				if (!enabled) {
					if (
						inputTrack.readyState !== 'live' ||
						microphoneCaptureModeRef.current.get(inputTrack) !== 'native' ||
						capture.noiseSuppression === false
					) {
						const stream = await openMicrophone({ ...getNativeMicrophoneCaptureOptions(), ...device });
						nextTrack = stream.getAudioTracks()[0];
						if (!nextTrack) throw new Error('Microphone capture returned no audio track');
						pendingInput = nextTrack;
						microphoneCaptureModeRef.current.set(nextTrack, 'native');
					}
				} else {
					candidate = await MezonNsAudioPipeline.create(
						async () => {
							if (!isCurrent()) throw new Error('Mezon-NS preparation was superseded');
							if (
								inputTrack.readyState !== 'live' ||
								microphoneCaptureModeRef.current.get(inputTrack) !== 'mezon-ns' ||
								capture.noiseSuppression === true ||
								capture.autoGainControl === false ||
								capture.voiceIsolation === true
							) {
								const stream = await openMicrophone({ ...getMezonNsAudioCaptureOptions(), ...device });
								nextTrack = stream.getAudioTracks()[0];
								if (!nextTrack) throw new Error('Microphone capture returned no audio track');
								pendingInput = nextTrack;
								microphoneCaptureModeRef.current.set(nextTrack, 'mezon-ns');
							}
							if (!isCurrent()) throw new Error('Mezon-NS preparation was superseded');
							if (nextTrack.getSettings().noiseSuppression === true) throw new Error('Native noise suppression could not be disabled');
							nextTrack.enabled = inputTrack.enabled;
							return nextTrack;
						},
						(cause) => {
							if (candidate && mezonNsPipelineRef.current === candidate) handleMezonNsFailure(cause, candidate);
						},
						true
					);
					candidate.setPreparationEnabled(true);
					if (!(await candidate.setDenoisingEnabled(true))) throw new Error('Mezon-NS mode could not become ready');
				}
				const localStream = localStreamRef.current;
				if (!isCurrent() || !localStream?.getAudioTracks().includes(inputTrack)) return;
				nextTrack.enabled = inputTrack.enabled;
				mezonNsPipelineRef.current = candidate;
				if (nextTrack !== inputTrack) {
					localStream.removeTrack(inputTrack);
					localStream.addTrack(nextTrack);
				}
				if (activeSender) await activeSender.replaceTrack(routeOutgoingAudio(nextTrack.enabled ? getOutgoingAudioTrack(nextTrack) : null));
				if (!isCurrent()) return;
				if (nextTrack !== inputTrack) inputTrack.stop();
				candidate?.setPreparationEnabled(false);
				candidate?.setOutputEnabled(nextTrack.enabled);
				setLocalAudioTrack(nextTrack);
				syncSelectedMicrophone(nextTrack);
				setLocalPreview(new MediaStream(localStream.getTracks()));
				dispatch(voiceActions.setNoiseSuppressionReady(enabled && !!candidate?.isDenoisingReady));
			} catch (cause) {
				if (!isCurrent()) return;
				if (enabled) handleMezonNsFailure(cause);
				else console.warn('[MezonSFU][Mezon-NS] unable to restore native microphone', cause);
			} finally {
				if (candidate && mezonNsPipelineRef.current !== candidate) candidate.dispose();
				if (pendingInput && !localStreamRef.current?.getAudioTracks().includes(pendingInput)) pendingInput.stop();
			}
		})();
		return () => {
			cancelled = true;
			if (candidate && mezonNsPipelineRef.current !== candidate) candidate.dispose();
			if (pendingInput && !localStreamRef.current?.getAudioTracks().includes(pendingInput)) pendingInput.stop();
		};
	}, [
		dispatch,
		getOutgoingAudioTrack,
		handleMezonNsFailure,
		localAudioTrack,
		mezonNsUnavailable,
		noiseSuppressionEnabled,
		openPreferredMicrophone,
		routeOutgoingAudio,
		syncSelectedMicrophone
	]);

	useEffect(() => {
		const refreshDevices = async () => {
			const enumerated = await navigator.mediaDevices.enumerateDevices();
			setDevices(enumerated);
			const currentOutputs = enumerated.filter((d) => d.kind === 'audiooutput');
			if (currentOutputs.length > 0) {
				setSelectedSpeaker((prev) => {
					if (!prev || prev === 'default') return prev;
					const exists = currentOutputs.some((d) => d.deviceId === prev);
					if (!exists) {
						setPreferredOutputDeviceId('default');
						return 'default';
					}
					return prev;
				});
			}
		};
		void refreshDevices();
		navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
		return () => navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
	}, [localPreview]);

	const changeInputDevice = useCallback(
		async (kind: 'audioinput' | 'videoinput', deviceId: string) => {
			let stream: MediaStream | null = null;
			let acquiredTrackCommitted = false;
			const releaseAcquiredStream = () => {
				if (acquiredTrackCommitted || !stream) return;
				stream.getTracks().forEach((track) => track.stop());
				stream = null;
			};
			try {
				if (kind === 'audioinput') {
					if (microphonePermissionStateRef.current !== 'granted' && !(await ensureMediaPermission('microphone'))) {
						return;
					}
				} else if (kind === 'videoinput') {
					// Camera off: only remember the choice, turning the camera on opens it
					if (!cameraEnabled) {
						preferredCameraIdRef.current = deviceId;
						setSelectedCamera(deviceId);
						return;
					}
					if (cameraPermissionStateRef.current !== 'granted' && !(await ensureMediaPermission('camera'))) {
						return;
					}
				}

				const usingMezonNsCapture = noiseSuppressionEnabledRef.current && !mezonNsUnavailableRef.current;
				stream =
					kind === 'audioinput'
						? await navigator.mediaDevices.getUserMedia({
								audio: { ...getMicrophoneCaptureOptions(), ...microphoneDeviceConstraint(deviceId) },
								video: false
							})
						: await openCameraStream({ ...getCameraConstraints(cameraQualityTierRef.current), deviceId: { exact: deviceId } });
				const nextTrack = kind === 'audioinput' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
				if (!nextTrack) {
					releaseAcquiredStream();
					return;
				}

				const localStream = localStreamRef.current || new MediaStream();
				localStreamRef.current = localStream;

				if (kind === 'audioinput') {
					const isAudioActive =
						joinRole === 'audience'
							? Boolean(pushToTalkActive || pushToTalkRequestedRef.current || pushToTalkDrainingRef.current || holdToTalkRef.current)
							: microphoneEnabled;

					if (joinRole === 'audience' && !isAudioActive) {
						releaseAcquiredStream();
						const previousTrack = localStream.getAudioTracks()[0];
						if (previousTrack) {
							localStream.removeTrack(previousTrack);
							previousTrack.stop();
						}
						preferredMicrophoneIdRef.current = deviceId;
						setPreferredInputDeviceId(deviceId);
						setSelectedMicrophone(deviceId);
						return;
					}

					microphoneCaptureModeRef.current.set(nextTrack, usingMezonNsCapture ? 'mezon-ns' : 'native');
					const previousTrack = localStream.getAudioTracks()[0];
					setAudioTrackEnabled(nextTrack, isAudioActive);
					const audioTransceiver = pcRef.current
						?.getTransceivers()
						.find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
					if (audioTransceiver) {
						const routedTrack = routeOutgoingAudio(isAudioActive ? getOutgoingAudioTrack(nextTrack) : null);
						await audioTransceiver.sender.replaceTrack(routedTrack);
						if (routedTrack && audioTransceiver.direction !== 'sendonly' && audioTransceiver.direction !== 'sendrecv') {
							audioTransceiver.direction = 'sendonly';
						}
					}
					if (previousTrack) {
						localStream.removeTrack(previousTrack);
						previousTrack.stop();
					}
					localStream.addTrack(nextTrack);
					setLocalAudioTrack(nextTrack);
					preferredMicrophoneIdRef.current = deviceId;
					setPreferredInputDeviceId(deviceId);
					setSelectedMicrophone(deviceId);
					acquiredTrackCommitted = true;
				} else {
					if (!desiredMediaRef.current.cameraEnabled || cameraManagedExternallyRef.current) {
						releaseAcquiredStream();
						return;
					}
					const previousTrack = cameraTrackRef.current;
					nextTrack.enabled = cameraEnabled;
					cameraTrackRef.current = nextTrack;
					await findUplinkVideoSender()?.replaceTrack(nextTrack);
					if (pcRef.current) {
						await applyVideoEncodingParams(pcRef.current, cameraQualityTierRef.current, cameraDemandActiveRef.current);
					}
					if (previousTrack) {
						localStream.removeTrack(previousTrack);
						previousTrack.stop();
					}
					localStream.addTrack(nextTrack);
					if (!screenStreamRef.current) setLocalPreview(new MediaStream(localStream.getTracks()));
					setSelectedCamera(deviceId);
					preferredCameraIdRef.current = deviceId;
					acquiredTrackCommitted = true;
				}
			} catch (cause) {
				releaseAcquiredStream();
				setError(cause instanceof Error ? cause.message : 'Unable to switch device');
			}
		},
		[
			cameraEnabled,
			findUplinkVideoSender,
			getMicrophoneCaptureOptions,
			getOutgoingAudioTrack,
			joinRole,
			microphoneEnabled,
			pushToTalkActive,
			routeOutgoingAudio,
			setAudioTrackEnabled
		]
	);
	const changeOutputDevice = useCallback((deviceId: string) => {
		setSelectedSpeaker(deviceId);
		setPreferredOutputDeviceId(deviceId);
	}, []);
	const handleSinkIdFailure = useCallback((failedSinkId?: string) => {
		setSelectedSpeaker((prev) => {
			if (prev && prev !== 'default' && (failedSinkId === undefined || prev === failedSinkId)) {
				setPreferredOutputDeviceId('default');
				return 'default';
			}
			return prev;
		});
	}, []);
	const chatRef = useRef<ExternalChatRef>(null);
	const openExternalChat = useCallback(() => {
		if (!selectOpenExternalChatBox(getStore().getState())) {
			dispatch(voiceActions.setToggleChatBox());
		}
	}, [dispatch]);
	const handleAddMessage = useCallback(
		(message: string) => {
			chatRef.current?.setMessages((prev) => [...prev, message]);
			dispatch(voiceActions.noteExternalChatMessage());
			notifyExternalChatMessage(message, externalChatNotificationTag(roomId), openExternalChat);
		},
		[dispatch, openExternalChat, roomId]
	);
	useEffect(() => {
		if (!isExternalCalling) {
			return;
		}
		const tag = externalChatNotificationTag(roomId);
		return () => {
			closeExternalChatNotification(tag);
			dispatch(voiceActions.clearExternalChatUnread());
		};
	}, [dispatch, isExternalCalling, roomId]);
	const handleIncomingRoomCommentRef = useRef<(message: SignalMessage) => void>(() => undefined);
	const [roomPeerId, setRoomPeerId] = useState('');
	const signalingTokenRef = useRef(token);
	useEffect(() => {
		signalingTokenRef.current = token;
	}, [token]);
	useEffect(() => {
		let disposed = false;
		const audioSlotReleaseQueue = audioSlotReleaseQueueRef.current;
		const pttAckTracker = pttAckTrackerRef.current;
		localMediaPreparedRef.current = false;
		setLocalMediaPrepared(false);
		let reconnectAllowed = true;
		let sessionToken = signalingTokenRef.current;
		let sessionServerUrl = serverUrl;
		let sfuFailoverAttempted = false;
		let tokenRejected = false;
		let everJoined = false;
		let serverRestarting = false;
		let removeVisibilityListener: () => void = () => undefined;
		let removeNetworkListeners: () => void = () => undefined;
		const mediaSyncInterval = setInterval(() => {
			if (!disposed && reconnectAllowed && pcRef.current) {
				syncRemoteMedia(pcRef.current);
				void checkMediaRecovery(pcRef.current);
			}
		}, 5000);
		let heartbeatInterval: ReturnType<typeof setInterval> | undefined;
		let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
		let iceRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
		let transportDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
		let mediaHealth = new SfuMediaHealth();
		let monitorMediaRecovery = false;
		let recoveryDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
		let recoveryStartedAt: number | undefined;
		let checkingMediaHealth = false;
		const checkMediaRecovery = async (pc: RTCPeerConnection) => {
			if (checkingMediaHealth || !monitorMediaRecovery || !joinedRef.current || pc.connectionState !== 'connected') return;
			checkingMediaHealth = true;
			try {
				const report = await withSfuTimeout(pc.getStats(), 2000);
				if (disposed || !reconnectAllowed || pcRef.current !== pc) return;
				const microphone = localStreamRef.current?.getAudioTracks()[0];

				if (monitorMediaRecovery && joinedRef.current && pc.connectionState === 'connected') {
					const sender = pc.getSenders().find((item) => item.track?.kind === 'audio')?.track;
					const micExpected =
						currentSfuRoleRef.current === 'speaker'
							? desiredMediaRef.current.microphoneEnabled
							: pushToTalkRequestedRef.current || pushToTalkDrainingRef.current;
					const reason = mediaHealth.check(
						report,
						{
							micExpected: !!micExpected,
							captureHealthy: !!microphone && microphone.readyState === 'live' && microphone.enabled && !microphone.muted,
							senderHealthy: !!sender && sender.readyState === 'live' && sender.enabled
						},
						Date.now()
					);
					if (reason) endCallAfterReconnectFailure();
				}
			} catch {
				// A closing transport can reject getStats; retry on the next health check.
			} finally {
				checkingMediaHealth = false;
			}
		};
		let signalingOpenedAt = 0;
		let lastSignalingAt = 0;
		let lastPingAt = 0;
		const negotiationTimers = new Set<ReturnType<typeof setTimeout>>();
		let reconnectAttempts = 0;
		let tokenRefreshAttempts = 0;
		let requestReconnect: () => void = () => undefined;
		const endCallAfterReconnectFailure = (networkLost = false) => {
			if (!reconnectAllowed || disposed) return;
			reconnectAllowed = false;

			if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
			reconnectTimer = undefined;
			clearRecoveryDeadline();
			if (heartbeatInterval !== undefined) clearInterval(heartbeatInterval);
			const ws = wsRef.current;
			wsRef.current = null;
			ws?.close();
			discardPeerConnection();
			setConnectionState('failed');
			localMediaPreparedRef.current = false;
			setLocalMediaPrepared(false);
			if (onReconnectRequiredRef.current) {
				onReconnectRequiredRef.current(networkLost);
				return;
			}
			dispatch(
				toastActions.addToast({
					message: tRef.current(networkLost ? 'toast.weakNetworkDisconnected' : 'toast.disconnectedRejoin'),
					type: 'warning',
					autoClose: 5000
				})
			);
			onLeaveRoomRef.current();
		};

		const clearRecoveryDeadline = () => {
			if (recoveryDeadlineTimer !== undefined) clearTimeout(recoveryDeadlineTimer);
			recoveryDeadlineTimer = undefined;
			recoveryStartedAt = undefined;
		};
		const recoveryExpired = () => {
			if (recoveryStartedAt === undefined || Date.now() - recoveryStartedAt < MAX_RECOVERY_MS) return false;
			endCallAfterReconnectFailure();
			return true;
		};
		const beginRecovery = () => {
			if (disposed || !reconnectAllowed || recoveryDeadlineTimer !== undefined) return;
			recoveryStartedAt = Date.now();

			recoveryDeadlineTimer = setTimeout(() => endCallAfterReconnectFailure(), MAX_RECOVERY_MS);
		};

		const clearIceRecoveryTimer = () => {
			if (iceRecoveryTimer === undefined) return;
			clearTimeout(iceRecoveryTimer);
			iceRecoveryTimer = undefined;
		};

		const clearTransportDeadlineTimer = () => {
			if (transportDeadlineTimer === undefined) return;
			clearTimeout(transportDeadlineTimer);
			transportDeadlineTimer = undefined;
		};
		const markMediaConnected = (pc: RTCPeerConnection) => {
			if (disposed || !reconnectAllowed || recoveryExpired() || pcRef.current !== pc) return;
			setConnectionState('connected');
			screenKeyframeRecovery.wake();
			if (!joinedRef.current) return;

			clearRecoveryDeadline();
			serverRestarting = false;

			reconnectAttempts = 0;
		};
		requestManualRejoinRef.current = () => {
			if (monitorMediaRecovery && joinedRef.current && pcRef.current?.connectionState === 'connected') endCallAfterReconnectFailure();
		};

		const restartSession = () => {
			if (disposed || !reconnectAllowed || reconnectTimer !== undefined || refreshingTokenRef.current) return;

			const ws = wsRef.current;
			wsRef.current = null;
			ws?.close();
			discardPeerConnection();
			requestReconnect();
		};

		restartSessionRef.current = restartSession;

		const handleNetworkLoss = () => endCallAfterReconnectFailure(true);

		const armTransportDeadline = (pc: RTCPeerConnection) => {
			if (transportDeadlineTimer !== undefined) return;
			transportDeadlineTimer = setTimeout(() => {
				transportDeadlineTimer = undefined;
				if (disposed || pcRef.current !== pc || pc.connectionState === 'connected') return;
				handleNetworkLoss();
			}, TRANSPORT_CONNECT_DEADLINE_MS);
		};

		const peerIdsByMid = peerIdsByMidRef.current;
		const rolesByMid = rolesByMidRef.current;
		currentSfuRoleRef.current = joinRole;

		const prepareLocalMedia = async () => {
			let stream: MediaStream;
			let usingMezonNsCapture = noiseSuppressionEnabledRef.current && !mezonNsUnavailableRef.current;
			// Joining with the camera off leaves it closed; the camera effect opens it when it is turned on
			const initialCustomVideoTrack = customVideoTrackRef.current;
			const shouldOpenNativeCamera =
				!cameraManagedExternallyRef.current &&
				desiredMediaRef.current.cameraEnabled &&
				(!initialCustomVideoTrack || initialCustomVideoTrack.readyState !== 'live');
			try {
				stream = await openPreferredMicrophone(
					getMicrophoneCaptureOptions(),
					shouldOpenNativeCamera
						? withPreferredCamera(getCameraConstraints(cameraQualityTierRef.current), preferredCameraIdRef.current)
						: false
				);
			} catch {
				usingMezonNsCapture = false;
				try {
					stream = await openPreferredMicrophone(
						{ ...getNativeMicrophoneCaptureOptions(), ...microphoneDeviceConstraint(preferredMicrophoneIdRef.current) },
						false
					);
				} catch {
					stream = new MediaStream();
				}
			}
			const activeCustomVideoTrack = customVideoTrackRef.current;
			if (disposed) {
				stream.getTracks().forEach((track) => {
					if (track !== activeCustomVideoTrack) track.stop();
				});
				return stream;
			}
			const audioTrack = stream.getAudioTracks()[0];
			let videoTrack: MediaStreamTrack | undefined = stream.getVideoTracks()[0];
			if (activeCustomVideoTrack && activeCustomVideoTrack.readyState === 'live') {
				if (videoTrack && videoTrack !== activeCustomVideoTrack) videoTrack.stop();
				videoTrack = activeCustomVideoTrack;
				stream.getVideoTracks().forEach((t) => stream.removeTrack(t));
				stream.addTrack(activeCustomVideoTrack);
			} else if (cameraManagedExternallyRef.current && videoTrack) {
				videoTrack.stop();
				stream.removeTrack(videoTrack);
				videoTrack = undefined;
			}
			if (audioTrack) {
				microphoneCaptureModeRef.current.set(audioTrack, usingMezonNsCapture ? 'mezon-ns' : 'native');
				setAudioTrackEnabled(audioTrack, desiredMediaRef.current.microphoneEnabled);
				syncSelectedMicrophone(audioTrack);
			}
			setLocalAudioTrack(audioTrack);
			if (videoTrack) {
				videoTrack.enabled = desiredMediaRef.current.cameraEnabled;
				cameraTrackRef.current = videoTrack;
				setSelectedCamera(videoTrack.getSettings().deviceId || preferredCameraIdRef.current || 'default');
			}
			localStreamRef.current = stream;
			setLocalPreview(stream);
			return stream;
		};

		const discardPeerConnection = () => {
			negotiationTimers.forEach(clearTimeout);
			negotiationTimers.clear();
			clearIceRecoveryTimer();
			removeVisibilityListener();
			if (pendingForcedMuteRef.current !== undefined) window.clearTimeout(pendingForcedMuteRef.current);
			pendingForcedMuteRef.current = undefined;
			clearPushToTalkReleaseTimer();
			audioSlotReleaseQueueRef.current.clear();
			pttAckTrackerRef.current.reset();
			muteSyncRef.current = new SfuMuteSync();
			currentSfuRoleRef.current = joinRole;
			joinedRef.current = false;
			const audio = localStreamRef.current?.getAudioTracks()[0];
			if (audio) setAudioTrackEnabled(audio, false);
			pushToTalkActiveRef.current = false;
			setPushToTalkActive(false);
			screenKeyframeRecovery.reset();
			clearTransportDeadlineTimer();
			const oldPc = pcRef.current;
			pcRef.current = null;
			oldPc?.close();
			localTracksAddedRef.current = false;
			negotiatingRef.current = false;
			pendingOfferRef.current = null;
			lastOfferGenerationRef.current = -1;
			selfPeerIdRef.current = undefined;
			setSelfPeerId(undefined);
			retiredMidsRef.current.clear();
			userIdsByMidRef.current.clear();
			peerIdsByMid.clear();
			rolesByMid.clear();
			peerStateByIdRef.current.clear();
			slotAssignmentsRef.current.reset();
			viewportControllerRef.current.resetSession();
			setIsSessionAdmitted(false);
			cameraDemandActiveRef.current = true;
			blockedAudioTracksRef.current.clear();
			setAudioPlaybackBlocked(false);
			setRemoteMedia(new Map());
		};

		const resetAndCreatePeerConnection = () => {
			discardPeerConnection();
			mediaHealth = new SfuMediaHealth();
			monitorMediaRecovery = everJoined;
			const pc = new RTCPeerConnection({ iceServers: [] });
			pcRef.current = pc;
			armTransportDeadline(pc);
			pc.oniceconnectionstatechange = () => {
				if (pcRef.current !== pc) return;
				const iceState = pc.iceConnectionState;

				if (iceState === 'connected' || iceState === 'completed') {
					clearIceRecoveryTimer();
					if (pc.connectionState === 'connected') {
						clearTransportDeadlineTimer();
						markMediaConnected(pc);
					} else {
						armTransportDeadline(pc);
					}
					return;
				}
				if (iceState === 'failed') {
					handleNetworkLoss();
					return;
				}
				if (iceState === 'disconnected') {
					setConnectionState('disconnected');
					if (iceRecoveryTimer !== undefined) return;
					iceRecoveryTimer = setTimeout(() => {
						iceRecoveryTimer = undefined;
						handleNetworkLoss();
					}, ICE_RECOVERY_GRACE_MS);
				}
			};
			pc.onconnectionstatechange = () => {
				if (pcRef.current !== pc) return;

				if (pc.connectionState === 'connected') {
					clearTransportDeadlineTimer();
					markMediaConnected(pc);
					return;
				}
				if (pc.connectionState === 'failed') {
					handleNetworkLoss();
				}
			};
			pc.ontrack = ({ track, transceiver }) => {
				const refresh = () => {
					if (disposed || pcRef.current !== pc || transceiver.receiver.track !== track) return;

					syncRemoteMedia(pc);
				};
				refresh();
				track.addEventListener('mute', refresh);
				track.addEventListener('unmute', refresh);
				track.addEventListener('ended', refresh);
			};
			return pc;
		};

		const handleOffer = async (offer: SfuOffer): Promise<void> => {
			const pc = pcRef.current;
			const ws = wsRef.current;
			if (!pc || !ws || disposed || offer.offer_generation <= lastOfferGenerationRef.current) return;
			if (negotiatingRef.current) {
				if (!pendingOfferRef.current || offer.offer_generation > pendingOfferRef.current.offer_generation) pendingOfferRef.current = offer;
				return;
			}

			negotiatingRef.current = true;
			const negotiationTimer = setTimeout(() => {
				if (!disposed && pcRef.current === pc && wsRef.current === ws) restartSession();
			}, 15_000);
			negotiationTimers.add(negotiationTimer);
			screenKeyframeRecovery.wake();
			try {
				const localStream = localStreamRef.current || (await prepareLocalMedia());
				if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				const stabilizedSdp = stabilizeInactiveVideoSections(offer.sdp, pc.currentRemoteDescription?.sdp);
				slotAssignmentsRef.current.observeOffer(offer.sdp);
				await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: stabilizedSdp }));
				if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				const uplinkVideoTransceiver = pc.getTransceivers().find((item) => item.mid === '1');
				if (uplinkVideoTransceiver) forceVideoCodec(uplinkVideoTransceiver, CAMERA_CODEC);
				const screenTransceiver = pc.getTransceivers().find((item) => item.mid === '2');
				if (screenTransceiver) forceVideoCodec(screenTransceiver, SCREEN_CODEC);
				if (slotAssignmentsRef.current.enabled && joinRole === 'speaker') {
					if (uplinkVideoTransceiver) uplinkVideoTransceiver.direction = 'sendonly';
					if (screenTransceiver) screenTransceiver.direction = 'sendonly';
				}

				if (!localTracksAddedRef.current) {
					const audioTrack = localStream.getAudioTracks()[0];
					const cameraTrack = localStream.getVideoTracks()[0];
					const videoTrack = cameraTrack || null;
					if (videoTrack && 'contentHint' in videoTrack && videoTrack.contentHint !== 'detail') {
						try {
							videoTrack.contentHint = 'motion';
						} catch {} // eslint-disable-line no-empty
					}
					const audioTransceiver = pc.getTransceivers().find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
					const videoTransceiver = uplinkVideoTransceiver;
					if (audioTransceiver) {
						const audioEnabled =
							joinRole === 'audience'
								? currentSfuRoleRef.current === 'speaker' && (pushToTalkRequestedRef.current || pushToTalkDrainingRef.current)
								: desiredMediaRef.current.microphoneEnabled;
						if (audioTrack) setAudioTrackEnabled(audioTrack, audioEnabled);
						await audioTransceiver.sender.replaceTrack(
							joinRole === 'audience'
								? getOutgoingAudioTrack(audioTrack)
								: routeOutgoingAudio(audioEnabled ? getOutgoingAudioTrack(audioTrack) : null)
						);
						if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
						audioTransceiver.direction = 'sendonly';
					}
					if (joinRole === 'speaker' && videoTransceiver) {
						await videoTransceiver.sender.replaceTrack(videoTrack);
						videoTransceiver.direction = 'sendonly';
						if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
					}
					const screenTrack = getScreenSendTrack();
					if (screenTransceiver && screenTrack) {
						await screenTransceiver.sender.replaceTrack(screenTrack);
						screenTransceiver.direction = 'sendonly';
						await applyScreenEncodingParams(screenTransceiver.sender);
					}
					if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
					localTracksAddedRef.current = true;
				} else if (screenStreamRef.current) {
					const screenTrack = getScreenSendTrack();
					const sender = screenTransceiver?.sender;
					if (screenTrack && sender && sender.track !== screenTrack) {
						await sender.replaceTrack(screenTrack);
						await applyScreenEncodingParams(sender);
					}
				}
				const answer = await pc.createAnswer();
				if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				const mungedSdp = mungeVideoBitrates(answer.sdp, cameraQualityTierRef.current);
				await pc.setLocalDescription(new RTCSessionDescription({ type: 'answer', sdp: mungedSdp }));
				if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				for (const [mid, occupant] of getMsidOccupantsByMidFromSdp(offer.sdp)) {
					if (!getRemoteMediaKind(mid) || !canReactivateMid(retiredMidsRef.current.get(mid), occupant, peerIdsByMidRef.current.get(mid)))
						continue;
					retiredMidsRef.current.delete(mid);
					userIdsByMidRef.current.set(mid, occupant.userId);
					if (occupant.peerId) claimRemoteMid(mid, occupant.peerId);
				}

				lastOfferGenerationRef.current = offer.offer_generation;
				if (wsRef.current?.readyState === WebSocket.OPEN && pc.localDescription?.sdp) {
					wsRef.current.send(
						JSON.stringify({
							type: 'answer',
							sdp: pc.localDescription.sdp,
							offer_generation: offer.offer_generation
						})
					);
				}
				if (!desiredMediaRef.current.cameraEnabled) {
					await pc
						.getTransceivers()
						.find((item) => item.mid === '1')
						?.sender.replaceTrack(null);
				}
				if (joinRole === 'speaker' && desiredMediaRef.current.cameraEnabled) {
					await applyVideoEncodingParams(pc, cameraQualityTierRef.current, cameraDemandActiveRef.current);
					if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				}
				if (joinRole === 'audience' && !pushToTalkRequestedRef.current && !pushToTalkDrainingRef.current) {
					await pc
						.getTransceivers()
						.find((item) => item.mid === '0')
						?.sender.replaceTrack(null);
				}
			} catch (cause) {
				if (disposed || pcRef.current !== pc || wsRef.current !== ws) return;
				setError(cause instanceof Error ? cause.message : 'WebRTC negotiation failed');
				restartSession();
			} finally {
				clearTimeout(negotiationTimer);
				negotiationTimers.delete(negotiationTimer);
				if (!disposed && pcRef.current === pc && wsRef.current === ws) {
					negotiatingRef.current = false;
					syncRemoteMedia(pc);
					const pending = pendingOfferRef.current;
					pendingOfferRef.current = null;
					if (pending) await handleOffer(pending);
					else screenKeyframeRecovery.wake();
				}
			}
		};

		const handleRoleChanged = async (role: 'speaker' | 'audience') => {
			currentSfuRoleRef.current = role;
			const audioTrack = localStreamRef.current?.getAudioTracks()[0];
			const audioTransceiver = pcRef.current?.getTransceivers().find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
			if (role === 'speaker' && (joinRole !== 'audience' || pushToTalkRequestedRef.current || pushToTalkDrainingRef.current)) {
				if (audioTrack) setAudioTrackEnabled(audioTrack, true);
				if (audioTransceiver && audioTrack) {
					await audioTransceiver.sender.replaceTrack(getOutgoingAudioTrack(audioTrack));
					audioTransceiver.direction = 'sendonly';
				}
				if (joinRole !== 'audience' || pushToTalkRequestedRef.current || pushToTalkDrainingRef.current) {
					pushToTalkActiveRef.current = true;
					setPushToTalkActive(true);
				}
				return;
			}

			clearPushToTalkReleaseTimer();
			if (role === 'audience') {
				clearHoldToTalkReleaseTimer();
				holdToTalkRef.current = false;
			}
			if (audioTrack) setAudioTrackEnabled(audioTrack, false);
			if (audioTransceiver) {
				await audioTransceiver.sender.replaceTrack(null);
				audioTransceiver.direction = 'inactive';
			}
			pushToTalkActiveRef.current = false;
			setPushToTalkActive(false);
		};

		const refreshToken = (onReady: () => void) => {
			if (refreshingTokenRef.current || disposed || !reconnectAllowed) return;
			if (tokenRefreshAttempts >= MAX_TOKEN_REFRESH_ATTEMPTS) {
				endCallAfterReconnectFailure();
				return;
			}
			tokenRefreshAttempts += 1;

			refreshingTokenRef.current = true;
			void withSfuTimeout(
				Promise.resolve().then(() =>
					onRefreshTokenRef.current
						? onRefreshTokenRef.current()
						: dispatch(generateMeetToken({ channelId: roomId, roomName: '' }))
								.unwrap()
								.then((result) => result?.token)
				),
				10_000
			)
				.then((newToken) => {
					if (disposed || !reconnectAllowed) return;
					refreshingTokenRef.current = false;
					if (!newToken) throw new Error('SFU token unavailable');
					if (tokenRejected && newToken === sessionToken) {
						endCallAfterReconnectFailure();
						return;
					}

					sessionToken = newToken;
					signalingTokenRef.current = newToken;
					tokenRejected = false;
					dispatch(isExternalCalling ? voiceActions.setExternalToken(newToken) : voiceActions.setToken(newToken));
					onReady();
				})
				.catch(() => {
					if (disposed || !reconnectAllowed) return;
					refreshingTokenRef.current = false;

					if (everJoined) {
						tokenRefreshAttempts = Math.max(0, tokenRefreshAttempts - 1);
						requestReconnect();
					} else endCallAfterReconnectFailure();
				});
		};

		const canOpenSignaling = () =>
			reconnectAllowed &&
			!disposed &&
			!recoveryExpired() &&
			navigator.onLine !== false &&
			!(wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED);

		const isCallVisible = () =>
			document.visibilityState === 'visible' || isVoiceVideoPipOpen() || callPipOpenRef.current || isLocalRecordingRef.current;

		const openSignaling = () => {
			if (!canOpenSignaling()) {
				return;
			}
			resetAndCreatePeerConnection();
			const secureServerUrl =
				window.location.protocol === 'https:' && sessionServerUrl.startsWith('ws://')
					? `wss://${sessionServerUrl.slice(5)}`
					: sessionServerUrl;
			const wsUrl = new URL(secureServerUrl);
			wsUrl.searchParams.set('access_token', sessionToken);
			const ws = new WebSocket(wsUrl.toString());
			wsRef.current = ws;
			++connectionEpochRef.current;
			signalingOpenedAt = lastSignalingAt = Date.now();
			setConnectionState('connecting');

			ws.onopen = () => {
				if (disposed || wsRef.current !== ws || recoveryExpired()) return;
				setError(undefined);
				setConnectionState('joining');

				const joinMessage = {
					type: 'join',
					room: roomId,
					token: sessionToken,
					role: joinRole,
					device_type: 'desktop',
					screen_codec: SCREEN_CODEC.toLowerCase(),
					media_pool_version: SFU_MEDIA_POOL_VERSION
				};
				ws.send(JSON.stringify(joinMessage));
				const sendVisibility = () => {
					screenKeyframeRecovery.setDocumentVisible(document.visibilityState === 'visible');
					if (joinedRef.current && ws.readyState === WebSocket.OPEN) {
						// Keep receiving the selected share while its video is in PiP, even on a hidden tab.
						ws.send(
							JSON.stringify({
								type: 'visibility',
								visible: isCallVisible()
							})
						);
					}
				};
				removeVisibilityListener();
				sendVisibilityRef.current = sendVisibility;
				document.addEventListener('visibilitychange', sendVisibility);
				document.addEventListener('enterpictureinpicture', sendVisibility, true);
				document.addEventListener('leavepictureinpicture', sendVisibility, true);
				removeVisibilityListener = () => {
					sendVisibilityRef.current = () => undefined;
					document.removeEventListener('visibilitychange', sendVisibility);
					document.removeEventListener('enterpictureinpicture', sendVisibility, true);
					document.removeEventListener('leavepictureinpicture', sendVisibility, true);
				};
				sendVisibility();
			};
			ws.onmessage = ({ data }) => {
				if (disposed || wsRef.current !== ws || recoveryExpired()) return;
				lastSignalingAt = Date.now();
				let message: SignalMessage;
				try {
					message = JSON.parse(data) as SignalMessage;
				} catch {
					return;
				}
				if (message.type === 'slot_assigned' || message.type === 'slot_released') {
					if (message.type === 'slot_released' && message.kind === 'audio' && typeof message.slot === 'number') {
						const slot = message.slot;
						const releasePeerId =
							message.peer_id != null ? String(message.peer_id) : slotAssignmentsRef.current.getPoolSlotPeerId('audio', slot);
						audioSlotReleaseQueueRef.current.scheduleRelease(
							slot,
							() => {
								if (disposed || wsRef.current !== ws) return;
								if (slotAssignmentsRef.current.handle(message) && pcRef.current) {
									syncRemoteMedia(pcRef.current);
								}
							},
							AUDIO_SLOT_RELEASE_DRAIN_MS,
							releasePeerId
						);
						return;
					}
					if (slotAssignmentsRef.current.handle(message)) {
						if (message.type === 'slot_assigned' && message.peer_id != null) {
							const peerId = String(message.peer_id);
							peerStateByIdRef.current.set(peerId, {
								...peerStateByIdRef.current.get(peerId),
								peer_id: message.peer_id,
								user_id: message.user_id ?? peerStateByIdRef.current.get(peerId)?.user_id
							});
						}
						if (message.type === 'slot_assigned' && message.kind === 'audio' && typeof message.slot === 'number') {
							const assignedPeerId = message.peer_id != null && String(message.peer_id) !== '0' ? String(message.peer_id) : undefined;
							audioSlotReleaseQueueRef.current.observeAssigned(message.slot, assignedPeerId);
						}
						if (pcRef.current) syncRemoteMedia(pcRef.current);
					}
					return;
				}
				if (typeof message.participant_count === 'number') {
					setRoomParticipantCount(message.participant_count);
				}
				const ownPeerId = message.type === 'joined' ? message.peer_id : message.type === 'room_snapshot' ? message.self_peer_id : undefined;
				if (ownPeerId != null) {
					selfPeerIdRef.current = String(ownPeerId);
					setSelfPeerId(String(ownPeerId));
				}
				if (message.type === 'room_snapshot') {
					audioSlotReleaseQueueRef.current.observeSnapshotPeers(message.members ?? []);
					if (message.members) applySfuPeers(message.members);
				}
				if (message.type === 'mute_changed' && typeof message.is_mute === 'boolean') {
					muteSyncRef.current.acknowledge(message.is_mute);
				}
				if ((message.type === 'peer_joined' || message.type === 'peer_updated') && message.peer) {
					applySfuPeers([message.peer]);
					syncCameraViewport();
					const isCurrentPeer = isCurrentSfuPeer(message.peer.peer_id, selfPeerIdRef.current);
					if (message.type === 'peer_updated' && isCurrentPeer && typeof message.peer.is_mute === 'boolean') {
						const sync = muteSyncRef.current;

						sync.observeSelf(
							message.peer.is_mute,
							reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive()),
							Date.now()
						);
						if (pendingForcedMuteRef.current !== undefined) window.clearTimeout(pendingForcedMuteRef.current);
						pendingForcedMuteRef.current = undefined;
						if (sync.deadline !== undefined) {
							pendingForcedMuteRef.current = window.setTimeout(
								() => {
									pendingForcedMuteRef.current = undefined;
									if (
										disposed ||
										wsRef.current !== ws ||
										muteSyncRef.current !== sync ||
										!sync.takeForcedMute(Date.now()) ||
										reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive())
									)
										return;
									desiredMediaRef.current.microphoneEnabled = false;
									const audioTrack = localStreamRef.current?.getAudioTracks()[0];
									if (audioTrack) setAudioTrackEnabled(audioTrack, false);
									if (!releaseScreenAudio()) {
										const sender = pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
										void sender?.replaceTrack(null).catch(() => undefined);
									}
									dispatch(voiceActions.setShowMicrophone(false));
								},
								Math.max(0, sync.deadline - Date.now())
							);
						}
					}
				}
				if (message.type === 'ping') ws.send(JSON.stringify({ type: 'pong', timestamp: message.timestamp }));
				if (message.type === 'joined') {
					setError(undefined);
					setConnectionState('awaiting offer');
					slotAssignmentsRef.current.observeJoined(message);
					viewportControllerRef.current.observeJoined(message);
					if ((message as unknown as { room: string })?.room) {
						setRoomPeerId((message as unknown as { room: string }).room);
					}
				}
				if (message.type === 'room_snapshot' && !joinedRef.current) {
					joinedRef.current = true;
					setIsSessionAdmitted(true);

					if (pcRef.current?.connectionState === 'connected') markMediaConnected(pcRef.current);
					everJoined = true;
					tokenRefreshAttempts = 0;
					const resumePushToTalk = joinRole === 'audience' && pushToTalkRequestedRef.current;
					if (!reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive()) || resumePushToTalk) sendMute(false);
					if (resumePushToTalk) {
						sendPushToTalk(ws, true);
					}
					if (joinRole === 'speaker') {
						ws.send(JSON.stringify({ type: 'camera', active: desiredMediaRef.current.cameraEnabled }));
					}
					const activeScreenTrack = screenStreamRef.current?.getVideoTracks()[0];
					if (activeScreenTrack && activeScreenTrack.readyState === 'live') {
						ws.send(JSON.stringify({ type: 'share_screen', active: true }));
					}
					screenKeyframeRecovery.setDocumentVisible(document.visibilityState === 'visible');
					ws.send(
						JSON.stringify({
							type: 'visibility',
							visible: isCallVisible()
						})
					);
					screenKeyframeRecovery.wake();
				}
				if (message.type === 'room_snapshot') {
					viewportControllerRef.current.dropStaleRequestedPeers(peerStateByIdRef.current, selfPeerIdRef.current);
					syncCameraViewport();
				}
				if (message.type === 'push_to_talk_changed' && typeof message.active === 'boolean') {
					const action = pttAckTrackerRef.current.observeChanged(message.active, {
						requested: pushToTalkRequestedRef.current,
						draining: pushToTalkDrainingRef.current
					});
					if (action.kind !== 'ignore') {
						if (action.cancelReleaseTimer) clearPushToTalkReleaseTimer();
						const audioTrack = localStreamRef.current?.getAudioTracks()[0];
						if (audioTrack) setAudioTrackEnabled(audioTrack, action.allowAudio);
						const audioSender = pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
						const outgoing = action.allowAudio ? getOutgoingAudioTrack(audioTrack) : null;
						if (audioSender && audioSender.track !== outgoing && (outgoing || !action.allowAudio)) {
							void audioSender.replaceTrack(outgoing).catch(() => undefined);
						}
						pushToTalkActiveRef.current = action.allowAudio;
						setPushToTalkActive(action.allowAudio);
						if (action.sendRelease && ws.readyState === WebSocket.OPEN) {
							sendPushToTalk(ws, false);
							sendMute(reportedMute(true, isScreenAudioActive()));
						}
					}
				}
				if (message.type === 'role_changed' && message.role) {
					void handleRoleChanged(message.role).catch((cause) => {
						setError(cause instanceof Error ? cause.message : 'Unable to update audience role');
					});
				}
				if (message.type === 'offer' && message.sdp && message.offer_generation != null) {
					void handleOffer({ sdp: message.sdp, offer_generation: message.offer_generation });
				}
				if (message.type === 'peer_left') {
					const leavingPeerId = message.peer_id != null ? String(message.peer_id) : undefined;
					if (leavingPeerId) {
						peerStateByIdRef.current.delete(leavingPeerId);
						audioSlotReleaseQueueRef.current.cancelPeer(leavingPeerId);
					}
					if (slotAssignmentsRef.current.enabled) {
						slotAssignmentsRef.current.removePeer(message);
						if (pcRef.current) syncRemoteMedia(pcRef.current);
						syncCameraViewport();
						return;
					}
					const mids = getDepartedMids(
						leavingPeerId,
						message.user_id,
						[message.mid_audio, message.mid_video, message.mid_screen],
						peerIdsByMidRef.current,
						userIdsByMidRef.current
					);
					for (const mid of mids) {
						retiredMidsRef.current.set(mid, { peerId: leavingPeerId, userId: userIdsByMidRef.current.get(mid) || message.user_id });
						peerIdsByMidRef.current.delete(mid);
						userIdsByMidRef.current.delete(mid);
						rolesByMidRef.current.delete(mid);
					}
					setRemoteMedia((current) => {
						const next = new Map(current);
						for (const [id, participant] of next) {
							if (
								leavingPeerId &&
								participant.peerId === leavingPeerId &&
								![...peerIdsByMidRef.current].some(([mid, owner]) => getRemoteParticipantId(mid) === id && owner !== leavingPeerId)
							) {
								next.delete(id);
								continue;
							}
							const participantMids = mids.filter(
								(mid) =>
									getRemoteParticipantId(mid) === id &&
									retiredMidsRef.current.get(mid)?.peerId === leavingPeerId &&
									retiredMidsRef.current.has(mid)
							);
							if (!participantMids.length) continue;
							const updated = { ...participant };
							for (const mid of participantMids) {
								const kind = getRemoteMediaKind(mid);
								if (kind === 'audio') updated.audio = undefined;
								if (kind === 'camera') updated.video = undefined;
								if (kind === 'screen') updated.screen = undefined;
							}
							if (!updated.audio && !updated.video && !updated.screen) next.delete(id);
							else next.set(id, updated);
						}
						return next;
					});
					syncCameraViewport();
				}
				if (message.type === 'publish_demand') {
					if (message.kind === 'camera' && typeof message.active === 'boolean' && cameraDemandActiveRef.current !== message.active) {
						cameraDemandActiveRef.current = message.active;
						if (pcRef.current) {
							void applyVideoEncodingParams(pcRef.current, cameraQualityTierRef.current, message.active);
						}
					}
					return;
				}
				if (message.type === 'viewport_updated') {
					return;
				}
				if (message.type === 'room_message' && message.message) {
					if (isExternalCalling) {
						handleAddMessage(message.message);
					} else {
						handleIncomingRoomCommentRef.current(message);
					}
				}
				if (message.type === 'error') {
					const errorMsg = message.message || 'SFU signaling error';
					if (screenKeyframeRecovery.isRecentRequestError(errorMsg)) return;
					if (errorMsg === 'invalid_push_to_talk' || errorMsg === 'push_to_talk_rejected') {
						if (!pttAckTrackerRef.current.observeError()) return;
						clearPushToTalkReleaseTimer();
						pushToTalkRequestedRef.current = false;
						const audioTrack = localStreamRef.current?.getAudioTracks()[0];
						if (audioTrack) setAudioTrackEnabled(audioTrack, false);
						const audioSender = pcRef.current?.getTransceivers().find((item) => item.mid === '0')?.sender;
						void audioSender?.replaceTrack(null).catch(() => undefined);
						pushToTalkActiveRef.current = false;
						setPushToTalkActive(false);
						return;
					}
					if (errorMsg === 'stale_offer_generation' || errorMsg === 'future_offer_generation') {
						return;
					}
					if (joinedRef.current && SFU_PARTICIPANT_ACTION_ERRORS.has(errorMsg)) {
						return;
					}
					if (!joinedRef.current && (errorMsg === 'invalid_token' || errorMsg === 'missing_token')) {
						tokenRejected = true;
						restartSession();
						return;
					}
					if (SFU_IGNORED_ERRORS.has(errorMsg)) return;
					if (errorMsg === 'session_not_found') {
						restartSession();
						return;
					}
					const refusal = SFU_MEDIA_REFUSALS.get(errorMsg);
					if (refusal) {
						if (refusal.media === 'screen' && !screenStreamRef.current) return;
						if (refusal.media === 'camera') dispatch(voiceActions.setShowCamera(false));
						else void stopScreenShareRef.current();
						dispatch(toastActions.addToast({ message: tRef.current(refusal.toast), type: 'warning', autoClose: 5000 }));
						return;
					}
					setError(errorMsg);
					endCallAfterReconnectFailure();
				}
			};
			ws.onerror = () => {
				if (disposed || wsRef.current !== ws) return;

				setError('Unable to connect to SFU signaling');
				setConnectionState('disconnected');
			};
			ws.onclose = (event) => {
				if (wsRef.current !== ws) return;
				wsRef.current = null;
				if (disposed || !reconnectAllowed) return;
				const action = sfuCloseAction(event.code);
				if (action === 'network-lost' && !serverRestarting) {
					handleNetworkLoss();
					return;
				}
				if (event.code === SFU_SERVER_RESTART_CLOSE_CODE) serverRestarting = true;

				discardPeerConnection();
				reconnectAllowed = action !== 'stop';
				if (action === 'refresh-token') tokenRejected = true;

				setConnectionState('disconnected');
				if (!reconnectAllowed) {
					clearRecoveryDeadline();

					dispatch(
						toastActions.addToast({
							message:
								event.code === SFU_ALONE_TIMEOUT_CLOSE_CODE
									? tRef.current('toast.aloneTimeoutDisconnected')
									: event.code === 4006
										? event.reason || tRef.current('disconnectModal.content.removed')
										: event.code === SFU_DUPLICATE_SESSION_CLOSE_CODE
											? tRef.current('toast.duplicateSessionDisconnected')
											: tRef.current('toast.disconnectedRejoin'),
							type: 'warning',
							autoClose: 5000
						})
					);
					onLeaveRoomRef.current();
					return;
				}

				if (reconnectAllowed) requestReconnect();
			};
		};

		const reconnect = () => {
			if (!canOpenSignaling() || refreshingTokenRef.current || navigator.onLine === false) return;
			sessionToken = signalingTokenRef.current;
			if (tokenRejected || meetTokenNeedsRefresh(sessionToken)) {
				if (tokenRefreshAttempts >= MAX_TOKEN_REFRESH_ATTEMPTS) {
					endCallAfterReconnectFailure();
					return;
				}
				refreshToken(openSignaling);
				return;
			}
			openSignaling();
		};

		const failOverToAnotherSfuOrFail = () => {
			const provideSfuFailover = onSfuFailoverRef.current;
			if (sfuFailoverAttempted || !provideSfuFailover) {
				endCallAfterReconnectFailure();
				return;
			}
			sfuFailoverAttempted = true;
			const failedServerUrl = sessionServerUrl;
			refreshingTokenRef.current = true;
			void withSfuTimeout(
				Promise.resolve().then(() => provideSfuFailover(failedServerUrl)),
				10_000
			)
				.catch(() => undefined)
				.then((next) => {
					if (disposed || !reconnectAllowed) return;
					refreshingTokenRef.current = false;
					const nextToken = next?.token;
					const nextServerUrl = next?.url;
					if (!nextToken || !nextServerUrl || nextServerUrl === failedServerUrl) {
						endCallAfterReconnectFailure();
						return;
					}
					sessionServerUrl = nextServerUrl;
					sessionToken = nextToken;
					signalingTokenRef.current = nextToken;
					tokenRejected = false;
					reconnectAttempts = 0;
					dispatch(isExternalCalling ? voiceActions.setExternalToken(nextToken) : voiceActions.setToken(nextToken));
					reconnect();
				});
		};

		requestReconnect = () => {
			if (disposed || !reconnectAllowed || refreshingTokenRef.current || (wsRef.current && wsRef.current.readyState !== WebSocket.CLOSED))
				return;
			if (weakNetworkRef.current) {
				handleNetworkLoss();
				return;
			}
			beginRecovery();
			if (!canOpenSignaling() || refreshingTokenRef.current || reconnectTimer !== undefined) return;
			if (typeof navigator !== 'undefined' && navigator.onLine === false) {
				return;
			}
			if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
				failOverToAnotherSfuOrFail();
				return;
			}
			const delayMs = sfuReconnectDelay(reconnectAttempts);

			reconnectTimer = setTimeout(() => {
				reconnectTimer = undefined;
				if (navigator.onLine === false || disposed || !reconnectAllowed) return;
				reconnectAttempts += 1;

				reconnect();
			}, delayMs);
		};

		const handleOnline = () => {
			if (disposed || !reconnectAllowed || recoveryExpired()) return;

			if (pcRef.current?.connectionState === 'connected' && wsRef.current?.readyState === WebSocket.OPEN) return;
			restartSession();
		};
		window.addEventListener(WINDOW_EVENTS.online, handleOnline);
		window.addEventListener(WINDOW_EVENTS.offline, handleNetworkLoss);
		removeNetworkListeners = () => {
			window.removeEventListener(WINDOW_EVENTS.online, handleOnline);
			window.removeEventListener(WINDOW_EVENTS.offline, handleNetworkLoss);
		};
		void prepareLocalMedia().finally(() => {
			if (disposed || !reconnectAllowed) return;
			localMediaPreparedRef.current = true;
			setLocalMediaPrepared(true);
			reconnect();
			heartbeatInterval = setInterval(() => {
				const ws = wsRef.current;
				const now = Date.now();
				const muteTimeout = muteSyncRef.current.timedOutRevision(now);
				if (
					ws &&
					((ws.readyState === WebSocket.CONNECTING && now - signalingOpenedAt >= 10_000) ||
						(!joinedRef.current && now - signalingOpenedAt >= 30_000) ||
						now - lastSignalingAt >= 60_000 ||
						muteTimeout !== undefined)
				) {
					handleNetworkLoss();
					return;
				}
				if (ws?.readyState === WebSocket.OPEN) {
					if (now - lastPingAt >= 10_000) {
						lastPingAt = now;
						try {
							ws.send(JSON.stringify({ type: 'ping', timestamp: now }));
						} catch {
							handleNetworkLoss();
						}
					}
					return;
				}
				requestReconnect();
			}, 1000);
		});

		const peerStateById = peerStateByIdRef.current;
		const userIdsByMid = userIdsByMidRef.current;
		const blockedAudioTracks = blockedAudioTracksRef.current;

		return () => {
			disposed = true;
			clearRecoveryDeadline();
			negotiationTimers.forEach(clearTimeout);
			negotiationTimers.clear();
			restartSessionRef.current = () => undefined;
			requestManualRejoinRef.current = () => undefined;
			localMediaPreparedRef.current = false;
			refreshingTokenRef.current = false;
			clearInterval(mediaSyncInterval);
			if (heartbeatInterval) clearInterval(heartbeatInterval);
			if (pendingForcedMuteRef.current !== undefined) {
				window.clearTimeout(pendingForcedMuteRef.current);
				pendingForcedMuteRef.current = undefined;
			}
			clearPushToTalkReleaseTimer();
			clearHoldToTalkReleaseTimer();
			audioSlotReleaseQueue.clear();
			pttAckTracker.reset();
			removeVisibilityListener();
			removeNetworkListeners();
			clearIceRecoveryTimer();
			clearTransportDeadlineTimer();
			if (reconnectTimer !== undefined) clearTimeout(reconnectTimer);
			wsRef.current?.close();
			pcRef.current?.close();
			mezonNsGenerationRef.current++;
			mezonNsPipelineRef.current?.dispose();
			mezonNsPipelineRef.current = null;
			dispatch(voiceActions.setNoiseSuppressionReady(false));
			localStreamRef.current?.getTracks().forEach((track) => {
				if (track !== customVideoTrackRef.current) track.stop();
			});
			stopScreenAnnotationCompositor();
			screenAudioMixerRef.current?.stop();
			screenAudioMixerRef.current = null;
			screenStreamRef.current?.getTracks().forEach((track) => track.stop());
			screenStreamRef.current = null;
			dispatch(voiceActions.setShowScreen(false));
			wsRef.current = null;
			pcRef.current = null;
			joinedRef.current = false;
			localTracksAddedRef.current = false;
			negotiatingRef.current = false;
			pendingOfferRef.current = null;
			peerIdsByMid.clear();
			rolesByMid.clear();
			peerStateById.clear();
			slotAssignmentsRef.current.reset();
			viewportControllerRef.current.resetSession();
			setIsSessionAdmitted(false);
			cameraDemandActiveRef.current = true;
			blockedAudioTracks.clear();
			setAudioPlaybackBlocked(false);
			userIdsByMid.clear();
			retiredMidsRef.current.clear();
			setRemoteMedia(new Map());
			screenKeyframeRecovery.reset();
		};
	}, [
		applyScreenEncodingParams,
		applySfuPeers,
		claimRemoteMid,
		clearHoldToTalkReleaseTimer,
		clearPushToTalkReleaseTimer,
		currentUserId,
		dispatch,
		findUplinkVideoSender,
		getMicrophoneCaptureOptions,
		openPreferredMicrophone,
		getOutgoingAudioTrack,
		getScreenSendTrack,
		isScreenAudioActive,
		releaseScreenAudio,
		routeOutgoingAudio,
		setAudioTrackEnabled,
		sendMute,
		sendPushToTalk,
		syncCameraViewport,
		isExternalCalling,
		joinRole,
		roomId,
		serverUrl,
		screenKeyframeRecovery,
		stopScreenAnnotationCompositor,
		syncRemoteMedia,
		syncSelectedMicrophone
	]);

	const stopLocalScreenCapture = () => {
		stopScreenAnnotationCompositor();
		releaseScreenAudio();
		resetScreenAdaptation();
		const stream = screenStreamRef.current;
		if (!stream) return;
		stream.getTracks().forEach((track) => {
			track.onended = null;
			track.stop();
		});
		screenStreamRef.current = null;
	};

	const stopScreenShare = async () => {
		const pc = pcRef.current;
		if (!pc) return;
		const sender = findUplinkVideoSender('2');
		stopLocalScreenCapture();
		try {
			if (sender) {
				await sender.replaceTrack(null);
				const transceiver = pc.getTransceivers().find((item) => item.sender === sender);
				if (
					!slotAssignmentsRef.current.enabled &&
					transceiver &&
					transceiver.direction !== 'recvonly' &&
					transceiver.direction !== 'inactive'
				) {
					transceiver.direction = 'recvonly';
				}
			}
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Unable to stop screen sharing');
		} finally {
			if (wsRef.current?.readyState === WebSocket.OPEN) {
				wsRef.current.send(JSON.stringify({ type: 'share_screen', active: false }));
			}
			dispatch(voiceActions.setShowScreen(false));
			setLocalPreview(localStreamRef.current || undefined);
		}
	};
	stopScreenShareRef.current = stopScreenShare;

	const toggleScreenShare = async () => {
		const pc = pcRef.current;
		if (!pc) return;
		if (screenStreamRef.current || screenSharing) {
			await stopScreenShare();
			return;
		}
		const sender = findUplinkVideoSender('2');
		let stream: MediaStream | undefined;
		let audioContext: AudioContext | null = null;
		resetScreenAdaptation();
		try {
			if (joinRole === 'speaker') {
				audioContext = new AudioContext({ latencyHint: 'interactive' });
			}
			const CaptureControllerConstructor = (window as typeof window & { CaptureController?: new () => ScreenCaptureController })
				.CaptureController;
			const captureController = CaptureControllerConstructor ? new CaptureControllerConstructor() : undefined;
			stream = await navigator.mediaDevices.getDisplayMedia({
				video: getScreenShareConstraints(screenShareModeRef.current),
				audio:
					joinRole === 'speaker'
						? {
								echoCancellation: false,
								noiseSuppression: false,
								autoGainControl: false,
								suppressLocalAudioPlayback: false,
								restrictOwnAudio: true
							}
						: false,
				...(joinRole === 'speaker' ? { systemAudio: 'include' } : {}),
				...(captureController ? { controller: captureController } : {})
			} as DisplayMediaStreamOptions);
			try {
				captureController?.setFocusBehavior('focus-capturing-application');
			} catch {} // eslint-disable-line no-empty
			window.focus();
			const track = stream.getVideoTracks()[0];
			if (!track) throw new Error('Unable to get the screen track');
			track.contentHint = SCREEN_SHARE_PROFILES[screenShareModeRef.current].contentHint;
			if (sender) {
				await sender.replaceTrack(track);
				const transceiver =
					pc.getTransceivers().find((item) => item.sender === sender) || pc.getTransceivers().find((item) => item.mid === '2');
				if (transceiver && transceiver.direction !== 'sendonly' && transceiver.direction !== 'sendrecv') {
					transceiver.direction = 'sendonly';
				}
				if (transceiver) forceVideoCodec(transceiver, SCREEN_CODEC);
				await applyScreenEncodingParams(sender);
			}
			const screenAudioTrack = stream.getAudioTracks()[0];
			if (audioContext && screenAudioTrack) {
				screenAudioMixerRef.current = new ScreenAudioMixer(audioContext, screenAudioTrack);
				const localAudio = localStreamRef.current?.getAudioTracks()[0];
				const audioTransceiver = pc.getTransceivers().find((item) => item.mid === '0');
				if (audioTransceiver) {
					await audioTransceiver.sender.replaceTrack(
						routeOutgoingAudio(desiredMediaRef.current.microphoneEnabled ? getOutgoingAudioTrack(localAudio) : null)
					);
					if (audioTransceiver.direction === 'recvonly' || audioTransceiver.direction === 'inactive') {
						audioTransceiver.direction = 'sendonly';
					}
				}
				sendMute(reportedMute(!desiredMediaRef.current.microphoneEnabled, isScreenAudioActive()));
			} else if (audioContext) {
				void Promise.resolve(audioContext.close()).catch(() => undefined);
			}
			screenStreamRef.current = stream;
			dispatch(voiceActions.setShowScreen(true));
			callPip.onShareStarted(capturesFullDisplay(track));
			if (wsRef.current?.readyState === WebSocket.OPEN) {
				wsRef.current.send(JSON.stringify({ type: 'share_screen', active: true }));
			}
			track.onended = () => void toggleScreenShare();
		} catch (cause) {
			if (!releaseScreenAudio() && audioContext) {
				void Promise.resolve(audioContext.close()).catch(() => undefined);
			}
			stream?.getTracks().forEach((captureTrack) => captureTrack.stop());
			dispatch(voiceActions.setShowScreen(false));
			if (cause instanceof DOMException && cause.name === 'NotReadableError') setError(t('screenShareCaptureFailed'));
			else setError(cause instanceof Error ? cause.message : 'Unable to share the screen');
		}
	};

	const setPushToTalk = useCallback(
		async (active: boolean) => {
			if (joinRole !== 'audience') return;
			if (active && microphonePermissionStateRef.current !== 'granted' && !(await ensureMediaPermission('microphone'))) {
				pushToTalkRequestedRef.current = false;
				return;
			}
			const wasDraining = pushToTalkDrainingRef.current;
			if (active) {
				clearPushToTalkReleaseTimer();
			}
			pushToTalkRequestedRef.current = active;
			if (!active) {
				if (wasDraining || pushToTalkReleaseTimerRef.current !== undefined) return;
				if (!pushToTalkActiveRef.current) return;
				pushToTalkDrainingRef.current = true;
				const releaseEpoch = connectionEpochRef.current;
				pushToTalkReleaseTimerRef.current = window.setTimeout(() => {
					pushToTalkReleaseTimerRef.current = undefined;
					void finalizePushToTalkRelease(releaseEpoch);
				}, PTT_RELEASE_TAIL_MS);
				return;
			}
			const epoch = connectionEpochRef.current;
			const isCurrent = () =>
				localMediaPreparedRef.current && connectionEpochRef.current === epoch && pushToTalkRequestedRef.current === active;
			let audioTrack = localStreamRef.current?.getAudioTracks()[0];
			const existingAudioTransceiver = pcRef.current
				?.getTransceivers()
				.find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
			if (
				wasDraining &&
				!microphonePermissionRevokedRef.current &&
				audioTrack?.readyState === 'live' &&
				!audioTrack.muted &&
				existingAudioTransceiver?.sender.track &&
				wsRef.current?.readyState === WebSocket.OPEN
			) {
				setAudioTrackEnabled(audioTrack, true);
				pushToTalkActiveRef.current = true;
				setPushToTalkActive(true);
				return;
			}
			if (!wasDraining && pushToTalkActiveRef.current) return;
			if (microphonePermissionRevokedRef.current || audioTrack?.readyState !== 'live' || audioTrack.muted) {
				try {
					const usingMezonNsCapture = noiseSuppressionEnabledRef.current && !mezonNsUnavailableRef.current;
					const stream = await openPreferredMicrophone(getMicrophoneCaptureOptions(), false);
					if (!isCurrent()) {
						stream.getTracks().forEach((track) => track.stop());
						return;
					}
					const nextAudioTrack = stream.getAudioTracks()[0];
					if (!nextAudioTrack) return;
					microphoneCaptureModeRef.current.set(nextAudioTrack, usingMezonNsCapture ? 'mezon-ns' : 'native');
					const localStream = localStreamRef.current || new MediaStream();
					localStream.getAudioTracks().forEach((track) => {
						localStream.removeTrack(track);
						track.stop();
					});
					localStream.addTrack(nextAudioTrack);
					localStreamRef.current = localStream;
					audioTrack = nextAudioTrack;
					microphonePermissionRevokedRef.current = false;
					setLocalAudioTrack(nextAudioTrack);
					syncSelectedMicrophone(nextAudioTrack);
					setLocalPreview(new MediaStream(localStream.getTracks()));
				} catch (cause) {
					if (!reportMediaAccessError('microphone', cause)) {
						setError(cause instanceof Error ? cause.message : 'Unable to access microphone');
					}
					return;
				}
			}
			const audioTransceiver = pcRef.current?.getTransceivers().find((item) => item.mid === '0' || item.receiver.track.kind === 'audio');
			if (audioTrack) {
				if (!audioTransceiver) {
					setError('Audio sender is not negotiated');
					return;
				}
				await audioTransceiver.sender.replaceTrack(getOutgoingAudioTrack(audioTrack));
				if (audioTransceiver.direction !== 'sendonly' && audioTransceiver.direction !== 'sendrecv') {
					audioTransceiver.direction = 'sendonly';
				}
			}
			if (!isCurrent()) return;
			if (audioTrack) setAudioTrackEnabled(audioTrack, true);
			pushToTalkActiveRef.current = true;
			setPushToTalkActive(true);
			if (wsRef.current?.readyState === WebSocket.OPEN) {
				sendMute(reportedMute(false, isScreenAudioActive()));
				sendPushToTalk(wsRef.current, true);
			}
		},
		[
			clearPushToTalkReleaseTimer,
			finalizePushToTalkRelease,
			getMicrophoneCaptureOptions,
			getOutgoingAudioTrack,
			isScreenAudioActive,
			joinRole,
			openPreferredMicrophone,
			setAudioTrackEnabled,
			sendMute,
			sendPushToTalk,
			syncSelectedMicrophone
		]
	);

	const releaseHoldToTalk = useCallback(
		(immediate = false) => {
			if (immediate) {
				clearHoldToTalkReleaseTimer();
				if (!holdToTalkRef.current) return;
				holdToTalkRef.current = false;
				dispatch(voiceActions.setShowMicrophone(false));
				return;
			}
			if (!holdToTalkRef.current || holdToTalkReleaseTimerRef.current !== undefined) return;
			holdToTalkReleaseTimerRef.current = window.setTimeout(() => {
				holdToTalkReleaseTimerRef.current = undefined;
				if (!holdToTalkRef.current) return;
				holdToTalkRef.current = false;
				dispatch(voiceActions.setShowMicrophone(false));
			}, HOLD_TO_TALK_RELEASE_TAIL_MS);
		},
		[clearHoldToTalkReleaseTimer, dispatch]
	);

	const setPushToTalkRef = useRef(setPushToTalk);
	setPushToTalkRef.current = setPushToTalk;

	useEffect(() => {
		const isTyping = (target: EventTarget | null, ignoreCheckbox = false) => {
			const el = target as HTMLElement | null;
			if (!el || typeof el.tagName !== 'string') return false;
			if (ignoreCheckbox && el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox') return false;
			return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (isSelfMuteShortcut(event)) {
				if (isTyping(event.target, true) || isTyping(document.activeElement, true)) return;
				if (event.repeat || joinRole === 'audience') return;
				event.preventDefault();
				clearHoldToTalkReleaseTimer();
				holdToTalkRef.current = false;
				runSelfMuteShortcut(
					microphoneEnabledRef.current,
					() => dispatch(voiceActions.setShowMicrophone(false)),
					() => void handleRequestMicrophonePermission()
				);
				return;
			}
			if (event.code !== 'Space' || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
			if (isTyping(event.target) || isTyping(document.activeElement)) return;
			if ((event.target as HTMLElement | null)?.closest?.('[role="dialog"]')) return;
			event.preventDefault();
			if (joinRole === 'audience') {
				void setPushToTalkRef.current(true);
				return;
			}
			clearHoldToTalkReleaseTimer();
			if (holdToTalkRef.current || microphoneEnabledRef.current) return;
			if (microphonePermissionStateRef.current !== 'granted') {
				void ensureMediaPermission('microphone');
				return;
			}
			holdToTalkRef.current = true;
			dispatch(voiceActions.setShowMicrophone(true));
		};
		const onKeyUp = (event: KeyboardEvent) => {
			if (event.code !== 'Space') return;
			if (joinRole === 'audience') {
				void setPushToTalkRef.current(false);
				return;
			}
			if (holdToTalkRef.current) event.preventDefault();
			releaseHoldToTalk();
		};
		const onBlur = () => {
			if (joinRole === 'audience') {
				void setPushToTalkRef.current(false);
				return;
			}
			releaseHoldToTalk();
		};
		window.addEventListener(WINDOW_EVENTS.keyDown, onKeyDown);
		window.addEventListener(WINDOW_EVENTS.keyUp, onKeyUp);
		window.addEventListener(WINDOW_EVENTS.blur, onBlur);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);
			window.removeEventListener('blur', onBlur);
			releaseHoldToTalk(true);
		};
	}, [clearHoldToTalkReleaseTimer, dispatch, handleRequestMicrophonePermission, joinRole, releaseHoldToTalk]);

	useEffect(() => {
		if (joinRole === 'audience' && hasMicrophoneAccess === false) {
			microphonePermissionRevokedRef.current = true;
			pushToTalkRequestedRef.current = false;
			if (pushToTalkActiveRef.current || pushToTalkDrainingRef.current) {
				void finalizePushToTalkRelease(connectionEpochRef.current);
			}
		}
	}, [finalizePushToTalkRelease, hasMicrophoneAccess, joinRole]);

	useEffect(() => {
		if (joinRole !== 'audience') return;
		const handleExternalPushToTalk = (event: Event) => {
			const { active } = (event as CustomEvent<{ active?: boolean }>).detail || {};
			if (typeof active === 'boolean') void setPushToTalk(active);
		};
		window.addEventListener(WINDOW_EVENTS.mezonSfuPushToTalk, handleExternalPushToTalk);
		return () => window.removeEventListener(WINDOW_EVENTS.mezonSfuPushToTalk, handleExternalPushToTalk);
	}, [joinRole, setPushToTalk]);

	useEffect(() => {
		window.dispatchEvent(new CustomEvent(WINDOW_EVENTS.mezonSfuPushToTalkChanged, { detail: { active: pushToTalkActive } }));
	}, [pushToTalkActive]);

	const participants = useMemo(() => getRemoteParticipants(remoteMedia.values(), selfPeerId), [remoteMedia, selfPeerId]);

	useEffect(() => {
		if (isExternalCalling || isPrivateVoice) {
			clearCappRemoteVideoState(roomId ?? undefined);
			return;
		}
		const entries: CappLiveRemoteVideoEntry[] = [];
		for (const participant of participants) {
			const peerKey = participant.peerId || participant.userId || participant.id;
			if (!peerKey) continue;
			const displayName = participant.username || 'Participant';
			if (participant.video || participant.cameraActive) {
				const camEnabled = participant.cameraActive !== false && participant.video?.readyState === 'live' && !participant.video.muted;
				entries.push({
					peerKey,
					displayName,
					source: 'camera',
					enabled: camEnabled,
					muted: !camEnabled,
					track: participant.video ?? null
				});
			}
			if (isRemoteScreenSharing(participant) && participant.screen) {
				entries.push({
					peerKey,
					displayName,
					source: 'screen',
					enabled: true,
					muted: false,
					track: participant.screen
				});
			}
		}
		publishCappRemoteVideoState({
			callActive: connectionState === 'connected',
			roomId: roomId ?? null,
			clanId: activeClanId || null,
			entries
		});
	}, [activeClanId, connectionState, isExternalCalling, isPrivateVoice, participants, roomId]);

	useEffect(() => {
		return () => {
			clearCappRemoteVideoState(roomId ?? undefined);
		};
	}, [roomId]);
	const unnamedParticipantIds = useMemo(
		() => getUnnamedVoiceParticipantIds(participants, currentUserId, process.env.NX_VOICE_AGENT_ID),
		[currentUserId, participants]
	);
	useEnsureClanMembers(activeClanId, unnamedParticipantIds, !isExternalCalling);
	const agentInRoom = useMemo(
		() =>
			participants.some((participant) => participant.userId === process.env.NX_VOICE_AGENT_ID) ||
			channelVoiceMembers.some((member) => member.user_id === process.env.NX_VOICE_AGENT_ID),
		[channelVoiceMembers, participants]
	);

	const activeCameraCount = useMemo(() => {
		const remoteCameras = participants.filter(
			(participant) => participant.cameraActive !== false && participant.video?.readyState === 'live' && !participant.video.muted
		).length;
		return countRoomActiveCameras({
			viewportEnabled: viewportControllerRef.current.enabled,
			peersById: peerStateByIdRef.current,
			selfPeerId,
			subscribedRemoteCameraCount: remoteCameras,
			localCameraEnabled: cameraEnabled
		});
	}, [cameraEnabled, participants, selfPeerId]);

	useEffect(() => {
		const currentTier = cameraQualityTierRef.current;
		const countTier = resolveCameraTier(activeCameraCount, cameraCountTierRef.current);
		const nextTier = cameraUplinkLimited ? Math.min(countTier + 1, CAMERA_TIERS.length - 1) : countTier;
		if (nextTier === currentTier) {
			cameraCountTierRef.current = countTier;
			return;
		}
		const timer = setTimeout(
			() => {
				void (async () => {
					const cameraTrack = cameraTrackRef.current;
					if (cameraTrack?.readyState === 'live') await cameraTrack.applyConstraints(getCameraConstraints(nextTier)).catch(() => undefined);
					if (pcRef.current) await applyVideoEncodingParams(pcRef.current, nextTier, cameraDemandActiveRef.current);
					cameraCountTierRef.current = countTier;
					cameraQualityTierRef.current = nextTier;
				})().catch(() => undefined);
			},
			nextTier > currentTier ? CAMERA_TIER_DOWNGRADE_MS : CAMERA_TIER_UPGRADE_MS
		);
		return () => clearTimeout(timer);
	}, [activeCameraCount, cameraUplinkLimited]);

	const handleParticipantAction = useCallback(
		async (action: 'mute' | 'kick', participantId: string) => {
			const response = await dispatch(
				(action === 'mute' ? voiceActions.muteVoiceMember : voiceActions.kickVoiceMember)({ user_id: participantId })
			).unwrap();
			const message = response?.message;
			const actionToken =
				typeof message === 'string'
					? message
					: message && typeof message === 'object'
						? new TextDecoder().decode(
								message instanceof Uint8Array ? message : Uint8Array.from(Object.values(message as Record<string, number>))
							)
						: undefined;
			if (!actionToken) throw new Error(`The ${action} API did not return an SFU action token`);

			const ws = wsRef.current;
			if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('SFU signaling is not connected');
			ws.send(JSON.stringify({ type: 'participant_action', token: actionToken }));
		},
		[dispatch]
	);
	const handleParticipantContextMenu = useCallback(
		(event: ReactMouseEvent<HTMLElement>, participantUserId?: string) => {
			if (!participantUserId || participantUserId === currentUserId) return;
			event.preventDefault();
			event.stopPropagation();
			const menuWidth = 220;
			const menuHeight = 260;
			dispatch(
				voiceActions.openVoiceContextMenu({
					participantId: participantUserId,
					position: {
						x: Math.min(event.clientX, window.innerWidth - menuWidth),
						y: Math.min(event.clientY, window.innerHeight - menuHeight)
					}
				})
			);
		},
		[currentUserId, dispatch]
	);
	const participantCount = Math.max(roomParticipantCount, participants.length + 1);
	const microphones = devices.filter((device) => device.kind === 'audioinput');
	const cameras = devices.filter((device) => device.kind === 'videoinput');
	const speakers = devices.filter((device) => device.kind === 'audiooutput');
	const { sendEmojiReaction: sendMezonEmojiReaction, sendSoundReaction: sendMezonSoundReaction } = useSendReaction();
	const sendEmojiReaction = (emojiId: string, emoji: string) => {
		sendMezonEmojiReaction(emoji, emojiId);
	};
	const sendSoundReaction = (soundId: string, soundUrl: string) => {
		sendMezonSoundReaction(soundUrl || soundId);
		setShowSoundPanel(false);
	};
	const getParticipantProfile = useCallback(
		(participant: RemoteMedia) => {
			const member = participant.userId ? clanMembers[participant.userId] : undefined;
			const voiceMember = participant.userId ? channelVoiceMembers.find((vm) => vm.user_id === participant.userId) : undefined;
			return {
				displayName:
					getNameForPrioritize(member?.clan_nick, member?.user?.display_name, member?.user?.username) ||
					voiceMember?.user_name?.trim() ||
					participant.username ||
					participant.userId ||
					GUEST_NAME,
				avatar: getAvatarForPrioritize(member?.clan_avatar, member?.user?.avatar_url) || voiceMember?.user_avatar || participant.avatar || ''
			};
		},
		[channelVoiceMembers, clanMembers]
	);
	const localClanProfile = useAppSelector((state) =>
		!isExternalCalling && activeClanId && currentUserId ? selectUserClanProfileByClanID(activeClanId, currentUserId)(state) : undefined
	);
	const localClanMember = currentUserId ? clanMembers[currentUserId] : undefined;
	const localUser = localClanMember?.user ?? userProfile?.user;
	const localDisplayName =
		username ||
		getNameForPrioritize(localClanMember?.clan_nick || localClanProfile?.nick_name, localUser?.display_name, localUser?.username) ||
		currentUserId ||
		GUEST_NAME;

	const localAvatar = getAvatarForPrioritize(localClanMember?.clan_avatar || localClanProfile?.avatar, localUser?.avatar_url);
	const handleIncomingRoomComment = useCallback(
		(message: SignalMessage) => {
			if (!message.message || !activeClanId || activeClanId === '0' || !message.user_id) return;
			const parsed = parseRoomComment(message.message);
			if (!parsed) return;
			const senderId = message.user_id.trim();
			const state = getStore().getState();
			const clanRoster = selectClanMemberByClanId(state, activeClanId);
			const rosterLoaded = isClanRosterLoaded(clanRoster);
			const rosterCapped = selectClanRosterCapped(state, activeClanId);
			const clanMember = selectMemberByIdAndClanId(state, activeClanId, senderId);
			if (!canAcceptLiveCommentSender({ userId: senderId, inClanRoster: Boolean(clanMember), rosterLoaded, rosterCapped })) return;
			const account = selectAllAccount(state);
			const fallbackMember = clanMember
				? null
				: (findMemberInAnyLoadedClan(getUsersClanState(state)?.byClans, senderId, activeClanId) ??
					(account?.user?.id === senderId ? { user: account.user } : null));
			const voiceMember = clanMember ? undefined : channelVoiceMembers.find((vm) => vm.user_id === senderId);
			const participant = clanMember ? undefined : participants.find((item) => item.userId === senderId);
			const participantProfile = participant ? getParticipantProfile(participant) : undefined;
			const fallbackName = voiceMember?.user_name?.trim() || participantProfile?.displayName;
			const fallbackAvatar = voiceMember?.user_avatar || participantProfile?.avatar;
			const sender = resolveLiveCommentSender({
				userId: senderId,
				clanMember,
				rosterLoaded,
				rosterCapped,
				fallbackMember,
				fallbackName,
				fallbackAvatar
			});
			if (!sender) return;
			addLiveComment({
				senderId: sender.userId,
				name: sender.name,
				avatar: sender.avatar,
				content: parsed.content,
				timestamp: parsed.timestamp
			});
		},
		[activeClanId, addLiveComment, channelVoiceMembers, getParticipantProfile, participants]
	);
	handleIncomingRoomCommentRef.current = handleIncomingRoomComment;
	const presentUserIds = useMemo(
		() => [currentUserId, ...participants.map((participant) => participant.userId)].filter((id): id is string => !!id),
		[currentUserId, participants]
	);
	const breakoutCallParticipants = useMemo<BreakoutParticipantItem[]>(() => {
		const seen = new Set<string>();
		const out: BreakoutParticipantItem[] = [];
		for (const participant of participants) {
			const uid = participant.userId;
			if (!uid || uid === '0' || uid === currentUserId || seen.has(uid) || participant.username === AGENT_DISPLAY_NAME) {
				continue;
			}
			seen.add(uid);
			const profile = getParticipantProfile(participant);
			out.push({
				userId: uid,
				displayName: profile.displayName,
				avatarUrl: profile.avatar || undefined
			});
		}
		for (const vm of channelVoiceMembers) {
			const uid = vm.user_id;
			if (!uid || uid === '0' || uid === currentUserId || seen.has(uid)) {
				continue;
			}
			seen.add(uid);
			const member = clanMembers[uid];
			const displayName =
				getNameForPrioritize(member?.clan_nick, member?.user?.display_name, member?.user?.username) || vm.user_name?.trim() || uid;
			const avatarUrl = getAvatarForPrioritize(member?.clan_avatar, member?.user?.avatar_url) || vm.user_avatar || undefined;
			out.push({
				userId: uid,
				displayName,
				avatarUrl
			});
		}
		return out;
	}, [channelVoiceMembers, clanMembers, currentUserId, getParticipantProfile, participants]);
	const resolveRecorderName = useCallback(
		(userId: string) => {
			if (userId === currentUserId) return localDisplayName;
			const participant = participants.find((item) => item.userId === userId);
			return participant ? getParticipantProfile(participant).displayName : userId;
		},
		[currentUserId, getParticipantProfile, localDisplayName, participants]
	);

	const isLocalAudioEnabled = joinRole === 'audience' ? pushToTalkActive : microphoneEnabled;
	const outgoingLocalAudioTrack = getOutgoingAudioTrack(localAudioTrack) || undefined;
	const speakingMap = useParticipantsSpeakingMap(outgoingLocalAudioTrack, isLocalAudioEnabled, participants, callPip.pipWindow, pcRef);
	const speakingMapRef = useRef(speakingMap);
	speakingMapRef.current = speakingMap;
	const localSpeaking = isLocalAudioEnabled ? (speakingMap.get('local')?.speaking ?? false) : false;
	const conferenceTiles: Array<{
		id: string;
		participantId: string;
		peerId?: string;
		contextMenuUserId?: string;
		isScreen: boolean;
		hasVideo: boolean;
		displayName: string;
		avatar?: string;
		content: ReactNode;
	}> = [];
	conferenceTiles.push({
		id: 'local-camera',
		participantId: 'local',
		isScreen: false,
		hasVideo: Boolean(joinRole === 'speaker' && localPreview && cameraEnabled),
		displayName: localDisplayName,
		avatar: localAvatar,
		content: (
			<AvatarFrameArea speaking={localSpeaking} className={getParticipantTileFrameClass(localSpeaking)}>
				{joinRole === 'speaker' && localPreview && cameraEnabled ? (
					<SfuVideo stream={localPreview} muted mirrored />
				) : (
					<div className="mz-sfu-tile-inner flex h-full items-center justify-center bg-[#5d5f66]">
						<UserAvatarFrame userId={currentUserId}>
							<AvatarImage
								username={localDisplayName}
								alt={localDisplayName}
								src={localAvatar}
								srcImgProxy={
									localAvatar ? createImgproxyUrl(localAvatar, { width: 100, height: 100, resizeType: 'fill-down' }) : undefined
								}
								className="!h-20 !w-20 !min-h-20 !min-w-20"
							/>
						</UserAvatarFrame>
					</div>
				)}
				<div className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] min-w-0 items-center gap-1 rounded-md bg-[#00000080] p-[5px] text-sm">
					{!isLocalAudioEnabled ? <MezonIcon icon={MzIcons16.mzMicOff} className="shrink-0 text-white" /> : null}
					<span className="truncate whitespace-nowrap py-0.5">{localDisplayName}</span>
					<ProNameBadge userId={currentUserId} onDark />
				</div>
				{joinRole === 'audience' && (
					<span className="absolute right-2 top-2 rounded-md bg-[#00000080] p-[5px] text-xs text-white">Audience</span>
				)}
			</AvatarFrameArea>
		)
	});
	if (joinRole === 'speaker' && screenSharing && screenStreamRef.current) {
		conferenceTiles.push({
			id: 'local-screen',
			participantId: 'local',
			isScreen: true,
			hasVideo: true,
			displayName: localDisplayName,
			avatar: localAvatar,
			content: (
				<div className="relative aspect-video overflow-hidden rounded-xl border-2 border-transparent bg-[#5d5f66]">
					<SfuVideo stream={screenStreamRef.current} muted fit="contain" />
					<div className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] min-w-0 items-center gap-1 rounded-md bg-[#00000080] p-[5px] text-sm">
						<MezonIcon icon={MzIcons16.mzScreenShare} className="shrink-0" />
						<span className="truncate whitespace-nowrap py-0.5">{t('usernameScreen', { username: localDisplayName })}</span>
					</div>
				</div>
			)
		});
	}
	participants.forEach((participant) => {
		const profile = getParticipantProfile(participant);
		const participantSpeaking = speakingMap.get(participant.id)?.speaking ?? false;
		const isAgent = participant.userId === process.env.NX_VOICE_AGENT_ID;
		const displayName = isAgent ? AGENT_DISPLAY_NAME : profile.displayName;
		const avatar = isAgent ? AGENT_AVATAR : profile.avatar || participant?.avatar;
		conferenceTiles.push({
			id: `${participant.id}-camera`,
			participantId: participant.id,
			peerId: participant.peerId,
			contextMenuUserId: participant.userId,
			isScreen: false,
			hasVideo: participant.video?.readyState === 'live' && !participant.video.muted && participant.cameraActive !== false,
			displayName,
			avatar,
			content: (
				<SfuParticipantTile
					participant={participant}
					displayName={displayName}
					avatar={avatar}
					speaking={participantSpeaking}
					locallyMuted={participant.userId ? mutedParticipantIds.has(participant.userId) : false}
				/>
			)
		});
		if (isRemoteScreenSharing(participant)) {
			conferenceTiles.push({
				id: `${participant.id}-screen`,
				participantId: participant.id,
				peerId: participant.peerId,
				contextMenuUserId: participant.userId,
				isScreen: true,
				hasVideo: true,
				displayName: profile.displayName,
				avatar: profile.avatar,
				content: <SfuScreenShareTile participant={participant} displayName={profile.displayName} recovery={screenKeyframeRecovery} />
			});
		}
	});

	const tilesById = new Map(conferenceTiles.map((tile) => [tile.id, tile]));
	const existingTileIds = new Set(conferenceTiles.map((tile) => tile.id));
	const retainedTileIds = gridTileOrderRef.current.filter((id) => existingTileIds.has(id));
	const retainedTileIdSet = new Set(retainedTileIds);
	const newScreenTileIds = conferenceTiles.filter((tile) => tile.isScreen && !retainedTileIdSet.has(tile.id)).map((tile) => tile.id);
	const newCameraTileIds = conferenceTiles.filter((tile) => !tile.isScreen && !retainedTileIdSet.has(tile.id)).map((tile) => tile.id);
	gridTileOrderRef.current = [...newScreenTileIds, ...retainedTileIds, ...newCameraTileIds];
	const retainedFocusTileIds = focusTileOrderRef.current.filter((id) => existingTileIds.has(id));
	const retainedFocusTileIdSet = new Set(retainedFocusTileIds);
	const newFocusScreenTileIds = conferenceTiles.filter((tile) => tile.isScreen && !retainedFocusTileIdSet.has(tile.id)).map((tile) => tile.id);
	const newFocusCameraTileIds = conferenceTiles.filter((tile) => !tile.isScreen && !retainedFocusTileIdSet.has(tile.id)).map((tile) => tile.id);
	focusTileOrderRef.current = [...newFocusScreenTileIds, ...retainedFocusTileIds, ...newFocusCameraTileIds];

	const activeSpeakerId = Array.from(speakingMap.entries())
		.filter(([, info]) => info.speaking)
		.sort(([, a], [, b]) => b.lastSpokeAt - a.lastSpokeAt)[0]?.[0];
	const preferredFocusTrack = conferenceTiles.find((tile) => tile.id.endsWith('-screen'))?.id || conferenceTiles[0]?.id;
	const hasPinnedTrack = conferenceTiles.some((tile) => tile.id === pinnedTrackId);
	const activePinnedTrackId = hasPinnedTrack
		? pinnedTrackId
		: conferenceTiles.some((tile) => tile.id === autoFocusedTrackId)
			? autoFocusedTrackId
			: preferredFocusTrack;
	const startScreenAnnotation = useCallback(
		async (session: ScreenDrawSession) => {
			const track = screenStreamRef.current?.getVideoTracks()[0];
			const sender = findUplinkVideoSender('2');
			if (track?.readyState !== 'live' || !sender || screenAnnotationRef.current) return false;
			let compositor: ScreenAnnotationCompositor | undefined;
			try {
				compositor = new ScreenAnnotationCompositor(track, session);
				await sender.replaceTrack(compositor.track);
			} catch (cause) {
				compositor?.stop();
				setError(cause instanceof Error ? cause.message : 'Unable to annotate the screen share');
				return false;
			}
			if (screenStreamRef.current?.getVideoTracks()[0] !== track) {
				compositor.stop();
				return false;
			}
			screenAnnotationRef.current = compositor;
			return true;
		},
		[findUplinkVideoSender]
	);
	const stopScreenAnnotation = useCallback(async () => {
		const compositor = screenAnnotationRef.current;
		if (!compositor) return;
		screenAnnotationRef.current = null;
		const track = screenStreamRef.current?.getVideoTracks()[0];
		const sender = findUplinkVideoSender('2');
		try {
			if (sender?.track === compositor.track) await sender.replaceTrack(track?.readyState === 'live' ? track : null);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : 'Unable to stop annotating the screen share');
		} finally {
			compositor.stop();
		}
	}, [findUplinkVideoSender]);
	const focusScreenTile = useCallback((tileId: string) => {
		setPinnedTrackId(tileId);
		setIsGridView(false);
	}, []);
	const screenDraw = useScreenDraw({
		screenTileIds: conferenceTiles.filter((tile) => tile.isScreen).map((tile) => tile.id),
		localScreenTileId: tilesById.has('local-screen') ? 'local-screen' : undefined,
		focusTile: focusScreenTile,
		startBroadcast: startScreenAnnotation,
		stopBroadcast: stopScreenAnnotation
	});
	const screenDrawSession = screenDraw.session;
	const recordingTiles = useMemo<RecordingSceneTile[]>(() => {
		const sceneTiles: RecordingSceneTile[] = [
			{
				key: 'local-camera',
				participantId: 'local',
				label: localDisplayName,
				avatarUrl: localAvatar || null,
				videoTrack: joinRole === 'speaker' && cameraEnabled ? (localPreview?.getVideoTracks()[0] ?? null) : null,
				isScreenShare: false,
				focused: activePinnedTrackId === 'local-camera',
				speaking: localSpeaking
			}
		];

		if (joinRole === 'speaker' && screenSharing && screenStreamRef.current) {
			sceneTiles.push({
				key: 'local-screen',
				participantId: 'local',
				label: t('usernameScreen', { username: localDisplayName }),
				avatarUrl: localAvatar || null,
				videoTrack: screenDrawSession ? getScreenSendTrack() : (screenStreamRef.current.getVideoTracks()[0] ?? null),
				isScreenShare: true,
				focused: activePinnedTrackId === 'local-screen',
				speaking: localSpeaking
			});
		}

		participants.forEach((participant) => {
			const profile = getParticipantProfile(participant);
			const participantSpeaking = speakingMap.get(participant.id)?.speaking ?? false;
			sceneTiles.push({
				key: `${participant.id}-camera`,
				participantId: participant.id,
				label: profile.displayName,
				avatarUrl: profile.avatar || null,
				videoTrack: participant.video?.readyState === 'live' && participant.cameraActive !== false ? participant.video : null,
				isScreenShare: false,
				focused: activePinnedTrackId === `${participant.id}-camera`,
				speaking: participantSpeaking
			});
			if (isRemoteScreenSharing(participant)) {
				sceneTiles.push({
					key: `${participant.id}-screen`,
					participantId: participant.id,
					label: t('usernameScreen', { username: profile.displayName }),
					avatarUrl: profile.avatar || null,
					videoTrack: participant.screen ?? null,
					isScreenShare: true,
					focused: activePinnedTrackId === `${participant.id}-screen`,
					speaking: participantSpeaking
				});
			}
		});

		return sceneTiles;
	}, [
		activePinnedTrackId,
		cameraEnabled,
		getParticipantProfile,
		getScreenSendTrack,
		joinRole,
		localAvatar,
		localDisplayName,
		localPreview,
		localSpeaking,
		participants,
		screenDrawSession,
		screenSharing,
		speakingMap,
		t
	]);
	const recordingCameraPeerIds = useMemo(() => {
		if (!isLocalRecording) return [] as string[];
		const peerIdByParticipantId = new Map<string, string>();
		for (const participant of participants) {
			if (participant.peerId) peerIdByParticipantId.set(participant.id, participant.peerId);
		}
		return collectRemoteCameraPeerIds(
			selectRecordingTiles(recordingTiles).map((tile) => ({
				id: tile.key,
				peerId: peerIdByParticipantId.get(tile.participantId),
				isScreen: tile.isScreenShare
			}))
		);
	}, [isLocalRecording, participants, recordingTiles]);
	const recordingAudioSources = useMemo<RecordingAudioSource[]>(() => {
		const sources: RecordingAudioSource[] = [];
		if (isLocalAudioEnabled && outgoingLocalAudioTrack?.readyState === 'live') {
			sources.push({ key: 'local-audio', track: outgoingLocalAudioTrack });
		}
		participants.forEach((participant) => {
			if (participant.audio?.readyState === 'live' && !participant.isMute) {
				sources.push({ key: `${participant.id}-audio`, track: participant.audio });
			}
		});
		return sources;
	}, [isLocalAudioEnabled, outgoingLocalAudioTrack, participants]);
	useSfuCallRecorder({ tiles: recordingTiles, audioSources: recordingAudioSources });
	useRecordingBroadcast();
	const isCallInPip = callPip.pipWindow !== null && conferenceTiles.some((tile) => tile.isScreen);
	const gridLayout = useSfuGridLayout(gridElRef, conferenceTiles.length, isGridView && !isCallInPip);

	if (isGridView && activeSpeakerId && gridLayout.maxTiles > 0) {
		const activeSpeakerIndex = gridTileOrderRef.current.findIndex((id) => tilesById.get(id)?.participantId === activeSpeakerId);
		const firstPageCapacity = Math.max(1, gridLayout.maxTiles);
		if (activeSpeakerIndex >= firstPageCapacity) {
			const replacementIndex = firstPageCapacity - 1;
			[gridTileOrderRef.current[replacementIndex], gridTileOrderRef.current[activeSpeakerIndex]] = [
				gridTileOrderRef.current[activeSpeakerIndex],
				gridTileOrderRef.current[replacementIndex]
			];
		}
	}

	const orderedConferenceTiles = gridTileOrderRef.current.map((id) => tilesById.get(id)).filter(Boolean) as typeof conferenceTiles;
	const focusConferenceTiles = focusTileOrderRef.current.map((id) => tilesById.get(id)).filter(Boolean) as typeof conferenceTiles;
	const pinnedTile = activePinnedTrackId ? tilesById.get(activePinnedTrackId) : undefined;
	const isPopoutTrackAvailable = !popoutTrackId || conferenceTiles.some((tile) => tile.id === popoutTrackId);
	const activeSpeakerTileId = focusConferenceTiles.find((tile) => tile.participantId === activeSpeakerId)?.id;
	const gridPagination = useSfuPagination(gridLayout.maxTiles, orderedConferenceTiles);
	const popoutTile = isPopoutOpen && popoutTrackId ? tilesById.get(popoutTrackId) : undefined;
	const popoutCameraPeerId = popoutTile && !popoutTile.isScreen ? popoutTile.peerId : undefined;

	const getVisibleViewportPeerIds = useCallback((): string[] | undefined => {
		const hasPipWindow = callPip.pipWindow !== null;
		if (!hasPipWindow) {
			pipVisibleCameraPeerIdsRef.current = undefined;
		}
		const isRoomHidden = isDocumentHidden || !isCallInView;
		const hasPendingSnapshotPeers =
			!isSessionAdmitted || (participants.length === 0 && hasRemotePeerInState(peerStateByIdRef.current, selfPeerIdRef.current));

		const computeMainRoomPeerIds = (): string[] | undefined => {
			if (isRoomHidden) {
				return isLocalRecording && hasPendingSnapshotPeers ? undefined : [];
			}
			if (isCallInPip) return [];
			if (hasPendingSnapshotPeers) return undefined;
			if (isGridView) {
				if (gridLayout.maxTiles === 0 || gridLayout.measuredItems !== conferenceTiles.length) return undefined;
				return collectRemoteCameraPeerIds(gridPagination.pageItems);
			}

			const visibleTiles: Array<{ id: string; peerId?: string; isScreen: boolean }> = [];
			if (pinnedTile) visibleTiles.push(pinnedTile);
			if (showFocusThumbnails) {
				const stripTiles = focusConferenceTiles.filter((tile) => tile.id !== activePinnedTrackId);
				const visibleIds = collectVisibleScrollTileIds(focusThumbnailsRef.current);
				if (visibleIds) {
					visibleTiles.push(...stripTiles.filter((tile) => visibleIds.has(tile.id)));
				} else {
					visibleTiles.push(...stripTiles);
				}
			}
			return collectRemoteCameraPeerIds(visibleTiles);
		};

		const mainPeerIds = computeMainRoomPeerIds();
		const pipPeerIds = hasPipWindow ? pipVisibleCameraPeerIdsRef.current : undefined;
		if (hasPipWindow && pipPeerIds === undefined && (isRoomHidden || isCallInPip)) return undefined;
		if (
			mainPeerIds === undefined &&
			(!hasPipWindow || pipPeerIds === undefined || (hasPendingSnapshotPeers && pipPeerIds.length === 0)) &&
			recordingCameraPeerIds.length === 0 &&
			!popoutCameraPeerId
		) {
			return undefined;
		}

		const merged: string[] = [];
		const pushUnique = (ids: readonly string[] | undefined) => {
			if (!ids) return;
			for (const id of ids) {
				if (!merged.includes(id)) merged.push(id);
			}
		};
		if (popoutCameraPeerId) pushUnique([popoutCameraPeerId]);
		pushUnique(mainPeerIds);
		pushUnique(pipPeerIds);
		pushUnique(recordingCameraPeerIds);
		return merged;
	}, [
		activePinnedTrackId,
		callPip.pipWindow,
		conferenceTiles.length,
		focusConferenceTiles,
		gridLayout.maxTiles,
		gridLayout.measuredItems,
		gridPagination.pageItems,
		isCallInPip,
		isCallInView,
		isDocumentHidden,
		isGridView,
		isLocalRecording,
		isSessionAdmitted,
		participants.length,
		pinnedTile,
		popoutCameraPeerId,
		recordingCameraPeerIds,
		showFocusThumbnails
	]);

	const updateRequestedViewport = useCallback(() => {
		const peerIds = getVisibleViewportPeerIds();
		if (peerIds === undefined) return;
		if (viewportControllerRef.current.setRequestedPeers(peerIds)) {
			syncCameraViewport();
		}
	}, [getVisibleViewportPeerIds, syncCameraViewport]);

	const updateRequestedViewportRef = useRef(updateRequestedViewport);
	updateRequestedViewportRef.current = updateRequestedViewport;
	const focusScrollViewportTimerRef = useRef<number | undefined>(undefined);

	const clearFocusScrollViewportTimer = useCallback(() => {
		if (focusScrollViewportTimerRef.current !== undefined) {
			window.clearTimeout(focusScrollViewportTimerRef.current);
			focusScrollViewportTimerRef.current = undefined;
		}
	}, []);

	const scheduleFocusScrollViewportUpdate = useCallback(() => {
		clearFocusScrollViewportTimer();
		focusScrollViewportTimerRef.current = window.setTimeout(() => {
			focusScrollViewportTimerRef.current = undefined;
			updateRequestedViewportRef.current();
		}, SFU_VIEWPORT_SCROLL_DEBOUNCE_MS);
	}, [clearFocusScrollViewportTimer]);

	useEffect(() => clearFocusScrollViewportTimer, [clearFocusScrollViewportTimer]);

	const handlePipVisibleCameraPeerIdsChange = useCallback(
		(peerIds: string[]) => {
			pipVisibleCameraPeerIdsRef.current = peerIds;
			updateRequestedViewport();
		},
		[updateRequestedViewport]
	);

	useEffect(() => {
		clearFocusScrollViewportTimer();
		updateRequestedViewport();
	}, [clearFocusScrollViewportTimer, updateRequestedViewport]);

	useEffect(() => {
		if (!isCallInView || isCallInPip || isGridView || !showFocusThumbnails) return;
		const container = focusThumbnailsRef.current;
		if (!container || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => updateRequestedViewportRef.current());
		observer.observe(container);
		return () => observer.disconnect();
	}, [isCallInPip, isCallInView, isGridView, showFocusThumbnails]);

	useEffect(() => {
		if (isGridView || isCallInPip || !activeSpeakerId) return;
		if (pinnedTile?.participantId === activeSpeakerId) return;
		if (!showFocusThumbnails) {
			if (!hasPinnedTrack && activeSpeakerTileId) setAutoFocusedTrackId(activeSpeakerTileId);
			return;
		}

		const container = focusThumbnailsRef.current;
		const thumbnails = Array.from(container?.querySelectorAll<HTMLElement>('[data-tile-id]') || []);
		if (!container || thumbnails.length === 0) return;

		const containerRect = container.getBoundingClientRect();
		const visibleThumbnails = thumbnails.filter((thumbnail) => {
			const rect = thumbnail.getBoundingClientRect();
			return rect.left >= containerRect.left && rect.right <= containerRect.right;
		});
		if (visibleThumbnails.some((thumbnail) => thumbnail.dataset.participantId === activeSpeakerId)) return;

		const swappableThumbnails = visibleThumbnails.filter((t) => isSwappableTile(t.dataset.tileId || '', t.dataset.participantId));
		const replacementTileId =
			pickTileToSwapOut(
				swappableThumbnails.map((t) => t.dataset.tileId).filter((tileId): tileId is string => Boolean(tileId)),
				(tileId) =>
					speakerRecency(
						speakingMapRef.current.get(swappableThumbnails.find((t) => t.dataset.tileId === tileId)?.dataset.participantId || '')
					)
			) ?? visibleThumbnails[visibleThumbnails.length - 1]?.dataset.tileId;
		const activeIndex = focusTileOrderRef.current.indexOf(activeSpeakerTileId || '');
		const replacementIndex = focusTileOrderRef.current.indexOf(replacementTileId || '');
		if (activeIndex < 0 || replacementIndex < 0) return;

		[focusTileOrderRef.current[replacementIndex], focusTileOrderRef.current[activeIndex]] = [
			focusTileOrderRef.current[activeIndex],
			focusTileOrderRef.current[replacementIndex]
		];
		renderFocusTileOrder((version) => version + 1);
	}, [activeSpeakerId, activeSpeakerTileId, hasPinnedTrack, isCallInPip, isGridView, pinnedTile?.participantId, showFocusThumbnails]);

	useEffect(() => {
		if (!isPopoutTrackAvailable) void closePopout();
	}, [closePopout, isPopoutTrackAvailable]);

	const toggleMicrophone = () => {
		clearHoldToTalkReleaseTimer();
		holdToTalkRef.current = false;
		dispatch(voiceActions.setShowMicrophone(!microphoneEnabled));
	};
	const toggleCamera = () => dispatch(voiceActions.setShowCamera(!cameraEnabled));
	const showPopout = callPip.supported
		? callPip.pipWindow !== null || connectionState === 'connected'
		: !isExternalCalling && (isPopoutOpen || conferenceTiles.some((tile) => tile.hasVideo));
	const chosenScreenId = !isGridView && pinnedTrackId && tilesById.get(pinnedTrackId)?.isScreen ? pinnedTrackId : undefined;

	const handleWriteChatExternal = (message: string) => {
		wsRef.current?.send(JSON.stringify({ type: 'send_message', message }));
	};
	const handleToggleComment = useCallback(() => {
		const chatCoversCall = isChatOpen && window.innerWidth < CHAT_BESIDE_CALL_MIN_WIDTH;
		if (chatCoversCall) onToggleChat();
		if (commentsHidden || chatCoversCall) {
			showLiveComments();
			setShowCommentInput(true);
			return;
		}
		setShowCommentInput((prev) => !prev);
	}, [commentsHidden, isChatOpen, onToggleChat, showLiveComments]);

	const handleSendLiveComment = useCallback(
		(text: string): boolean => {
			const content = truncateLiveComment(text);
			if (!content) return false;
			const ws = wsRef.current;
			if (!joinedRef.current || !ws || ws.readyState !== WebSocket.OPEN) return false;
			const timestamp = Date.now();
			const payload = {
				id: currentUserId,
				content,
				timestamp,
				name: localDisplayName,
				avatar: localAvatar || ''
			};
			try {
				ws.send(JSON.stringify({ type: 'send_message', message: JSON.stringify(payload) }));
			} catch {
				return false;
			}
			addLiveComment(
				{
					senderId: currentUserId,
					name: localDisplayName,
					avatar: localAvatar || '',
					content,
					timestamp
				},
				{ own: true }
			);
			return true;
		},
		[addLiveComment, currentUserId, localAvatar, localDisplayName]
	);

	const liveCommentStackLabels = useMemo(() => ({ hide: t('comment.hide') }), [t]);
	const liveCommentPlaceholder = useMemo(() => t('comment.placeholder'), [t]);
	const liveCommentButtonLabel = useMemo(() => t('comment.button'), [t]);
	const showLiveCommentOverlay = !isExternalCalling && !isFullScreen && (!commentsHidden || showCommentInput);
	const connectionLabel =
		connectionState === 'connected'
			? t(weakNetwork ? 'weakNetwork' : cameraEnabled ? 'videoConnected' : 'voiceConnected')
			: connectionState === 'disconnected'
				? t('reconnecting')
				: connectionState === 'failed'
					? t('reconnectModal.title')
					: t('connecting');

	return (
		<>
			<div className="mz-sfu-room-root relative flex h-full w-full min-w-0 flex-1 flex-col overflow-hidden bg-[#11111b] text-white">
				<ReactionCallHandler sinkId={selectedSpeaker} />
				<SfuVoiceInteractiveLayer channelId={roomId} sinkId={selectedSpeaker} />
				<SfuRoomAudioRenderer
					participants={participants}
					mutedParticipantIds={mutedParticipantIds}
					sinkId={selectedSpeaker}
					onPlaybackFailure={handleAudioPlaybackFailure}
					onPlaybackBlockedChange={handleAudioPlaybackBlockedChange}
					onSinkIdFailure={handleSinkIdFailure}
				/>
				{audioPlaybackBlocked && (
					<div className="pointer-events-none absolute inset-x-0 top-16 z-30 flex justify-center px-4">
						<button
							type="button"
							onClick={() => unlockAudioPlayback()}
							className="pointer-events-auto rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-black shadow-lg transition hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
						>
							{t('enableAudio', { defaultValue: 'Tap to enable audio' })}
						</button>
					</div>
				)}
				<header className="mz-sfu-header mz-glass-surface mz-glass-bar relative z-20 flex h-heightTopBar shrink-0 items-center justify-between gap-4 max-md:gap-2 px-4 max-md:px-3 text-sm bg-theme-setting-nav border-b-theme-primary">
					<div className="flex min-w-0 items-center gap-2 overflow-hidden text-[var(--mz-icon)]">
						{isPrivateVoice ? <MezonIcon icon={MzIcons24.mzSpeakerLock} /> : <MezonIcon icon={MzIcons24.mzSpeaker} />}
						<strong className="truncate text-base">{channelLabel || roomId}</strong>
						<span
							className={`min-w-0 shrink-[9999] truncate ${
								connectionState === 'failed'
									? 'text-red-400'
									: connectionState === 'connected' && !weakNetwork
										? 'text-green-400'
										: 'text-yellow-300'
							}`}
						>
							· {connectionLabel}
						</span>
					</div>
					<div className="flex shrink-0 items-center gap-4 max-md:gap-2">
						{headerActions}
						{!isExternalCalling && <NotificationTooltip useSfuHeaderIconFill />}
						<button
							type="button"
							title={isGridView ? 'Switch to focus view' : 'Switch to grid view'}
							className={SFU_HEADER_ICON_BUTTON_CLASS}
							onClick={() => setIsGridView((value) => !value)}
						>
							{isGridView ? (
								<MezonIcon icon={MzIcons20.mzLayoutFocus} className="text-[var(--sfu-header-icon-fill)]" />
							) : (
								<MezonIcon icon={MzIcons20.mzGrid} className="text-[var(--sfu-header-icon-fill)]" />
							)}
						</button>
						<button
							type="button"
							title={t('chat')}
							className={`relative ${SFU_HEADER_ICON_BUTTON_CLASS} ${isChatOpen ? '[--sfu-header-icon-fill:var(--mz-icon-selected)]' : ''}`}
							onClick={onToggleChat}
							data-e2e={generateE2eId('chat.channel_message.header.button.chat')}
						>
							<MezonIcon icon={MzIcons20.mzChat} className="text-[var(--sfu-header-icon-fill)]" />
							{isExternalCalling && <ExternalChatUnreadBadge />}
						</button>
					</div>
				</header>
				<RecordingIndicator presentUserIds={presentUserIds} resolveName={resolveRecorderName} />
				<VoiceWaitingBanner
					channelId={meetingId ?? roomId}
					enabled={!isExternalCalling || Boolean(meetingId)}
					isMeeting={isExternalCalling}
				/>

				<div className="relative isolate flex min-h-0 flex-1 flex-col">
					{isCallInPip ? (
						<CallInPipNotice onBringBack={closeCallPip} />
					) : isGridView ? (
						<SfuGridLayoutContainer
							ref={gridElRef}
							className={gridPagination.totalPageCount > 1 ? 'pb-12' : ''}
							onWheel={(e) => {
								if (gridPagination.totalPageCount <= 1) return;
								const now = Date.now();
								if (now - lastGridWheelTimeRef.current < 250) return;
								if (e.deltaY > 10) {
									lastGridWheelTimeRef.current = now;
									gridPagination.nextPage();
								} else if (e.deltaY < -10) {
									lastGridWheelTimeRef.current = now;
									gridPagination.prevPage();
								}
							}}
						>
							<div
								className="grid min-h-0 flex-1 gap-2 overflow-hidden"
								style={{
									gridTemplateColumns: `repeat(${gridLayout.columns}, minmax(0, 1fr))`,
									gridTemplateRows: `repeat(${gridLayout.rows}, minmax(0, 1fr))`
								}}
							>
								{gridPagination.pageItems.map((tile) => (
									<button
										key={tile.id}
										data-tile-id={tile.id}
										data-has-video={tile.hasVideo}
										type="button"
										className="relative h-full w-full min-h-0 min-w-0 overflow-hidden text-left [&>div]:!h-full [&>div]:!w-full [&>div]:!aspect-auto"
										title="Pin this track"
										onClick={() => {
											setPinnedTrackId(tile.id);
											setIsGridView(false);
										}}
										onContextMenu={(event) => handleParticipantContextMenu(event, tile.contextMenuUserId)}
									>
										{tile.content}
									</button>
								))}
							</div>

							{gridPagination.totalPageCount > 1 && (
								<div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 backdrop-blur-sm">
									{Array.from({ length: gridPagination.totalPageCount }).map((_, idx) => {
										const pageNum = idx + 1;
										const isActive = pageNum === gridPagination.currentPage;
										return (
											<button
												key={pageNum}
												type="button"
												className={`h-2.5 w-2.5 rounded-full transition-all ${
													isActive ? 'bg-white opacity-100' : 'bg-white/40 hover:bg-white/70'
												}`}
												onClick={() => gridPagination.setPage(pageNum)}
												title={`Page ${pageNum}`}
											/>
										);
									})}
								</div>
							)}
						</SfuGridLayoutContainer>
					) : (
						<SfuFocusLayoutContainer>
							<div
								ref={focusVideoContainerRef}
								className="mz-sfu-focus-stage flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-transparent bg-[#5d5f66]"
							>
								<div
									className="relative h-full w-full min-h-0 min-w-0 [&>div]:!h-full [&>div]:!w-full [&>div]:!aspect-auto"
									onContextMenu={(event) => handleParticipantContextMenu(event, pinnedTile?.contextMenuUserId)}
								>
									<ScreenShareFocusContext.Provider value={true}>{pinnedTile?.content}</ScreenShareFocusContext.Provider>
									{screenDrawSession && pinnedTile?.id === screenDrawSession.tileId && (
										<ScreenDrawLayer session={screenDrawSession} onClose={screenDraw.close} />
									)}
								</div>
							</div>
							{focusConferenceTiles.length > 1 && (
								<>
									<button
										type="button"
										className={`absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-zinc-900/95 px-3 py-1.5 text-sm text-white shadow-lg transition-[bottom,background-color] hover:bg-zinc-800 ${
											showFocusThumbnails ? 'bottom-[9.25rem]' : 'bottom-3'
										}`}
										title={showFocusThumbnails ? 'Hide participants' : 'Show participants'}
										aria-label={showFocusThumbnails ? 'Hide participants' : 'Show participants'}
										onClick={() => setShowFocusThumbnails((value) => !value)}
									>
										{showFocusThumbnails ? (
											<MezonIcon icon={MzIcons16.mzChevronDown} />
										) : (
											<MezonIcon icon={MzIcons16.mzChevronUp} />
										)}
										<MezonIcon icon={MzIcons20.mzMembers} />
										<span>{participantCount}</span>
									</button>
									<div
										ref={focusThumbnailsRef}
										onScroll={scheduleFocusScrollViewportUpdate}
										className={`${
											showFocusThumbnails ? 'flex' : 'hidden'
										} mt-1.5 h-36 shrink-0 gap-1 overflow-x-auto pb-1 [&::-webkit-scrollbar]:h-[6px] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#6d6f77] [&::-webkit-scrollbar-track]:bg-transparent`}
										onWheel={(e) => {
											e.stopPropagation();
											e.currentTarget.scrollLeft += e.deltaY;
										}}
									>
										{focusConferenceTiles
											.filter((tile) => tile.id !== activePinnedTrackId)
											.map((tile) => (
												<button
													key={tile.id}
													data-tile-id={tile.id}
													data-participant-id={tile.participantId}
													type="button"
													className="h-full w-56 shrink-0 overflow-hidden rounded-xl border-2 border-transparent text-left transition-colors [&>div]:!h-full [&>div]:!w-full [&>div]:!aspect-auto"
													onClick={() => setPinnedTrackId(tile.id)}
													onContextMenu={(event) => handleParticipantContextMenu(event, tile.contextMenuUserId)}
												>
													{tile.content}
												</button>
											))}
									</div>
								</>
							)}
						</SfuFocusLayoutContainer>
					)}
					{showLiveCommentOverlay && (
						<div className="pointer-events-none absolute bottom-4 right-4 z-30 flex w-[320px] max-w-[calc(100%-2rem)] flex-col items-end gap-2">
							{!commentsHidden && (
								<LiveCommentStack
									comments={liveComments}
									onHide={hideLiveComments}
									labels={liveCommentStackLabels}
									className="w-full"
								/>
							)}
							{showCommentInput && (
								<LiveCommentInput
									key={roomId}
									onSend={handleSendLiveComment}
									placeholder={liveCommentPlaceholder}
									sendLabel={liveCommentButtonLabel}
									autoFocus
									className="w-full"
								/>
							)}
						</div>
					)}
				</div>

				<SfuVoiceContextMenu channelId={roomId} onParticipantAction={handleParticipantAction} />
				<SfuControlBar
					channelLabel={channelLabel || roomId}
					roomId={roomPeerId}
					joinRole={joinRole}
					hasMicrophoneAccess={hasMicrophoneAccess ?? false}
					hasCameraAccess={hasCameraAccess ?? false}
					microphonePermissionState={microphonePermissionState}
					cameraPermissionState={cameraPermissionState}
					onRequestMicrophonePermission={handleRequestMicrophonePermission}
					onRequestCameraPermission={handleRequestCameraPermission}
					pushToTalkActive={pushToTalkActive}
					microphoneEnabled={microphoneEnabled}
					cameraEnabled={cameraEnabled}
					screenSharing={screenSharing}
					screenShareMode={screenShareMode}
					changingScreenShareMode={changingScreenShareMode}
					onScreenShareModeChange={changeScreenShareMode}
					screenDrawMode={isCallInPip && !screenDraw.active ? null : screenDraw.mode}
					screenDrawActive={screenDraw.active}
					onScreenDrawToggle={screenDraw.toggle}
					isGridView={isGridView}
					showEmojiPanel={showEmojiPanel}
					showSoundPanel={showSoundPanel}
					microphones={microphones}
					cameras={cameras}
					speakers={speakers}
					selectedMicrophone={selectedMicrophone}
					selectedCamera={selectedCamera}
					selectedSpeaker={selectedSpeaker}
					isPopoutOpen={callPip.supported ? callPip.pipWindow !== null : isPopoutOpen}
					showPopout={showPopout}
					popoutLabel={callPip.supported ? t('pip.title') : undefined}
					showFullScreen={callPip.pipWindow === null}
					onOpenCallSettings={callPip.supported || !isExternalCalling ? () => setShowCallSettings(true) : undefined}
					raisingHand={raisingHand}
					isFullScreen={isFullScreen}
					isExternalCalling={isExternalCalling}
					onEmojiPanelChange={setShowEmojiPanel}
					onSoundPanelChange={setShowSoundPanel}
					onEmojiSelect={sendEmojiReaction}
					onSoundSelect={sendSoundReaction}
					onPushToTalk={(active) => void setPushToTalk(active)}
					pushToTalkHintDismissed={pushToTalkHintDismissed}
					onDismissPushToTalkHint={() => setPushToTalkHintDismissed(true)}
					agentActive={agentInRoom}
					agentHintDismissed={agentHintDismissed}
					onDismissAgentHint={dismissAgentHint}
					weakNetwork={connectionState === 'connected' && weakNetwork}
					onMicrophoneToggle={toggleMicrophone}
					onCameraToggle={toggleCamera}
					onScreenShareToggle={() => void toggleScreenShare()}
					onMicrophoneSelect={(deviceId) => void changeInputDevice('audioinput', deviceId)}
					onCameraSelect={(deviceId) => {
						onSelectCamera?.(deviceId);
						if (cameraManagedExternally || customVideoTrack) {
							setSelectedCamera(deviceId);
							preferredCameraIdRef.current = deviceId;
							return;
						}
						void changeInputDevice('videoinput', deviceId);
					}}
					onSpeakerSelect={changeOutputDevice}
					onLeaveRoom={onLeaveRoom}
					onTogglePopout={callPip.supported ? toggleCallPip : () => void togglePopout(activePinnedTrackId)}
					onFullScreen={onFullScreen}
					showBreakoutModal={showBreakoutModal}
					onToggleBreakoutModal={() => setShowBreakoutModal((prev) => !prev)}
					showCommentInput={showCommentInput}
					commentsHidden={commentsHidden}
					hasUnseenComments={hasUnseenComments}
					onToggleComment={handleToggleComment}
				/>
				{callPip.pipWindow && (
					<CallPipWindow
						pipWindow={callPip.pipWindow}
						tiles={conferenceTiles}
						speakers={speakingMap}
						chosenScreenId={chosenScreenId}
						isAudience={joinRole === 'audience'}
						microphoneEnabled={microphoneEnabled}
						cameraEnabled={cameraEnabled}
						showCaptureWarning={sharesFullDisplay}
						raisingHand={isExternalCalling ? undefined : raisingHand}
						onMicrophoneToggle={() => {
							if (!microphoneEnabled && microphonePermissionState !== 'granted') {
								window.focus();
								void handleRequestMicrophonePermission();
							} else toggleMicrophone();
						}}
						onCameraToggle={() => {
							if (!cameraEnabled && cameraPermissionState !== 'granted') {
								window.focus();
								void handleRequestCameraPermission();
							} else toggleCamera();
						}}
						onLeave={onLeaveRoom}
						onVisibleCameraPeerIdsChange={handlePipVisibleCameraPeerIdsChange}
					/>
				)}
				{showCallSettings && (
					<CallSettingsModal onClose={closeCallSettings} pipSupported={callPip.supported} callEffectsSupported={!isExternalCalling} />
				)}
				{!isExternalCalling && activeClanId && showBreakoutModal && (
					<BreakoutRoomsModal
						clanId={activeClanId}
						parentChannelId={roomId}
						currentUserId={currentUserId}
						callParticipants={breakoutCallParticipants}
						onClose={() => setShowBreakoutModal(false)}
					/>
				)}
			</div>
			{isExternalCalling && (
				<ChatStreamExternal
					name={localDisplayName}
					avatar={localAvatar}
					userId={currentUserId}
					ref={chatRef}
					handleWriteChatExternal={handleWriteChatExternal}
				/>
			)}
		</>
	);
}

export default MezonSfuVoiceRoom;
