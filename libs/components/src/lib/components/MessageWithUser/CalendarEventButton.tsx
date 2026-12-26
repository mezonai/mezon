import type { MessagesEntity } from '@mezon/store';
import {
	personalRemindersActions,
	selectAllAccount,
	selectCurrentClanId,
	selectPersonalReminderForMessage,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { TypeMessage, displayCalendarTitle, formatCalendarButtonTime, generateE2eId, isRealClanId, parseCalendarEventMetadata } from '@mezon/utils';
import { safeJSONParse } from 'mezon-js';
import type { MouseEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import type { ModalCreatePrefill } from '../ChannelList/EventChannelModal/ModalCreate';
import ModalCreate from '../ChannelList/EventChannelModal/ModalCreate';
import ModalLayout from '../Modal';
import PersonalReminderModal from '../ModalUserProfile/PersonalReminderModal';

export type CalendarEventButtonProps = {
	message: MessagesEntity;
	isDM: boolean;
};

const MAX_SETTIMEOUT_MS = 2_000_000_000;

const CalendarEventButton = ({ message, isDM }: CalendarEventButtonProps) => {
	const { t, i18n } = useTranslation('message');
	const dispatch = useAppDispatch();

	const currentClanId = useAppSelector(selectCurrentClanId);
	const account = useAppSelector(selectAllAccount);
	const currentUserId = account?.user?.id || '';

	const effectiveClanId = message?.clan_id && isRealClanId(message.clan_id) ? message.clan_id : currentClanId;
	const isClanChannel = !isDM && isRealClanId(effectiveClanId);

	const rawContent = useMemo(() => {
		if (typeof message?.content === 'string') {
			return safeJSONParse(message.content) as Record<string, unknown> | undefined;
		}
		return message?.content as Record<string, unknown> | undefined;
	}, [message?.content]);

	const parsedCal = useMemo(() => {
		const code = message?.code;
		const isSupportedCode =
			code === undefined || code === TypeMessage.CalendarEvent || code === TypeMessage.Chat || code === TypeMessage.ChatUpdate;
		if (!isSupportedCode || message?.isError || rawContent?.e2ee) {
			return null;
		}
		return parseCalendarEventMetadata(rawContent?.cal);
	}, [message?.code, message?.isError, rawContent?.cal, rawContent?.e2ee]);

	const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));

	useEffect(() => {
		if (!parsedCal) return;
		const currentNow = Math.floor(Date.now() / 1000);
		setNowSeconds(currentNow);
		const remainingMs = (parsedCal.start - currentNow + 1) * 1000;
		if (remainingMs <= 0) return;

		const timer = setTimeout(
			() => {
				setNowSeconds(Math.floor(Date.now() / 1000));
			},
			Math.min(remainingMs, MAX_SETTIMEOUT_MS)
		);

		return () => clearTimeout(timer);
	}, [parsedCal]);

	useEffect(() => {
		if (!isClanChannel && parsedCal && parsedCal.start > nowSeconds && currentUserId) {
			dispatch(personalRemindersActions.loadPersonalReminders({ userId: currentUserId }));
		}
	}, [currentUserId, dispatch, isClanChannel, nowSeconds, parsedCal]);

	const existingReminder = useAppSelector((state) =>
		!isClanChannel && currentUserId && message?.channel_id && message?.id
			? selectPersonalReminderForMessage(state, currentUserId, message.channel_id, message.id)
			: undefined
	);

	const localizedTitle = useMemo(() => (parsedCal ? displayCalendarTitle(parsedCal.title, t('calendarEvent.defaultTitle')) : ''), [parsedCal, t]);

	const prefill: ModalCreatePrefill | undefined = useMemo(() => {
		if (!parsedCal) return undefined;
		return {
			topic: localizedTitle,
			description: typeof rawContent?.t === 'string' ? rawContent.t : '',
			startTimeSeconds: parsedCal.start,
			endTimeSeconds: parsedCal.end,
			repeatType: parsedCal.repeat
		};
	}, [localizedTitle, parsedCal, rawContent?.t]);

	const closeCreateModalRef = useRef<() => void>(() => undefined);
	const handleCloseCreateModal = useCallback(() => {
		closeCreateModalRef.current();
	}, []);

	const [openCreateModal, closeCreateModal] = useModal(() => {
		if (!prefill) return null;
		return (
			<ModalLayout onClose={handleCloseCreateModal} closeOnOverlayClick={false}>
				<div
					data-mz-portal-modal="true"
					className="relative w-full max-w-[545px] px-2 sm:px-0 sm:h-auto rounded-lg text-sm"
					data-e2e={generateE2eId('clan_page.modal.create_event')}
				>
					<ModalCreate
						onClose={handleCloseCreateModal}
						onCloseEventModal={handleCloseCreateModal}
						clearEventId={() => undefined}
						prefill={prefill}
					/>
				</div>
			</ModalLayout>
		);
	}, [prefill, handleCloseCreateModal]);
	closeCreateModalRef.current = closeCreateModal;

	const closeReminderModalRef = useRef<() => void>(() => undefined);
	const handleCloseReminderModal = useCallback(() => {
		closeReminderModalRef.current();
	}, []);

	const [openReminderModal, closeReminderModal] = useModal(() => {
		if (!existingReminder) return null;
		return <PersonalReminderModal reminder={existingReminder} onClose={handleCloseReminderModal} />;
	}, [existingReminder, handleCloseReminderModal]);
	closeReminderModalRef.current = closeReminderModal;

	const closeCreateReminderModalRef = useRef<() => void>(() => undefined);
	const handleCloseCreateReminderModal = useCallback(() => {
		closeCreateReminderModalRef.current();
	}, []);

	const initialReminderDraft = useMemo(() => {
		if (!parsedCal || !currentUserId) return undefined;
		return {
			userId: currentUserId,
			title: localizedTitle,
			note: typeof rawContent?.t === 'string' ? rawContent.t : '',
			startTimeSeconds: parsedCal.start,
			endTimeSeconds: parsedCal.end,
			repeatType: parsedCal.repeat,
			channelId: message?.channel_id,
			messageId: message?.id
		};
	}, [currentUserId, localizedTitle, message?.channel_id, message?.id, parsedCal, rawContent?.t]);

	const [openCreateReminderModal, closeCreateReminderModal] = useModal(() => {
		if (!initialReminderDraft || !currentUserId) return null;
		return <PersonalReminderModal userId={currentUserId} initialDraft={initialReminderDraft} onClose={handleCloseCreateReminderModal} />;
	}, [currentUserId, handleCloseCreateReminderModal, initialReminderDraft]);
	closeCreateReminderModalRef.current = closeCreateReminderModal;

	const handleClick = useCallback(
		(event: MouseEvent<HTMLButtonElement>) => {
			event.stopPropagation();
			if (!parsedCal) return;

			if (isClanChannel) {
				openCreateModal();
				return;
			}

			if (existingReminder) {
				openReminderModal();
				return;
			}

			if (!currentUserId) return;
			openCreateReminderModal();
		},
		[currentUserId, existingReminder, isClanChannel, openCreateModal, openCreateReminderModal, openReminderModal, parsedCal]
	);

	if (!parsedCal || parsedCal.start <= nowSeconds) {
		return null;
	}

	const timeSummary = formatCalendarButtonTime(
		parsedCal.start,
		{
			today: t('calendarEvent.today'),
			tomorrow: t('calendarEvent.tomorrow'),
			yesterday: t('calendarEvent.yesterday')
		},
		i18n.language
	);

	const isSavedReminder = !isClanChannel && Boolean(existingReminder);
	const primaryLabel = isClanChannel
		? t('calendarEvent.createEvent')
		: isSavedReminder
			? t('calendarEvent.reminderSaved')
			: t('calendarEvent.createReminder');

	return (
		<div className="w-full mt-1.5">
			<button
				type="button"
				onClick={handleClick}
				data-e2e={generateE2eId('chat.button.calendar_event')}
				className="inline-flex items-center gap-1.5 max-w-full rounded-full border border-theme-primary bg-item-theme hover:bg-item-hover px-2.5 py-1 text-xs font-medium text-theme-primary transition-colors cursor-pointer group/cal"
			>
				{isSavedReminder ? (
					<MezonIcon icon={MzIcons16.mzCheck} className="text-[#16A34A] shrink-0" />
				) : (
					<MezonIcon icon={MzIcons16.mzCalendar} className="text-primary shrink-0" />
				)}
				<span className="truncate text-theme-primary-active">{primaryLabel}</span>
				{timeSummary ? (
					<>
						<span className="text-theme-primary opacity-50">·</span>
						<span className="truncate text-theme-primary opacity-80">{timeSummary}</span>
					</>
				) : null}
				<MezonIcon icon={MzIcons16.mzChevronRight} className="text-[var(--mz-icon)] opacity-60 group-hover/cal:opacity-100 shrink-0" />
			</button>
		</div>
	);
};

export default memo(CalendarEventButton);
