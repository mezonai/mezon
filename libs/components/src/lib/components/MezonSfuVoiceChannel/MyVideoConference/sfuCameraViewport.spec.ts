import { describe, expect, it } from '@jest/globals';
import type { SfuPeer } from '../types';
import {
	SFU_VIEWPORT_IGNORED_ERRORS,
	SfuCameraViewportController,
	collectRemoteCameraPeerIds,
	collectVisibleScrollTileIds,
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
});
