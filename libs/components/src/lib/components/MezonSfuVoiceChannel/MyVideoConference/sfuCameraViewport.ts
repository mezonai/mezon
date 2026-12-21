import type { SfuPeer, SfuSignalMessage } from '../types';

export const SFU_VIEWPORT_IGNORED_ERRORS = new Set(['viewport_not_supported', 'invalid_viewport']);
export const SFU_VIEWPORT_SCROLL_DEBOUNCE_MS = 180;

export type ViewportTileCandidate = {
	id: string;
	peerId?: string;
	isScreen: boolean;
};

const parsePositivePeerId = (value: string | number | undefined): number | undefined => {
	if (typeof value === 'number') {
		return Number.isSafeInteger(value) && value > 0 && value <= 0xffffffff ? value : undefined;
	}
	if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
		const parsed = Number(value);
		return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 0xffffffff ? parsed : undefined;
	}
	return undefined;
};

export const normalizeRequestedViewportPeers = (peerIds: Iterable<string | number | undefined>): number[] => {
	const unique: number[] = [];
	const seen = new Set<number>();
	for (const raw of peerIds) {
		const parsed = parsePositivePeerId(raw);
		if (parsed !== undefined && !seen.has(parsed)) {
			seen.add(parsed);
			unique.push(parsed);
		}
	}
	return unique;
};

export const sameViewportPeers = (a?: readonly number[], b?: readonly number[]): boolean => {
	if (a === b) return true;
	if (!a || !b || a.length !== b.length) return false;
	for (let i = 0; i < a.length; i += 1) {
		if (a[i] !== b[i]) return false;
	}
	return true;
};

export const hasRemotePeerInState = (peersById: ReadonlyMap<string, SfuPeer>, selfPeerId?: string): boolean => {
	const selfNumeric = parsePositivePeerId(selfPeerId);
	for (const [key, peer] of peersById) {
		const peerId = parsePositivePeerId(peer.peer_id ?? key);
		if (peerId !== undefined && peerId !== selfNumeric) return true;
	}
	return false;
};

export const countRoomActiveCameras = (params: {
	viewportEnabled: boolean;
	peersById: ReadonlyMap<string, SfuPeer>;
	selfPeerId?: string;
	subscribedRemoteCameraCount: number;
	localCameraEnabled: boolean;
}): number => {
	const localCount = params.localCameraEnabled ? 1 : 0;
	if (!params.viewportEnabled) {
		return params.subscribedRemoteCameraCount + localCount;
	}
	const selfNumeric = parsePositivePeerId(params.selfPeerId);
	let remoteCount = 0;
	for (const [key, peer] of params.peersById) {
		const peerId = parsePositivePeerId(peer.peer_id ?? key);
		if (peerId === undefined || peerId === selfNumeric) continue;
		if (peer.camera_active || peer.camera_requested) remoteCount += 1;
	}
	return Math.max(remoteCount, params.subscribedRemoteCameraCount) + localCount;
};

export const collectRemoteCameraPeerIds = (tiles: Iterable<ViewportTileCandidate>): string[] => {
	const ids: string[] = [];
	const seen = new Set<string>();
	for (const tile of tiles) {
		if (tile.isScreen || !tile.peerId || seen.has(tile.peerId)) continue;
		seen.add(tile.peerId);
		ids.push(tile.peerId);
	}
	return ids;
};

export const collectVisibleScrollTileIds = (container: HTMLElement | null): Set<string> | undefined => {
	if (!container) return undefined;
	const containerRect = container.getBoundingClientRect();
	if (containerRect.width <= 0) return undefined;
	const visibleIds = new Set<string>();
	for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-tile-id]'))) {
		const id = el.dataset.tileId;
		if (!id) continue;
		const rect = el.getBoundingClientRect();
		if (rect.width > 0 && rect.right > containerRect.left + 1 && rect.left < containerRect.right - 1) {
			visibleIds.add(id);
		}
	}
	return visibleIds;
};

export class SfuCameraViewportController {
	enabled = false;
	maxCameraSlots = 0;
	private requestedPeers?: number[];
	private sentPeers?: number[];

	observeJoined(message: Pick<SfuSignalMessage, 'media_pool_mode' | 'max_camera_slots' | 'camera_subscription_mode'>) {
		this.enabled = message.media_pool_mode === 'decoupled' && message.camera_subscription_mode === 'viewport';
		this.maxCameraSlots =
			typeof message.max_camera_slots === 'number' && Number.isInteger(message.max_camera_slots) && message.max_camera_slots > 0
				? message.max_camera_slots
				: 0;
		// Each new WS session begins in server auto mode until set_viewport is sent.
		this.sentPeers = undefined;
	}

	resetSession() {
		this.enabled = false;
		this.maxCameraSlots = 0;
		// Preserve requestedPeers across reconnects so current UI visibility restores after admission.
		this.sentPeers = undefined;
	}

	setRequestedPeers(peerIds: Iterable<string | number | undefined>): boolean {
		const next = normalizeRequestedViewportPeers(peerIds);
		if (sameViewportPeers(this.requestedPeers, next)) return false;
		this.requestedPeers = next;
		return true;
	}

	dropStaleRequestedPeers(peersById: ReadonlyMap<string, SfuPeer>, selfPeerId?: string): boolean {
		if (!this.requestedPeers?.length) return false;
		const selfNumeric = parsePositivePeerId(selfPeerId);
		for (const peerId of this.requestedPeers) {
			if (peerId !== selfNumeric && peersById.has(String(peerId))) return false;
		}
		if (!hasRemotePeerInState(peersById, selfPeerId)) return false;
		this.requestedPeers = undefined;
		return true;
	}

	effectivePeers(peersById: ReadonlyMap<string, SfuPeer>, selfPeerId?: string): number[] {
		if (!this.enabled || this.maxCameraSlots <= 0 || this.requestedPeers === undefined) return [];
		const selfNumeric = parsePositivePeerId(selfPeerId);
		const effective: number[] = [];
		for (const peerId of this.requestedPeers) {
			if (effective.length >= this.maxCameraSlots) break;
			if (peerId === selfNumeric) continue;
			const peer = peersById.get(String(peerId));
			if (!peer) continue;
			if (!peer.camera_active && !peer.camera_requested) continue;
			if (!effective.includes(peerId)) {
				effective.push(peerId);
			}
		}
		return effective;
	}

	nextSyncMessage(params: {
		admitted: boolean;
		peersById: ReadonlyMap<string, SfuPeer>;
		selfPeerId?: string;
	}): { type: 'set_viewport'; camera_peers: number[] } | undefined {
		if (!params.admitted || !this.enabled || this.requestedPeers === undefined) return undefined;
		const effective = this.effectivePeers(params.peersById, params.selfPeerId);
		if (sameViewportPeers(this.sentPeers, effective)) return undefined;
		return { type: 'set_viewport', camera_peers: effective };
	}

	markSent(peers: readonly number[]) {
		this.sentPeers = [...peers];
	}
}

export interface CameraSenderEncodingOptions {
	active: boolean;
	maxBitrate: number;
	maxFramerate: number;
	scalabilityMode?: string;
}

export type CameraSenderEncodingResult = 'applied' | 'fallback' | 'ignored';

type RtpEncodingWithScalability = RTCRtpEncodingParameters & { scalabilityMode?: string };

const unsupportedScalabilityModesBySender = new WeakMap<RTCRtpSender, Set<string>>();

const isScalabilityModeUnsupported = (sender: RTCRtpSender, mode: string) => unsupportedScalabilityModesBySender.get(sender)?.has(mode) ?? false;

const markScalabilityModeUnsupported = (sender: RTCRtpSender, mode: string) => {
	let modes = unsupportedScalabilityModesBySender.get(sender);
	if (!modes) {
		modes = new Set();
		unsupportedScalabilityModesBySender.set(sender, modes);
	}
	modes.add(mode);
};

const assignCameraEncodingFields = (encoding: RtpEncodingWithScalability, options: CameraSenderEncodingOptions, includeScalability: boolean) => {
	if (includeScalability && options.scalabilityMode) {
		encoding.scalabilityMode = options.scalabilityMode;
	} else {
		delete encoding.scalabilityMode;
	}
	encoding.active = options.active;
	encoding.maxBitrate = options.maxBitrate;
	encoding.maxFramerate = options.maxFramerate;
	encoding.scaleResolutionDownBy = 1;
	encoding.priority = 'high';
	encoding.networkPriority = 'high';
};

type SenderEncodingRequest = {
	options: CameraSenderEncodingOptions;
	resolve: (value: CameraSenderEncodingResult) => void;
	reject: (error: unknown) => void;
};

type SenderEncodingQueueState = {
	running: boolean;
	pending: SenderEncodingRequest[];
};

const senderEncodingQueues = new WeakMap<RTCRtpSender, SenderEncodingQueueState>();

const applyCameraSenderEncodingOnce = async (sender: RTCRtpSender, options: CameraSenderEncodingOptions): Promise<CameraSenderEncodingResult> => {
	const requestedMode = options.scalabilityMode;
	const trackless = sender.track === null;
	const params = sender.getParameters();
	if (!params.encodings?.length) {
		params.encodings = [{}];
	}
	params.degradationPreference = 'maintain-framerate';
	if (requestedMode && (trackless || isScalabilityModeUnsupported(sender, requestedMode))) {
		assignCameraEncodingFields(params.encodings[0] as RtpEncodingWithScalability, options, false);
		await sender.setParameters(params);
		return 'fallback';
	}
	assignCameraEncodingFields(params.encodings[0] as RtpEncodingWithScalability, options, Boolean(requestedMode));
	try {
		await sender.setParameters(params);
		if (requestedMode) {
			const appliedMode = (sender.getParameters().encodings?.[0] as RtpEncodingWithScalability | undefined)?.scalabilityMode;
			if (appliedMode !== requestedMode) {
				markScalabilityModeUnsupported(sender, requestedMode);
				return 'ignored';
			}
		}
		return 'applied';
	} catch (error) {
		if (!requestedMode) {
			throw error;
		}
		const retryParams = sender.getParameters();
		if (!retryParams.encodings?.length) {
			retryParams.encodings = [{}];
		}
		retryParams.degradationPreference = 'maintain-framerate';
		assignCameraEncodingFields(retryParams.encodings[0] as RtpEncodingWithScalability, options, false);
		await sender.setParameters(retryParams);
		markScalabilityModeUnsupported(sender, requestedMode);
		return 'fallback';
	}
};

const drainSenderEncodingQueue = async (sender: RTCRtpSender, state: SenderEncodingQueueState) => {
	state.running = true;
	try {
		while (state.pending.length > 0) {
			const batch = state.pending.splice(0, state.pending.length);
			const latest = batch[batch.length - 1];
			try {
				const result = await applyCameraSenderEncodingOnce(sender, latest.options);
				for (const request of batch) request.resolve(result);
			} catch (error) {
				for (const request of batch) request.reject(error);
			}
		}
	} finally {
		state.running = false;
	}
};

export const applyCameraSenderEncodingParams = (sender: RTCRtpSender, options: CameraSenderEncodingOptions): Promise<CameraSenderEncodingResult> =>
	new Promise((resolve, reject) => {
		let state = senderEncodingQueues.get(sender);
		if (!state) {
			state = { running: false, pending: [] };
			senderEncodingQueues.set(sender, state);
		}
		state.pending.push({ options, resolve, reject });
		if (!state.running) {
			void drainSenderEncodingQueue(sender, state);
		}
	});
