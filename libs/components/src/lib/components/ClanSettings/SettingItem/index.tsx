import { selectCloseMenu, selectCurrentClanIsOnboarding } from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useSelector } from 'react-redux';
import { SettingsNavItem } from '../../SettingsShell';
import type { ItemObjProps } from '../ItemObj';

type SettingItemProps = {
	name: string;
	active?: boolean;
	onClick: () => void;
	handleMenu: (value: boolean) => void;
	setting?: ItemObjProps;
	indented?: boolean;
};

const SettingItem = ({ name, active = false, onClick, handleMenu, setting, indented = false }: SettingItemProps) => {
	const currentClanIsOnboarding = useSelector(selectCurrentClanIsOnboarding);
	const closeMenu = useSelector(selectCloseMenu);

	const handleItemClick = () => {
		onClick();
		if (closeMenu) {
			handleMenu(false);
		}
	};

	const onboardingTrailing =
		setting?.id === 'on-boarding' ? (
			<span
				className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider shrink-0 ${
					currentClanIsOnboarding ? 'text-[var(--mz-online,#16a34a)]' : 'text-theme-muted'
				}`}
				data-e2e={generateE2eId('clan_page.settings.sidebar.onboarding_status')}
			>
				<span className={`w-1.5 h-1.5 rounded-full ${currentClanIsOnboarding ? 'bg-[var(--mz-online,#16a34a)]' : 'bg-[var(--mz-icon)]'}`} />
				{currentClanIsOnboarding ? 'ON' : 'OFF'}
			</span>
		) : undefined;

	return (
		<SettingsNavItem
			label={name}
			active={active}
			indented={indented}
			onClick={handleItemClick}
			trailing={onboardingTrailing}
			e2eId={generateE2eId('clan_page.settings.sidebar.item')}
		/>
	);
};

export default SettingItem;
