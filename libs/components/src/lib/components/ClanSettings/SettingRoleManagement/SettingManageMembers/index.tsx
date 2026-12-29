import { useRoles } from '@mezon/core';
import type { AddedChannelUserProfile, RolesClanEntity } from '@mezon/store';
import {
	getNewAddMembers,
	getSelectedRoleId,
	selectAllUserClans,
	selectCurrentClanId,
	selectCurrentRoleIcon,
	setAddMemberRoles,
	useAppDispatch,
	usersClanActions
} from '@mezon/store';
import { InputField, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { UsersClanEntity } from '@mezon/utils';
import { createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import type { ApiMentionUser } from 'mezon-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { useEnsureVisibleClanMembers } from '../../../../hooks/useEnsureVisibleClanMembers';
import { AvatarImage } from '../../../AvatarImage/AvatarImage';
import { rankByMatch, searchNeedle, serverRowsFor } from '../../../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, memberNames, useRemoteClanMembers } from '../../../ChannelSetting/Component/useRemoteClanMembers';
import { ProNameBadge, UserAvatarFrame } from '../../../ProfileBadges';
import { AddMembersModal } from '../AddMembersModal';

const SettingManageMembers = ({ RolesClan, hasPermissionEdit }: { RolesClan: RolesClanEntity[]; hasPermissionEdit: boolean }) => {
	const { t } = useTranslation('clanRoles');
	const { updateRole } = useRoles();
	const dispatchRole = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const addUsers: string[] = useSelector(getNewAddMembers);
	const clickRole = useSelector(getSelectedRoleId);
	const usersClan = useSelector(selectAllUserClans);
	const profileCache = useSelector(
		(state: {
			usersClan?: {
				byClans?: Record<string, { profileCache?: Record<string, UsersClanEntity> }>;
			};
		}) => (currentClanId ? state?.usersClan?.byClans?.[currentClanId]?.profileCache : undefined)
	);
	const [searchTerm, setSearchTerm] = useState('');
	const [openModal, setOpenModal] = useState<boolean>(false);
	const [addedProfiles, setAddedProfiles] = useState<Record<string, AddedChannelUserProfile>>({});
	const knownRemoteRef = useRef(new Map<string, ApiMentionUser>());
	const prevClanIdRef = useRef(currentClanId);
	const activeRole = RolesClan.find((role) => role.id === clickRole);
	const currentRoleIcon = useSelector(selectCurrentRoleIcon);

	const localResolvedUsers = useMemo(() => {
		const usersClanById = new Map<string, UsersClanEntity>();
		if (profileCache) {
			for (const member of Object.values(profileCache)) {
				if (member?.id) {
					usersClanById.set(member.id, member);
				}
			}
		}
		for (const member of usersClan) {
			if (member.id) {
				usersClanById.set(member.id, member);
			}
		}
		const roleUsersById = new Map<string, NonNullable<NonNullable<RolesClanEntity['role_user_list']>['role_users']>[number]>();
		for (const roleUser of activeRole?.role_user_list?.role_users ?? []) {
			if (roleUser?.id) {
				roleUsersById.set(roleUser.id, roleUser);
			}
		}
		const seen = new Set<string>();
		const resolved: UsersClanEntity[] = [];
		for (const id of addUsers) {
			if (!id || seen.has(id)) continue;
			seen.add(id);
			const clanMember = usersClanById.get(id);
			if (clanMember) {
				resolved.push(clanMember);
				continue;
			}
			const roleUser = roleUsersById.get(id);
			if (roleUser && (roleUser.username || roleUser.display_name || roleUser.avatar_url)) {
				resolved.push({
					id,
					user: {
						id,
						username: roleUser.username,
						display_name: roleUser.display_name,
						avatar_url: roleUser.avatar_url
					}
				});
				continue;
			}
			const added = addedProfiles[id];
			if (added && (added.username || added.display_name || added.avatar)) {
				resolved.push({
					id,
					user: {
						id,
						username: added.username,
						display_name: added.display_name,
						avatar_url: added.avatar
					}
				});
			}
		}
		return resolved;
	}, [addUsers, usersClan, profileCache, activeRole, addedProfiles]);

	const needle = searchNeedle(searchTerm);
	const hasLocalMatch = useMemo(() => {
		if (!needle) return false;
		const named = localResolvedUsers.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return serverRowsFor({ needle: '', users: named }, needle).length > 0;
	}, [localResolvedUsers, needle]);
	const { users: remoteUsers, pending: remotePending } = useRemoteClanMembers(searchTerm, { hasLocalMatch });

	useEffect(() => {
		if (prevClanIdRef.current !== currentClanId) {
			prevClanIdRef.current = currentClanId;
			knownRemoteRef.current.clear();
		}
	}, [currentClanId]);

	useEffect(() => {
		for (const user of remoteUsers) {
			if (user.id) {
				knownRemoteRef.current.set(user.id, user);
			}
		}
	}, [remoteUsers]);

	useEffect(() => {
		setAddedProfiles({});
	}, [clickRole]);

	const handleAddMemberProfiles = useCallback((profiles: Record<string, AddedChannelUserProfile>) => {
		setAddedProfiles((prev) => ({ ...prev, ...profiles }));
	}, []);

	const commonUsers = useMemo(() => {
		const localById = new Map<string, UsersClanEntity>();
		for (const member of localResolvedUsers) {
			const id = member.id || member.user?.id;
			if (id) localById.set(id, member);
		}
		const remoteUsersById = new Map<string, ApiMentionUser>(knownRemoteRef.current);
		for (const user of remoteUsers) {
			if (user.id) {
				remoteUsersById.set(user.id, user);
			}
		}
		const seen = new Set<string>();
		const resolved: UsersClanEntity[] = [];
		for (const id of addUsers) {
			if (!id || seen.has(id)) continue;
			seen.add(id);
			const localMember = localById.get(id);
			if (localMember) {
				resolved.push(localMember);
				continue;
			}
			const remoteUser = remoteUsersById.get(id);
			if (remoteUser) {
				resolved.push(clanUserFromMentionUser(remoteUser));
				continue;
			}
			resolved.push({ id, user: { id, username: id } });
		}
		return resolved;
	}, [addUsers, localResolvedUsers, remoteUsers]);

	const searchResults = useMemo(() => {
		if (!needle) return commonUsers;
		const remoteIds = hasLocalMatch ? new Set<string>() : new Set(remoteUsers.map((u) => u.id).filter((id): id is string => Boolean(id)));
		const matched = commonUsers.filter((member) => {
			const id = member?.user?.id || member?.id || '';
			if (id && remoteIds.has(id)) return true;
			const named = {
				...member,
				display_name: member.user?.display_name,
				username: member.user?.username
			};
			return serverRowsFor({ needle: '', users: [named] }, needle).length > 0;
		});
		return rankByMatch(matched, needle, memberNames);
	}, [commonUsers, needle, hasLocalMatch, remoteUsers]);

	const rowLookupIds = useMemo(
		() =>
			searchResults.map((member) => {
				const id = member?.user?.id || member?.id || '';
				if (!id) return undefined;
				const hasName = Boolean(member.clan_nick || member.user?.display_name || (member.user?.username && member.user.username !== id));
				return hasName ? undefined : id;
			}),
		[searchResults]
	);

	const { listRef, onScroll } = useEnsureVisibleClanMembers<HTMLUListElement>(currentClanId ?? '', rowLookupIds);

	const handleOpenModal = () => {
		setOpenModal(true);
	};

	const handleCloseModal = () => {
		setOpenModal(false);
	};

	const isNewRole = clickRole === t('roleManagement.newRoleDefault');
	useEffect(() => {
		if (!isNewRole) {
			const memberIDRoles = activeRole?.role_user_list?.role_users?.map((member) => member.id) || [];
			dispatchRole(setAddMemberRoles(memberIDRoles));
		}
	}, [activeRole, clickRole, dispatchRole, isNewRole]);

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
				<ul ref={listRef} onScroll={onScroll} className="flex flex-col gap-y-4 max-h-listMemberRole overflow-y-auto thread-scroll">
					{searchResults.map((member: UsersClanEntity) => {
						const memberId = member?.user?.id || member?.id || '';
						return (
							<ItemMember
								key={memberId}
								id={memberId}
								username={member?.user?.username}
								displayName={member?.user?.display_name}
								clanName={member?.clan_nick}
								clanAvatar={member.clan_avatar}
								avatar={member?.user?.avatar_url}
								isNewRole={isNewRole}
								hasPermissionEdit={hasPermissionEdit}
								onRemove={() => handleRemoveMember(memberId)}
							/>
						);
					})}
				</ul>
			) : remotePending ? (
				<div className="flex justify-center items-center h-full mt-12">
					<p role="status" className="text-theme-primary">
						{t('setupMember.loading', { defaultValue: 'Searching...' })}
					</p>
				</div>
			) : (
				<div className="flex justify-center items-center h-full mt-12">
					<p className="text-theme-primary">{t('setupMember.noMembersFound')}</p>
				</div>
			)}
			<AddMembersModal
				isOpen={openModal}
				onClose={handleCloseModal}
				RolesClan={RolesClan}
				hasPermissionEdit={hasPermissionEdit}
				onAddMemberProfiles={handleAddMemberProfiles}
			/>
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
