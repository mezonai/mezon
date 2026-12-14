import { usePermissionChecker } from '@mezon/core';
import type { RootState } from '@mezon/store';
import { authActions, selectAllAccount, selectCurrentClanId, selectCurrentClanName, selectIsCommunityEnabled, useAppDispatch } from '@mezon/store';
import { LogoutModal } from '@mezon/ui';
import { EPermission, generateE2eId } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import type { ItemObjProps } from '../ItemObj';
import { ItemSetting, sideBarListItem } from '../ItemObj';
import SettingItem from '../SettingItem';
import { useCanViewArchivedChannels } from '../hooks/useCanViewArchivedChannels';

type SettingSidebarProps = {
	onClickItem?: (settingItem: ItemObjProps) => void;
	handleMenu: (value: boolean) => void;
	currentSetting: string;
	setIsShowDeletePopup: () => void;
};

const SettingSidebar = ({ onClickItem, handleMenu, currentSetting, setIsShowDeletePopup }: SettingSidebarProps) => {
	const { t } = useTranslation('clanSettings');
	const { t: tMemberTable } = useTranslation('memberTable');
	const [selectedButton, setSelectedButton] = useState<string | null>(currentSetting);
	const clanId = useSelector(selectCurrentClanId);
	const currentClanName = useSelector(selectCurrentClanName);
	const [isClanOwner, hasClanPermission, hasChannelPermission, hasAdminPermission] = usePermissionChecker([
		EPermission.clanOwner,
		EPermission.manageClan,
		EPermission.manageChannel,
		EPermission.administrator
	]);
	const { canViewArchivedChannels } = useCanViewArchivedChannels();
	const dispatch = useAppDispatch();
	const userProfile = useSelector(selectAllAccount);
	const isCommunityEnabled = useSelector((state: RootState) => (clanId ? selectIsCommunityEnabled(state, clanId) : false));

	const getTranslatedItemName = (item: ItemObjProps) => {
		const translationMap: Record<string, string> = {
			[ItemSetting.OVERVIEW]: t('sidebar.items.overview'),
			[ItemSetting.CLAN_PRO]: t('sidebar.items.clanPro'),
			[ItemSetting.TRANSFER_OWNERSHIP]: tMemberTable('transferOwnership'),
			[ItemSetting.ROLES]: t('sidebar.items.roles'),
			[ItemSetting.EMOJI]: t('sidebar.items.emoji'),
			[ItemSetting.IMAGE_STICKERS]: t('sidebar.items.imageStickers'),
			[ItemSetting.VOIDE_STICKERS]: t('sidebar.items.voiceStickers'),
			[ItemSetting.CATEGORY_ORDER]: t('sidebar.items.categoryOrder'),
			[ItemSetting.ARCHIVED_CHANNELS]: t('sidebar.items.archivedChannels'),
			[ItemSetting.INTEGRATIONS]: t('sidebar.items.integrations'),
			[ItemSetting.AUDIT_LOG]: t('sidebar.items.auditLog'),
			[ItemSetting.JOIN_REQUESTS]: t('sidebar.items.joinRequests'),
			[ItemSetting.VOICE_ACCESS]: t('sidebar.items.voiceAccess'),
			[ItemSetting.ON_BOARDING]: t('sidebar.items.onboarding'),
			[ItemSetting.ON_COMUNITY]: isCommunityEnabled ? t('sidebar.communityOverview') : t('sidebar.items.enableCommunity')
		};
		return translationMap[item.id] || item.name;
	};

	const getTranslatedSectionTitle = (title: string) => {
		const sectionMap: Record<string, string> = {
			General: t('sidebar.sectionTitles.general'),
			Apps: t('sidebar.sectionTitles.apps'),
			Moderation: t('sidebar.sectionTitles.moderation'),
			Emotions: t('sidebar.sectionTitles.emotions'),
			Community: t('sidebar.sectionTitles.community')
		};
		return sectionMap[title] || title;
	};

	const sideBarListItemWithPermissions = sideBarListItem.map((sidebarItem) => {
		const filteredListItem = sidebarItem.listItem.filter((item) => {
			if (item.id === ItemSetting.OVERVIEW || item.id === ItemSetting.CLAN_PRO || item.id === ItemSetting.ON_COMUNITY) {
				return hasAdminPermission;
			}
			if (item.id === ItemSetting.TRANSFER_OWNERSHIP) {
				return isClanOwner;
			}
			if (item.id === ItemSetting.INTEGRATIONS) {
				return hasClanPermission || hasChannelPermission;
			}
			if ([ItemSetting.ROLES, ItemSetting.AUDIT_LOG].includes(item.id)) {
				return hasClanPermission;
			}
			if (item.id === ItemSetting.JOIN_REQUESTS) {
				return isClanOwner;
			}
			if (item.id === ItemSetting.VOICE_ACCESS) {
				return isClanOwner || hasAdminPermission;
			}
			if (item.id === ItemSetting.ARCHIVED_CHANNELS) {
				return canViewArchivedChannels;
			}
			if (item.id === ItemSetting.ON_BOARDING) {
				return hasClanPermission;
			}
			return true;
		});

		return {
			...sidebarItem,
			listItem: filteredListItem
		};
	});

	const [openModal, setOpenModal] = useState<boolean>(false);
	const handleLogOut = () => {
		dispatch(authActions.logOut({ device_id: userProfile?.user?.username || '', platform: 'desktop' }));
	};
	const handleCloseModal = () => {
		setOpenModal(false);
		setSelectedButton('');
	};

	const handleClickButtonSidebar = (settingItem: ItemObjProps) => {
		onClickItem?.(settingItem);
		setSelectedButton(settingItem.id);
	};

	return (
		<div className="flex flex-row flex-1 justify-end max-sbm:justify-start">
			<div className="w-[240px] pt-[80px] pb-[60px] sbm:py-[60px] pl-5 pr-5">
				<p className=" pl-[10px] pb-[6px] font-bold text-sm tracking-wider uppercase truncate text-theme-primary-active">{currentClanName}</p>
				{sideBarListItemWithPermissions.map((sidebarItem, index) => (
					<div
						key={`${sidebarItem.title}_${index}`}
						className={`${sidebarItem.listItem.length > 0 ? 'mt-[5px] border-b-theme-primary' : ''}`}
					>
						{sidebarItem.title && sidebarItem.listItem.length > 0 && (
							<p
								className="select-none font-semibold px-[10px] py-[4px] text-xs uppercase "
								data-e2e={generateE2eId(`clan_page.settings.sidebar.title`)}
							>
								{getTranslatedSectionTitle(sidebarItem.title)}
							</p>
						)}
						{sidebarItem.listItem.map((setting) => (
							<SettingItem
								key={setting.id}
								name={getTranslatedItemName(setting)}
								active={selectedButton === setting.id}
								onClick={() => handleClickButtonSidebar(setting)}
								handleMenu={handleMenu}
								setting={setting}
								indented
							/>
						))}
					</div>
				))}
				{isClanOwner && (
					<button
						className={`mt-[5px] text-danger-readable w-full py-1 px-[10px] mb-1 text-[16px] font-medium rounded text-left hover:bg-[#f67e882a]`}
						onClick={setIsShowDeletePopup}
						data-e2e={generateE2eId('clan_page.settings.sidebar.delete')}
					>
						{t('sidebar.deleteClan')}
					</button>
				)}
				{openModal && <LogoutModal handleLogOut={handleLogOut} onClose={handleCloseModal} />}
			</div>
		</div>
	);
};

export default SettingSidebar;
