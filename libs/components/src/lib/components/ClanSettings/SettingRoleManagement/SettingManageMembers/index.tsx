import { useRoles } from '@mezon/core';
import type { RolesClanEntity } from '@mezon/store';
import {
	getNewAddMembers,
	getSelectedRoleId,
	selectAllUserClans,
	selectCurrentClanId,
	selectCurrentRoleIcon,
	setAddMemberRoles,
	usersClanActions
} from '@mezon/store';
import { InputField, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { UsersClanEntity } from '@mezon/utils';
import { createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { AvatarImage } from '../../../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';
import { AddMembersModal } from '../AddMembersModal';

const SettingManageMembers = ({ RolesClan, hasPermissionEdit }: { RolesClan: RolesClanEntity[]; hasPermissionEdit: boolean }) => {
	const { t } = useTranslation('clanRoles');
	const { updateRole } = useRoles();
	const dispatchRole = useDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const addUsers: string[] = useSelector(getNewAddMembers);
	const clickRole = useSelector(getSelectedRoleId);
	const usersClan = useSelector(selectAllUserClans);
	const [searchTerm, setSearchTerm] = useState('');
	const [openModal, setOpenModal] = useState<boolean>(false);
	const activeRole = RolesClan.find((role) => role.id === clickRole);
	const commonUsers = usersClan.filter((user) => addUsers.includes(user.id));
	const currentRoleIcon = useSelector(selectCurrentRoleIcon);

	const [searchResults, setSearchResults] = useState<any[]>(commonUsers);
	const handleOpenModal = () => {
		setOpenModal(true);
	};

	const handleCloseModal = () => {
		setOpenModal(false);
	};

	useEffect(() => {
		const results = commonUsers.filter((member) => {
			const clanName = member?.clan_nick?.toLowerCase();
			const displayName = member.user?.display_name?.toLowerCase();
			const username = member.user?.username?.toLowerCase();
			const lowerCaseSearchTerm = searchTerm.toLowerCase();
			return clanName?.includes(lowerCaseSearchTerm) || displayName?.includes(lowerCaseSearchTerm) || username?.includes(lowerCaseSearchTerm);
		});
		setSearchResults(results || []);
	}, [searchTerm, addUsers, clickRole]);

	const isNewRole = clickRole === t('roleManagement.newRoleDefault');
	useEffect(() => {
		if (!isNewRole) {
			const memberIDRoles = activeRole?.role_user_list?.role_users?.map((member) => member.id) || [];
			dispatchRole(setAddMemberRoles(memberIDRoles));
		}
	}, [activeRole, clickRole, dispatchRole]);

	const handleRemoveMember = async (userID: string) => {
		if (!hasPermissionEdit) {
			toast.error(t('roleManagement.noPermissionToEditRole'));
			return;
		}
		const userIDArray = userID?.split(',');
		await updateRole(currentClanId ?? '', clickRole, activeRole?.title ?? '', activeRole?.color ?? '', [], [], userIDArray, [], currentRoleIcon);

		userIDArray?.forEach((id) => {
			if (id) {
				dispatchRole(
					usersClanActions.removeRoleIdUser({
						clanId: currentClanId as string,
						id: clickRole,
						userId: id
					})
				);
			}
		});
	};
	return (
		<div>
			<div className="w-full flex gap-x-1.5 sbm:gap-x-3 pr-1 sbm:pr-5">
				<InputField
					className="flex-1 min-w-0 sbm:flex-grow text-[13px] sbm:text-[15px] py-[5px] sbm:py-[7px] px-[10px] sbm:px-[16px] font-normal border-theme-primary bg-input-secondary focus:outline focus:outline-1  outline-[#006ce7]"
					type="text"
					needOutline={true}
					placeholder={t('setupMember.searchMembers')}
					value={searchTerm}
					onChange={(e) => setSearchTerm(e.target.value)}
				/>
				<button
					className={`flex-shrink-0 sbm:flex-grow text-[11px] sbm:text-[15px] rounded-lg py-[5px] px-1.5 sbm:py-[3px] sbm:px-2 text-nowrap font-medium text-white ${
						hasPermissionEdit ? 'bg-indigo-500 hover:bg-indigo-600 cursor-pointer' : 'bg-indigo-500 opacity-50 cursor-not-allowed'
					}`}
					onClick={() => {
						if (!hasPermissionEdit) {
							toast.error(t('roleManagement.noPermissionToEditRole'));
							return;
						}
						handleOpenModal();
					}}
					disabled={!hasPermissionEdit}
				>
					{t('setupMember.addMember')}
				</button>
			</div>
			<br />

			{searchResults.length > 0 ? (
				<ul className="flex flex-col gap-y-4 max-h-listMemberRole overflow-y-auto thread-scroll">
					{searchResults.map((member: UsersClanEntity) => (
						<ItemMember
							key={member?.user?.id}
							id={member?.user?.id}
							username={member?.user?.username}
							displayName={member?.user?.display_name}
							clanName={member?.clan_nick}
							clanAvatar={member.clan_avatar}
							avatar={member?.user?.avatar_url}
							isNewRole={isNewRole}
							hasPermissionEdit={hasPermissionEdit}
							onRemove={() => handleRemoveMember(member?.user?.id || '')}
						/>
					))}
				</ul>
			) : (
				<div className="flex justify-center items-center h-full mt-12">
					<p className="text-theme-primary">{t('setupMember.noMembersFound')}</p>
				</div>
			)}
			<AddMembersModal isOpen={openModal} onClose={handleCloseModal} RolesClan={RolesClan} hasPermissionEdit={hasPermissionEdit} />
		</div>
	);
};

export default SettingManageMembers;

type ItemMemberProps = {
	id?: string;
	username?: string;
	displayName?: string;
	clanName?: string;
	clanAvatar?: string;
	avatar?: string;
	isNewRole: boolean;
	hasPermissionEdit: boolean;
	onRemove: () => void;
};

const ItemMember = (props: ItemMemberProps) => {
	const { id = '', username = '', displayName = '', clanName = '', clanAvatar = '', avatar = '', isNewRole, hasPermissionEdit, onRemove } = props;
	const namePrioritize = getNameForPrioritize(clanName, displayName, username);
	const avatarPrioritize = getAvatarForPrioritize(clanAvatar, avatar);
	return (
		<li key={id} className="flex justify-between items-center">
			<div className="flex items-center min-w-0 gap-x-2">
				<UserAvatarFrame userId={id}>
					<AvatarImage
						alt={username}
						username={username}
						className="min-w-6 min-h-6 max-w-6 max-h-6"
						srcImgProxy={createImgproxyUrl(avatarPrioritize ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
						src={avatarPrioritize}
					/>
				</UserAvatarFrame>
				<div className="flex items-center min-w-0">
					<span className="font-medium one-line">{namePrioritize}</span>
					<ProNameBadge userId={id} className="ml-1" />
				</div>
				<span className="font-light">{username}</span>
			</div>
			{!isNewRole && hasPermissionEdit ? (
				<div
					onClick={onRemove}
					className="w-4 h-4 rounded-full flex justify-center items-center mr-5 cursor-pointer hover:text-red-500 group/mzi"
				>
					<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-red-500" />
				</div>
			) : null}
		</li>
	);
};
