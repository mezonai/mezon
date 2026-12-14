import { selectAllAccount, selectIsProfileLoadedFromServer } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import SetEmail from '../SettingAccount/SettingEmail';
import SettingPhone from '../SettingAccount/SettingPhone';

type MissingContact = 'email' | 'phone';

const CONTACT_LINK_REMINDER_KEY = 'mezon_contact_link_reminder';
const DAY_MS = 24 * 60 * 60 * 1000;
const SNOOZE_DAYS = [1, 1, 3];

const resolveMissingContact = (email?: string, phoneNumber?: string): MissingContact | null => {
	if (!email?.trim()) return 'email';
	if (!phoneNumber?.trim()) return 'phone';
	return null;
};

const closedCountKey = (userId: string, contact: MissingContact) => `${userId}_${contact}_closed`;
const nextAtKey = (userId: string, contact: MissingContact) => `${userId}_${contact}_next_at`;

const readReminderState = (): Record<string, number> => {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(CONTACT_LINK_REMINDER_KEY) || '{}');
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, number>) : {};
	} catch {
		return {};
	}
};

const readNextAt = (userId: string, contact: MissingContact) => Number(readReminderState()[nextAtKey(userId, contact)]) || 0;

const snoozeReminder = (userId: string, contact: MissingContact) => {
	const state = readReminderState();
	const closedCount = (Number(state[closedCountKey(userId, contact)]) || 0) + 1;
	const snoozeDays = SNOOZE_DAYS[Math.min(closedCount, SNOOZE_DAYS.length) - 1];
	state[closedCountKey(userId, contact)] = closedCount;
	state[nextAtKey(userId, contact)] = Date.now() + snoozeDays * DAY_MS;
	localStorage.setItem(CONTACT_LINK_REMINDER_KEY, JSON.stringify(state));
};

const ContactLinkReminderBar = () => {
	const { t } = useTranslation(['accountSetting', 'common']);
	const userProfile = useSelector(selectAllAccount);
	const isProfileLoadedFromServer = useSelector(selectIsProfileLoadedFromServer);
	const [, setRefreshTick] = useState(0);

	const userId = userProfile?.user?.id || '';
	const missingContact = isProfileLoadedFromServer && userId ? resolveMissingContact(userProfile?.email, userProfile?.user?.phone_number) : null;
	const nextAt = missingContact ? readNextAt(userId, missingContact) : 0;

	useEffect(() => {
		const wait = nextAt - Date.now();
		if (wait <= 0) return;
		const timer = window.setTimeout(() => setRefreshTick((tick) => tick + 1), wait);
		return () => window.clearTimeout(timer);
	}, [nextAt]);

	const [openSetEmail, closeSetEmail] = useModal(() => {
		return <SetEmail onClose={closeSetEmail} />;
	}, []);

	const [openSetPhone, closeSetPhone] = useModal(() => {
		return <SettingPhone onClose={closeSetPhone} />;
	}, []);

	const handleOpen = useCallback(() => {
		if (missingContact === 'email') {
			openSetEmail();
		} else if (missingContact === 'phone') {
			openSetPhone();
		}
	}, [missingContact, openSetEmail, openSetPhone]);

	const handleClose = useCallback(() => {
		if (!missingContact) return;
		snoozeReminder(userId, missingContact);
		setRefreshTick((tick) => tick + 1);
	}, [missingContact, userId]);

	if (!missingContact || Date.now() < nextAt) {
		return null;
	}

	const isEmail = missingContact === 'email';

	return (
		<div className="mz-contact-reminder-bar mz-glass-surface relative flex items-stretch w-full h-14 shrink-0 bg-theme-chat border-b-theme-primary">
			<button
				type="button"
				onClick={handleOpen}
				className="mz-hover relative z-[2] flex items-center gap-3 flex-1 min-w-0 pl-4 pr-2 text-left cursor-pointer bg-item-theme-hover transition-colors"
			>
				<MezonIcon icon={isEmail ? MzIcons20.mzMail : MzIcons20.mzCall} className="shrink-0 text-[var(--button-theme-primary)]" />
				<div className="flex flex-col justify-center min-w-0 flex-1">
					<div className="text-sm font-bold text-theme-primary-active truncate leading-tight">
						{t(isEmail ? 'contactLinkReminder.email.title' : 'contactLinkReminder.phone.title')}
					</div>
					<div className="text-[13px] text-theme-primary truncate leading-tight mt-0.5">
						{t(isEmail ? 'contactLinkReminder.email.message' : 'contactLinkReminder.phone.message')}
					</div>
				</div>
			</button>
			<button
				type="button"
				onClick={handleClose}
				title={t('common:close')}
				aria-label={t('common:close')}
				className="mz-hover relative z-[2] group/mzi flex items-center justify-center w-12 shrink-0 text-theme-primary bg-item-theme-hover transition-colors cursor-pointer"
			>
				<MezonIcon icon={MzIcons20.mzClose} className="shrink-0 text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
			</button>
		</div>
	);
};

export default memo(ContactLinkReminderBar);
