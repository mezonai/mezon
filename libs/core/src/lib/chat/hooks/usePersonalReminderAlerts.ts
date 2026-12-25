import type { PersonalReminder } from '@mezon/store';
import {
	REMINDER_ALERT_GRACE_WINDOW_SECS,
	computeNextReminderOccurrenceSeconds,
	getPersonalRemindersStorageKey,
	getReminderSeriesStartSeconds,
	personalRemindersActions,
	readPersonalRemindersFromStorageOrNull,
	selectAllAccount,
	selectPersonalRemindersByUserId,
	toastActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { displayCalendarTitle, normalizeCalendarUnixSeconds } from '@mezon/utils';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { showBrowserNotification } from '../utils/showBrowserNotification';

const MAX_SETTIMEOUT_MS = 2_000_000_000;

export function usePersonalReminderAlerts() {
	const { t } = useTranslation('message');
	const dispatch = useAppDispatch();
	const account = useAppSelector(selectAllAccount);
	const userId = account?.user?.id || '';
	const reminders = useAppSelector((state) => selectPersonalRemindersByUserId(state, userId));
	const alertedKeysRef = useRef<Set<string>>(new Set());

	useEffect(() => {
		alertedKeysRef.current.clear();
	}, [userId]);

	useEffect(() => {
		if (!userId || userId === '0') return;
		dispatch(personalRemindersActions.loadPersonalReminders({ userId }));

		if (typeof window === 'undefined') return;
		const storageKey = getPersonalRemindersStorageKey(userId);
		const handleStorage = (event: StorageEvent) => {
			if (event.key === storageKey || event.key === null) {
				dispatch(personalRemindersActions.loadPersonalReminders({ userId, force: true }));
			}
		};
		window.addEventListener('storage', handleStorage);
		return () => {
			window.removeEventListener('storage', handleStorage);
		};
	}, [dispatch, userId]);

	useEffect(() => {
		if (!userId || userId === '0') return;

		let timer: ReturnType<typeof setTimeout> | undefined;

		const evaluateAndSchedule = () => {
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}

			const nowMs = Date.now();
			const nowSeconds = Math.floor(nowMs / 1000);
			const latest = readPersonalRemindersFromStorageOrNull(userId) ?? reminders;

			const idsToMark: number[] = [];
			const toAlert: PersonalReminder[] = [];
			let nextStartSec: number | null = null;

			for (const reminder of latest) {
				if (reminder.userId !== userId) {
					continue;
				}
				const startSec = normalizeCalendarUnixSeconds(reminder.startTimeSeconds);
				if (startSec <= 0) continue;

				const seriesStartSec = getReminderSeriesStartSeconds(reminder);
				const nextRepeatSec =
					startSec <= nowSeconds ? computeNextReminderOccurrenceSeconds(seriesStartSec, reminder.repeatType, nowSeconds) : null;

				if (reminder.alertedAtSeconds !== undefined) {
					if (nextRepeatSec !== null) {
						const sessionKey = `${userId}:${reminder.id}:${startSec}:${reminder.createdAtSeconds}`;
						if (!alertedKeysRef.current.has(sessionKey)) {
							alertedKeysRef.current.add(sessionKey);
							idsToMark.push(reminder.id);
						}
						if (nextStartSec === null || nextRepeatSec < nextStartSec) {
							nextStartSec = nextRepeatSec;
						}
					}
					continue;
				}

				if (startSec <= nowSeconds) {
					const sessionKey = `${userId}:${reminder.id}:${startSec}:${reminder.createdAtSeconds}`;
					if (!alertedKeysRef.current.has(sessionKey)) {
						alertedKeysRef.current.add(sessionKey);
						idsToMark.push(reminder.id);
						const createdBeforeStart = reminder.createdAtSeconds === 0 || startSec > reminder.createdAtSeconds;
						const withinGraceWindow = nowSeconds - startSec <= REMINDER_ALERT_GRACE_WINDOW_SECS;
						if (createdBeforeStart && withinGraceWindow) {
							toAlert.push(reminder);
						}
					}
					if (nextRepeatSec !== null && (nextStartSec === null || nextRepeatSec < nextStartSec)) {
						nextStartSec = nextRepeatSec;
					}
				} else if (nextStartSec === null || startSec < nextStartSec) {
					nextStartSec = startSec;
				}
			}

			if (idsToMark.length > 0) {
				dispatch(
					personalRemindersActions.markPersonalRemindersAlerted({
						userId,
						reminderIds: idsToMark,
						alertedAtSeconds: nowSeconds
					})
				);
			}

			for (const reminder of toAlert) {
				const title = displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle'));
				const alertId = `personal-reminder-${userId}-${reminder.id}`;
				dispatch(
					toastActions.addToast({
						id: alertId,
						message: t('calendarEvent.reminderAlertToast', { title }),
						type: 'info',
						autoClose: 10000
					})
				);
				const trimmedNote = reminder.note?.trim();
				const body = trimmedNote && trimmedNote !== title ? `${title} — ${trimmedNote}` : title;
				void showBrowserNotification(t('calendarEvent.reminderTitle'), {
					body,
					tag: alertId
				});
			}

			if (nextStartSec !== null) {
				const delayMs = Math.min(Math.max(nextStartSec * 1000 - Date.now(), 0), MAX_SETTIMEOUT_MS);
				timer = setTimeout(evaluateAndSchedule, delayMs);
			}
		};

		evaluateAndSchedule();

		const handleVisibilityChange = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
				evaluateAndSchedule();
			}
		};
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', handleVisibilityChange);
		}
		if (typeof window !== 'undefined') {
			window.addEventListener('focus', evaluateAndSchedule);
		}

		return () => {
			if (timer !== undefined) {
				clearTimeout(timer);
			}
			if (typeof document !== 'undefined') {
				document.removeEventListener('visibilitychange', handleVisibilityChange);
			}
			if (typeof window !== 'undefined') {
				window.removeEventListener('focus', evaluateAndSchedule);
			}
		};
	}, [dispatch, reminders, t, userId]);
}
