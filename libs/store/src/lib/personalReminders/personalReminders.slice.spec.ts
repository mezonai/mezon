import { configureStore } from '@reduxjs/toolkit';
import {
	MAX_PERSONAL_REMINDERS_PER_USER,
	MAX_REMINDER_NOTE_CHARS,
	MAX_REMINDER_TITLE_CHARS,
	MAX_VALID_REMINDER_TIMESTAMP_SECS,
	PERSONAL_REMINDERS_FEATURE_KEY,
	REMINDER_ALERT_GRACE_WINDOW_SECS,
	computeNextReminderOccurrenceSeconds,
	getPersonalRemindersStorageKey,
	getReminderSeriesStartSeconds,
	listPersonalRemindersStorageKeys,
	personalRemindersActions,
	personalRemindersReducer,
	readPersonalRemindersFromStorage,
	selectPersonalReminderForMessage,
	selectPersonalRemindersByUserId,
	startOfLocalDaySeconds,
	updatePersonalReminderInList,
	upsertPersonalReminderInList,
	type NewPersonalReminder,
	type PersonalReminder,
	type UpdatePersonalReminder
} from './personalReminders.slice';

jest.mock('@mezon/utils', () => jest.requireActual('../../../../utils/src/lib/utils/calendarIntent'));

function createMockLocalStorage(): Storage {
	const store = new Map<string, string>();
	return {
		get length() {
			return store.size;
		},
		clear() {
			store.clear();
		},
		getItem(key: string) {
			return store.has(key) ? (store.get(key) ?? null) : null;
		},
		key(index: number) {
			return Array.from(store.keys())[index] ?? null;
		},
		removeItem(key: string) {
			store.delete(key);
		},
		setItem(key: string, value: string) {
			store.set(key, String(value));
		}
	};
}

function createTestStore() {
	return configureStore({
		reducer: {
			[PERSONAL_REMINDERS_FEATURE_KEY]: personalRemindersReducer
		}
	});
}

function sampleInput(overrides: Partial<NewPersonalReminder> = {}): NewPersonalReminder {
	return {
		userId: 'user-7',
		title: 'Sprint review',
		note: '  Discuss roadmap  ',
		startTimeSeconds: 1_800_000_000,
		endTimeSeconds: 1_800_003_600,
		repeatType: 2,
		channelId: 'dm-100',
		messageId: 'msg-200',
		...overrides
	};
}

describe('personalReminders.slice', () => {
	let mockStorage: Storage;

	beforeEach(() => {
		mockStorage = createMockLocalStorage();
		Object.defineProperty(globalThis, 'localStorage', {
			value: mockStorage,
			configurable: true,
			writable: true
		});
	});

	afterEach(() => {
		delete (globalThis as Record<string, unknown>).localStorage;
	});

	describe('upsertPersonalReminderInList', () => {
		it('validates inputs, sanitizes BiDi/control chars, normalizes ms, and deduplicates by (userId, channelId, messageId)', () => {
			expect(upsertPersonalReminderInList([], sampleInput({ userId: '' }), 1_700)).toBeNull();
			expect(upsertPersonalReminderInList([], sampleInput({ userId: '0' }), 1_700)).toBeNull();
			expect(upsertPersonalReminderInList([], sampleInput({ title: '   ' }), 1_700)).toBeNull();
			expect(upsertPersonalReminderInList([], sampleInput({ startTimeSeconds: 0 }), 1_700)).toBeNull();
			expect(upsertPersonalReminderInList([], sampleInput({ startTimeSeconds: MAX_VALID_REMINDER_TIMESTAMP_SECS + 1 }), 1_700)).toBeNull();

			const first = upsertPersonalReminderInList(
				[],
				sampleInput({
					title: '  Sprint\u202E  review  ',
					endTimeSeconds: 1_800_000_000
				}),
				1_700_000_000
			);
			expect(first).not.toBeNull();
			expect(first?.created).toBe(true);
			expect(first?.reminder).toEqual({
				id: 1,
				userId: 'user-7',
				title: 'Sprint review',
				note: 'Discuss roadmap',
				startTimeSeconds: 1_800_000_000,
				repeatType: 2,
				channelId: 'dm-100',
				messageId: 'msg-200',
				createdAtSeconds: 1_700_000_000
			});

			const longTitle = 'T'.repeat(MAX_REMINDER_TITLE_CHARS + 25);
			const longNote = `${'A'.repeat(MAX_REMINDER_NOTE_CHARS)}\nextra`;
			const second = upsertPersonalReminderInList(
				first?.reminders ?? [],
				sampleInput({
					title: longTitle,
					note: `\u202E${longNote}`,
					startTimeSeconds: 1_800_010_000_000,
					endTimeSeconds: 1_800_013_600_000,
					repeatType: undefined,
					messageId: 'msg-201'
				}),
				1_700_000_001
			);
			expect(second?.created).toBe(true);
			expect(Array.from(second?.reminder.title ?? '')).toHaveLength(MAX_REMINDER_TITLE_CHARS);
			expect(Array.from(second?.reminder.note ?? '')).toHaveLength(MAX_REMINDER_NOTE_CHARS);
			expect(second?.reminder.note).not.toContain('\u202E');
			expect(second?.reminder.startTimeSeconds).toBe(1_800_010_000);
			expect(second?.reminder.endTimeSeconds).toBe(1_800_013_600);

			const dup = upsertPersonalReminderInList(
				second?.reminders ?? [],
				sampleInput({ title: 'Different title', startTimeSeconds: 1_800_005_000 }),
				1_700_000_005
			);
			expect(dup?.created).toBe(false);
			expect(dup?.reminder).toEqual(first?.reminder);
			expect(dup?.reminders).toHaveLength(2);
		});

		it('prunes previous-day reminders on upsert while keeping earlier-today reminders and enforcing 50-item cap', () => {
			const now = Math.floor(new Date(2027, 0, 15, 12, 0, 0, 0).getTime() / 1000);
			const yesterdayLate = startOfLocalDaySeconds(now) - 60;
			let list: PersonalReminder[] = [];

			const previousDay = upsertPersonalReminderInList(
				list,
				sampleInput({ messageId: 'msg-prev-day', repeatType: undefined, startTimeSeconds: yesterdayLate }),
				yesterdayLate - 600
			);
			list = (previousDay?.reminders ?? []).map((r) => ({ ...r, alertedAtSeconds: yesterdayLate }));

			const recentExpiredToday = upsertPersonalReminderInList(
				list,
				sampleInput({ title: 'Recent expired today', messageId: 'msg-recent-exp', repeatType: undefined, startTimeSeconds: now - 600 }),
				now
			);
			list = recentExpiredToday?.reminders ?? [];
			// Already-alerted previous-day reminder should be pruned on next upsert at `now`, while earlier-today remains
			expect(list.some((r) => r.messageId === 'msg-prev-day')).toBe(false);
			expect(list.some((r) => r.id === recentExpiredToday?.reminder.id)).toBe(true);

			for (let i = 0; i < MAX_PERSONAL_REMINDERS_PER_USER - 1; i += 1) {
				const res = upsertPersonalReminderInList(
					list,
					sampleInput({
						title: `Future ${i}`,
						messageId: `msg-f-${i}`,
						repeatType: undefined,
						startTimeSeconds: now + 10_000 + i
					}),
					now + i
				);
				list = res?.reminders ?? [];
			}
			expect(list).toHaveLength(MAX_PERSONAL_REMINDERS_PER_USER);

			// Next insert must evict the expired reminder before touching upcoming ones
			const afterCap = upsertPersonalReminderInList(
				list,
				sampleInput({ title: 'Newest future', messageId: 'msg-newest', repeatType: undefined, startTimeSeconds: now + 20_000 }),
				now + 200
			);
			const nextList = afterCap?.reminders ?? [];
			expect(nextList).toHaveLength(MAX_PERSONAL_REMINDERS_PER_USER);
			expect(nextList.some((r) => r.id === recentExpiredToday?.reminder.id)).toBe(false);
			expect(nextList.some((r) => r.title === 'Newest future')).toBe(true);
			expect(nextList.some((r) => r.title === 'Future 0')).toBe(true);

			// When all remaining reminders are upcoming, evict oldest created
			const afterSecondCap = upsertPersonalReminderInList(
				nextList,
				sampleInput({ title: 'Another future', messageId: 'msg-another', startTimeSeconds: now + 25_000 }),
				now + 201
			);
			const finalList = afterSecondCap?.reminders ?? [];
			expect(finalList).toHaveLength(MAX_PERSONAL_REMINDERS_PER_USER);
			expect(finalList.some((r) => r.title === 'Future 0')).toBe(false);
			expect(finalList.some((r) => r.title === 'Another future')).toBe(true);
		});

		it('keeps missed under-24h previous-day reminders until alerted, prunes stale/alerted previous-day ones, and prunes on day rollover', () => {
			const store = createTestStore();
			const todayMidday = Math.floor(new Date(2027, 0, 15, 12, 0, 0, 0).getTime() / 1000);
			const todayMidnight = startOfLocalDaySeconds(todayMidday);
			const yesterdayLastMin = todayMidnight - 60;
			const twoDaysAgo = todayMidnight - 2 * 86_400;
			const todayEarlier = todayMidday - 3600;
			const tomorrowMidday = Math.floor(new Date(2027, 0, 16, 12, 0, 0, 0).getTime() / 1000);
			expect(todayMidday - yesterdayLastMin).toBeLessThanOrEqual(REMINDER_ALERT_GRACE_WINDOW_SECS);

			mockStorage.setItem(
				getPersonalRemindersStorageKey('user-7'),
				JSON.stringify([
					{
						id: 1,
						userId: 'user-7',
						title: 'Missed last night one-shot',
						note: '',
						startTimeSeconds: yesterdayLastMin,
						createdAtSeconds: yesterdayLastMin - 600
					},
					{
						id: 2,
						userId: 'user-7',
						title: 'Today midnight one-shot',
						note: '',
						startTimeSeconds: todayMidnight,
						createdAtSeconds: yesterdayLastMin - 500
					},
					{
						id: 3,
						userId: 'user-7',
						title: 'Earlier today one-shot',
						note: '',
						startTimeSeconds: todayEarlier,
						createdAtSeconds: todayEarlier - 600
					},
					{
						id: 4,
						userId: 'user-7',
						title: 'Missed last night weekly repeating',
						note: '',
						startTimeSeconds: yesterdayLastMin,
						endTimeSeconds: yesterdayLastMin + 1800,
						repeatType: 2,
						createdAtSeconds: yesterdayLastMin - 400
					},
					{
						id: 5,
						userId: 'user-7',
						title: 'Already alerted yesterday one-shot',
						note: '',
						startTimeSeconds: yesterdayLastMin,
						createdAtSeconds: yesterdayLastMin - 700,
						alertedAtSeconds: yesterdayLastMin
					},
					{
						id: 6,
						userId: 'user-7',
						title: 'Stale two-day-old one-shot',
						note: '',
						startTimeSeconds: twoDaysAgo,
						createdAtSeconds: twoDaysAgo - 600
					},
					{
						id: 7,
						userId: 'user-7',
						title: 'Stale two-day-old weekly repeating',
						note: '',
						startTimeSeconds: twoDaysAgo,
						endTimeSeconds: twoDaysAgo + 1800,
						repeatType: 2,
						createdAtSeconds: twoDaysAgo - 600
					}
				])
			);

			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: todayMidday }));
			const loaded = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			// Missed under-24h reminders (1, 4) survive so the alert hook can notify first; stale/alerted previous-day ones (5, 6) are pruned and stale repeat (7) advances.
			expect(loaded.map((r) => r.id)).toEqual([1, 4, 2, 3, 7]);
			const advancedStaleRepeat = loaded.find((r) => r.id === 7);
			expect(advancedStaleRepeat?.startTimeSeconds).toBe(computeNextReminderOccurrenceSeconds(twoDaysAgo, 2, todayMidday));
			expect(advancedStaleRepeat?.endTimeSeconds).toBe((advancedStaleRepeat?.startTimeSeconds ?? 0) + 1800);

			// Alerting missed previous-day reminders prunes the one-shot (1) immediately and advances the repeating one (4).
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [1, 4],
					alertedAtSeconds: todayMidday
				})
			);
			const afterAlert = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			expect(afterAlert.map((r) => r.id)).toEqual([2, 3, 7, 4]);
			const advancedYesterdayRepeat = afterAlert.find((r) => r.id === 4);
			expect(advancedYesterdayRepeat?.startTimeSeconds).toBe(computeNextReminderOccurrenceSeconds(yesterdayLastMin, 2, todayMidday));
			expect(advancedYesterdayRepeat?.endTimeSeconds).toBe((advancedYesterdayRepeat?.startTimeSeconds ?? 0) + 1800);
			expect(readPersonalRemindersFromStorage('user-7').map((r) => r.id)).toEqual([2, 3, 7, 4]);

			// Mark today's one-shots alerted, then rollover to tomorrow prunes them while keeping repeating reminders.
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [2, 3],
					alertedAtSeconds: todayMidday
				})
			);
			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: tomorrowMidday }));
			const afterRollover = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			expect(afterRollover.map((r) => r.id)).toEqual([7, 4]);
			expect(readPersonalRemindersFromStorage('user-7').map((r) => r.id)).toEqual([7, 4]);
		});
	});

	describe('Redux slice persistence, sorting, user scoping, and logout reset', () => {
		it('persists per-user in localStorage, sorts ascending by (startTimeSeconds, id), and scopes deletes', () => {
			const store = createTestStore();

			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Later', messageId: 'm-1', startTimeSeconds: 1_800_009_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-99', title: 'Other user 1', messageId: 'm-1', startTimeSeconds: 1_800_001_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-99', title: 'Other user 2', messageId: 'm-2', startTimeSeconds: 1_800_002_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-99', title: 'Other user 3', messageId: 'm-3', startTimeSeconds: 1_800_004_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Sooner', messageId: 'm-2', startTimeSeconds: 1_800_003_000 }),
					nowSeconds: 1_700_000_000
				})
			);

			const user7Reminders = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			expect(user7Reminders.map((r) => r.title)).toEqual(['Sooner', 'Later']);
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-99').map((r) => r.title)).toEqual([
				'Other user 1',
				'Other user 2',
				'Other user 3'
			]);

			const found = selectPersonalReminderForMessage(store.getState(), 'user-7', 'dm-100', 'm-2');
			expect(found?.title).toBe('Sooner');

			// Stored under distinct user-scoped localStorage keys
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeTruthy();
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-99'))).toBeTruthy();

			// Cannot delete user-99's reminder #3 via user-7 action
			const user99ThirdId = selectPersonalRemindersByUserId(store.getState(), 'user-99')[2].id;
			expect(user99ThirdId).toBe(3);
			store.dispatch(personalRemindersActions.removePersonalReminder({ userId: 'user-7', reminderId: user99ThirdId }));
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toHaveLength(2);
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-99')).toHaveLength(3);

			// Delete user-7's reminder updates store & localStorage
			expect(found).toBeDefined();
			if (found) {
				store.dispatch(personalRemindersActions.removePersonalReminder({ userId: 'user-7', reminderId: found.id }));
			}
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7').map((r) => r.title)).toEqual(['Later']);

			// Reload in a fresh store recovers from localStorage and prunes >30d expired
			const freshStore = createTestStore();
			freshStore.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: 1_700_000_100 }));
			expect(selectPersonalRemindersByUserId(freshStore.getState(), 'user-7').map((r) => r.title)).toEqual(['Later']);
		});

		it('clears only in-memory state on auth/setLogout and auth/resetSession, while clearPersonalRemindersForUser clears only that user from storage', () => {
			const store = createTestStore();
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Standup', messageId: 'm-10', startTimeSeconds: 1_800_005_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-8', title: 'Other', messageId: 'm-11', startTimeSeconds: 1_800_006_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toHaveLength(1);
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeTruthy();
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-8'))).toBeTruthy();

			// Expired session or auth/resetSession clears memory without wiping any account's localStorage.
			store.dispatch({ type: 'auth/resetSession' });
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toEqual([]);
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeTruthy();
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-8'))).toBeTruthy();

			store.dispatch({ type: 'auth/setLogout' });
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toEqual([]);
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeTruthy();
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-8'))).toBeTruthy();

			// Reloading restores user-7 from storage after session expiry.
			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: 1_700_000_000 }));
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toHaveLength(1);

			// Explicit logout for user-7 clears only user-7 in memory and localStorage while leaving user-8 intact.
			store.dispatch(personalRemindersActions.clearPersonalRemindersForUser({ userId: 'user-7' }));
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toEqual([]);
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeNull();
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-8'))).toBeTruthy();
		});

		it('lists only personal reminder storage keys across users', () => {
			mockStorage.setItem('unrelated-key', '1');
			mockStorage.setItem(getPersonalRemindersStorageKey('user-1'), '[]');
			mockStorage.setItem(getPersonalRemindersStorageKey('user-2'), '[]');

			expect(listPersonalRemindersStorageKeys().sort()).toEqual([
				getPersonalRemindersStorageKey('user-1'),
				getPersonalRemindersStorageKey('user-2')
			]);
		});

		it('re-reads localStorage before writes so concurrent tabs do not overwrite each other', () => {
			const tabA = createTestStore();
			const tabB = createTestStore();

			tabA.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: 1_700_000_000 }));
			tabB.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: 1_700_000_000 }));

			// Tab A saves R1; Tab B (which still had [] cached) saves R2 -> both survive with unique IDs
			tabA.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'From tab A', messageId: 'm-tab-a', startTimeSeconds: 1_800_001_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			tabB.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'From tab B', messageId: 'm-tab-b', startTimeSeconds: 1_800_002_000 }),
					nowSeconds: 1_700_000_001
				})
			);

			const tabBReminders = selectPersonalRemindersByUserId(tabB.getState(), 'user-7');
			expect(tabBReminders.map((r) => r.title)).toEqual(['From tab A', 'From tab B']);
			expect(new Set(tabBReminders.map((r) => r.id)).size).toBe(2);

			// Tab A saves R3; Tab B (with stale cache missing R3) deletes R2 -> R1 and R3 both survive
			tabA.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Second from tab A', messageId: 'm-tab-a-2', startTimeSeconds: 1_800_003_000 }),
					nowSeconds: 1_700_000_002
				})
			);
			const r2 = tabBReminders.find((r) => r.messageId === 'm-tab-b');
			expect(r2).toBeDefined();
			if (r2) {
				tabB.dispatch(personalRemindersActions.removePersonalReminder({ userId: 'user-7', reminderId: r2.id }));
			}

			expect(readPersonalRemindersFromStorage('user-7').map((r) => r.title)).toEqual(['From tab A', 'Second from tab A']);
		});

		it('marks reminders alerted idempotently without overwriting concurrent tab reminders', () => {
			const tabA = createTestStore();
			const tabB = createTestStore();

			tabA.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Due soon',
						messageId: 'm-due',
						repeatType: undefined,
						startTimeSeconds: 1_800_001_000
					}),
					nowSeconds: 1_700_000_000
				})
			);
			tabB.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Later in tab B',
						messageId: 'm-later',
						repeatType: undefined,
						startTimeSeconds: 1_800_005_000
					}),
					nowSeconds: 1_700_000_001
				})
			);

			const dueId = selectPersonalRemindersByUserId(tabA.getState(), 'user-7')[0].id;
			tabA.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [dueId],
					alertedAtSeconds: 1_800_001_005
				})
			);
			// Second mark must keep the original alertedAtSeconds
			tabA.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [dueId],
					alertedAtSeconds: 1_800_001_999
				})
			);

			const persisted = readPersonalRemindersFromStorage('user-7');
			expect(persisted.map((r) => r.title)).toEqual(['Due soon', 'Later in tab B']);
			expect(persisted[0].alertedAtSeconds).toBe(1_800_001_005);
			expect(persisted[1].alertedAtSeconds).toBeUndefined();
		});

		it('computes next occurrences across weekly, biweekly, monthly, annual, weekday, and non-repeating types', () => {
			const fri = Math.floor(new Date(2026, 11, 18, 9, 30, 0, 0).getTime() / 1000);
			const jan31 = Math.floor(new Date(2026, 0, 31, 14, 0, 0, 0).getTime() / 1000);

			expect(computeNextReminderOccurrenceSeconds(fri, undefined, fri)).toBeNull();
			expect(computeNextReminderOccurrenceSeconds(fri, 1, fri)).toBeNull();
			expect(computeNextReminderOccurrenceSeconds(fri, 2, fri)).toBe(Math.floor(new Date(2026, 11, 25, 9, 30, 0, 0).getTime() / 1000));
			expect(computeNextReminderOccurrenceSeconds(fri, 3, fri)).toBe(Math.floor(new Date(2027, 0, 1, 9, 30, 0, 0).getTime() / 1000));
			expect(computeNextReminderOccurrenceSeconds(jan31, 4, jan31)).toBe(Math.floor(new Date(2026, 1, 28, 14, 0, 0, 0).getTime() / 1000));
			expect(computeNextReminderOccurrenceSeconds(fri, 5, fri)).toBe(Math.floor(new Date(2027, 11, 18, 9, 30, 0, 0).getTime() / 1000));
			expect(computeNextReminderOccurrenceSeconds(fri, 6, fri)).toBe(Math.floor(new Date(2026, 11, 21, 9, 30, 0, 0).getTime() / 1000));
			// Multi-week offline catch-up skips past occurrences directly
			const threeWeeksLater = fri + 18 * 86_400;
			expect(computeNextReminderOccurrenceSeconds(fri, 2, threeWeeksLater)).toBe(
				Math.floor(new Date(2027, 0, 8, 9, 30, 0, 0).getTime() / 1000)
			);
		});

		it('advances repeating reminders to next occurrence on markPersonalRemindersAlerted without duplicate tab jumps', () => {
			const store = createTestStore();
			const week1Start = Math.floor(new Date(2026, 11, 21, 10, 0, 0, 0).getTime() / 1000);
			const week1End = week1Start + 3600;
			const week2Start = Math.floor(new Date(2026, 11, 28, 10, 0, 0, 0).getTime() / 1000);

			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Weekly sync',
						messageId: 'm-weekly',
						startTimeSeconds: week1Start,
						endTimeSeconds: week1End,
						repeatType: 2
					}),
					nowSeconds: week1Start - 600
				})
			);

			const id = selectPersonalRemindersByUserId(store.getState(), 'user-7')[0].id;
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [id],
					alertedAtSeconds: week1Start
				})
			);

			// Second dispatch for the same occurrence (e.g. concurrent tab) must not jump another week
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [id],
					alertedAtSeconds: week1Start + 10
				})
			);

			const persisted = readPersonalRemindersFromStorage('user-7');
			expect(persisted).toHaveLength(1);
			expect(persisted[0].startTimeSeconds).toBe(week2Start);
			expect(persisted[0].endTimeSeconds).toBe(week2Start + 3600);
			expect(persisted[0].alertedAtSeconds).toBeUndefined();
		});

		it('advances >30d overdue repeating reminders on loadPersonalReminders instead of pruning them', () => {
			const store = createTestStore();
			const oldStart = Math.floor(new Date(2026, 9, 1, 9, 0, 0, 0).getTime() / 1000);
			const nowSec = Math.floor(new Date(2026, 11, 21, 10, 0, 0, 0).getTime() / 1000);
			const expectedNext = computeNextReminderOccurrenceSeconds(oldStart, 2, nowSec);

			mockStorage.setItem(
				getPersonalRemindersStorageKey('user-7'),
				JSON.stringify([
					{
						id: 1,
						userId: 'user-7',
						title: 'Old weekly standup',
						note: '',
						startTimeSeconds: oldStart,
						repeatType: 2,
						createdAtSeconds: oldStart - 100,
						alertedAtSeconds: oldStart
					}
				])
			);

			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: nowSec }));
			const loaded = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			expect(loaded).toHaveLength(1);
			expect(loaded[0].startTimeSeconds).toBe(expectedNext);
			expect(loaded[0].alertedAtSeconds).toBeUndefined();
		});

		it('preserves originalStartTimeSeconds across monthly 31st and leap-year Feb 29 advances', () => {
			const store = createTestStore();
			const jan31 = Math.floor(new Date(2026, 0, 31, 14, 0, 0, 0).getTime() / 1000);
			const feb28 = Math.floor(new Date(2026, 1, 28, 14, 0, 0, 0).getTime() / 1000);
			const mar31 = Math.floor(new Date(2026, 2, 31, 14, 0, 0, 0).getTime() / 1000);
			const apr30 = Math.floor(new Date(2026, 3, 30, 14, 0, 0, 0).getTime() / 1000);
			const may31 = Math.floor(new Date(2026, 4, 31, 14, 0, 0, 0).getTime() / 1000);

			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Monthly billing',
						messageId: 'm-monthly-31',
						startTimeSeconds: jan31,
						endTimeSeconds: jan31 + 1800,
						repeatType: 4
					}),
					nowSeconds: jan31 - 600
				})
			);

			const id = selectPersonalRemindersByUserId(store.getState(), 'user-7')[0].id;
			expect(getReminderSeriesStartSeconds(selectPersonalRemindersByUserId(store.getState(), 'user-7')[0])).toBe(jan31);

			for (const [alertAt, expectedNext] of [
				[jan31, feb28],
				[feb28, mar31],
				[mar31, apr30],
				[apr30, may31]
			] as const) {
				store.dispatch(
					personalRemindersActions.markPersonalRemindersAlerted({
						userId: 'user-7',
						reminderIds: [id],
						alertedAtSeconds: alertAt
					})
				);
				const persisted = readPersonalRemindersFromStorage('user-7');
				expect(persisted).toHaveLength(1);
				expect(persisted[0].startTimeSeconds).toBe(expectedNext);
				expect(persisted[0].originalStartTimeSeconds).toBe(jan31);
				expect(persisted[0].endTimeSeconds).toBe(expectedNext + 1800);
			}

			// Reload in a fresh store recovers originalStartTimeSeconds
			const freshStore = createTestStore();
			freshStore.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: may31 - 60 }));
			const reloaded = selectPersonalRemindersByUserId(freshStore.getState(), 'user-7')[0];
			expect(reloaded.originalStartTimeSeconds).toBe(jan31);
			expect(getReminderSeriesStartSeconds(reloaded)).toBe(jan31);

			// Yearly Feb 29 leap-day anchor recovers Feb 29 in 2028
			const feb29_2024 = Math.floor(new Date(2024, 1, 29, 9, 0, 0, 0).getTime() / 1000);
			const feb28_2025 = Math.floor(new Date(2025, 1, 28, 9, 0, 0, 0).getTime() / 1000);
			const feb28_2026 = Math.floor(new Date(2026, 1, 28, 9, 0, 0, 0).getTime() / 1000);
			const feb28_2027 = Math.floor(new Date(2027, 1, 28, 9, 0, 0, 0).getTime() / 1000);
			const feb29_2028 = Math.floor(new Date(2028, 1, 29, 9, 0, 0, 0).getTime() / 1000);
			const feb28_2029 = Math.floor(new Date(2029, 1, 28, 9, 0, 0, 0).getTime() / 1000);

			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-8',
						title: 'Leap day anniversary',
						messageId: 'm-leap',
						startTimeSeconds: feb29_2024,
						endTimeSeconds: undefined,
						repeatType: 5
					}),
					nowSeconds: feb29_2024 - 600
				})
			);
			const leapId = selectPersonalRemindersByUserId(store.getState(), 'user-8')[0].id;
			for (const [alertAt, expectedNext] of [
				[feb29_2024, feb28_2025],
				[feb28_2025, feb28_2026],
				[feb28_2026, feb28_2027],
				[feb28_2027, feb29_2028],
				[feb29_2028, feb28_2029]
			] as const) {
				store.dispatch(
					personalRemindersActions.markPersonalRemindersAlerted({
						userId: 'user-8',
						reminderIds: [leapId],
						alertedAtSeconds: alertAt
					})
				);
				const persistedLeap = readPersonalRemindersFromStorage('user-8');
				expect(persistedLeap[0].startTimeSeconds).toBe(expectedNext);
				expect(persistedLeap[0].originalStartTimeSeconds).toBe(feb29_2024);
			}
		});

		it('persists advanced >30d overdue monthly 31st reminder on loadPersonalReminders using originalStartTimeSeconds', () => {
			const store = createTestStore();
			const jan31 = Math.floor(new Date(2026, 0, 31, 14, 0, 0, 0).getTime() / 1000);
			const feb28 = Math.floor(new Date(2026, 1, 28, 14, 0, 0, 0).getTime() / 1000);
			const mar31 = Math.floor(new Date(2026, 2, 31, 14, 0, 0, 0).getTime() / 1000);
			const apr15 = Math.floor(new Date(2026, 3, 15, 10, 0, 0, 0).getTime() / 1000);
			const apr30 = Math.floor(new Date(2026, 3, 30, 14, 0, 0, 0).getTime() / 1000);

			mockStorage.setItem(
				getPersonalRemindersStorageKey('user-7'),
				JSON.stringify([
					{
						id: 1,
						userId: 'user-7',
						title: 'Monthly 31st',
						note: '',
						startTimeSeconds: feb28,
						originalStartTimeSeconds: jan31,
						repeatType: 4,
						createdAtSeconds: jan31 - 100
					}
				])
			);

			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: apr15 }));
			const persisted = readPersonalRemindersFromStorage('user-7');
			expect(persisted).toHaveLength(1);
			expect(persisted[0].startTimeSeconds).toBe(apr30);
			expect(persisted[0].originalStartTimeSeconds).toBe(jan31);

			// If loaded in early March after >30d from Jan 31, advances to Mar 31 (not Mar 28)
			const mar5 = Math.floor(new Date(2026, 2, 5, 10, 0, 0, 0).getTime() / 1000);
			mockStorage.setItem(
				getPersonalRemindersStorageKey('user-9'),
				JSON.stringify([
					{
						id: 1,
						userId: 'user-9',
						title: 'Monthly Jan 31 overdue',
						note: '',
						startTimeSeconds: jan31,
						repeatType: 4,
						createdAtSeconds: jan31 - 100
					}
				])
			);
			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-9', nowSeconds: mar5 }));
			const persisted9 = readPersonalRemindersFromStorage('user-9');
			expect(persisted9).toHaveLength(1);
			expect(persisted9[0].startTimeSeconds).toBe(mar31);
			expect(persisted9[0].originalStartTimeSeconds).toBe(jan31);
		});

		it('updates title, note, startTimeSeconds, endTimeSeconds, repeatType, clears alert flags, and preserves message linkage', () => {
			const jan31 = Math.floor(new Date(2026, 0, 31, 14, 0, 0, 0).getTime() / 1000);
			const feb15 = Math.floor(new Date(2026, 1, 15, 16, 30, 0, 0).getTime() / 1000);
			const store = createTestStore();
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Original',
						note: 'Initial note',
						startTimeSeconds: jan31,
						endTimeSeconds: jan31 + 3600,
						repeatType: 4,
						channelId: 'dm-100',
						messageId: 'msg-200'
					}),
					nowSeconds: jan31 - 600
				})
			);
			const createdId = selectPersonalRemindersByUserId(store.getState(), 'user-7')[0].id;
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [createdId],
					alertedAtSeconds: jan31
				})
			);

			// Invalid updates are rejected
			const current = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			const invalidInputs: UpdatePersonalReminder[] = [
				{ userId: '', reminderId: createdId, title: 'Valid', note: '', startTimeSeconds: feb15 },
				{ userId: 'user-7', reminderId: createdId, title: '   ', note: '', startTimeSeconds: feb15 },
				{ userId: 'user-7', reminderId: createdId, title: 'Valid', note: '', startTimeSeconds: 0 },
				{ userId: 'user-7', reminderId: 999, title: 'Valid', note: '', startTimeSeconds: feb15 },
				{ userId: 'other-user', reminderId: createdId, title: 'Valid', note: '', startTimeSeconds: feb15 }
			];
			for (const bad of invalidInputs) {
				expect(updatePersonalReminderInList(current, bad)).toBeNull();
			}

			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: createdId,
					title: '  Updated \u202E  title ',
					note: 'Updated note',
					startTimeSeconds: feb15 * 1000,
					endTimeSeconds: (feb15 + 1800) * 1000,
					repeatType: 2
				})
			);

			const updatedList = selectPersonalRemindersByUserId(store.getState(), 'user-7');
			expect(updatedList).toHaveLength(1);
			expect(updatedList[0]).toEqual({
				id: createdId,
				userId: 'user-7',
				title: 'Updated title',
				note: 'Updated note',
				startTimeSeconds: feb15,
				endTimeSeconds: feb15 + 1800,
				repeatType: 2,
				channelId: 'dm-100',
				messageId: 'msg-200',
				createdAtSeconds: jan31 - 600
			});
			expect(readPersonalRemindersFromStorage('user-7')[0]).toEqual(updatedList[0]);

			// Clearing optional endTimeSeconds and repeatType
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: createdId,
					title: 'Single shot',
					note: '',
					startTimeSeconds: feb15 + 7200,
					endTimeSeconds: null,
					repeatType: null
				})
			);
			const cleared = selectPersonalRemindersByUserId(store.getState(), 'user-7')[0];
			expect(cleared.endTimeSeconds).toBeUndefined();
			expect(cleared.repeatType).toBeUndefined();
			expect(cleared.channelId).toBe('dm-100');
			expect(cleared.messageId).toBe('msg-200');
		});

		it('preserves monthly day-31 and leap-day-29 originalStartTimeSeconds anchor across note and time-only edits on the same date', () => {
			const ts = (y: number, m: number, d: number, h: number, min: number) => Math.floor(new Date(y, m - 1, d, h, min, 0, 0).getTime() / 1000);

			const store = createTestStore();
			const jan31 = ts(2026, 1, 31, 14, 30);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({
						userId: 'user-7',
						title: 'Pay rent',
						note: 'Initial',
						startTimeSeconds: jan31,
						endTimeSeconds: jan31 + 3600,
						repeatType: 4,
						messageId: 'm-rent'
					}),
					nowSeconds: jan31 - 3600
				})
			);
			const monthlyId = selectPersonalRemindersByUserId(store.getState(), 'user-7')[0].id;
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [monthlyId],
					alertedAtSeconds: ts(2026, 2, 1, 0, 0)
				})
			);

			const feb28 = ts(2026, 2, 28, 14, 30);
			let item = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === monthlyId)!;
			expect(item.startTimeSeconds).toBe(feb28);
			expect(item.originalStartTimeSeconds).toBe(jan31);

			// Note-only edit on Feb 28 preserves Jan 31 anchor so March fires on Mar 31.
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: monthlyId,
					title: 'Pay rent',
					note: 'Updated note',
					startTimeSeconds: feb28,
					endTimeSeconds: feb28 + 3600,
					repeatType: 4
				})
			);
			item = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === monthlyId)!;
			expect(item.originalStartTimeSeconds).toBe(jan31);

			// Time-only edit on Feb 28 (14:30 -> 16:00) keeps day-31 anchor adjusted to 16:00.
			const feb28Later = ts(2026, 2, 28, 16, 0);
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: monthlyId,
					title: 'Pay rent',
					note: 'Updated note',
					startTimeSeconds: feb28Later,
					endTimeSeconds: feb28Later + 3600,
					repeatType: 4
				})
			);
			item = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === monthlyId)!;
			expect(item.originalStartTimeSeconds).toBe(ts(2026, 1, 31, 16, 0));

			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [monthlyId],
					alertedAtSeconds: ts(2026, 3, 1, 0, 0)
				})
			);
			item = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === monthlyId)!;
			expect(item.startTimeSeconds).toBe(ts(2026, 3, 31, 16, 0));
			expect(item.originalStartTimeSeconds).toBe(ts(2026, 1, 31, 16, 0));

			// Changing the date clears the old day-31 anchor.
			const feb20 = ts(2026, 2, 20, 10, 0);
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: monthlyId,
					title: 'Pay rent',
					note: 'Moved date',
					startTimeSeconds: feb20,
					repeatType: 4
				})
			);
			item = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === monthlyId)!;
			expect(item.originalStartTimeSeconds).toBeUndefined();

			// Annual Feb 29 clamped to Feb 28 preserves anchor 29 on note-only edit, while switching monthly -> annual resets anchor.
			const leap = ts(2024, 2, 29, 10, 0);
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Leap', startTimeSeconds: leap, repeatType: 5, messageId: 'm-leap' }),
					nowSeconds: leap - 3600
				})
			);
			const leapId = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.messageId === 'm-leap')!.id;
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [leapId],
					alertedAtSeconds: ts(2024, 3, 1, 0, 0)
				})
			);
			const feb28_2025 = ts(2025, 2, 28, 10, 0);
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: leapId,
					title: 'Leap',
					note: 'Still Feb 29',
					startTimeSeconds: feb28_2025,
					repeatType: 5
				})
			);
			const leapItem = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === leapId)!;
			expect(leapItem.originalStartTimeSeconds).toBe(leap);

			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Switch repeat', startTimeSeconds: jan31, repeatType: 4, messageId: 'm-switch' }),
					nowSeconds: jan31 - 3600
				})
			);
			const switchId = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.messageId === 'm-switch')!.id;
			store.dispatch(
				personalRemindersActions.markPersonalRemindersAlerted({
					userId: 'user-7',
					reminderIds: [switchId],
					alertedAtSeconds: ts(2026, 2, 1, 0, 0)
				})
			);
			store.dispatch(
				personalRemindersActions.updatePersonalReminder({
					userId: 'user-7',
					reminderId: switchId,
					title: 'Switch repeat',
					note: '',
					startTimeSeconds: feb28,
					repeatType: 5
				})
			);
			const switchedItem = selectPersonalRemindersByUserId(store.getState(), 'user-7').find((r) => r.id === switchId)!;
			expect(switchedItem.originalStartTimeSeconds).toBeUndefined();
		});
	});
});
