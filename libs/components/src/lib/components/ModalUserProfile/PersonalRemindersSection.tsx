import type { PersonalReminder } from '@mezon/store';
import { personalRemindersActions, selectPersonalRemindersByUserId, useAppDispatch, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { displayCalendarTitle, formatCalendarButtonTime, generateE2eId } from '@mezon/utils';
import type { MutableRefObject } from 'react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import PersonalReminderModal from './PersonalReminderModal';

export type PersonalRemindersSectionProps = {
	userId: string;
	modalRef: MutableRefObject<boolean>;
};

const PersonalRemindersSection = ({ userId, modalRef }: PersonalRemindersSectionProps) => {
	const { t, i18n } = useTranslation('message');
	const dispatch = useAppDispatch();

	useEffect(() => {
		if (userId && userId !== '0') {
			dispatch(personalRemindersActions.loadPersonalReminders({ userId }));
		}
	}, [dispatch, userId]);

	const reminders = useAppSelector((state) => selectPersonalRemindersByUserId(state, userId));

	const [selectedReminder, setSelectedReminder] = useState<PersonalReminder | null>(null);
	const selectedReminderRef = useRef<PersonalReminder | null>(null);
	const closeReminderModalRef = useRef<() => void>(() => undefined);

	const handleCloseReminderModal = useCallback(() => {
		selectedReminderRef.current = null;
		setSelectedReminder(null);
		closeReminderModalRef.current();
		setTimeout(() => {
			modalRef.current = false;
		}, 0);
	}, [modalRef]);

	const [openReminderModal, closeReminderModal] = useModal(() => {
		const activeReminder = selectedReminder ?? selectedReminderRef.current;
		if (!activeReminder) return null;
		return <PersonalReminderModal reminder={activeReminder} onClose={handleCloseReminderModal} />;
	}, [selectedReminder, handleCloseReminderModal]);

	closeReminderModalRef.current = closeReminderModal;

	useEffect(() => {
		return () => {
			closeReminderModalRef.current();
			modalRef.current = false;
		};
	}, [modalRef]);

	const handleOpenReminder = useCallback(
		(reminder: PersonalReminder) => {
			modalRef.current = true;
			selectedReminderRef.current = reminder;
			setSelectedReminder(reminder);
			openReminderModal();
		},
		[modalRef, openReminderModal]
	);

	if (!userId || userId === '0' || reminders.length === 0) {
		return null;
	}

	const nowSeconds = Math.floor(Date.now() / 1000);
	const dateLabels = {
		today: t('calendarEvent.today'),
		tomorrow: t('calendarEvent.tomorrow'),
		yesterday: t('calendarEvent.yesterday')
	};

	return (
		<div className="mt-2 pt-2 border-t border-theme-primary" data-e2e={generateE2eId('short_profile.personal_reminders')}>
			<div className="mb-1.5 flex items-center gap-1.5 px-1">
				<MezonIcon icon={MzIcons16.mzBell} className="text-primary shrink-0" />
				<span className="text-xs font-semibold uppercase tracking-wide text-theme-primary">
					{t('calendarEvent.reminders')} ({reminders.length})
				</span>
			</div>
			<div className="max-h-[140px] overflow-y-auto thread-scroll flex flex-col gap-1 pr-0.5">
				{reminders.map((reminder) => {
					const isUpcoming = reminder.startTimeSeconds > nowSeconds;
					const title = displayCalendarTitle(reminder.title, t('calendarEvent.defaultTitle'));
					const timeSummary = formatCalendarButtonTime(reminder.startTimeSeconds, dateLabels, i18n.language);

					return (
						<button
							key={reminder.id}
							type="button"
							onClick={() => handleOpenReminder(reminder)}
							data-e2e={generateE2eId('short_profile.personal_reminders.item')}
							className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left bg-theme-input/50 hover:bg-item-hover transition-colors cursor-pointer group"
						>
							<div className="flex items-center gap-2 min-w-0 flex-1">
								<MezonIcon
									icon={MzIcons16.mzBell}
									className={`shrink-0 ${isUpcoming ? 'text-primary' : 'text-[var(--mz-icon)] opacity-50'}`}
								/>
								<span className="truncate text-xs font-medium text-theme-primary-active">{title}</span>
							</div>
							<div className="flex items-center gap-1 shrink-0">
								<span className="text-[11px] text-theme-primary opacity-75">{timeSummary}</span>
								<MezonIcon
									icon={MzIcons16.mzChevronRight}
									className="text-[var(--mz-icon)] opacity-60 group-hover:opacity-100 shrink-0"
								/>
							</div>
						</button>
					);
				})}
			</div>
		</div>
	);
};

export default memo(PersonalRemindersSection);
