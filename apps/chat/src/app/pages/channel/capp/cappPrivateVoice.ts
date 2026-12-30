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

function resolveRoomFromJwtOrScoped(token: string, scopedRoom: string): string | number {
	const parts = token.split('.');
	if (parts.length !== 3) return scopedRoom;
	try {
		const b64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
		const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=');
		const claims = JSON.parse(atob(padded)) as { room?: unknown };
		if (typeof claims.room === 'number' && Number.isFinite(claims.room)) return claims.room;
		if (typeof claims.room === 'string' && claims.room) return claims.room;
	} catch {
		// Fall back to scoped room name for opaque/dev tokens.
	}
	return scopedRoom;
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

	private ws: WebSocket | null = null;
	private pc: RTCPeerConnection | null = null;
	private activeScopedRoom: string | null = null;
	private localMicTrack: MediaStreamTrack | null = null;
	private localCamTrack: MediaStreamTrack | null = null;
	private localScreenTrack: MediaStreamTrack | null = null;
	private readonly remotePeers = new Map<
		string,
		{
			displayName: string;
			micEnabled: boolean;
			cameraEnabled: boolean;
			screenEnabled: boolean;
			camTrack: MediaStreamTrack | null;
			screenTrack: MediaStreamTrack | null;
		}
	>();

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
		for (const listener of this.listeners) {
			listener();
		}
	}

	private getMediaDevices(): CappPrivateVoiceMediaDevices | null {
		if (this.opts.mediaDevices) return this.opts.mediaDevices;
		if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
			return navigator.mediaDevices;
		}
		return null;
	}

	private rebuildSnapshot(): void {
		const roomKey = this.snapshot.roomKey;
		if (this.snapshot.state === 'disconnected' || !roomKey) {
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

		for (const [peerKey, peer] of this.remotePeers.entries()) {
			const peerScopedId = deriveScopedVideoParticipantId(this.opts.appId, this.opts.channelId, peerKey);
			participants.push({
				participantScopedId: peerScopedId,
				displayName: peer.displayName || 'Participant',
				micEnabled: peer.micEnabled,
				cameraEnabled: peer.cameraEnabled,
				screenEnabled: peer.screenEnabled
			});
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
		if (this.ws) {
			try {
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
				this.pc.close();
			} catch {
				// Ignore close errors.
			}
			this.pc = null;
		}
	}

	private releaseLocalTracks(): void {
		this.localMicTrack = stopTrack(this.localMicTrack);
		this.localCamTrack = stopTrack(this.localCamTrack);
		this.localScreenTrack = stopTrack(this.localScreenTrack);
	}

	private connectSignaling(url: string, token: string, scopedRoom: string): void {
		if (!url || !token || typeof WebSocket === 'undefined' || typeof RTCPeerConnection === 'undefined') {
			return;
		}
		const wsUrl = new URL(url.startsWith('http://') ? `ws://${url.slice(7)}` : url.startsWith('https://') ? `wss://${url.slice(8)}` : url);
		wsUrl.searchParams.set('access_token', token);
		const pc = new RTCPeerConnection({ iceServers: [] });
		const ws = new WebSocket(wsUrl.toString());
		this.pc = pc;
		this.ws = ws;

		for (const track of [this.localMicTrack, this.localCamTrack, this.localScreenTrack]) {
			if (track) {
				pc.addTrack(track);
			}
		}

		pc.onicecandidate = (ev) => {
			if (this.ws === ws && ev.candidate && ws.readyState === WebSocket.OPEN) {
				ws.send(JSON.stringify({ type: 'ice_candidate', candidate: ev.candidate }));
			}
		};

		pc.ontrack = (ev) => {
			if (this.pc !== pc || ev.track.kind !== 'video') return;
			const peerKey = ev.streams[0]?.id || ev.track.id;
			const isScreen = ev.track.label.toLowerCase().includes('screen') || peerKey.startsWith('screen:');
			const prev = this.remotePeers.get(peerKey) ?? {
				displayName: 'Participant',
				micEnabled: true,
				cameraEnabled: false,
				screenEnabled: false,
				camTrack: null,
				screenTrack: null
			};
			if (isScreen) {
				prev.screenTrack = ev.track;
				prev.screenEnabled = true;
			} else {
				prev.camTrack = ev.track;
				prev.cameraEnabled = true;
			}
			this.remotePeers.set(peerKey, prev);
			this.rebuildSnapshot();
			this.notify();
		};

		ws.onopen = () => {
			if (this.ws !== ws || this.disposed) return;
			const joinRoom = resolveRoomFromJwtOrScoped(token, scopedRoom);
			ws.send(JSON.stringify({ type: 'join', room: joinRoom, token, role: 'speaker' }));
		};

		ws.onmessage = ({ data }) => {
			if (this.ws !== ws || this.disposed) return;
			let msg: Record<string, unknown>;
			try {
				msg = JSON.parse(String(data)) as Record<string, unknown>;
			} catch {
				return;
			}
			const msgType = typeof msg.type === 'string' ? msg.type : '';
			if (msgType === 'offer' && typeof msg.sdp === 'string') {
				void pc
					.setRemoteDescription({ type: 'offer', sdp: msg.sdp })
					.then(() => pc.createAnswer())
					.then((ans) => pc.setLocalDescription(ans).then(() => ans))
					.then((ans) => {
						if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
							ws.send(JSON.stringify({ type: 'answer', sdp: ans.sdp }));
						}
					})
					.catch(() => undefined);
			} else if (msgType === 'answer' && typeof msg.sdp === 'string') {
				void pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp }).catch(() => undefined);
			} else if (msgType === 'peer_left' && msg.peer_id != null) {
				this.remotePeers.delete(String(msg.peer_id));
				this.rebuildSnapshot();
				this.notify();
			}
		};
	}

	async join(opts: { roomKey: string; audio: boolean; video: boolean }): Promise<VoiceSessionSnapshot> {
		if (this.disposed) {
			throw new Error('Private voice controller has been disposed');
		}
		const roomKey = normalizeVoiceRoomKey(opts.roomKey);
		const scopedRoom = `capp:${this.opts.appId}:${roomKey}`;

		this.closeTransport();
		this.releaseLocalTracks();
		this.remotePeers.clear();
		this.activeScopedRoom = scopedRoom;

		const { token, url } = await this.opts.requestMeetToken(scopedRoom);
		if (!token) {
			throw new Error('Private voice room token unavailable');
		}

		const devices = this.getMediaDevices();
		let micEnabled = Boolean(opts.audio);
		let camEnabled = Boolean(opts.video);

		if (micEnabled && devices?.getUserMedia) {
			try {
				const stream = await devices.getUserMedia({ audio: true });
				this.localMicTrack = stream.getAudioTracks()[0] ?? null;
			} catch (err) {
				this.releaseLocalTracks();
				throw err;
			}
		}
		if (camEnabled && devices?.getUserMedia) {
			try {
				const stream = await devices.getUserMedia({ video: true });
				this.localCamTrack = stream.getVideoTracks()[0] ?? null;
			} catch (err) {
				this.releaseLocalTracks();
				throw err;
			}
		}

		this.snapshot = {
			state: 'connected',
			roomKey,
			localMicEnabled: micEnabled,
			localCameraEnabled: camEnabled,
			localScreenEnabled: false,
			participants: []
		};
		this.connectSignaling(url, token, scopedRoom);
		this.rebuildSnapshot();
		this.notify();
		return this.getSnapshot();
	}

	async leave(): Promise<VoiceSessionSnapshot> {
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
		if (enabled && this.snapshot.state !== 'connected') {
			throw new Error('Join private voice room before enabling microphone');
		}
		if (enabled) {
			const devices = this.getMediaDevices();
			if (!this.localMicTrack && devices?.getUserMedia) {
				const stream = await devices.getUserMedia({ audio: true });
				this.localMicTrack = stream.getAudioTracks()[0] ?? null;
				if (this.pc && this.localMicTrack) {
					this.pc.addTrack(this.localMicTrack);
				}
			} else if (this.localMicTrack) {
				this.localMicTrack.enabled = true;
			}
		} else {
			this.localMicTrack = stopTrack(this.localMicTrack);
		}
		this.snapshot.localMicEnabled = Boolean(enabled);
		this.rebuildSnapshot();
		this.notify();
		return this.getSnapshot();
	}

	async setCameraEnabled(enabled: boolean): Promise<VoiceSessionSnapshot> {
		if (enabled && this.snapshot.state !== 'connected') {
			throw new Error('Join private voice room before enabling camera');
		}
		if (enabled) {
			const devices = this.getMediaDevices();
			if (!this.localCamTrack && devices?.getUserMedia) {
				const stream = await devices.getUserMedia({ video: true });
				this.localCamTrack = stream.getVideoTracks()[0] ?? null;
				if (this.pc && this.localCamTrack) {
					this.pc.addTrack(this.localCamTrack);
				}
			} else if (this.localCamTrack) {
				this.localCamTrack.enabled = true;
			}
		} else {
			this.localCamTrack = stopTrack(this.localCamTrack);
		}
		this.snapshot.localCameraEnabled = Boolean(enabled);
		this.rebuildSnapshot();
		this.notify();
		return this.getSnapshot();
	}

	async setScreenShareEnabled(enabled: boolean): Promise<VoiceSessionSnapshot> {
		if (enabled && this.snapshot.state !== 'connected') {
			throw new Error('Join private voice room before sharing screen');
		}
		if (enabled) {
			const devices = this.getMediaDevices();
			if (!this.localScreenTrack && devices?.getDisplayMedia) {
				const stream = await devices.getDisplayMedia({ video: true });
				this.localScreenTrack = stream.getVideoTracks()[0] ?? null;
				if (this.pc && this.localScreenTrack) {
					this.pc.addTrack(this.localScreenTrack);
				}
			} else if (this.localScreenTrack) {
				this.localScreenTrack.enabled = true;
			}
		} else {
			this.localScreenTrack = stopTrack(this.localScreenTrack);
		}
		this.snapshot.localScreenEnabled = Boolean(enabled);
		this.rebuildSnapshot();
		this.notify();
		return this.getSnapshot();
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.closeTransport();
		this.releaseLocalTracks();
		this.remotePeers.clear();
		this.activeScopedRoom = null;
		this.snapshot = cloneVoiceSessionSnapshot(EMPTY_VOICE_SESSION_SNAPSHOT);
		this.remoteVideoState = { callActive: false, roomId: null, entries: [] };
		this.listeners.clear();
	}
}
