import type { DecodedTlv, ParsedMzaBundle, Surface2dCommand, Surface2dFrame } from './cappProtocol';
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
	decodeSurface2dFrame,
	encodeControlAckCommit,
	encodeControlSurfaceFrameTick,
	encodeControlUiEvent
} from './cappProtocol';

export const CAPP_SHADOW_CSS = `
:host { display: block; font-family: inherit; color: var(--mz-text-primary); width: 100%; height: 100%; box-sizing: border-box; }
:host *, :host *::before, :host *::after { box-sizing: border-box; }
:host([data-theme="light"]), :host {
  --mz-surface-canvas: #ffffff; --mz-surface-card: #f7f8fa; --mz-surface-elevated: #ffffff; --mz-surface-subtle: #eef0f4;
  --mz-text-primary: #111827; --mz-text-secondary: #374151; --mz-text-muted: #6b7280; --mz-text-on-accent: #ffffff; --mz-text-danger: #dc2626;
  --mz-border-subtle: #e5e7eb; --mz-border-strong: #9ca3af; --mz-border-focus: #2563eb;
  --mz-accent-primary: #2563eb; --mz-status-danger: #dc2626;
}
:host([data-theme="dark"]) {
  --mz-surface-canvas: #0f172a; --mz-surface-card: #1e293b; --mz-surface-elevated: #334155; --mz-surface-subtle: #162032;
  --mz-text-primary: #f8fafc; --mz-text-secondary: #cbd5e1; --mz-text-muted: #94a3b8; --mz-text-on-accent: #ffffff; --mz-text-danger: #f87171;
  --mz-border-subtle: #334155; --mz-border-strong: #64748b; --mz-border-focus: #60a5fa;
  --mz-accent-primary: #3b82f6; --mz-status-danger: #f87171;
}
.mz-root { display: flex; flex-direction: column; width: 100%; }
.mz-col { display: flex; flex-direction: column; }
.mz-row { display: flex; flex-direction: row; }
.mz-stack { display: grid; }
.mz-stack > * { grid-area: 1 / 1; }
.mz-divider { height: 1px; width: 100%; background: var(--mz-border-subtle); border: none; margin: 0; }
.mz-button { cursor: pointer; border-radius: 8px; padding: 8px 14px; font-weight: 600; border: 1px solid var(--mz-border-subtle); background: var(--mz-surface-elevated); color: var(--mz-text-primary); }
.mz-button[data-variant="primary"] { background: var(--mz-accent-primary); color: var(--mz-text-on-accent); border-color: transparent; }
.mz-button[data-variant="danger"] { background: var(--mz-status-danger); color: var(--mz-text-on-accent); border-color: transparent; }
.mz-input { padding: 8px 10px; border-radius: 8px; border: 1px solid var(--mz-border-strong); background: var(--mz-surface-canvas); color: var(--mz-text-primary); font: inherit; }
.mz-scroll-list { overflow-y: auto; display: flex; flex-direction: column; }
.mz-surface2d { display: block; width: 100%; height: 200px; border-radius: 8px; background: var(--mz-surface-subtle); }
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
}

export class CappShadowRenderer {
	private readonly shadow: ShadowRoot;
	private readonly tree = new CappHostTree();
	private readonly elements = new Map<number, HTMLElement>();
	private readonly inputRevisions = new Map<number, number>();
	private readonly inputComposing = new Map<number, boolean>();
	private readonly surfaceFrames = new Map<number, Surface2dFrame>();
	private readonly surfaceTickSeq = new Map<number, number>();
	public readonly gestures = new CappGestureTokenRegistry();
	private eventSeq = 1;

	constructor(
		private readonly hostEl: HTMLElement,
		private readonly opts: CappShadowRendererOptions
	) {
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
		clearShadowRoot(this.shadow);
		this.elements.clear();
		this.inputRevisions.clear();
		this.inputComposing.clear();
		this.surfaceFrames.clear();
		this.surfaceTickSeq.clear();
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

	applyCommit(bytes: Uint8Array): void {
		const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
		const diff = this.tree.applyCommitBytes(bytes);
		const doc = this.hostEl.ownerDocument;

		for (const id of diff.created) {
			const node = this.tree.getNode(id);
			if (!node) continue;
			const el = this.createEl(doc, id, node.kind);
			this.elements.set(id, el);
			const parentNode = this.tree.getNode(node.parentId ?? 0);
			const parentEl = this.elements.get(node.parentId ?? 0);
			if (parentEl && parentNode) {
				const idx = parentNode.children.indexOf(id);
				parentEl.insertBefore(el, parentEl.children.item(idx) ?? null);
			}
		}

		for (const id of diff.updatedProps) this.syncProps(id);
		for (const id of diff.updatedText) this.syncText(id);
		for (const pid of diff.reorderedParents) this.syncOrder(pid);
		for (const mv of diff.moved) this.syncOrder(mv.newParentId);
		for (const id of diff.destroyed) {
			this.elements.get(id)?.remove();
			this.elements.delete(id);
			this.inputRevisions.delete(id);
			this.inputComposing.delete(id);
			this.surfaceFrames.delete(id);
			this.surfaceTickSeq.delete(id);
		}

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
			case NodeKind.SCROLL_LIST:
				el = doc.createElement('div');
				el.className = 'mz-scroll-list';
				break;
			case NodeKind.TEXT:
				el = doc.createElement('span');
				break;
			case NodeKind.IMAGE:
				el = doc.createElement('img');
				break;
			case NodeKind.BUTTON: {
				const btn = doc.createElement('button');
				btn.type = 'button';
				btn.className = 'mz-button';
				btn.addEventListener('click', () => {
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
				inp.addEventListener('compositionstart', () => {
					this.inputComposing.set(nodeId, true);
					this.tree.setInputState(nodeId, inp.value, this.inputRevisions.get(nodeId) ?? 0, true);
				});
				inp.addEventListener('compositionend', () => {
					this.inputComposing.set(nodeId, false);
					commitInput();
				});
				inp.addEventListener('input', () => {
					if (!this.inputComposing.get(nodeId)) commitInput();
				});
				el = inp;
				break;
			}
			case NodeKind.SWITCH: {
				const cb = doc.createElement('input');
				cb.type = 'checkbox';
				cb.setAttribute('role', 'switch');
				cb.addEventListener('change', () => {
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
				el.style.display = 'none';
				break;
			case NodeKind.SURFACE_2D: {
				const canvas = doc.createElement('canvas');
				canvas.className = 'mz-surface2d';
				canvas.width = 320;
				canvas.height = 200;
				el = canvas;
				break;
			}
			default:
				el = doc.createElement('div');
		}
		el.dataset.nodeId = String(nodeId);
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

	private syncProps(nodeId: number): void {
		const node = this.tree.getNode(nodeId);
		const el = this.elements.get(nodeId);
		if (!node || !el) return;
		const p = node.props;

		const w = this.resolveSize(p.get(PropId.WIDTH));
		if (w !== undefined) el.style.width = w;
		const h = this.resolveSize(p.get(PropId.HEIGHT));
		if (h !== undefined) el.style.height = h;
		const gap = this.resolveSpace(p.get(PropId.GAP));
		if (gap !== undefined) el.style.gap = gap;
		const pad = this.resolveSpace(p.get(PropId.PADDING));
		if (pad !== undefined) el.style.padding = pad;
		const padStart = this.resolveSpace(p.get(PropId.PADDING_START));
		if (padStart !== undefined) el.style.paddingInlineStart = padStart;
		const padEnd = this.resolveSpace(p.get(PropId.PADDING_END));
		if (padEnd !== undefined) el.style.paddingInlineEnd = padEnd;
		const radius = p.get(PropId.RADIUS)?.value;
		if (radius?.tag === TypeTag.TOKEN_ID) {
			const dp = radiusDp(radius.value);
			if (dp !== undefined) el.style.borderRadius = `${dp}px`;
		}
		const label = p.get(PropId.LABEL)?.value;
		if (label?.tag === TypeTag.STRING_REF && node.kind === NodeKind.BUTTON) el.textContent = label.text;
		const placeholder = p.get(PropId.PLACEHOLDER)?.value;
		if (placeholder?.tag === TypeTag.STRING_REF && node.kind === NodeKind.INPUT) {
			(el as HTMLInputElement).placeholder = placeholder.text;
		}
		const disabled = p.get(PropId.DISABLED)?.value;
		if (disabled?.tag === TypeTag.BOOL && 'disabled' in el) {
			(el as HTMLButtonElement | HTMLInputElement).disabled = disabled.value;
		}
		const checked = p.get(PropId.CHECKED)?.value;
		if (checked?.tag === TypeTag.BOOL && node.kind === NodeKind.SWITCH) {
			(el as HTMLInputElement).checked = checked.value;
		}
		const open = p.get(PropId.OPEN)?.value;
		if (open?.tag === TypeTag.BOOL && (node.kind === NodeKind.MODAL || node.kind === NodeKind.POPOVER)) {
			el.style.display = open.value ? 'flex' : 'none';
		}
		const src = p.get(PropId.SRC)?.value;
		if (src?.tag === TypeTag.STRING_REF && node.kind === NodeKind.IMAGE) {
			const img = el as HTMLImageElement;
			const allowed = this.opts.imageProxyAllowlist ?? [];
			try {
				const u = new URL(src.text);
				if (u.protocol === 'https:' && allowed.includes(u.origin)) {
					img.src = src.text;
				} else {
					img.removeAttribute('src');
					img.dataset.blockedSrc = src.text;
				}
			} catch {
				img.removeAttribute('src');
			}
		}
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
		for (const cid of parent.children) {
			const child = this.elements.get(cid);
			if (child) parentEl.appendChild(child);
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

	dispatchSurfaceFrameTick(nodeId: number, timestampMs = Date.now(), widthDp = 320, heightDp = 200): boolean {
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
					break;
				case Surface2dOp.RESTORE:
					ctx.restore();
					break;
				case Surface2dOp.TRANSFORM:
					ctx.transform(cmd.a, cmd.b, cmd.c, cmd.d, cmd.tx, cmd.ty);
					break;
				case Surface2dOp.CLIP_RECT:
					ctx.beginPath();
					ctx.rect(cmd.x, cmd.y, cmd.w, cmd.h);
					ctx.clip();
					break;
				case Surface2dOp.FILL_RECT:
					ctx.fillStyle = this.rgbaToCss(cmd.colorRgba);
					ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h);
					break;
				case Surface2dOp.STROKE_PATH: {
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
					ctx.globalAlpha = Math.max(0, Math.min(1, cmd.alpha));
					break;
			}
		}
	}
}
