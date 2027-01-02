import {
	channelAppActions,
	generateMeetToken,
	selectAllAccount,
	selectCurrentUserId,
	selectSession,
	selectTheme,
	useAppDispatch
} from '@mezon/store';
import { ThemeManager } from '@mezon/themes';
import { Loading } from '@mezon/ui';
import { getCappRemoteVideoState, subscribeCappRemoteVideoState, type ApiChannelAppResponseExtend } from '@mezon/utils';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { CappIsolatedKvStore, resolveCappStorageNamespace } from './cappKvStore';
import { CappPrivateVoiceController, type CappPrivateVoiceBridge } from './cappPrivateVoice';
import type {
	CappBundleTrustConfig,
	HostSessionAssertion,
	RemoteVideoTracksSnapshot,
	ValidatedMzaBundle,
	VideoQualityName,
	VoiceSessionSnapshot
} from './cappProtocol';
import {
	CURRENT_HOST_VERSION,
	CapId,
	CapStatus,
	CappPaymentPolicyGuard,
	CappWasmComputeRunner,
	Direction,
	EMPTY_VOICE_SESSION_SNAPSHOT,
	MAX_IN_FLIGHT_NET_REQS,
	MAX_MZA_DOWNLOAD_BYTES,
	MAX_WASM_INPUT_BYTES,
	SandboxWatchdog,
	ThemeTokenSet,
	ViewportClass,
	VisibilityState,
	areRemoteVideoSnapshotsEqual,
	areVoiceSessionSnapshotsEqual,
	buildScopedRemoteVideoState,
	cloneVoiceSessionSnapshot,
	decodeControlCapCall,
	decodeControlCapCancel,
	encodeControlCapResult,
	encodeControlCapStreamChunk,
	encodeControlHostUpdate,
	executeCappNetFetch,
	hasMzaMagic,
	isBlockedIpLiteral,
	loadAndValidateMzaBundle,
	normalizeVoiceRoomKey,
	parseMezonWebAppDataAssertion,
	resolveCappWireLimits,
	resolveRetainedSandboxBootstrapUrl,
	sha256Hex,
	validateBundleFetchUrl
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

const DEFAULT_WASM_TIMEOUT_MS = 5000;
const HOST_SESSION_TTL_MS = 240_000;
const CHAT_RATE_WINDOW_MS = 10_000;
const CHAT_RATE_MAX_CALLS = 5;

function decodeBase64Strict(b64: string): Uint8Array {
	if (typeof b64 !== 'string') {
		throw Object.assign(new Error('inputBase64 must be a string'), { code: CapStatus.INVALID_ARGS, isCappCapError: true });
	}
	try {
		const bin = atob(b64);
		if (bin.length > MAX_WASM_INPUT_BYTES) {
			throw Object.assign(new Error(`compute input exceeds ${MAX_WASM_INPUT_BYTES} byte limit`), {
				code: CapStatus.INVALID_ARGS,
				isCappCapError: true
			});
		}
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	} catch (err) {
		if (typeof err === 'object' && err !== null && 'isCappCapError' in err) throw err;
		throw Object.assign(new Error('Invalid base64 in compute inputBase64'), { code: CapStatus.INVALID_ARGS, isCappCapError: true });
	}
}

function bytesToBase64(bytes: Uint8Array): string {
	let bin = '';
	for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]!);
	return btoa(bin);
}

function isSafeDeepLinkTarget(target: string): boolean {
	if (!target || target.length > 2048) return false;
	for (let i = 0; i < target.length; i++) {
		const code = target.charCodeAt(i);
		if (code <= 0x20 || code === 0x7f || code === 0x5c) return false;
	}
	const hasInstallRoute = (rawPath: string): boolean => {
		const p = rawPath.replace(/^\/+/, '').toLowerCase();
		const match = (r: string) => p === r || p.startsWith(`${r}/`) || p.startsWith(`${r}?`) || p.startsWith(`${r}#`);
		return match('capp/install') || match('app/install');
	};
	if (target.startsWith('https://')) {
		try {
			const parsed = new URL(target);
			if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isBlockedIpLiteral(parsed.hostname)) {
				return false;
			}
			return !hasInstallRoute(parsed.pathname);
		} catch {
			return false;
		}
	}
	if (target.startsWith('mezon://') || target.startsWith('mezon.ai://')) {
		const rest = target.startsWith('mezon://') ? target.slice('mezon://'.length) : target.slice('mezon.ai://'.length);
		return Boolean(rest) && !rest.includes('@') && !hasInstallRoute(rest);
	}
	return false;
}

function extractOptionalSha256Pin(bundleUrl: string, appChannel: ApiChannelAppResponseExtend): { pin: string | null; invalid: boolean } {
	const sha256Re = /^[0-9a-f]{64}$/i;
	const tryUrl = (raw: string): { pin: string | null; invalid: boolean } | null => {
		try {
			const normalized = raw.replace(/^capp:\/\//i, 'https://');
			const u = new URL(normalized);
			if (u.searchParams.has('sha256')) {
				const q = (u.searchParams.get('sha256') ?? '').trim();
				return sha256Re.test(q) ? { pin: q.toLowerCase(), invalid: false } : { pin: null, invalid: true };
			}
			if (u.hash && u.hash.includes('sha256=')) {
				const hp = new URLSearchParams(u.hash.slice(1));
				const h = (hp.get('sha256') ?? '').trim();
				return sha256Re.test(h) ? { pin: h.toLowerCase(), invalid: false } : { pin: null, invalid: true };
			}
		} catch {
			return null;
		}
		return null;
	};
	const urlPin = tryUrl(bundleUrl);
	if (urlPin) return urlPin;
	const meta = appChannel as { bundle_sha256?: string; about?: string; about_me?: string };
	if (typeof meta.bundle_sha256 === 'string' && meta.bundle_sha256.trim()) {
		const p = meta.bundle_sha256.trim();
		return sha256Re.test(p) ? { pin: p.toLowerCase(), invalid: false } : { pin: null, invalid: true };
	}
	const about = typeof meta.about === 'string' ? meta.about : typeof meta.about_me === 'string' ? meta.about_me : '';
	const match = about.match(/\bsha256[:=]\s*([0-9a-f]{64})\b/i);
	if (match?.[1]) return { pin: match[1].toLowerCase(), invalid: false };
	return { pin: null, invalid: false };
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
	const digest = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

async function readBoundedResponseBytes(resp: Response, maxBytes: number): Promise<Uint8Array> {
	const contentLenRaw = typeof resp.headers?.get === 'function' ? resp.headers.get('content-length') : null;
	if (contentLenRaw) {
		const parsedLen = Number(contentLenRaw);
		if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
			throw new Error(`Capp bundle exceeds ${maxBytes} byte download limit`);
		}
	}
	const reader =
		resp.body && typeof (resp.body as ReadableStream<Uint8Array>).getReader === 'function'
			? (resp.body as ReadableStream<Uint8Array>).getReader()
			: null;
	if (reader) {
		const chunks: Uint8Array[] = [];
		let totalBytes = 0;
		let doneReading = false;
		while (!doneReading) {
			const { done, value } = await reader.read();
			if (done) {
				doneReading = true;
				continue;
			}
			if (value) {
				totalBytes += value.byteLength;
				if (totalBytes > maxBytes) {
					await reader.cancel().catch(() => undefined);
					throw new Error(`Capp bundle exceeds ${maxBytes} byte download limit`);
				}
				chunks.push(value);
			}
		}
		const out = new Uint8Array(totalBytes);
		let offset = 0;
		for (const chunk of chunks) {
			out.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return out;
	}
	const bytes = new Uint8Array(await resp.arrayBuffer());
	if (bytes.byteLength > maxBytes) {
		throw new Error(`Capp bundle exceeds ${maxBytes} byte download limit`);
	}
	return bytes;
}

interface PendingVoiceConsentRequest {
	reqId: number;
	kind: 'join' | 'microphone' | 'camera' | 'screen';
	appName: string;
	roomKey: string;
	audio: boolean;
	video: boolean;
	resolve: (approved: boolean) => void;
}

interface CappHostViewProps {
	appChannel: ApiChannelAppResponseExtend;
	bundleUrl: string;
	trustConfig?: CappBundleTrustConfig;
	sandboxWatchdogTimeoutMs?: number;
	onGetAuthToken?: (audience: string) => Promise<string> | string;
	onNetFetch?: (url: string, init: Record<string, unknown>) => Promise<{ status: number; headers: Record<string, string>; body: string }>;
	onPostCard?: (card: Record<string, unknown>) => Promise<void> | void;
	onReplyInteraction?: (payload: Record<string, unknown>) => Promise<void> | void;
	onOpenDeepLink?: (target: string) => Promise<void> | void;
	onLog?: (entry: Record<string, unknown>) => void;
	onSubscribeAudioMeter?: (emit: (sample: { levelRms: number; peakDb: number; timestampMs: number; speaking: boolean }) => void) => () => void;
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
	({
		appChannel,
		bundleUrl,
		trustConfig,
		sandboxWatchdogTimeoutMs,
		onGetAuthToken,
		onNetFetch,
		onPostCard,
		onReplyInteraction,
		onOpenDeepLink,
		onLog,
		onSubscribeAudioMeter,
		onConfirmPayment,
		onPickMedia,
		voiceBridge
	}) => {
		const { t } = useTranslation('channelVoice');
		const dispatch = useAppDispatch();
		const appearanceTheme = useSelector(selectTheme);
		const accountUserId = useSelector(selectCurrentUserId);
		const session = useSelector(selectSession);
		const account = useSelector((state: unknown) => (typeof selectAllAccount === 'function' ? selectAllAccount(state as never) : undefined));
		const sessionUserId = session?.user_id;
		const currentUserId = (accountUserId || sessionUserId || '').trim();
		const currentUsername = (account?.user?.username || session?.username || '').trim();
		const currentDisplayName = (account?.user?.display_name || currentUsername || 'Mezon User').trim();
		const currentAvatarUrl = account?.user?.avatar_url || undefined;

		const hostRootRef = useRef<HTMLDivElement | null>(null);
		const mountRef = useRef<HTMLDivElement | null>(null);
		const rendererRef = useRef<CappShadowRenderer | null>(null);
		const sendHostUpdateRef = useRef<(() => void) | null>(null);

		const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
		const [errorMsg, setErrorMsg] = useState<string>('');
		const [loadedBundle, setLoadedBundle] = useState<ValidatedMzaBundle | null>(null);
		const [voiceActionPending, setVoiceActionPending] = useState(false);
		const [voiceError, setVoiceError] = useState<string>('');
		const [privateVoiceState, setPrivateVoiceState] = useState<VoiceSessionSnapshot>(() =>
			cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT)
		);
		const [pendingVoiceConsent, setPendingVoiceConsent] = useState<PendingVoiceConsentRequest | null>(null);
		const pendingVoiceConsentRef = useRef<PendingVoiceConsentRequest | null>(null);
		pendingVoiceConsentRef.current = pendingVoiceConsent;
		const grantedVoiceDevicesRef = useRef<{ mic: boolean; camera: boolean; screen: boolean }>({ mic: false, camera: false, screen: false });
		const appNameRef = useRef(appChannel.app_name);
		appNameRef.current = appChannel.app_name;

		const themeMode: 'light' | 'dark' = ThemeManager.getAppearanceType(appearanceTheme);
		const themeModeRef = useRef(themeMode);
		themeModeRef.current = themeMode;
		const onGetAuthTokenRef = useRef(onGetAuthToken);
		onGetAuthTokenRef.current = onGetAuthToken;
		const onNetFetchRef = useRef(onNetFetch);
		onNetFetchRef.current = onNetFetch;
		const onPostCardRef = useRef(onPostCard);
		onPostCardRef.current = onPostCard;
		const onReplyInteractionRef = useRef(onReplyInteraction);
		onReplyInteractionRef.current = onReplyInteraction;
		const onOpenDeepLinkRef = useRef(onOpenDeepLink);
		onOpenDeepLinkRef.current = onOpenDeepLink;
		const onLogRef = useRef(onLog);
		onLogRef.current = onLog;
		const onSubscribeAudioMeterRef = useRef(onSubscribeAudioMeter);
		onSubscribeAudioMeterRef.current = onSubscribeAudioMeter;
		const onConfirmPaymentRef = useRef(onConfirmPayment);
		onConfirmPaymentRef.current = onConfirmPayment;
		const onPickMediaRef = useRef(onPickMedia);
		onPickMediaRef.current = onPickMedia;
		const voiceBridgeRef = useRef(voiceBridge);
		voiceBridgeRef.current = voiceBridge;
		const voiceControllerRef = useRef<CappPrivateVoiceBridge | null>(null);

		useEffect(() => {
			rendererRef.current?.setTheme(themeMode);
			sendHostUpdateRef.current?.();
		}, [themeMode]);

		useEffect(() => {
			let cancelled = false;
			const controller = new AbortController();

			const load = async () => {
				setStatus('loading');
				setErrorMsg('');
				setLoadedBundle(null);
				try {
					const fetchUrl = validateBundleFetchUrl(bundleUrl);
					const { pin: expectedSha256, invalid: invalidPin } = extractOptionalSha256Pin(bundleUrl, appChannel);
					if (invalidPin) {
						throw new Error('Malformed sha256 pin for Capp bundle');
					}
					const resp = await fetch(fetchUrl, { signal: controller.signal, credentials: 'omit' });
					if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
					if (resp.url) {
						try {
							const origUrl = new URL(fetchUrl);
							const finalUrl = new URL(resp.url);
							if (finalUrl.protocol !== 'https:' || isBlockedIpLiteral(finalUrl.hostname)) {
								throw new Error('Blocked Capp bundle redirect target');
							}
							if (finalUrl.origin !== origUrl.origin && !expectedSha256) {
								throw new Error('Blocked cross-origin Capp bundle redirect without sha256 pin');
							}
						} catch (err) {
							if (err instanceof Error && err.message.includes('Blocked')) throw err;
						}
					}
					const bytes = await readBoundedResponseBytes(resp, MAX_MZA_DOWNLOAD_BYTES);
					if (cancelled) return;

					if (!hasMzaMagic(bytes)) {
						throw new Error('Invalid Capp bundle: missing MZA1 magic header');
					}
					if (expectedSha256) {
						const actualSha256 = await computeSha256Hex(bytes);
						if (actualSha256 !== expectedSha256) {
							throw new Error('Capp bundle sha256 pin mismatch');
						}
					}
					const validated = await loadAndValidateMzaBundle(bytes, trustConfig);
					if (cancelled) return;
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
		}, [bundleUrl, trustConfig]);

		useEffect(() => {
			if (status !== 'ready' || !loadedBundle) return;
			const { bundle, wasmBytes } = loadedBundle;

			if (!mountRef.current) return;

			let disposed = false;
			let sandboxInitSent = false;
			let sandboxMounted = false;
			let sandboxWorker: Worker | null = null;
			let workerTerminateTimer: ReturnType<typeof setTimeout> | null = null;
			const terminateWorkerNow = () => {
				if (workerTerminateTimer) {
					clearTimeout(workerTerminateTimer);
					workerTerminateTimer = null;
				}
				if (sandboxWorker) {
					try {
						sandboxWorker.onmessage = null;
						sandboxWorker.onerror = null;
						sandboxWorker.terminate();
					} catch {
						// ignore worker terminate errors during teardown
					}
					sandboxWorker = null;
				}
			};
			const container = mountRef.current;
			const tierMaxBytes = (bundle.manifest.requested_tier === 'elevated' ? 32 : 16) * 1024 * 1024;
			const rawQuotaMb = Number.isFinite(bundle.manifest.capabilities.kv_local_quota_mb)
				? Math.max(0, bundle.manifest.capabilities.kv_local_quota_mb)
				: 0;
			const quotaBytes = Math.min(tierMaxBytes, Math.floor(rawQuotaMb * 1024 * 1024));
			const kvStore = currentUserId
				? new CappIsolatedKvStore({
						namespace: resolveCappStorageNamespace({ userId: currentUserId, hostAppId: appChannel.app_id, bundleUrl }),
						quotaBytes
					})
				: null;

			const audioMeterSubs = new Map<number, number>();
			let unsubHostAudioMeter: (() => void) | null = null;
			const remoteVideoSubs = new Map<number, number>();
			const voiceSessionSubs = new Map<number, number>();
			const inFlightNetControllers = new Map<number, AbortController>();
			const chatTimestamps: number[] = [];

			const sfuVoiceRoomEnabled = Boolean(bundle.manifest.capabilities.sfu_voice_room);
			const channelRemoteVideoEnabled = Boolean(bundle.manifest.capabilities.sfu_remote_video);
			const videoTileCapEnabled = channelRemoteVideoEnabled || sfuVoiceRoomEnabled;

			const voiceController: CappPrivateVoiceBridge | null = sfuVoiceRoomEnabled
				? (voiceBridgeRef.current ??
					new CappPrivateVoiceController({
						appId: String(appChannel.app_id ?? bundle.manifest.id),
						channelId: String(appChannel.channel_id ?? ''),
						userId: currentUserId || '0',
						displayName: currentDisplayName,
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
			grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };

			let remoteVideoSnapshot: RemoteVideoTracksSnapshot = { callActive: false, tracks: [] };
			let remoteVideoTracksById = new Map<string, MediaStreamTrack>();
			let voiceSessionSnapshot: VoiceSessionSnapshot = cloneVoiceSessionSnapshot(
				voiceController?.getSnapshot() ?? EMPTY_VOICE_SESSION_SNAPSHOT
			);
			setPrivateVoiceState(cloneVoiceSessionSnapshot(voiceSessionSnapshot));
			setVoiceError('');

			const FORCE_REFRESH_COOLDOWN_MS = 5_000;
			let lastForceRefreshMs = 0;
			let cachedHostAssertion: HostSessionAssertion | null = null;
			let inFlightHostSession: Promise<HostSessionAssertion> | null = null;
			let inFlightForceHostSession: Promise<HostSessionAssertion> | null = null;
			let hostSessionSeq = 0;
			let latestAppliedSeq = 0;

			const resolveHostSession = async (forceRefresh: boolean): Promise<HostSessionAssertion> => {
				const nowMs = Date.now();
				if (!forceRefresh && cachedHostAssertion && nowMs < cachedHostAssertion.expiresAtMs) {
					return cachedHostAssertion;
				}
				if (!forceRefresh && inFlightHostSession) {
					return inFlightHostSession;
				}
				if (forceRefresh && inFlightForceHostSession) {
					return inFlightForceHostSession;
				}
				if (forceRefresh && lastForceRefreshMs > 0 && nowMs - lastForceRefreshMs < FORCE_REFRESH_COOLDOWN_MS) {
					throw Object.assign(new Error('Host auth forceRefresh rate limited; wait before retrying'), {
						code: CapStatus.RATE_LIMITED,
						isCappCapError: true
					});
				}
				if (forceRefresh) {
					lastForceRefreshMs = nowMs;
				}

				const mySeq = ++hostSessionSeq;
				const pending = (async (): Promise<HostSessionAssertion> => {
					const resp = await dispatch(
						channelAppActions.generateAppUserHash({ appId: String(appChannel.app_id ?? bundle.manifest.id) })
					).unwrap();
					const rawData = typeof resp?.web_app_data === 'string' ? resp.web_app_data : '';
					if (!rawData) {
						throw Object.assign(new Error('Host session data unavailable'), { code: CapStatus.HOST_ERROR, isCappCapError: true });
					}
					const parsed = parseMezonWebAppDataAssertion(
						rawData,
						{
							id: currentUserId,
							username: currentUsername,
							displayName: currentDisplayName,
							avatarUrl: currentAvatarUrl
						},
						HOST_SESSION_TTL_MS,
						Date.now()
					);
					if (parsed.authDate > 0 && Date.now() >= parsed.expiresAtMs) {
						throw Object.assign(new Error('Host session assertion expired'), {
							code: CapStatus.HOST_ERROR,
							isCappCapError: true
						});
					}
					if (mySeq >= latestAppliedSeq && !disposed) {
						latestAppliedSeq = mySeq;
						cachedHostAssertion = parsed;
					}
					return parsed;
				})().finally(() => {
					if (inFlightHostSession === pending) {
						inFlightHostSession = null;
					}
					if (inFlightForceHostSession === pending) {
						inFlightForceHostSession = null;
					}
				});

				inFlightHostSession = pending;
				if (forceRefresh) {
					inFlightForceHostSession = pending;
				}
				return pending;
			};

			const wasmRunner = wasmBytes
				? new CappWasmComputeRunner({
						loadBytes: () => wasmBytes,
						timeoutMs: DEFAULT_WASM_TIMEOUT_MS,
						requireWorker: true
					})
				: null;

			const postToSandbox = (message: { type: string; payload?: unknown }, transferables?: Transferable[]) => {
				if (!sandboxWorker) return;
				if (transferables && transferables.length > 0) {
					try {
						sandboxWorker.postMessage(message, transferables);
						return;
					} catch {
						// Fallback for mocks that do not accept transfer lists.
					}
				}
				sandboxWorker.postMessage(message);
			};

			const sendToSandbox = (bytes: Uint8Array) => {
				if (disposed) return;
				const transfer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? [bytes.buffer] : undefined;
				postToSandbox({ type: 'mezon:capp:host-msg', payload: bytes }, transfer);
			};

			const sendHostUpdate = () => {
				if (disposed || !sandboxInitSent) return;
				const rect = typeof container.getBoundingClientRect === 'function' ? container.getBoundingClientRect() : null;
				const widthDp = rect && rect.width > 0 ? rect.width : typeof window !== 'undefined' ? window.innerWidth || 800 : 800;
				const heightDp = rect && rect.height > 0 ? rect.height : typeof window !== 'undefined' ? window.innerHeight || 600 : 600;
				const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
				sendToSandbox(
					encodeControlHostUpdate({
						viewportClass: widthDp < 600 ? ViewportClass.COMPACT : ViewportClass.REGULAR,
						widthDp,
						heightDp,
						themeTokenSet: themeModeRef.current === 'dark' ? ThemeTokenSet.DARK : ThemeTokenSet.LIGHT,
						dir: Direction.LTR,
						visibilityState: isHidden ? VisibilityState.HIDDEN : VisibilityState.VISIBLE,
						locale: typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US'
					})
				);
			};
			sendHostUpdateRef.current = sendHostUpdate;

			const effectiveWatchdogMs = sandboxWatchdogTimeoutMs ?? (bundle.manifest.requested_tier === 'elevated' ? 10_000 : 5_000);
			const watchdog = new SandboxWatchdog(
				effectiveWatchdogMs,
				() => {
					if (disposed || !sandboxInitSent) return;
					postToSandbox({ type: 'mezon:capp:heartbeat', payload: { ts: Date.now() } });
				},
				() => {
					if (disposed) return;
					cleanupSandbox(false);
					setErrorMsg('Capp sandbox became unresponsive (watchdog timeout)');
					setStatus('error');
				}
			);

			const sendSandboxInit = () => {
				if (disposed || sandboxInitSent || !sandboxWorker) return;
				sandboxInitSent = true;
				const supportedFeatures = ['surface2d'];
				if (bundle.manifest.capabilities.payments && Boolean(onConfirmPaymentRef.current)) {
					supportedFeatures.push('payments');
				}
				if (bundle.manifest.capabilities.chat_card_post) {
					supportedFeatures.push('chat_card_post');
				}
				if (wasmBytes) supportedFeatures.push('wasm_compute');
				if (channelRemoteVideoEnabled) supportedFeatures.push('sfu_remote_video');
				if (sfuVoiceRoomEnabled) supportedFeatures.push('sfu_voice_room');
				if (bundle.manifest.capabilities.sfu_audio_meter && Boolean(onSubscribeAudioMeterRef.current)) {
					supportedFeatures.push('sfu_audio_meter');
				}

				const scopedUserId = currentUserId ? sha256Hex(`${bundle.manifest.id}:${currentUserId}`) : '0';
				const rawChannelId = String(appChannel.channel_id ?? '');
				const scopedChannelId = rawChannelId ? sha256Hex(`${bundle.manifest.id}:${rawChannelId}`) : '';

				postToSandbox({
					type: 'mezon:capp:init',
					payload: {
						appId: bundle.manifest.id,
						instanceId: `web-${appChannel.app_id ?? bundle.manifest.id}`,
						hostVersion: CURRENT_HOST_VERSION,
						userId: scopedUserId,
						displayName: currentDisplayName,
						channelId: scopedChannelId,
						supportedFeatures,
						entryWasmBytes: loadedBundle.entryBytes,
						maxHeapBytes: bundle.manifest.requested_tier === 'elevated' ? 64 * 1024 * 1024 : 32 * 1024 * 1024,
						maxWasmBytes: bundle.manifest.requested_tier === 'elevated' ? 8 * 1024 * 1024 : 4 * 1024 * 1024
					}
				});
				sendHostUpdate();
				watchdog.start();
			};

			const renderer = new CappShadowRenderer(container, {
				bundle,
				imageProxyAllowlist: bundle.manifest.capabilities.image_proxy_allowlist,
				theme: themeModeRef.current,
				limits: resolveCappWireLimits(bundle.manifest),
				sfuRemoteVideoEnabled: videoTileCapEnabled,
				resolveRemoteVideoStream: (trackId, _quality: VideoQualityName) => {
					const track = remoteVideoTracksById.get(trackId);
					if (!track || typeof MediaStream === 'undefined') return null;
					return new MediaStream([track]);
				},
				sendControlMessage: sendToSandbox
			});
			rendererRef.current = renderer;

			const syncRemoteVideo = (notifySubscribers = true) => {
				if (disposed) return;
				if (!videoTileCapEnabled) {
					renderer.setAuthorizedRemoteVideoTracks([]);
					return;
				}
				const privateLive = voiceController?.getSnapshot().state === 'connected' ? voiceController.getRemoteVideoState() : null;
				let liveSource = privateLive;
				if (!liveSource) {
					if (channelRemoteVideoEnabled) {
						const globalLive = getCappRemoteVideoState();
						const targetChannelId = String(appChannel.channel_id ?? '');
						const targetClanId = String(appChannel.clan_id ?? '');
						const roomMatches = Boolean(targetChannelId) && globalLive.roomId === targetChannelId;
						const clanMatches = !globalLive.clanId || !targetClanId || globalLive.clanId === targetClanId;
						liveSource =
							globalLive.callActive && roomMatches && clanMatches ? globalLive : { callActive: false, roomId: null, entries: [] };
					} else {
						liveSource = { callActive: false, roomId: null, entries: [] };
					}
				}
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
				if (nextSnap.state === 'disconnected') {
					if (pendingVoiceConsentRef.current) {
						pendingVoiceConsentRef.current.resolve(false);
					}
					grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };
				}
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
			const unsubRemoteVideo = channelRemoteVideoEnabled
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
						throw Object.assign(new Error('Host payment confirmation UI is required'), {
							code: CapStatus.PERMISSION_DENIED,
							isCappCapError: true
						});
					}
					return onConfirmPaymentRef.current(req);
				}
			});

			const handleCancelRequest = (reqId: number) => {
				audioMeterSubs.delete(reqId);
				if (audioMeterSubs.size === 0 && unsubHostAudioMeter) {
					unsubHostAudioMeter();
					unsubHostAudioMeter = null;
				}
				remoteVideoSubs.delete(reqId);
				voiceSessionSubs.delete(reqId);
				if (pendingVoiceConsentRef.current?.reqId === reqId) {
					pendingVoiceConsentRef.current.resolve(false);
				}
				const netCtrl = inFlightNetControllers.get(reqId);
				if (netCtrl) {
					inFlightNetControllers.delete(reqId);
					netCtrl.abort();
				}
				wasmRunner?.cancel(reqId, `Wasm compute request ${reqId} cancelled`);
			};

			let resizeObserver: ResizeObserver | null = null;
			const cleanupSandbox = (dispatchUnmount: boolean) => {
				if (disposed) return;
				disposed = true;
				if (sandboxWorker) {
					if (dispatchUnmount && sandboxInitSent) {
						const workerToClose = sandboxWorker;
						workerToClose.onerror = null;
						workerToClose.onmessage = (ev: MessageEvent) => {
							const msg = ev.data as { type?: string } | null;
							if (msg?.type === 'mezon:capp:unmounted') {
								terminateWorkerNow();
							}
						};
						try {
							workerToClose.postMessage({ type: 'mezon:capp:lifecycle', payload: { action: 'unmount' } });
						} catch {
							terminateWorkerNow();
						}
						if (sandboxWorker) {
							workerTerminateTimer = setTimeout(terminateWorkerNow, 50);
						}
					} else {
						terminateWorkerNow();
					}
				}
				sendHostUpdateRef.current = null;
				watchdog.stop();
				resizeObserver?.disconnect();
				if (typeof window !== 'undefined') {
					window.removeEventListener('resize', sendHostUpdate);
					window.removeEventListener('keydown', handleEscapeCapture, true);
				}
				if (typeof document !== 'undefined') {
					document.removeEventListener('visibilitychange', handleVisibilityChange);
				}
				unsubHostAudioMeter?.();
				unsubRemoteVideo?.();
				unsubPrivateVoice?.();
				for (const ctrl of inFlightNetControllers.values()) {
					ctrl.abort();
				}
				inFlightNetControllers.clear();
				cachedHostAssertion = null;
				inFlightHostSession = null;
				inFlightForceHostSession = null;
				remoteVideoSubs.clear();
				voiceSessionSubs.clear();
				audioMeterSubs.clear();
				if (pendingVoiceConsentRef.current) {
					pendingVoiceConsentRef.current.resolve(false);
				}
				grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };
				voiceControllerRef.current = null;
				setPrivateVoiceState(cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT));
				voiceController?.dispose();
				kvStore?.close();
				wasmRunner?.terminate();
				renderer.destroy();
				rendererRef.current = null;
			};

			let logWindowStartMs = Date.now();
			let logWindowCount = 0;
			const normalizeLogLevel = (raw: unknown): 'debug' | 'info' | 'warn' | 'error' => {
				if (raw === 'debug' || raw === 'warn' || raw === 'error') return raw;
				return 'info';
			};

			const handleSandboxMessageData = async (rawData: unknown) => {
				if (disposed || !rawData) return;
				const msg = rawData as { type?: string; payload?: unknown };
				if (msg.type === 'mezon:capp:sandbox-ready') {
					if (sandboxInitSent) {
						const isPong = typeof msg.payload === 'object' && msg.payload !== null && (msg.payload as { pong?: unknown }).pong === true;
						if (isPong) return;
						cleanupSandbox(false);
						setErrorMsg('Capp sandbox worker reloaded unexpectedly and was terminated');
						setStatus('error');
						return;
					}
					sendSandboxInit();
					return;
				}
				if (msg.type === 'mezon:capp:mounted') {
					sandboxMounted = true;
					return;
				}
				if (msg.type === 'mezon:capp:heartbeat-ack') {
					watchdog.pong();
					return;
				}
				if (msg.type === 'mezon:capp:log' && typeof msg.payload === 'object' && msg.payload) {
					const now = Date.now();
					if (now - logWindowStartMs >= 1000) {
						logWindowStartMs = now;
						logWindowCount = 0;
					}
					if (logWindowCount >= 200) return;
					logWindowCount += 1;
					const rawLog = msg.payload as { level?: unknown; message?: unknown };
					onLogRef.current?.({
						level: normalizeLogLevel(rawLog.level),
						message: String(rawLog.message ?? '').slice(0, 4096)
					});
					return;
				}
				if (msg.type === 'mezon:capp:runtime-error' && typeof msg.payload === 'object' && msg.payload) {
					const rawErr = msg.payload as { message?: unknown; mounted?: unknown };
					const message = String(rawErr.message ?? 'Sandbox runtime error');
					const isMounted = rawErr.mounted === true || (rawErr.mounted !== false && sandboxMounted);
					if (!isMounted || renderer.getHostTree().commitSeq === 0) {
						cleanupSandbox(false);
						setErrorMsg(message);
						setStatus('error');
					} else {
						console.error('Capp sandbox runtime error:', message);
					}
					return;
				}
				if (msg.type === 'mezon:capp:commit' && msg.payload instanceof Uint8Array) {
					try {
						renderer.applyCommit(msg.payload);
					} catch (err) {
						const message = err instanceof Error ? err.message : String(err);
						if (renderer.getHostTree().isQuarantined || renderer.getHostTree().commitSeq === 0) {
							setErrorMsg(
								renderer.getHostTree().isQuarantined ? 'Capp terminated after repeated invalid UI commits (quarantined)' : message
							);
							setStatus('error');
						} else {
							console.error('Capp commit error:', message);
						}
					}
					return;
				}
				if (msg.type === 'mezon:capp:surface2d' && msg.payload instanceof Uint8Array) {
					try {
						renderer.applySurface2dPacket(msg.payload);
					} catch (err) {
						console.error('Capp surface2d error:', err);
					}
					return;
				}
				if (msg.type === 'mezon:capp:cap-cancel' && msg.payload instanceof Uint8Array) {
					const cancel = decodeControlCapCancel(msg.payload);
					if (cancel) {
						handleCancelRequest(cancel.reqId);
					}
					return;
				}
				if (msg.type === 'mezon:capp:cap-call' && msg.payload instanceof Uint8Array) {
					const cancel = decodeControlCapCancel(msg.payload);
					if (cancel) {
						handleCancelRequest(cancel.reqId);
						return;
					}
					const call = decodeControlCapCall(msg.payload);
					if (!call) return;
					if (call.payloadError) {
						sendToSandbox(encodeControlCapResult(call.reqId, CapStatus.INVALID_ARGS, { error: call.payloadError }));
						return;
					}
					try {
						let result: unknown = null;
						if (call.capId === CapId.KV) {
							if (!kvStore) {
								throw Object.assign(new Error('Authenticated user required for KV storage'), {
									code: CapStatus.PERMISSION_DENIED,
									isCappCapError: true
								});
							}
							if (call.methodId === 1) {
								result = await kvStore.get(call.payload.key);
							} else if (call.methodId === 2) {
								result = await kvStore.set(call.payload.key, call.payload.value);
							} else if (call.methodId === 3) {
								result = await kvStore.delete(call.payload.key);
							} else if (call.methodId === 4) {
								result = await kvStore.listKeys(call.payload.prefix);
							} else if (call.methodId === 5) {
								result = await kvStore.usageBytes();
							} else {
								throw Object.assign(new Error(`Unsupported KV method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
						} else if (call.capId === CapId.AUTH) {
							if (!bundle.manifest.capabilities.auth_audiences.length) {
								throw Object.assign(new Error('Host auth disabled for app without auth_audiences'), {
									code: CapStatus.PERMISSION_DENIED,
									isCappCapError: true
								});
							}
							const aud = String(call.payload.audience ?? '');
							if (call.methodId === 1) {
								if (!bundle.manifest.capabilities.auth_audiences.includes(aud)) {
									throw Object.assign(new Error('Audience not allowlisted'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								if (!onGetAuthTokenRef.current) {
									throw Object.assign(new Error('Audience-bound Ed25519 auth.getToken delegate unavailable on host'), {
										code: CapStatus.HOST_ERROR,
										isCappCapError: true
									});
								}
								const jwt = await onGetAuthTokenRef.current(aud);
								if (typeof jwt !== 'string' || jwt.split('.').length !== 3) {
									throw Object.assign(new Error('Host auth.getToken returned invalid JWT'), {
										code: CapStatus.HOST_ERROR,
										isCappCapError: true
									});
								}
								result = jwt;
							} else if (call.methodId === 2) {
								if (aud && !bundle.manifest.capabilities.auth_audiences.includes(aud)) {
									throw Object.assign(new Error('Audience not allowlisted'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								result = await resolveHostSession(Boolean(call.payload.forceRefresh));
							} else {
								throw Object.assign(new Error(`Unsupported AUTH method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
						} else if (call.capId === CapId.NET) {
							if (inFlightNetControllers.has(call.reqId)) {
								throw Object.assign(new Error(`Duplicate in-flight network reqId ${call.reqId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
							if (inFlightNetControllers.size >= MAX_IN_FLIGHT_NET_REQS) {
								throw Object.assign(new Error('Too many concurrent network requests'), {
									code: CapStatus.RATE_LIMITED,
									isCappCapError: true
								});
							}
							const controller = new AbortController();
							inFlightNetControllers.set(call.reqId, controller);
							try {
								result = await executeCappNetFetch(call.payload, {
									allowlist: bundle.manifest.capabilities.network_allowlist,
									signal: controller.signal,
									fetchImpl: onNetFetchRef.current
										? async (url, init) => {
												const res = await onNetFetchRef.current!(String(url), (init as Record<string, unknown>) ?? {});
												return {
													status: res.status,
													type: 'basic',
													headers: new Headers(res.headers),
													text: async () => res.body
												} as unknown as Response;
											}
										: undefined
								});
							} finally {
								if (inFlightNetControllers.get(call.reqId) === controller) {
									inFlightNetControllers.delete(call.reqId);
								}
							}
						} else if (call.capId === CapId.CHAT) {
							if (call.methodId === 1) {
								result = bundle.manifest.capabilities.chat_card_post;
							} else if (call.methodId === 4) {
								if (!renderer.gestures.consume(call.gestureToken)) {
									throw Object.assign(new Error('Valid user_gesture_token required'), {
										code: CapStatus.GESTURE_REQUIRED,
										isCappCapError: true
									});
								}
								const now = Date.now();
								while (chatTimestamps.length > 0 && now - chatTimestamps[0]! > CHAT_RATE_WINDOW_MS) {
									chatTimestamps.shift();
								}
								if (chatTimestamps.length >= CHAT_RATE_MAX_CALLS) {
									throw Object.assign(new Error('Chat rate limit exceeded'), {
										code: CapStatus.RATE_LIMITED,
										isCappCapError: true
									});
								}
								chatTimestamps.push(now);
								const target = typeof call.payload.target === 'string' ? call.payload.target.trim() : '';
								if (!target || !isSafeDeepLinkTarget(target)) {
									throw Object.assign(new Error('Valid https:// or mezon:// deep link target required'), {
										code: CapStatus.INVALID_ARGS,
										isCappCapError: true
									});
								}
								if (!onOpenDeepLinkRef.current) {
									throw Object.assign(new Error('Host deep-link handler unavailable'), {
										code: CapStatus.HOST_ERROR,
										isCappCapError: true
									});
								}
								await onOpenDeepLinkRef.current(target);
								result = { ok: true, target };
							} else if (call.methodId === 2 || call.methodId === 3) {
								if (!bundle.manifest.capabilities.chat_card_post) {
									throw Object.assign(new Error('chat_card_post disabled in manifest'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								if (!renderer.gestures.consume(call.gestureToken)) {
									throw Object.assign(new Error('Valid user_gesture_token required'), {
										code: CapStatus.GESTURE_REQUIRED,
										isCappCapError: true
									});
								}
								const now = Date.now();
								while (chatTimestamps.length > 0 && now - chatTimestamps[0]! > CHAT_RATE_WINDOW_MS) {
									chatTimestamps.shift();
								}
								if (chatTimestamps.length >= CHAT_RATE_MAX_CALLS) {
									throw Object.assign(new Error('Chat rate limit exceeded'), {
										code: CapStatus.RATE_LIMITED,
										isCappCapError: true
									});
								}
								chatTimestamps.push(now);
								if (call.methodId === 2) {
									await onPostCardRef.current?.((call.payload.card as Record<string, unknown>) ?? call.payload);
								} else {
									const replyHandler = onReplyInteractionRef.current ?? onPostCardRef.current;
									await replyHandler?.((call.payload.payload as Record<string, unknown>) ?? call.payload);
								}
								result = { ok: true };
							} else {
								throw Object.assign(new Error(`Unsupported CHAT method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
						} else if (call.capId === CapId.MEDIA) {
							if (call.methodId === 1) {
								if (!bundle.manifest.capabilities.sfu_audio_meter) {
									throw Object.assign(new Error('sfu_audio_meter disabled in manifest'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								if (!onSubscribeAudioMeterRef.current) {
									throw Object.assign(new Error('Audio meter stream unavailable on host'), {
										code: CapStatus.HOST_ERROR,
										isCappCapError: true
									});
								}
								audioMeterSubs.set(call.reqId, 1);
								if (!unsubHostAudioMeter) {
									unsubHostAudioMeter = onSubscribeAudioMeterRef.current((sample) => {
										if (disposed) return;
										for (const [reqId, seq] of audioMeterSubs.entries()) {
											sendToSandbox(encodeControlCapStreamChunk(reqId, seq, false, sample));
											audioMeterSubs.set(reqId, seq + 1);
										}
									});
								}
								result = { subscribed: true };
							} else if (call.methodId === 2) {
								if (!renderer.gestures.consume(call.gestureToken)) {
									throw Object.assign(new Error('Valid user_gesture_token required'), {
										code: CapStatus.GESTURE_REQUIRED,
										isCappCapError: true
									});
								}
								if (!onPickMediaRef.current) {
									throw Object.assign(new Error('Media picker not available on host'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								result = await onPickMediaRef.current(call.payload);
							} else if (call.methodId === 3) {
								if (!videoTileCapEnabled) {
									throw Object.assign(new Error('sfu_remote_video disabled in manifest'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
								}
								syncRemoteVideo(false);
								result = remoteVideoSnapshot;
							} else if (call.methodId === 4) {
								if (!videoTileCapEnabled) {
									throw Object.assign(new Error('sfu_remote_video disabled in manifest'), {
										code: CapStatus.PERMISSION_DENIED,
										isCappCapError: true
									});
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
								const requestVoiceConsent = async (req: Omit<PendingVoiceConsentRequest, 'resolve'>): Promise<boolean> => {
									if (pendingVoiceConsentRef.current) {
										throw Object.assign(new Error('Private voice confirmation already pending'), {
											code: CapStatus.RATE_LIMITED,
											isCappCapError: true
										});
									}
									return new Promise<boolean>((resolve) => {
										let settled = false;
										const settle = (ok: boolean) => {
											if (settled) return;
											settled = true;
											if (pendingVoiceConsentRef.current?.reqId === req.reqId) {
												pendingVoiceConsentRef.current = null;
												setPendingVoiceConsent(null);
											}
											resolve(ok);
										};
										const pendingReq: PendingVoiceConsentRequest = {
											...req,
											resolve: settle
										};
										pendingVoiceConsentRef.current = pendingReq;
										setPendingVoiceConsent(pendingReq);
									});
								};
								const displayAppName = appNameRef.current ? `${appNameRef.current} (${bundle.manifest.id})` : bundle.manifest.id;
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
									const approved = await requestVoiceConsent({
										reqId: call.reqId,
										kind: 'join',
										appName: displayAppName,
										roomKey,
										audio,
										video
									});
									if (disposed || !approved) {
										throw Object.assign(new Error('User declined private voice room access'), {
											code: CapStatus.PERMISSION_DENIED,
											isCappCapError: true
										});
									}
									grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };
									await voiceController.join({ roomKey, audio, video });
									grantedVoiceDevicesRef.current = { mic: audio, camera: video, screen: false };
									pushVoiceSessionUpdate();
									result = voiceSessionSnapshot;
								} else if (call.methodId === 6) {
									if (pendingVoiceConsentRef.current) {
										pendingVoiceConsentRef.current.resolve(false);
									}
									grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };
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
										if (enabled && !grantedVoiceDevicesRef.current.mic) {
											const approved = await requestVoiceConsent({
												reqId: call.reqId,
												kind: 'microphone',
												appName: displayAppName,
												roomKey: voiceController.getSnapshot().roomKey ?? '',
												audio: true,
												video: false
											});
											if (disposed || !approved) {
												throw Object.assign(new Error('User declined microphone access'), {
													code: CapStatus.PERMISSION_DENIED,
													isCappCapError: true
												});
											}
											if (voiceController.getSnapshot().state !== 'connected') {
												throw Object.assign(new Error('Must join private voice room first'), {
													code: CapStatus.INVALID_ARGS,
													isCappCapError: true
												});
											}
											grantedVoiceDevicesRef.current.mic = true;
										}
										await voiceController.setMicrophoneEnabled(enabled);
									} else if (call.methodId === 8) {
										if (enabled && !grantedVoiceDevicesRef.current.camera) {
											const approved = await requestVoiceConsent({
												reqId: call.reqId,
												kind: 'camera',
												appName: displayAppName,
												roomKey: voiceController.getSnapshot().roomKey ?? '',
												audio: false,
												video: true
											});
											if (disposed || !approved) {
												throw Object.assign(new Error('User declined camera access'), {
													code: CapStatus.PERMISSION_DENIED,
													isCappCapError: true
												});
											}
											if (voiceController.getSnapshot().state !== 'connected') {
												throw Object.assign(new Error('Must join private voice room first'), {
													code: CapStatus.INVALID_ARGS,
													isCappCapError: true
												});
											}
											grantedVoiceDevicesRef.current.camera = true;
										}
										await voiceController.setCameraEnabled(enabled);
									} else {
										if (enabled && !grantedVoiceDevicesRef.current.screen) {
											const approved = await requestVoiceConsent({
												reqId: call.reqId,
												kind: 'screen',
												appName: displayAppName,
												roomKey: voiceController.getSnapshot().roomKey ?? '',
												audio: false,
												video: true
											});
											if (disposed || !approved) {
												throw Object.assign(new Error('User declined screen share access'), {
													code: CapStatus.PERMISSION_DENIED,
													isCappCapError: true
												});
											}
											if (voiceController.getSnapshot().state !== 'connected') {
												throw Object.assign(new Error('Must join private voice room first'), {
													code: CapStatus.INVALID_ARGS,
													isCappCapError: true
												});
											}
											grantedVoiceDevicesRef.current.screen = true;
										}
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
								throw Object.assign(new Error(`Unsupported MEDIA method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
						} else if (call.capId === CapId.PAYMENTS) {
							if (call.methodId === 1) {
								result = bundle.manifest.capabilities.payments && Boolean(onConfirmPaymentRef.current);
							} else if (call.methodId === 2) {
								result = await paymentGuard.handlePurchase(call.gestureToken, call.payload);
							} else {
								throw Object.assign(new Error(`Unsupported PAYMENTS method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
						} else if (call.capId === CapId.LOG) {
							onLogRef.current?.(call.payload);
							if (call.reqId === 0) return;
							result = { ok: true };
						} else if (call.capId === CapId.COMPUTE) {
							if (!wasmRunner) {
								throw Object.assign(new Error('wasm_compute module not declared'), {
									code: CapStatus.PERMISSION_DENIED,
									isCappCapError: true
								});
							}
							if (call.methodId !== 1) {
								throw Object.assign(new Error(`Unsupported COMPUTE method ${call.methodId}`), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
							const fnName = String(call.payload.fnName ?? '');
							if (!fnName) {
								throw Object.assign(new Error('compute fnName required'), {
									code: CapStatus.INVALID_ARGS,
									isCappCapError: true
								});
							}
							const inputBytes = decodeBase64Strict(String(call.payload.inputBase64 ?? ''));
							const out = await wasmRunner.invoke(fnName, inputBytes, { reqId: call.reqId });
							result = { outputBase64: bytesToBase64(out) };
						} else {
							throw Object.assign(new Error(`Unsupported capability ${call.capId}`), {
								code: CapStatus.PERMISSION_DENIED,
								isCappCapError: true
							});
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

			const handleVisibilityChange = () => {
				if (disposed) return;
				const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
				renderer.setDocumentVisible(!isHidden);
				watchdog.setPaused(isHidden);
				sendHostUpdate();
				if (sandboxInitSent) {
					postToSandbox({ type: 'mezon:capp:lifecycle', payload: { action: isHidden ? 'suspend' : 'resume' } });
				}
			};

			const handleEscapeCapture = (event: KeyboardEvent) => {
				if (disposed || event.key !== 'Escape' || event.defaultPrevented) return;
				if (typeof document !== 'undefined') {
					const hostRoot = hostRootRef.current ?? container;
					const openModals = document.querySelectorAll('.mz-modal-root, [data-mz-portal-modal="true"]');
					for (let i = 0; i < openModals.length; i++) {
						const openModal = openModals[i];
						if (!openModal.contains(hostRoot) && !hostRoot.contains(openModal)) {
							return;
						}
					}
				}
				if (pendingVoiceConsentRef.current) {
					event.preventDefault();
					event.stopPropagation();
					pendingVoiceConsentRef.current.resolve(false);
					return;
				}
				if (renderer.hasOpenOverlay()) {
					event.preventDefault();
					event.stopPropagation();
					renderer.dismissTopOverlay();
				}
			};

			resizeObserver =
				typeof ResizeObserver !== 'undefined'
					? new ResizeObserver(() => {
							sendHostUpdate();
						})
					: null;
			resizeObserver?.observe(container);
			if (typeof window !== 'undefined') {
				window.addEventListener('resize', sendHostUpdate);
				window.addEventListener('keydown', handleEscapeCapture, true);
			}
			if (typeof document !== 'undefined') {
				document.addEventListener('visibilitychange', handleVisibilityChange);
			}
			try {
				sandboxWorker = new Worker(resolveRetainedSandboxBootstrapUrl());
				sandboxWorker.onmessage = (ev: MessageEvent) => {
					void handleSandboxMessageData(ev.data);
				};
				sandboxWorker.onerror = (ev: ErrorEvent) => {
					if (disposed) return;
					cleanupSandbox(false);
					setErrorMsg(ev.message || 'Capp worker error');
					setStatus('error');
				};
				postToSandbox({ type: 'mezon:capp:ping' });
			} catch (err) {
				cleanupSandbox(false);
				setErrorMsg(err instanceof Error ? err.message : String(err));
				setStatus('error');
				return;
			}

			return () => {
				cleanupSandbox(true);
			};
		}, [
			status,
			loadedBundle,
			appChannel.app_id,
			appChannel.channel_id,
			appChannel.clan_id,
			bundleUrl,
			currentUserId,
			currentUsername,
			currentDisplayName,
			currentAvatarUrl,
			dispatch,
			sandboxWatchdogTimeoutMs
		]);

		const handleTogglePrivateMic = async () => {
			if (voiceActionPending || !voiceControllerRef.current) return;
			setVoiceActionPending(true);
			setVoiceError('');
			try {
				await voiceControllerRef.current.setMicrophoneEnabled(!privateVoiceState.localMicEnabled);
			} catch (err) {
				setVoiceError(err instanceof Error ? err.message : t('cappPrivateVoice.toggleMicFailed'));
			} finally {
				setVoiceActionPending(false);
			}
		};

		const handleLeavePrivateVoice = async () => {
			if (voiceActionPending || !voiceControllerRef.current) return;
			setVoiceActionPending(true);
			setVoiceError('');
			if (pendingVoiceConsentRef.current) {
				pendingVoiceConsentRef.current.resolve(false);
			}
			grantedVoiceDevicesRef.current = { mic: false, camera: false, screen: false };
			try {
				await voiceControllerRef.current.leave();
			} catch (err) {
				setVoiceError(err instanceof Error ? err.message : t('cappPrivateVoice.leaveFailed'));
			} finally {
				setVoiceActionPending(false);
			}
		};

		if (status === 'error') {
			return (
				<div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 rounded-b-lg" data-testid="capp-error">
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

		return (
			<div ref={hostRootRef} className="relative w-full h-full rounded-b-lg overflow-hidden">
				<div data-testid="capp-scroll-container" className="w-full h-full overflow-auto p-3" data-capp-id={loadedBundle?.bundle.manifest.id}>
					{privateVoiceState.state === 'connected' ? (
						<div
							data-testid="capp-private-voice-bar"
							className="mb-2 flex items-center justify-between gap-2 rounded-md border border-theme-primary bg-theme-surface px-3 py-1.5 text-xs"
						>
							<div className="flex items-center gap-2">
								<span className="font-medium">{t('cappPrivateVoice.title')}</span>
								<span className="opacity-75">
									{t('cappPrivateVoice.inRoom', { count: Math.max(1, privateVoiceState.participants.length) })}
								</span>
								{privateVoiceState.localCameraEnabled ? <span className="opacity-75">{t('cappPrivateVoice.camOn')}</span> : null}
								{privateVoiceState.localScreenEnabled ? <span className="opacity-75">{t('cappPrivateVoice.screenOn')}</span> : null}
								{voiceError ? <span className="text-red-500">{voiceError}</span> : null}
							</div>
							<div className="flex items-center gap-1.5">
								<button
									type="button"
									aria-label={t('cappPrivateVoice.muteAriaLabel')}
									disabled={voiceActionPending}
									onClick={() => void handleTogglePrivateMic()}
									className="rounded px-2 py-0.5 border border-theme-primary disabled:opacity-50"
								>
									{privateVoiceState.localMicEnabled ? t('cappPrivateVoice.mute') : t('cappPrivateVoice.unmute')}
								</button>
								<button
									type="button"
									aria-label={t('cappPrivateVoice.leaveAriaLabel')}
									disabled={voiceActionPending}
									onClick={() => void handleLeavePrivateVoice()}
									className="rounded px-2 py-0.5 border border-red-500 text-red-500 disabled:opacity-50"
								>
									{t('cappPrivateVoice.leave')}
								</button>
							</div>
						</div>
					) : null}
					<div ref={mountRef} className="w-full h-full" />
				</div>
				{pendingVoiceConsent ? (
					<div
						data-testid="capp-private-voice-consent-dialog"
						data-capp-overlay-open="true"
						role="dialog"
						aria-modal="true"
						aria-labelledby="capp-private-voice-consent-title"
						className="absolute inset-0 z-30 flex items-center justify-center bg-black/60 p-4"
					>
						<div className="w-full max-w-sm max-h-full min-w-0 overflow-y-auto rounded-lg border border-theme-primary bg-theme-setting-primary p-4 shadow-xl">
							<h3 id="capp-private-voice-consent-title" className="text-sm font-semibold text-theme-primary-active break-words">
								{pendingVoiceConsent.kind === 'microphone'
									? t('cappPrivateVoice.consent.micTitle')
									: pendingVoiceConsent.kind === 'camera'
										? t('cappPrivateVoice.consent.cameraTitle')
										: pendingVoiceConsent.kind === 'screen'
											? t('cappPrivateVoice.consent.screenTitle')
											: t('cappPrivateVoice.consent.joinTitle')}
							</h3>
							<p className="mt-2 text-xs text-theme-primary break-words">
								{pendingVoiceConsent.kind === 'microphone'
									? pendingVoiceConsent.roomKey
										? t('cappPrivateVoice.consent.micDescription', {
												appName: pendingVoiceConsent.appName,
												roomKey: pendingVoiceConsent.roomKey
											})
										: t('cappPrivateVoice.consent.micDescriptionNoRoom', {
												appName: pendingVoiceConsent.appName
											})
									: pendingVoiceConsent.kind === 'camera'
										? pendingVoiceConsent.roomKey
											? t('cappPrivateVoice.consent.cameraDescription', {
													appName: pendingVoiceConsent.appName,
													roomKey: pendingVoiceConsent.roomKey
												})
											: t('cappPrivateVoice.consent.cameraDescriptionNoRoom', {
													appName: pendingVoiceConsent.appName
												})
										: pendingVoiceConsent.kind === 'screen'
											? pendingVoiceConsent.roomKey
												? t('cappPrivateVoice.consent.screenDescription', {
														appName: pendingVoiceConsent.appName,
														roomKey: pendingVoiceConsent.roomKey
													})
												: t('cappPrivateVoice.consent.screenDescriptionNoRoom', {
														appName: pendingVoiceConsent.appName
													})
											: t('cappPrivateVoice.consent.joinDescription', {
													appName: pendingVoiceConsent.appName,
													roomKey: pendingVoiceConsent.roomKey,
													access:
														pendingVoiceConsent.audio && pendingVoiceConsent.video
															? t('cappPrivateVoice.consent.accessMicAndCamera')
															: pendingVoiceConsent.audio
																? t('cappPrivateVoice.consent.accessMic')
																: pendingVoiceConsent.video
																	? t('cappPrivateVoice.consent.accessCamera')
																	: t('cappPrivateVoice.consent.accessListenOnly')
												})}
							</p>
							<div className="mt-4 flex justify-end gap-2">
								<button
									type="button"
									data-testid="capp-private-voice-consent-cancel"
									onClick={() => pendingVoiceConsent.resolve(false)}
									className="rounded px-3 py-1.5 text-xs border border-theme-primary"
								>
									{t('cappPrivateVoice.consent.cancel')}
								</button>
								<button
									type="button"
									data-testid="capp-private-voice-consent-allow"
									onClick={() => pendingVoiceConsent.resolve(true)}
									className="rounded px-3 py-1.5 text-xs bg-indigo-600 text-white font-medium"
								>
									{pendingVoiceConsent.kind === 'microphone'
										? t('cappPrivateVoice.consent.allowMic')
										: pendingVoiceConsent.kind === 'camera'
											? t('cappPrivateVoice.consent.allowCamera')
											: pendingVoiceConsent.kind === 'screen'
												? t('cappPrivateVoice.consent.allowScreen')
												: t('cappPrivateVoice.consent.allowJoin')}
								</button>
							</div>
						</div>
					</div>
				) : null}
			</div>
		);
	}
);
