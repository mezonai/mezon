import { useCategory } from '@mezon/core';
import { selectWelcomeChannelByClanId } from '@mezon/store';
import type { ICategoryChannel } from '@mezon/utils';
import { generateE2eId } from '@mezon/utils';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import type { ItemObjProps } from '../ClanSettings/ItemObj';
import { categorySettingList } from '../ClanSettings/ItemObj';
import SettingItem from '../ClanSettings/SettingItem';
import ModalConfirm from '../ModalConfirm';
import { SettingsNavGroupLabel, SettingsNavItem } from '../SettingsShell';

interface ICategorySettingSidebarProps {
	onClickItem: (settingItem: ItemObjProps) => void;
	handleMenu: (value: boolean) => void;
	currentSetting: ItemObjProps;
	category: ICategoryChannel;
	displayCategoryName?: string;
}

const CategorySettingSidebar: React.FC<ICategorySettingSidebarProps> = ({
	onClickItem,
	handleMenu,
	currentSetting,
	category,
	displayCategoryName
}) => {
	const { t } = useTranslation('clan');
	const { t: tCommon } = useTranslation('common');
	const [showModal, setShowModal] = useState(false);
	const { handleDeleteCategory } = useCategory();
	const handleClickButtonSidebar = (setting: ItemObjProps) => {
		onClickItem(setting);
	};
	const welcomeChannel = useSelector((state) => selectWelcomeChannelByClanId(state, category.clan_id as string));

	const openModalDeleteCategory = () => {
		if (category?.channels?.length) {
			toast.error(t('categoryOverview.hasChannelError'));
			return;
		}
		if (hasWelcomeChannel) {
			toast.error(t('categoryOverview.hasWelcomeChannelError'));
			return;
		}
		setShowModal(true);
	};

	const confirmDeleteCategory = async () => {
		handleDeleteCategory({ category });
		setShowModal(false);
	};
	const hasWelcomeChannel = useMemo(() => {
		if (!category?.channels || !category?.channels?.length) {
			return false;
		}
		if (!welcomeChannel) {
			return false;
		}
		return (category.channels as string[]).includes(welcomeChannel);
	}, [category?.channels, welcomeChannel]);

	return (
		<nav className="flex flex-col flex-1 gap-0.5 w-full">
			<SettingsNavGroupLabel>{displayCategoryName ?? category.category_name}</SettingsNavGroupLabel>
			{categorySettingList.map((settingItem) => (
				<SettingItem
					key={settingItem.id}
					name={settingItem.name}
					active={currentSetting.id === settingItem.id}
					onClick={() => handleClickButtonSidebar(settingItem)}
					handleMenu={handleMenu}
				/>
			))}
			<div className="mt-auto pt-4">
				<hr className="border-t-theme-primary mb-3" />
				<SettingsNavItem
					label={t('categoryOverview.deleteCategory')}
					danger
					onClick={openModalDeleteCategory}
					e2eId={generateE2eId('clan_page.modal.delete_category.button.delete')}
				/>
			</div>
			{showModal && (
				<ModalConfirm
					handleCancel={() => setShowModal(false)}
					handleConfirm={confirmDeleteCategory}
					title={tCommon('modalConfirm.deleteCategoryTitle', { name: category?.category_name || '' })}
					buttonName={t('categoryOverview.deleteCategoryButton')}
					message={t('categoryOverview.cannotBeUndone')}
				/>
			)}
		</nav>
	);
};

export default CategorySettingSidebar;
