import { channelUsersActions, selectAllRolesClan, selectCurrentClanId, selectRolesByChannelId, useAppDispatch } from '@mezon/store';
import { ThemeManager, adaptRoleColor } from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { DEFAULT_ROLE_COLOR, createImgproxyUrl, generateE2eId } from '@mezon/utils';
import React, { useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
type ListRolePermissionProps = {
	channel: IChannel;
	selectedRoleIds: string[];
	setSelectedRoleIds?: (roleIds: string[]) => void;
};

const ListRolePermission = (props: ListRolePermissionProps) => {
	const { channel, selectedRoleIds, setSelectedRoleIds } = props;
	const { t } = useTranslation('common');
	const dispatch = useAppDispatch();
	const RolesChannel = useSelector(selectRolesByChannelId(channel.id));
	const currentClanId = useSelector(selectCurrentClanId);
	const RolesClan = useSelector(selectAllRolesClan);
	const surface = useSyncExternalStore(ThemeManager.subscribe, ThemeManager.getActiveSurfaceContext, ThemeManager.getActiveSurfaceContext);
	const iconTargetContrast = surface.isHighContrast ? 4.5 : 3.0;
	const activeChannelRoles = useMemo(
		() => RolesChannel.filter((role) => typeof role.role_channel_active === 'number' && role.role_channel_active === 1),
		[RolesChannel]
	);
	const rolesNotOnChannel = useMemo(
		() => RolesClan.filter((role) => !activeChannelRoles.some((channelRole) => channelRole.id === role.id)),
		[RolesClan, activeChannelRoles]
	);

	const listRolesInChannel = useMemo(() => {
		if (channel.channel_private === 1) {
			return activeChannelRoles;
		}
		return rolesNotOnChannel.filter((role) => props.selectedRoleIds.includes(role.id));
	}, [channel.channel_private, activeChannelRoles, rolesNotOnChannel, props.selectedRoleIds]);

	const deleteRole = async (roleId: string) => {
		setSelectedRoleIds?.(selectedRoleIds.filter((id) => id !== roleId));
		if (channel.channel_private !== 1) {
			return;
		}
		if (!activeChannelRoles.some((role) => role.id === roleId)) {
			return;
		}
		const body = {
			channelId: channel.id,
			clanId: currentClanId || '',
			roleId,
			channelType: channel.type
		};
		await dispatch(channelUsersActions.removeChannelRole(body));
	};
	return listRolesInChannel.length !== 0 ? (
		listRolesInChannel.map((role) => (
			<div
				className={`flex justify-between text-theme-primary py-2 rounded`}
				key={role.id}
				data-e2e={generateE2eId('channel_setting_page.permissions.section.member_role_management.role_list.role_item')}
			>
				<div className="flex gap-x-2 items-center">
					{role.role_icon ? (
						<img src={createImgproxyUrl(role.role_icon)} alt="role icon" className="w-5 h-5 min-w-5 rounded" />
					) : (
						<MezonIcon
							icon={MzIcons20.mzRole}
							className="min-w-5"
							style={{ color: adaptRoleColor(role.color || DEFAULT_ROLE_COLOR, surface.sideHex, iconTargetContrast) }}
						/>
					)}
					<p className="text-sm">{role.title}</p>
				</div>
				<div className="flex items-center gap-x-2">
					<p className="text-xs ">{t('role')}</p>
					<div
						onClick={() => deleteRole(role?.id || '')}
						role="button"
						data-e2e={generateE2eId('channel_setting_page.permissions.section.member_role_management.role_list.button_remove')}
					>
						<MezonIcon icon={MzIcons16.mzCloseCircle} className="cursor-pointer text-[var(--mz-icon)]" />
					</div>
				</div>
			</div>
		))
	) : (
		<div className={`flex justify-between text-theme-primary py-2 rounded`}>
			<div className="flex gap-x-2 items-center">
				<MezonIcon icon={MzIcons20.mzRole} className="min-w-5 text-[var(--mz-icon)]" />
				<p className="text-sm ">{t('noRoles')}</p>
			</div>
		</div>
	);
};

export default React.memo(ListRolePermission);
