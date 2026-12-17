import { describe, expect, it } from '@jest/globals';
import { resolveLastSeenEventTimestamp } from './lastSeenEvent';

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
