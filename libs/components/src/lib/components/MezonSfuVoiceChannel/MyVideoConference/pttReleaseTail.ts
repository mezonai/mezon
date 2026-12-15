export const PTT_RELEASE_TAIL_MS = 500;
export const HOLD_TO_TALK_RELEASE_TAIL_MS = 500;
export const AUDIO_SLOT_RELEASE_DRAIN_MS = 400;

type PendingAudioSlotRelease = {
	timer: ReturnType<typeof setTimeout>;
	peerId?: string;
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
		if (peerId) {
			this.audioSlotPeers.set(slot, peerId);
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
		this.timers.set(slot, { timer, peerId: ownerPeerId });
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
