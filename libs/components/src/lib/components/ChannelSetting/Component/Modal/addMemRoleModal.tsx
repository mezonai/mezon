import { useAuth, useEscapeKeyClose } from '@mezon/core';
import type { AddedChannelUserProfile, RolesClanEntity } from '@mezon/store';
import {
	channelUsersActions,
	getStore,
	selectAllRolesClan,
	selectAllUserClans,
	selectCurrentClanId,
	selectRolesByChannelId,
	selectUserChannelIds,
	useAppDispatch
} from '@mezon/store';
import { ButtonLoading, InputField, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { IChannel, UsersClanEntity } from '@mezon/utils';
import { ChannelStatusEnum, generateE2eId } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useDebouncedCallback } from 'use-debounce';
import { rankByMatch, searchNeedle, serverRowsFor } from '../PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, memberNames, useRemoteClanMembers } from '../useRemoteClanMembers';
import ListMembers from './listMembers';
import ListRole from './listRoles';
interface AddMemRoleProps {
	onClose: () => void;
	channel: IChannel;
	onSelectedUsersChange: (selectedUserIds: string[], profiles: Record<string, AddedChannelUserProfile>) => void;
	onSelectedRolesChange: (selectedUserIds: string[]) => void;
	selectRoleIds: string[];
	selectUserIds: string[];
}
type filterItemProps = {
	listRolesNotAddChannel: RolesClanEntity[];
	listMembersNotInChannel: UsersClanEntity[];
};

const getUserChannelIdsFromStore = (channelId?: string) => {
	const selectorKey = channelId || '0';
	return selectUserChannelIds(getStore().getState(), selectorKey);
};

export const AddMemRole: React.FC<AddMemRoleProps> = ({
	onClose,
	channel,
	onSelectedUsersChange,
	onSelectedRolesChange,
	selectUserIds,
	selectRoleIds
}) => {
	const { t } = useTranslation('channelSetting');
	const isPrivate = channel.channel_private;
	const isPrivateChannel = channel.channel_private === 1;
	const rolesClan = useSelector(selectAllRolesClan);
	const currentClanId = useSelector(selectCurrentClanId);
	const rolesChannel = useSelector(selectRolesByChannelId(channel.id));
	const [selectedUserIds, setSelectedUserIds] = useState<string[]>(isPrivateChannel ? [] : selectUserIds);
	const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>(isPrivateChannel ? [] : selectRoleIds);
	const { userProfile } = useAuth();
	const rolesAddChannel = useMemo(
		() => rolesChannel.filter((role) => typeof role.role_channel_active === 'number' && role.role_channel_active === 1),
		[rolesChannel]
	);
	const listRolesNotAddChannel = useMemo(
		() =>
			rolesClan.filter(
				(role) =>
					!rolesAddChannel.map((roleAddChannel) => roleAddChannel.id).includes(role.id) &&
					role.creator_id !== '0' &&
					!selectedRoleIds.includes(role.id)
			),
		[rolesClan, rolesAddChannel, selectedRoleIds]
	);

	const usersClan = useSelector(selectAllUserClans);
	const userChannelIds = getUserChannelIdsFromStore(channel.id);

	const listUserInvite = useMemo(() => {
		if (!isPrivateChannel) {
			return usersClan.filter((user) => user.id !== userProfile?.user?.id && !selectedUserIds.includes(user.id));
		}
		const channelUserSet = new Set(userChannelIds);
		return usersClan.filter((user) => !channelUserSet.has(user.id) && !selectedUserIds.includes(user.id));
	}, [usersClan, userChannelIds, isPrivateChannel, userProfile?.user?.id, selectedUserIds]);

	const initFilter: filterItemProps = useMemo(
		() => ({
			listMembersNotInChannel: listUserInvite,
			listRolesNotAddChannel
		}),
		[listRolesNotAddChannel, listUserInvite]
	);
	const [filterItem, setFilterItem] = useState<filterItemProps>(initFilter);

	const dispatch = useAppDispatch();
	const [valueSearch, setValueSearch] = useState('');
	const handleValueSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
		setValueSearch(e.target.value);
	};

	// The search the member list is filtered by, once typing pauses.
	const [appliedNeedle, setAppliedNeedle] = useState('');
	const valueNeedle = searchNeedle(valueSearch);
	const hasLocalMemberMatch = useMemo(() => {
		if (!valueNeedle) return false;
		const named = listUserInvite.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return serverRowsFor({ needle: '', users: named }, valueNeedle).length > 0;
	}, [listUserInvite, valueNeedle]);
	// The roster stops at the newest 1000 members: the server finds the rest when no local member matches.
	const { users: remoteUsers, profilesOf, saveSelectedUsers } = useRemoteClanMembers(valueSearch, { hasLocalMatch: hasLocalMemberMatch });
	const memberRows = useMemo(() => {
		const skipped = new Set(filterItem.listMembersNotInChannel.map((member) => member.id));
		if (isPrivateChannel) {
			userChannelIds.forEach((userId) => skipped.add(userId));
		} else {
			selectUserIds.forEach((userId) => skipped.add(userId));
			if (userProfile?.user?.id) skipped.add(userProfile.user.id);
		}
		const remote =
			hasLocalMemberMatch || !appliedNeedle
				? []
				: remoteUsers.filter((user) => !!user.id && !skipped.has(user.id)).map(clanUserFromMentionUser);
		return rankByMatch([...filterItem.listMembersNotInChannel, ...remote], appliedNeedle, memberNames);
	}, [
		filterItem.listMembersNotInChannel,
		hasLocalMemberMatch,
		remoteUsers,
		isPrivateChannel,
		userChannelIds,
		selectUserIds,
		userProfile?.user?.id,
		appliedNeedle
	]);

	const handleCheckboxUserChange = (event: React.ChangeEvent<HTMLInputElement>, userId: string) => {
		const isChecked = event.target.checked;
		if (isChecked) {
			setSelectedUserIds((prevIds) => [...prevIds, userId]);
		} else {
			setSelectedUserIds((prevIds) => prevIds.filter((id) => id !== userId));
		}
	};
	const handleCheckboxRoleChange = (event: React.ChangeEvent<HTMLInputElement>, roleId: string) => {
		const isChecked = event.target.checked;
		if (isChecked) {
			setSelectedRoleIds((prevIds) => [...prevIds, roleId]);
		} else {
			setSelectedRoleIds((prevIds) => prevIds.filter((id) => id !== roleId));
		}
	};

	const handleAddMember = async () => {
		if (selectedUserIds.length > 0) {
			saveSelectedUsers?.(selectedUserIds);
		}
		onClose();
		if (isPrivateChannel) {
			if (selectedUserIds.length > 0) {
				const body = {
					channelId: channel.id,
					channelType: channel.type,
					userIds: selectedUserIds,
					clanId: currentClanId || '',
					profiles: profilesOf(selectedUserIds)
				};
				await dispatch(channelUsersActions.addChannelUsers(body));
			}
			if (selectedRoleIds.length > 0) {
				const body = {
					clanId: currentClanId || '',
					channelId: channel.id,
					roleIds: selectedRoleIds,
					channelType: channel.type
				};
				await dispatch(channelUsersActions.addChannelRoles(body));
			}
		} else {
			if (selectedUserIds.length > 0) {
				onSelectedUsersChange(selectedUserIds, profilesOf(selectedUserIds));
			}
			if (selectedRoleIds.length > 0) {
				onSelectedRolesChange(selectedRoleIds);
			}
		}
	};

	const filterData = useCallback(
		(input: string) => {
			const inputData = input.trim().toLowerCase();
			const memberNeedle = searchNeedle(input);
			const eligible = listUserInvite.filter((member) => !selectedUserIds.includes(member?.id || ''));
			const filteredMembers = memberNeedle
				? serverRowsFor(
						{
							needle: '',
							users: eligible.map((member) => ({
								...member,
								display_name: member.user?.display_name,
								username: member.user?.username
							}))
						},
						memberNeedle
					)
				: eligible;
			if (inputData.startsWith('@')) {
				setFilterItem({
					listMembersNotInChannel: filteredMembers,
					listRolesNotAddChannel: []
				});
				return;
			}
			const filteredRoles = listRolesNotAddChannel.filter(
				(item) =>
					item?.title?.toLowerCase().trim().includes(inputData.toLowerCase().trim()) &&
					item?.creator_id !== '0' &&
					!selectedRoleIds.includes(item.id)
			);
			setFilterItem({
				listMembersNotInChannel: filteredMembers,
				listRolesNotAddChannel: filteredRoles
			});
		},
		[listRolesNotAddChannel, listUserInvite, selectedUserIds, selectedRoleIds]
	);

	const debouncedSetValueSearch = useDebouncedCallback((value) => {
		filterData(value);
		setAppliedNeedle(searchNeedle(value));
	}, 300);

	useEffect(() => {
		debouncedSetValueSearch(valueSearch);
	}, [valueSearch, debouncedSetValueSearch]);

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, onClose);

	return (
		<div ref={modalRef} tabIndex={-1} className="fixed  inset-0 flex items-center justify-center z-[60] ">
			<div className="fixed inset-0 bg-black opacity-80 bg-modal-overlay"></div>
			<div
				className="mz-glass-modal relative z-10 p-6 bg-theme-setting-primary text-theme-primary rounded-2xl w-[440px] text-[15px]"
				data-e2e={generateE2eId('channel_setting_page.permissions.section.member_role_management.modal')}
			>
				<h2 className="text-[24px] font-semibold text-center text-theme-primary-active">{t('addMembersRoles.title')}</h2>
				<div className="flex justify-center">
					{isPrivate === ChannelStatusEnum.isPrivate && channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE && (
						<MezonIcon icon={MzIcons20.mzSpeakerLock} className="text-[var(--mz-icon)]" />
					)}
					{isPrivate === ChannelStatusEnum.isPrivate && channel.type === ChannelType.CHANNEL_TYPE_CHANNEL && (
						<MezonIcon icon={MzIcons20.mzChannelPrivate} className="text-[var(--mz-icon)]" />
					)}
					{isPrivate === undefined && channel.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE && (
						<MezonIcon icon={MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />
					)}
					{isPrivate === undefined && channel.type === ChannelType.CHANNEL_TYPE_STREAMING && (
						<MezonIcon icon={MzIcons20.mzLive} className="text-[var(--mz-icon)]" />
					)}
					{isPrivate === undefined && channel.type === ChannelType.CHANNEL_TYPE_CHANNEL && (
						<MezonIcon icon={MzIcons20.mzChannel} className="text-[var(--mz-icon)]" />
					)}
					<p className=" text-[16px] break-words">{channel.channel_label}</p>
				</div>
				<div className="py-3">
					<InputField
						type="text"
						placeholder={t('addMembersRoles.placeholder')}
						className="pl-3 py-[6px] w-full text-theme-message rounded-lg outline-none bg-input-secondary"
						onChange={handleValueSearch}
						maxLength={Number(process.env.NX_MAX_LENGTH_NAME_ALLOWED)}
					/>
					<p className="text-xs pt-2">{t('addMembersRoles.instruction')}</p>
				</div>
				<div className="max-h-[270px] min-h-[270px] overflow-y-scroll hide-scrollbar">
					{filterItem.listRolesNotAddChannel.length !== 0 && (
						<div>
							<p className="uppercase font-bold text-xs pb-4">{t('addMembersRoles.roles')}</p>
							<div data-e2e={generateE2eId('channel_setting_page.permissions.section.member_role_management.modal.role_list')}>
								<ListRole
									listItem={filterItem.listRolesNotAddChannel}
									selectedRoleIds={selectedRoleIds}
									handleCheckboxRoleChange={handleCheckboxRoleChange}
								/>
							</div>
						</div>
					)}
					{memberRows.length > 0 && (
						<div className="mt-2">
							<p className="uppercase font-bold text-xs pb-4">{t('addMembersRoles.members')}</p>
							<div data-e2e={generateE2eId('channel_setting_page.permissions.section.member_role_management.modal.member_list')}>
								<ListMembers
									listItem={memberRows}
									selectedUserIds={selectedUserIds}
									handleCheckboxUserChange={handleCheckboxUserChange}
								/>
							</div>
						</div>
					)}
				</div>

				<div className="flex justify-center mt-10 text-[14px]">
					<button
						color="gray"
						onClick={onClose}
						className="px-4 py-2 mr-5 bg-gray-300 text-gray-700 rounded-lg hover:bg-gray-400 focus:outline-none focus:ring focus:border-blue-300"
					>
						{t('addMembersRoles.cancel')}
					</button>
					<ButtonLoading
						label={t('addMembersRoles.done')}
						onClick={handleAddMember}
						className="px-4 py-2 rounded-lg btn-primary btn-primary-hover"
					/>
				</div>
			</div>
		</div>
	);
};
