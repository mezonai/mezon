import { describe, expect, it } from '@jest/globals';
import { isMatchingDmRewindEcho, resolveLastSeenEventTimestamp } from './lastSeenEvent';

describe('resolveLastSeenEventTimestamp', () => {
	it('returns positive timestamp_seconds as-is', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '123', timestamp_seconds: 1700000000 })).toBe(1700000000);
	});

	it('preserves timestamp_seconds 0 when message_id is 0 or empty', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '0', timestamp_seconds: 0 })).toBe(0);
		expect(resolveLastSeenEventTimestamp({ message_id: '', timestamp_seconds: 0 })).toBe(0);
	});

	it('returns undefined when timestamp_seconds is 0 for a non-zero message_id', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '999', timestamp_seconds: 0 })).toBeUndefined();
	});

	it('returns undefined when timestamp_seconds is omitted', () => {
		expect(resolveLastSeenEventTimestamp({ message_id: '0' })).toBeUndefined();
		expect(resolveLastSeenEventTimestamp({})).toBeUndefined();
	});
});

describe('isMatchingDmRewindEcho', () => {
	const baseRewoundState = {
		channelmeta: {
			dmEntities: {
				entities: {
					'dm-1': {
						count_mess_unread: 2,
						lastSeenMessageId: '100',
						lastSeenTimestamp: 100,
						lastSentTimestamp: 200
					}
				}
			}
		},
		direct: {
			entities: {
				'dm-1': {
					count_mess_unread: 2,
					last_seen_message: { id: '100', timestamp_seconds: 100 },
					last_sent_message: { id: '200', timestamp_seconds: 200 }
				}
			}
		}
	};

	it('matches rewind socket echo with exact timestamp_seconds', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 100 })).toBe(true);
	});

	it('matches rewind socket echo when server omits timestamp_seconds (serialized as 0)', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100' })).toBe(true);
	});

	it('matches first-message rewind echo (message_id 0 with timestamp 0 or clamped seen timestamp)', () => {
		const firstMsgState = {
			channelmeta: {
				dmEntities: {
					entities: {
						'dm-1': {
							count_mess_unread: 1,
							lastSeenMessageId: '0',
							lastSeenTimestamp: 199,
							lastSentTimestamp: 200
						}
					}
				}
			}
		};
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '0', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '', timestamp_seconds: 0 })).toBe(true);
		expect(isMatchingDmRewindEcho(firstMsgState, { channel_id: 'dm-1', message_id: '0', timestamp_seconds: 199 })).toBe(true);
	});

	it('does not match catch-up read on a newer message or newer timestamp', () => {
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 199 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 0 })).toBe(false);
		expect(isMatchingDmRewindEcho(baseRewoundState, { channel_id: 'dm-1', message_id: '100', timestamp_seconds: 150 })).toBe(false);
	});

	it('does not match when DM is not currently marked unread', () => {
		const readState = {
			channelmeta: {
				dmEntities: {
					entities: {
						'dm-1': {
							count_mess_unread: 0,
							lastSeenMessageId: '200',
							lastSeenTimestamp: 200,
							lastSentTimestamp: 200
						}
					}
				}
			}
		};
		expect(isMatchingDmRewindEcho(readState, { channel_id: 'dm-1', message_id: '200', timestamp_seconds: 200 })).toBe(false);
	});
});
