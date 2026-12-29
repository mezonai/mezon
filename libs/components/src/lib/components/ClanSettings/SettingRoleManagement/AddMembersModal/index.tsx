import { useRoles } from '@mezon/core';
import type { AddedChannelUserProfile, RolesClanEntity } from '@mezon/store';
import {
	getSelectedRoleId,
	selectAllUserClans,
	selectCurrentClanId,
	selectCurrentRoleIcon,
	selectTheme,
	setAddMemberRoles,
	usersClanActions
} from '@mezon/store';
import { ButtonLoading, InputField, MezonIcon, MzIcons20 } from '@mezon/ui';
import { ThemeApp, createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { AvatarImage } from '../../../AvatarImage/AvatarImage';
import { rankByMatch, searchNeedle, serverRowsFor } from '../../../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, memberNames, useRemoteClanMembers } from '../../../ChannelSetting/Component/useRemoteClanMembers';
import { ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';
interface ModalProps {
	isOpen: boolean;
	RolesClan: RolesClanEntity[];
	onClose: () => void;
	hasPermissionEdit: boolean;
	onAddMemberProfiles?: (profiles: Record<string, AddedChannelUserProfile>) => void;
}

export const AddMembersModal: React.FC<ModalProps> = ({ isOpen, RolesClan, onClose, hasPermissionEdit, onAddMemberProfiles }) => {
	const { t } = useTranslation('clanRoles');
	const dispatch = useDispatch();
	const appearanceTheme = useSelector(selectTheme);
	const currentClanId = useSelector(selectCurrentClanId);
	const usersClan = useSelector(selectAllUserClans);
	const selectedRoleId = useSelector(getSelectedRoleId);
	const currentRoleIcon = useSelector(selectCurrentRoleIcon);

	const { updateRole } = useRoles();

	const [searchTerm, setSearchTerm] = useState('');
	const [selectedUserIds, setSelectedUserIds] = useState<Record<string, boolean>>({});

	const selectedRole = useMemo(() => {
		return RolesClan.find((role) => role.id === selectedRoleId);
	}, [RolesClan, selectedRoleId]);

	const userIdsInSelectedRole = useMemo(() => {
		return selectedRole?.role_user_list?.role_users?.reduce<Record<string, boolean>>((ids, user) => {
			if (user.id) {
				ids[user.id] = true;
			}
			return ids;
		}, {});
	}, [selectedRole]);

	const usersNotInSelectedRole = useMemo(() => {
		if (!userIdsInSelectedRole) {
			return [...usersClan];
		}
		return usersClan.filter((user) => !userIdsInSelectedRole[user.id]);
	}, [usersClan, userIdsInSelectedRole]);

	const needle = searchNeedle(searchTerm);
	const localMatches = useMemo(() => {
		const namedLocal = usersNotInSelectedRole.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return needle ? serverRowsFor({ needle: '', users: namedLocal }, needle) : usersNotInSelectedRole;
	}, [usersNotInSelectedRole, needle]);
	const hasLocalMatch = Boolean(needle) && localMatches.length > 0;
	const {
		users: remoteUsers,
		pending: remotePending,
		profilesOf,
		saveSelectedUsers
	} = useRemoteClanMembers(isOpen ? searchTerm : '', { hasLocalMatch });

	const displayUsers = useMemo(() => {
		const remoteMatches =
			needle && !hasLocalMatch
				? remoteUsers.filter((user) => Boolean(user.id) && !userIdsInSelectedRole?.[user.id!]).map(clanUserFromMentionUser)
				: [];
		return rankByMatch([...localMatches, ...remoteMatches], needle, memberNames);
	}, [needle, hasLocalMatch, localMatches, remoteUsers, userIdsInSelectedRole]);

	const handleUserToggle = useCallback((id: string, checked: boolean) => {
		setSelectedUserIds((userIds) => {
			const temp = { ...userIds };
			if (checked) {
				return { ...temp, [id]: checked };
			}
			delete temp[id];
			return temp;
		});
	}, []);

	const handleUpdateRole = useCallback(async () => {
		if (!hasPermissionEdit) {
			toast.error(t('roleManagement.noPermissionToEditRole'));
			return;
		}
		const userIds = Object.keys(selectedUserIds);
		saveSelectedUsers?.(userIds);
		const addedProfiles = profilesOf(userIds);
		for (const member of displayUsers) {
			if (member.id && selectedUserIds[member.id] && !addedProfiles[member.id]) {
				addedProfiles[member.id] = {
					username: member.user?.username ?? '',
					display_name: member.clan_nick || member.user?.display_name || '',
					avatar: member.clan_avatar || member.user?.avatar_url || ''
				};
			}
		}

		if (selectedRoleId === t('roleManagement.newRoleDefault')) {
			dispatch(setAddMemberRoles(userIds));
		} else {
			await updateRole(
				currentClanId ?? '',
				selectedRoleId,
				selectedRole?.title ?? '',
				selectedRole?.color ?? '',
				userIds,
				[],
				[],
				[],
				currentRoleIcon,
				addedProfiles
			);
		}
		if (Object.keys(addedProfiles).length > 0) {
			onAddMemberProfiles?.(addedProfiles);
		}
		dispatch(
			usersClanActions.updateManyRoleIds({
				clanId: currentClanId as string,
				updates: userIds.map((id) => ({ userId: id, roleId: selectedRoleId, clanId: currentClanId }))
			})
		);
		onClose();
	}, [
		selectedRoleId,
		currentClanId,
		selectedRole,
		selectedUserIds,
		hasPermissionEdit,
		profilesOf,
		saveSelectedUsers,
		displayUsers,
		onAddMemberProfiles,
		currentRoleIcon,
		updateRole,
		dispatch,
		onClose,
		t
	]);

	useEffect(() => {
		if (!isOpen) {
			setSelectedUserIds({});
			setSearchTerm('');
		}
	}, [isOpen]);

	return (
		isOpen && (
			<div
				className={`fixed  inset-0 flex items-center justify-center z-50 ${appearanceTheme === ThemeApp.Light && 'lightModeScrollBarMention'}`}
			>
				<div className="fixed inset-0 bg-black opacity-80"></div>
				<div className="mz-glass-modal bg-theme-setting-primary text-theme-primary relative z-10 p-6 rounded-[5px] text-center w-[440px] mx-4 md:mx-0 flex flex-col justify-between gap-y-2">
					<div>
						<h2 className="text-2xl font-semibold text-theme-primary-active">{t('setupMember.addMember')}</h2>
						<p className=" text-[16px] mb-4 font-light inline-flex gap-x-2 items-center">
							<MezonIcon icon={MzIcons20.mzRole} className="text-[var(--mz-icon)]" />
							{selectedRole?.title}
						</p>
						<div className="w-full flex mb-3">
							<InputField
								className="flex-grow rounded w-full p-2 focus:outline-none  text-base"
								type="text"
								placeholder={t('setupMember.searchMembers')}
								value={searchTerm}
								onChange={(e) => setSearchTerm(e.target.value)}
							/>
						</div>
						<p className="text-xs font-bold uppercase mb-2 text-left">{t('members')}</p>
						<div className="overflow-y-auto thread-scroll">
							<ul className="flex flex-col gap-y-[5px] max-h-[200px] font-light text-sm ">
								{displayUsers.map((user) => (
									<ItemMemberModal
										key={user?.id}
										id={user?.id}
										username={user?.user?.username}
										displayName={user?.user?.display_name}
										clanName={user?.clan_nick}
										clanAvatar={user.clan_avatar}
										avatar={user?.user?.avatar_url}
										checked={Boolean(selectedUserIds[user.id])}
										onHandle={(checked: boolean) => handleUserToggle(user.id, checked)}
									/>
								))}
							</ul>
							{displayUsers.length === 0 && remotePending && (
								<p role="status" className="text-sm text-theme-primary py-2">
									{t('setupMember.loading', { defaultValue: 'Searching...' })}
								</p>
							)}
						</div>
					</div>
					<div className="flex justify-center text-[14px] gap-x-7">
						<button color="gray" onClick={onClose} className="px-4 py-2 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400 ">
							{t('roleDetail.doNotSave')}
						</button>
						<ButtonLoading
							label={t('setupMember.add')}
							className="px-4 py-2 btn-primary-hover btn-primary  rounded-lg "
							onClick={handleUpdateRole}
						/>
					</div>
				</div>
			</div>
		)
	);
};

type ItemMemberModalProps = {
	id?: string;
	username?: string;
	displayName?: string;
	clanName?: string;
	clanAvatar?: string;
	avatar?: string;
	checked: boolean;
	onHandle: (value: boolean) => void;
};

const ItemMemberModal = (props: ItemMemberModalProps) => {
	const { id = '', username = '', displayName = '', clanName = '', clanAvatar = '', avatar = '', checked = false, onHandle } = props;
	const namePrioritize = getNameForPrioritize(clanName, displayName, username);
	const avatarPrioritize = getAvatarForPrioritize(clanAvatar, avatar);
	return (
		<li key={id}>
			<label htmlFor={id} className="w-full inline-flex justify-between items-center bg-item-theme-hover cursor-pointer">
				<div className="inline-flex items-center min-w-0 gap-x-2">
					<UserAvatarFrame userId={id}>
						<AvatarImage
							alt={username}
							username={username}
							className="min-w-5 min-h-5 max-w-5 max-h-5"
							srcImgProxy={createImgproxyUrl(avatarPrioritize ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatarPrioritize}
							classNameText="text-[9px] pt-[3px]"
						/>
					</UserAvatarFrame>
					<div className="inline-flex items-center min-w-0">
						<p className="font-semibold one-line">{namePrioritize}</p>
						<ProNameBadge userId={id} className="ml-1" />
					</div>
					<p className="text-contentTertiary one-line">{username}</p>
				</div>
				<input id={id} type="checkbox" checked={checked} onChange={(event) => onHandle(event.target.checked)} />
			</label>
		</li>
	);
};
