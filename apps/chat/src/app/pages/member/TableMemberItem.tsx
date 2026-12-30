import type { Coords } from '@mezon/components';
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
	AvatarImage,
	ModalRemoveMemberClan,
	PanelMemberTable,
	ProNameBadge,
	TransferOwnerModal,
	UserAvatarFrame,
	UserProfileModalInner
} from '@mezon/components';
import { useChannelMembersActions, useMemberContext, useOnClickOutside, usePermissionChecker, useRoles } from '@mezon/core';
import type { RolesClanEntity } from '@mezon/store';
import {
	rolesClanActions,
	selectCurrentChannelId,
	selectCurrentClanId,
	selectRolesClanByUserId,
	selectRolesClanEntities,
	selectUserMaxPermissionLevel,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { HighlightMatchBold, MezonIcon, MzIcons16 } from '@mezon/ui';
import type { ChannelMembersEntity } from '@mezon/utils';
import {
	DEFAULT_ROLE_COLOR,
	EPermission,
	EVERYONE_ROLE_TITLE,
	createImgproxyUrl,
	generateE2eId,
	getDateLocale,
	normalizeSearchString
} from '@mezon/utils';
import { format } from 'date-fns';
import Tooltip from 'rc-tooltip';
import type { ChangeEvent, MouseEvent } from 'react';
import { memo, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import RoleNameCard from './RoleNameCard';

type TableMemberItemProps = {
	userId: string;
	username: string;
	avatar: string;
	clanJoinTime?: string;
	mezonJoinTime?: string;
	displayName: string;
};

const stopEventPropagation = (e: MouseEvent<HTMLElement>) => {
	e.stopPropagation();
};

const normalizeRoleSearchText = (value: string) => normalizeSearchString(value).replace(/Đ/g, 'D');

const TableMemberItem = ({ userId, username, avatar, clanJoinTime, mezonJoinTime, displayName }: TableMemberItemProps) => {
	const { t, i18n } = useTranslation(['common', 'memberTable']);
	const userRoles = useAppSelector((state) => selectRolesClanByUserId(state, userId));

	const userRolesClan = useMemo(() => {
		const activeRole: Record<string, string> = {};
		for (const role of userRoles) {
			activeRole[role.id] = role.id;
		}

		return {
			usersRole: activeRole,
			length: userRoles.length,
			sortedRoles: userRoles
		};
	}, [userRoles]);

	const { searchQuery } = useMemberContext();

	const [hasClanPermission] = usePermissionChecker([EPermission.manageClan]);

	const itemRef = useRef<HTMLDivElement>(null);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const currentClanId = useSelector(selectCurrentClanId);

	const [coords, setCoords] = useState<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});

	const [openUserProfile, closeUserProfile] = useModal(() => {
		return (
			<UserProfileModalInner
				userId={userId as string}
				onClose={closeUserProfile}
				isDM={false}
				user={{
					id: userId,
					user_id: userId,
					user: {
						id: userId,
						username
					}
				}}
				avatar={avatar}
			/>
		);
	}, [userId, username, avatar]);
	const member: ChannelMembersEntity = useMemo(() => {
		return {
			id: userId,
			user_id: userId,
			user: {
				username,
				id: userId,
				display_name: displayName,
				avatar_url: avatar
			}
		};
	}, [avatar, displayName, userId, username]);

	const [openConfirmTransfer, closeTransfer] = useModal(() => {
		return <TransferOwnerModal onClose={closeTransfer} member={member} />;
	}, [member]);

	const [openPanelMember, closePanelMember] = useModal(() => {
		return (
			<PanelMemberTable
				coords={coords}
				onClose={closePanelMember}
				member={member}
				onOpenProfile={openUserProfile}
				kickMember={hasClanPermission}
				handleRemoveMember={handleClickRemoveMember}
				handleTransferOwner={openConfirmTransfer}
			/>
		);
	}, [coords, openUserProfile, hasClanPermission]);

	const handleContextMenu = (e: MouseEvent<HTMLDivElement>) => {
		setCoords({
			mouseX: e.clientX,
			mouseY: e.clientY,
			distanceToBottom: window.innerHeight - e.clientY
		});
		openPanelMember();
	};

	useOnClickOutside(itemRef, closePanelMember);
	const handleClickRemoveMember = () => {
		openModalRemoveMember();
	};
	const { removeMemberClan } = useChannelMembersActions();

	const handleRemoveMember = async () => {
		const response = await removeMemberClan({ clanId: currentClanId as string, channelId: currentChannelId as string, userIds: [userId] });
		if (response) {
			toast.success(t('memberRemovedSuccessfully'));
		}
		closeModalRemoveMember();
	};

	const [openModalRemoveMember, closeModalRemoveMember] = useModal(() => {
		return <ModalRemoveMemberClan username={username} onClose={closeModalRemoveMember} onRemoveMember={handleRemoveMember} />;
	}, [username, handleRemoveMember]);

	const handleClickItem = () => {
		openUserProfile();
	};

	const memberSinceLabel = useMemo(() => {
		if (!clanJoinTime) return '';
		const d = new Date(clanJoinTime);
		if (Number.isNaN(d.getTime())) return '';
		return format(d, 'MMM dd, yyyy', { locale: getDateLocale(i18n.language) });
	}, [clanJoinTime, i18n.language]);

	const joinedMezonLabel = useMemo(() => {
		if (!mezonJoinTime) return '';
		const d = new Date(mezonJoinTime);
		if (Number.isNaN(d.getTime())) return '';
		return format(d, 'MMM dd, yyyy', { locale: getDateLocale(i18n.language) });
	}, [mezonJoinTime, i18n.language]);

	return (
		<div
			className="flex flex-row justify-between items-center h-[48px] bg-item-hover cursor-pointer border-b-theme-primary no-divider-last"
			onContextMenu={handleContextMenu}
			onClick={handleClickItem}
			ref={itemRef}
			data-e2e={generateE2eId('clan_page.member_list')}
		>
			<div className="flex-3 min-w-0 p-1">
				<div className="flex flex-row gap-2 items-center min-w-0" data-e2e={generateE2eId('clan_page.member_list.user_info')}>
					<UserAvatarFrame userId={userId}>
						<AvatarImage
							alt={username}
							username={username}
							className="min-w-9 min-h-9 max-w-9 max-h-9 shrink-0"
							srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatar}
						/>
					</UserAvatarFrame>
					<div className="flex flex-col min-w-0">
						<div className="flex items-center min-w-0">
							<p
								className="text-base font-normal truncate"
								style={{ color: userRolesClan.sortedRoles[0]?.color || DEFAULT_ROLE_COLOR }}
								data-e2e={generateE2eId('clan_page.member_list.user_info.display_name')}
							>
								{HighlightMatchBold(displayName, searchQuery)}
							</p>
							<ProNameBadge userId={userId} className="ml-1" />
						</div>
						<p className="text-[11px] truncate" data-e2e={generateE2eId('clan_page.member_list.user_info.username')}>
							{HighlightMatchBold(username, searchQuery)}
						</p>
					</div>
				</div>
			</div>

			<div className="flex-1 min-w-0 p-1 text-center">
				<span className="text-xs font-medium truncate block" data-e2e={generateE2eId('clan_page.member_list.member_since')}>
					{memberSinceLabel || '-'}
				</span>
			</div>

			<div className="flex-1 min-w-0 p-1 text-center">
				<span className="text-xs font-medium truncate block" data-e2e={generateE2eId('clan_page.member_list.join_mezon')}>
					{joinedMezonLabel || '-'}
				</span>
			</div>

			<div className="flex-2 min-w-0 p-1 text-center">
				<span className="inline-flex items-center min-w-0 max-w-full">
					{userRolesClan?.length ? (
						<>
							<RoleNameCard
								roleName={userRolesClan.sortedRoles[0].title || ''}
								roleColor={userRolesClan.sortedRoles[0].color || ''}
								roleIcon={userRolesClan.sortedRoles[0].role_icon || ''}
							/>
							{userRolesClan.length > 1 && (
								<span className="inline-flex gap-x-1 items-center text-xs rounded p-1 bg-opacity-50 hoverIconBlackImportant ml-1 shrink-0">
									<Tooltip
										overlay={
											<div className="mz-glass-elevated rounded-lg p-1 flex flex-col items-start">
												{userRolesClan.sortedRoles.slice(1).map((userRole) => (
													<div className="my-0.5" key={userRole.id}>
														<RoleNameCard
															roleName={userRole.title || ''}
															roleColor={userRole.color || ''}
															roleIcon={userRole.role_icon || ''}
														/>
													</div>
												))}
											</div>
										}
									>
										<span className="text-xs font-medium px-1 cursor-pointer leading-[15px]">+{userRolesClan.length - 1}</span>
									</Tooltip>
								</span>
							)}
						</>
					) : (
						'-'
					)}
					{hasClanPermission && (
						<Tooltip
							destroyTooltipOnHide
							overlay={
								<div
									className="mz-glass-elevated rounded-xl p-1 bg-theme-contexify border-theme-primary overflow-hidden"
									onClick={stopEventPropagation}
								>
									<div className="flex flex-col gap-1 max-w-72">
										<ListOptionRole userId={userId} userRolesClan={userRolesClan} />
									</div>
								</div>
							}
							trigger={['click']}
							placement="leftTop"
							align={{ offset: [-8, 0] }}
							overlayClassName="z-50"
						>
							<span
								title={t('addRole')}
								className="inline-flex justify-center gap-x-1 w-6 aspect-square items-center rounded bg-item-theme hoverIconBlackImportant ml-1 text-base shrink-0"
								data-e2e={generateE2eId('clan_page.member_list.role_settings.add_role.button')}
								onClick={(e) => {
									e.stopPropagation();
									e.preventDefault();
								}}
							>
								+
							</span>
						</Tooltip>
					)}
				</span>
			</div>
		</div>
	);
};

const ListOptionRole = ({
	userRolesClan,
	userId
}: {
	userRolesClan: {
		usersRole: Record<string, string>;
		length: number;
	};
	userId: string;
}) => {
	const { t } = useTranslation(['common', 'clanRoles']);
	const dispatch = useAppDispatch();
	const { updateRole } = useRoles();
	const rolesClanEntity = useSelector(selectRolesClanEntities);
	const maxPermissionLevel = useSelector(selectUserMaxPermissionLevel);
	const [isClanOwner] = usePermissionChecker([EPermission.clanOwner]);
	const currentClanId = useSelector(selectCurrentClanId);
	const [searchQuery, setSearchQuery] = useState('');

	const updateRoleUsersList = (role: RolesClanEntity, action: 'add' | 'remove') => {
		const updatedRoleUsers =
			action === 'add'
				? [...(role.role_user_list?.role_users || []), { id: userId }]
				: role.role_user_list?.role_users?.filter((user) => user.id !== userId) || [];

		dispatch(
			rolesClanActions.update({
				role: {
					...role,
					role_user_list: {
						...role.role_user_list,
						role_users: updatedRoleUsers
					}
				},
				clanId: currentClanId as string
			})
		);
	};

	const handleAddRoleMemberList = async (role: RolesClanEntity) => {
		if (userRolesClan.usersRole[role.id]) {
			await updateRole(role.clan_id || '0', role.id, role.title || '', role.color || '', [], [], [userId], [], role.role_icon || '');

			await dispatch(
				usersClanActions.removeRoleIdUser({
					id: role.id,
					userId,
					clanId: currentClanId as string
				})
			);

			updateRoleUsersList(role, 'remove');
			return;
		}

		await updateRole(role.clan_id || '0', role.id, role.title || '', role.color || '', [userId], [], [], [], role.role_icon || '');

		await dispatch(
			usersClanActions.addRoleIdUser({
				id: role.id,
				userId,
				clanId: currentClanId as string
			})
		);

		updateRoleUsersList(role, 'add');
	};

	const handleSearchChange = (e: ChangeEvent<HTMLInputElement>) => {
		setSearchQuery(e.target.value);
	};

	const handleRoleToggle = (e: ChangeEvent<HTMLInputElement>) => {
		const role = rolesClanEntity[e.currentTarget.value];
		if (role) {
			handleAddRoleMemberList(role);
		}
	};

	const orderedRoles = useMemo(() => {
		const assigned: Array<{ role: RolesClanEntity; normalizedTitle: string }> = [];
		const unassigned: Array<{ role: RolesClanEntity; normalizedTitle: string }> = [];
		for (const key in rolesClanEntity) {
			const role = rolesClanEntity[key];
			if (role && role.title !== EVERYONE_ROLE_TITLE && (isClanOwner || Number(maxPermissionLevel) > Number(role.max_level_permission || -1))) {
				const item = { role, normalizedTitle: normalizeRoleSearchText(role.title || '') };
				if (userRolesClan.usersRole[role.id]) {
					assigned.push(item);
				} else {
					unassigned.push(item);
				}
			}
		}
		return [...assigned, ...unassigned];
	}, [rolesClanEntity, isClanOwner, maxPermissionLevel, userRolesClan.usersRole]);

	const filteredRoles = useMemo(() => {
		const normalizedQuery = normalizeRoleSearchText(searchQuery.trim());
		if (!normalizedQuery) return orderedRoles;
		return orderedRoles.filter((item) => item.normalizedTitle.includes(normalizedQuery));
	}, [orderedRoles, searchQuery]);

	if (!orderedRoles.length) {
		return <span className="text-gray-500">{t('noRolesAvailable')}</span>;
	}

	const searchRolesPlaceholder = t('mainRoles.searchRoles', { ns: 'clanRoles' });

	return (
		<div className="flex flex-col gap-1 min-w-44">
			<div className="shrink-0 px-1 pt-0.5">
				<input
					type="text"
					value={searchQuery}
					onChange={handleSearchChange}
					placeholder={searchRolesPlaceholder}
					aria-label={searchRolesPlaceholder}
					className="w-full h-7 px-2 text-xs rounded border-theme-primary bg-theme-input text-theme-primary focus:outline-none"
				/>
			</div>
			<div className="flex flex-col gap-1 max-h-44 overflow-y-auto overflow-x-hidden scrollbar-hide">
				{filteredRoles.length ? (
					filteredRoles.map(({ role }) => (
						<label
							className="flex gap-2 items-center h-6 shrink-0 justify-between px-2 rounded-lg bg-item-hover cursor-pointer"
							key={role.id}
						>
							<div
								className="text-transparent size-3 rounded-full shrink-0"
								style={{ backgroundColor: role.color || DEFAULT_ROLE_COLOR }}
							/>
							<span
								className="text-xs font-medium px-1 truncate flex-1 text-theme-primary leading-[15px]"
								title={role.title}
								data-e2e={generateE2eId('clan_page.member_list.role_settings.add_role.role_name')}
							>
								{role.title}
							</span>
							<div className="relative flex flex-row justify-center">
								<input
									checked={!!userRolesClan.usersRole[role.id]}
									type="checkbox"
									value={role.id}
									className={`peer appearance-none cursor-pointer forced-colors:appearance-auto relative w-4 h-4 border border-[color-mix(in_srgb,var(--text-theme-primary)_45%,transparent)] checked:bg-[var(--button-theme-primary,#5265ec)] checked:border-transparent rounded-md focus:outline-none`}
									onChange={handleRoleToggle}
									data-e2e={generateE2eId('clan_page.member_list.role_settings.add_role.choose_role')}
								/>
								<MezonIcon
									icon={MzIcons16.mzCheck}
									className="absolute invisible peer-checked:visible forced-colors:hidden pointer-events-none text-white"
								/>
							</div>
						</label>
					))
				) : (
					<span className="text-xs text-gray-500 px-2 py-1">{t('noRolesAvailable')}</span>
				)}
			</div>
		</div>
	);
};
export default memo(TableMemberItem);
