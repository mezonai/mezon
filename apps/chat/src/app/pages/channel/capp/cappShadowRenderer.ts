import type {
	BoundVideoTileInfo,
	CappWireLimits,
	DecodedTlv,
	ParsedMzaBundle,
	RemoteVideoAttachBinding,
	Surface2dCommand,
	Surface2dFrame,
	VideoFitName,
	VideoQualityName
} from './cappProtocol';
import {
	CappGestureTokenRegistry,
	CappHostTree,
	EventFieldId,
	EventKind,
	NodeKind,
	PathVerb,
	PropId,
	SizeMode,
	Surface2dOp,
	TokenId,
	TypeTag,
	VideoFit,
	VideoQuality,
	decodeSurface2dFrame,
	encodeControlAckCommit,
	encodeControlSurfaceFrameTick,
	encodeControlUiEvent,
	isBlockedIpLiteral,
	normalizeHttpsOrigin
} from './cappProtocol';

export const CAPP_SHADOW_CSS = `
:host { display: block; font-family: inherit; color: var(--mz-text-primary); width: 100%; height: 100%; box-sizing: border-box; }
:host *, :host *::before, :host *::after { box-sizing: border-box; }
:host([data-theme="light"]), :host {
  --mz-surface-canvas: #ffffff; --mz-surface-card: #f7f8fa; --mz-surface-elevated: #ffffff; --mz-surface-subtle: #eef0f4;
  --mz-text-primary: #111827; --mz-text-secondary: #374151; --mz-text-muted: #6b7280; --mz-text-on-accent: #ffffff; --mz-text-danger: #dc2626;
  --mz-border-subtle: #e5e7eb; --mz-border-strong: #9ca3af; --mz-border-focus: #2563eb;
  --mz-accent-primary: #2563eb; --mz-accent-secondary: #4f46e5; --mz-accent-soft: #dbeafe;
  --mz-status-success: #16a34a; --mz-status-warning: #d97706; --mz-status-danger: #dc2626; --mz-status-info: #0284c7;
}
:host([data-theme="dark"]) {
  --mz-surface-canvas: #0f172a; --mz-surface-card: #1e293b; --mz-surface-elevated: #334155; --mz-surface-subtle: #162032;
  --mz-text-primary: #f8fafc; --mz-text-secondary: #cbd5e1; --mz-text-muted: #94a3b8; --mz-text-on-accent: #ffffff; --mz-text-danger: #f87171;
  --mz-border-subtle: #334155; --mz-border-strong: #64748b; --mz-border-focus: #60a5fa;
  --mz-accent-primary: #3b82f6; --mz-accent-secondary: #6366f1; --mz-accent-soft: #1e3a8a;
  --mz-status-success: #4ade80; --mz-status-warning: #fbbf24; --mz-status-danger: #f87171; --mz-status-info: #38bdf8;
}
:host([data-theme="high-contrast"]) {
  --mz-surface-canvas: #000000; --mz-surface-card: #000000; --mz-surface-elevated: #111111; --mz-surface-subtle: #1a1a1a;
  --mz-text-primary: #ffffff; --mz-text-secondary: #ffffff; --mz-text-muted: #e5e5e5; --mz-text-on-accent: #000000; --mz-text-danger: #ff6b6b;
  --mz-border-subtle: #ffffff; --mz-border-strong: #ffffff; --mz-border-focus: #ffff00;
  --mz-accent-primary: #00e5ff; --mz-accent-secondary: #ffff00; --mz-accent-soft: #222222;
  --mz-status-success: #00ff88; --mz-status-warning: #ffff00; --mz-status-danger: #ff6b6b; --mz-status-info: #00e5ff;
}
.mz-root { display: flex; flex-direction: column; width: 100%; }
.mz-col { display: flex; flex-direction: column; }
.mz-row { display: flex; flex-direction: row; }
.mz-stack { display: grid; }
.mz-stack > * { grid-area: 1 / 1; }
.mz-divider { height: 1px; width: 100%; background: var(--mz-border-subtle); border: none; margin: 0; }
.mz-button { cursor: pointer; border-radius: 8px; padding: 8px 14px; font-weight: 600; border: 1px solid var(--mz-border-subtle); background: var(--mz-surface-elevated); color: var(--mz-text-primary); }
.mz-button[data-variant="primary"] { background: var(--mz-accent-primary); color: var(--mz-text-on-accent); border-color: transparent; }
.mz-button[data-variant="secondary"] { background: var(--mz-surface-subtle); color: var(--mz-text-primary); }
.mz-button[data-variant="danger"] { background: var(--mz-status-danger); color: var(--mz-text-on-accent); border-color: transparent; }
.mz-button[data-variant="ghost"] { background: transparent; border-color: transparent; color: var(--mz-text-primary); }
.mz-button:disabled { opacity: 0.5; cursor: not-allowed; }
.mz-input { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--mz-border-strong); background: var(--mz-surface-canvas); color: var(--mz-text-primary); font: inherit; }
.mz-input:focus { outline: 2px solid var(--mz-border-focus); outline-offset: 1px; }
.mz-scroll-list { overflow-y: auto; display: flex; flex-direction: column; }
.mz-surface2d { display: block; width: 100%; height: 200px; border-radius: 8px; background: var(--mz-surface-subtle); }
.mz-video-tile { display: block; width: 100%; min-height: 120px; border-radius: 8px; background: var(--mz-surface-subtle); object-fit: cover; }
.mz-video-tile[data-mirror="true"] { transform: scaleX(-1); }
`;

function spaceDp(id: number): number | undefined {
	if (id === TokenId.SPACE_XS) return 4;
	if (id === TokenId.SPACE_SM) return 8;
	if (id === TokenId.SPACE_MD) return 12;
	if (id === TokenId.SPACE_LG) return 16;
	if (id === TokenId.SPACE_XL) return 24;
	return undefined;
}

function radiusDp(id: number): number | undefined {
	if (id === TokenId.RADIUS_XS || id === TokenId.SPACE_XS) return 2;
	if (id === TokenId.RADIUS_SM || id === TokenId.SPACE_SM) return 4;
	if (id === TokenId.RADIUS_MD || id === TokenId.SPACE_MD) return 8;
	if (id === TokenId.RADIUS_LG || id === TokenId.SPACE_LG) return 12;
	if (id === TokenId.RADIUS_XL || id === TokenId.SPACE_XL) return 16;
	return undefined;
}

function tokenSurfaceColor(tokenId: number): string | undefined {
	switch (tokenId) {
		case TokenId.SURFACE_CANVAS:
			return 'var(--mz-surface-canvas)';
		case TokenId.SURFACE_CARD:
			return 'var(--mz-surface-card)';
		case TokenId.SURFACE_ELEVATED:
			return 'var(--mz-surface-elevated)';
		case TokenId.SURFACE_SUBTLE:
			return 'var(--mz-surface-subtle)';
		default:
			return undefined;
	}
}

function tokenTextColor(tokenId: number): string | undefined {
	switch (tokenId) {
		case TokenId.TEXT_PRIMARY:
			return 'var(--mz-text-primary)';
		case TokenId.TEXT_SECONDARY:
			return 'var(--mz-text-secondary)';
		case TokenId.TEXT_MUTED:
			return 'var(--mz-text-muted)';
		case TokenId.TEXT_ON_ACCENT:
			return 'var(--mz-text-on-accent)';
		case TokenId.TEXT_DANGER:
		case TokenId.STATUS_DANGER:
			return 'var(--mz-text-danger)';
		case TokenId.STATUS_SUCCESS:
			return 'var(--mz-status-success)';
		case TokenId.STATUS_WARNING:
			return 'var(--mz-status-warning)';
		case TokenId.STATUS_INFO:
			return 'var(--mz-status-info)';
		default:
			return undefined;
	}
}

function tokenBorderColor(tokenId: number): string | undefined {
	switch (tokenId) {
		case TokenId.BORDER_SUBTLE:
			return 'var(--mz-border-subtle)';
		case TokenId.BORDER_STRONG:
			return 'var(--mz-border-strong)';
		case TokenId.BORDER_FOCUS:
			return 'var(--mz-border-focus)';
		default:
			return undefined;
	}
}

function resolveCappImageProxyUrl(rawSrc: string): string {
	const customProxy = typeof process !== 'undefined' ? process.env?.NX_CAPP_IMAGE_PROXY_URL?.trim() : '';
	if (!customProxy) {
		return rawSrc;
	}
	return customProxy.includes('{url}')
		? customProxy.replace('{url}', encodeURIComponent(rawSrc))
		: `${customProxy.replace(/\/+$/, '')}?url=${encodeURIComponent(rawSrc)}`;
}

function clearShadowRoot(shadow: ShadowRoot): void {
	const root = shadow as unknown as {
		replaceChildren?: (...nodes: Node[]) => void;
		firstChild?: ChildNode | null;
		removeChild?: (child: ChildNode) => void;
	};
	if (typeof root.replaceChildren === 'function') {
		root.replaceChildren();
		return;
	}
	if (typeof root.removeChild === 'function') {
		while (root.firstChild) {
			root.removeChild(root.firstChild);
		}
	}
}

export interface CappShadowRendererOptions {
	sendControlMessage: (bytes: Uint8Array) => void;
	bundle?: ParsedMzaBundle;
	imageProxyAllowlist?: string[];
	theme?: 'light' | 'dark' | 'high-contrast';
	dir?: 'ltr' | 'rtl';
	limits?: CappWireLimits;
	sfuRemoteVideoEnabled?: boolean;
	resolveRemoteVideoStream?: (trackId: string, quality: VideoQualityName) => MediaStream | null;
	onAttachRemoteVideo?: (videoEl: HTMLVideoElement, binding: RemoteVideoAttachBinding) => void;
}

export class CappShadowRenderer {
	private readonly shadow: ShadowRoot;
	private readonly tree: CappHostTree;
	private readonly elements = new Map<number, HTMLElement>();
	private readonly blobUrls = new Map<number, string>();
	private readonly inputRevisions = new Map<number, number>();
	private readonly inputComposing = new Map<number, boolean>();
	private readonly surfaceFrames = new Map<number, Surface2dFrame>();
	private readonly surfaceTickSeq = new Map<number, number>();
	private readonly surfaceNodeIds = new Set<number>();
	private readonly videoBindings = new Map<number, BoundVideoTileInfo>();
	private authorizedVideoTrackIds: Set<string> | null = null;
	public readonly gestures = new CappGestureTokenRegistry();
	private eventSeq = 1;
	private rafId: number | null = null;
	private documentVisible = true;
	private destroyed = false;

	constructor(
		private readonly hostEl: HTMLElement,
		private readonly opts: CappShadowRendererOptions
	) {
		this.tree = new CappHostTree(opts.limits);
		const existingShadow = hostEl.shadowRoot;
		if (existingShadow) {
			this.shadow = existingShadow;
			clearShadowRoot(this.shadow);
		} else {
			this.shadow = hostEl.attachShadow({ mode: 'open' });
		}
		const doc = hostEl.ownerDocument;
		const styleEl = doc.createElement('style');
		styleEl.textContent = CAPP_SHADOW_CSS;
		this.shadow.appendChild(styleEl);

		const root = doc.createElement('div');
		root.className = 'mz-root';
		root.dataset.nodeId = '0';
		this.shadow.appendChild(root);
		this.elements.set(0, root);

		this.setTheme(opts.theme ?? 'light');
		this.setDir(opts.dir ?? 'ltr');
	}

	destroy(): void {
		this.destroyed = true;
		this.stopSurfaceLoop();
		for (const [nodeId, binding] of this.videoBindings.entries()) {
			const el = this.elements.get(nodeId) as HTMLVideoElement | undefined;
			if (el) {
				const wasAttached = binding.state === 'active' || binding.state === 'bound';
				this.detachVideoElement(nodeId, el, binding.fit, binding.mirror, binding.quality, wasAttached);
			}
		}
		for (const blobUrl of this.blobUrls.values()) {
			if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
				try {
					URL.revokeObjectURL(blobUrl);
				} catch {
					// ignore revoke errors
				}
			}
		}
		this.blobUrls.clear();
		this.hostEl.removeAttribute?.('data-capp-overlay-open');
		clearShadowRoot(this.shadow);
		this.elements.clear();
		this.inputRevisions.clear();
		this.inputComposing.clear();
		this.surfaceFrames.clear();
		this.surfaceTickSeq.clear();
		this.surfaceNodeIds.clear();
		this.videoBindings.clear();
	}

	getHostTree(): CappHostTree {
		return this.tree;
	}

	getElement(nodeId: number): HTMLElement | undefined {
		return this.elements.get(nodeId);
	}

	setTheme(theme: 'light' | 'dark' | 'high-contrast'): void {
		this.hostEl.setAttribute('data-theme', theme);
	}

	setDir(dir: 'ltr' | 'rtl'): void {
		this.hostEl.setAttribute('dir', dir);
		const root = this.elements.get(0);
		if (root) root.dir = dir;
	}

	setDocumentVisible(visible: boolean): void {
		this.documentVisible = visible;
		if (visible) {
			this.ensureSurfaceLoop();
		} else {
			this.stopSurfaceLoop();
		}
	}

	hasOpenOverlay(): boolean {
		for (const id of this.elements.keys()) {
			const node = this.tree.getNode(id);
			if (node && (node.kind === NodeKind.MODAL || node.kind === NodeKind.POPOVER)) {
				const openVal = node.props.get(PropId.OPEN)?.value;
				if (openVal?.tag === TypeTag.BOOL && openVal.value) {
					return true;
				}
			}
		}
		return false;
	}

	dismissTopOverlay(): boolean {
		let topOverlayId: number | null = null;
		for (const id of this.elements.keys()) {
			const node = this.tree.getNode(id);
			if (node && (node.kind === NodeKind.MODAL || node.kind === NodeKind.POPOVER)) {
				const openVal = node.props.get(PropId.OPEN)?.value;
				if (openVal?.tag === TypeTag.BOOL && openVal.value) {
					topOverlayId = id;
				}
			}
		}
		if (topOverlayId === null) return false;
		const node = this.tree.getNode(topOverlayId);
		const hid = node?.handlers.get(EventKind.DISMISS);
		if (hid !== undefined) {
			this.opts.sendControlMessage(encodeControlUiEvent(hid, topOverlayId, EventKind.DISMISS, this.eventSeq++, this.gestures.mint(), []));
		}
		const el = this.elements.get(topOverlayId);
		if (el) {
			el.style.display = 'none';
		}
		if (node) {
			node.props.set(PropId.OPEN, { propId: PropId.OPEN, typeTag: TypeTag.BOOL, value: { tag: TypeTag.BOOL, value: false } });
		}
		this.syncOverlayMarker();
		return true;
	}

	private syncOverlayMarker(): void {
		if (this.hasOpenOverlay()) {
			this.hostEl.setAttribute('data-capp-overlay-open', 'true');
		} else {
			this.hostEl.removeAttribute?.('data-capp-overlay-open');
		}
	}

	private stopSurfaceLoop(): void {
		if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(this.rafId);
		}
		this.rafId = null;
	}

	private ensureSurfaceLoop(): void {
		if (this.destroyed || !this.documentVisible || this.surfaceNodeIds.size === 0) return;
		if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
		const tick = (ts: number) => {
			this.rafId = null;
			if (this.destroyed || !this.documentVisible || this.surfaceNodeIds.size === 0) return;
			for (const nodeId of Array.from(this.surfaceNodeIds)) {
				const el = this.elements.get(nodeId) as HTMLCanvasElement | undefined;
				if (!el) continue;
				const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
				const w = rect && rect.width > 0 ? rect.width : el.width || 640;
				const h = rect && rect.height > 0 ? rect.height : el.height || 400;
				this.dispatchSurfaceFrameTick(nodeId, ts, w, h);
			}
			if (!this.destroyed && this.documentVisible && this.surfaceNodeIds.size > 0) {
				this.rafId = requestAnimationFrame(tick);
			}
		};
		this.rafId = requestAnimationFrame(tick);
	}

	applyCommit(bytes: Uint8Array): void {
		const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
		const diff = this.tree.applyCommitBytes(bytes);
		const doc = this.hostEl.ownerDocument;

		// Destroy removed nodes FIRST so newly created sibling indices match parentEl.children.
		for (const id of diff.destroyed) {
			const prevBinding = this.videoBindings.get(id);
			if (prevBinding) {
				const prevEl = this.elements.get(id) as HTMLVideoElement | undefined;
				if (prevEl) {
					const wasAttached = prevBinding.state === 'active' || prevBinding.state === 'bound';
					this.detachVideoElement(id, prevEl, prevBinding.fit, prevBinding.mirror, prevBinding.quality, wasAttached);
				}
				this.videoBindings.delete(id);
			}
			const blob = this.blobUrls.get(id);
			if (blob) {
				if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
					try {
						URL.revokeObjectURL(blob);
					} catch {
						// ignore revoke errors
					}
				}
				this.blobUrls.delete(id);
			}
			this.elements.get(id)?.remove?.();
			this.elements.delete(id);
			this.inputRevisions.delete(id);
			this.inputComposing.delete(id);
			this.surfaceFrames.delete(id);
			this.surfaceTickSeq.delete(id);
			this.surfaceNodeIds.delete(id);
		}
		if (this.surfaceNodeIds.size === 0) {
			this.stopSurfaceLoop();
		}

		const parentsToSync = new Set<number>();
		for (const id of diff.created) {
			const node = this.tree.getNode(id);
			if (!node) continue;
			const el = this.createEl(doc, id, node.kind);
			this.elements.set(id, el);
			const parentId = node.parentId ?? 0;
			const parentNode = this.tree.getNode(parentId);
			const parentEl = this.elements.get(parentId);
			if (parentEl && parentNode) {
				const idx = parentNode.children.indexOf(id);
				parentEl.insertBefore(el, parentEl.children.item(idx) ?? null);
				parentsToSync.add(parentId);
			}
			if (node.kind === NodeKind.VIDEO_TILE) {
				this.syncVideoTileBinding(id);
			}
			if (node.kind === NodeKind.SURFACE_2D) {
				this.surfaceNodeIds.add(id);
				this.ensureSurfaceLoop();
			}
		}

		for (const id of diff.updatedProps) this.syncProps(id);
		for (const id of diff.updatedText) this.syncText(id);
		for (const pid of diff.reorderedParents) parentsToSync.add(pid);
		for (const mv of diff.moved) parentsToSync.add(mv.newParentId);
		for (const pid of parentsToSync) this.syncOrder(pid);
		this.syncOverlayMarker();

		const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
		this.opts.sendControlMessage(encodeControlAckCommit(this.tree.commitSeq, 1, Math.max(1, Math.round((end - start) * 1000))));
	}

	private createEl(doc: Document, nodeId: number, kind: number): HTMLElement {
		let el: HTMLElement;
		switch (kind) {
			case NodeKind.COLUMN:
				el = doc.createElement('div');
				el.className = 'mz-col';
				break;
			case NodeKind.ROW:
				el = doc.createElement('div');
				el.className = 'mz-row';
				break;
			case NodeKind.STACK:
				el = doc.createElement('div');
				el.className = 'mz-stack';
				break;
			case NodeKind.SPACER:
				el = doc.createElement('div');
				el.style.flexGrow = '1';
				break;
			case NodeKind.DIVIDER:
				el = doc.createElement('hr');
				el.className = 'mz-divider';
				break;
			case NodeKind.SCROLL_LIST: {
				el = doc.createElement('div');
				el.className = 'mz-scroll-list';
				el.addEventListener?.('scroll', () => {
					const node = this.tree.getNode(nodeId);
					const hid = node?.handlers.get(EventKind.VISIBLE_RANGE_CHANGE);
					if (hid === undefined) return;
					const estProp = node?.props.get(PropId.ESTIMATED_ITEM_SIZE)?.value;
					const itemH = estProp?.tag === TypeTag.F32 ? Math.max(1, estProp.value) : 48;
					const startIndex = Math.max(0, Math.floor(el.scrollTop / itemH));
					const visibleCount = Math.max(1, Math.ceil((el.clientHeight || 300) / itemH));
					this.opts.sendControlMessage(
						encodeControlUiEvent(hid, nodeId, EventKind.VISIBLE_RANGE_CHANGE, this.eventSeq++, 0n, [
							{ propId: EventFieldId.START_INDEX, value: { tag: TypeTag.I32, value: startIndex } },
							{ propId: EventFieldId.END_INDEX, value: { tag: TypeTag.I32, value: startIndex + visibleCount } }
						])
					);
				});
				break;
			}
			case NodeKind.TEXT:
				el = doc.createElement('span');
				break;
			case NodeKind.RICH_TEXT:
				el = doc.createElement('div');
				break;
			case NodeKind.IMAGE:
				el = doc.createElement('img');
				(el as HTMLImageElement).referrerPolicy = 'no-referrer';
				el.setAttribute?.('referrerpolicy', 'no-referrer');
				break;
			case NodeKind.ICON:
				el = doc.createElement('span');
				el.setAttribute?.('aria-hidden', 'true');
				break;
			case NodeKind.BUTTON: {
				const btn = doc.createElement('button');
				btn.type = 'button';
				btn.className = 'mz-button';
				btn.addEventListener?.('click', () => {
					const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.PRESS);
					if (hid !== undefined) {
						this.opts.sendControlMessage(encodeControlUiEvent(hid, nodeId, EventKind.PRESS, this.eventSeq++, this.gestures.mint(), []));
					}
				});
				el = btn;
				break;
			}
			case NodeKind.INPUT: {
				const inp = doc.createElement('input');
				inp.type = 'text';
				inp.className = 'mz-input';
				this.inputRevisions.set(nodeId, 0);
				this.inputComposing.set(nodeId, false);
				const commitInput = () => {
					const rev = (this.inputRevisions.get(nodeId) ?? 0) + 1;
					this.inputRevisions.set(nodeId, rev);
					const composing = this.inputComposing.get(nodeId) ?? false;
					this.tree.setInputState(nodeId, inp.value, rev, composing);
					if (!composing) {
						const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.CHANGE);
						if (hid !== undefined) {
							this.opts.sendControlMessage(
								encodeControlUiEvent(hid, nodeId, EventKind.CHANGE, this.eventSeq++, 0n, [
									{ propId: EventFieldId.VALUE, value: { tag: TypeTag.INLINE_UTF8, value: inp.value } },
									{ propId: EventFieldId.REVISION, value: { tag: TypeTag.U32, value: rev } }
								])
							);
						}
					}
				};
				inp.addEventListener?.('compositionstart', () => {
					this.inputComposing.set(nodeId, true);
					this.tree.setInputState(nodeId, inp.value, this.inputRevisions.get(nodeId) ?? 0, true);
				});
				inp.addEventListener?.('compositionend', () => {
					this.inputComposing.set(nodeId, false);
					commitInput();
				});
				inp.addEventListener?.('input', () => {
					if (this.inputComposing.get(nodeId)) {
						this.tree.setInputState(nodeId, inp.value, this.inputRevisions.get(nodeId) ?? 0, true);
						return;
					}
					commitInput();
				});
				inp.addEventListener?.('keydown', (e: KeyboardEvent) => {
					if (e.key === 'Enter') {
						const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.SUBMIT);
						if (hid !== undefined) {
							this.opts.sendControlMessage(
								encodeControlUiEvent(hid, nodeId, EventKind.SUBMIT, this.eventSeq++, this.gestures.mint(), [])
							);
						}
					}
				});
				inp.addEventListener?.('focus', () => {
					const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.FOCUS);
					if (hid !== undefined) {
						this.opts.sendControlMessage(encodeControlUiEvent(hid, nodeId, EventKind.FOCUS, this.eventSeq++, 0n, []));
					}
				});
				inp.addEventListener?.('blur', () => {
					const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.BLUR);
					if (hid !== undefined) {
						this.opts.sendControlMessage(encodeControlUiEvent(hid, nodeId, EventKind.BLUR, this.eventSeq++, 0n, []));
					}
				});
				el = inp;
				break;
			}
			case NodeKind.SWITCH: {
				const cb = doc.createElement('input');
				cb.type = 'checkbox';
				cb.setAttribute?.('role', 'switch');
				cb.addEventListener?.('change', () => {
					const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.CHANGE);
					if (hid !== undefined) {
						this.opts.sendControlMessage(
							encodeControlUiEvent(hid, nodeId, EventKind.CHANGE, this.eventSeq++, this.gestures.mint(), [
								{ propId: EventFieldId.CHECKED, value: { tag: TypeTag.BOOL, value: cb.checked } }
							])
						);
					}
				});
				el = cb;
				break;
			}
			case NodeKind.MODAL:
			case NodeKind.POPOVER:
				el = doc.createElement('div');
				el.setAttribute?.('role', kind === NodeKind.MODAL ? 'dialog' : 'region');
				el.style.display = 'none';
				break;
			case NodeKind.SURFACE_2D: {
				const canvas = doc.createElement('canvas');
				canvas.className = 'mz-surface2d';
				canvas.width = 640;
				canvas.height = 400;
				el = canvas;
				break;
			}
			case NodeKind.VIDEO_TILE: {
				const video = doc.createElement('video');
				video.className = 'mz-video-tile';
				video.autoplay = true;
				video.muted = true;
				video.controls = false;
				video.setAttribute?.('autoplay', '');
				video.setAttribute?.('playsinline', '');
				video.setAttribute?.('muted', '');
				if ('playsInline' in video) {
					video.playsInline = true;
				}
				if ('disablePictureInPicture' in video) {
					(video as HTMLVideoElement & { disablePictureInPicture?: boolean }).disablePictureInPicture = true;
				}
				video.dataset.videoState = 'idle';
				video.dataset.videoFit = 'cover';
				video.dataset.videoQuality = 'auto';
				video.dataset.mirror = 'false';
				video.addEventListener?.('click', () => {
					const hid = this.tree.getNode(nodeId)?.handlers.get(EventKind.PRESS);
					if (hid !== undefined) {
						this.opts.sendControlMessage(encodeControlUiEvent(hid, nodeId, EventKind.PRESS, this.eventSeq++, this.gestures.mint(), []));
					}
				});
				el = video;
				break;
			}
			default:
				el = doc.createElement('div');
		}
		el.dataset.nodeId = String(nodeId);
		el.dataset.kind = String(kind);
		return el;
	}

	private resolveSpace(tlv?: DecodedTlv): string | undefined {
		const v = tlv?.value;
		if (!v) return undefined;
		if (v.tag === TypeTag.TOKEN_ID) {
			const dp = spaceDp(v.value);
			return dp !== undefined ? `${dp}px` : undefined;
		}
		if (v.tag === TypeTag.F32) return `${v.value}px`;
		return undefined;
	}

	private resolveSize(tlv?: DecodedTlv): string | undefined {
		const v = tlv?.value;
		if (!v || v.tag !== TypeTag.SIZE_SPEC) return undefined;
		if (v.mode === SizeMode.HUG) return 'fit-content';
		if (v.mode === SizeMode.FILL) return '100%';
		return `${v.dp ?? 0}px`;
	}

	private isUnsafeImageAsset(assetPath: string, bytes: Uint8Array): boolean {
		const low = assetPath.toLowerCase();
		const isSvg = low.endsWith('.svg');
		const allowedExt =
			isSvg || low.endsWith('.png') || low.endsWith('.jpg') || low.endsWith('.jpeg') || low.endsWith('.webp') || low.endsWith('.gif');
		if (!allowedExt) return true;
		let i = 0;
		if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
			i = 3;
		}
		while (i < bytes.byteLength && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
			i++;
		}
		const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(i, Math.min(bytes.byteLength, i + 64))).toLowerCase();
		if (isSvg) {
			return head.startsWith('<html') || /^<!doctype\s+html\b/.test(head);
		}
		return head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<!doctype') || head.startsWith('<html');
	}

	private applyImageSrc(nodeId: number, img: HTMLImageElement, src: string): void {
		img.referrerPolicy = 'no-referrer';
		img.setAttribute?.('referrerpolicy', 'no-referrer');
		if (src.startsWith('asset://')) {
			const assetPath = src.slice('asset://'.length);
			try {
				if (this.opts.bundle?.hasFile(assetPath)) {
					const bytes = this.opts.bundle.readFile(assetPath);
					if (this.isUnsafeImageAsset(assetPath, bytes)) {
						const prev = this.blobUrls.get(nodeId);
						if (prev && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
							URL.revokeObjectURL(prev);
						}
						this.blobUrls.delete(nodeId);
						img.removeAttribute('src');
						img.dataset.blockedSrc = src;
						img.alt = 'Blocked unsafe image asset';
						return;
					}
					const prev = this.blobUrls.get(nodeId);
					if (prev && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
						URL.revokeObjectURL(prev);
					}
					this.blobUrls.delete(nodeId);
					const low = assetPath.toLowerCase();
					if (low.endsWith('.svg')) {
						let bin = '';
						for (let i = 0; i < bytes.byteLength; i++) {
							bin += String.fromCharCode(bytes[i]!);
						}
						delete img.dataset.blockedSrc;
						img.src = `data:image/svg+xml;base64,${btoa(bin)}`;
						return;
					}
					const mime =
						low.endsWith('.jpg') || low.endsWith('.jpeg')
							? 'image/jpeg'
							: low.endsWith('.webp')
								? 'image/webp'
								: low.endsWith('.gif')
									? 'image/gif'
									: 'image/png';
					if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
						const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
						this.blobUrls.set(nodeId, blobUrl);
						delete img.dataset.blockedSrc;
						img.src = blobUrl;
						return;
					}
				}
			} catch {
				// Invalid asset path blocked cleanly
			}
			img.removeAttribute('src');
			img.alt = 'Missing asset';
			return;
		}
		try {
			const u = new URL(src);
			const allowedOrigins = new Set<string>();
			for (const entry of this.opts.imageProxyAllowlist ?? []) {
				const normalized = normalizeHttpsOrigin(entry);
				if (normalized) allowedOrigins.add(normalized.origin);
			}
			if (u.protocol === 'https:' && !u.username && !u.password && !isBlockedIpLiteral(u.hostname) && allowedOrigins.has(u.origin)) {
				delete img.dataset.blockedSrc;
				img.src = resolveCappImageProxyUrl(src);
				return;
			}
		} catch {
			// Invalid URL blocked
		}
		img.removeAttribute('src');
		img.dataset.blockedSrc = src;
	}

	private syncProps(nodeId: number): void {
		const node = this.tree.getNode(nodeId);
		const el = this.elements.get(nodeId);
		if (!node || !el) return;
		const p = node.props;

		const wSpec = p.get(PropId.WIDTH);
		const hSpec = p.get(PropId.HEIGHT);
		el.style.width = this.resolveSize(wSpec) ?? '';
		el.style.height = this.resolveSize(hSpec) ?? '';

		if (node.kind === NodeKind.SURFACE_2D) {
			const canvas = el as HTMLCanvasElement;
			const wVal = wSpec?.value;
			const hVal = hSpec?.value;
			if (wVal?.tag === TypeTag.SIZE_SPEC && wVal.mode === SizeMode.DP && wVal.dp && wVal.dp > 0) {
				canvas.width = Math.round(wVal.dp);
			}
			if (hVal?.tag === TypeTag.SIZE_SPEC && hVal.mode === SizeMode.DP && hVal.dp && hVal.dp > 0) {
				canvas.height = Math.round(hVal.dp);
			}
		}

		el.style.minWidth = this.resolveSize(p.get(PropId.MIN_WIDTH)) ?? '';
		el.style.maxWidth = this.resolveSize(p.get(PropId.MAX_WIDTH)) ?? '';
		el.style.minHeight = this.resolveSize(p.get(PropId.MIN_HEIGHT)) ?? '';
		el.style.maxHeight = this.resolveSize(p.get(PropId.MAX_HEIGHT)) ?? '';

		const weight = p.get(PropId.WEIGHT)?.value;
		el.style.flex = weight?.tag === TypeTag.F32 ? `${weight.value} 1 0px` : '';

		el.style.gap = this.resolveSpace(p.get(PropId.GAP)) ?? '';
		el.style.padding = this.resolveSpace(p.get(PropId.PADDING)) ?? '';
		el.style.paddingInline = this.resolveSpace(p.get(PropId.PADDING_X)) ?? '';
		el.style.paddingBlock = this.resolveSpace(p.get(PropId.PADDING_Y)) ?? '';
		el.style.paddingInlineStart = this.resolveSpace(p.get(PropId.PADDING_START)) ?? '';
		el.style.paddingInlineEnd = this.resolveSpace(p.get(PropId.PADDING_END)) ?? '';
		el.style.paddingTop = this.resolveSpace(p.get(PropId.PADDING_TOP)) ?? '';
		el.style.paddingBottom = this.resolveSpace(p.get(PropId.PADDING_BOTTOM)) ?? '';

		const align = p.get(PropId.ALIGN)?.value;
		if (align?.tag === TypeTag.I32) {
			const map = ['flex-start', 'center', 'flex-end', 'stretch'];
			el.style.alignItems = map[align.value] ?? 'stretch';
		} else {
			el.style.alignItems = '';
		}

		const justify = p.get(PropId.JUSTIFY)?.value;
		if (justify?.tag === TypeTag.I32) {
			const map = ['flex-start', 'center', 'flex-end', 'space-between'];
			el.style.justifyContent = map[justify.value] ?? 'flex-start';
		} else {
			el.style.justifyContent = '';
		}

		const overflow = p.get(PropId.OVERFLOW)?.value;
		if (overflow?.tag === TypeTag.I32) {
			el.style.overflow = overflow.value === 1 ? 'hidden' : 'visible';
		} else {
			el.style.overflow = '';
		}

		const surface = p.get(PropId.SURFACE)?.value;
		el.style.backgroundColor = surface?.tag === TypeTag.TOKEN_ID ? (tokenSurfaceColor(surface.value) ?? '') : '';

		const tone = p.get(PropId.TONE)?.value;
		el.style.color = tone?.tag === TypeTag.TOKEN_ID ? (tokenTextColor(tone.value) ?? '') : '';

		const border = p.get(PropId.BORDER)?.value;
		if (border?.tag === TypeTag.TOKEN_ID) {
			const css = tokenBorderColor(border.value);
			el.style.border = css ? `1px solid ${css}` : '';
		} else {
			el.style.border = '';
		}

		const radius = p.get(PropId.RADIUS)?.value;
		if (radius?.tag === TypeTag.TOKEN_ID) {
			const dp = radiusDp(radius.value);
			el.style.borderRadius = dp !== undefined ? `${dp}px` : '';
		} else if (radius?.tag === TypeTag.F32) {
			el.style.borderRadius = `${radius.value}px`;
		} else {
			el.style.borderRadius = '';
		}

		const variant = p.get(PropId.VARIANT)?.value;
		if (variant?.tag === TypeTag.STRING_REF) {
			el.setAttribute('data-variant', variant.text);
			el.style.fontSize = '';
			el.style.fontWeight = '';
			el.style.fontFamily = '';
		} else if (variant?.tag === TypeTag.TOKEN_ID) {
			if (node.kind === NodeKind.BUTTON) {
				if (variant.value === TokenId.TEXT_PRIMARY) el.setAttribute('data-variant', 'primary');
				else if (variant.value === TokenId.TEXT_SECONDARY) el.setAttribute('data-variant', 'secondary');
				else if (variant.value === TokenId.TEXT_DANGER) el.setAttribute('data-variant', 'danger');
				else el.removeAttribute?.('data-variant');
			} else {
				el.removeAttribute?.('data-variant');
				el.style.fontSize = '';
				el.style.fontWeight = '';
				el.style.fontFamily = '';
				if (variant.value === TokenId.TYPE_TITLE) {
					el.style.fontSize = '18px';
					el.style.fontWeight = '700';
				} else if (variant.value === TokenId.TYPE_SUBTITLE) {
					el.style.fontSize = '15px';
					el.style.fontWeight = '600';
				} else if (variant.value === TokenId.TYPE_CAPTION) {
					el.style.fontSize = '12px';
				} else if (variant.value === TokenId.TYPE_MONO) {
					el.style.fontFamily = 'monospace';
				}
			}
		} else {
			el.removeAttribute?.('data-variant');
			el.style.fontSize = '';
			el.style.fontWeight = '';
			el.style.fontFamily = '';
		}

		const label = p.get(PropId.LABEL)?.value;
		if (node.kind === NodeKind.BUTTON) {
			el.textContent = label?.tag === TypeTag.STRING_REF ? label.text : '';
		}
		const placeholder = p.get(PropId.PLACEHOLDER)?.value;
		if (node.kind === NodeKind.INPUT) {
			(el as HTMLInputElement).placeholder = placeholder?.tag === TypeTag.STRING_REF ? placeholder.text : '';
		}
		const maxLen = p.get(PropId.MAX_LENGTH)?.value;
		if (node.kind === NodeKind.INPUT) {
			if (maxLen?.tag === TypeTag.I32) {
				(el as HTMLInputElement).maxLength = maxLen.value;
			} else {
				el.removeAttribute?.('maxlength');
			}
		}
		const disabled = p.get(PropId.DISABLED)?.value;
		if ('disabled' in el) {
			(el as HTMLButtonElement | HTMLInputElement).disabled = disabled?.tag === TypeTag.BOOL ? disabled.value : false;
		}
		const checked = p.get(PropId.CHECKED)?.value;
		if (node.kind === NodeKind.SWITCH) {
			(el as HTMLInputElement).checked = checked?.tag === TypeTag.BOOL ? checked.value : false;
		}
		const open = p.get(PropId.OPEN)?.value;
		if (node.kind === NodeKind.MODAL || node.kind === NodeKind.POPOVER) {
			el.style.display = open?.tag === TypeTag.BOOL && open.value ? 'flex' : 'none';
		}
		const src = p.get(PropId.SRC)?.value;
		if (node.kind === NodeKind.IMAGE) {
			if (src?.tag === TypeTag.STRING_REF) {
				this.applyImageSrc(nodeId, el as HTMLImageElement, src.text);
			} else {
				const prev = this.blobUrls.get(nodeId);
				if (prev && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
					URL.revokeObjectURL(prev);
					this.blobUrls.delete(nodeId);
				}
				(el as HTMLImageElement).removeAttribute('src');
				delete el.dataset.blockedSrc;
			}
		}
		const iconName = p.get(PropId.ICON_NAME)?.value;
		if (node.kind === NodeKind.ICON) {
			if (iconName?.tag === TypeTag.STRING_REF) {
				el.dataset.icon = iconName.text;
				el.textContent = `[${iconName.text}]`;
			} else {
				delete el.dataset.icon;
				el.textContent = '';
			}
		}

		if (node.kind === NodeKind.VIDEO_TILE) {
			const fit = this.readVideoFit(nodeId);
			const mirror = this.readVideoMirror(nodeId);
			const quality = this.readVideoQuality(nodeId);
			el.style.objectFit = fit;
			el.dataset.videoFit = fit;
			el.dataset.mirror = mirror ? 'true' : 'false';
			el.style.transform = mirror ? 'scaleX(-1)' : '';
			el.dataset.videoQuality = quality;
			this.syncVideoTileBinding(nodeId);
		}

		const role = p.get(PropId.ROLE)?.value;
		if (role?.tag === TypeTag.STRING_REF) {
			el.setAttribute('role', role.text);
		} else if (node.kind === NodeKind.MODAL) {
			el.setAttribute('role', 'dialog');
		} else if (node.kind === NodeKind.POPOVER) {
			el.setAttribute('role', 'region');
		} else if (node.kind === NodeKind.SWITCH) {
			el.setAttribute('role', 'switch');
		} else {
			el.removeAttribute?.('role');
		}

		const a11yLabel = p.get(PropId.ACCESSIBILITY_LABEL)?.value;
		if (a11yLabel?.tag === TypeTag.STRING_REF) el.setAttribute('aria-label', a11yLabel.text);
		else el.removeAttribute?.('aria-label');

		const a11yHint = p.get(PropId.ACCESSIBILITY_HINT)?.value;
		if (a11yHint?.tag === TypeTag.STRING_REF) el.setAttribute('aria-description', a11yHint.text);
		else el.removeAttribute?.('aria-description');

		const live = p.get(PropId.LIVE_REGION)?.value;
		if (live?.tag === TypeTag.STRING_REF) el.setAttribute('aria-live', live.text);
		else el.removeAttribute?.('aria-live');

		const focusOrder = p.get(PropId.FOCUS_ORDER)?.value;
		if (focusOrder?.tag === TypeTag.I32) el.tabIndex = focusOrder.value;
		else el.removeAttribute?.('tabindex');
	}

	setAuthorizedRemoteVideoTracks(trackIds: Iterable<string> | null): void {
		this.authorizedVideoTrackIds = trackIds === null ? null : new Set(trackIds);
		for (const [nodeId, el] of this.elements.entries()) {
			const node = this.tree.getNode(nodeId);
			if (node?.kind === NodeKind.VIDEO_TILE && el) {
				this.syncVideoTileBinding(nodeId);
			}
		}
	}

	getBoundVideoTiles(): BoundVideoTileInfo[] {
		return Array.from(this.videoBindings.values()).map((b) => ({ ...b }));
	}

	private readVideoFit(nodeId: number): VideoFitName {
		const fitVal = this.tree.getNode(nodeId)?.props.get(PropId.VIDEO_FIT)?.value;
		return fitVal?.tag === TypeTag.I32 && fitVal.value === VideoFit.CONTAIN ? 'contain' : 'cover';
	}

	private readVideoQuality(nodeId: number): VideoQualityName {
		const qVal = this.tree.getNode(nodeId)?.props.get(PropId.VIDEO_QUALITY)?.value;
		if (qVal?.tag === TypeTag.I32) {
			if (qVal.value === VideoQuality.LOW) return 'low';
			if (qVal.value === VideoQuality.MEDIUM) return 'medium';
			if (qVal.value === VideoQuality.HIGH) return 'high';
		}
		return 'auto';
	}

	private readVideoMirror(nodeId: number): boolean {
		const mVal = this.tree.getNode(nodeId)?.props.get(PropId.MIRROR)?.value;
		return mVal?.tag === TypeTag.BOOL && mVal.value;
	}

	private detachVideoElement(
		nodeId: number,
		videoEl: HTMLVideoElement,
		fit: VideoFitName,
		mirror: boolean,
		quality: VideoQualityName,
		wasAttached: boolean
	): void {
		(videoEl as unknown as { srcObject: unknown }).srcObject = null;
		if (wasAttached && this.opts.onAttachRemoteVideo) {
			this.opts.onAttachRemoteVideo(videoEl, {
				nodeId,
				trackId: null,
				fit,
				mirror,
				quality
			});
		}
	}

	private hasSameStreamTrack(currentObj: unknown, nextStream: MediaStream | null): boolean {
		if (!currentObj || !nextStream) return currentObj === nextStream;
		if (currentObj === nextStream) return true;
		const curTracks = (currentObj as Partial<MediaStream>).getTracks?.();
		const nextTracks = nextStream.getTracks?.();
		if (!curTracks || !nextTracks || curTracks.length !== nextTracks.length) return false;
		return curTracks.every((t, idx) => t === nextTracks[idx]);
	}

	private syncVideoTileBinding(nodeId: number): void {
		const node = this.tree.getNode(nodeId);
		const el = this.elements.get(nodeId);
		if (!node || !el || node.kind !== NodeKind.VIDEO_TILE) return;
		const videoEl = el as HTMLVideoElement;
		videoEl.muted = true;
		videoEl.controls = false;

		const fit = this.readVideoFit(nodeId);
		const mirror = this.readVideoMirror(nodeId);
		const quality = this.readVideoQuality(nodeId);
		const trackProp = node.props.get(PropId.TRACK_ID)?.value;
		const trackId = trackProp?.tag === TypeTag.STRING_REF ? trackProp.text : null;
		const prev = this.videoBindings.get(nodeId);
		const wasAttached = prev?.state === 'active' || prev?.state === 'bound';

		if (!this.opts.sfuRemoteVideoEnabled) {
			this.detachVideoElement(nodeId, videoEl, fit, mirror, quality, wasAttached);
			delete videoEl.dataset.trackId;
			videoEl.dataset.videoState = 'denied';
			this.videoBindings.set(nodeId, {
				nodeId,
				trackId: null,
				fit,
				mirror,
				quality,
				state: 'denied'
			});
			return;
		}

		if (!trackId || (this.authorizedVideoTrackIds !== null && !this.authorizedVideoTrackIds.has(trackId))) {
			this.detachVideoElement(nodeId, videoEl, fit, mirror, quality, wasAttached);
			if (trackId) {
				videoEl.dataset.trackId = trackId;
			} else {
				delete videoEl.dataset.trackId;
			}
			const nextState: BoundVideoTileInfo['state'] = trackId ? 'unavailable' : 'idle';
			videoEl.dataset.videoState = nextState;
			this.videoBindings.set(nodeId, {
				nodeId,
				trackId,
				fit,
				mirror,
				quality,
				state: nextState
			});
			return;
		}

		videoEl.dataset.trackId = trackId;
		let nextState: BoundVideoTileInfo['state'] = 'bound';
		if (this.opts.onAttachRemoteVideo) {
			this.opts.onAttachRemoteVideo(videoEl, {
				nodeId,
				trackId,
				fit,
				mirror,
				quality
			});
			nextState = 'active';
		} else if (this.opts.resolveRemoteVideoStream) {
			const stream = this.opts.resolveRemoteVideoStream(trackId, quality) ?? null;
			const srcHolder = videoEl as unknown as { srcObject: unknown };
			if (!this.hasSameStreamTrack(srcHolder.srcObject, stream)) {
				srcHolder.srcObject = stream;
			}
			if (stream && typeof videoEl.play === 'function') {
				void Promise.resolve(videoEl.play()).catch(() => undefined);
			}
			nextState = stream ? 'active' : 'unavailable';
		}
		videoEl.dataset.videoState = nextState;
		this.videoBindings.set(nodeId, {
			nodeId,
			trackId,
			fit,
			mirror,
			quality,
			state: nextState
		});
	}

	private syncText(nodeId: number): void {
		const node = this.tree.getNode(nodeId);
		const el = this.elements.get(nodeId);
		if (!node || !el) return;
		if (node.kind === NodeKind.INPUT) (el as HTMLInputElement).value = node.text;
		else el.textContent = node.text;
	}

	private syncOrder(parentId: number): void {
		const parent = this.tree.getNode(parentId);
		const parentEl = this.elements.get(parentId);
		if (!parent || !parentEl) return;
		let cursor: ChildNode | null = parentEl.firstChild ?? null;
		for (const cid of parent.children) {
			const child = this.elements.get(cid);
			if (!child) continue;
			if (child === cursor) {
				cursor = cursor.nextSibling;
			} else {
				parentEl.insertBefore(child, cursor);
			}
		}
	}

	getLastSurface2dFrame(nodeId: number): Surface2dFrame | undefined {
		return this.surfaceFrames.get(nodeId);
	}

	applySurface2dPacket(packetBytes: Uint8Array): Surface2dFrame {
		const frame = decodeSurface2dFrame(packetBytes);
		const node = this.tree.getNode(frame.nodeId);
		if (!node || node.kind !== NodeKind.SURFACE_2D) {
			throw new Error(`surface2d target node ${frame.nodeId} missing or not SURFACE_2D`);
		}
		this.surfaceFrames.set(frame.nodeId, frame);
		const canvas = this.elements.get(frame.nodeId) as HTMLCanvasElement | undefined;
		const ctx2d = canvas?.getContext?.('2d');
		if (canvas && ctx2d) {
			this.paintCanvas2d(ctx2d, canvas, frame.commands);
		}
		return frame;
	}

	dispatchSurfaceFrameTick(nodeId: number, timestampMs = Date.now(), widthDp = 640, heightDp = 400): boolean {
		const node = this.tree.getNode(nodeId);
		const el = this.elements.get(nodeId);
		if (!node || node.kind !== NodeKind.SURFACE_2D || !el) return false;
		if (el.style.display === 'none' || el.style.visibility === 'hidden') return false;
		const nextSeq = (this.surfaceTickSeq.get(nodeId) ?? 0) + 1;
		this.surfaceTickSeq.set(nodeId, nextSeq);
		this.opts.sendControlMessage(encodeControlSurfaceFrameTick(nodeId, nextSeq, timestampMs, widthDp, heightDp));
		return true;
	}

	private rgbaToCss(rgba: number): string {
		const r = (rgba >>> 24) & 0xff;
		const g = (rgba >>> 16) & 0xff;
		const b = (rgba >>> 8) & 0xff;
		const a = ((rgba & 0xff) / 255).toFixed(3);
		return `rgba(${r},${g},${b},${a})`;
	}

	private paintCanvas2d(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, commands: Surface2dCommand[]): void {
		ctx.save();
		let localDepth = 0;
		try {
			for (const cmd of commands) {
				switch (cmd.op) {
					case Surface2dOp.CLEAR:
						ctx.save();
						ctx.setTransform(1, 0, 0, 1, 0, 0);
						ctx.fillStyle = this.rgbaToCss(cmd.colorRgba);
						ctx.fillRect(0, 0, canvas.width, canvas.height);
						ctx.restore();
						break;
					case Surface2dOp.SAVE:
						ctx.save();
						localDepth += 1;
						break;
					case Surface2dOp.RESTORE:
						if (localDepth > 0) {
							ctx.restore();
							localDepth -= 1;
						}
						break;
					case Surface2dOp.TRANSFORM:
						ctx.transform(cmd.a, cmd.b, cmd.c, cmd.d, cmd.tx, cmd.ty);
						break;
					case Surface2dOp.CLIP_RECT:
						ctx.beginPath();
						ctx.rect(cmd.x, cmd.y, cmd.w, cmd.h);
						ctx.clip();
						break;
					case Surface2dOp.FILL_RECT: {
						ctx.fillStyle = this.rgbaToCss(cmd.colorRgba);
						const r = Math.min(cmd.radius, cmd.w / 2, cmd.h / 2);
						if (r > 0 && typeof ctx.roundRect === 'function') {
							ctx.beginPath();
							ctx.roundRect(cmd.x, cmd.y, cmd.w, cmd.h, r);
							ctx.fill();
						} else {
							ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h);
						}
						break;
					}
					case Surface2dOp.STROKE_PATH: {
						const capIdx = cmd.capJoin & 0x0f;
						const joinIdx = (cmd.capJoin >> 4) & 0x0f;
						const caps: CanvasLineCap[] = ['butt', 'round', 'square'];
						const joins: CanvasLineJoin[] = ['miter', 'round', 'bevel'];
						ctx.lineCap = caps[capIdx] ?? 'butt';
						ctx.lineJoin = joins[joinIdx] ?? 'miter';
						ctx.lineWidth = cmd.strokeWidth;
						ctx.strokeStyle = this.rgbaToCss(cmd.colorRgba);
						ctx.beginPath();
						let pi = 0;
						for (const v of cmd.verbs) {
							if (v === PathVerb.MOVE_TO && pi + 1 < cmd.points.length) {
								ctx.moveTo(cmd.points[pi++]!, cmd.points[pi++]!);
							} else if (v === PathVerb.LINE_TO && pi + 1 < cmd.points.length) {
								ctx.lineTo(cmd.points[pi++]!, cmd.points[pi++]!);
							} else if (v === PathVerb.QUAD_TO && pi + 3 < cmd.points.length) {
								ctx.quadraticCurveTo(cmd.points[pi++]!, cmd.points[pi++]!, cmd.points[pi++]!, cmd.points[pi++]!);
							} else if (v === PathVerb.CUBIC_TO && pi + 5 < cmd.points.length) {
								ctx.bezierCurveTo(
									cmd.points[pi++]!,
									cmd.points[pi++]!,
									cmd.points[pi++]!,
									cmd.points[pi++]!,
									cmd.points[pi++]!,
									cmd.points[pi++]!
								);
							} else if (v === PathVerb.CLOSE) {
								ctx.closePath();
							}
						}
						ctx.stroke();
						break;
					}
					case Surface2dOp.DRAW_TEXT:
						ctx.fillStyle = this.rgbaToCss(cmd.colorRgba);
						ctx.font = `${cmd.sizeDp}px sans-serif`;
						ctx.fillText(cmd.text, cmd.x, cmd.y);
						break;
					case Surface2dOp.BLIT_ASSET:
						// Host asset blitting scoped cleanly; alpha never leaks across subsequent ops.
						ctx.save();
						ctx.globalAlpha = Math.max(0, Math.min(1, cmd.alpha));
						ctx.restore();
						break;
				}
			}
		} finally {
			while (localDepth > 0) {
				ctx.restore();
				localDepth -= 1;
			}
			ctx.restore();
		}
	}
}
