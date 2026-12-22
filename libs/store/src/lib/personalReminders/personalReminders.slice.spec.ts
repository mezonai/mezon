import { configureStore } from '@reduxjs/toolkit';
import {
	EXPIRED_REMINDER_PRUNE_AGE_SECS,
	MAX_PERSONAL_REMINDERS_PER_USER,
	MAX_REMINDER_NOTE_CHARS,
	MAX_REMINDER_TITLE_CHARS,
	MAX_VALID_REMINDER_TIMESTAMP_SECS,
	PERSONAL_REMINDERS_FEATURE_KEY,
	getPersonalRemindersStorageKey,
	listPersonalRemindersStorageKeys,
	personalRemindersActions,
	personalRemindersReducer,
	readPersonalRemindersFromStorage,
	selectPersonalReminderForMessage,
	selectPersonalRemindersByUserId,
	upsertPersonalReminderInList,
	type NewPersonalReminder,
	type PersonalReminder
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

		it('prunes reminders expired > 30 days and enforces 50-item cap evicting oldest expired first then oldest created', () => {
			const now = 1_800_000_000;
			let list: PersonalReminder[] = [];

			const veryOld = upsertPersonalReminderInList(
				list,
				sampleInput({ messageId: 'msg-old', startTimeSeconds: now - EXPIRED_REMINDER_PRUNE_AGE_SECS - 10 }),
				0
			);
			list = veryOld?.reminders ?? [];

			const recentExpired = upsertPersonalReminderInList(
				list,
				sampleInput({ title: 'Recent expired', messageId: 'msg-recent-exp', startTimeSeconds: now - 600 }),
				now
			);
			list = recentExpired?.reminders ?? [];
			// Very old reminder should already be pruned when upserting at `now`
			expect(list.some((r) => r.messageId === 'msg-old')).toBe(false);

			for (let i = 0; i < MAX_PERSONAL_REMINDERS_PER_USER - 1; i += 1) {
				const res = upsertPersonalReminderInList(
					list,
					sampleInput({
						title: `Future ${i}`,
						messageId: `msg-f-${i}`,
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
				sampleInput({ title: 'Newest future', messageId: 'msg-newest', startTimeSeconds: now + 20_000 }),
				now + 200
			);
			const nextList = afterCap?.reminders ?? [];
			expect(nextList).toHaveLength(MAX_PERSONAL_REMINDERS_PER_USER);
			expect(nextList.some((r) => r.id === recentExpired?.reminder.id)).toBe(false);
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

		it('resets in-memory state on auth/setLogout and auth/resetSession while preserving localStorage', () => {
			const store = createTestStore();
			store.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Standup', messageId: 'm-10', startTimeSeconds: 1_800_005_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toHaveLength(1);

			store.dispatch({ type: 'auth/setLogout' });
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toEqual([]);
			expect(mockStorage.getItem(getPersonalRemindersStorageKey('user-7'))).toBeTruthy();

			store.dispatch(personalRemindersActions.loadPersonalReminders({ userId: 'user-7', nowSeconds: 1_700_000_000 }));
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toHaveLength(1);

			store.dispatch({ type: 'auth/resetSession' });
			expect(selectPersonalRemindersByUserId(store.getState(), 'user-7')).toEqual([]);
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
					...sampleInput({ userId: 'user-7', title: 'Due soon', messageId: 'm-due', startTimeSeconds: 1_800_001_000 }),
					nowSeconds: 1_700_000_000
				})
			);
			tabB.dispatch(
				personalRemindersActions.upsertPersonalReminder({
					...sampleInput({ userId: 'user-7', title: 'Later in tab B', messageId: 'm-later', startTimeSeconds: 1_800_005_000 }),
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
	});
});
