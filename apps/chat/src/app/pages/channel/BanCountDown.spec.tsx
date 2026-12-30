/** @jest-environment jsdom */
import { act, render } from '@testing-library/react';
import { BanCountDown } from './BanCountDown';

const mockDispatch = jest.fn();
const mockRemoveBannedUser = jest.fn((payload: { clanId: string; channelId: string; userIds: string[] }) => ({
	type: 'usersClan/removeBannedUser',
	payload
}));

jest.mock('react-redux', () => ({
	useDispatch: () => mockDispatch
}));

jest.mock('@mezon/store', () => ({
	usersClanActions: {
		removeBannedUser: (payload: { clanId: string; channelId: string; userIds: string[] }) => mockRemoveBannedUser(payload)
	}
}));

jest.mock('@mezon/ui', () => ({
	MezonIcon: () => null,
	MzIcons32: { mzClock: 'mzClock' }
}));

jest.mock('@mezon/utils', () => ({
	FOR_1_HOUR_SEC: 60 * 60,
	FOR_24_HOURS_SEC: 24 * 60 * 60,
	ONE_MILISECONDS: 1000,
	ONE_MINUTE_MS: 60_000,
	generateE2eId: (id: string) => id.replace(/\./g, '-')
}));

jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: { count?: number }) => {
			if (key === 'timeFormat.timeAgo.minutes') return `${opts?.count}m`;
			if (key === 'timeFormat.timeAgo.hours') return `${opts?.count}h`;
			if (key === 'timeFormat.timeAgo.days') return `${opts?.count}d`;
			if (key === 'timeout') return 'Banned';
			if (key === 'timeoutDesc') return 'You can not chat, reply, react, forward while you are banned.';
			return key;
		}
	})
}));

describe('BanCountDown', () => {
	const BASE_NOW = 1_700_000_000_000;

	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(BASE_NOW);
		mockDispatch.mockClear();
		mockRemoveBannedUser.mockClear();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('keeps a 15-minute ban visible until the full 15 minutes pass and then removes the ban without reload', () => {
		const expiryMs = BASE_NOW + 15 * 60 * 1000;
		const { container } = render(<BanCountDown banTime={expiryMs} clanId="clan-1" channelId="ch-1" userId="user-1" />);

		const timeEl = () => container.querySelector('[data-e2e="mention-banned-time"]');
		expect(container.textContent).toContain('Banned');
		expect(timeEl()?.textContent).toBe('15m');

		// Still banned after 2 seconds (regression test for the ~0.9s premature removal bug)
		act(() => {
			jest.advanceTimersByTime(2_000);
		});
		expect(mockRemoveBannedUser).not.toHaveBeenCalled();
		expect(timeEl()?.textContent).toBe('15m');

		// Advance to 60 seconds left (14 minutes elapsed)
		act(() => {
			jest.advanceTimersByTime(14 * 60 * 1000 - 2_000);
		});
		expect(mockRemoveBannedUser).not.toHaveBeenCalled();
		expect(timeEl()?.textContent).toBe('60s');

		// Advance 59 seconds -> 1s left
		act(() => {
			jest.advanceTimersByTime(59_000);
		});
		expect(mockRemoveBannedUser).not.toHaveBeenCalled();
		expect(timeEl()?.textContent).toBe('1s');

		// Final second elapses -> automatically lifts ban in Redux store
		act(() => {
			jest.advanceTimersByTime(1_000);
		});
		expect(mockRemoveBannedUser).toHaveBeenCalledTimes(1);
		expect(mockRemoveBannedUser).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'ch-1',
			userIds: ['user-1']
		});
		expect(mockDispatch).toHaveBeenCalledTimes(1);
	});

	it('keeps a ban without an end indefinitely with no countdown text', () => {
		const { container } = render(<BanCountDown banTime={Infinity} clanId="clan-1" channelId="ch-perm" userId="user-1" />);
		const timeEl = container.querySelector('[data-e2e="mention-banned-time"]');

		expect(container.textContent).toContain('Banned');
		expect(timeEl?.textContent).toBe('');

		act(() => {
			jest.advanceTimersByTime(24 * 60 * 60 * 1000);
		});
		expect(mockRemoveBannedUser).not.toHaveBeenCalled();
		expect(timeEl?.textContent).toBe('');
	});

	it('formats exact 1-hour and multi-day bans and resets timers cleanly when switching channels', () => {
		const oneHourExpiry = BASE_NOW + 60 * 60 * 1000;
		const { container, rerender } = render(<BanCountDown banTime={oneHourExpiry} clanId="clan-1" channelId="ch-1h" userId="user-1" />);
		const timeEl = () => container.querySelector('[data-e2e="mention-banned-time"]');

		expect(timeEl()?.textContent).toBe('1h');

		// Switch to a channel with 10 seconds left
		rerender(<BanCountDown banTime={BASE_NOW + 10_000} clanId="clan-1" channelId="ch-10s" userId="user-1" />);
		expect(timeEl()?.textContent).toBe('10s');

		// Switch to a permanently banned channel before those 10s expire -> previous timer must be cancelled
		rerender(<BanCountDown banTime={Infinity} clanId="clan-1" channelId="ch-perm" userId="user-1" />);
		expect(timeEl()?.textContent).toBe('');

		act(() => {
			jest.advanceTimersByTime(30_000);
		});
		expect(mockRemoveBannedUser).not.toHaveBeenCalled();
	});

	it('immediately clears an already-expired timed ban on mount without rendering the notice', () => {
		const { container } = render(<BanCountDown banTime={BASE_NOW - 500} clanId="clan-1" channelId="ch-expired" userId="user-1" />);

		expect(container.firstChild).toBeNull();
		expect(mockRemoveBannedUser).toHaveBeenCalledTimes(1);
		expect(mockRemoveBannedUser).toHaveBeenCalledWith({
			clanId: 'clan-1',
			channelId: 'ch-expired',
			userIds: ['user-1']
		});
	});
});
