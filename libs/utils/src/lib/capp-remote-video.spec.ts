import { describe, expect, it, jest } from '@jest/globals';
import { clearCappRemoteVideoState, getCappRemoteVideoState, publishCappRemoteVideoState, subscribeCappRemoteVideoState } from './capp-remote-video';

describe('capp-remote-video registry', () => {
	it('publishes updates, notifies subscribers cleanly, and clears only matching rooms', () => {
		clearCappRemoteVideoState();
		const received: Array<{ callActive: boolean; clanId?: string | null; roomId: string | null; count: number }> = [];
		const unsubBad = subscribeCappRemoteVideoState(() => {
			throw new Error('listener failure should be isolated');
		});
		const unsubGood = subscribeCappRemoteVideoState((state) => {
			received.push({ callActive: state.callActive, clanId: state.clanId ?? null, roomId: state.roomId, count: state.entries.length });
		});

		const mockTrack = { id: 'track-1', readyState: 'live' } as unknown as MediaStreamTrack;
		publishCappRemoteVideoState({
			callActive: true,
			clanId: 'clan-1',
			roomId: 'room-1',
			entries: [
				{
					peerKey: 'peer-1',
					displayName: 'Bob',
					source: 'camera',
					enabled: true,
					muted: false,
					track: mockTrack
				}
			]
		});

		expect(getCappRemoteVideoState().callActive).toBe(true);
		expect(getCappRemoteVideoState().clanId).toBe('clan-1');
		expect(getCappRemoteVideoState().entries).toHaveLength(1);
		expect(received).toEqual([{ callActive: true, clanId: 'clan-1', roomId: 'room-1', count: 1 }]);

		// Non-matching roomId must not clear room-1 state.
		clearCappRemoteVideoState('room-other');
		expect(getCappRemoteVideoState().roomId).toBe('room-1');

		// Matching roomId clears state and notifies subscriber.
		clearCappRemoteVideoState('room-1');
		expect(getCappRemoteVideoState()).toEqual({ callActive: false, clanId: null, roomId: null, entries: [] });
		expect(received).toEqual([
			{ callActive: true, clanId: 'clan-1', roomId: 'room-1', count: 1 },
			{ callActive: false, clanId: null, roomId: null, count: 0 }
		]);

		unsubGood();
		unsubBad();
		const spy = jest.fn();
		const unsubSpy = subscribeCappRemoteVideoState(spy);
		unsubSpy();
		publishCappRemoteVideoState({ callActive: false, roomId: null, entries: [] });
		expect(spy).not.toHaveBeenCalled();
	});
});
