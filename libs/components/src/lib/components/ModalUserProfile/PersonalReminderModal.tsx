import type { NewPersonalReminder, PersonalReminder } from '@mezon/store';
import { personalRemindersActions, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { displayCalendarTitle, formatReminderDateTime, generateE2eId, getReminderRepeatKey, normalizeCalendarUnixSeconds } from '@mezon/utils';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import ModalLayout from '../Modal';

const MAX_TITLE_CHARS = 80;
const MAX_NOTE_CHARS = 500;

export function getDefaultCustomReminderSeconds(nowMs = Date.now()): number {
	const d = new Date(nowMs);
	if (d.getMinutes() >= 45) {
		d.setHours(d.getHours() + 2, 0, 0, 0);
	} else {
		d.setHours(d.getHours() + 1, 0, 0, 0);
	}
	return Math.floor(d.getTime() / 1000);
}

export function formatLocalDateInput(seconds: number): string {
	const norm = normalizeCalendarUnixSeconds(seconds);
	const d = new Date((norm > 0 ? norm : getDefaultCustomReminderSeconds()) * 1000);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function formatLocalTimeInput(seconds: number): string {
	const norm = normalizeCalendarUnixSeconds(seconds);
	const d = new Date((norm > 0 ? norm : getDefaultCustomReminderSeconds()) * 1000);
	const h = String(d.getHours()).padStart(2, '0');
	const min = String(d.getMinutes()).padStart(2, '0');
	return `${h}:${min}`;
}

export function parseLocalDateTimeInput(dateStr: string, timeStr: string): number | null {
	const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
	const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
	if (!dateMatch || !timeMatch) return null;
	const year = Number(dateMatch[1]);
	const month = Number(dateMatch[2]);
	const day = Number(dateMatch[3]);
	const hour = Number(timeMatch[1]);
	const minute = Number(timeMatch[2]);
	if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
		return null;
	}
	const d = new Date(year, month - 1, day, hour, minute, 0, 0);
	if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day || d.getHours() !== hour || d.getMinutes() !== minute) {
		return null;
	}
	return Math.floor(d.getTime() / 1000);
}

export type PersonalReminderModalProps =
	| {
			reminder: PersonalReminder;
			userId?: string;
			initialDraft?: Partial<NewPersonalReminder>;
			onClose: () => void;
			onDeleted?: () => void;
			onSaved?: () => void;
	  }
	| {
			reminder?: undefined;
			userId: string;
			initialDraft?: Partial<NewPersonalReminder>;
			onClose: () => void;
			onDeleted?: () => void;
			onSaved?: () => void;
	  };

function initialSecondsForModal(reminder?: PersonalReminder, initialDraft?: Partial<NewPersonalReminder>): number {
	const raw = reminder ? reminder.startTimeSeconds : initialDraft?.startTimeSeconds;
	const norm = normalizeCalendarUnixSeconds(raw);
	return norm > 0 ? norm : getDefaultCustomReminderSeconds();
}

function initialDurationSecondsForModal(
	startSeconds: number,
	reminder?: PersonalReminder,
	initialDraft?: Partial<NewPersonalReminder>
): number | undefined {
	const rawEnd = reminder ? reminder.endTimeSeconds : initialDraft?.endTimeSeconds;
	const normEnd = normalizeCalendarUnixSeconds(rawEnd);
	return normEnd > startSeconds ? normEnd - startSeconds : undefined;
}

const PersonalReminderModal = ({ reminder, userId, initialDraft, onClose, onDeleted, onSaved }: PersonalReminderModalProps) => {
	const { t, i18n } = useTranslation('message');
	const dispatch = useAppDispatch();

	const isCreateMode = !reminder;
	const [isEditing, setIsEditing] = useState(isCreateMode);

	const defaultStartSeconds = initialSecondsForModal(reminder, initialDraft);
	const initialTitle = reminder
		? displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle'))
		: initialDraft?.title
			? displayCalendarTitle(initialDraft.title, t('calendarEvent.defaultTitle'))
			: '';
	const initialNote = reminder ? reminder.note : (initialDraft?.note ?? '');
	const initialRepeat = reminder ? reminder.repeatType : initialDraft?.repeatType;

	const [draftTitle, setDraftTitle] = useState(initialTitle);
	const [draftDate, setDraftDate] = useState(() => formatLocalDateInput(defaultStartSeconds));
	const [draftTime, setDraftTime] = useState(() => formatLocalTimeInput(defaultStartSeconds));
	const [draftRepeat, setDraftRepeat] = useState<string>(() =>
		initialRepeat && [2, 3, 4, 5, 6].includes(initialRepeat) ? String(initialRepeat) : ''
	);
	const [draftNote, setDraftNote] = useState(initialNote);
	const [error, setError] = useState<string | null>(null);

	const resetDraftFromSource = useCallback(() => {
		const startSec = initialSecondsForModal(reminder, initialDraft);
		setDraftTitle(
			reminder
				? displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle'))
				: initialDraft?.title
					? displayCalendarTitle(initialDraft.title, t('calendarEvent.defaultTitle'))
					: ''
		);
		setDraftDate(formatLocalDateInput(startSec));
		setDraftTime(formatLocalTimeInput(startSec));
		const rep = reminder ? reminder.repeatType : initialDraft?.repeatType;
		setDraftRepeat(rep && [2, 3, 4, 5, 6].includes(rep) ? String(rep) : '');
		setDraftNote(reminder ? reminder.note : (initialDraft?.note ?? ''));
		setError(null);
	}, [initialDraft, reminder, t]);

	const sourceKey = reminder
		? `edit:${reminder.id}:${reminder.startTimeSeconds}:${reminder.title}:${reminder.note}:${reminder.repeatType ?? ''}`
		: `create:${userId ?? ''}:${initialDraft?.channelId ?? ''}:${initialDraft?.messageId ?? ''}:${initialDraft?.startTimeSeconds ?? ''}:${initialDraft?.title ?? ''}`;
	const prevSourceKeyRef = useRef(sourceKey);

	useEffect(() => {
		if (prevSourceKeyRef.current !== sourceKey) {
			prevSourceKeyRef.current = sourceKey;
			setIsEditing(!reminder);
			resetDraftFromSource();
		}
	}, [sourceKey, reminder, resetDraftFromSource]);

	const nowSeconds = Math.floor(Date.now() / 1000);
	const isUpcoming = (reminder?.startTimeSeconds ?? 0) > nowSeconds;
	const title = reminder ? displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle')) : '';
	const formattedDateTime = reminder
		? formatReminderDateTime(
				reminder.startTimeSeconds,
				reminder.endTimeSeconds,
				{
					today: t('calendarEvent.today'),
					tomorrow: t('calendarEvent.tomorrow'),
					yesterday: t('calendarEvent.yesterday')
				},
				i18n.language
			)
		: '';
	const repeatKey = reminder ? getReminderRepeatKey(reminder.repeatType) : undefined;

	const handleDelete = useCallback(() => {
		if (!reminder) return;
		dispatch(
			personalRemindersActions.removePersonalReminder({
				userId: reminder.userId,
				reminderId: reminder.id
			})
		);
		toast.info(t('calendarEvent.reminderDeletedToast'));
		onDeleted?.();
		onClose();
	}, [dispatch, onClose, onDeleted, reminder, t]);

	const handleCancelEdit = useCallback(() => {
		if (isCreateMode) {
			onClose();
		} else {
			resetDraftFromSource();
			setIsEditing(false);
		}
	}, [isCreateMode, onClose, resetDraftFromSource]);

	const handleSave = useCallback(
		(event?: FormEvent) => {
			event?.preventDefault();
			const trimmedTitle = draftTitle.trim();
			if (!trimmedTitle) {
				setError(t('calendarEvent.validationTitleRequired'));
				return;
			}
			const parsedStart = parseLocalDateTimeInput(draftDate, draftTime);
			const currentNow = Math.floor(Date.now() / 1000);
			if (parsedStart === null || parsedStart <= currentNow) {
				setError(t('calendarEvent.validationFutureTimeRequired'));
				return;
			}

			const durationSeconds = initialDurationSecondsForModal(initialSecondsForModal(reminder, initialDraft), reminder, initialDraft);
			const nextEndSeconds = durationSeconds ? parsedStart + durationSeconds : undefined;
			const nextRepeat = draftRepeat ? Number(draftRepeat) : undefined;

			if (isCreateMode) {
				const targetUserId = userId || initialDraft?.userId || '';
				if (!targetUserId || targetUserId === '0') return;
				dispatch(
					personalRemindersActions.upsertPersonalReminder({
						userId: targetUserId,
						title: trimmedTitle,
						note: draftNote,
						startTimeSeconds: parsedStart,
						...(nextEndSeconds !== undefined ? { endTimeSeconds: nextEndSeconds } : {}),
						...(nextRepeat !== undefined ? { repeatType: nextRepeat } : {}),
						...(initialDraft?.channelId ? { channelId: initialDraft.channelId } : {}),
						...(initialDraft?.messageId ? { messageId: initialDraft.messageId } : {})
					})
				);
				if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
					void Promise.resolve(Notification.requestPermission()).catch(() => undefined);
				}
				toast.success(t('calendarEvent.reminderSavedToast'));
				onSaved?.();
				onClose();
			} else if (reminder) {
				dispatch(
					personalRemindersActions.updatePersonalReminder({
						userId: reminder.userId,
						reminderId: reminder.id,
						title: trimmedTitle,
						note: draftNote,
						startTimeSeconds: parsedStart,
						endTimeSeconds: nextEndSeconds ?? null,
						repeatType: nextRepeat ?? null
					})
				);
				toast.success(t('calendarEvent.reminderUpdatedToast'));
				onSaved?.();
				onClose();
			}
		},
		[dispatch, draftDate, draftNote, draftRepeat, draftTime, draftTitle, initialDraft, isCreateMode, onClose, onSaved, reminder, t, userId]
	);

	const headerTitle = isCreateMode
		? t('calendarEvent.newReminder')
		: isEditing
			? t('calendarEvent.editReminderTitle')
			: t('calendarEvent.reminderTitle');

	return (
		<ModalLayout onClose={onClose}>
			<div
				data-mz-portal-modal="true"
				data-e2e={generateE2eId('short_profile.modal.personal_reminder')}
				className="mz-glass-elevated bg-theme-setting-primary rounded-xl border border-theme-primary w-[92%] max-w-[440px] p-5 text-theme-primary shadow-xl"
			>
				{!isEditing && reminder ? (
					<>
						<div className="flex items-start justify-between gap-3">
							<div className="flex items-start gap-2.5 min-w-0">
								<div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
									<MezonIcon icon={MzIcons20.mzBell} className="text-primary" />
								</div>
								<div className="min-w-0">
									<p className="text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-70">{headerTitle}</p>
									<h3 className="text-base font-semibold text-theme-primary-active break-words">{title}</h3>
								</div>
							</div>
							<span
								className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
									isUpcoming ? 'bg-emerald-500/15 text-emerald-500' : 'bg-theme-input text-theme-primary opacity-75'
								}`}
							>
								{isUpcoming ? t('calendarEvent.upcoming') : t('calendarEvent.past')}
							</span>
						</div>

						<div className="mt-4 flex flex-col gap-3">
							<div className="rounded-lg border border-theme-primary bg-item-theme px-3 py-2.5">
								<p className="text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-70">
									{t('calendarEvent.dateTime')}
								</p>
								<div className="mt-1 flex items-center gap-2 text-sm text-theme-primary-active">
									<MezonIcon icon={MzIcons16.mzClock} className="text-[var(--mz-icon)] shrink-0" />
									<span>{formattedDateTime}</span>
								</div>
								{repeatKey && (
									<div className="mt-1.5 inline-flex items-center gap-1.5 rounded bg-theme-input px-2 py-0.5 text-xs font-medium text-theme-primary">
										<MezonIcon icon={MzIcons16.mzCalendar} className="text-[var(--mz-icon)] shrink-0" />
										<span>{t(repeatKey)}</span>
									</div>
								)}
							</div>

							{reminder.note?.trim() ? (
								<div>
									<p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-70">
										{t('calendarEvent.details')}
									</p>
									<div className="max-h-[160px] overflow-y-auto thread-scroll rounded-lg border border-theme-primary bg-theme-input p-3 text-sm text-theme-primary whitespace-pre-wrap break-words">
										{reminder.note}
									</div>
								</div>
							) : null}
						</div>

						<div className="mt-5 flex items-center justify-between gap-2">
							<button
								type="button"
								onClick={handleDelete}
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.button.delete')}
								className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-[#F23F43] hover:bg-[#F23F43]/10 transition-colors cursor-pointer"
							>
								<MezonIcon icon={MzIcons16.mzTrash} className="text-[#F23F43]" />
								<span>{t('calendarEvent.deleteReminder')}</span>
							</button>
							<div className="flex items-center gap-2">
								<button
									type="button"
									onClick={() => {
										resetDraftFromSource();
										setIsEditing(true);
									}}
									data-e2e={generateE2eId('short_profile.modal.personal_reminder.button.edit')}
									className="inline-flex items-center gap-1.5 rounded-lg border border-theme-primary bg-item-theme px-3 py-2 text-sm font-medium text-theme-primary-active hover:bg-item-hover transition-colors cursor-pointer"
								>
									<MezonIcon icon={MzIcons16.mzEdit} className="text-[var(--mz-icon)]" />
									<span>{t('calendarEvent.editReminder')}</span>
								</button>
								<button
									type="button"
									onClick={onClose}
									data-e2e={generateE2eId('short_profile.modal.personal_reminder.button.close')}
									className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity cursor-pointer"
								>
									{t('calendarEvent.close')}
								</button>
							</div>
						</div>
					</>
				) : (
					<form onSubmit={handleSave} className="flex flex-col gap-3">
						<div className="flex items-center gap-2.5">
							<div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
								<MezonIcon icon={MzIcons20.mzBell} className="text-primary" />
							</div>
							<h3 className="text-base font-semibold text-theme-primary-active">{headerTitle}</h3>
						</div>

						<div>
							<label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-75">
								{t('calendarEvent.titleLabel')}
							</label>
							<input
								type="text"
								maxLength={MAX_TITLE_CHARS}
								value={draftTitle}
								onChange={(e) => {
									setDraftTitle(e.target.value);
									if (error) setError(null);
								}}
								placeholder={t('calendarEvent.titlePlaceholder')}
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.input.title')}
								className="w-full rounded-lg border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none focus:border-primary"
							/>
						</div>

						<div className="grid grid-cols-2 gap-2.5">
							<div>
								<label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-75">
									{t('calendarEvent.dateLabel')}
								</label>
								<input
									type="date"
									value={draftDate}
									min={formatLocalDateInput(nowSeconds)}
									onChange={(e) => {
										setDraftDate(e.target.value);
										if (error) setError(null);
									}}
									data-e2e={generateE2eId('short_profile.modal.personal_reminder.input.date')}
									className="w-full rounded-lg border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none focus:border-primary"
								/>
							</div>
							<div>
								<label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-75">
									{t('calendarEvent.timeLabel')}
								</label>
								<input
									type="time"
									value={draftTime}
									onChange={(e) => {
										setDraftTime(e.target.value);
										if (error) setError(null);
									}}
									data-e2e={generateE2eId('short_profile.modal.personal_reminder.input.time')}
									className="w-full rounded-lg border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none focus:border-primary"
								/>
							</div>
						</div>

						<div>
							<label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-75">
								{t('calendarEvent.repeatLabel')}
							</label>
							<select
								value={draftRepeat}
								onChange={(e) => setDraftRepeat(e.target.value)}
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.input.repeat')}
								className="w-full rounded-lg border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none focus:border-primary"
							>
								<option value="">{t('calendarEvent.repeatNone')}</option>
								<option value="2">{t('calendarEvent.repeat.weekly')}</option>
								<option value="3">{t('calendarEvent.repeat.biweekly')}</option>
								<option value="4">{t('calendarEvent.repeat.monthly')}</option>
								<option value="5">{t('calendarEvent.repeat.annually')}</option>
								<option value="6">{t('calendarEvent.repeat.everyWeekday')}</option>
							</select>
						</div>

						<div>
							<label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-75">
								{t('calendarEvent.details')}
							</label>
							<textarea
								rows={3}
								maxLength={MAX_NOTE_CHARS}
								value={draftNote}
								onChange={(e) => setDraftNote(e.target.value)}
								placeholder={t('calendarEvent.notePlaceholder')}
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.input.note')}
								className="w-full resize-none rounded-lg border border-theme-primary bg-theme-input px-3 py-2 text-sm text-theme-primary-active outline-none focus:border-primary"
							/>
						</div>

						{error ? (
							<p data-e2e={generateE2eId('short_profile.modal.personal_reminder.error')} className="text-xs font-medium text-[#F23F43]">
								{error}
							</p>
						) : null}

						<div className="mt-2 flex items-center justify-end gap-2">
							<button
								type="button"
								onClick={handleCancelEdit}
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.button.cancel')}
								className="rounded-lg border border-theme-primary bg-item-theme px-4 py-2 text-sm font-medium text-theme-primary-active hover:bg-item-hover transition-colors cursor-pointer"
							>
								{t('calendarEvent.cancel')}
							</button>
							<button
								type="submit"
								data-e2e={generateE2eId('short_profile.modal.personal_reminder.button.save')}
								className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 transition-opacity cursor-pointer"
							>
								{t('calendarEvent.saveReminder')}
							</button>
						</div>
					</form>
				)}
			</div>
		</ModalLayout>
	);
};

export default PersonalReminderModal;
