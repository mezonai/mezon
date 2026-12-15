import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AUDIO_SLOT_RELEASE_DRAIN_MS, AudioSlotReleaseQueue, PushToTalkAckTracker } from './pttReleaseTail';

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
