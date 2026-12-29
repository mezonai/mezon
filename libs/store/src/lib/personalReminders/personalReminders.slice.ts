import { normalizeCalendarUnixSeconds, stripUnsafeControlAndBidi } from '@mezon/utils';
import type { PayloadAction } from '@reduxjs/toolkit';
import { createSlice } from '@reduxjs/toolkit';

export const PERSONAL_REMINDERS_FEATURE_KEY = 'personalReminders';
export const PERSONAL_REMINDERS_STORAGE_PREFIX = 'mezon:personal_reminders:v1:';

export const MAX_REMINDER_TITLE_CHARS = 80;
export const MAX_REMINDER_NOTE_CHARS = 500;
export const MAX_PERSONAL_REMINDERS_PER_USER = 50;
export const MAX_VALID_REMINDER_TIMESTAMP_SECS = 4_102_444_800;
export const EXPIRED_REMINDER_PRUNE_AGE_SECS = 30 * 86_400;
export const REMINDER_ALERT_GRACE_WINDOW_SECS = 24 * 60 * 60;

export interface PersonalReminder {
	id: number;
	userId: string;
	title: string;
	note: string;
	startTimeSeconds: number;
	originalStartTimeSeconds?: number;
	endTimeSeconds?: number;
	repeatType?: number;
	channelId?: string;
	messageId?: string;
	createdAtSeconds: number;
	alertedAtSeconds?: number;
}

export interface NewPersonalReminder {
	userId: string;
	title: string;
	note: string;
	startTimeSeconds: number;
	endTimeSeconds?: number;
	repeatType?: number;
	channelId?: string;
	messageId?: string;
}

export interface UpdatePersonalReminder {
	userId: string;
	reminderId: number;
	title: string;
	note: string;
	startTimeSeconds: number;
	endTimeSeconds?: number | null;
	repeatType?: number | null;
}

function normalizeReminderRepeatType(raw: number | undefined | null): number | undefined {
	return raw === 2 || raw === 3 || raw === 4 || raw === 5 || raw === 6 ? raw : undefined;
}

export interface PersonalRemindersState {
	byUserId: Record<string, PersonalReminder[]>;
}

export const initialPersonalRemindersState: PersonalRemindersState = {
	byUserId: {}
};

const EMPTY_REMINDERS: PersonalReminder[] = [];

export function getPersonalRemindersStorageKey(userId: string): string {
	return `${PERSONAL_REMINDERS_STORAGE_PREFIX}${userId}`;
}

function isValidEntityId(id: string | undefined | null): id is string {
	return typeof id === 'string' && id.trim().length > 0 && id.trim() !== '0';
}

function normalizeOptionalEntityId(id: string | undefined | null): string | undefined {
	if (typeof id !== 'string') return undefined;
	const trimmed = id.trim();
	return trimmed.length > 0 && trimmed !== '0' ? trimmed : undefined;
}

function truncateUnicodeChars(text: string, maxChars: number): string {
	const chars = Array.from(text);
	if (chars.length <= maxChars) return text;
	return chars.slice(0, maxChars).join('').trimEnd();
}

export function sanitizeReminderTitle(raw: string): string {
	const cleaned = stripUnsafeControlAndBidi(raw ?? '', false);
	const collapsed = cleaned.trim().replace(/\s+/g, ' ');
	return truncateUnicodeChars(collapsed, MAX_REMINDER_TITLE_CHARS);
}

export function sanitizeReminderNote(raw: string): string {
	const cleaned = stripUnsafeControlAndBidi(raw ?? '', true);
	return truncateUnicodeChars(cleaned.trim(), MAX_REMINDER_NOTE_CHARS);
}

function sortRemindersAscending(reminders: PersonalReminder[]): PersonalReminder[] {
	return [...reminders].sort((a, b) => {
		const startDiff = normalizeCalendarUnixSeconds(a.startTimeSeconds) - normalizeCalendarUnixSeconds(b.startTimeSeconds);
		if (startDiff !== 0) return startDiff;
		return a.id - b.id;
	});
}

function getStorage(): Storage | null {
	try {
		if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
			return globalThis.localStorage;
		}
		if (typeof window !== 'undefined' && window.localStorage) {
			return window.localStorage;
		}
	} catch {
		return null;
	}
	return null;
}

export function getReminderSeriesStartSeconds(reminder: Pick<PersonalReminder, 'startTimeSeconds' | 'originalStartTimeSeconds'>): number {
	const startSec = normalizeCalendarUnixSeconds(reminder.startTimeSeconds);
	const rawOrig =
		reminder.originalStartTimeSeconds !== undefined && reminder.originalStartTimeSeconds !== null
			? normalizeCalendarUnixSeconds(reminder.originalStartTimeSeconds)
			: 0;
	if (rawOrig >= 1 && rawOrig <= MAX_VALID_REMINDER_TIMESTAMP_SECS && (startSec <= 0 || rawOrig <= startSec)) {
		return rawOrig;
	}
	return startSec;
}

function sanitizeStoredReminder(raw: unknown, expectedUserId: string): PersonalReminder | null {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;
	if (typeof item.id !== 'number' || !Number.isInteger(item.id) || item.id <= 0) return null;
	if (item.userId !== expectedUserId) return null;
	if (typeof item.title !== 'string') return null;
	const title = sanitizeReminderTitle(item.title);
	if (!title) return null;
	const startTimeSeconds = normalizeCalendarUnixSeconds(item.startTimeSeconds);
	if (startTimeSeconds < 1 || startTimeSeconds > MAX_VALID_REMINDER_TIMESTAMP_SECS) return null;
	const rawOriginalStart =
		item.originalStartTimeSeconds !== undefined && item.originalStartTimeSeconds !== null
			? normalizeCalendarUnixSeconds(item.originalStartTimeSeconds)
			: 0;
	const originalStartTimeSeconds = rawOriginalStart >= 1 && rawOriginalStart <= startTimeSeconds ? rawOriginalStart : undefined;

	const note = typeof item.note === 'string' ? sanitizeReminderNote(item.note) : '';
	const rawEnd = item.endTimeSeconds !== undefined && item.endTimeSeconds !== null ? normalizeCalendarUnixSeconds(item.endTimeSeconds) : 0;
	const endTimeSeconds = rawEnd > startTimeSeconds && rawEnd <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? rawEnd : undefined;
	const repeatType = typeof item.repeatType === 'number' && Number.isInteger(item.repeatType) ? item.repeatType : undefined;
	const channelId = normalizeOptionalEntityId(typeof item.channelId === 'string' ? item.channelId : undefined);
	const messageId = normalizeOptionalEntityId(typeof item.messageId === 'string' ? item.messageId : undefined);
	const createdAtSeconds =
		typeof item.createdAtSeconds === 'number' && Number.isFinite(item.createdAtSeconds) && item.createdAtSeconds >= 0
			? Math.trunc(item.createdAtSeconds)
			: 0;
	const rawAlertedAt =
		item.alertedAtSeconds !== undefined && item.alertedAtSeconds !== null ? normalizeCalendarUnixSeconds(item.alertedAtSeconds) : 0;
	const alertedAtSeconds = rawAlertedAt >= 1 && rawAlertedAt <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? rawAlertedAt : undefined;

	return {
		id: item.id,
		userId: expectedUserId,
		title,
		note,
		startTimeSeconds,
		...(originalStartTimeSeconds !== undefined ? { originalStartTimeSeconds } : {}),
		...(endTimeSeconds !== undefined ? { endTimeSeconds } : {}),
		...(repeatType !== undefined ? { repeatType } : {}),
		...(channelId ? { channelId } : {}),
		...(messageId ? { messageId } : {}),
		createdAtSeconds,
		...(alertedAtSeconds !== undefined ? { alertedAtSeconds } : {})
	};
}

export function listPersonalRemindersStorageKeys(): string[] {
	const storage = getStorage();
	if (!storage) return [];
	const keys: string[] = [];
	try {
		for (let i = 0; i < storage.length; i += 1) {
			const key = storage.key(i);
			if (key && key.startsWith(PERSONAL_REMINDERS_STORAGE_PREFIX)) {
				keys.push(key);
			}
		}
	} catch {
		return [];
	}
	return keys;
}

export function clearPersonalRemindersForUserFromStorage(userId: string): void {
	if (!isValidEntityId(userId)) return;
	const storage = getStorage();
	if (!storage) return;
	try {
		storage.removeItem(getPersonalRemindersStorageKey(userId.trim()));
	} catch {
		// Ignore private mode or storage removal errors
	}
}

export function clearPersonalRemindersFromStorage(): void {
	const storage = getStorage();
	if (!storage) return;
	for (const key of listPersonalRemindersStorageKeys()) {
		try {
			storage.removeItem(key);
		} catch {
			// Ignore private mode or storage removal errors
		}
	}
}

export function readPersonalRemindersFromStorageOrNull(userId: string): PersonalReminder[] | null {
	if (!isValidEntityId(userId)) return [];
	const normalizedUserId = userId.trim();
	const storage = getStorage();
	if (!storage) return null;
	let raw: string | null;
	try {
		raw = storage.getItem(getPersonalRemindersStorageKey(normalizedUserId));
	} catch {
		return null;
	}
	if (!raw) return [];
	try {
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const valid: PersonalReminder[] = [];
		for (const entry of parsed) {
			const sanitized = sanitizeStoredReminder(entry, normalizedUserId);
			if (sanitized) valid.push(sanitized);
		}
		return sortRemindersAscending(valid);
	} catch {
		return [];
	}
}

export function readPersonalRemindersFromStorage(userId: string): PersonalReminder[] {
	return readPersonalRemindersFromStorageOrNull(userId) ?? [];
}

export function writePersonalRemindersToStorage(userId: string, reminders: ReadonlyArray<PersonalReminder>): void {
	if (!isValidEntityId(userId)) return;
	const storage = getStorage();
	if (!storage) return;
	try {
		storage.setItem(getPersonalRemindersStorageKey(userId), JSON.stringify(reminders));
	} catch {
		// Ignore quota or private mode storage failures
	}
}

function computeNextReminderLocalCandidate(base: Date, repeatType: number, stepIndex: number): Date {
	const year = base.getFullYear();
	const month = base.getMonth();
	const day = base.getDate();
	const hours = base.getHours();
	const minutes = base.getMinutes();
	const seconds = base.getSeconds();

	if (repeatType === 2 || repeatType === 3) {
		const dayStep = repeatType === 2 ? 7 : 14;
		return new Date(year, month, day + dayStep * stepIndex, hours, minutes, seconds, 0);
	}

	if (repeatType === 4 || repeatType === 5) {
		const targetMonthTotal = repeatType === 4 ? month + stepIndex : month + stepIndex * 12;
		const targetYear = year + Math.floor(targetMonthTotal / 12);
		const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
		const lastDayOfTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
		return new Date(targetYear, targetMonth, Math.min(day, lastDayOfTargetMonth), hours, minutes, seconds, 0);
	}

	const dow = base.getDay();
	let calendarDays: number;
	if (dow === 6) {
		const remaining = stepIndex - 1;
		calendarDays = 2 + Math.floor(remaining / 5) * 7 + (remaining % 5);
	} else if (dow === 0) {
		const remaining = stepIndex - 1;
		calendarDays = 1 + Math.floor(remaining / 5) * 7 + (remaining % 5);
	} else {
		const weekdayIndex = dow - 1;
		const total = weekdayIndex + stepIndex;
		calendarDays = Math.floor(total / 5) * 7 + ((total % 5) - weekdayIndex);
	}
	return new Date(year, month, day + calendarDays, hours, minutes, seconds, 0);
}

export function computeNextReminderOccurrenceSeconds(startTimeSeconds: number, repeatType: number | undefined, afterSeconds: number): number | null {
	if (repeatType !== 2 && repeatType !== 3 && repeatType !== 4 && repeatType !== 5 && repeatType !== 6) {
		return null;
	}
	const startSec = normalizeCalendarUnixSeconds(startTimeSeconds);
	if (startSec < 1 || startSec > MAX_VALID_REMINDER_TIMESTAMP_SECS) {
		return null;
	}

	const floorSec = Math.max(startSec, normalizeCalendarUnixSeconds(afterSeconds));
	const base = new Date(startSec * 1000);
	const diffSecs = Math.max(0, floorSec - startSec);

	let stepIndex = 1;
	if (repeatType === 2 || repeatType === 3) {
		const periodDays = repeatType === 2 ? 7 : 14;
		stepIndex = Math.max(1, Math.floor(diffSecs / (periodDays * 86_400)));
	} else if (repeatType === 4) {
		const afterDate = new Date(floorSec * 1000);
		const monthsDiff = (afterDate.getFullYear() - base.getFullYear()) * 12 + (afterDate.getMonth() - base.getMonth());
		stepIndex = Math.max(1, monthsDiff);
	} else if (repeatType === 5) {
		const afterDate = new Date(floorSec * 1000);
		const yearsDiff = afterDate.getFullYear() - base.getFullYear();
		stepIndex = Math.max(1, yearsDiff);
	} else {
		const weeksDiff = Math.floor(diffSecs / (7 * 86_400));
		stepIndex = Math.max(1, weeksDiff * 5);
	}

	for (let guard = 0; guard < 16; guard += 1) {
		const candidate = computeNextReminderLocalCandidate(base, repeatType, stepIndex);
		const candidateSec = Math.floor(candidate.getTime() / 1000);
		if (candidateSec > floorSec) {
			return candidateSec <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? candidateSec : null;
		}
		stepIndex += 1;
	}

	return null;
}

function advanceRepeatingReminder(reminder: PersonalReminder, afterSeconds: number): PersonalReminder | null {
	const startSec = normalizeCalendarUnixSeconds(reminder.startTimeSeconds);
	const seriesStartSec = getReminderSeriesStartSeconds(reminder);
	const floorSec = Math.max(startSec, normalizeCalendarUnixSeconds(afterSeconds));
	const nextStartSec = computeNextReminderOccurrenceSeconds(seriesStartSec, reminder.repeatType, floorSec);
	if (nextStartSec === null) return null;

	const rawEnd =
		reminder.endTimeSeconds !== undefined && reminder.endTimeSeconds !== null ? normalizeCalendarUnixSeconds(reminder.endTimeSeconds) : 0;
	const duration = rawEnd > startSec && rawEnd <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? rawEnd - startSec : 0;
	const nextEnd = duration > 0 && nextStartSec + duration <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? nextStartSec + duration : undefined;

	const { alertedAtSeconds: _alerted, endTimeSeconds: _oldEnd, ...rest } = reminder;
	return {
		...rest,
		startTimeSeconds: nextStartSec,
		originalStartTimeSeconds: seriesStartSec,
		...(nextEnd !== undefined ? { endTimeSeconds: nextEnd } : {})
	};
}

export function startOfLocalDaySeconds(unixSeconds: number): number {
	const norm = normalizeCalendarUnixSeconds(unixSeconds);
	if (norm <= 0) return 0;
	const d = new Date(norm * 1000);
	return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() / 1000);
}

function isPendingMissedAlert(reminder: PersonalReminder, startSec: number, nowSeconds: number): boolean {
	if (reminder.alertedAtSeconds !== undefined) return false;
	const createdBeforeStart = reminder.createdAtSeconds === 0 || startSec > reminder.createdAtSeconds;
	if (!createdBeforeStart) return false;
	return startSec <= nowSeconds && nowSeconds - startSec <= REMINDER_ALERT_GRACE_WINDOW_SECS;
}

function pruneExpiredReminders(
	reminders: PersonalReminder[],
	userId: string,
	nowSeconds: number
): { reminders: PersonalReminder[]; changed: boolean } {
	if (nowSeconds <= 0) return { reminders, changed: false };
	const cutoff = startOfLocalDaySeconds(nowSeconds);
	if (cutoff <= 0) return { reminders, changed: false };
	const next: PersonalReminder[] = [];
	let changed = false;
	for (const reminder of reminders) {
		if (reminder.userId !== userId) {
			next.push(reminder);
			continue;
		}
		const startSec = normalizeCalendarUnixSeconds(reminder.startTimeSeconds);
		if (startSec >= cutoff || isPendingMissedAlert(reminder, startSec, nowSeconds)) {
			next.push(reminder);
			continue;
		}
		changed = true;
		const advanced = advanceRepeatingReminder(reminder, nowSeconds);
		if (advanced) {
			next.push(advanced);
		}
	}
	return { reminders: next, changed };
}

export function upsertPersonalReminderInList(
	reminders: ReadonlyArray<PersonalReminder>,
	input: NewPersonalReminder,
	nowSeconds: number = Math.floor(Date.now() / 1000)
): { reminders: PersonalReminder[]; reminder: PersonalReminder; created: boolean } | null {
	const userId = isValidEntityId(input.userId) ? input.userId.trim() : '';
	const title = sanitizeReminderTitle(input.title);
	const note = sanitizeReminderNote(input.note);
	const startTimeSeconds = normalizeCalendarUnixSeconds(input.startTimeSeconds);

	if (!userId || !title || startTimeSeconds < 1 || startTimeSeconds > MAX_VALID_REMINDER_TIMESTAMP_SECS) {
		return null;
	}

	let { reminders: next } = pruneExpiredReminders([...reminders], userId, nowSeconds);
	const channelId = normalizeOptionalEntityId(input.channelId);
	const messageId = normalizeOptionalEntityId(input.messageId);

	if (channelId && messageId) {
		const existing = next.find((reminder) => reminder.userId === userId && reminder.channelId === channelId && reminder.messageId === messageId);
		if (existing) {
			return {
				reminders: sortRemindersAscending(next),
				reminder: existing,
				created: false
			};
		}
	}

	while (next.filter((reminder) => reminder.userId === userId).length >= MAX_PERSONAL_REMINDERS_PER_USER) {
		let evictIdx = -1;

		if (nowSeconds > 0) {
			let bestStart = Number.POSITIVE_INFINITY;
			let bestId = Number.POSITIVE_INFINITY;
			for (let i = 0; i < next.length; i += 1) {
				const r = next[i];
				if (r.userId !== userId) continue;
				const rStart = normalizeCalendarUnixSeconds(r.startTimeSeconds);
				if (rStart <= nowSeconds && (rStart < bestStart || (rStart === bestStart && r.id < bestId))) {
					bestStart = rStart;
					bestId = r.id;
					evictIdx = i;
				}
			}
		}

		if (evictIdx === -1) {
			let bestCreated = Number.POSITIVE_INFINITY;
			let bestId = Number.POSITIVE_INFINITY;
			for (let i = 0; i < next.length; i += 1) {
				const r = next[i];
				if (r.userId !== userId) continue;
				if (r.createdAtSeconds < bestCreated || (r.createdAtSeconds === bestCreated && r.id < bestId)) {
					bestCreated = r.createdAtSeconds;
					bestId = r.id;
					evictIdx = i;
				}
			}
		}

		if (evictIdx === -1) break;
		next.splice(evictIdx, 1);
	}

	const nextId = next.reduce((maxId, reminder) => Math.max(maxId, reminder.id), 0) + 1;
	const rawEnd = input.endTimeSeconds !== undefined && input.endTimeSeconds !== null ? normalizeCalendarUnixSeconds(input.endTimeSeconds) : 0;
	const endTimeSeconds = rawEnd > startTimeSeconds && rawEnd <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? rawEnd : undefined;
	const repeatType = normalizeReminderRepeatType(input.repeatType);

	const reminder: PersonalReminder = {
		id: nextId,
		userId,
		title,
		note,
		startTimeSeconds,
		...(endTimeSeconds !== undefined ? { endTimeSeconds } : {}),
		...(repeatType !== undefined ? { repeatType } : {}),
		...(channelId ? { channelId } : {}),
		...(messageId ? { messageId } : {}),
		createdAtSeconds: nowSeconds
	};

	next.push(reminder);
	next = sortRemindersAscending(next);

	return {
		reminders: next,
		reminder,
		created: true
	};
}

function isSameLocalDate(aSec: number, bSec: number): boolean {
	const a = new Date(aSec * 1000);
	const b = new Date(bSec * 1000);
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function updatePersonalReminderInList(
	reminders: ReadonlyArray<PersonalReminder>,
	input: UpdatePersonalReminder
): { reminders: PersonalReminder[]; reminder: PersonalReminder } | null {
	const userId = isValidEntityId(input.userId) ? input.userId.trim() : '';
	if (!userId || !Number.isInteger(input.reminderId) || input.reminderId <= 0) {
		return null;
	}
	const title = sanitizeReminderTitle(input.title);
	const note = sanitizeReminderNote(input.note);
	const startTimeSeconds = normalizeCalendarUnixSeconds(input.startTimeSeconds);
	if (!title || startTimeSeconds < 1 || startTimeSeconds > MAX_VALID_REMINDER_TIMESTAMP_SECS) {
		return null;
	}

	const idx = reminders.findIndex((reminder) => reminder.userId === userId && reminder.id === input.reminderId);
	if (idx === -1) {
		return null;
	}

	const existing = reminders[idx];
	const rawEnd = input.endTimeSeconds !== undefined && input.endTimeSeconds !== null ? normalizeCalendarUnixSeconds(input.endTimeSeconds) : 0;
	const endTimeSeconds = rawEnd > startTimeSeconds && rawEnd <= MAX_VALID_REMINDER_TIMESTAMP_SECS ? rawEnd : undefined;
	const repeatType = normalizeReminderRepeatType(input.repeatType);

	const prevStartSec = normalizeCalendarUnixSeconds(existing.startTimeSeconds);
	let originalStartTimeSeconds: number | undefined;
	if (
		repeatType !== undefined &&
		existing.repeatType === repeatType &&
		existing.originalStartTimeSeconds !== undefined &&
		isSameLocalDate(prevStartSec, startTimeSeconds)
	) {
		const prevOrigSec = normalizeCalendarUnixSeconds(existing.originalStartTimeSeconds);
		if (prevOrigSec >= 1) {
			if (startTimeSeconds === prevStartSec) {
				if (prevOrigSec <= startTimeSeconds) {
					originalStartTimeSeconds = prevOrigSec;
				}
			} else {
				const origDate = new Date(prevOrigSec * 1000);
				const newDate = new Date(startTimeSeconds * 1000);
				const adjustedOrigSec = Math.floor(
					new Date(
						origDate.getFullYear(),
						origDate.getMonth(),
						origDate.getDate(),
						newDate.getHours(),
						newDate.getMinutes(),
						newDate.getSeconds(),
						0
					).getTime() / 1000
				);
				if (adjustedOrigSec >= 1 && adjustedOrigSec <= startTimeSeconds) {
					originalStartTimeSeconds = adjustedOrigSec;
				}
			}
		}
	}

	const updated: PersonalReminder = {
		id: existing.id,
		userId: existing.userId,
		title,
		note,
		startTimeSeconds,
		...(originalStartTimeSeconds !== undefined ? { originalStartTimeSeconds } : {}),
		...(endTimeSeconds !== undefined ? { endTimeSeconds } : {}),
		...(repeatType !== undefined ? { repeatType } : {}),
		...(existing.channelId ? { channelId: existing.channelId } : {}),
		...(existing.messageId ? { messageId: existing.messageId } : {}),
		createdAtSeconds: existing.createdAtSeconds
	};

	const next = [...reminders];
	next[idx] = updated;
	return {
		reminders: sortRemindersAscending(next),
		reminder: updated
	};
}

export const personalRemindersSlice = createSlice({
	name: PERSONAL_REMINDERS_FEATURE_KEY,
	initialState: initialPersonalRemindersState,
	reducers: {
		loadPersonalReminders: (state, action: PayloadAction<{ userId: string; nowSeconds?: number; force?: boolean }>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId)) return;
			const userId = rawUserId.trim();
			const nowSeconds = action.payload.nowSeconds ?? Math.floor(Date.now() / 1000);
			if (!action.payload.force && state.byUserId[userId] !== undefined) {
				const { reminders: prunedReminders, changed } = pruneExpiredReminders([...state.byUserId[userId]], userId, nowSeconds);
				if (changed) {
					const pruned = sortRemindersAscending(prunedReminders);
					state.byUserId[userId] = pruned;
					writePersonalRemindersToStorage(userId, pruned);
				}
				return;
			}
			const stored = readPersonalRemindersFromStorage(userId);
			const { reminders: prunedReminders, changed } = pruneExpiredReminders(stored, userId, nowSeconds);
			const pruned = sortRemindersAscending(prunedReminders);
			state.byUserId[userId] = pruned;
			if (changed) {
				writePersonalRemindersToStorage(userId, pruned);
			}
		},
		upsertPersonalReminder: (state, action: PayloadAction<NewPersonalReminder & { nowSeconds?: number }>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId)) return;
			const userId = rawUserId.trim();
			const nowSeconds = action.payload.nowSeconds ?? Math.floor(Date.now() / 1000);
			const current = readPersonalRemindersFromStorageOrNull(userId) ?? state.byUserId[userId] ?? [];
			const result = upsertPersonalReminderInList(current, action.payload, nowSeconds);
			if (!result) return;
			state.byUserId[userId] = result.reminders;
			writePersonalRemindersToStorage(userId, result.reminders);
		},
		updatePersonalReminder: (state, action: PayloadAction<UpdatePersonalReminder>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId)) return;
			const userId = rawUserId.trim();
			const current = readPersonalRemindersFromStorageOrNull(userId) ?? state.byUserId[userId] ?? [];
			const result = updatePersonalReminderInList(current, action.payload);
			if (!result) return;
			state.byUserId[userId] = result.reminders;
			writePersonalRemindersToStorage(userId, result.reminders);
		},
		removePersonalReminder: (state, action: PayloadAction<{ userId: string; reminderId: number }>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId)) return;
			const userId = rawUserId.trim();
			const current = readPersonalRemindersFromStorageOrNull(userId) ?? state.byUserId[userId] ?? [];
			const next = current.filter((reminder) => !(reminder.userId === userId && reminder.id === action.payload.reminderId));
			state.byUserId[userId] = next;
			writePersonalRemindersToStorage(userId, next);
		},
		markPersonalRemindersAlerted: (state, action: PayloadAction<{ userId: string; reminderIds: number[]; alertedAtSeconds?: number }>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId) || !Array.isArray(action.payload.reminderIds) || action.payload.reminderIds.length === 0) {
				return;
			}
			const userId = rawUserId.trim();
			const idSet = new Set(action.payload.reminderIds);
			const rawAlertedAt = action.payload.alertedAtSeconds ?? Math.floor(Date.now() / 1000);
			const alertedAtSeconds = normalizeCalendarUnixSeconds(rawAlertedAt) || Math.max(1, Math.floor(Date.now() / 1000));
			const current = readPersonalRemindersFromStorageOrNull(userId) ?? state.byUserId[userId] ?? [];
			let changed = false;
			const next: PersonalReminder[] = [];
			for (const reminder of current) {
				if (reminder.userId === userId && idSet.has(reminder.id)) {
					const startSec = normalizeCalendarUnixSeconds(reminder.startTimeSeconds);
					const seriesStartSec = getReminderSeriesStartSeconds(reminder);
					const nextStartSec = computeNextReminderOccurrenceSeconds(seriesStartSec, reminder.repeatType, alertedAtSeconds);
					if (nextStartSec !== null) {
						if (startSec <= alertedAtSeconds) {
							const advanced = advanceRepeatingReminder(reminder, alertedAtSeconds);
							if (advanced) {
								next.push(advanced);
								changed = true;
								continue;
							}
						} else {
							next.push(reminder);
							continue;
						}
					}
					if (reminder.alertedAtSeconds === undefined) {
						changed = true;
						next.push({ ...reminder, alertedAtSeconds });
						continue;
					}
				}
				next.push(reminder);
			}
			const { reminders: prunedReminders, changed: prunedChanged } = pruneExpiredReminders(next, userId, alertedAtSeconds);
			const sorted = sortRemindersAscending(prunedReminders);
			state.byUserId[userId] = sorted;
			if (changed || prunedChanged) {
				writePersonalRemindersToStorage(userId, sorted);
			}
		},
		clearPersonalRemindersForUser: (state, action: PayloadAction<{ userId: string }>) => {
			const rawUserId = action.payload?.userId;
			if (!isValidEntityId(rawUserId)) return;
			const userId = rawUserId.trim();
			delete state.byUserId[userId];
			clearPersonalRemindersForUserFromStorage(userId);
		}
	},
	extraReducers: (builder) => {
		builder.addCase('auth/setLogout', () => initialPersonalRemindersState).addCase('auth/resetSession', () => initialPersonalRemindersState);
	}
});

export const personalRemindersReducer = personalRemindersSlice.reducer;
export const personalRemindersActions = personalRemindersSlice.actions;

export const getPersonalRemindersState = (rootState: { [PERSONAL_REMINDERS_FEATURE_KEY]?: PersonalRemindersState }): PersonalRemindersState =>
	rootState?.[PERSONAL_REMINDERS_FEATURE_KEY] ?? initialPersonalRemindersState;

export const selectPersonalRemindersByUserId = (
	rootState: { [PERSONAL_REMINDERS_FEATURE_KEY]?: PersonalRemindersState },
	userId: string | undefined | null
): PersonalReminder[] => {
	if (!isValidEntityId(userId)) return EMPTY_REMINDERS;
	return getPersonalRemindersState(rootState).byUserId[userId.trim()] ?? EMPTY_REMINDERS;
};

export const selectPersonalReminderForMessage = (
	rootState: { [PERSONAL_REMINDERS_FEATURE_KEY]?: PersonalRemindersState },
	userId: string | undefined | null,
	channelId: string | undefined | null,
	messageId: string | undefined | null
): PersonalReminder | undefined => {
	const uid = isValidEntityId(userId) ? userId.trim() : undefined;
	const cid = normalizeOptionalEntityId(channelId);
	const mid = normalizeOptionalEntityId(messageId);
	if (!uid || !cid || !mid) return undefined;
	return selectPersonalRemindersByUserId(rootState, uid).find((reminder) => reminder.channelId === cid && reminder.messageId === mid);
};
