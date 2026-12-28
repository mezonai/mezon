import { channelAppActions, selectTheme, useAppDispatch } from '@mezon/store';
import { Loading } from '@mezon/ui';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import React, { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import type { ParsedMzaBundle, WebViewStageSession } from './cappProtocol';
import {
	CapId,
	CapStatus,
	CappPaymentPolicyGuard,
	CappWasmComputeRunner,
	CappWebViewStageManager,
	SANDBOX_IFRAME_ATTRS,
	buildSandboxCsp,
	decodeControlCapCall,
	decodeControlCapCancel,
	encodeControlCapResult,
	hasMzaMagic,
	parseMzaArchive,
	resolveCappFetchUrl
} from './cappProtocol';
import { CappShadowRenderer } from './cappShadowRenderer';

const webViewStageManager = new CappWebViewStageManager();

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

export const CappHostView: React.FC<CappHostViewProps> = React.memo(
	({ appChannel, bundleUrl, fallbackWebView, onConfirmPayment, onPickMedia }) => {
		const dispatch = useAppDispatch();
		const appearanceTheme = useSelector(selectTheme);
		const mountRef = useRef<HTMLDivElement | null>(null);
		const iframeRef = useRef<HTMLIFrameElement | null>(null);
		const rendererRef = useRef<CappShadowRenderer | null>(null);

		const [status, setStatus] = useState<'loading' | 'ready' | 'fallback_webview' | 'error'>('loading');
		const [errorMsg, setErrorMsg] = useState<string>('');
		const [bundle, setBundle] = useState<ParsedMzaBundle | null>(null);
		const [stageSession, setStageSession] = useState<WebViewStageSession | null>(null);

	const themeMode: 'light' | 'dark' = appearanceTheme === 'light' ? 'light' : 'dark';

	useEffect(() => {
		rendererRef.current?.setTheme(themeMode);
	}, [themeMode]);

	useEffect(() => {
		let cancelled = false;
		const controller = new AbortController();

		const load = async () => {
			setStatus('loading');
			setErrorMsg('');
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
				const parsed = parseMzaArchive(bytes);
				setBundle(parsed);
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
		if (status !== 'ready' || !bundle) return;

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

		const container = mountRef.current;
		const kvPrefix = `mezon:capp:kv:${bundle.manifest.id}:`;
		const tierMaxBytes = (bundle.manifest.requested_tier === 'elevated' ? 32 : 16) * 1024 * 1024;
		const quotaBytes = Math.min(tierMaxBytes, Math.floor(bundle.manifest.capabilities.kv_local_quota_mb * 1024 * 1024));
		const audioMeterSubs = new Set<number>();

		const wasmPath = bundle.manifest.integrity?.wasm_compute ?? null;
		const wasmRunner = wasmPath
			? new CappWasmComputeRunner({
					loadBytes: () => bundle.readFile(wasmPath)
				})
			: null;

		const sendToSandbox = (bytes: Uint8Array) => {
			iframeRef.current?.contentWindow?.postMessage({ type: 'mezon:capp:host-msg', payload: bytes }, '*');
		};

		const renderer = new CappShadowRenderer(container, {
			bundle,
			imageProxyAllowlist: bundle.manifest.capabilities.image_proxy_allowlist,
			theme: themeMode,
			sendControlMessage: sendToSandbox
		});
		rendererRef.current = renderer;

		const paymentGuard = new CappPaymentPolicyGuard({
			manifest: bundle.manifest,
			gestures: renderer.gestures,
			platform: 'web',
			onConfirmPayment
		});

		const handleMessage = async (ev: MessageEvent) => {
			if (ev.source !== iframeRef.current?.contentWindow || !ev.data) return;
			const msg = ev.data as { type?: string; payload?: Uint8Array };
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
				if (cancel) audioMeterSubs.delete(cancel.reqId);
				return;
			}
			if (msg.type === 'mezon:capp:cap-call' && msg.payload instanceof Uint8Array) {
				const call = decodeControlCapCall(msg.payload);
				if (!call) return;
				try {
					let result: unknown = null;
					if (call.capId === CapId.KV) {
						const key = `${kvPrefix}${String(call.payload.key ?? '')}`;
						if (call.methodId === 1) result = window.localStorage.getItem(key);
						else if (call.methodId === 2) {
							const val = String(call.payload.value ?? '');
							if (val.length > quotaBytes) throw Object.assign(new Error('KV quota exceeded'), { code: CapStatus.QUOTA_EXCEEDED });
							window.localStorage.setItem(key, val);
							result = true;
						} else if (call.methodId === 3) {
							window.localStorage.removeItem(key);
							result = true;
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
							result = onPickMedia
								? await onPickMedia(call.payload)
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
						const out = await wasmRunner.invoke(fnName, base64ToBytes(String(call.payload.inputBase64 ?? '')));
						result = { outputBase64: bytesToBase64(out) };
					}
					sendToSandbox(encodeControlCapResult(call.reqId, CapStatus.OK, result));
				} catch (err: unknown) {
					const code = typeof err === 'object' && err && 'code' in err ? Number((err as { code: number }).code) : CapStatus.HOST_ERROR;
					sendToSandbox(encodeControlCapResult(call.reqId, code, { error: String(err) }));
				}
			}
		};

		window.addEventListener('message', handleMessage);
		return () => {
			window.removeEventListener('message', handleMessage);
			audioMeterSubs.clear();
			rendererRef.current = null;
		};
	}, [status, bundle, appChannel.app_id, dispatch, themeMode, onConfirmPayment, onPickMedia]);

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

	if (bundle?.manifest.ui_mode === 'webview' && stageSession) {
		const htmlDoc = bundle.hasFile(bundle.manifest.entry) ? bundle.readText(bundle.manifest.entry) : '';
		return (
			<div
				className="relative w-full h-full rounded-b-lg overflow-hidden"
				data-capp-id={bundle.manifest.id}
				data-capp-presentation={stageSession.placement}
			>
				<iframe
					title={`capp-webview-stage-${bundle.manifest.id}`}
					sandbox={stageSession.iframeAttrs.sandbox}
					allow={stageSession.iframeAttrs.allow}
					srcDoc={htmlDoc}
					className="w-full h-full border-0"
				/>
			</div>
		);
	}

	const sandboxCsp = buildSandboxCsp({ enableWasm: Boolean(bundle?.manifest.integrity?.wasm_compute) });
	const sandboxSrcDoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${sandboxCsp}"></head><body></body></html>`;

	return (
		<div className="relative w-full h-full rounded-b-lg overflow-auto p-3" data-capp-id={bundle?.manifest.id}>
			<iframe
				ref={iframeRef}
				title={`capp-sandbox-${bundle?.manifest.id ?? 'runtime'}`}
				sandbox={SANDBOX_IFRAME_ATTRS.sandbox}
				srcDoc={sandboxSrcDoc}
				className="hidden"
			/>
			<div ref={mountRef} className="w-full h-full" />
		</div>
	);
});
