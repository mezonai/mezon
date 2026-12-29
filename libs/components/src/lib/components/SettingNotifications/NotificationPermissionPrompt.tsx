import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationPermission } from './useNotificationPermission';

const DISMISSED_KEY = 'mezon_notification_prompt_dismissed';

const readDismissed = () => {
	try {
		return sessionStorage.getItem(DISMISSED_KEY) === '1';
	} catch {
		return false;
	}
};

export const NotificationPermissionPrompt = () => {
	const { t } = useTranslation(['common', 'notification']);
	const { canRequest, requesting, enableNotifications } = useNotificationPermission();
	const [dismissed, setDismissed] = useState(readDismissed);

	if (dismissed || !canRequest) return null;

	const dismiss = () => {
		setDismissed(true);
		try {
			sessionStorage.setItem(DISMISSED_KEY, '1');
		} catch {
			// The prompt stays dismissed even when storage is unavailable.
		}
	};

	return (
		<aside
			aria-label={t('notifications')}
			className="mz-glass-elevated fixed right-4 top-[calc(4rem_+_var(--mz-audio-bar-h,0px))] z-30 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-theme-primary bg-theme-contexify px-4 py-3 text-sm text-theme-primary-active shadow-lg"
		>
			<MezonIcon icon={MzIcons20.mzBell} className="shrink-0 text-[var(--mz-icon)]" />
			<span>{t('notification:permissionAlert.features.newMessages.title')}</span>
			<button
				type="button"
				onClick={enableNotifications}
				disabled={requesting}
				className="btn-primary btn-primary-hover shrink-0 rounded-lg px-3 py-1.5 font-medium text-white disabled:opacity-50"
			>
				{t('enable')}
			</button>
			<button type="button" aria-label={t('close')} onClick={dismiss} className="shrink-0 rounded-full p-1 bg-item-hover">
				<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
			</button>
		</aside>
	);
};
