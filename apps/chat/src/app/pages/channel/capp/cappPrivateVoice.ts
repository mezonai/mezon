import type { CappLiveRemoteVideoState } from '@mezon/utils';
import type { VoiceSessionSnapshot } from './cappProtocol';
import { EMPTY_VOICE_SESSION_SNAPSHOT, cloneVoiceSessionSnapshot, deriveScopedVideoParticipantId, normalizeVoiceRoomKey } from './cappProtocol';

export interface CappPrivateVoiceBridge {
	join(opts: { roomKey: string; audio: boolean; video: boolean }): Promise<VoiceSessionSnapshot>;
	leave(): Promise<VoiceSessionSnapshot>;
	setMicrophoneEnabled(enabled: boolean): Promise<VoiceSessionSnapshot>;
	setCameraEnabled(enabled: boolean): Promise<VoiceSessionSnapshot>;
	setScreenShareEnabled(enabled: boolean): Promise<VoiceSessionSnapshot>;
	getSnapshot(): VoiceSessionSnapshot;
	getRemoteVideoState(): CappLiveRemoteVideoState;
	subscribe(listener: () => void): () => void;
	dispose(): void;
}

export interface CappPrivateVoiceMediaDevices {
	getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
	getDisplayMedia?: (constraints?: DisplayMediaStreamOptions) => Promise<MediaStream>;
}

export interface CappPrivateVoiceControllerOptions {
	appId: string;
	channelId: string;
	userId: string;
	displayName: string;
	requestMeetToken: (roomName: string) => Promise<{ token: string; url: string }>;
	mediaDevices?: CappPrivateVoiceMediaDevices;
}

interface RemotePeerState {
	peerId: string;
	userId?: string;
	displayName: string;
	micEnabled: boolean;
	cameraEnabled: boolean;
	screenEnabled: boolean;
	midAudio?: string;
	midVideo?: string;
	midScreen?: string;
	audioTrack: MediaStreamTrack | null;
	camTrack: MediaStreamTrack | null;
	screenTrack: MediaStreamTrack | null;
}

type SfuMediaKind = 'audio' | 'camera' | 'screen';

interface PoolSlotInfo {
	generation: bigint;
	peerId: string;
	kind: SfuMediaKind;
	mid: string;
	active: boolean;
}

interface LegacySlotInfo {
	generation: bigint;
	peerId: string;
	mids: [string, string, string];
	active: [boolean, boolean, boolean];
}

function stopTrack(track: MediaStreamTrack | null): null {
	if (track) {
		try {
			track.stop();
		} catch {
			// Ignore track teardown errors on already-stopped tracks.
		}
	}
	return null;
}

function resolveRoomFromJwtOrScoped(token: string, scopedRoom: string, channelId: string): string | number {
	const parts = token.split('.');
	if (parts.length !== 3) return scopedRoom;
	let claims: { room?: unknown };
	try {
		const b64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
		const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
		const rawJson = atob(padded);
		const normalizedJson = rawJson.replace(/("room"\s*:\s*)(-?\d{16,})(?=\s*[,}])/g, '$1"$2"');
		claims = JSON.parse(normalizedJson) as { room?: unknown };
	} catch {
		throw new Error('Private Capp voice token must be scoped to an isolated Capp room (server private voice room support required)');
	}
	const claimed =
		typeof claims?.room === 'number' && Number.isFinite(claims.room)
			? String(claims.room)
			: typeof claims?.room === 'string'
				? claims.room.trim()
				: '';
	const trimmedChannelId = channelId.trim();
	if (!claimed || (trimmedChannelId && claimed === trimmedChannelId)) {
		throw new Error('Private Capp voice token must be scoped to an isolated Capp room (server private voice room support required)');
	}
	return typeof claims.room === 'number' ? claims.room : claimed;
}

function parseWebSocketUrl(rawUrl: string): URL {
	const trimmed = rawUrl.trim();
	const secureConverted =
		typeof window !== 'undefined' && window.location?.protocol === 'https:' && trimmed.startsWith('ws://')
			? `wss://${trimmed.slice(5)}`
			: trimmed;
	const wsHref = secureConverted.startsWith('http://')
		? `${typeof window !== 'undefined' && window.location?.protocol === 'https:' ? 'wss' : 'ws'}://${secureConverted.slice(7)}`
		: secureConverted.startsWith('https://')
			? `wss://${secureConverted.slice(8)}`
			: secureConverted;
	const parsed = new URL(wsHref);
	if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
		throw new Error(`Unsupported private voice signaling protocol '${parsed.protocol}'`);
	}
	return parsed;
}

function parsePeerDisplayName(rawMeta: unknown, fallback = 'Participant'): string {
	if (typeof rawMeta !== 'string' || !rawMeta.trim()) return fallback;
	const trimmed = rawMeta.trim();
	if (trimmed.startsWith('{')) {
		try {
			const obj = JSON.parse(trimmed) as { username?: unknown; displayName?: unknown; display_name?: unknown };
			const candidate = obj.display_name ?? obj.displayName ?? obj.username;
			if (typeof candidate === 'string' && candidate.trim() && candidate.trim() !== 'undefined') {
				return candidate.trim();
			}
		} catch {
			// Fall back to legacy metadata format.
		}
	}
	const sep = trimmed.lastIndexOf(';');
	const namePart = (sep >= 0 ? trimmed.slice(0, sep) : trimmed).trim();
	return namePart && namePart !== 'undefined' ? namePart : fallback;
}

function getRemoteKindFromMid(mid: string): SfuMediaKind | undefined {
	const n = Number(mid);
	if (!Number.isFinite(n) || n < 3) return undefined;
	const mod = (n - 3) % 3;
	return mod === 0 ? 'audio' : mod === 1 ? 'camera' : 'screen';
}

function parseMsidOccupantsFromOffer(sdp: string): Map<string, { peerId?: string; userId?: string }> {
	const map = new Map<string, { peerId?: string; userId?: string }>();
	let currentMid: string | undefined;
	for (const line of sdp.split(/\r?\n/)) {
		if (line.startsWith('m=')) {
			currentMid = undefined;
		} else if (line.startsWith('a=mid:')) {
			currentMid = line.slice(6).trim();
		} else if (currentMid && line.startsWith('a=msid:')) {
			const parts = line.slice(7).trim().split(/\s+/);
			const peerId = parts.map((p) => /(?:^|-)p(\d+)(?:-|$)/.exec(p)?.[1]).find((id) => Boolean(id) && id !== '0');
			const userId = parts.map((p) => /(?:^|-)u(\d+)(?:-|$)/.exec(p)?.[1]).find(Boolean);
			if (peerId || userId) {
				map.set(currentMid, { peerId, userId });
			}
		}
	}
	return map;
}

/**
 * Ephemeral, channel-less WebRTC SFU session controller scoped strictly to a Capp room (`capp:<appId>:<roomKey>`).
 * Never publishes participants into global clan voice lists or global capp-remote-video stores.
 */
export class CappPrivateVoiceController implements CappPrivateVoiceBridge {
	private snapshot: VoiceSessionSnapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
	private remoteVideoState: CappLiveRemoteVideoState = { callActive: false, roomId: null, entries: [] };
	private readonly listeners = new Set<() => void>();
	private disposed = false;
	private sessionEpoch = 0;
	private mediaOpChain: Promise<unknown> = Promise.resolve();

	private ws: WebSocket | null = null;
	private pc: RTCPeerConnection | null = null;
	private activeScopedRoom: string | null = null;
	private selfPeerId: string | undefined;
	private joinedSignaling = false;
	private negotiating = false;
	private pendingOffer: { sdp: string; offer_generation?: number } | null = null;
	private lastOfferGeneration = -1;

	private localMicTrack: MediaStreamTrack | null = null;
	private localCamTrack: MediaStreamTrack | null = null;
	private localScreenTrack: MediaStreamTrack | null = null;
	private localScreenEndedHandler: (() => void) | null = null;

	private readonly remotePeers = new Map<string, RemotePeerState>();
	private readonly peerByMid = new Map<string, string>();
	private poolMode = false;
	private poolCounts: Record<SfuMediaKind, number> = { audio: 0, camera: 0, screen: 0 };
	private readonly poolSlots = new Map<string, PoolSlotInfo>();
	private readonly legacySlots = new Map<number, LegacySlotInfo>();
	private readonly remoteAudioEls = new Map<string, { el: HTMLAudioElement; track: MediaStreamTrack }>();
	private pendingConnectReject: ((err: Error) => void) | null = null;

	constructor(private readonly opts: CappPrivateVoiceControllerOptions) {}

	getSnapshot(): VoiceSessionSnapshot {
		return cloneVoiceSessionSnapshot(this.snapshot);
	}

	getRemoteVideoState(): CappLiveRemoteVideoState {
		return {
			callActive: this.remoteVideoState.callActive,
			roomId: this.remoteVideoState.roomId,
			entries: [...this.remoteVideoState.entries]
		};
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private notify(): void {
		for (const listener of Array.from(this.listeners)) {
			try {
				listener();
			} catch {
				// ignore listener errors
			}
		}
	}

	private enqueueOp<T>(fn: () => Promise<T>): Promise<T> {
		const next = this.mediaOpChain.then(fn, fn);
		this.mediaOpChain = next.then(
			() => undefined,
			() => undefined
		);
		return next;
	}

	private getMediaDevices(): CappPrivateVoiceMediaDevices | null {
		if (this.opts.mediaDevices) return this.opts.mediaDevices;
		if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
			return navigator.mediaDevices;
		}
		return null;
	}

	private syncAudioElement(peerKey: string, track: MediaStreamTrack | null, micEnabled: boolean): void {
		const existing = this.remoteAudioEls.get(peerKey);
		if (!track || track.readyState === 'ended') {
			if (existing) {
				this.detachAudioElement(existing.el);
				this.remoteAudioEls.delete(peerKey);
			}
			return;
		}
		if (existing && existing.track === track) {
			existing.el.muted = !micEnabled;
			return;
		}
		if (existing) {
			this.detachAudioElement(existing.el);
			this.remoteAudioEls.delete(peerKey);
		}
		if (typeof document === 'undefined' || typeof MediaStream === 'undefined') return;
		try {
			const audioEl = document.createElement('audio');
			audioEl.autoplay = true;
			audioEl.muted = !micEnabled;
			audioEl.setAttribute('playsinline', '');
			if ('playsInline' in audioEl) {
				(audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
			}
			(audioEl as unknown as { srcObject: MediaStream | null }).srcObject = new MediaStream([track]);
			if (typeof audioEl.play === 'function') {
				void Promise.resolve(audioEl.play()).catch(() => undefined);
			}
			this.remoteAudioEls.set(peerKey, { el: audioEl, track });
		} catch {
			// Ignore audio element creation failures in restricted test environments.
		}
	}

	private detachAudioElement(el: HTMLAudioElement): void {
		try {
			el.pause?.();
			(el as unknown as { srcObject: unknown }).srcObject = null;
			el.remove?.();
		} catch {
			// ignore audio cleanup errors
		}
	}

	private releaseAllRemoteAudio(): void {
		for (const entry of this.remoteAudioEls.values()) {
			this.detachAudioElement(entry.el);
		}
		this.remoteAudioEls.clear();
	}

	private rebuildSnapshot(): void {
		const roomKey = this.snapshot.roomKey;
		if (this.snapshot.state === 'disconnected' || !roomKey) {
			this.releaseAllRemoteAudio();
			this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
			this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
			return;
		}

		const localScopedId = deriveScopedVideoParticipantId(this.opts.appId, this.opts.channelId, this.opts.userId);
		const participants = [
			{
				participantScopedId: localScopedId,
				displayName: this.opts.displayName || 'Me',
				micEnabled: this.snapshot.localMicEnabled,
				cameraEnabled: this.snapshot.localCameraEnabled,
				screenEnabled: this.snapshot.localScreenEnabled
			}
		];
		const entries: CappLiveRemoteVideoState['entries'] = [];
		const activeAudioKeys = new Set<string>();

		for (const [peerKey, peer] of this.remotePeers.entries()) {
			if (this.selfPeerId && peerKey === this.selfPeerId) continue;
			const peerScopedId = deriveScopedVideoParticipantId(this.opts.appId, this.opts.channelId, peerKey);
			participants.push({
				participantScopedId: peerScopedId,
				displayName: peer.displayName || 'Participant',
				micEnabled: peer.micEnabled,
				cameraEnabled: peer.cameraEnabled,
				screenEnabled: peer.screenEnabled
			});
			this.syncAudioElement(peerKey, peer.audioTrack, peer.micEnabled);
			if (peer.audioTrack) {
				activeAudioKeys.add(peerKey);
			}
			if (peer.camTrack || peer.cameraEnabled) {
				entries.push({
					peerKey,
					displayName: peer.displayName || 'Participant',
					source: 'camera',
					enabled: peer.cameraEnabled,
					muted: !peer.cameraEnabled,
					track: peer.camTrack
				});
			}
			if (peer.screenTrack || peer.screenEnabled) {
				entries.push({
					peerKey,
					displayName: peer.displayName || 'Participant',
					source: 'screen',
					enabled: peer.screenEnabled,
					muted: false,
					track: peer.screenTrack
				});
			}
		}

		for (const [peerKey, audioEntry] of Array.from(this.remoteAudioEls.entries())) {
			if (!activeAudioKeys.has(peerKey)) {
				this.detachAudioElement(audioEntry.el);
				this.remoteAudioEls.delete(peerKey);
			}
		}

		this.snapshot = {
			...this.snapshot,
			participants
		};
		this.remoteVideoState = {
			callActive: this.snapshot.state === 'connected',
			roomId: this.activeScopedRoom,
			entries
		};
	}

	private closeTransport(): void {
		const pendingReject = this.pendingConnectReject;
		this.pendingConnectReject = null;
		pendingReject?.(new Error('Private voice signaling closed'));

		this.joinedSignaling = false;
		this.negotiating = false;
		this.pendingOffer = null;
		this.lastOfferGeneration = -1;
		this.selfPeerId = undefined;
		this.peerByMid.clear();
		this.poolMode = false;
		this.poolCounts = { audio: 0, camera: 0, screen: 0 };
		this.poolSlots.clear();
		this.legacySlots.clear();

		if (this.ws) {
			try {
				this.ws.onopen = null;
				this.ws.onmessage = null;
				this.ws.onerror = null;
				this.ws.onclose = null;
				if (this.ws.readyState === WebSocket.OPEN) {
					this.ws.send(JSON.stringify({ type: 'leave', room: this.activeScopedRoom ?? '' }));
				}
				this.ws.close();
			} catch {
				// Ignore close errors.
			}
			this.ws = null;
		}
		if (this.pc) {
			try {
				this.pc.onicecandidate = null;
				this.pc.ontrack = null;
				this.pc.onconnectionstatechange = null;
				this.pc.close();
			} catch {
				// Ignore close errors.
			}
			this.pc = null;
		}
		this.releaseAllRemoteAudio();
	}

	private clearLocalScreenEndedListener(): void {
		if (this.localScreenTrack && this.localScreenEndedHandler) {
			try {
				this.localScreenTrack.removeEventListener('ended', this.localScreenEndedHandler);
			} catch {
				// ignore listener removal errors
			}
		}
		this.localScreenEndedHandler = null;
	}

	private releaseLocalTracks(): void {
		this.clearLocalScreenEndedListener();
		this.localMicTrack = stopTrack(this.localMicTrack);
		this.localCamTrack = stopTrack(this.localCamTrack);
		this.localScreenTrack = stopTrack(this.localScreenTrack);
	}

	private findUplinkSender(kind: SfuMediaKind): RTCRtpSender | null {
		const pc = this.pc;
		if (!pc) return null;
		const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
		const targetMid = kind === 'audio' ? '0' : kind === 'camera' ? '1' : '2';
		const byMid = transceivers.find((t) => t.mid === targetMid);
		if (byMid?.sender) return byMid.sender;

		const senders = typeof pc.getSenders === 'function' ? pc.getSenders() : [];
		if (kind === 'audio') {
			return transceivers.find((t) => t.receiver?.track?.kind === 'audio')?.sender ?? senders.find((s) => s.track?.kind === 'audio') ?? null;
		}
		if (kind === 'camera') {
			return senders.find((s) => s.track === this.localCamTrack) ?? null;
		}
		return senders.find((s) => s.track === this.localScreenTrack) ?? null;
	}

	private async attachOrReplaceUplink(kind: SfuMediaKind, track: MediaStreamTrack | null): Promise<void> {
		const pc = this.pc;
		if (!pc) return;
		const transceivers = typeof pc.getTransceivers === 'function' ? pc.getTransceivers() : [];
		const targetMid = kind === 'audio' ? '0' : kind === 'camera' ? '1' : '2';
		const transceiver =
			transceivers.find((t) => t.mid === targetMid) ??
			(kind === 'audio' ? transceivers.find((t) => t.receiver?.track?.kind === 'audio') : undefined);
		if (transceiver?.sender && typeof transceiver.sender.replaceTrack === 'function') {
			await transceiver.sender.replaceTrack(track);
			if (track && transceiver.direction !== 'sendonly' && transceiver.direction !== 'sendrecv') {
				transceiver.direction = 'sendonly';
			}
			return;
		}
		const sender = this.findUplinkSender(kind);
		if (sender && typeof sender.replaceTrack === 'function') {
			await sender.replaceTrack(track);
			return;
		}
		if (track && typeof pc.addTrack === 'function') {
			pc.addTrack(track);
		}
	}

	private poolMid(kind: SfuMediaKind, slot: number): string | undefined {
		const order: SfuMediaKind[] = ['audio', 'camera', 'screen'];
		let start = 3;
		for (const k of order) {
			if (k === kind) {
				return slot < this.poolCounts[k] ? String(start + slot) : undefined;
			}
			start += this.poolCounts[k];
		}
		return undefined;
	}

	private getOrCreateRemotePeer(peerId: string): RemotePeerState {
		let peer = this.remotePeers.get(peerId);
		if (!peer) {
			peer = {
				peerId,
				displayName: 'Participant',
				micEnabled: true,
				cameraEnabled: false,
				screenEnabled: false,
				audioTrack: null,
				camTrack: null,
				screenTrack: null
			};
			this.remotePeers.set(peerId, peer);
		}
		return peer;
	}

	private applyPeerRecords(rawPeers: Array<Record<string, unknown>>): void {
		for (const p of rawPeers) {
			if (p.peer_id == null) continue;
			const peerId = String(p.peer_id);
			if (this.selfPeerId && peerId === this.selfPeerId) continue;

			const peer = this.getOrCreateRemotePeer(peerId);
			if (typeof p.user_id === 'string') peer.userId = p.user_id;
			peer.displayName = parsePeerDisplayName(p.metadata, peer.displayName);
			if (typeof p.is_mute === 'boolean') peer.micEnabled = !p.is_mute;
			if (typeof p.camera_active === 'boolean') peer.cameraEnabled = p.camera_active;
			if (typeof p.screen_active === 'boolean') peer.screenEnabled = p.screen_active;

			if (p.mid_audio != null && Number(p.mid_audio) >= 3) {
				peer.midAudio = String(p.mid_audio);
				this.peerByMid.set(peer.midAudio, peerId);
			}
			if (p.mid_video != null && Number(p.mid_video) >= 3) {
				peer.midVideo = String(p.mid_video);
				this.peerByMid.set(peer.midVideo, peerId);
			}
			if (p.mid_screen != null && Number(p.mid_screen) >= 3) {
				peer.midScreen = String(p.mid_screen);
				this.peerByMid.set(peer.midScreen, peerId);
			}

			if (this.poolMode && p.media_slots && typeof p.media_slots === 'object') {
				const slots = p.media_slots as Record<string, { slot?: unknown; generation?: unknown; mid?: unknown } | null>;
				for (const kind of ['audio', 'camera', 'screen'] as const) {
					const s = slots[kind];
					if (!s || typeof s.slot !== 'number' || s.generation == null) continue;
					const gen = BigInt(String(s.generation));
					const mid = this.poolMid(kind, s.slot);
					if (!mid || (s.mid != null && String(s.mid) !== mid)) continue;
					const key = `${kind}:${s.slot}`;
					const prev = this.poolSlots.get(key);
					if (!prev || gen > prev.generation) {
						this.poolSlots.set(key, { generation: gen, peerId, kind, mid, active: true });
					}
				}
			} else if (typeof p.slot === 'number' && p.assignment_generation != null) {
				const gen = BigInt(String(p.assignment_generation));
				const prev = this.legacySlots.get(p.slot);
				if (!prev || gen > prev.generation) {
					const base = 3 + p.slot * 3;
					this.legacySlots.set(p.slot, {
						generation: gen,
						peerId,
						mids: [String(base), String(base + 1), String(base + 2)],
						active: [true, Boolean(p.camera_active), Boolean(p.screen_active)]
					});
				}
			}
		}
		this.syncRemoteTransceiverTracks();
	}

	private handleSlotSignal(msg: Record<string, unknown>): void {
		const slot = msg.slot;
		const genRaw = msg.generation;
		if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || genRaw == null) return;
		let gen: bigint;
		try {
			gen = BigInt(String(genRaw));
		} catch {
			return;
		}
		const msgType = String(msg.type);
		const kind = typeof msg.kind === 'string' ? (msg.kind as SfuMediaKind) : undefined;
		if (kind && (kind === 'audio' || kind === 'camera' || kind === 'screen')) {
			this.poolMode = true;
			const mid = this.poolMid(kind, slot);
			if (!mid) return;
			const key = `${kind}:${slot}`;
			const prev = this.poolSlots.get(key);
			if (prev && prev.generation > gen) return;
			if (msgType === 'slot_released') {
				this.poolSlots.delete(key);
			} else if (msg.peer_id != null && String(msg.peer_id) !== '0') {
				const peerId = String(msg.peer_id);
				this.getOrCreateRemotePeer(peerId);
				this.poolSlots.set(key, { generation: gen, peerId, kind, mid, active: msg.active === true });
			}
		} else {
			const prev = this.legacySlots.get(slot);
			if (prev && prev.generation > gen) return;
			if (msgType === 'slot_released') {
				this.legacySlots.delete(slot);
			} else if (msg.peer_id != null && String(msg.peer_id) !== '0') {
				const peerId = String(msg.peer_id);
				const base = 3 + slot * 3;
				this.getOrCreateRemotePeer(peerId);
				this.legacySlots.set(slot, {
					generation: gen,
					peerId,
					mids: [String(msg.mid_audio ?? base), String(msg.mid_video ?? base + 1), String(msg.mid_screen ?? base + 2)],
					active: [msg.audio_active === true, msg.video_active === true, msg.screen_active === true]
				});
			}
		}
		this.syncRemoteTransceiverTracks();
	}

	private syncRemoteTransceiverTracks(): void {
		const pc = this.pc;
		if (!pc || typeof pc.getTransceivers !== 'function') return;
		const transceivers = pc.getTransceivers();
		const byMid = new Map<string, RTCRtpTransceiver>();
		for (const tr of transceivers) {
			if (tr.mid) byMid.set(tr.mid, tr);
		}
		if (byMid.size === 0) return;

		if (this.poolMode || this.legacySlots.size > 0) {
			for (const peer of this.remotePeers.values()) {
				peer.audioTrack = null;
				peer.camTrack = null;
				peer.screenTrack = null;
			}
			for (const info of this.legacySlots.values()) {
				if (this.selfPeerId && info.peerId === this.selfPeerId) continue;
				const peer = this.getOrCreateRemotePeer(info.peerId);
				const [aMid, vMid, sMid] = info.mids;
				const aTr = byMid.get(aMid);
				const vTr = byMid.get(vMid);
				const sTr = byMid.get(sMid);
				if (info.active[0] && aTr?.receiver?.track?.readyState === 'live') peer.audioTrack = aTr.receiver.track;
				if (info.active[1] && vTr?.receiver?.track?.readyState === 'live') peer.camTrack = vTr.receiver.track;
				if (info.active[2] && sTr?.receiver?.track?.readyState === 'live') peer.screenTrack = sTr.receiver.track;
			}
			for (const info of this.poolSlots.values()) {
				if (this.selfPeerId && info.peerId === this.selfPeerId) continue;
				const peer = this.getOrCreateRemotePeer(info.peerId);
				const tr = byMid.get(info.mid);
				const track = tr?.receiver?.track;
				if (!track || track.readyState !== 'live') continue;
				if (info.kind === 'audio' && info.active) peer.audioTrack = track;
				if (info.kind === 'camera' && peer.cameraEnabled) peer.camTrack = track;
				if (info.kind === 'screen' && peer.screenEnabled) peer.screenTrack = track;
			}
			return;
		}

		for (const tr of transceivers) {
			const mid = tr.mid;
			if (!mid) continue;
			const kind = getRemoteKindFromMid(mid);
			if (!kind) continue;
			const peerId = this.peerByMid.get(mid);
			if (!peerId || (this.selfPeerId && peerId === this.selfPeerId)) continue;
			const peer = this.getOrCreateRemotePeer(peerId);
			const receiving = tr.receiver?.track?.readyState === 'live' && (tr.currentDirection === 'recvonly' || tr.currentDirection === 'sendrecv');
			if (kind === 'audio') peer.audioTrack = receiving ? tr.receiver.track : null;
			if (kind === 'camera') peer.camTrack = receiving ? tr.receiver.track : null;
			if (kind === 'screen') peer.screenTrack = receiving ? tr.receiver.track : null;
		}
	}

	private handleDisconnect(myEpoch: number): void {
		if (this.disposed || myEpoch !== this.sessionEpoch) return;
		this.closeTransport();
		this.releaseLocalTracks();
		this.remotePeers.clear();
		this.activeScopedRoom = null;
		this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
		this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
		this.notify();
	}

	private async handleServerOffer(
		pc: RTCPeerConnection,
		ws: WebSocket,
		msg: { sdp: string; offer_generation?: number },
		myEpoch: number
	): Promise<void> {
		const gen = typeof msg.offer_generation === 'number' ? msg.offer_generation : undefined;
		if (gen !== undefined && gen <= this.lastOfferGeneration) return;
		if (this.negotiating) {
			if (
				!this.pendingOffer ||
				(gen !== undefined && (this.pendingOffer.offer_generation === undefined || gen > this.pendingOffer.offer_generation))
			) {
				this.pendingOffer = msg;
			}
			return;
		}

		this.negotiating = true;
		try {
			for (const [mid, occ] of parseMsidOccupantsFromOffer(msg.sdp)) {
				if (occ.peerId && (!this.selfPeerId || occ.peerId !== this.selfPeerId)) {
					this.peerByMid.set(mid, occ.peerId);
					this.getOrCreateRemotePeer(occ.peerId);
				}
			}
			await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
			if (this.disposed || myEpoch !== this.sessionEpoch || this.pc !== pc || this.ws !== ws) return;

			await this.attachOrReplaceUplink('audio', this.snapshot.localMicEnabled ? this.localMicTrack : null);
			await this.attachOrReplaceUplink('camera', this.snapshot.localCameraEnabled ? this.localCamTrack : null);
			await this.attachOrReplaceUplink('screen', this.snapshot.localScreenEnabled ? this.localScreenTrack : null);
			if (this.disposed || myEpoch !== this.sessionEpoch || this.pc !== pc || this.ws !== ws) return;

			const ans = await pc.createAnswer();
			if (this.disposed || myEpoch !== this.sessionEpoch || this.pc !== pc || this.ws !== ws) return;
			await pc.setLocalDescription(ans);
			if (this.disposed || myEpoch !== this.sessionEpoch || this.pc !== pc || this.ws !== ws) return;

			if (gen !== undefined) this.lastOfferGeneration = gen;
			if (ws.readyState === WebSocket.OPEN) {
				ws.send(
					JSON.stringify({
						type: 'answer',
						sdp: pc.localDescription?.sdp ?? ans.sdp,
						...(gen !== undefined ? { offer_generation: gen } : {})
					})
				);
			}
			this.syncRemoteTransceiverTracks();
			this.rebuildSnapshot();
			this.notify();
		} catch {
			// Ignore transient negotiation errors when transport is tearing down.
		} finally {
			this.negotiating = false;
			if (!this.disposed && myEpoch === this.sessionEpoch && this.pc === pc && this.ws === ws && this.pendingOffer) {
				const nextOffer = this.pendingOffer;
				this.pendingOffer = null;
				void this.handleServerOffer(pc, ws, nextOffer, myEpoch);
			}
		}
	}

	private connectSignaling(wsUrl: URL, token: string, joinRoom: string | number, myEpoch: number): Promise<void> {
		if (typeof WebSocket === 'undefined' || typeof RTCPeerConnection === 'undefined') {
			return Promise.resolve();
		}
		wsUrl.searchParams.set('access_token', token);
		const pc = new RTCPeerConnection({ iceServers: [] });
		const ws = new WebSocket(wsUrl.toString());
		this.pc = pc;
		this.ws = ws;

		return new Promise<void>((resolve, reject) => {
			let settled = false;
			const resolveOnce = () => {
				if (settled) return;
				settled = true;
				if (this.pendingConnectReject === rejectOnce) this.pendingConnectReject = null;
				resolve();
			};
			const rejectOnce = (err: Error) => {
				if (settled) return;
				settled = true;
				if (this.pendingConnectReject === rejectOnce) this.pendingConnectReject = null;
				reject(err);
			};
			this.pendingConnectReject = rejectOnce;

			pc.onicecandidate = (ev) => {
				if (this.ws === ws && ev.candidate && ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ type: 'ice_candidate', candidate: ev.candidate }));
				}
			};

			pc.onconnectionstatechange = () => {
				if (this.pc !== pc || this.disposed || myEpoch !== this.sessionEpoch) return;
				if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
					if (!settled) {
						rejectOnce(new Error('Private voice WebRTC connection failed'));
					} else {
						this.handleDisconnect(myEpoch);
					}
				}
			};

			pc.ontrack = (ev) => {
				if (this.pc !== pc || this.disposed || myEpoch !== this.sessionEpoch) return;
				const mid = ev.transceiver?.mid ?? undefined;
				if (mid && getRemoteKindFromMid(mid)) {
					this.syncRemoteTransceiverTracks();
					const mappedPeerId = this.peerByMid.get(mid);
					if (!mappedPeerId) {
						// Fallback when SDP/peer_joined hasn't populated mid yet.
						const fallbackKey = ev.streams?.[0]?.id || ev.track.id;
						const peer = this.getOrCreateRemotePeer(fallbackKey);
						if (ev.track.kind === 'audio') peer.audioTrack = ev.track;
						else if (ev.track.label.toLowerCase().includes('screen')) {
							peer.screenTrack = ev.track;
							peer.screenEnabled = true;
						} else {
							peer.camTrack = ev.track;
							peer.cameraEnabled = true;
						}
					}
				} else {
					const peerKey = ev.streams?.[0]?.id || ev.track.id;
					const peer = this.getOrCreateRemotePeer(peerKey);
					if (ev.track.kind === 'audio') {
						peer.audioTrack = ev.track;
					} else if (ev.track.label.toLowerCase().includes('screen') || peerKey.startsWith('screen:')) {
						peer.screenTrack = ev.track;
						peer.screenEnabled = true;
					} else {
						peer.camTrack = ev.track;
						peer.cameraEnabled = true;
					}
				}
				this.rebuildSnapshot();
				this.notify();
			};

			ws.onopen = () => {
				if (this.ws !== ws || this.disposed || myEpoch !== this.sessionEpoch) return;
				ws.send(
					JSON.stringify({
						type: 'join',
						room: joinRoom,
						token,
						role: 'speaker',
						media_pool_version: 1
					})
				);
			};

			ws.onerror = () => {
				if (this.ws !== ws || this.disposed || myEpoch !== this.sessionEpoch) return;
				if (!settled) {
					rejectOnce(new Error('Unable to connect to private voice SFU signaling'));
				} else {
					this.handleDisconnect(myEpoch);
				}
			};

			ws.onclose = () => {
				if (this.ws !== ws) return;
				if (!settled) {
					rejectOnce(new Error('Private voice SFU signaling closed before joining'));
				} else {
					this.handleDisconnect(myEpoch);
				}
			};

			ws.onmessage = ({ data }) => {
				if (this.ws !== ws || this.disposed || myEpoch !== this.sessionEpoch) return;
				let msg: Record<string, unknown>;
				try {
					msg = JSON.parse(String(data)) as Record<string, unknown>;
				} catch {
					return;
				}
				const msgType = typeof msg.type === 'string' ? msg.type : '';
				if (msgType === 'ping') {
					if (ws.readyState === WebSocket.OPEN) {
						ws.send(JSON.stringify({ type: 'pong', timestamp: msg.timestamp }));
					}
					return;
				}
				if (msgType === 'joined') {
					if (msg.peer_id != null) this.selfPeerId = String(msg.peer_id);
					if (msg.media_pool_mode === 'decoupled') {
						this.poolMode = true;
						this.poolCounts = {
							audio: Number(msg.max_audio_slots ?? 0) || 0,
							camera: Number(msg.max_camera_slots ?? 0) || 0,
							screen: Number(msg.max_screen_slots ?? 0) || 0
						};
					}
					return;
				}
				if (msgType === 'room_snapshot') {
					if (msg.self_peer_id != null) this.selfPeerId = String(msg.self_peer_id);
					if (Array.isArray(msg.members)) {
						this.applyPeerRecords(msg.members as Array<Record<string, unknown>>);
					}
					if (!this.joinedSignaling) {
						this.joinedSignaling = true;
						this.snapshot.state = 'connected';
						if (ws.readyState === WebSocket.OPEN) {
							ws.send(JSON.stringify({ type: 'mute', is_mute: !this.snapshot.localMicEnabled }));
							ws.send(JSON.stringify({ type: 'camera', active: this.snapshot.localCameraEnabled }));
							if (this.snapshot.localScreenEnabled) {
								ws.send(JSON.stringify({ type: 'share_screen', active: true }));
							}
						}
						this.rebuildSnapshot();
						this.notify();
						resolveOnce();
					} else {
						this.rebuildSnapshot();
						this.notify();
					}
					return;
				}
				if ((msgType === 'peer_joined' || msgType === 'peer_updated') && msg.peer && typeof msg.peer === 'object') {
					this.applyPeerRecords([msg.peer as Record<string, unknown>]);
					this.rebuildSnapshot();
					this.notify();
					return;
				}
				if (msgType === 'slot_assigned' || msgType === 'slot_released') {
					this.handleSlotSignal(msg);
					this.rebuildSnapshot();
					this.notify();
					return;
				}
				if (msgType === 'offer' && typeof msg.sdp === 'string') {
					void this.handleServerOffer(
						pc,
						ws,
						{
							sdp: msg.sdp,
							offer_generation: typeof msg.offer_generation === 'number' ? msg.offer_generation : undefined
						},
						myEpoch
					);
					return;
				}
				if (msgType === 'answer' && typeof msg.sdp === 'string') {
					void pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp }).catch(() => undefined);
					return;
				}
				if (msgType === 'peer_left' && msg.peer_id != null) {
					const leavingId = String(msg.peer_id);
					this.remotePeers.delete(leavingId);
					for (const [mid, owner] of Array.from(this.peerByMid.entries())) {
						if (owner === leavingId) this.peerByMid.delete(mid);
					}
					for (const [k, info] of Array.from(this.poolSlots.entries())) {
						if (info.peerId === leavingId) this.poolSlots.delete(k);
					}
					for (const [s, info] of Array.from(this.legacySlots.entries())) {
						if (info.peerId === leavingId) this.legacySlots.delete(s);
					}
					this.rebuildSnapshot();
					this.notify();
					return;
				}
				if (msgType === 'error') {
					const errText = typeof msg.message === 'string' && msg.message ? msg.message : 'Private voice SFU error';
					if (!settled) {
						rejectOnce(new Error(errText));
					} else if (errText === 'invalid_token' || errText === 'token_room_mismatch' || errText === 'session_not_found') {
						this.handleDisconnect(myEpoch);
					}
				}
			};
		});
	}

	async join(opts: { roomKey: string; audio: boolean; video: boolean }): Promise<VoiceSessionSnapshot> {
		return this.enqueueOp(async () => {
			if (this.disposed) {
				throw new Error('Private voice controller has been disposed');
			}
			const roomKey = normalizeVoiceRoomKey(opts.roomKey);
			const scopedRoom = `capp:${this.opts.appId}:${roomKey}`;
			const myEpoch = ++this.sessionEpoch;

			this.closeTransport();
			this.releaseLocalTracks();
			this.remotePeers.clear();
			this.activeScopedRoom = scopedRoom;
			this.snapshot = {
				state: 'connecting',
				roomKey,
				localMicEnabled: Boolean(opts.audio),
				localCameraEnabled: Boolean(opts.video),
				localScreenEnabled: false,
				participants: []
			};
			this.notify();

			let parsedWsUrl: URL | null = null;
			try {
				const { token, url } = await this.opts.requestMeetToken(scopedRoom);
				if (this.disposed || myEpoch !== this.sessionEpoch) {
					throw new Error('Private voice join superseded or disposed');
				}
				if (!token) {
					throw new Error('Private voice room token unavailable');
				}
				const joinRoom = resolveRoomFromJwtOrScoped(token, scopedRoom, this.opts.channelId);
				if (url) {
					parsedWsUrl = parseWebSocketUrl(url);
				}

				const devices = this.getMediaDevices();
				const micEnabled = Boolean(opts.audio);
				const camEnabled = Boolean(opts.video);

				if (micEnabled && devices?.getUserMedia) {
					const stream = await devices.getUserMedia({ audio: true });
					const track = stream.getAudioTracks()[0] ?? null;
					if (this.disposed || myEpoch !== this.sessionEpoch) {
						stopTrack(track);
						stream.getTracks().forEach((t) => stopTrack(t));
						throw new Error('Private voice join cancelled');
					}
					this.localMicTrack = track;
				}
				if (camEnabled && devices?.getUserMedia) {
					const stream = await devices.getUserMedia({ video: true });
					const track = stream.getVideoTracks()[0] ?? null;
					if (this.disposed || myEpoch !== this.sessionEpoch) {
						stopTrack(track);
						stream.getTracks().forEach((t) => stopTrack(t));
						throw new Error('Private voice join cancelled');
					}
					this.localCamTrack = track;
				}

				if (parsedWsUrl && typeof WebSocket !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
					await this.connectSignaling(parsedWsUrl, token, joinRoom, myEpoch);
					if (this.disposed || myEpoch !== this.sessionEpoch) {
						throw new Error('Private voice join cancelled');
					}
				} else {
					this.snapshot.state = 'connected';
					this.rebuildSnapshot();
					this.notify();
				}

				return this.getSnapshot();
			} catch (err) {
				if (myEpoch === this.sessionEpoch) {
					this.closeTransport();
					this.releaseLocalTracks();
					this.remotePeers.clear();
					this.activeScopedRoom = null;
					this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
					this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
					this.notify();
				}
				throw err;
			}
		});
	}

	async leave(): Promise<VoiceSessionSnapshot> {
		this.sessionEpoch += 1;
		this.closeTransport();
		this.releaseLocalTracks();
		this.remotePeers.clear();
		this.activeScopedRoom = null;
		this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
		this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
		this.notify();
		return this.getSnapshot();
	}

	async setMicrophoneEnabled(enabled: boolean): Promise<VoiceSessionSnapshot> {
		return this.enqueueOp(async () => {
			if (this.disposed) throw new Error('Private voice controller has been disposed');
			if (enabled && this.snapshot.state !== 'connected') {
				throw new Error('Join private voice room before enabling microphone');
			}
			const myEpoch = this.sessionEpoch;
			if (enabled) {
				const devices = this.getMediaDevices();
				if (!this.localMicTrack && devices?.getUserMedia) {
					const stream = await devices.getUserMedia({ audio: true });
					const track = stream.getAudioTracks()[0] ?? null;
					if (this.disposed || myEpoch !== this.sessionEpoch || this.snapshot.state !== 'connected') {
						stopTrack(track);
						stream.getTracks().forEach((t) => stopTrack(t));
						throw new Error('Private voice session no longer active');
					}
					this.localMicTrack = track;
				} else if (this.localMicTrack) {
					this.localMicTrack.enabled = true;
				}
				await this.attachOrReplaceUplink('audio', this.localMicTrack);
			} else {
				await this.attachOrReplaceUplink('audio', null);
				this.localMicTrack = stopTrack(this.localMicTrack);
			}
			if (this.disposed || myEpoch !== this.sessionEpoch || (enabled && this.snapshot.state !== 'connected')) {
				this.localMicTrack = stopTrack(this.localMicTrack);
				if (enabled) {
					throw new Error('Private voice session no longer active');
				}
				return this.getSnapshot();
			}
			if (this.ws?.readyState === WebSocket.OPEN) {
				this.ws.send(JSON.stringify({ type: 'mute', is_mute: !enabled }));
			}
			this.snapshot.localMicEnabled = Boolean(enabled);
			this.rebuildSnapshot();
			this.notify();
			return this.getSnapshot();
		});
	}

	async setCameraEnabled(enabled: boolean): Promise<VoiceSessionSnapshot> {
		return this.enqueueOp(async () => {
			if (this.disposed) throw new Error('Private voice controller has been disposed');
			if (enabled && this.snapshot.state !== 'connected') {
				throw new Error('Join private voice room before enabling camera');
			}
			const myEpoch = this.sessionEpoch;
			if (enabled) {
				const devices = this.getMediaDevices();
				if (!this.localCamTrack && devices?.getUserMedia) {
					const stream = await devices.getUserMedia({ video: true });
					const track = stream.getVideoTracks()[0] ?? null;
					if (this.disposed || myEpoch !== this.sessionEpoch || this.snapshot.state !== 'connected') {
						stopTrack(track);
						stream.getTracks().forEach((t) => stopTrack(t));
						throw new Error('Private voice session no longer active');
					}
					this.localCamTrack = track;
				} else if (this.localCamTrack) {
					this.localCamTrack.enabled = true;
				}
				await this.attachOrReplaceUplink('camera', this.localCamTrack);
			} else {
				await this.attachOrReplaceUplink('camera', null);
				this.localCamTrack = stopTrack(this.localCamTrack);
			}
			if (this.disposed || myEpoch !== this.sessionEpoch || (enabled && this.snapshot.state !== 'connected')) {
				this.localCamTrack = stopTrack(this.localCamTrack);
				if (enabled) {
					throw new Error('Private voice session no longer active');
				}
				return this.getSnapshot();
			}
			if (this.ws?.readyState === WebSocket.OPEN) {
				this.ws.send(JSON.stringify({ type: 'camera', active: Boolean(enabled) }));
			}
			this.snapshot.localCameraEnabled = Boolean(enabled);
			this.rebuildSnapshot();
			this.notify();
			return this.getSnapshot();
		});
	}

	async setScreenShareEnabled(enabled: boolean): Promise<VoiceSessionSnapshot> {
		return this.enqueueOp(async () => {
			if (this.disposed) throw new Error('Private voice controller has been disposed');
			if (enabled && this.snapshot.state !== 'connected') {
				throw new Error('Join private voice room before sharing screen');
			}
			const myEpoch = this.sessionEpoch;
			if (enabled) {
				const devices = this.getMediaDevices();
				if (!this.localScreenTrack && devices?.getDisplayMedia) {
					const stream = await devices.getDisplayMedia({ video: true });
					const track = stream.getVideoTracks()[0] ?? null;
					if (this.disposed || myEpoch !== this.sessionEpoch || this.snapshot.state !== 'connected') {
						stopTrack(track);
						stream.getTracks().forEach((t) => stopTrack(t));
						throw new Error('Private voice session no longer active');
					}
					this.localScreenTrack = track;
					if (track && typeof track.addEventListener === 'function') {
						const onEnded = () => {
							if (!this.disposed && myEpoch === this.sessionEpoch && this.localScreenTrack === track) {
								void this.setScreenShareEnabled(false).catch(() => undefined);
							}
						};
						this.localScreenEndedHandler = onEnded;
						track.addEventListener('ended', onEnded, { once: true });
					}
				} else if (this.localScreenTrack) {
					this.localScreenTrack.enabled = true;
				}
				await this.attachOrReplaceUplink('screen', this.localScreenTrack);
			} else {
				this.clearLocalScreenEndedListener();
				await this.attachOrReplaceUplink('screen', null);
				this.localScreenTrack = stopTrack(this.localScreenTrack);
			}
			if (this.disposed || myEpoch !== this.sessionEpoch || (enabled && this.snapshot.state !== 'connected')) {
				this.clearLocalScreenEndedListener();
				this.localScreenTrack = stopTrack(this.localScreenTrack);
				if (enabled) {
					throw new Error('Private voice session no longer active');
				}
				return this.getSnapshot();
			}
			if (this.ws?.readyState === WebSocket.OPEN) {
				this.ws.send(JSON.stringify({ type: 'share_screen', active: Boolean(enabled) }));
			}
			this.snapshot.localScreenEnabled = Boolean(enabled);
			this.rebuildSnapshot();
			this.notify();
			return this.getSnapshot();
		});
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.sessionEpoch += 1;
		this.closeTransport();
		this.releaseLocalTracks();
		this.remotePeers.clear();
		this.activeScopedRoom = null;
		this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
		this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
		this.listeners.clear();
	}
}
