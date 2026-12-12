import { isRealtimeServerOffered } from '@mezon/transport';
import { LogoutModal } from '@mezon/ui';
import { EUserSettings, generateE2eId } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsNavGroupLabel, SettingsNavItem } from '../../SettingsShell';

const SettingItem = ({ onItemClick, initSetting }: { onItemClick?: (settingName: string) => void; initSetting: string }) => {
	const [selectedButton, setSelectedButton] = useState<string | null>(initSetting);
	const { t } = useTranslation(['setting', 'common']);
	const [openModal, setOpenModal] = useState<boolean>(false);

	const selectTab = (tab: string) => {
		setSelectedButton(tab);
		onItemClick?.(tab);
	};

	const handleLogOut = async () => {
		window.location.href = `${process.env.NX_CHAT_APP_OAUTH2_LOG_OUT}`;
	};

	const handleCloseModal = () => {
		setOpenModal(false);
		setSelectedButton(initSetting);
	};

	useEffect(() => {
		setSelectedButton(initSetting);
	}, [initSetting]);

	return (
		<nav className="flex flex-col flex-1 gap-0.5 w-full">
			<SettingsNavGroupLabel>{t('setting:accountSettings.title')}</SettingsNavGroupLabel>
			<SettingsNavItem
				label={t('setting:accountSettings.account')}
				active={selectedButton === EUserSettings.ACCOUNT}
				onClick={() => selectTab(EUserSettings.ACCOUNT)}
				e2eId={generateE2eId('user_setting.account.tab_account')}
			/>
			<SettingsNavItem
				label={t('setting:accountSettings.device')}
				active={selectedButton === EUserSettings.DEVICES}
				onClick={() => selectTab(EUserSettings.DEVICES)}
				e2eId={generateE2eId('user_setting.devices.tab_devices')}
			/>
			<SettingsNavItem
				label={t('setting:accountSettings.profiles')}
				active={selectedButton === EUserSettings.PROFILES}
				onClick={() => selectTab(EUserSettings.PROFILES)}
				e2eId={generateE2eId('user_setting.profile.tab_profile')}
			/>

			<hr className="border-t-theme-primary my-3" />

			<SettingsNavGroupLabel>{t('setting:appSettings.title')}</SettingsNavGroupLabel>
			<SettingsNavItem
				label={t('setting:appSettings.appearance')}
				active={selectedButton === EUserSettings.APPEARANCE}
				onClick={() => selectTab(EUserSettings.APPEARANCE)}
			/>
			<SettingsNavItem
				label={t('setting:appSettings.activity')}
				active={selectedButton === EUserSettings.ACTIVITY}
				onClick={() => selectTab(EUserSettings.ACTIVITY)}
				e2eId={generateE2eId('user_setting.activity')}
			/>
			<SettingsNavItem
				label={t('setting:accountSettings.chat')}
				active={selectedButton === EUserSettings.CHAT}
				onClick={() => selectTab(EUserSettings.CHAT)}
				e2eId={generateE2eId('user_setting.chat.tab')}
			/>
			<SettingsNavItem
				label={t('setting:appSettings.notifications')}
				active={selectedButton === EUserSettings.NOTIFICATIONS}
				onClick={() => selectTab(EUserSettings.NOTIFICATIONS)}
				e2eId={generateE2eId('user_setting.notification')}
			/>
			<SettingsNavItem
				label={t('setting:language.title')}
				active={selectedButton === EUserSettings.LANGUAGE}
				onClick={() => selectTab(EUserSettings.LANGUAGE)}
				e2eId={generateE2eId('user_setting.language.tab_language')}
			/>
			{isRealtimeServerOffered() && (
				<SettingsNavItem
					label={t('setting:appSettings.server')}
					active={selectedButton === EUserSettings.SERVER}
					onClick={() => selectTab(EUserSettings.SERVER)}
					e2eId={generateE2eId('user_setting.server.tab_server')}
				/>
			)}
			<SettingsNavItem
				label={t('setting:appSettings.voice')}
				active={selectedButton === EUserSettings.VOICE}
				onClick={() => selectTab(EUserSettings.VOICE)}
			/>
			<SettingsNavItem
				label={t('common:shortcuts.title')}
				active={false}
				onClick={() => window.dispatchEvent(new CustomEvent('open-shortcuts-modal'))}
			/>

			<div className="mt-auto pt-4">
				<hr className="border-t-theme-primary mb-3" />
				<SettingsNavItem
					label={t('setting:logOut')}
					danger
					active={selectedButton === EUserSettings.LOG_OUT}
					onClick={() => {
						setSelectedButton(EUserSettings.LOG_OUT);
						setOpenModal(true);
					}}
					e2eId={generateE2eId('user_setting.logout')}
				/>
			</div>
			{openModal && <LogoutModal handleLogOut={handleLogOut} onClose={handleCloseModal} />}
		</nav>
	);
};

export default SettingItem;
