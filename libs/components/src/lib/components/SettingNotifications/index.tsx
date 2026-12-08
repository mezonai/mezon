import { generateE2eId } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type SettingNotificationsProps = {
	menuIsOpen: boolean;
};

const SettingNotifications = ({ menuIsOpen }: SettingNotificationsProps) => {
	const { t } = useTranslation('common');
	const [hideNotifications, setHideNotifications] = useState(() => localStorage.getItem('hideNotificationContent') === 'true');

	const handleToggle = (checked: boolean) => {
		setHideNotifications(checked);
		localStorage.setItem('hideNotificationContent', checked.toString());
	};

	return (
		<div
			className={`overflow-y-auto flex flex-col flex-1 shrink min-w-0 w-1/2 pt-[94px] pb-7 pr-[10px] sbm:pl-[40px] pl-[10px] overflow-x-hidden ${menuIsOpen ? 'lg:min-w-[640px]' : ''} max-w-[740px] 2xl:max-w-[900px] hide-scrollbar text-theme-primary text-sm`}
		>
			<h1 className="text-xl font-semibold tracking-wider mb-8 text-theme-primary-active">{t('notifications')}</h1>

			<div className="rounded-lg bg-theme-setting-nav border-theme-primary p-4">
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
							<div className="w-11 h-6 bg-[var(--mz-hover-strong,var(--bg-item-hover))] border border-[var(--mz-line,var(--border-primary))] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-[var(--mz-t1,#ffffff)] peer-checked:after:bg-[var(--mz-on-accent,#ffffff)] after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--mz-accent,var(--button-theme-primary))] peer-checked:border-transparent peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[color:var(--mz-orbit,#f355ff)] peer-focus-visible:outline-offset-2"></div>
						</label>
					</div>
				</div>
			</div>
		</div>
	);
};

export default SettingNotifications;
