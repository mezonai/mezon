import type { PersonalReminder } from '@mezon/store';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { usePersonalReminderAlerts } from './usePersonalReminderAlerts';

const mockDispatch = jest.fn();
const mockShowBrowserNotification = jest.fn(async () => true);

let mockUserId = 'user-1';
let mockStoreReminders: PersonalReminder[] = [];
let mockStorageReminders: PersonalReminder[] | null = null;
let mockSimulateStorageWriteFailure = false;
let mockUseActualSliceOnLoad = false;

jest.mock(
	'@mezon/store',
	() => {
		const actualSlice = jest.requireActual('../../../../../store/src/lib/personalReminders/personalReminders.slice');
		return {
			REMINDER_ALERT_GRACE_WINDOW_SECS: actualSlice.REMINDER_ALERT_GRACE_WINDOW_SECS,
			computeNextReminderOccurrenceSeconds: actualSlice.computeNextReminderOccurrenceSeconds,
			getPersonalRemindersStorageKey: actualSlice.getPersonalRemindersStorageKey,
			getReminderSeriesStartSeconds: actualSlice.getReminderSeriesStartSeconds,
			personalRemindersActions: {
				loadPersonalReminders: jest.fn((payload: { userId: string; nowSeconds?: number; force?: boolean }) => {
					if (mockUseActualSliceOnLoad) {
						const actualResult = actualSlice.personalRemindersReducer(
							{ byUserId: { [payload.userId]: mockStoreReminders } },
							actualSlice.personalRemindersActions.loadPersonalReminders(payload)
						);
						mockStoreReminders = actualResult.byUserId[payload.userId] ?? [];
					}
					return { type: 'personalReminders/loadPersonalReminders', payload };
				}),
				markPersonalRemindersAlerted: jest.fn((payload: { userId: string; reminderIds: number[]; alertedAtSeconds?: number }) => {
					const actualResult = actualSlice.personalRemindersReducer(
						{ byUserId: { [payload.userId]: mockStoreReminders } },
						actualSlice.personalRemindersActions.markPersonalRemindersAlerted(payload)
					);
					mockStoreReminders = actualResult.byUserId[payload.userId] ?? [];
					if (mockStorageReminders !== null && !mockSimulateStorageWriteFailure) {
						mockStorageReminders = mockStoreReminders;
					}
					return { type: 'personalReminders/markPersonalRemindersAlerted', payload };
				})
			},
			readPersonalRemindersFromStorageOrNull: () => mockStorageReminders,
			selectAllAccount: () => (mockUserId ? { user: { id: mockUserId } } : undefined),
			selectPersonalRemindersByUserId: () => mockStoreReminders,
			toastActions: {
				addToast: (payload: unknown) => ({ type: 'toasts/addToast', payload })
			},
			useAppDispatch: () => mockDispatch,
			useAppSelector: (selector: (state: unknown) => unknown) => selector({})
		};
	},
	{ virtual: true }
);

jest.mock('@mezon/utils', () => jest.requireActual('../../../../../utils/src/lib/utils/calendarIntent'), { virtual: true });

jest.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, opts?: Record<string, string>) => (opts?.title ? `${key}:${opts.title}` : key)
	})
}));

jest.mock('../utils/showBrowserNotification', () => ({
	showBrowserNotification: (...args: unknown[]) => mockShowBrowserNotification(...args)
}));

function renderHook() {
	function Harness() {
		usePersonalReminderAlerts();
		return null;
	}
	let renderer!: ReturnType<typeof create>;
	act(() => {
		renderer = create(React.createElement(Harness));
	});
	return {
		rerender: () => {
			act(() => {
				renderer.update(React.createElement(Harness));
			});
		},
		unmount: () => {
			act(() => {
				renderer.unmount();
			});
		}
	};
}

describe('usePersonalReminderAlerts', () => {
	let windowListeners: Map<string, Set<(event: unknown) => void>>;
	let documentListeners: Map<string, Set<(event: unknown) => void>>;
	let prevWindowDescriptor: PropertyDescriptor | undefined;
	let prevDocumentDescriptor: PropertyDescriptor | undefined;

	beforeEach(() => {
		jest.clearAllMocks();
		jest.useFakeTimers();
		jest.setSystemTime(new Date(2026, 11, 21, 10, 0, 0, 0));

		mockUserId = 'user-1';
		mockStoreReminders = [];
		mockStorageReminders = null;
		mockSimulateStorageWriteFailure = false;
		mockUseActualSliceOnLoad = false;

		windowListeners = new Map();
		documentListeners = new Map();
		prevWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
		prevDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');

		Object.defineProperty(globalThis, 'window', {
			value: {
				addEventListener: (type: string, fn: (event: unknown) => void) => {
					const set = windowListeners.get(type) ?? new Set();
					set.add(fn);
					windowListeners.set(type, set);
				},
				removeEventListener: (type: string, fn: (event: unknown) => void) => {
					windowListeners.get(type)?.delete(fn);
				}
			},
			configurable: true,
			writable: true
		});

		Object.defineProperty(globalThis, 'document', {
			value: {
				visibilityState: 'visible',
				addEventListener: (type: string, fn: (event: unknown) => void) => {
					const set = documentListeners.get(type) ?? new Set();
					set.add(fn);
					documentListeners.set(type, set);
				},
				removeEventListener: (type: string, fn: (event: unknown) => void) => {
					documentListeners.get(type)?.delete(fn);
				}
			},
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		jest.useRealTimers();
		if (prevWindowDescriptor) {
			Object.defineProperty(globalThis, 'window', prevWindowDescriptor);
		} else {
			delete (globalThis as Record<string, unknown>).window;
		}
		if (prevDocumentDescriptor) {
			Object.defineProperty(globalThis, 'document', prevDocumentDescriptor);
		} else {
			delete (globalThis as Record<string, unknown>).document;
		}
	});

	it('schedules a timer and fires toast + browser notification + marks alerted when startTimeSeconds is reached', () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const reminder: PersonalReminder = {
			id: 1,
			userId: 'user-1',
			title: 'Sprint review',
			note: 'Check backlog',
			startTimeSeconds: nowSec + 10,
			createdAtSeconds: nowSec - 60
		};
		mockStoreReminders = [reminder];
		mockStorageReminders = [reminder];

		const { unmount } = renderHook();

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'personalReminders/loadPersonalReminders',
			payload: { userId: 'user-1' }
		});
		expect(mockShowBrowserNotification).not.toHaveBeenCalled();

		// Advance just before due time
		act(() => {
			jest.advanceTimersByTime(9000);
		});
		expect(mockShowBrowserNotification).not.toHaveBeenCalled();

		// Reach exact due time
		act(() => {
			jest.advanceTimersByTime(1000);
		});

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'personalReminders/markPersonalRemindersAlerted',
			payload: {
				userId: 'user-1',
				reminderIds: [1],
				alertedAtSeconds: nowSec + 10
			}
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'toasts/addToast',
			payload: {
				id: 'personal-reminder-user-1-1',
				message: 'calendarEvent.reminderAlertToast:Sprint review',
				type: 'info',
				autoClose: 10000
			}
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledWith('calendarEvent.reminderTitle', {
			body: 'Sprint review — Check backlog',
			tag: 'personal-reminder-user-1-1'
		});

		unmount();
	});

	it('does not double-fire when another tab already marked alertedAtSeconds in localStorage', () => {
		const nowSec = Math.floor(Date.now() / 1000);
		mockStoreReminders = [
			{
				id: 2,
				userId: 'user-1',
				title: 'Sync call',
				note: '',
				startTimeSeconds: nowSec + 5,
				createdAtSeconds: nowSec - 30
			}
		];
		// Storage already reflects alertedAtSeconds set by another tab
		mockStorageReminders = [
			{
				...mockStoreReminders[0],
				alertedAtSeconds: nowSec + 5
			}
		];

		const { unmount } = renderHook();

		act(() => {
			jest.advanceTimersByTime(6000);
		});

		expect(mockShowBrowserNotification).not.toHaveBeenCalled();
		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'toasts/addToast' }));
		expect(mockDispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'personalReminders/markPersonalRemindersAlerted' }));

		unmount();
	});

	it('catches up recent overdue reminders within grace window and silently marks stale reminders > 24h past', () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const recentOverdue: PersonalReminder = {
			id: 10,
			userId: 'user-1',
			title: 'Recent due',
			note: 'Recent due',
			startTimeSeconds: nowSec - 300,
			createdAtSeconds: nowSec - 600
		};
		const staleOverdue: PersonalReminder = {
			id: 11,
			userId: 'user-1',
			title: 'Very old',
			note: '',
			startTimeSeconds: nowSec - 25 * 3600,
			createdAtSeconds: nowSec - 26 * 3600
		};
		mockStoreReminders = [staleOverdue, recentOverdue];
		mockStorageReminders = [staleOverdue, recentOverdue];

		const { unmount } = renderHook();

		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'personalReminders/markPersonalRemindersAlerted',
			payload: {
				userId: 'user-1',
				reminderIds: [11, 10],
				alertedAtSeconds: nowSec
			}
		});
		expect(mockDispatch).toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'toasts/addToast',
				payload: expect.objectContaining({ id: 'personal-reminder-user-1-10' })
			})
		);
		expect(mockDispatch).not.toHaveBeenCalledWith(
			expect.objectContaining({
				type: 'toasts/addToast',
				payload: expect.objectContaining({ id: 'personal-reminder-user-1-11' })
			})
		);
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);
		expect(mockShowBrowserNotification).toHaveBeenCalledWith('calendarEvent.reminderTitle', {
			body: 'Recent due',
			tag: 'personal-reminder-user-1-10'
		});

		unmount();
	});

	it('reloads reminders with force: true on storage event for user key and cleans up timers on unmount', () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const upcoming: PersonalReminder = {
			id: 3,
			userId: 'user-1',
			title: 'Demo',
			note: '',
			startTimeSeconds: nowSec + 30,
			createdAtSeconds: nowSec - 10
		};
		mockStoreReminders = [upcoming];
		mockStorageReminders = [upcoming];

		const { unmount } = renderHook();

		const storageCallbacks = Array.from(windowListeners.get('storage') ?? []);
		expect(storageCallbacks).toHaveLength(1);

		// Unrelated key is ignored
		act(() => {
			storageCallbacks[0]({ key: 'unrelated' });
		});
		expect(mockDispatch).not.toHaveBeenCalledWith({
			type: 'personalReminders/loadPersonalReminders',
			payload: { userId: 'user-1', force: true }
		});

		// Matching user key triggers force reload
		act(() => {
			storageCallbacks[0]({ key: 'mezon:personal_reminders:v1:user-1' });
		});
		expect(mockDispatch).toHaveBeenCalledWith({
			type: 'personalReminders/loadPersonalReminders',
			payload: { userId: 'user-1', force: true }
		});

		unmount();

		// Unmount cancelled the scheduled timeout and removed listeners
		act(() => {
			jest.advanceTimersByTime(35_000);
		});
		expect(mockShowBrowserNotification).not.toHaveBeenCalled();
		expect(windowListeners.get('storage')?.size ?? 0).toBe(0);
		expect(windowListeners.get('focus')?.size ?? 0).toBe(0);
		expect(documentListeners.get('visibilitychange')?.size ?? 0).toBe(0);
	});

	it('alerts weekly repeating reminder on week 1, schedules week 2, and alerts again 7 days later', () => {
		const nowSec = Math.floor(Date.now() / 1000);
		const week1Start = nowSec + 10;
		const week2Start = Math.floor(new Date(2026, 11, 28, 10, 0, 10, 0).getTime() / 1000);
		const week3Start = Math.floor(new Date(2027, 0, 4, 10, 0, 10, 0).getTime() / 1000);

		const weeklyReminder: PersonalReminder = {
			id: 7,
			userId: 'user-1',
			title: 'Weekly standup',
			note: '',
			startTimeSeconds: week1Start,
			repeatType: 2,
			createdAtSeconds: nowSec - 60
		};
		mockStoreReminders = [weeklyReminder];
		mockStorageReminders = [weeklyReminder];

		const { rerender, unmount } = renderHook();

		// Week 1 due
		act(() => {
			jest.advanceTimersByTime(10_000);
		});

		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);
		expect(mockStoreReminders[0].startTimeSeconds).toBe(week2Start);
		expect(mockStoreReminders[0].alertedAtSeconds).toBeUndefined();

		rerender();

		// Advance to just before week 2 due
		act(() => {
			jest.advanceTimersByTime(7 * 86_400 * 1000 - 1000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);

		// Reach week 2 due
		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(2);
		expect(mockStoreReminders[0].startTimeSeconds).toBe(week3Start);
		expect(mockStoreReminders[0].alertedAtSeconds).toBeUndefined();

		unmount();
	});

	it('does not re-dispatch markPersonalRemindersAlerted across rerenders when localStorage write fails (quota full)', () => {
		mockSimulateStorageWriteFailure = true;
		const nowSec = Math.floor(Date.now() / 1000);
		const dueReminder: PersonalReminder = {
			id: 15,
			userId: 'user-1',
			title: 'Quota full test',
			note: '',
			startTimeSeconds: nowSec - 30,
			createdAtSeconds: nowSec - 120
		};
		mockStoreReminders = [dueReminder];
		mockStorageReminders = [dueReminder];

		const { rerender, unmount } = renderHook();

		// Rerender several times (simulating Redux store update while localStorage still holds the stale entry)
		rerender();
		rerender();
		rerender();

		const markCalls = mockDispatch.mock.calls.filter(([action]) => action?.type === 'personalReminders/markPersonalRemindersAlerted');
		const toastCalls = mockDispatch.mock.calls.filter(([action]) => action?.type === 'toasts/addToast');
		expect(markCalls).toHaveLength(1);
		expect(toastCalls).toHaveLength(1);
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);

		unmount();
	});

	it('does not re-dispatch markPersonalRemindersAlerted for legacy alerted repeating reminder when localStorage is stale', () => {
		mockSimulateStorageWriteFailure = true;
		const nowSec = Math.floor(Date.now() / 1000);
		const legacyRepeating: PersonalReminder = {
			id: 16,
			userId: 'user-1',
			title: 'Legacy repeating',
			note: '',
			startTimeSeconds: nowSec - 60,
			repeatType: 2,
			createdAtSeconds: nowSec - 300,
			alertedAtSeconds: nowSec - 60
		};
		mockStoreReminders = [legacyRepeating];
		mockStorageReminders = [legacyRepeating];

		const { rerender, unmount } = renderHook();

		rerender();
		rerender();

		const markCalls = mockDispatch.mock.calls.filter(([action]) => action?.type === 'personalReminders/markPersonalRemindersAlerted');
		expect(markCalls).toHaveLength(1);
		expect(mockShowBrowserNotification).not.toHaveBeenCalled();

		unmount();
	});

	it('monthly reminder created on Jan 31 alerts on Jan 31, Feb 28, and schedules Mar 31', () => {
		jest.setSystemTime(new Date(2026, 0, 31, 13, 59, 50, 0));
		const nowSec = Math.floor(Date.now() / 1000);
		const jan31 = Math.floor(new Date(2026, 0, 31, 14, 0, 0, 0).getTime() / 1000);
		const feb28 = Math.floor(new Date(2026, 1, 28, 14, 0, 0, 0).getTime() / 1000);
		const mar31 = Math.floor(new Date(2026, 2, 31, 14, 0, 0, 0).getTime() / 1000);

		const monthlyReminder: PersonalReminder = {
			id: 21,
			userId: 'user-1',
			title: 'Month-end report',
			note: '',
			startTimeSeconds: jan31,
			repeatType: 4,
			createdAtSeconds: nowSec - 60
		};
		mockStoreReminders = [monthlyReminder];
		mockStorageReminders = [monthlyReminder];

		const { rerender, unmount } = renderHook();

		// Alert Jan 31 -> advances to Feb 28
		act(() => {
			jest.advanceTimersByTime(10_000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);
		expect(mockStoreReminders[0].startTimeSeconds).toBe(feb28);
		expect(mockStoreReminders[0].originalStartTimeSeconds).toBe(jan31);

		rerender();

		// Advance 28 days to Feb 28 14:00 -> alerts and advances to Mar 31 (not Mar 28)
		act(() => {
			jest.advanceTimersByTime(28 * 86_400 * 1000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(2);
		expect(mockStoreReminders[0].startTimeSeconds).toBe(mar31);
		expect(mockStoreReminders[0].originalStartTimeSeconds).toBe(jan31);

		unmount();
	});

	it('fires again at the new time when an alerted reminder is edited into the future', () => {
		const initialSec = Math.floor(Date.now() / 1000);
		const reminder: PersonalReminder = {
			id: 30,
			userId: 'user-1',
			title: 'Original sync',
			note: '',
			startTimeSeconds: initialSec + 5,
			createdAtSeconds: initialSec - 60
		};
		mockStoreReminders = [reminder];
		mockStorageReminders = [reminder];

		const { rerender, unmount } = renderHook();

		act(() => {
			jest.advanceTimersByTime(5000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);

		// Simulate editing the reminder to +60s from now (alertedAtSeconds cleared)
		const editedSec = Math.floor(Date.now() / 1000);
		const edited: PersonalReminder = {
			id: 30,
			userId: 'user-1',
			title: 'Rescheduled sync',
			note: 'Updated time',
			startTimeSeconds: editedSec + 60,
			createdAtSeconds: initialSec - 60
		};
		mockStoreReminders = [edited];
		mockStorageReminders = [edited];
		rerender();

		act(() => {
			jest.advanceTimersByTime(59_000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);

		act(() => {
			jest.advanceTimersByTime(1000);
		});
		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(2);
		expect(mockShowBrowserNotification).toHaveBeenLastCalledWith('calendarEvent.reminderTitle', {
			body: 'Rescheduled sync — Updated time',
			tag: 'personal-reminder-user-1-30'
		});

		unmount();
	});

	it('alerts a previous-day non-repeating reminder missed within 24h on startup and then prunes it once marked alerted', () => {
		mockUseActualSliceOnLoad = true;
		const nowSec = Math.floor(Date.now() / 1000);
		const lastNight = actualSliceStartOfDay(nowSec) - 60;
		const missedLastNight: PersonalReminder = {
			id: 41,
			userId: 'user-1',
			title: 'Missed last night',
			note: 'Check deploy',
			startTimeSeconds: lastNight,
			createdAtSeconds: lastNight - 600
		};
		mockStoreReminders = [missedLastNight];
		mockStorageReminders = [missedLastNight];

		const { unmount } = renderHook();

		expect(mockShowBrowserNotification).toHaveBeenCalledTimes(1);
		expect(mockShowBrowserNotification).toHaveBeenCalledWith('calendarEvent.reminderTitle', {
			body: 'Missed last night — Check deploy',
			tag: 'personal-reminder-user-1-41'
		});
		expect(mockStoreReminders).toEqual([]);
		expect(mockStorageReminders).toEqual([]);

		unmount();
	});
});

function actualSliceStartOfDay(unixSeconds: number): number {
	const d = new Date(unixSeconds * 1000);
	return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() / 1000);
}
