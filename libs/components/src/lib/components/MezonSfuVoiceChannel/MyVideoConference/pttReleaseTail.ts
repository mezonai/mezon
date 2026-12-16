export const PTT_RELEASE_TAIL_MS = 500;
export const HOLD_TO_TALK_RELEASE_TAIL_MS = 500;
export const AUDIO_SLOT_RELEASE_DRAIN_MS = 400;

type PendingAudioSlotRelease = {
	timer: ReturnType<typeof setTimeout>;
	peerId?: string;
	onDrain: () => void;
};

type SnapshotPeerSlot = {
	peer_id?: number | string;
	media_slots?: {
		audio?: { slot?: number } | null;
	};
};

/**
 * Delays teardown of decoupled remote audio slots so buffered WebRTC playback finishes after PTT release.
 */
export class AudioSlotReleaseQueue {
	private readonly timers = new Map<number, PendingAudioSlotRelease>();
	private readonly audioSlotPeers = new Map<number, string>();

	observeAssigned(slot: number, peerId?: string): void {
		this.cancelSlot(slot);
		const peerReleasesToFlush: Array<() => void> = [];
		if (peerId) {
			for (const [pendingSlot, entry] of this.timers.entries()) {
				if (pendingSlot !== slot && entry.peerId === peerId) {
					clearTimeout(entry.timer);
					this.timers.delete(pendingSlot);
					this.audioSlotPeers.delete(pendingSlot);
					peerReleasesToFlush.push(entry.onDrain);
				}
			}
			this.audioSlotPeers.set(slot, peerId);
		} else {
			this.audioSlotPeers.delete(slot);
		}
		for (const onDrain of peerReleasesToFlush) {
			onDrain();
		}
	}

	observeSnapshotPeers(peers: ReadonlyArray<SnapshotPeerSlot>): void {
		this.clear();
		for (const peer of peers) {
			const slot = peer.media_slots?.audio?.slot;
			if (peer.peer_id != null && typeof slot === 'number') {
				this.audioSlotPeers.set(slot, String(peer.peer_id));
			}
		}
	}

	scheduleRelease(slot: number, onDrain: () => void, delayMs = AUDIO_SLOT_RELEASE_DRAIN_MS, peerId?: string): void {
		this.cancelSlot(slot);
		const ownerPeerId = peerId ?? this.audioSlotPeers.get(slot);
		if (delayMs <= 0) {
			this.audioSlotPeers.delete(slot);
			onDrain();
			return;
		}
		const timer = setTimeout(() => {
			this.timers.delete(slot);
			this.audioSlotPeers.delete(slot);
			onDrain();
		}, delayMs);
		this.timers.set(slot, { timer, peerId: ownerPeerId, onDrain });
	}

	cancelSlot(slot: number): boolean {
		const entry = this.timers.get(slot);
		if (!entry) return false;
		clearTimeout(entry.timer);
		this.timers.delete(slot);
		return true;
	}

	cancelPeer(peerId: string): boolean {
		let cancelled = false;
		for (const [slot, owner] of this.audioSlotPeers.entries()) {
			if (owner === peerId) {
				this.audioSlotPeers.delete(slot);
			}
		}
		for (const [slot, entry] of this.timers.entries()) {
			if (entry.peerId === peerId) {
				clearTimeout(entry.timer);
				this.timers.delete(slot);
				cancelled = true;
			}
		}
		return cancelled;
	}

	hasPending(slot: number): boolean {
		return this.timers.has(slot);
	}

	clear(): void {
		for (const entry of this.timers.values()) {
			clearTimeout(entry.timer);
		}
		this.timers.clear();
		this.audioSlotPeers.clear();
	}
}

export type PushToTalkChangedAction = { kind: 'ignore' } | { kind: 'apply'; allowAudio: boolean; cancelReleaseTimer: boolean; sendRelease: boolean };

/**
 * Matches server push_to_talk_changed acknowledgements against FIFO outbound push_to_talk toggles
 * so stale active:false acks do not abort newer release tails and unexpected active:true turns release cleanly.
 */
export class PushToTalkAckTracker {
	private pendingOps: boolean[] = [];

	recordSent(active: boolean): void {
		this.pendingOps.push(active);
	}

	reset(): void {
		this.pendingOps = [];
	}

	hasPendingRelease(): boolean {
		return this.pendingOps.includes(false);
	}

	observeError(): boolean {
		if (this.pendingOps.length > 0) {
			this.pendingOps.shift();
		}
		return this.pendingOps.length === 0;
	}

	observeChanged(serverActive: boolean, state: { requested: boolean; draining: boolean }): PushToTalkChangedAction {
		const wasExpectedAck = this.pendingOps[0] === serverActive;
		if (wasExpectedAck) {
			this.pendingOps.shift();
		}
		const hasNewerPending = this.pendingOps.length > 0;

		if (!serverActive) {
			if (hasNewerPending || (wasExpectedAck && (state.requested || state.draining))) {
				return { kind: 'ignore' };
			}
			return { kind: 'apply', allowAudio: false, cancelReleaseTimer: true, sendRelease: false };
		}

		if (state.requested || state.draining) {
			return { kind: 'apply', allowAudio: true, cancelReleaseTimer: false, sendRelease: false };
		}

		return {
			kind: 'apply',
			allowAudio: false,
			cancelReleaseTimer: false,
			sendRelease: !this.hasPendingRelease()
		};
	}
}
