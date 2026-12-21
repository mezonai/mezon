import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AUDIO_SLOT_RELEASE_DRAIN_MS, AudioSlotReleaseQueue, PushToTalkAckTracker } from './pttReleaseTail';
import { SfuSlotAssignments } from './sfuSlotAssignments';

describe('AudioSlotReleaseQueue', () => {
	afterEach(() => {
		jest.useRealTimers();
	});

	it('delays releasing a decoupled audio slot by AUDIO_SLOT_RELEASE_DRAIN_MS', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrain = jest.fn();

		queue.observeAssigned(2, 'peer-1');
		queue.scheduleRelease(2, onDrain);

		expect(queue.hasPending(2)).toBe(true);
		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS - 1);
		expect(onDrain).not.toHaveBeenCalled();

		jest.advanceTimersByTime(1);
		expect(onDrain).toHaveBeenCalledTimes(1);
		expect(queue.hasPending(2)).toBe(false);
	});

	it('cancels pending audio release when the same slot is reassigned', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrain = jest.fn();

		queue.observeAssigned(1, 'peer-1');
		queue.scheduleRelease(1, onDrain);
		queue.observeAssigned(1, 'peer-2');

		expect(queue.hasPending(1)).toBe(false);
		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(onDrain).not.toHaveBeenCalled();
	});

	it('cancels pending audio release when the owning peer leaves', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrainA = jest.fn();
		const onDrainB = jest.fn();

		queue.observeSnapshotPeers([
			{ peer_id: 'peer-a', media_slots: { audio: { slot: 0 } } },
			{ peer_id: 'peer-b', media_slots: { audio: { slot: 1 } } }
		]);
		queue.scheduleRelease(0, onDrainA);
		queue.scheduleRelease(1, onDrainB);

		expect(queue.cancelPeer('peer-a')).toBe(true);
		expect(queue.hasPending(0)).toBe(false);
		expect(queue.hasPending(1)).toBe(true);

		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(onDrainA).not.toHaveBeenCalled();
		expect(onDrainB).toHaveBeenCalledTimes(1);
	});

	it('cancels all pending audio releases on snapshot refresh or clear', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrainA = jest.fn();
		const onDrainB = jest.fn();

		queue.observeAssigned(0, 'peer-a');
		queue.scheduleRelease(0, onDrainA);
		queue.observeSnapshotPeers([{ peer_id: 'peer-b', media_slots: { audio: { slot: 1 } } }]);
		expect(queue.hasPending(0)).toBe(false);

		queue.scheduleRelease(1, onDrainB);
		queue.clear();
		expect(queue.hasPending(1)).toBe(false);

		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(onDrainA).not.toHaveBeenCalled();
		expect(onDrainB).not.toHaveBeenCalled();
	});

	it('immediately flushes the same peer other pending slot when reassigned to another slot', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrainSlot2 = jest.fn();
		const onDrainSlot0 = jest.fn();

		queue.observeAssigned(2, 'peer-1');
		queue.scheduleRelease(2, onDrainSlot2);
		queue.observeAssigned(0, 'peer-2');
		queue.scheduleRelease(0, onDrainSlot0);

		queue.observeAssigned(0, 'peer-1');

		expect(onDrainSlot2).toHaveBeenCalledTimes(1);
		expect(queue.hasPending(2)).toBe(false);
		expect(queue.hasPending(0)).toBe(false);
		expect(onDrainSlot0).not.toHaveBeenCalled();

		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(onDrainSlot2).toHaveBeenCalledTimes(1);
		expect(onDrainSlot0).not.toHaveBeenCalled();
	});

	it('does not flush other peers pending slots early on assignment', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const onDrainPeer1 = jest.fn();

		queue.observeAssigned(2, 'peer-1');
		queue.scheduleRelease(2, onDrainPeer1);

		queue.observeAssigned(0, 'peer-2');

		expect(onDrainPeer1).not.toHaveBeenCalled();
		expect(queue.hasPending(2)).toBe(true);

		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(onDrainPeer1).toHaveBeenCalledTimes(1);
	});

	it('releases old audio slot before getMedia when a peer retalks on a lower slot within 400 ms', () => {
		jest.useFakeTimers();
		const queue = new AudioSlotReleaseQueue();
		const assignments = new SfuSlotAssignments();
		assignments.observeJoined({
			type: 'joined',
			media_pool_mode: 'decoupled',
			max_audio_slots: 3,
			max_camera_slots: 0,
			max_screen_slots: 0
		});

		const createAudioTransceiver = (mid: string, trackId: string) => {
			const track = { id: trackId, kind: 'audio', readyState: 'live' } as unknown as MediaStreamTrack;
			return {
				transceiver: {
					mid,
					currentDirection: 'recvonly',
					receiver: { track }
				} as unknown as RTCRtpTransceiver,
				track
			};
		};

		const slot0 = createAudioTransceiver('3', 'track-slot-0');
		const slot1 = createAudioTransceiver('4', 'track-slot-1');
		const slot2 = createAudioTransceiver('5', 'track-slot-2');
		const transceivers = [slot0.transceiver, slot1.transceiver, slot2.transceiver];

		// Pre-populate audio:0 in poolSlots before audio:2 so Map iteration visits slot 0 before slot 2.
		assignments.handle({
			type: 'slot_assigned',
			kind: 'audio',
			slot: 0,
			generation: 1,
			peer_id: 'other-peer',
			active: true
		});
		assignments.handle({
			type: 'slot_released',
			kind: 'audio',
			slot: 0,
			generation: 2
		});

		expect(
			assignments.handle({
				type: 'slot_assigned',
				kind: 'audio',
				slot: 2,
				generation: 1,
				peer_id: 'peer-1',
				active: true
			})
		).toBe(true);
		queue.observeAssigned(2, 'peer-1');
		expect(assignments.getMedia(transceivers).get('peer-1')?.audio).toBe(slot2.track);

		const releaseMsg = {
			type: 'slot_released',
			kind: 'audio' as const,
			slot: 2,
			generation: 2
		};
		queue.scheduleRelease(
			2,
			() => {
				assignments.handle(releaseMsg);
			},
			AUDIO_SLOT_RELEASE_DRAIN_MS,
			assignments.getPoolSlotPeerId('audio', 2)
		);

		jest.advanceTimersByTime(100);
		expect(
			assignments.handle({
				type: 'slot_assigned',
				kind: 'audio',
				slot: 0,
				generation: 3,
				peer_id: 'peer-1',
				active: true
			})
		).toBe(true);
		queue.observeAssigned(0, 'peer-1');

		expect(queue.hasPending(2)).toBe(false);
		expect(assignments.getMedia(transceivers).get('peer-1')?.audio).toBe(slot0.track);

		jest.advanceTimersByTime(AUDIO_SLOT_RELEASE_DRAIN_MS);
		expect(assignments.getMedia(transceivers).get('peer-1')?.audio).toBe(slot0.track);
	});
});

describe('PushToTalkAckTracker', () => {
	it('ignores stale active:false ack from an earlier release when a newer press is draining', () => {
		const tracker = new PushToTalkAckTracker();

		// Previous release sent active:false, then user quickly pressed active:true and released (draining).
		tracker.recordSent(false);
		tracker.recordSent(true);

		expect(tracker.observeChanged(false, { requested: false, draining: true })).toEqual({ kind: 'ignore' });
		expect(tracker.observeChanged(true, { requested: false, draining: true })).toEqual({
			kind: 'apply',
			allowAudio: true,
			cancelReleaseTimer: false,
			sendRelease: false
		});
	});

	it('ignores expected active:false ack if user already requested PTT again or is draining', () => {
		const tracker = new PushToTalkAckTracker();

		tracker.recordSent(false);
		expect(tracker.observeChanged(false, { requested: true, draining: false })).toEqual({ kind: 'ignore' });
	});

	it('applies unsolicited active:false from the server and cancels any release timer', () => {
		const tracker = new PushToTalkAckTracker();

		expect(tracker.observeChanged(false, { requested: false, draining: true })).toEqual({
			kind: 'apply',
			allowAudio: false,
			cancelReleaseTimer: true,
			sendRelease: false
		});
	});

	it('requests release when unexpected active:true arrives with nothing requested or draining', () => {
		const tracker = new PushToTalkAckTracker();

		tracker.recordSent(true);
		expect(tracker.observeChanged(true, { requested: false, draining: false })).toEqual({
			kind: 'apply',
			allowAudio: false,
			cancelReleaseTimer: false,
			sendRelease: true
		});
	});

	it('does not request duplicate release when active:true arrives while active:false is already in flight', () => {
		const tracker = new PushToTalkAckTracker();

		tracker.recordSent(true);
		tracker.recordSent(false);
		expect(tracker.observeChanged(true, { requested: false, draining: false })).toEqual({
			kind: 'apply',
			allowAudio: false,
			cancelReleaseTimer: false,
			sendRelease: false
		});
	});

	it('tracks errors and resets pending operations cleanly', () => {
		const tracker = new PushToTalkAckTracker();

		tracker.recordSent(false);
		tracker.recordSent(true);
		expect(tracker.observeError()).toBe(false);
		expect(tracker.observeError()).toBe(true);

		tracker.recordSent(true);
		tracker.reset();
		expect(tracker.hasPendingRelease()).toBe(false);
		expect(tracker.observeError()).toBe(true);
	});
});
