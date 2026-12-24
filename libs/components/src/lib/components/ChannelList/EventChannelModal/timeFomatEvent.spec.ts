import { describe, expect, it } from '@jest/globals';
import { getDefaultCreateEventTimes, getQuickEventStartTimestamp, getQuickEventTimes } from './timeFomatEvent';

const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 24, hour, minute, second).getTime();

describe('quick event default time', () => {
	it.each([
		[at(10, 40), at(10, 45)],
		[at(10, 30, 1), at(10, 45)],
		[at(10, 44), at(10, 45)],
		[at(10, 44, 1), at(11, 0)],
		[at(10, 45), at(11, 0)],
		[at(10, 59, 59), at(11, 15)],
		[at(23, 50), new Date(2026, 11, 25, 0, 0).getTime()]
	])('starts on the next quarter hour at least a minute out (%#)', (created, start) => {
		expect(getQuickEventStartTimestamp(created)).toBe(start);
	});

	it('lasts one hour and splits into the date and time the event form reads', () => {
		const times = getQuickEventTimes(at(10, 40));
		expect(times.selectedDateStart + times.timeStart).toBe(at(10, 45));
		expect(times.selectedDateEnd + times.timeEnd).toBe(at(11, 45));
	});

	it('keeps the full event form on the next whole hour', () => {
		const times = getDefaultCreateEventTimes(at(10, 40));
		expect(times.selectedDateStart + times.timeStart).toBe(at(11, 0));
	});
});
