import {
	ExitSetting,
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
	SettingVoice
} from '@mezon/components';
import { useEscapeKeyClose, useSettingFooter } from '@mezon/core';
import type { showSettingFooterProps } from '@mezon/store';
import { selectIsShowSettingFooter } from '@mezon/store';
import { MezonIcon, MzIcons32 } from '@mezon/ui';
import { EUserSettings } from '@mezon/utils';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';

interface settingProps {
	isDM: boolean;
}

const SettingContent = ({ isDM, isShowSettingFooter }: { isDM: boolean; isShowSettingFooter: showSettingFooterProps }) => {
	const [currentSetting, setCurrentSetting] = useState<string>(isShowSettingFooter?.initTab || EUserSettings.ACCOUNT);
	const handleSettingItemClick = (settingName: string) => {
		setCurrentSetting(settingName);
		if (window.innerWidth < 768) {
			setMenuIsOpen(false);
		}
	};
	const [menuIsOpen, setMenuIsOpen] = useState<boolean>(false);
	const handleMenuBtn = () => {
		setMenuIsOpen(!menuIsOpen);
	};
	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile } = useSettingFooter();
	const closeSetting = useCallback(() => {
		setIsShowSettingFooterStatus(false);
		setIsShowSettingFooterInitTab('Account');
		setIsUserProfile(true);
	}, [setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile]);

	useEffect(() => {
		setCurrentSetting(isShowSettingFooter?.initTab || 'Account');
		const handleResize = () => {
			if (window.innerWidth >= 768) {
				setMenuIsOpen(true);
			} else {
				setMenuIsOpen(false);
			}
		};
		handleResize();
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, [isShowSettingFooter?.initTab]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, closeSetting);

	return (
		<div ref={modalRef} tabIndex={-1} className="z-50 flex fixed inset-0 w-screen bg-theme-setting-primary text-theme-primary">
			<div className="flex w-screen relative">
				{menuIsOpen && <div className="fixed inset-0 bg-black bg-opacity-50 z-40 sbm:hidden" onClick={() => setMenuIsOpen(false)} />}
				<div
					className={`${
						!menuIsOpen ? 'hidden sbm:flex' : 'flex fixed sbm:relative left-0 top-0 h-full z-50 sbm:z-auto'
					} w-1/6 xl:w-1/4 min-w-56 shrink-0 relative bg-theme-setting-nav`}
				>
					<SettingItem onItemClick={handleSettingItemClick} initSetting={currentSetting} />
				</div>
				<div className="flex-1 min-w-0 bg-theme-setting-primary text-theme-primary overflow-y-auto hide-scrollbar">
					<div className="flex flex-row justify-start items-start min-h-full w-full">
						<div className="w-full max-w-[820px] min-w-0 pt-[72px] sbm:pt-[84px] pb-12 px-4 sbm:px-10">
							{currentSetting === EUserSettings.ACCOUNT && (
								<SettingAccount menuIsOpen={menuIsOpen} onSettingProfile={handleSettingItemClick} />
							)}
							{currentSetting === EUserSettings.CHAT && <SettingChat menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.DEVICES && <SettingDevices menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.PROFILES && <SettingRightProfile menuIsOpen={menuIsOpen} isDM={isDM} />}
							{currentSetting === EUserSettings.APPEARANCE && <SettingAppearance menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.LANGUAGE && <SettingLanguage menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.SERVER && <SettingServer menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.VOICE && <SettingVoice menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.NOTIFICATIONS && <SettingNotifications menuIsOpen={menuIsOpen} />}
							{currentSetting === EUserSettings.ACTIVITY && <SettingActivity menuIsOpen={menuIsOpen} />}
						</div>
						<ExitSetting onClose={closeSetting} />
					</div>
				</div>

				<div className="flex sbm:hidden fixed top-0 left-0 right-0 justify-between items-center z-[60] bg-theme-setting-primary pb-4 pt-4 px-4">
					<div className="absolute inset-0 bg-gradient-to-b from-theme-setting-primary via-theme-setting-primary/95 to-transparent pointer-events-none" />
					<div className="relative z-10">
						{!menuIsOpen ? (
							<button className="group/mzi text-theme-primary w-8 h-8 text-theme-primary-hover cursor-pointer" onClick={handleMenuBtn}>
								<MezonIcon icon={MzIcons32.mzMenu} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
							</button>
						) : (
							<button className="group/mzi text-theme-primary w-8 h-8 text-theme-primary-hover cursor-pointer" onClick={handleMenuBtn}>
								<MezonIcon
									icon={MzIcons32.mzArrowLeftCircle}
									className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
								/>
							</button>
						)}
					</div>
					<div onClick={closeSetting} className="group/mzi relative z-10 cursor-pointer">
						<MezonIcon icon={MzIcons32.mzCloseCircle} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
					</div>
				</div>
			</div>
		</div>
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
