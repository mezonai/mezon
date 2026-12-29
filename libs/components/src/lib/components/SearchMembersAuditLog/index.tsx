import {
	auditLogFilterActions,
	auditLogList,
	selectActionAuditLog,
	selectAllUserClans,
	selectMemberClanByUserId,
	selectTheme,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { IUserAuditLog, UsersClanEntity } from '@mezon/utils';
import { createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { searchNeedle, serverRowsFor } from '../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, useRemoteClanMembers } from '../ChannelSetting/Component/useRemoteClanMembers';
import { ProNameBadge, UserAvatarFrame } from '../ProfileBadges';

type AvatarUserProps = {
	user: UsersClanEntity;
};

const AvatarUser = ({ user }: AvatarUserProps) => {
	const storeUserClan = useAppSelector((state) => selectMemberClanByUserId(state, user?.id ?? ''));
	const userClan = storeUserClan ?? user;
	const username = userClan?.user?.username;
	const avatar = getAvatarForPrioritize(userClan?.clan_avatar, userClan?.user?.avatar_url);
	return (
		<div className="w-6 h-6 rounded-full">
			<div className="w-6 h-6">
				{userClan ? (
					<UserAvatarFrame userId={user?.id || user?.user?.id}>
						<AvatarImage
							alt={username || ''}
							username={username}
							className="min-w-6 min-h-6 max-w-6 max-h-6"
							srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatar}
						/>
					</UserAvatarFrame>
				) : (
					<MezonIcon icon={MzIcons20.mzUserCircle} className="text-[var(--mz-icon)]" />
				)}
			</div>
		</div>
	);
};

interface Users {
	name: string;
	icon: React.ReactNode;
	userId: string;
}

type SearchMemberAuditLogProps = {
	currentClanId: string;
	actionFilter: string;
	userFilter?: IUserAuditLog | null;
	closeModal: () => void;
	pageSize: number;
	currentPage: number;
	selectedDate: string;
};

const SearchMemberAuditLogModal = ({
	currentClanId,
	actionFilter,
	userFilter,
	closeModal,
	pageSize,
	currentPage,
	selectedDate
}: SearchMemberAuditLogProps) => {
	const { t } = useTranslation('search');
	const dispatch = useAppDispatch();
	const appearanceTheme = useSelector(selectTheme);
	const actionFilterFromStore = useSelector(selectActionAuditLog);
	const [searchTerm, setSearchTerm] = useState('');
	const [selectedUser, setSelectedUser] = useState<string>(userFilter?.userId || '');
	const usersClan = useSelector(selectAllUserClans);
	const searchNeedleValue = searchNeedle(searchTerm);
	const localMatchedIds = useMemo(() => {
		if (!searchNeedleValue) return null;
		const named = usersClan.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return new Set(
			serverRowsFor({ needle: '', users: named }, searchNeedleValue)
				.map((item) => item?.id || item?.user?.id || '')
				.filter(Boolean)
		);
	}, [usersClan, searchNeedleValue]);
	const hasLocalMemberMatch = Boolean(localMatchedIds && localMatchedIds.size > 0);
	const { users: remoteUsers, saveSelectedUsers } = useRemoteClanMembers(searchTerm, { hasLocalMatch: hasLocalMemberMatch });

	const { users, remoteUserIds } = useMemo(() => {
		const mergedMembers = [...usersClan];
		const localIds = new Set(usersClan.map((item) => item?.id || item?.user?.id || '').filter(Boolean));
		const remoteIds = new Set<string>();
		if (!hasLocalMemberMatch) {
			for (const remoteUser of remoteUsers) {
				if (remoteUser.id && !localIds.has(remoteUser.id)) {
					localIds.add(remoteUser.id);
					remoteIds.add(remoteUser.id);
					mergedMembers.push(clanUserFromMentionUser(remoteUser));
				}
			}
		}
		return {
			users: [
				{
					name: t('allUsers'),
					icon: <MezonIcon icon={MzIcons20.mzMembers} className={selectedUser === '' ? '' : 'text-[var(--mz-icon)]'} />,
					userId: ''
				},
				...mergedMembers.map((item: UsersClanEntity) => ({
					name: getNameForPrioritize(item?.clan_nick, item?.user?.display_name, item?.user?.username) || '',
					icon: <AvatarUser user={item} />,
					userId: item?.id || item?.user?.id || ''
				}))
			] as Users[],
			remoteUserIds: remoteIds
		};
	}, [usersClan, remoteUsers, hasLocalMemberMatch, t, selectedUser]);

	const handleMemberClick = (user: Users) => {
		if (user?.userId) {
			saveSelectedUsers?.([user.userId]);
		}
		setSelectedUser(user?.userId);
		dispatch(
			auditLogFilterActions.setUser({
				userId: user.userId || '',
				username: user.name || ''
			})
		);

		if (currentClanId) {
			const body = {
				actionLog: actionFilterFromStore || actionFilter || '',
				userId: user?.userId ?? '',
				clanId: currentClanId ?? '',
				date_log: selectedDate,
				noCache: true
			};
			dispatch(auditLogList(body));
		}
		closeModal();
	};

	const handleClearSearch = () => setSearchTerm('');

	return (
		<div className="mz-glass-elevated absolute border sm:left-0 max-sm:right-0 max-sm:left-[unset] top-8 rounded-xl border-solid border-theme-primary bg-theme-setting-nav z-[9999] shadow w-72 overflow-visible">
			<div className="bg-theme-setting-primary rounded-lg w-full max-w-xs pb-2">
				<div className="relative m-2">
					<input
						type="text"
						placeholder={t('searchMembers')}
						className={`w-full p-2 pr-10 bg-theme-input text-theme-primary-active rounded focus:outline-none ${appearanceTheme === 'light' ? 'lightEventInputAutoFill' : ''}`}
						value={searchTerm}
						onChange={(e) => setSearchTerm(e.target.value)}
					/>
					<span className="absolute right-3 top-3 text-gray-400  cursor-pointer" onClick={searchTerm ? handleClearSearch : undefined}>
						{searchTerm ? (
							<MezonIcon icon={MzIcons16.mzClose} />
						) : (
							<MezonIcon icon={MzIcons16.mzSearch} className="text-[var(--mz-icon)]" />
						)}
					</span>
				</div>

				<div
					className={`max-h-64 ml-2 mr-2 pr-1 pb-2 overflow-y-auto ${appearanceTheme === 'light' ? 'customSmallScrollLightMode' : 'thread-scroll'}`}
				>
					{(() => {
						const filteredUsers = users.filter(
							(user) =>
								remoteUserIds.has(user.userId) ||
								(localMatchedIds
									? localMatchedIds.has(user.userId) ||
										(!user.userId && user?.name?.toLowerCase().includes(searchTerm.toLowerCase()))
									: true)
						);
						return filteredUsers.length > 0 ? (
							filteredUsers.map((user, index) => (
								<div
									key={user.userId || index}
									className={`flex items-center px-2 py-[10px] mb-1 text-theme-primary font-medium rounded cursor-pointer transition-colors bg-item-theme-hover ${
										selectedUser === user?.userId ? 'bg-[#5865F2] text-white hover:text-buttonProfile' : ''
									}`}
									onClick={() => handleMemberClick(user)}
								>
									<span className="">{user?.icon}</span>
									<span className="ml-3 flex items-center min-w-0">
										<span className="truncate">{user?.name}</span>
										{user?.userId ? <ProNameBadge userId={user.userId} className="ml-1" /> : null}
									</span>
									{selectedUser === user?.userId && (
										<span className="ml-auto ">
											<MezonIcon icon={MzIcons20.mzCheckCircle} />
										</span>
									)}
								</div>
							))
						) : (
							<div className="w-full h-full text-center text-gray-400 flex flex-col justify-center items-center">
								<div className="text-theme-primary font-medium text-xl">{t('noResults.title')}</div>
								<div>{t('noResults.description')}</div>
							</div>
						);
					})()}
				</div>
			</div>
		</div>
	);
};

export default SearchMemberAuditLogModal;
