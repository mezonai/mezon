import { channelAppActions, generateMeetToken, selectCurrentUserId, selectSession, selectTheme, useAppDispatch } from '@mezon/store';
import { Loading } from '@mezon/ui';
import { getCappRemoteVideoState, subscribeCappRemoteVideoState, type ApiChannelAppResponseExtend } from '@mezon/utils';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { CappIsolatedKvStore, resolveCappStorageNamespace } from './cappKvStore';
import { CappPrivateVoiceController, type CappPrivateVoiceBridge } from './cappPrivateVoice';
import type { RemoteVideoTracksSnapshot, ValidatedMzaBundle, VoiceSessionSnapshot, WebViewStageSession } from './cappProtocol';
import {
	CapId,
	CapStatus,
	CappPaymentPolicyGuard,
	CappWasmComputeRunner,
	CappWebViewStageManager,
	EMPTY_VOICE_SESSION_SNAPSHOT,
	MAX_IN_FLIGHT_NET_REQS,
	SANDBOX_IFRAME_ATTRS,
	areRemoteVideoSnapshotsEqual,
	areVoiceSessionSnapshotsEqual,
	buildRetainedSandboxSrcDoc,
	buildScopedRemoteVideoState,
	cloneVoiceSessionSnapshot,
	decodeControlCapCall,
	decodeControlCapCancel,
	encodeControlCapResult,
	encodeControlCapStreamChunk,
	executeCappNetFetch,
	hasMzaMagic,
	loadAndValidateMzaBundle,
	normalizeVoiceRoomKey,
	parseMezonWebAppDataAssertion,
	resolveCappFetchUrl,
	resolveCappWireLimits,
	resolveRetainedSandboxBootstrapUrl
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

const webViewStageManager = new CappWebViewStageManager();
const DEFAULT_WASM_TIMEOUT_MS = 5000;
const HOST_SESSION_TTL_MS = 240_000;

function base64ToBytes(b64: string): Uint8Array {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function bytesToBase64(bytes: Uint8Array): string {
	let bin = '';
	for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]!);
	return btoa(bin);
}

interface CappHostViewProps {
	appChannel: ApiChannelAppResponseExtend;
	bundleUrl: string;
	fallbackWebView?: () => React.ReactNode;
	onConfirmPayment?: (req: {
		provider: string;
		productId: string;
		amountMinor: number;
		currency: string;
		kind: string;
		idempotencyKey: string;
	}) => Promise<{ approved: boolean; transactionId?: string }> | { approved: boolean; transactionId?: string };
	onPickMedia?: (options: Record<string, unknown>) => Promise<Record<string, unknown>>;
	voiceBridge?: CappPrivateVoiceBridge;
}

export const CappHostView: React.FC<CappHostViewProps> = React.memo(
	({ appChannel, bundleUrl, fallbackWebView, onConfirmPayment, onPickMedia, voiceBridge }) => {
	const dispatch = useAppDispatch();
	const appearanceTheme = useSelector(selectTheme);
	const accountUserId = useSelector(selectCurrentUserId);
	const sessionUserId = useSelector(selectSession)?.user_id;
	const currentUserId = (accountUserId || sessionUserId || '').trim();
	const mountRef = useRef<HTMLDivElement | null>(null);
	const iframeRef = useRef<HTMLIFrameElement | null>(null);
	const rendererRef = useRef<CappShadowRenderer | null>(null);

	const [status, setStatus] = useState<'loading' | 'ready' | 'fallback_webview' | 'error'>('loading');
	const [errorMsg, setErrorMsg] = useState<string>('');
	const [loadedBundle, setLoadedBundle] = useState<ValidatedMzaBundle | null>(null);
	const [stageSession, setStageSession] = useState<WebViewStageSession | null>(null);
	const [privateVoiceState, setPrivateVoiceState] = useState<VoiceSessionSnapshot>(() =>
		cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT)
	);

	const themeMode: 'light' | 'dark' = appearanceTheme === 'light' ? 'light' : 'dark';
	const themeModeRef = useRef(themeMode);
	themeModeRef.current = themeMode;
	const onConfirmPaymentRef = useRef(onConfirmPayment);
	onConfirmPaymentRef.current = onConfirmPayment;
	const onPickMediaRef = useRef(onPickMedia);
	onPickMediaRef.current = onPickMedia;
	const voiceBridgeRef = useRef(voiceBridge);
	voiceBridgeRef.current = voiceBridge;
	const voiceControllerRef = useRef<CappPrivateVoiceBridge | null>(null);

	useEffect(() => {
		rendererRef.current?.setTheme(themeMode);
	}, [themeMode]);

	useEffect(() => {
		let cancelled = false;
		const controller = new AbortController();

		const load = async () => {
			setStatus('loading');
			setErrorMsg('');
			setLoadedBundle(null);
			try {
				const fetchUrl = resolveCappFetchUrl(bundleUrl);
				const resp = await fetch(fetchUrl, { signal: controller.signal, credentials: 'omit' });
				if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
				const bytes = new Uint8Array(await resp.arrayBuffer());
				if (cancelled) return;

				if (!hasMzaMagic(bytes)) {
					setStatus('fallback_webview');
					return;
				}
				const validated = loadAndValidateMzaBundle(bytes);
				setLoadedBundle(validated);
				setStatus('ready');
			} catch (err) {
				if (cancelled) return;
				setErrorMsg(err instanceof Error ? err.message : String(err));
				setStatus('error');
			}
		};

		void load();
		return () => {
			cancelled = true;
			controller.abort();
		};
	}, [bundleUrl]);

	useEffect(() => {
		if (status !== 'ready' || !loadedBundle) return;
		const { bundle, wasmBytes } = loadedBundle;

		if (bundle.manifest.ui_mode === 'webview') {
			try {
				const session = webViewStageManager.open({
					instanceId: `web-${appChannel.app_id ?? bundle.manifest.id}`,
					manifest: bundle.manifest
				});
				setStageSession(session);
				return () => {
					session.close();
					setStageSession(null);
				};
			} catch (err) {
				setErrorMsg(err instanceof Error ? err.message : String(err));
				setStatus('error');
				return;
			}
		}

		if (!mountRef.current) return;

		let disposed = false;
		let sandboxInitSent = false;
		const container = mountRef.current;
		const tierMaxBytes = (bundle.manifest.requested_tier === 'elevated' ? 32 : 16) * 1024 * 1024;
		const quotaBytes = Math.min(tierMaxBytes, Math.floor(bundle.manifest.capabilities.kv_local_quota_mb * 1024 * 1024));
		const kvStore = currentUserId
			? new CappIsolatedKvStore({
					namespace: resolveCappStorageNamespace({ userId: currentUserId, hostAppId: appChannel.app_id, bundleUrl }),
					quotaBytes
				})
			: null;
		const audioMeterSubs = new Set<number>();
		const remoteVideoSubs = new Map<number, number>();
		const voiceSessionSubs = new Map<number, number>();
		const inFlightNetControllers = new Map<number, AbortController>();
		const sfuVoiceRoomEnabled = Boolean(bundle.manifest.capabilities.sfu_voice_room);
		const sfuRemoteVideoEnabled = Boolean(bundle.manifest.capabilities.sfu_remote_video || sfuVoiceRoomEnabled);
		const voiceController: CappPrivateVoiceBridge | null = sfuVoiceRoomEnabled
			? (voiceBridgeRef.current ??
				new CappPrivateVoiceController({
					appId: String(appChannel.app_id ?? bundle.manifest.id),
					channelId: String(appChannel.channel_id ?? ''),
					userId: currentUserId || '0',
					displayName: currentUserId || 'Mezon User',
					requestMeetToken: async (roomName) => {
						const resp = await dispatch(
							generateMeetToken({
								channelId: String(appChannel.channel_id ?? ''),
								roomName
							})
						).unwrap();
						return {
							token: typeof resp?.token === 'string' ? resp.token : '',
							url: typeof resp?.url === 'string' ? resp.url : ''
						};
					}
				}))
			: null;
		voiceControllerRef.current = voiceController;
		let remoteVideoSnapshot: RemoteVideoTracksSnapshot = { callActive: false, tracks: [] };
		let remoteVideoTracksById = new Map<string, MediaStreamTrack>();
		let voiceSessionSnapshot: VoiceSessionSnapshot = cloneVoiceSessionSnapshot(
			voiceController?.getSnapshot() ?? EMPTY_VOICE_SESSION_SNAPSHOT
		);
		setPrivateVoiceState(cloneVoiceSessionSnapshot(voiceSessionSnapshot));
		let cachedWebAppData = '';
		let cachedWebAppDataExpiresAtMs = 0;
		let inFlightHostSession: Promise<string> | null = null;

		const resolveHostWebAppData = async (forceRefresh: boolean): Promise<string> => {
			if (!forceRefresh && cachedWebAppData && Date.now() < cachedWebAppDataExpiresAtMs) {
				return cachedWebAppData;
			}
			if (!inFlightHostSession || forceRefresh) {
				const pending = (async () => {
					const resp = await dispatch(
						channelAppActions.generateAppUserHash({ appId: String(appChannel.app_id ?? bundle.manifest.id) })
					).unwrap();
					const rawData = typeof resp?.web_app_data === 'string' ? resp.web_app_data : '';
					if (!rawData) {
						throw Object.assign(new Error('Host session data unavailable'), { code: CapStatus.HOST_ERROR, isCappCapError: true });
					}
					cachedWebAppData = rawData;
					cachedWebAppDataExpiresAtMs = Date.now() + HOST_SESSION_TTL_MS;
					return rawData;
				})();
				inFlightHostSession = pending.finally(() => {
					if (inFlightHostSession === pending) {
						inFlightHostSession = null;
					}
				});
			}
			return inFlightHostSession;
		};

		const wasmRunner = wasmBytes
			? new CappWasmComputeRunner({
					loadBytes: () => wasmBytes,
					timeoutMs: DEFAULT_WASM_TIMEOUT_MS,
					requireWorker: true
				})
			: null;

		const sendToSandbox = (bytes: Uint8Array) => {
			if (disposed) return;
			iframeRef.current?.contentWindow?.postMessage({ type: 'mezon:capp:host-msg', payload: bytes }, '*');
		};

		const sendSandboxInit = () => {
			if (disposed || sandboxInitSent || !iframeRef.current?.contentWindow) return;
			sandboxInitSent = true;
			const supportedFeatures = ['surface2d', 'payments'];
			if (wasmBytes) supportedFeatures.push('wasm_compute');
			if (sfuRemoteVideoEnabled) supportedFeatures.push('sfu_remote_video');
			if (sfuVoiceRoomEnabled) supportedFeatures.push('sfu_voice_room');
			iframeRef.current.contentWindow.postMessage(
				{
					type: 'mezon:capp:init',
					payload: {
						appId: bundle.manifest.id,
						instanceId: `web-${appChannel.app_id ?? bundle.manifest.id}`,
						hostVersion: '2.4.0',
						userId: currentUserId || '0',
						displayName: currentUserId || 'Mezon User',
						channelId: String(appChannel.channel_id ?? ''),
						supportedFeatures,
						entrySource: loadedBundle.entryText,
						isModule: bundle.manifest.entry.toLowerCase().endsWith('.mjs')
					}
				},
				'*'
			);
		};

		const renderer = new CappShadowRenderer(container, {
			bundle,
			imageProxyAllowlist: bundle.manifest.capabilities.image_proxy_allowlist,
			theme: themeModeRef.current,
			limits: resolveCappWireLimits(bundle.manifest),
			sfuRemoteVideoEnabled,
			resolveRemoteVideoStream: (trackId) => {
				const track = remoteVideoTracksById.get(trackId);
				if (!track || typeof MediaStream === 'undefined') return null;
				return new MediaStream([track]);
			},
			sendControlMessage: sendToSandbox
		});
		rendererRef.current = renderer;

		const syncRemoteVideo = (notifySubscribers = true) => {
			if (disposed) return;
			if (!sfuRemoteVideoEnabled) {
				renderer.setAuthorizedRemoteVideoTracks([]);
				return;
			}
			const privateLive = voiceController?.getSnapshot().state === 'connected' ? voiceController.getRemoteVideoState() : null;
			const liveSource = privateLive ?? getCappRemoteVideoState();
			const next = buildScopedRemoteVideoState(liveSource, {
				appId: String(appChannel.app_id ?? bundle.manifest.id),
				channelId: String(appChannel.channel_id ?? '')
			});
			remoteVideoTracksById = next.tracksById;
			const authorizedIds: string[] = [];
			for (const desc of next.snapshot.tracks) {
				if (next.snapshot.callActive && desc.enabled && !desc.muted && next.tracksById.has(desc.trackId)) {
					authorizedIds.push(desc.trackId);
				}
			}
			const snapshotChanged = !areRemoteVideoSnapshotsEqual(remoteVideoSnapshot, next.snapshot);
			remoteVideoSnapshot = next.snapshot;
			renderer.setAuthorizedRemoteVideoTracks(authorizedIds);

			if (notifySubscribers && snapshotChanged) {
				for (const [reqId, seq] of remoteVideoSubs.entries()) {
					sendToSandbox(encodeControlCapStreamChunk(reqId, seq, false, remoteVideoSnapshot));
					remoteVideoSubs.set(reqId, seq + 1);
				}
			}
		};

		const pushVoiceSessionUpdate = () => {
			if (disposed || !voiceController) return;
			const nextSnap = cloneVoiceSessionSnapshot(voiceController.getSnapshot());
			setPrivateVoiceState(cloneVoiceSessionSnapshot(nextSnap));
			if (!areVoiceSessionSnapshotsEqual(voiceSessionSnapshot, nextSnap)) {
				voiceSessionSnapshot = nextSnap;
				for (const [reqId, seq] of voiceSessionSubs.entries()) {
					sendToSandbox(encodeControlCapStreamChunk(reqId, seq, false, voiceSessionSnapshot));
					voiceSessionSubs.set(reqId, seq + 1);
				}
			}
			syncRemoteVideo(true);
		};

		syncRemoteVideo(false);
		const unsubRemoteVideo = sfuRemoteVideoEnabled
			? subscribeCappRemoteVideoState(() => {
					syncRemoteVideo(true);
				})
			: null;
		const unsubPrivateVoice = voiceController
			? voiceController.subscribe(() => {
					pushVoiceSessionUpdate();
				})
			: null;

		const paymentGuard = new CappPaymentPolicyGuard({
			manifest: bundle.manifest,
			gestures: renderer.gestures,
			platform: 'web',
			onConfirmPayment: (req) => {
				if (!onConfirmPaymentRef.current) {
					throw Object.assign(new Error('Host payment confirmation UI is required'), { code: CapStatus.PERMISSION_DENIED });
				}
				return onConfirmPaymentRef.current(req);
			}
		});

		const handleMessage = async (ev: MessageEvent) => {
			if (disposed || ev.source !== iframeRef.current?.contentWindow || !ev.data) return;
			const msg = ev.data as { type?: string; payload?: unknown };
			if (msg.type === 'mezon:capp:sandbox-ready') {
				sendSandboxInit();
				return;
			}
			if (msg.type === 'mezon:capp:runtime-error' && typeof msg.payload === 'object' && msg.payload) {
				const message = String((msg.payload as { message?: unknown }).message ?? 'Sandbox runtime error');
				if (renderer.getHostTree().commitSeq === 0) {
					setErrorMsg(message);
					setStatus('error');
				} else {
					console.error('Capp sandbox runtime error:', message);
				}
				return;
			}
			if (msg.type === 'mezon:capp:commit' && msg.payload instanceof Uint8Array) {
				renderer.applyCommit(msg.payload);
				return;
			}
			if (msg.type === 'mezon:capp:surface2d' && msg.payload instanceof Uint8Array) {
				renderer.applySurface2dPacket(msg.payload);
				return;
			}
			if (msg.type === 'mezon:capp:cap-cancel' && msg.payload instanceof Uint8Array) {
				const cancel = decodeControlCapCancel(msg.payload);
				if (cancel) {
					audioMeterSubs.delete(cancel.reqId);
					remoteVideoSubs.delete(cancel.reqId);
					voiceSessionSubs.delete(cancel.reqId);
					const netCtrl = inFlightNetControllers.get(cancel.reqId);
					if (netCtrl) {
						inFlightNetControllers.delete(cancel.reqId);
						netCtrl.abort();
					}
					wasmRunner?.cancel(cancel.reqId, `Wasm compute request ${cancel.reqId} cancelled`);
				}
				return;
			}
			if (msg.type === 'mezon:capp:cap-call' && msg.payload instanceof Uint8Array) {
				const call = decodeControlCapCall(msg.payload);
				if (!call) return;
				try {
					let result: unknown = null;
					if (call.capId === CapId.KV) {
						if (!kvStore) {
							throw Object.assign(new Error('Authenticated user required for KV storage'), { code: CapStatus.PERMISSION_DENIED });
						}
						if (call.methodId === 1) {
							result = await kvStore.get(call.payload.key);
						} else if (call.methodId === 2) {
							result = await kvStore.set(call.payload.key, call.payload.value);
						} else if (call.methodId === 3) {
							result = await kvStore.delete(call.payload.key);
						} else {
							throw Object.assign(new Error(`Unsupported KV method ${call.methodId}`), { code: CapStatus.INVALID_ARGS });
						}
					} else if (call.capId === CapId.AUTH) {
						if (!bundle.manifest.capabilities.auth_audiences.length) {
							throw Object.assign(new Error('Host auth disabled for app without auth_audiences'), {
								code: CapStatus.PERMISSION_DENIED
							});
						}
						const aud = String(call.payload.audience ?? '');
						if (call.methodId === 1) {
							if (!bundle.manifest.capabilities.auth_audiences.includes(aud)) {
								throw Object.assign(new Error('Audience not allowlisted'), { code: CapStatus.PERMISSION_DENIED });
							}
							result = await resolveHostWebAppData(Boolean(call.payload.forceRefresh));
						} else if (call.methodId === 2) {
							if (aud && !bundle.manifest.capabilities.auth_audiences.includes(aud)) {
								throw Object.assign(new Error('Audience not allowlisted'), { code: CapStatus.PERMISSION_DENIED });
							}
							const webAppData = await resolveHostWebAppData(Boolean(call.payload.forceRefresh));
							result = parseMezonWebAppDataAssertion(webAppData, { id: currentUserId });
						} else {
							throw Object.assign(new Error(`Unsupported AUTH method ${call.methodId}`), { code: CapStatus.INVALID_ARGS });
						}
					} else if (call.capId === CapId.NET) {
						if (inFlightNetControllers.size >= MAX_IN_FLIGHT_NET_REQS) {
							throw Object.assign(new Error('Too many concurrent network requests'), { code: CapStatus.RATE_LIMITED });
						}
						const controller = new AbortController();
						inFlightNetControllers.set(call.reqId, controller);
						try {
							result = await executeCappNetFetch(call.payload, {
								allowlist: bundle.manifest.capabilities.network_allowlist,
								signal: controller.signal
							});
						} finally {
							inFlightNetControllers.delete(call.reqId);
						}
					} else if (call.capId === CapId.CHAT) {
						if (call.methodId === 1) {
							result = bundle.manifest.capabilities.chat_card_post;
						} else if (!bundle.manifest.capabilities.chat_card_post || !renderer.gestures.consume(call.gestureToken)) {
							throw Object.assign(new Error('Valid user_gesture_token required'), { code: CapStatus.GESTURE_REQUIRED });
						} else {
							result = { ok: true };
						}
					} else if (call.capId === CapId.MEDIA) {
						if (call.methodId === 1) {
							if (!bundle.manifest.capabilities.sfu_audio_meter) {
								throw Object.assign(new Error('sfu_audio_meter disabled in manifest'), { code: CapStatus.PERMISSION_DENIED });
							}
							audioMeterSubs.add(call.reqId);
							result = { subscribed: true };
						} else if (call.methodId === 2) {
							if (!renderer.gestures.consume(call.gestureToken)) {
								throw Object.assign(new Error('Valid user_gesture_token required'), { code: CapStatus.GESTURE_REQUIRED });
							}
							result = onPickMediaRef.current
								? await onPickMediaRef.current(call.payload)
								: { assetToken: 'media_web_default', mimeType: 'image/png', width: 512, height: 512, byteSize: 1024 };
						} else if (call.methodId === 3) {
							if (!sfuRemoteVideoEnabled) {
								throw Object.assign(new Error('sfu_remote_video disabled in manifest'), { code: CapStatus.PERMISSION_DENIED });
							}
							syncRemoteVideo(false);
							result = remoteVideoSnapshot;
						} else if (call.methodId === 4) {
							if (!sfuRemoteVideoEnabled) {
								throw Object.assign(new Error('sfu_remote_video disabled in manifest'), { code: CapStatus.PERMISSION_DENIED });
							}
							syncRemoteVideo(false);
							remoteVideoSubs.set(call.reqId, 2);
							result = { subscribed: true, snapshot: remoteVideoSnapshot };
						} else if (call.methodId >= 5 && call.methodId <= 11) {
							if (!sfuVoiceRoomEnabled || !voiceController) {
								throw Object.assign(new Error('sfu_voice_room disabled in manifest'), {
									code: CapStatus.PERMISSION_DENIED,
									isCappCapError: true
								});
							}
							if (call.methodId === 5) {
								if (!renderer.gestures.consume(call.gestureToken)) {
									throw Object.assign(new Error('Valid user_gesture_token required to join private voice room'), {
										code: CapStatus.GESTURE_REQUIRED,
										isCappCapError: true
									});
								}
								let roomKey = '';
								try {
									roomKey = normalizeVoiceRoomKey(String(call.payload.roomKey ?? ''));
								} catch (err) {
									throw Object.assign(err instanceof Error ? err : new Error('Invalid roomKey'), {
										code: CapStatus.INVALID_ARGS,
										isCappCapError: true
									});
								}
								const audio = call.payload.audio !== false;
								const video = Boolean(call.payload.video);
								await voiceController.join({ roomKey, audio, video });
								pushVoiceSessionUpdate();
								result = voiceSessionSnapshot;
							} else if (call.methodId === 6) {
								await voiceController.leave();
								pushVoiceSessionUpdate();
								result = voiceSessionSnapshot;
							} else if (call.methodId === 7 || call.methodId === 8 || call.methodId === 9) {
								if (typeof call.payload.enabled !== 'boolean') {
									throw Object.assign(new Error('enabled boolean required'), {
										code: CapStatus.INVALID_ARGS,
										isCappCapError: true
									});
								}
								const enabled = call.payload.enabled;
								if (enabled && !renderer.gestures.consume(call.gestureToken)) {
									throw Object.assign(new Error('Valid user_gesture_token required to enable media'), {
										code: CapStatus.GESTURE_REQUIRED,
										isCappCapError: true
									});
								}
								if (enabled && voiceController.getSnapshot().state !== 'connected') {
									throw Object.assign(new Error('Must join private voice room first'), {
										code: CapStatus.INVALID_ARGS,
										isCappCapError: true
									});
								}
								if (call.methodId === 7) {
									await voiceController.setMicrophoneEnabled(enabled);
								} else if (call.methodId === 8) {
									await voiceController.setCameraEnabled(enabled);
								} else {
									await voiceController.setScreenShareEnabled(enabled);
								}
								pushVoiceSessionUpdate();
								result = voiceSessionSnapshot;
							} else if (call.methodId === 10) {
								voiceSessionSnapshot = cloneVoiceSessionSnapshot(voiceController.getSnapshot());
								voiceSessionSubs.set(call.reqId, 2);
								result = { subscribed: true, snapshot: voiceSessionSnapshot };
							} else {
								voiceSessionSnapshot = cloneVoiceSessionSnapshot(voiceController.getSnapshot());
								result = voiceSessionSnapshot;
							}
						} else {
							throw Object.assign(new Error(`Unsupported MEDIA method ${call.methodId}`), { code: CapStatus.INVALID_ARGS });
						}
					} else if (call.capId === CapId.PAYMENTS) {
						if (call.methodId === 1) {
							result = bundle.manifest.capabilities.payments;
						} else if (call.methodId === 2) {
							result = await paymentGuard.handlePurchase(call.gestureToken, call.payload);
						} else {
							throw Object.assign(new Error(`Unsupported PAYMENTS method ${call.methodId}`), { code: CapStatus.INVALID_ARGS });
						}
					} else if (call.capId === CapId.COMPUTE) {
						if (!wasmRunner) {
							throw Object.assign(new Error('wasm_compute module not declared'), { code: CapStatus.PERMISSION_DENIED });
						}
						const fnName = String(call.payload.fnName ?? '');
						if (!fnName) {
							throw Object.assign(new Error('compute fnName required'), { code: CapStatus.INVALID_ARGS });
						}
						const out = await wasmRunner.invoke(fnName, base64ToBytes(String(call.payload.inputBase64 ?? '')), { reqId: call.reqId });
						result = { outputBase64: bytesToBase64(out) };
					}
					if (!disposed) {
						sendToSandbox(encodeControlCapResult(call.reqId, CapStatus.OK, result));
						if (call.capId === CapId.MEDIA && call.methodId === 4) {
							sendToSandbox(encodeControlCapStreamChunk(call.reqId, 1, false, remoteVideoSnapshot));
						}
						if (call.capId === CapId.MEDIA && call.methodId === 10) {
							sendToSandbox(encodeControlCapStreamChunk(call.reqId, 1, false, voiceSessionSnapshot));
						}
					}
				} catch (err: unknown) {
					if (!disposed) {
						const errObj = typeof err === 'object' && err !== null ? (err as { code?: unknown; isCappCapError?: boolean }) : null;
						const rawCode = errObj?.code;
						const hasKnownCapCode =
							typeof rawCode === 'number' &&
							Number.isInteger(rawCode) &&
							rawCode >= 0 &&
							rawCode <= CapStatus.HOST_ERROR &&
							(errObj?.isCappCapError === true || !(err instanceof DOMException));
						const code = hasKnownCapCode ? rawCode : CapStatus.HOST_ERROR;
						const message = hasKnownCapCode && err instanceof Error ? err.message : 'Host capability request failed';
						sendToSandbox(encodeControlCapResult(call.reqId, code, { error: message }));
					}
				}
			}
		};

		window.addEventListener('message', handleMessage);
		iframeRef.current?.contentWindow?.postMessage({ type: 'mezon:capp:ping' }, '*');
		return () => {
			disposed = true;
			window.removeEventListener('message', handleMessage);
			unsubRemoteVideo?.();
			unsubPrivateVoice?.();
			for (const ctrl of inFlightNetControllers.values()) {
				ctrl.abort();
			}
			inFlightNetControllers.clear();
			cachedWebAppData = '';
			cachedWebAppDataExpiresAtMs = 0;
			inFlightHostSession = null;
			remoteVideoSubs.clear();
			voiceSessionSubs.clear();
			audioMeterSubs.clear();
			voiceControllerRef.current = null;
			setPrivateVoiceState(cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT));
			voiceController?.dispose();
			kvStore?.close();
			wasmRunner?.terminate();
			renderer.destroy();
			rendererRef.current = null;
		};
	}, [status, loadedBundle, appChannel.app_id, appChannel.channel_id, bundleUrl, currentUserId, dispatch]);

	const sandboxSrcDoc = useMemo(() => {
		if (!loadedBundle || loadedBundle.bundle.manifest.ui_mode === 'webview') return '';
		return buildRetainedSandboxSrcDoc({
			enableWasm: Boolean(loadedBundle.wasmBytes),
			bootstrapUrl: resolveRetainedSandboxBootstrapUrl()
		});
	}, [loadedBundle]);

	if (status === 'fallback_webview' && fallbackWebView) {
		return <>{fallbackWebView()}</>;
	}

	if (status === 'error') {
		return (
			<div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 rounded-b-lg">
				<span className="text-sm opacity-80">Failed to load Capp bundle: {errorMsg}</span>
			</div>
		);
	}

	if (status === 'loading') {
		return (
			<div className="w-full h-full flex items-center justify-center rounded-b-lg">
				<Loading />
			</div>
		);
	}

	if (loadedBundle?.bundle.manifest.ui_mode === 'webview' && stageSession) {
		return (
			<div
				className="relative w-full h-full rounded-b-lg overflow-hidden"
				data-capp-id={loadedBundle.bundle.manifest.id}
				data-capp-presentation={stageSession.placement}
			>
				<iframe
					title={`capp-webview-stage-${loadedBundle.bundle.manifest.id}`}
					sandbox={stageSession.iframeAttrs.sandbox}
					allow={stageSession.iframeAttrs.allow}
					srcDoc={loadedBundle.entryText}
					className="w-full h-full border-0"
				/>
			</div>
		);
	}

	return (
		<div className="relative w-full h-full rounded-b-lg overflow-auto p-3" data-capp-id={loadedBundle?.bundle.manifest.id}>
			<iframe
				key={`${bundleUrl}:${currentUserId}`}
				ref={iframeRef}
				title={`capp-sandbox-${loadedBundle?.bundle.manifest.id ?? 'runtime'}`}
				sandbox={SANDBOX_IFRAME_ATTRS.sandbox}
				srcDoc={sandboxSrcDoc}
				className="hidden"
			/>
			{privateVoiceState.state === 'connected' ? (
				<div
					data-testid="capp-private-voice-bar"
					className="mb-2 flex items-center justify-between gap-2 rounded-md border border-theme-primary bg-theme-surface px-3 py-1.5 text-xs"
				>
					<div className="flex items-center gap-2">
						<span className="font-medium">Private Capp Voice</span>
						<span className="opacity-75">({Math.max(1, privateVoiceState.participants.length)} in room)</span>
						{privateVoiceState.localCameraEnabled ? <span className="opacity-75">· Cam On</span> : null}
						{privateVoiceState.localScreenEnabled ? <span className="opacity-75">· Screen On</span> : null}
					</div>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							aria-label="Private Voice Mute"
							onClick={() => void voiceControllerRef.current?.setMicrophoneEnabled(!privateVoiceState.localMicEnabled)}
							className="rounded px-2 py-0.5 border border-theme-primary"
						>
							{privateVoiceState.localMicEnabled ? 'Mute' : 'Unmute'}
						</button>
						<button
							type="button"
							aria-label="Leave Private Voice"
							onClick={() => void voiceControllerRef.current?.leave()}
							className="rounded px-2 py-0.5 border border-red-500 text-red-500"
						>
							Leave
						</button>
					</div>
				</div>
			) : null}
			<div ref={mountRef} className="w-full h-full" />
		</div>
	);
});
