import { useClanOwner, useRoles } from '@mezon/core';
import type { RolesClanEntity } from '@mezon/store';
import {
	getIsShow,
	getNewAddMembers,
	getNewAddPermissions,
	getNewColorRole,
	getNewNameRole,
	getNewRoleIcon,
	getRemovePermissions,
	getSelectedRoleId,
	roleSlice,
	selectCurrentClanId,
	selectCurrentRoleIcon,
	selectUserMaxPermissionLevel,
	setColorRoleNew,
	setCurrentRoleIcon,
	setNameRoleNew,
	setSelectedPermissions,
	setSelectedRoleId,
	usersClanActions
} from '@mezon/store';
import { generateE2eId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { SettingUserClanProfileSave } from '../../SettingProfile/SettingRightClanProfile/SettingUserClanProfileSave';
import { checkHasPermissionEditRole } from '../SettingMainRoles/listActiveRole';
import SettingListRole from './SettingListRole';
import SettingValueDisplayRole from './SettingOptionRole';
type EditNewRole = {
	flagOption: boolean;
	rolesClan: RolesClanEntity[];
	handleClose: () => void;
};
export type ModalSettingSave = {
	flagOption: boolean;
	handleClose: () => void;
	handleUpdateUser: () => Promise<void>;
};
const ServerSettingRoleManagement = (props: EditNewRole) => {
	const { t } = useTranslation('clanRoles');
	const { rolesClan, flagOption } = props;
	const { createRole, updateRole } = useRoles();
	const isClanOwner = useClanOwner();
	const userMaxPermissionLevel = useSelector(selectUserMaxPermissionLevel);
	const clickRole = useSelector(getSelectedRoleId);
	const nameRole = useSelector(getNewNameRole);
	const colorRole = useSelector(getNewColorRole);
	const addPermissions = useSelector(getNewAddPermissions);
	const removePermissions = useSelector(getRemovePermissions);
	const addUsers = useSelector(getNewAddMembers);
	const dispatch = useDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const isChange = useSelector(getIsShow);
	const isCreateNewRole = clickRole === t('roleManagement.newRoleDefault');
	const activeRole = rolesClan.find((role) => role.id === clickRole);
	const hasPermissionEdit = checkHasPermissionEditRole(isClanOwner, userMaxPermissionLevel, activeRole);

	const newRoleIcon = useSelector(getNewRoleIcon);
	const currentRoleIcon = useSelector(selectCurrentRoleIcon);

	const handleClose = () => {
		if (isCreateNewRole) {
			props.handleClose();
		} else {
			const activeRole = rolesClan.find((role) => role.id === clickRole);

			const permissions = activeRole?.permission_list?.permissions;
			const permissionIds = permissions ? permissions.filter((permission) => permission.active === 1).map((permission) => permission.id) : [];
			dispatch(setNameRoleNew(activeRole?.title));
			dispatch(setColorRoleNew(activeRole?.color));
			dispatch(setSelectedPermissions(permissionIds));
			dispatch(setCurrentRoleIcon(activeRole?.role_icon || ''));
			dispatch(roleSlice.actions.setNewRoleIcon(null));
		}
	};

	const handleUpdateUser = async (hasChangeRole?: boolean) => {
		if (!nameRole || nameRole.trim() === '') {
			toast.error(t('roleManagement.roleNameIsRequired'));
			return;
		}
		if (!isCreateNewRole && !hasPermissionEdit) {
			toast.error(t('roleManagement.noPermissionToEditRole'));
			return;
		}
		if (isCreateNewRole) {
			const respond = await createRole(currentClanId || '', nameRole, colorRole, addUsers, addPermissions);
			if (!hasChangeRole) dispatch(setSelectedRoleId(respond?.id || ''));
			if (addUsers.length > 0 && respond?.id) {
				dispatch(
					usersClanActions.updateManyRoleIds({
						clanId: currentClanId as string,
						updates: addUsers.map((id) => ({ userId: id, roleId: respond.id || '', clanId: currentClanId }))
					})
				);
			}
		} else {
			const roleIcon = newRoleIcon || currentRoleIcon || '';
			await updateRole(currentClanId ?? '', clickRole, nameRole, colorRole, [], addPermissions, [], removePermissions, roleIcon);
			dispatch(roleSlice.actions.setCurrentRoleIcon(roleIcon));
			dispatch(roleSlice.actions.setNewRoleIcon(null));
		}
	};

	const saveProfile: ModalSettingSave = {
		flagOption: isChange,
		handleClose,
		handleUpdateUser
	};
	return flagOption ? (
		<>
			<div
				className="mz-role-edit-panel absolute top-0 left-0 w-full h-full pl-2 flex flex-row flex-1 shrink bg-theme-setting-primary overflow-hidden sbm:pt-[-60px] pt-[10px] max-sm:mt-10 max-sm:pt-10"
				data-e2e={generateE2eId('clan_page.settings.role.container')}
			>
				<SettingListRole handleClose={props.handleClose} RolesClan={rolesClan} handleUpdateUser={() => handleUpdateUser(true)} />
				<div className="w-2/3">
					<div className="font-semibold pl-3 text-theme-primary-active">
						{isCreateNewRole ? (
							<div className="tracking-wide text-theme-primary-active mb-4 pr-5">{t('roleManagement.newRole')}</div>
						) : (
							<div className="tracking-wide mb-4 text-theme-primary-active uppercase pr-5">
								{t('roleManagement.editRole')} - {nameRole}
							</div>
						)}
						<SettingValueDisplayRole RolesClan={rolesClan} />
					</div>
				</div>
				<SettingUserClanProfileSave PropsSave={saveProfile} />
			</div>
			<div className="mz-role-edit-divider border-l border-gray-200 dark:border-gray-500 h-screen absolute sbm:top-[-60px] top-[-10px] left-1/3" />
		</>
	) : null;
};

export default ServerSettingRoleManagement;
