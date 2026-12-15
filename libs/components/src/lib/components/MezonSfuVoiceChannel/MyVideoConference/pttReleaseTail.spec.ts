import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { AUDIO_SLOT_RELEASE_DRAIN_MS, AudioSlotReleaseQueue } from './pttReleaseTail';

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
