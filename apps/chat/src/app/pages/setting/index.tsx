import {
	SettingAccount,
	SettingActivity,
	SettingAppearance,
	SettingChat,
	SettingDevices,
	SettingItem,
	SettingLanguage,
	SettingNotifications,
	SettingRightProfile,
	SettingServer,
	SettingsShell,
	SettingVoice
} from '@mezon/components';
import { useEscapeKeyClose, useSettingFooter } from '@mezon/core';
import type { showSettingFooterProps } from '@mezon/store';
import { selectIsShowSettingFooter } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EUserSettings, generateE2eId } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';

interface settingProps {
	isDM: boolean;
}

const SettingContent = ({ isDM, isShowSettingFooter }: { isDM: boolean; isShowSettingFooter: showSettingFooterProps }) => {
	const { t } = useTranslation(['setting']);
	const [currentSetting, setCurrentSetting] = useState<string>(isShowSettingFooter?.initTab || EUserSettings.ACCOUNT);
	const handleSettingItemClick = (settingName: string) => {
		setCurrentSetting(settingName);
		if (window.innerWidth < 768) {
			setMenuIsOpen(false);
		}
	};
	const [menuIsOpen, setMenuIsOpen] = useState<boolean>(false);
	const handleMenuBtn = () => {
		setMenuIsOpen((prev) => !prev);
	};
	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile } = useSettingFooter();
	const closeSetting = useCallback(() => {
		setIsShowSettingFooterStatus(false);
		setIsShowSettingFooterInitTab('Account');
		setIsUserProfile(true);
	}, [setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile]);

	useEffect(() => {
		setCurrentSetting(isShowSettingFooter?.initTab || EUserSettings.ACCOUNT);
		const handleResize = () => {
			if (window.innerWidth >= 768) {
				setMenuIsOpen(false);
			}
		};
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, [isShowSettingFooter?.initTab]);

	const sectionTitle = useMemo(() => {
		switch (currentSetting) {
			case EUserSettings.ACCOUNT:
				return t('setting:accountSettings.account');
			case EUserSettings.DEVICES:
				return t('setting:accountSettings.device');
			case EUserSettings.PROFILES:
				return t('setting:accountSettings.profiles');
			case EUserSettings.APPEARANCE:
				return t('setting:appSettings.appearance');
			case EUserSettings.ACTIVITY:
				return t('setting:appSettings.activity');
			case EUserSettings.CHAT:
				return t('setting:accountSettings.chat');
			case EUserSettings.NOTIFICATIONS:
				return t('setting:appSettings.notifications');
			case EUserSettings.LANGUAGE:
				return t('setting:language.title');
			case EUserSettings.SERVER:
				return t('setting:appSettings.server');
			case EUserSettings.VOICE:
				return t('setting:appSettings.voice');
			default:
				return currentSetting;
		}
	}, [currentSetting, t]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, closeSetting);

	return (
		<SettingsShell
			containerRef={modalRef}
			contextTitle={t('setting:accountSettings.title')}
			contextIcon={<MezonIcon icon={MzIcons16.mzSettings} />}
			sectionTitle={sectionTitle}
			onClose={closeSetting}
			closeButtonE2eId={generateE2eId('user_setting.account.exit_setting')}
			menuIsOpen={menuIsOpen}
			onToggleMenu={handleMenuBtn}
			onCloseMenu={() => setMenuIsOpen(false)}
			wideContent={currentSetting === EUserSettings.APPEARANCE}
			sidebar={<SettingItem onItemClick={handleSettingItemClick} initSetting={currentSetting} />}
		>
			{currentSetting === EUserSettings.ACCOUNT && <SettingAccount menuIsOpen={menuIsOpen} onSettingProfile={handleSettingItemClick} />}
			{currentSetting === EUserSettings.CHAT && <SettingChat menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.DEVICES && <SettingDevices menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.PROFILES && <SettingRightProfile menuIsOpen={menuIsOpen} isDM={isDM} />}
			{currentSetting === EUserSettings.APPEARANCE && <SettingAppearance menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.LANGUAGE && <SettingLanguage menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.SERVER && <SettingServer menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.VOICE && <SettingVoice menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.NOTIFICATIONS && <SettingNotifications menuIsOpen={menuIsOpen} />}
			{currentSetting === EUserSettings.ACTIVITY && <SettingActivity menuIsOpen={menuIsOpen} />}
		</SettingsShell>
	);
};

const Setting = ({ isDM }: settingProps) => {
	const isShowSettingFooter = useSelector(selectIsShowSettingFooter);
	const [openSettingModal, closeSettingModal] = useModal(() => {
		return <SettingContent isDM={isDM} isShowSettingFooter={isShowSettingFooter} />;
	}, [isDM, isShowSettingFooter]);

	useEffect(() => {
		if (isShowSettingFooter?.status) {
			openSettingModal();
		} else {
			closeSettingModal();
		}
	}, [isShowSettingFooter?.status, openSettingModal, closeSettingModal]);
	return null;
};

export default memo(Setting);
