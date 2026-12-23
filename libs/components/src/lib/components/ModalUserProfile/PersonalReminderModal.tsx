import type { PersonalReminder } from '@mezon/store';
import { personalRemindersActions, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { displayCalendarTitle, formatReminderDateTime, generateE2eId, getReminderRepeatKey } from '@mezon/utils';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import ModalLayout from '../Modal';

export type PersonalReminderModalProps = {
	reminder: PersonalReminder;
	onClose: () => void;
	onDeleted?: () => void;
};

const PersonalReminderModal = ({ reminder, onClose, onDeleted }: PersonalReminderModalProps) => {
	const { t, i18n } = useTranslation('message');
	const dispatch = useAppDispatch();

	const nowSeconds = Math.floor(Date.now() / 1000);
	const isUpcoming = reminder.startTimeSeconds > nowSeconds;
	const title = displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle'));
	const formattedDateTime = formatReminderDateTime(
		reminder.startTimeSeconds,
		reminder.endTimeSeconds,
		{
			today: t('calendarEvent.today'),
			tomorrow: t('calendarEvent.tomorrow'),
			yesterday: t('calendarEvent.yesterday')
		},
		i18n.language
	);
	const repeatKey = getReminderRepeatKey(reminder.repeatType);

	const handleDelete = useCallback(() => {
		dispatch(
			personalRemindersActions.removePersonalReminder({
				userId: reminder.userId,
				reminderId: reminder.id
			})
		);
		toast.info(t('calendarEvent.reminderDeletedToast'));
		onDeleted?.();
		onClose();
	}, [dispatch, onClose, onDeleted, reminder.id, reminder.userId, t]);

	return (
		<ModalLayout onClose={onClose}>
			<div
				data-mz-portal-modal="true"
				data-e2e={generateE2eId('short_profile.modal.personal_reminder')}
				className="mz-glass-elevated bg-theme-setting-primary rounded-xl border border-theme-primary w-[92%] max-w-[440px] p-5 text-theme-primary shadow-xl"
			>
				<div className="flex items-start justify-between gap-3">
					<div className="flex items-start gap-2.5 min-w-0">
						<div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
							<MezonIcon icon={MzIcons20.mzBell} className="text-primary" />
						</div>
						<div className="min-w-0">
							<p className="text-[11px] font-semibold uppercase tracking-wide text-theme-primary opacity-70">
								{t('calendarEvent.reminderTitle')}
							</p>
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
		</ModalLayout>
	);
};

export default PersonalReminderModal;
