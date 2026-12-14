import { ThemeManager, adaptRoleColor } from '@mezon/themes';
import { DEFAULT_ROLE_COLOR, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import React, { useSyncExternalStore } from 'react';

interface IRoleNameCardProps {
	roleName: string;
	roleColor: string;
	roleIcon: string;
	classNames?: string;
}

const RoleNameCard: React.FC<IRoleNameCardProps> = ({ roleName, roleColor, roleIcon, classNames }) => {
	const surface = useSyncExternalStore(ThemeManager.subscribe, ThemeManager.getActiveSurfaceContext, ThemeManager.getActiveSurfaceContext);
	const adaptedDotColor = adaptRoleColor(roleColor || DEFAULT_ROLE_COLOR, surface.sideHex, surface.isHighContrast ? 4.5 : 3.0);

	return (
		<span
			className={`inline-flex gap-x-1 items-center text-xs rounded p-1 bg-item-theme border-theme-primary text-theme-primary-active truncate max-w-24 ${classNames || ''}`}
		>
			<div className="text-transparent size-3 rounded-full flex-shrink-0" style={{ backgroundColor: adaptedDotColor }} />
			{roleIcon && <img src={createImgproxyUrl(roleIcon)} alt="" className="size-3 flex-shrink-0" />}
			<span
				className="text-xs font-medium px-1 truncate max-w-16 leading-[15px]"
				data-e2e={generateE2eId('clan_page.member_list.role_settings.exist_role.role_name')}
			>
				{roleName}
			</span>
		</span>
	);
};

export default RoleNameCard;
