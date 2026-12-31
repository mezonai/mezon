export type CappRemoteVideoSource = 'camera' | 'screen';

export interface CappLiveRemoteVideoEntry {
	peerKey: string;
	displayName: string;
	source: CappRemoteVideoSource;
	enabled: boolean;
	muted: boolean;
	track: MediaStreamTrack | null;
	width?: number;
	height?: number;
}

export interface CappLiveRemoteVideoState {
	callActive: boolean;
	roomId: string | null;
	clanId?: string | null;
	entries: CappLiveRemoteVideoEntry[];
}

const EMPTY_STATE: CappLiveRemoteVideoState = {
	callActive: false,
	roomId: null,
	clanId: null,
	entries: []
};

let currentState: CappLiveRemoteVideoState = EMPTY_STATE;
const listeners = new Set<(state: CappLiveRemoteVideoState) => void>();

function notifyListeners(): void {
	for (const listener of Array.from(listeners)) {
		try {
			listener(currentState);
		} catch {
			// Ignore listener failures so voice cleanup and peer updates cannot crash callers.
		}
	}
}

export function getCappRemoteVideoState(): CappLiveRemoteVideoState {
	return currentState;
}

export function publishCappRemoteVideoState(next: CappLiveRemoteVideoState): void {
	currentState = {
		callActive: Boolean(next.callActive),
		roomId: next.roomId ?? null,
		clanId: next.clanId ?? null,
		entries: next.entries.map((entry) => ({ ...entry }))
	};
	notifyListeners();
}

export function clearCappRemoteVideoState(roomId?: string): void {
	if (roomId !== undefined && currentState.roomId !== roomId) {
		return;
	}
	if (!currentState.callActive && currentState.roomId === null && currentState.entries.length === 0) {
		return;
	}
	currentState = EMPTY_STATE;
	notifyListeners();
}

export function subscribeCappRemoteVideoState(listener: (state: CappLiveRemoteVideoState) => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
