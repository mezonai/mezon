import { selectAllRolesClan } from '@mezon/store';
import { ThemeManager, adaptRoleColor } from '@mezon/themes';
import { DEFAULT_ROLE_COLOR } from '@mezon/utils';
import React, { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { useSelector } from 'react-redux';

type ColorRoleContextType = {
	getUserHighestRoleColor: (userId: string) => string;
	getUserHighestRoleIcon: (userId: string) => string;
};

const ColorRoleContext = createContext<ColorRoleContextType | null>(null);

export const useColorRole = () => {
	const context = useContext(ColorRoleContext);
	if (!context) {
		throw new Error('useColorRole must be used within a ColorRoleProvider');
	}
	return context;
};

export function adaptRoleColorForSurfaces(rawHex: string, surfaces: string[], targetContrast: number): string {
	let color = rawHex;
	for (let pass = 0; pass < 2; pass++) {
		for (const bg of surfaces) {
			if (bg) {
				color = adaptRoleColor(color, bg, targetContrast);
			}
		}
	}
	return color;
}

export const ColorRoleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const rolesClan = useSelector(selectAllRolesClan);
	const surface = useSyncExternalStore(ThemeManager.subscribe, ThemeManager.getActiveSurfaceContext, ThemeManager.getActiveSurfaceContext);

	const adaptedDefaultColor = useMemo(
		() => adaptRoleColorForSurfaces(DEFAULT_ROLE_COLOR, [surface.chatHex, surface.sideHex, surface.mentionBgHex], surface.targetContrast),
		[surface.chatHex, surface.sideHex, surface.mentionBgHex, surface.targetContrast]
	);

	const userColorMap = useMemo(() => {
		const map = new Map<string, { color: string; icon: string; max_level_permission: number }>();
		const surfaces = [surface.chatHex, surface.sideHex, surface.mentionBgHex];

		rolesClan.forEach((role) => {
			if (!role?.id) return;
			const roleLevel = role.max_level_permission ?? 0;
			const rawColor = role.color || DEFAULT_ROLE_COLOR;
			const roleColor = adaptRoleColorForSurfaces(rawColor, surfaces, surface.targetContrast);
			const roleIcon = role?.role_icon || '';

			role?.role_user_list?.role_users?.forEach((user) => {
				if (!user?.id) return;

				const existing = map.get(user.id);

				if (!existing) {
					map.set(user.id, { color: roleColor, icon: roleIcon, max_level_permission: roleLevel });
					return;
				} else if (!existing.icon) {
					map.set(user.id, {
						color: existing.color,
						icon: roleIcon,
						max_level_permission: existing.max_level_permission
					});
					return;
				}
			});
		});

		return map;
	}, [rolesClan, surface.chatHex, surface.sideHex, surface.mentionBgHex, surface.targetContrast]);

	const contextValue = useMemo(
		() => ({
			getUserHighestRoleColor: (userId: string) => userColorMap.get(userId)?.color || adaptedDefaultColor,
			getUserHighestRoleIcon: (userId: string) => userColorMap.get(userId)?.icon || ''
		}),
		[userColorMap, adaptedDefaultColor]
	);

	return <ColorRoleContext.Provider value={contextValue}>{children}</ColorRoleContext.Provider>;
};
