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
	authActions,
	generateMeetTokenExternal,
	selectAllAccount,
	selectExternalToken,
	selectGuestAccessToken,
	selectIsLogin,
	selectJoinCallExtStatus,
	selectShowCamera,
	selectVoiceFullScreen,
	useAppDispatch,
	voiceActions
} from '@mezon/store';
import { grpcCodeFromEnvelopeStatus } from '@mezon/transport';
import {
	GUEST_NAME,
	buildLoginPath,
	ensureMediaPermission,
	getPreferredInputDeviceId,
	reportMediaAccessError,
	setPreferredInputDeviceId,
	useMediaPermissions
} from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { Link, useLocation, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import { OpenInDesktopAppModal, readLandingMeetingDesktopAppLink } from '../../layouts/OpenInDesktopAppPrompt';
import { OpenInMobileAppModal, meetingMobileAppLinkFor } from '../../layouts/OpenInMobileAppPrompt';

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
	const mobileAppLink = useMemo(() => meetingMobileAppLinkFor(code), [code]);

	const getExternalToken = useSelector(selectExternalToken);
	const getJoinCallExtStatus = useSelector(selectJoinCallExtStatus);
	const getGuestAccessToken = useSelector(selectGuestAccessToken);
	const isVoiceFullScreen = useSelector(selectVoiceFullScreen);
	const roomCameraOn = useSelector(selectShowCamera);
	const cameraEnabled = getExternalToken ? joinRole === 'speaker' && roomCameraOn : cameraOn;
	// Audience cannot send video, so the room gets neither the pre-join camera nor its background menu
	const shareCamera = cameraEnabled && joinRole === 'speaker';
	// In-meeting without virtual background: let MezonSfuVoiceRoom own the raw camera track directly so tab switching does not depend on canvas processing
	const needsManagedCamera = getExternalToken ? Boolean(shareCamera && selectedBg) : cameraOn;

	useEffect(() => {
		function decodeJWT(token: string) {
			try {
				const parts = token.split('.');
				if (parts.length !== 3) throw new Error('JWT must have 3 parts');
				const payload = parts[1];
				const decoded = atob(payload);
				return JSON.parse(decoded);
			} catch (err) {
				toast.error(t('invalidJWT'));
				return {};
			}
		}

		function createGuestSessionData(token: string) {
			const payload = decodeJWT(token);
			const now = Math.floor(Date.now() / 1000);
			return {
				created: false,
				token,
				created_at: now,
				expires_at: payload.exp,
				refresh_expires_at: undefined,
				username: payload.usn || payload.usr || payload.sub || GUEST_NAME,
				user_id: payload.uid?.toString(),
				vars: payload.vrs || {},
				is_remember: false
			};
		}

		if (getGuestAccessToken && getGuestAccessToken !== '0') {
			const session = createGuestSessionData(getGuestAccessToken as string);
			dispatch(authActions.setSession(session));
			dispatch(authActions.checkSessionWithToken());
		}
	}, [getGuestAccessToken, dispatch, t]);

	useEffect(() => {
		if (typeof getJoinCallExtStatus === 'number' && getJoinCallExtStatus) {
			const errorCode = grpcCodeFromEnvelopeStatus(getJoinCallExtStatus);
			setError(errorExternal(errorCode === 16 ? 'invalid_meeting_link' : `error_${errorCode}`));
		}
	}, [getJoinCallExtStatus]);

	const serverUrl = process.env.NX_CHAT_APP_SFU_WS_URL || process.env.NX_CHAT_APP_MEET_WS_URL || '';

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
		};
	}, []);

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

	const isUser = !!(getDisplayName && getAvatar);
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
				requestExternalChatNotificationPermission();

				setError(null);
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

				const metadata = trimmed || avatar || getAvatar ? `${trimmed};${avatar || getAvatar || ''}` : '';
				const result = await dispatch(
					generateMeetTokenExternal({
						token: code as string,
						username: sanitizeUsername(account?.user?.username || trimmed),
						metadata,
						isGuest: !isUser as boolean
					})
				);
				if ((!generateMeetTokenExternal.fulfilled.match(result) || !result.payload?.token) && cameraOn && !keepManagedProcessor) {
					void startCamera(selectedCamera, false);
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
			account?.user?.username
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

	const handleRefreshToken = useCallback(async () => {
		try {
			const refreshMetadata = username || avatar || getAvatar ? `${username};${avatar || getAvatar || ''}` : '';
			const res = await dispatch(
				generateMeetTokenExternal({
					token: code as string,
					username: sanitizeUsername(account?.user?.username || username.trim()),
					metadata: refreshMetadata,
					isGuest: !isUser
				})
			).unwrap();
			return res?.token;
		} catch (err) {
			console.error('Error refreshing external meet token:', err);
			return undefined;
		}
	}, [dispatch, code, username, avatar, getAvatar, isUser]);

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

	const handleLeaveRoom = useCallback(async () => {
		dispatch(voiceActions.resetExternalCall());
	}, [dispatch]);

	const toggleChat = useCallback(() => {
		dispatch(voiceActions.setToggleChatBox());
	}, [dispatch]);

	return (
		<div className="h-screen w-screen flex bg-black">
			{getExternalToken ? (
				<div ref={containerRef} className="h-full flex-1 flex relative">
					<MezonSfuVoiceRoom
						token={getExternalToken}
						joinRole={joinRole}
						roomId={code as string}
						serverUrl={serverUrl}
						channelLabel={'Meeting Room'}
						isChatOpen={false}
						isFullScreen={!!isVoiceFullScreen}
						isExternalCalling={true}
						onRefreshToken={handleRefreshToken}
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
								{loginPath && (
									<Link to={loginPath} className="block mb-3 text-center text-sm text-theme-primary-active underline">
										{t('login.loginToMezon')}
									</Link>
								)}
								<JoinForm loadingStatus={getJoinCallExtStatus} username={username} setUsername={setUsername} onJoin={joinMeeting} />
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
