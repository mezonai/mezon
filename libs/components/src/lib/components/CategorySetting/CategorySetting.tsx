import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { ICategoryChannel } from '@mezon/utils';
import { generateE2eId } from '@mezon/utils';
import React, { useEffect, useState } from 'react';
import type { ItemObjProps } from '../ClanSettings/ItemObj';
import { categorySettingItem, categorySettingList } from '../ClanSettings/ItemObj';
import { SettingsShell } from '../SettingsShell';
import CategorySettingSidebar from './CategorySettingSidebar';
import OverviewSetting from './OverviewSetting';

interface ICategorySettingProps {
	onClose: () => void;
	category: ICategoryChannel;
}

export const CategorySetting: React.FC<ICategorySettingProps> = ({ onClose, category }) => {
	const [menu, setMenu] = useState(false);
	const [currentSetting, setCurrentSetting] = useState<ItemObjProps>(categorySettingList[0]);
	const [displayCategoryName, setDisplayCategoryName] = useState<string>(category?.category_name || '');

	const handleSettingItemClick = (settingItem: ItemObjProps) => {
		setCurrentSetting(settingItem);
		setMenu(false);
	};

	useEffect(() => {
		setDisplayCategoryName(category?.category_name || '');
	}, [category?.category_name]);

	return (
		<SettingsShell
			contextTitle={displayCategoryName || category?.category_name || 'Category'}
			contextIcon={<MezonIcon icon={MzIcons16.mzFolder} />}
			sectionTitle={currentSetting.name}
			onClose={onClose}
			closeButtonE2eId={generateE2eId('clan_page.settings.button.exit')}
			menuIsOpen={menu}
			onToggleMenu={() => setMenu((prev) => !prev)}
			onCloseMenu={() => setMenu(false)}
			compact
			stopMouseDownPropagation
			zIndexClassName="z-30"
			sidebar={
				<CategorySettingSidebar
					onClickItem={handleSettingItemClick}
					handleMenu={(value: boolean) => setMenu(value)}
					currentSetting={currentSetting}
					category={category}
					displayCategoryName={displayCategoryName}
				/>
			}
		>
			<div className="text-theme-primary-active">
				<h2 className="text-xl font-semibold tracking-tight mb-5 text-theme-primary-active">{currentSetting.name}</h2>
				{currentSetting.id === categorySettingItem.OVERVIEW && (
					<OverviewSetting category={category} onClose={onClose} onDisplayNameChange={setDisplayCategoryName} />
				)}
			</div>
		</SettingsShell>
	);
};
