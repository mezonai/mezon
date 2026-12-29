import {
	BackgroundSelector,
	CameraControl,
	InMeetingBackgroundMenu,
	JoinForm,
	MediaPipeBackgroundProcessor,
	MezonSfuVoiceRoom,
	MicrophoneControl,
	VideoPreview,
	openCameraStream,
	requestExternalChatNotificationPermission,
	useMicTest,
	usePreferredOutputDevice,
	withPreferredCamera,
	type BackgroundMode,
	type SfuJoinRole
} from '@mezon/components';
import {
	VOICE_JOIN_WAITING_TIMEOUT_MS,
	generateMeetTokenExternal,
	getMeetJoinStatus,
	normalizeSfuWsUrl,
	selectAllAccount,
	selectExternalSfuUrl,
	selectExternalToken,
	selectGuestUserId,
	selectIsLogin,
	selectJoinCallExtStatus,
	selectShowCamera,
	selectVoiceFullScreen,
	useAppDispatch,
	voiceActions,
	type MeetJoinRejection
} from '@mezon/store';
import { grpcCodeFromEnvelopeStatus } from '@mezon/transport';
import {
	buildLoginPath,
	ensureMediaPermission,
	getPreferredInputDeviceId,
	reportMediaAccessError,
	setPreferredInputDeviceId,
	useMediaPermissions
} from '@mezon/utils';
import { MeetJoinStatus } from 'mezon-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { Link, useLocation, useParams } from 'react-router-dom';
import { OpenInDesktopAppModal, readLandingMeetingDesktopAppLink } from '../../layouts/OpenInDesktopAppPrompt';
import { OpenInMobileAppModal, meetingMobileAppLinkFor } from '../../layouts/OpenInMobileAppPrompt';
import { useMeetingHostWaitingRoom } from './useMeetingHostWaitingRoom';

const JOIN_STATUS_FIRST_DELAY_MS = 2_000;
const JOIN_STATUS_MAX_DELAY_MS = 5_000;
const JOIN_STATUS_MAX_RETRY_DELAY_MS = 15_000;
const JOIN_LINK_REJECTED_STATUSES = [401, 403, 404];

const meetingIdFromCode = (code: string | undefined): string | undefined => {
	try {
		const payload = atob((code ?? '').split('.')[0].replace(/-/g, '+').replace(/_/g, '/'));
		return /^\d+:(\d+)$/.exec(payload)?.[1];
	} catch {
		return undefined;
	}
};

const KNOWN_GUEST_STORAGE_PREFIX = 'mezon.meeting.guest.';

type KnownGuest = { guestId: string; name: string };

const readKnownGuest = (code: string): KnownGuest | null => {
	try {
		const stored = JSON.parse(window.sessionStorage.getItem(KNOWN_GUEST_STORAGE_PREFIX + code) ?? 'null');
		return typeof stored?.guestId === 'string' && typeof stored?.name === 'string' ? stored : null;
	} catch {
		return null;
	}
};

const rememberKnownGuest = (code: string, guest: KnownGuest | null) => {
	try {
		if (guest) {
			window.sessionStorage.setItem(KNOWN_GUEST_STORAGE_PREFIX + code, JSON.stringify(guest));
		} else {
			window.sessionStorage.removeItem(KNOWN_GUEST_STORAGE_PREFIX + code);
		}
	} catch {
		return;
	}
};

const sanitizeUsername = (val: string) =>
	val
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '')
		.slice(0, 12);

export default function PreJoinCalling() {
	const { t } = useTranslation('common');
	const { t: errorExternal } = useTranslation('errors');

	const { pathname, search, hash } = useLocation();
	const isLogin = useSelector(selectIsLogin);
	const account = useSelector(selectAllAccount);
	const getDisplayName = account?.user?.display_name || account?.user?.username;
	const getAvatar = account?.user?.avatar_url;

	const [cameraOn, setCameraOn] = useState(false);
	const [micOn, setMicOn] = useState(false);
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const [selectedCamera, setSelectedCamera] = useState('default');
	const [selectedMic, setSelectedMic] = useState(getPreferredInputDeviceId);
	const { outputDeviceId: selectedSpeaker, changeOutputDevice: handleSelectSpeaker } = usePreferredOutputDevice();
	const { hasMicrophoneAccess, hasCameraAccess, microphonePermissionState, cameraPermissionState } = useMediaPermissions();
	const [selectedBg, setSelectedBg] = useState<BackgroundMode | null>(null);
	const selectedBgRef = useRef<BackgroundMode | null>(null);
	const [showBgSelector, setShowBgSelector] = useState(false);
	const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);
	const [processorCanvas, setProcessorCanvas] = useState<HTMLCanvasElement | null>(null);
	const [customVideoTrack, setCustomVideoTrack] = useState<MediaStreamTrack | null>(null);

	const [username, setUsername] = useState(() => sanitizeUsername(getDisplayName || ''));
	const [joinRole, setJoinRole] = useState<SfuJoinRole>('speaker');
	const [avatar, setAvatar] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [waitingGuestId, setWaitingGuestId] = useState<string | null>(null);
	const [approvedGuestId, setApprovedGuestId] = useState<string | null>(null);
	const [desktopAppLink, setDesktopAppLink] = useState<string | null>(() => readLandingMeetingDesktopAppLink());

	const rawStreamRef = useRef<MediaStream | null>(null);
	const currentDeviceIdRef = useRef(selectedCamera);
	const processorRef = useRef<MediaPipeBackgroundProcessor | null>(null);
	const cameraRequestRef = useRef(0);
	const cameraStartQueueRef = useRef<Promise<void>>(Promise.resolve());
	const micLevelRef = useRef<HTMLDivElement>(null);
	const isMountedRef = useRef(true);
	const isJoiningRef = useRef(false);

	const dispatch = useAppDispatch();
	const { code } = useParams<{ code: string }>();
	const prevCodeRef = useRef(code);
	const mobileAppLink = useMemo(() => meetingMobileAppLinkFor(code), [code]);
	const meetingId = useMemo(() => meetingIdFromCode(code), [code]);

	const getExternalToken = useSelector(selectExternalToken);
	const externalSfuUrl = useSelector(selectExternalSfuUrl);
	const guestUserId = useSelector(selectGuestUserId);
	const getJoinCallExtStatus = useSelector(selectJoinCallExtStatus);
	useMeetingHostWaitingRoom(isLogin && getExternalToken && !waitingGuestId && !approvedGuestId && !guestUserId ? meetingId : undefined);
	const isVoiceFullScreen = useSelector(selectVoiceFullScreen);
	const roomCameraOn = useSelector(selectShowCamera);
	const cameraEnabled = getExternalToken ? joinRole === 'speaker' && roomCameraOn : cameraOn;
	// Audience cannot send video, so the room gets neither the pre-join camera nor its background menu
	const shareCamera = cameraEnabled && joinRole === 'speaker';
	// In-meeting without virtual background: let MezonSfuVoiceRoom own the raw camera track directly so tab switching does not depend on canvas processing
	const needsManagedCamera = getExternalToken ? Boolean(shareCamera && selectedBg) : cameraOn;

	useEffect(() => {
		if (prevCodeRef.current === code) return;
		prevCodeRef.current = code;
		setWaitingGuestId(null);
		setApprovedGuestId(null);
		setError(null);
		dispatch(voiceActions.resetExternalCall());
	}, [code, dispatch]);

	useEffect(() => {
		if (typeof getJoinCallExtStatus === 'number' && getJoinCallExtStatus) {
			const errorCode = grpcCodeFromEnvelopeStatus(getJoinCallExtStatus);
			setError(errorExternal(errorCode === 16 ? 'invalid_meeting_link' : `error_${errorCode}`));
		}
	}, [getJoinCallExtStatus, errorExternal]);

	// Same mic test as Settings > Voice; the meter is drawn on the DOM so the page does not re-render every frame
	const {
		isTesting: micTesting,
		testError: micTestError,
		playbackAudioRef: monitorAudioRef,
		startTest: startMicTest,
		stopTest: stopMicTest
	} = useMicTest({
		inputDeviceId: selectedMic,
		outputDeviceId: selectedSpeaker,
		onLevel: (level) => {
			if (micLevelRef.current) micLevelRef.current.style.width = `${level * 100}%`;
		}
	});

	const meetJoinFailureMessage = useCallback(
		(rejection: MeetJoinRejection | undefined) => {
			if (rejection?.meetingFull) return t('voiceWaiting.meetingFull');
			if (rejection?.status && JOIN_LINK_REJECTED_STATUSES.includes(rejection.status)) return errorExternal('invalid_meeting_link');
			return errorExternal(`error_${grpcCodeFromEnvelopeStatus(rejection?.status ?? 0)}`);
		},
		[t, errorExternal]
	);

	useEffect(() => {
		if (!waitingGuestId) return;
		const startedAt = Date.now();
		let delay = JOIN_STATUS_FIRST_DELAY_MS;
		let cancelled = false;
		let timer = window.setTimeout(checkJoinStatus, delay);

		function stopWaiting(message: string) {
			setWaitingGuestId(null);
			dispatch(voiceActions.resetExternalCall());
			setError(message);
		}

		async function checkJoinStatus() {
			const result = await dispatch(getMeetJoinStatus({ token: code as string, guestUserId: waitingGuestId as string }));
			if (cancelled) return;
			if (getMeetJoinStatus.fulfilled.match(result)) {
				const { status, token, url } = result.payload;
				if (status === MeetJoinStatus.APPROVED && token) {
					stopMicTest();
					setApprovedGuestId(waitingGuestId);
					setWaitingGuestId(null);
					const nextUrl = normalizeSfuWsUrl(url);
					if (nextUrl) dispatch(voiceActions.setExternalSfuUrl(nextUrl));
					dispatch(voiceActions.setExternalToken(token));
					return;
				}
				if (status === MeetJoinStatus.DECLINED) {
					stopWaiting(t('voiceWaiting.meetingDeclined'));
					return;
				}
				if (status === MeetJoinStatus.EXPIRED) {
					stopWaiting(t('voiceWaiting.meetingExpired'));
					return;
				}
				delay = Math.min(delay + 1_000, JOIN_STATUS_MAX_DELAY_MS);
			} else {
				const rejection = result.payload as MeetJoinRejection | undefined;
				if (rejection?.meetingFull || (rejection?.status && JOIN_LINK_REJECTED_STATUSES.includes(rejection.status))) {
					stopWaiting(meetJoinFailureMessage(rejection));
					return;
				}
				delay = Math.min(delay * 2, JOIN_STATUS_MAX_RETRY_DELAY_MS);
			}
			if (Date.now() - startedAt >= VOICE_JOIN_WAITING_TIMEOUT_MS) {
				stopWaiting(t('voiceWaiting.meetingExpired'));
				return;
			}
			timer = window.setTimeout(checkJoinStatus, delay);
		}

		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [waitingGuestId, code, dispatch, t, meetJoinFailureMessage, stopMicTest]);

	useEffect(() => {
		if (!waitingGuestId) return;
		dispatch(voiceActions.setShowCamera(joinRole === 'speaker' && cameraOn));
		dispatch(voiceActions.setShowMicrophone(joinRole === 'speaker' && micOn));
	}, [waitingGuestId, joinRole, cameraOn, micOn, dispatch]);

	const serverUrl = externalSfuUrl || process.env.NX_CHAT_APP_SFU_WS_URL || process.env.NX_CHAT_APP_MEET_WS_URL || '';

	const dismissDesktopAppPopup = useCallback(() => {
		setDesktopAppLink(null);
	}, []);

	// Clean up all resources when component unmounts
	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
			cameraRequestRef.current += 1;
			if (rawStreamRef.current) {
				rawStreamRef.current.getTracks().forEach((track) => track.stop());
				rawStreamRef.current = null;
			}

			if (processorRef.current) {
				processorRef.current.destroy();
				processorRef.current = null;
			}

			dispatch(voiceActions.resetExternalCall());
		};
	}, [dispatch]);

	// Device lists for the mic/camera menus; labels show up once a permission is granted
	useEffect(() => {
		const refreshDevices = () =>
			navigator.mediaDevices
				?.enumerateDevices()
				.then((list) => setDevices(list.filter((device) => device.deviceId)))
				.catch(() => undefined);
		refreshDevices();
		navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
		return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
	}, [cameraOn, micOn, cameraPermissionState, microphonePermissionState]);

	const { microphones, speakers, cameras } = useMemo(
		() => ({
			microphones: devices.filter((device) => device.kind === 'audioinput'),
			speakers: devices.filter((device) => device.kind === 'audiooutput'),
			cameras: devices.filter((device) => device.kind === 'videoinput')
		}),
		[devices]
	);

	const stopProcessor = useCallback(() => {
		processorRef.current?.stop();
		setProcessorCanvas(null);
		setCustomVideoTrack((prev) => {
			prev?.stop();
			return null;
		});
	}, []);

	const startCamera = useCallback(
		(deviceId: string, inMeeting = false) => {
			const request = ++cameraRequestRef.current;
			const run = async () => {
				if (request !== cameraRequestRef.current) return;
				if (inMeeting && !selectedBgRef.current) return;
				try {
					const videoConstraints = withPreferredCamera(
						{
							width: { ideal: 1280 },
							height: { ideal: 720 },
							...(deviceId === 'default' ? { facingMode: 'user' } : {})
						},
						deviceId
					);
					const stream = await openCameraStream(videoConstraints);
					if (request !== cameraRequestRef.current || (inMeeting && !selectedBgRef.current)) {
						stream.getTracks().forEach((track) => track.stop());
						return;
					}

					rawStreamRef.current?.getTracks().forEach((track) => track.stop());
					rawStreamRef.current = stream;

					const activeBg = selectedBgRef.current;
					if (activeBg) {
						if (!processorRef.current) {
							processorRef.current = new MediaPipeBackgroundProcessor();
						}

						const outStream = await processorRef.current.start(stream, activeBg);
						if (request !== cameraRequestRef.current || (inMeeting && !selectedBgRef.current)) {
							stream.getTracks().forEach((track) => track.stop());
							// Not already cleaned up by turning the camera off or unmounting, so stop the processor too
							if (rawStreamRef.current === stream) {
								rawStreamRef.current = null;
								processorRef.current?.stop();
							}
							return;
						}

						setProcessedStream(outStream);
						setProcessorCanvas(processorRef.current.getCanvas());
						setCustomVideoTrack(processorRef.current.getVideoTrack());
					} else {
						stopProcessor();
						setProcessedStream(stream);
					}

					const resolvedDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId || deviceId;
					currentDeviceIdRef.current = resolvedDeviceId;
					setSelectedCamera(resolvedDeviceId);
					if (!inMeeting) {
						setCameraOn(true);
					}
					setError(null);
				} catch (err) {
					console.error('Error accessing camera:', err);
					if (request === cameraRequestRef.current) {
						if (!reportMediaAccessError('camera', err)) {
							setError('Failed to access camera. Please check your permissions and try again.');
						}
						if (inMeeting) dispatch(voiceActions.setShowCamera(false));
					}
				}
			};
			cameraStartQueueRef.current = cameraStartQueueRef.current.then(run);
			return cameraStartQueueRef.current;
		},
		[dispatch, stopProcessor]
	);

	const startProcessorOnRawStream = useCallback((mode: BackgroundMode) => {
		const request = ++cameraRequestRef.current;
		const run = async () => {
			const stream = rawStreamRef.current;
			if (request !== cameraRequestRef.current || !stream || selectedBgRef.current !== mode) return;
			if (!processorRef.current) {
				processorRef.current = new MediaPipeBackgroundProcessor();
			}
			const outStream = await processorRef.current.start(stream, mode);
			if (request !== cameraRequestRef.current || rawStreamRef.current !== stream || selectedBgRef.current !== mode) {
				if (rawStreamRef.current !== stream || !selectedBgRef.current) {
					processorRef.current?.stop();
				}
				return;
			}
			setProcessedStream(outStream);
			setProcessorCanvas(processorRef.current.getCanvas());
			setCustomVideoTrack(processorRef.current.getVideoTrack());
		};
		cameraStartQueueRef.current = cameraStartQueueRef.current.then(run);
		return cameraStartQueueRef.current;
	}, []);

	// Stops the camera device and any virtual background processor
	const releaseCamera = useCallback(() => {
		cameraRequestRef.current += 1;
		rawStreamRef.current?.getTracks().forEach((track) => track.stop());
		rawStreamRef.current = null;
		stopProcessor();
		setProcessedStream(null);
	}, [stopProcessor]);

	const toggleCamera = useCallback(() => {
		if (!cameraOn) {
			void startCamera(selectedCamera);
			return;
		}
		releaseCamera();
		setCameraOn(false);
	}, [cameraOn, selectedCamera, releaseCamera, startCamera]);

	const handleSelectCamera = useCallback(
		(deviceId: string) => {
			setSelectedCamera(deviceId);
			currentDeviceIdRef.current = deviceId;
			if (getExternalToken) {
				if (shareCamera && selectedBg) void startCamera(deviceId, true);
				return;
			}
			if (cameraOn) void startCamera(deviceId, false);
		},
		[cameraOn, getExternalToken, selectedBg, shareCamera, startCamera]
	);

	useEffect(() => {
		if (!needsManagedCamera) {
			if (getExternalToken || rawStreamRef.current) releaseCamera();
			return;
		}
		if (!rawStreamRef.current || (getExternalToken && currentDeviceIdRef.current !== selectedCamera)) {
			currentDeviceIdRef.current = selectedCamera;
			void startCamera(selectedCamera, !!getExternalToken);
		}
	}, [needsManagedCamera, getExternalToken, selectedCamera, releaseCamera, startCamera]);

	const requestCameraPermission = useCallback(async () => {
		const enableCamera = () => void startCamera(selectedCamera);
		if (await ensureMediaPermission('camera', enableCamera)) enableCamera();
	}, [selectedCamera, startCamera]);

	// The room opens the mic after joining, with the device picked here
	const toggleMic = useCallback(() => setMicOn((on) => !on), []);

	const requestMicPermission = useCallback(async () => {
		const enableMic = () => setMicOn(true);
		if (await ensureMediaPermission('microphone', enableMic)) enableMic();
	}, []);

	const handleSelectMic = useCallback((deviceId: string) => {
		setSelectedMic(deviceId);
		setPreferredInputDeviceId(deviceId);
	}, []);

	// Stop the test when the device changes or the page unmounts
	useEffect(() => stopMicTest, [selectedMic, selectedSpeaker, stopMicTest]);

	// Handle background selection
	const handleSelectBg = useCallback(
		(mode: BackgroundMode | null) => {
			setSelectedBg(mode);
			selectedBgRef.current = mode;
			if (getExternalToken) {
				if (mode) {
					if (processorRef.current?.isActive() && rawStreamRef.current) {
						processorRef.current.setMode(mode);
					}
				} else {
					releaseCamera();
				}
				return;
			}

			if (mode) {
				if (processorRef.current?.isActive() && rawStreamRef.current) {
					processorRef.current.setMode(mode);
				} else if (rawStreamRef.current) {
					void startProcessorOnRawStream(mode);
				}
			} else {
				cameraRequestRef.current += 1;
				stopProcessor();
				setProcessedStream(rawStreamRef.current);
			}
		},
		[getExternalToken, releaseCamera, startProcessorOnRawStream, stopProcessor]
	);

	const isUser = Boolean(isLogin && (account?.user?.id || getDisplayName));
	const loginPath = isLogin ? null : buildLoginPath(`${pathname}${search}${hash}`);

	const executeJoin = useCallback(
		async (role: SfuJoinRole = 'speaker') => {
			if (!isMountedRef.current || isJoiningRef.current) return;
			const trimmed = username.trim();
			if (!trimmed) {
				setError('Please enter your name before joining the meeting.');
				return;
			}

			if (!/^[a-zA-Z0-9]+$/.test(trimmed)) {
				setError('Username must be containing only 0-9, a-z and A-Z.');
				return;
			}

			isJoiningRef.current = true;
			try {
				setError(null);
				setApprovedGuestId(null);
				setAvatar(avatar as string);
				setJoinRole(role);
				stopMicTest();
				const cameraAllowed = role === 'speaker' && cameraOn;
				const keepManagedProcessor = cameraAllowed && Boolean(selectedBgRef.current);
				if (!keepManagedProcessor) {
					releaseCamera();
				}

				dispatch(voiceActions.setShowCamera(cameraAllowed));
				dispatch(voiceActions.setShowMicrophone(role === 'speaker' && micOn));

				const joinUsername = sanitizeUsername(account?.user?.username || trimmed);
				const metadata = trimmed || avatar || getAvatar ? `${trimmed};${avatar || getAvatar || ''}` : '';
				const joinName = `${joinUsername};${metadata}`;
				const knownGuest = readKnownGuest(code as string);
				const knownGuestId = knownGuest && knownGuest.name === joinName ? knownGuest.guestId : null;
				if (knownGuestId) {
					const known = await dispatch(getMeetJoinStatus({ token: code as string, guestUserId: knownGuestId }));
					if (!isMountedRef.current) return;
					const knownStatus = getMeetJoinStatus.fulfilled.match(known) ? known.payload : null;
					if (knownStatus?.status === MeetJoinStatus.APPROVED && knownStatus.token) {
						setApprovedGuestId(knownGuestId);
						const nextUrl = normalizeSfuWsUrl(knownStatus.url);
						if (nextUrl) dispatch(voiceActions.setExternalSfuUrl(nextUrl));
						dispatch(voiceActions.setExternalToken(knownStatus.token));
						return;
					}
					if (!knownStatus || knownStatus.status === MeetJoinStatus.WAITING) {
						if (cameraOn && !keepManagedProcessor) {
							void startCamera(selectedCamera, false);
						}
						if (!isMountedRef.current) return;
						if (knownStatus) {
							setWaitingGuestId(knownGuestId);
						} else {
							setError(meetJoinFailureMessage(known.payload as MeetJoinRejection | undefined));
						}
						return;
					}
				}

				const result = await dispatch(
					generateMeetTokenExternal({
						token: code as string,
						username: joinUsername,
						metadata,
						isGuest: !isUser as boolean
					})
				);
				if ((!generateMeetTokenExternal.fulfilled.match(result) || !result.payload?.token) && cameraOn && !keepManagedProcessor) {
					void startCamera(selectedCamera, false);
				}
				if (!isMountedRef.current) return;
				if (generateMeetTokenExternal.rejected.match(result) && (result.payload as MeetJoinRejection | undefined)?.meetingFull) {
					setError(t('voiceWaiting.meetingFull'));
				}
				if (generateMeetTokenExternal.fulfilled.match(result) && !result.payload?.token) {
					const guestId = result.payload?.guest_user_id || null;
					rememberKnownGuest(code as string, guestId ? { guestId, name: joinName } : null);
					setWaitingGuestId(guestId);
				}
			} finally {
				isJoiningRef.current = false;
			}
		},
		[
			dispatch,
			username,
			isUser,
			code,
			avatar,
			getAvatar,
			cameraOn,
			micOn,
			stopMicTest,
			releaseCamera,
			startCamera,
			selectedCamera,
			account?.user?.username,
			t,
			meetJoinFailureMessage
		]
	);

	const executeJoinRef = useRef(executeJoin);
	executeJoinRef.current = executeJoin;

	// Handle Join Meeting
	const joinMeeting = useCallback(
		async (role: SfuJoinRole = 'speaker') => {
			const trimmed = username.trim();
			if (!trimmed) {
				setError('Please enter your name before joining the meeting.');
				return;
			}

			if (!/^[a-zA-Z0-9]+$/.test(trimmed)) {
				setError('Username must be containing only 0-9, a-z and A-Z.');
				return;
			}

			if (isJoiningRef.current) return;
			setError(null);

			isJoiningRef.current = true;
			// Keep the browser prompt on the Join click, before waiting for microphone access.
			requestExternalChatNotificationPermission();
			let hasAudioPermission = false;
			try {
				hasAudioPermission = await ensureMediaPermission('microphone', () => {
					void executeJoinRef.current(role);
				});
			} finally {
				isJoiningRef.current = false;
			}

			if (!hasAudioPermission) {
				return;
			}

			await executeJoinRef.current(role);
		},
		[username]
	);

	const requestFreshExternalMeetCredentials = useCallback(async (): Promise<{ token: string; url: string } | undefined> => {
		if (approvedGuestId) {
			const statusResult = await dispatch(getMeetJoinStatus({ token: code as string, guestUserId: approvedGuestId }));
			if (
				getMeetJoinStatus.fulfilled.match(statusResult) &&
				statusResult.payload?.status === MeetJoinStatus.APPROVED &&
				statusResult.payload.token
			) {
				return {
					token: statusResult.payload.token,
					url: normalizeSfuWsUrl(statusResult.payload.url)
				};
			}
		}

		const trimmedName = username.trim();
		const refreshMetadata = trimmedName || avatar || getAvatar ? `${trimmedName};${avatar || getAvatar || ''}` : '';
		const result = await dispatch(
			generateMeetTokenExternal({
				token: code as string,
				username: sanitizeUsername(account?.user?.username || trimmedName),
				metadata: refreshMetadata,
				isGuest: !isUser,
				silent: true
			})
		);
		if (generateMeetTokenExternal.fulfilled.match(result) && result.payload?.token) {
			return {
				token: result.payload.token,
				url: normalizeSfuWsUrl(result.payload.url)
			};
		}
		return undefined;
	}, [approvedGuestId, dispatch, code, username, avatar, getAvatar, account?.user?.username, isUser]);

	const handleRefreshToken = useCallback(async () => {
		try {
			const next = await requestFreshExternalMeetCredentials();
			if (!next) return undefined;
			if (next.url) {
				dispatch(voiceActions.setExternalSfuUrl(next.url));
			}
			return next.token;
		} catch (err) {
			console.error('Error refreshing external meet token:', err);
			return undefined;
		}
	}, [requestFreshExternalMeetCredentials, dispatch]);

	const handleSfuFailover = useCallback(
		async (failedServerUrl: string) => {
			try {
				const next = await requestFreshExternalMeetCredentials();
				if (!next?.url || next.url === failedServerUrl) {
					return undefined;
				}
				return next;
			} catch (err) {
				console.error('Error failing over external SFU endpoint:', err);
				return undefined;
			}
		},
		[requestFreshExternalMeetCredentials]
	);

	const containerRef = useRef<HTMLDivElement | null>(null);

	const handleFullScreen = useCallback(() => {
		if (!containerRef.current) return;

		if (!document.fullscreenElement) {
			containerRef.current
				.requestFullscreen()
				.then(() => dispatch(voiceActions.setFullScreen(true)))
				.catch((err) => {
					console.error(`Error attempting to enable fullscreen mode: ${err.message} (${err.name})`);
				});
		} else {
			document.exitFullscreen().then(() => dispatch(voiceActions.setFullScreen(false)));
		}
	}, [dispatch]);

	const handleCancelWaiting = useCallback(() => {
		setWaitingGuestId(null);
		setError(null);
		dispatch(voiceActions.resetExternalCall());
	}, [dispatch]);

	const handleLeaveRoom = useCallback(async () => {
		setApprovedGuestId(null);
		setError(null);
		dispatch(voiceActions.resetExternalCall());
	}, [dispatch]);

	const toggleChat = useCallback(() => {
		dispatch(voiceActions.setToggleChatBox());
	}, [dispatch]);

	return (
		<div className={`${getExternalToken ? 'mz-meeting-shell ' : ''}h-screen w-screen flex bg-black`}>
			{getExternalToken ? (
				<div ref={containerRef} className="mz-meeting-stage h-full flex-1 flex relative">
					<MezonSfuVoiceRoom
						token={getExternalToken}
						joinRole={joinRole}
						roomId={code as string}
						meetingId={meetingId}
						serverUrl={serverUrl}
						channelLabel={'Meeting Room'}
						isChatOpen={false}
						isFullScreen={!!isVoiceFullScreen}
						isExternalCalling={true}
						onRefreshToken={handleRefreshToken}
						onSfuFailover={handleSfuFailover}
						onLeaveRoom={handleLeaveRoom}
						onFullScreen={handleFullScreen}
						onToggleChat={toggleChat}
						username={username}
						cameraManagedExternally={Boolean(selectedBg)}
						customVideoTrack={shareCamera && selectedBg && customVideoTrack?.readyState === 'live' ? customVideoTrack : null}
						preferredCameraId={selectedCamera}
						onSelectCamera={handleSelectCamera}
						headerActions={
							shareCamera ? (
								<InMeetingBackgroundMenu selectedMode={selectedBg} onSelectMode={handleSelectBg} containerRef={containerRef} />
							) : undefined
						}
					/>
				</div>
			) : (
				<div className="relative overflow-hidden flex flex-col items-center justify-center min-h-screen bg-theme-primary text-theme-primary flex-1 p-4 overflow-y-auto">
					<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--mz-accent,#5265ec)_22%,transparent),transparent_55%),radial-gradient(ellipse_at_bottom_right,color-mix(in_srgb,var(--mz-orbit,#8b5cf6)_18%,transparent),transparent_55%)]" />
					<div className="relative z-10 w-full max-w-xl flex flex-col items-center">
						<div className="text-center mb-6">
							<p className="text-theme-muted text-sm mb-1">Choose your audio and video settings for</p>
							<h1 className="text-2xl font-bold text-theme-primary-active">Meeting now</h1>
						</div>

						<div className="mz-glass-modal w-full bg-theme-setting-primary border border-theme-primary rounded-2xl p-5 shadow-2xl flex flex-col items-center">
							<VideoPreview
								avatarExist={getAvatar}
								cameraOn={cameraOn}
								stream={processedStream}
								canvas={processorCanvas}
								onEffectClick={() => setShowBgSelector((prev) => !prev)}
								isEffectActive={showBgSelector || !!selectedBg}
							/>

							{/* Audio / Video Controls */}
							<div className="flex gap-3 mb-3 justify-center">
								<MicrophoneControl
									enabled={micOn}
									devices={microphones}
									outputDevices={speakers}
									selectedDeviceId={selectedMic}
									selectedOutputDeviceId={selectedSpeaker}
									onToggle={toggleMic}
									onSelect={handleSelectMic}
									onSelectOutput={handleSelectSpeaker}
									permissionState={microphonePermissionState}
									hasMicrophoneAccess={hasMicrophoneAccess ?? false}
									onPermissionRequest={requestMicPermission}
								/>
								<CameraControl
									enabled={cameraOn}
									devices={cameras}
									selectedDeviceId={selectedCamera}
									onToggle={toggleCamera}
									onSelect={handleSelectCamera}
									permissionState={cameraPermissionState}
									hasCameraAccess={hasCameraAccess ?? false}
									onPermissionRequest={requestCameraPermission}
								/>
							</div>

							{/* Mic test */}
							<div className="w-full flex items-center gap-3 mb-3">
								<button
									type="button"
									onClick={micTesting ? stopMicTest : startMicTest}
									className={`shrink-0 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${micTesting ? 'mz-btn-danger-glass bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-white' : 'border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active'}`}
								>
									{micTesting ? 'Stop test' : 'Test mic'}
								</button>
								<div className="flex-1 h-2 rounded-full bg-theme-setting-nav overflow-hidden" title="Microphone level">
									<div ref={micLevelRef} className="h-full w-0 bg-emerald-500 transition-[width] duration-100" />
								</div>
								<audio ref={monitorAudioRef} className="hidden" />
							</div>

							{showBgSelector && (
								<div className="w-full mb-3 p-3 bg-theme-setting-nav border border-theme-primary rounded-xl shadow-xl transition-all relative">
									<div className="flex justify-end mb-1">
										<button
											type="button"
											onClick={() => setShowBgSelector(false)}
											className="text-zinc-400 hover:text-white text-xs px-2 py-0.5 rounded hover:bg-zinc-800 transition-colors"
											title="Close"
										>
											✕
										</button>
									</div>
									<BackgroundSelector selectedMode={selectedBg} onSelectMode={handleSelectBg} disabled={!cameraOn} />
								</div>
							)}

							{/* Join Form */}
							<div className="w-full mt-2">
								{waitingGuestId ? (
									<div className="flex flex-col items-center gap-3 px-4 mb-3 text-center" data-meeting-waiting="true">
										<div className="flex items-center gap-2 text-base font-semibold text-theme-primary-active">
											<span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
											<span>{t('voiceWaiting.title')}</span>
										</div>
										<p className="text-sm text-theme-primary">{t('voiceWaiting.meetingSubtitle')}</p>
										<button
											type="button"
											onClick={handleCancelWaiting}
											data-meeting-cancel-waiting="true"
											className="mt-1 rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover px-6 py-2 text-sm font-medium text-theme-primary-active transition-colors"
										>
											{t('voiceWaiting.cancel')}
										</button>
									</div>
								) : (
									<>
										{loginPath && (
											<Link to={loginPath} className="block mb-3 text-center text-sm text-theme-primary-active underline">
												{t('login.loginToMezon')}
											</Link>
										)}
										<JoinForm
											loadingStatus={getJoinCallExtStatus}
											username={username}
											setUsername={setUsername}
											onJoin={joinMeeting}
										/>
									</>
								)}
							</div>

							{/* Error message */}
							{(error || micTestError) && (
								<div className="w-full mt-3 p-2 bg-red-900/50 border border-red-800 rounded-lg text-red-200 text-sm text-center">
									{error || micTestError}
								</div>
							)}
						</div>
					</div>

					{mobileAppLink && <OpenInMobileAppModal link={mobileAppLink} />}
					{desktopAppLink && !getExternalToken && (
						<OpenInDesktopAppModal link={desktopAppLink} onContinueInBrowser={dismissDesktopAppPopup} />
					)}
				</div>
			)}
		</div>
	);
}
