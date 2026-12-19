import { describe, expect, it, jest } from '@jest/globals';
import type { SfuPeer } from '../types';
import {
	SFU_VIEWPORT_IGNORED_ERRORS,
	SfuCameraViewportController,
	applyCameraSenderEncodingParams,
	collectRemoteCameraPeerIds,
	collectVisibleScrollTileIds,
	countRoomActiveCameras,
	hasRemotePeerInState,
	normalizeRequestedViewportPeers
} from './sfuCameraViewport';

const peer = (id: number, options: Partial<SfuPeer> = {}): [string, SfuPeer] => [
	String(id),
	{
		peer_id: id,
		user_id: `u-${id}`,
		role: 'speaker',
		camera_active: false,
		camera_requested: false,
		...options
	}
];

describe('sfuCameraViewport', () => {
	it('ignores viewport support errors non-fatally', () => {
		expect(SFU_VIEWPORT_IGNORED_ERRORS.has('viewport_not_supported')).toBe(true);
		expect(SFU_VIEWPORT_IGNORED_ERRORS.has('invalid_viewport')).toBe(true);
	});

	it('normalizes positive unique peer IDs preserving order', () => {
		expect(normalizeRequestedViewportPeers([undefined, '0', -3, 5, '5', 'abc', 2, '9', 2, 0xffffffff + 1])).toEqual([5, 2, 9]);
	});

	it('collects only remote camera tiles in display order without duplicates', () => {
		expect(
			collectRemoteCameraPeerIds([
				{ id: 'local-camera', peerId: undefined, isScreen: false },
				{ id: 'local-screen', peerId: undefined, isScreen: true },
				{ id: 'sfu-peer-4-screen', peerId: '4', isScreen: true },
				{ id: 'sfu-peer-2-camera', peerId: '2', isScreen: false },
				{ id: 'sfu-peer-2-camera-dup', peerId: '2', isScreen: false },
				{ id: 'sfu-peer-7-camera', peerId: '7', isScreen: false }
			])
		).toEqual(['2', '7']);
	});

	it('never emits set_viewport when mode is global or non-decoupled', () => {
		const controller = new SfuCameraViewportController();
		controller.setRequestedPeers(['2', '3']);
		const peersById = new Map([peer(2, { camera_active: true }), peer(3, { camera_requested: true })]);

		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6 });
		expect(controller.enabled).toBe(false);
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toBeUndefined();

		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'global' });
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toBeUndefined();

		controller.observeJoined({ media_pool_mode: 'triple', max_camera_slots: 6, camera_subscription_mode: 'viewport' });
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toBeUndefined();
	});

	it('waits until UI reports visible peers before exiting server auto mode, then sends [] when cameras are off', () => {
		const controller = new SfuCameraViewportController();
		const peersById = new Map([peer(2, { camera_active: false }), peer(3, { camera_active: true })]);

		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'viewport' });
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toBeUndefined();

		expect(controller.setRequestedPeers(['2'])).toBe(true);
		const msg = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(msg).toEqual({ type: 'set_viewport', camera_peers: [] });

		// Must not treat as sent until markSent succeeds.
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toEqual({
			type: 'set_viewport',
			camera_peers: []
		});

		controller.markSent(msg?.camera_peers ?? []);
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toBeUndefined();
		expect(controller.setRequestedPeers(['2'])).toBe(false);
	});

	it('filters self, unknown, camera-off peers, respects order, clamps to max_camera_slots, and reacts to peer updates', () => {
		const controller = new SfuCameraViewportController();
		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 2, camera_subscription_mode: 'viewport' });

		const peersById = new Map([
			peer(1, { camera_active: true }),
			peer(2, { camera_active: false }),
			peer(3, { camera_requested: true }),
			peer(4, { camera_active: true }),
			peer(5, { camera_active: true })
		]);

		controller.setRequestedPeers(['1', '2', '99', '4', '4', '3', '5']);
		// Should hold before room_snapshot admission.
		expect(controller.nextSyncMessage({ admitted: false, peersById, selfPeerId: '1' })).toBeUndefined();

		const first = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(first).toEqual({ type: 'set_viewport', camera_peers: [4, 3] });
		controller.markSent(first?.camera_peers ?? []);

		// Peer 2 turns camera on earlier in visible list -> [2, 4] clamped to 2 slots.
		peersById.set('2', peer(2, { camera_active: true })[1]);
		const second = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(second).toEqual({ type: 'set_viewport', camera_peers: [2, 4] });
		controller.markSent(second?.camera_peers ?? []);

		// Peer 2 leaves -> falls back to [4, 3].
		peersById.delete('2');
		const third = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(third).toEqual({ type: 'set_viewport', camera_peers: [4, 3] });
	});

	it('preserves requested peers across reconnect and re-emits after admission', () => {
		const controller = new SfuCameraViewportController();
		const peersById = new Map([peer(2, { camera_active: true })]);
		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'viewport' });
		controller.setRequestedPeers(['2']);

		const initial = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(initial).toEqual({ type: 'set_viewport', camera_peers: [2] });
		controller.markSent(initial?.camera_peers ?? []);

		controller.resetSession();
		expect(controller.enabled).toBe(false);
		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'viewport' });
		expect(controller.nextSyncMessage({ admitted: false, peersById, selfPeerId: '1' })).toBeUndefined();
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toEqual({
			type: 'set_viewport',
			camera_peers: [2]
		});
	});

	it('collectVisibleScrollTileIds filters horizontally intersecting tiles', () => {
		const fakeEl = (id: string, left: number, right: number) =>
			({
				dataset: { tileId: id },
				getBoundingClientRect: () => ({ left, right, width: Math.max(0, right - left) })
			}) as unknown as HTMLElement;
		const container = {
			getBoundingClientRect: () => ({ left: 100, right: 300, width: 200 }),
			querySelectorAll: () => [
				fakeEl('off-left', 0, 99),
				fakeEl('left-partial', 80, 140),
				fakeEl('middle', 150, 250),
				fakeEl('off-right', 300, 400)
			]
		} as unknown as HTMLElement;

		const visible = collectVisibleScrollTileIds(container);
		expect(visible).toBeDefined();
		expect(Array.from(visible ?? [])).toEqual(['left-partial', 'middle']);
	});

	it('applies L1T3 scalabilityMode to camera sender and falls back when rejected', async () => {
		const applied: RTCRtpSendParameters[] = [];
		let current: RTCRtpSendParameters = { encodings: [{}], transactionId: 'tx-1', codecs: [], headerExtensions: [], rtcp: {} };
		const acceptingSender = {
			getParameters: () => current,
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				current = params;
				applied.push(structuredClone(params));
			})
		} as unknown as RTCRtpSender;

		expect(
			await applyCameraSenderEncodingParams(acceptingSender, {
				active: true,
				maxBitrate: 300_000,
				maxFramerate: 20,
				scalabilityMode: 'L1T3'
			})
		).toBe('applied');
		expect(applied).toHaveLength(1);
		expect(applied[0].degradationPreference).toBe('maintain-framerate');
		expect(applied[0].encodings[0]).toMatchObject({
			active: true,
			maxBitrate: 300_000,
			maxFramerate: 20,
			scaleResolutionDownBy: 1,
			scalabilityMode: 'L1T3',
			priority: 'high',
			networkPriority: 'high'
		});

		const rejectingAttempts: RTCRtpSendParameters[] = [];
		let callCount = 0;
		const rejectingSender = {
			getParameters: () => ({ encodings: [{ scalabilityMode: 'stale' }], transactionId: 'tx-2', codecs: [], headerExtensions: [], rtcp: {} }),
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				callCount += 1;
				rejectingAttempts.push(structuredClone(params));
				if (callCount === 1) {
					throw new DOMException('Unsupported scalabilityMode', 'OperationError');
				}
			})
		} as unknown as RTCRtpSender;

		expect(
			await applyCameraSenderEncodingParams(rejectingSender, {
				active: false,
				maxBitrate: 500_000,
				maxFramerate: 24,
				scalabilityMode: 'L1T3'
			})
		).toBe('fallback');
		expect(rejectingAttempts).toHaveLength(2);
		expect((rejectingAttempts[0].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBe('L1T3');
		expect((rejectingAttempts[1].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBeUndefined();
		expect(rejectingAttempts[1].encodings[0]).toMatchObject({
			active: false,
			maxBitrate: 500_000,
			maxFramerate: 24,
			scaleResolutionDownBy: 1,
			priority: 'high',
			networkPriority: 'high'
		});

		expect(
			await applyCameraSenderEncodingParams(rejectingSender, {
				active: true,
				maxBitrate: 1_000_000,
				maxFramerate: 30,
				scalabilityMode: 'L1T3'
			})
		).toBe('fallback');
		expect(rejectingAttempts).toHaveLength(3);
		expect((rejectingAttempts[2].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBeUndefined();
	});

	it('caches silently ignored scalabilityMode per sender and skips retrying it', async () => {
		const attempts: RTCRtpSendParameters[] = [];
		const ignoringSender = {
			getParameters: () => ({ encodings: [{}], transactionId: 'tx-3', codecs: [], headerExtensions: [], rtcp: {} }),
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				attempts.push(structuredClone(params));
			})
		} as unknown as RTCRtpSender;

		expect(
			await applyCameraSenderEncodingParams(ignoringSender, {
				active: true,
				maxBitrate: 300_000,
				maxFramerate: 20,
				scalabilityMode: 'L1T3'
			})
		).toBe('ignored');
		expect(attempts).toHaveLength(1);
		expect((attempts[0].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBe('L1T3');

		expect(
			await applyCameraSenderEncodingParams(ignoringSender, {
				active: true,
				maxBitrate: 500_000,
				maxFramerate: 24,
				scalabilityMode: 'L1T3'
			})
		).toBe('fallback');
		expect(attempts).toHaveLength(2);
		expect((attempts[1].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBeUndefined();
	});

	it('emits empty viewport when hidden and restores previous peers when shown again', () => {
		const controller = new SfuCameraViewportController();
		const peersById = new Map([peer(2, { camera_active: true }), peer(3, { camera_active: true })]);
		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'viewport' });

		controller.setRequestedPeers(['2', '3']);
		const visibleMsg = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(visibleMsg).toEqual({ type: 'set_viewport', camera_peers: [2, 3] });
		controller.markSent(visibleMsg?.camera_peers ?? []);

		expect(controller.setRequestedPeers([])).toBe(true);
		const hiddenMsg = controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' });
		expect(hiddenMsg).toEqual({ type: 'set_viewport', camera_peers: [] });
		controller.markSent(hiddenMsg?.camera_peers ?? []);

		expect(controller.setRequestedPeers(['2', '3'])).toBe(true);
		expect(controller.nextSyncMessage({ admitted: true, peersById, selfPeerId: '1' })).toEqual({
			type: 'set_viewport',
			camera_peers: [2, 3]
		});
	});

	it('serializes concurrent applyCameraSenderEncodingParams per sender and coalesces queued updates to latest-wins', async () => {
		let current: RTCRtpSendParameters = { encodings: [{}], transactionId: 'tx-queue', codecs: [], headerExtensions: [], rtcp: {} };
		let inFlight = false;
		let concurrentViolation = false;
		let releaseFirst!: () => void;
		const firstStarted = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		let resolveFirstCall!: () => void;
		const firstPending = new Promise<void>((resolve) => {
			resolveFirstCall = resolve;
		});
		const applied: RTCRtpSendParameters[] = [];
		let callIndex = 0;

		const sender = {
			getParameters: () => current,
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				if (inFlight) {
					concurrentViolation = true;
				}
				inFlight = true;
				try {
					callIndex += 1;
					if (callIndex === 1) {
						releaseFirst();
						await firstPending;
					}
					current = params;
					applied.push(structuredClone(params));
				} finally {
					inFlight = false;
				}
			})
		} as unknown as RTCRtpSender;

		const p1 = applyCameraSenderEncodingParams(sender, {
			active: false,
			maxBitrate: 200_000,
			maxFramerate: 15,
			scalabilityMode: 'L1T3'
		});
		await firstStarted;

		const p2 = applyCameraSenderEncodingParams(sender, {
			active: false,
			maxBitrate: 300_000,
			maxFramerate: 20,
			scalabilityMode: 'L1T3'
		});
		const p3 = applyCameraSenderEncodingParams(sender, {
			active: true,
			maxBitrate: 1_000_000,
			maxFramerate: 30,
			scalabilityMode: 'L1T3'
		});

		expect(applied).toHaveLength(0);
		resolveFirstCall();
		await expect(Promise.all([p1, p2, p3])).resolves.toEqual(['applied', 'applied', 'applied']);
		expect(concurrentViolation).toBe(false);
		expect(applied).toHaveLength(2);
		expect(applied[0].encodings[0]).toMatchObject({ active: false, maxBitrate: 200_000, scalabilityMode: 'L1T3' });
		expect(applied[1].encodings[0]).toMatchObject({ active: true, maxBitrate: 1_000_000, maxFramerate: 30, scalabilityMode: 'L1T3' });
	});

	it('does not poison L1T3 support cache on transient setParameters failures', async () => {
		let current: RTCRtpSendParameters = { encodings: [{}], transactionId: 'tx-transient', codecs: [], headerExtensions: [], rtcp: {} };
		let failCount = 0;
		const applied: RTCRtpSendParameters[] = [];

		const sender = {
			getParameters: () => current,
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				if (failCount < 2) {
					failCount += 1;
					throw new DOMException('Transient negotiation error', 'InvalidStateError');
				}
				current = params;
				applied.push(structuredClone(params));
			})
		} as unknown as RTCRtpSender;

		await expect(
			applyCameraSenderEncodingParams(sender, {
				active: true,
				maxBitrate: 300_000,
				maxFramerate: 20,
				scalabilityMode: 'L1T3'
			})
		).rejects.toThrow('Transient negotiation error');

		expect(
			await applyCameraSenderEncodingParams(sender, {
				active: true,
				maxBitrate: 500_000,
				maxFramerate: 24,
				scalabilityMode: 'L1T3'
			})
		).toBe('applied');
		expect(applied).toHaveLength(1);
		expect(applied[0].encodings[0]).toMatchObject({ maxBitrate: 500_000, scalabilityMode: 'L1T3' });
	});

	it('skips L1T3 probing when sender track is null without poisoning future track attachment', async () => {
		let current: RTCRtpSendParameters = { encodings: [{}], transactionId: 'tx-trackless', codecs: [], headerExtensions: [], rtcp: {} };
		const applied: RTCRtpSendParameters[] = [];
		const sender = {
			track: null as MediaStreamTrack | null,
			getParameters: () => current,
			setParameters: jest.fn(async (params: RTCRtpSendParameters) => {
				current = params;
				applied.push(structuredClone(params));
			})
		};

		expect(
			await applyCameraSenderEncodingParams(sender as unknown as RTCRtpSender, {
				active: true,
				maxBitrate: 300_000,
				maxFramerate: 20,
				scalabilityMode: 'L1T3'
			})
		).toBe('fallback');
		expect((applied[0].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBeUndefined();

		sender.track = { kind: 'video', readyState: 'live' } as MediaStreamTrack;
		expect(
			await applyCameraSenderEncodingParams(sender as unknown as RTCRtpSender, {
				active: true,
				maxBitrate: 500_000,
				maxFramerate: 24,
				scalabilityMode: 'L1T3'
			})
		).toBe('applied');
		expect((applied[1].encodings[0] as { scalabilityMode?: string }).scalabilityMode).toBe('L1T3');
	});

	it('drops stale non-empty requested peers when snapshot peers change completely while keeping empty hidden viewport', () => {
		const controller = new SfuCameraViewportController();
		controller.observeJoined({ media_pool_mode: 'decoupled', max_camera_slots: 6, camera_subscription_mode: 'viewport' });

		// Preserves explicit empty viewport (hidden tab).
		controller.setRequestedPeers([]);
		expect(controller.dropStaleRequestedPeers(new Map([peer(2, { camera_active: true })]), '1')).toBe(false);
		expect(controller.nextSyncMessage({ admitted: true, peersById: new Map([peer(2, { camera_active: true })]), selfPeerId: '1' })).toEqual({
			type: 'set_viewport',
			camera_peers: []
		});

		// Preserves requested peers when at least one requested remote peer matches snapshot.
		controller.setRequestedPeers(['2', '3']);
		expect(controller.dropStaleRequestedPeers(new Map([peer(3, { camera_active: true }), peer(4, { camera_active: true })]), '1')).toBe(false);
		expect(
			controller.nextSyncMessage({
				admitted: true,
				peersById: new Map([peer(3, { camera_active: true }), peer(4, { camera_active: true })]),
				selfPeerId: '1'
			})
		).toEqual({
			type: 'set_viewport',
			camera_peers: [3]
		});

		// Clears stale non-empty requested peers when new snapshot has completely different remote peers.
		expect(controller.dropStaleRequestedPeers(new Map([peer(8, { camera_active: true })]), '1')).toBe(true);
		expect(
			controller.nextSyncMessage({ admitted: true, peersById: new Map([peer(8, { camera_active: true })]), selfPeerId: '1' })
		).toBeUndefined();
	});

	it('detects remote peers in state and counts room-wide active cameras in viewport mode', () => {
		const selfOnly = new Map([peer(1, { camera_active: true })]);
		expect(hasRemotePeerInState(selfOnly, '1')).toBe(false);

		const peersById = new Map([
			peer(1, { camera_active: true }),
			peer(2, { camera_active: true }),
			peer(3, { camera_requested: true }),
			peer(4, { camera_active: false, camera_requested: false })
		]);
		expect(hasRemotePeerInState(peersById, '1')).toBe(true);

		expect(
			countRoomActiveCameras({
				viewportEnabled: false,
				peersById,
				selfPeerId: '1',
				subscribedRemoteCameraCount: 1,
				localCameraEnabled: true
			})
		).toBe(2);

		expect(
			countRoomActiveCameras({
				viewportEnabled: true,
				peersById,
				selfPeerId: '1',
				subscribedRemoteCameraCount: 0,
				localCameraEnabled: true
			})
		).toBe(3);

		expect(
			countRoomActiveCameras({
				viewportEnabled: true,
				peersById: new Map(),
				selfPeerId: '1',
				subscribedRemoteCameraCount: 4,
				localCameraEnabled: false
			})
		).toBe(4);
	});
});
