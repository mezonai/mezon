import { fcmActions, useAppDispatch } from '@mezon/store';
import { generateE2eId, requestNotificationPermission } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type SettingNotificationsProps = {
	menuIsOpen: boolean;
};

const SettingNotifications = ({ menuIsOpen }: SettingNotificationsProps) => {
	const { t } = useTranslation(['common', 'notification']);
	const dispatch = useAppDispatch();
	const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? undefined : Notification.permission));
	const [requestingPermission, setRequestingPermission] = useState(false);
	const [hideNotifications, setHideNotifications] = useState(() => localStorage.getItem('hideNotificationContent') === 'true');

	const enableNotifications = async () => {
		setRequestingPermission(true);
		const nextPermission = await requestNotificationPermission();
		setPermission(nextPermission);
		setRequestingPermission(false);
		if (nextPermission === 'granted') void dispatch(fcmActions.connectNotificationService());
	};

	const handleToggle = (checked: boolean) => {
		setHideNotifications(checked);
		localStorage.setItem('hideNotificationContent', checked.toString());
	};

	return (
		<div
			className={`overflow-y-auto flex flex-col flex-1 shrink w-1/2 pt-[94px] pb-7 pr-[10px] sbm:pl-[40px] pl-[10px] overflow-x-hidden ${menuIsOpen ? 'min-w-[700px]' : ''} 2xl:min-w-[900px] max-w-[740px] hide-scrollbar text-theme-primary text-sm`}
		>
			<h1 className="text-xl font-semibold tracking-wider mb-8 text-theme-primary-active">{t('notifications')}</h1>

			{permission === 'default' && (
				<button
					type="button"
					onClick={enableNotifications}
					disabled={requestingPermission}
					className="mb-4 self-start rounded px-4 py-2 bg-[#5865f2] text-white disabled:opacity-50"
					data-e2e={generateE2eId('user_setting.notification.enable')}
				>
					{t('notification:enablePushNotifications')}
				</button>
			)}
			{permission === 'denied' && (
				<p className="mb-4" role="status">
					{t('notification:permissionRequest.permissionDenied')}
				</p>
			)}

			<div className="rounded-lg bg-theme-setting-nav p-4">
				<div className="flex items-center justify-between mb-2">
					<div className="flex flex-col">
						<h2 className="text-base font-medium text-theme-primary-active mb-1">{t('hideNotificationsContent')}</h2>
						<p className="text-sm text-theme-primary">{hideNotifications ? t('hideNotificationDesc') : t('showNotificationDesc')}</p>
					</div>
					<div className="ml-4 flex-shrink-0">
						<label
							className="relative inline-flex items-center cursor-pointer"
							data-e2e={generateE2eId(`user_setting.notification.switch`)}
						>
							<input
								type="checkbox"
								checked={hideNotifications}
								onChange={(e) => handleToggle(e.target.checked)}
								className="sr-only peer"
							/>
							<div className="w-11 h-6 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500"></div>
						</label>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingNotifications;
