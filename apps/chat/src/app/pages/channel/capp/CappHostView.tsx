import { channelAppActions, selectCurrentUserId, selectSession, selectTheme, useAppDispatch } from '@mezon/store';
import { Loading } from '@mezon/ui';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { CappIsolatedKvStore, resolveCappStorageNamespace } from './cappKvStore';
import type { ValidatedMzaBundle, WebViewStageSession } from './cappProtocol';
import {
	CapId,
	CapStatus,
	CappPaymentPolicyGuard,
	CappWasmComputeRunner,
	CappWebViewStageManager,
	SANDBOX_IFRAME_ATTRS,
	buildRetainedSandboxSrcDoc,
	decodeControlCapCall,
	decodeControlCapCancel,
	encodeControlCapResult,
	hasMzaMagic,
	loadAndValidateMzaBundle,
	resolveCappFetchUrl,
	resolveRetainedSandboxBootstrapUrl
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

const webViewStageManager = new CappWebViewStageManager();
const DEFAULT_WASM_TIMEOUT_MS = 5000;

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
}

export const CappHostView: React.FC<CappHostViewProps> = React.memo(({ appChannel, bundleUrl, fallbackWebView, onConfirmPayment, onPickMedia }) => {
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

	const themeMode: 'light' | 'dark' = appearanceTheme === 'light' ? 'light' : 'dark';
	const themeModeRef = useRef(themeMode);
	themeModeRef.current = themeMode;
	const onConfirmPaymentRef = useRef(onConfirmPayment);
	onConfirmPaymentRef.current = onConfirmPayment;
	const onPickMediaRef = useRef(onPickMedia);
	onPickMediaRef.current = onPickMedia;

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
			iframeRef.current.contentWindow.postMessage(
				{
					type: 'mezon:capp:init',
					payload: {
						appId: bundle.manifest.id,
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
			sendControlMessage: sendToSandbox
		});
		rendererRef.current = renderer;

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
						const aud = String(call.payload.audience ?? '');
						if (!bundle.manifest.capabilities.auth_audiences.includes(aud)) {
							throw Object.assign(new Error('Audience not allowlisted'), { code: CapStatus.PERMISSION_DENIED });
						}
						const resp = await dispatch(
							channelAppActions.generateAppUserHash({ appId: String(appChannel.app_id ?? bundle.manifest.id) })
						).unwrap();
						result = resp.web_app_data;
					} else if (call.capId === CapId.NET) {
						const target = String(call.payload.url ?? '');
						const u = new URL(target);
						if (u.protocol !== 'https:' || !bundle.manifest.capabilities.network_allowlist.includes(u.origin)) {
							throw Object.assign(new Error('Origin not in network_allowlist'), { code: CapStatus.PERMISSION_DENIED });
						}
						const init = (call.payload.init as RequestInit | undefined) ?? {};
						const r = await fetch(target, { method: init.method ?? 'GET', headers: init.headers, body: init.body, redirect: 'manual' });
						result = { status: r.status, headers: {}, body: await r.text() };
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
					}
				} catch (err: unknown) {
					if (!disposed) {
						const code = typeof err === 'object' && err && 'code' in err ? Number((err as { code: number }).code) : CapStatus.HOST_ERROR;
						sendToSandbox(encodeControlCapResult(call.reqId, code, { error: String(err) }));
					}
				}
			}
		};

		window.addEventListener('message', handleMessage);
		iframeRef.current?.contentWindow?.postMessage({ type: 'mezon:capp:ping' }, '*');
		return () => {
			disposed = true;
			window.removeEventListener('message', handleMessage);
			audioMeterSubs.clear();
			kvStore?.close();
			wasmRunner?.terminate();
			renderer.destroy();
			rendererRef.current = null;
		};
	}, [status, loadedBundle, appChannel.app_id, bundleUrl, currentUserId, dispatch]);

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
			<div ref={mountRef} className="w-full h-full" />
		</div>
	);
});
