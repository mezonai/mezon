import {
	getStore,
	selectAllUserClans,
	selectClanMembersHasMore,
	selectClanMembersPaginationLoading,
	selectCurrentClanCreatorId,
	selectCurrentClanId,
	selectTheme,
	useAppDispatch,
	usersClanActions
} from '@mezon/store';
import { InputField } from '@mezon/ui';
import type { UsersClanEntity } from '@mezon/utils';
import { createImgproxyUrl, getAvatarForPrioritize, getNameForPrioritize } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import { rankByMatch, searchNeedle, serverRowsFor } from '../../ChannelSetting/Component/PermissionsChannel/permissionMemberList';
import { clanUserFromMentionUser, memberNames, useRemoteClanMembers } from '../../ChannelSetting/Component/useRemoteClanMembers';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import TransferOwnerModal from '../../TransferOwnerModal';
import { useVirtualizer } from '../../virtual-core/useVirtualizer';

type TransferOwnershipRowProps = {
	member: UsersClanEntity;
	buttonLabel: string;
	onSelectMember: (member: UsersClanEntity) => void;
};

const MEMBER_ROW_HEIGHT = 64;

const TransferOwnershipRow = memo(({ member, buttonLabel, onSelectMember }: TransferOwnershipRowProps) => {
	const memberId = member?.user?.id || member?.id || '';
	const username = member?.user?.username || '';
	const displayName = getNameForPrioritize(member?.clan_nick, member?.user?.display_name, username);
	const avatar = getAvatarForPrioritize(member?.clan_avatar, member?.user?.avatar_url);

	const handleSelect = useCallback(() => {
		onSelectMember(member);
	}, [onSelectMember, member]);

	return (
		<div className="flex items-center justify-between h-16 px-3 border-b-theme-primary bg-item-hover" data-testid="transfer-ownership-member-row">
			<div className="flex items-center gap-3 min-w-0">
				<UserAvatarFrame userId={memberId}>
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
						<span className="text-sm font-medium text-theme-primary-active truncate">{displayName}</span>
						<ProNameBadge userId={memberId} className="ml-1" />
					</div>
					{username && <span className="text-xs text-theme-primary opacity-75 truncate">{username}</span>}
				</div>
			</div>
			<button
				type="button"
				onClick={handleSelect}
				className="ml-4 shrink-0 px-3 py-1.5 rounded-md btn-primary btn-primary-hover text-xs font-medium cursor-pointer transition-colors"
				data-testid="transfer-ownership-transfer-button"
			>
				{buttonLabel}
			</button>
		</div>
	);
});

const TransferOwnership = () => {
	const { t } = useTranslation('clanSettings');
	const { t: tMemberTable } = useTranslation('memberTable');
	const { t: tClanRoles } = useTranslation('clanRoles');
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const usersClan = useSelector(selectAllUserClans);
	const currentClanCreatorId = useSelector(selectCurrentClanCreatorId);
	const appearanceTheme = useSelector(selectTheme);

	const [searchTerm, setSearchTerm] = useState('');
	const [selectedMember, setSelectedMember] = useState<UsersClanEntity | null>(null);
	const localNonOwner = useMemo(
		() =>
			usersClan.filter((member) => {
				const memberId = member?.user?.id || member?.id || '';
				return !(currentClanCreatorId && (memberId === currentClanCreatorId || member?.id === currentClanCreatorId));
			}),
		[usersClan, currentClanCreatorId]
	);
	const needle = searchNeedle(searchTerm);
	const localMatches = useMemo(() => {
		if (!needle) {
			return localNonOwner;
		}
		const namedLocal = localNonOwner.map((member) => ({
			...member,
			display_name: member.user?.display_name,
			username: member.user?.username
		}));
		return serverRowsFor({ needle: '', users: namedLocal }, needle);
	}, [localNonOwner, needle]);
	const hasLocalMatch = Boolean(needle) && localMatches.length > 0;
	const { users: remoteUsers, pending: remotePending, saveSelectedUsers } = useRemoteClanMembers(searchTerm, { hasLocalMatch });
	const parentRef = useRef<HTMLDivElement>(null);
	const scrollRAF = useRef(0);
	const isFetchingRef = useRef(false);
	const activeFetchRef = useRef<object | null>(null);

	useEffect(() => {
		activeFetchRef.current = null;
		isFetchingRef.current = false;
	}, [currentClanId]);

	useEffect(() => {
		return () => {
			if (scrollRAF.current) {
				cancelAnimationFrame(scrollRAF.current);
				scrollRAF.current = 0;
			}
		};
	}, []);

	const handleScroll = useCallback(() => {
		if (searchTerm.trim() || !currentClanId || scrollRAF.current) return;
		scrollRAF.current = requestAnimationFrame(() => {
			scrollRAF.current = 0;
			if (isFetchingRef.current) return;
			const scrollElement = parentRef.current;
			const state = getStore().getState();
			const hasMore = selectClanMembersHasMore(state, currentClanId);
			const isLoading = selectClanMembersPaginationLoading(state, currentClanId);
			if (!scrollElement || !hasMore || isLoading) return;

			const { scrollTop, scrollHeight, clientHeight } = scrollElement;
			if (scrollHeight - scrollTop - clientHeight < 100) {
				const fetchToken = {};
				activeFetchRef.current = fetchToken;
				isFetchingRef.current = true;
				void Promise.resolve(dispatch(usersClanActions.fetchMoreUsersClan({ clanId: currentClanId }))).finally(() => {
					if (activeFetchRef.current === fetchToken) {
						activeFetchRef.current = null;
						isFetchingRef.current = false;
					}
				});
			}
		});
	}, [currentClanId, dispatch, searchTerm]);

	const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
		setSearchTerm(e.target.value);
	}, []);

	const handleSelectMember = useCallback(
		(member: UsersClanEntity) => {
			const memberId = member?.user?.id || member?.id || '';
			if (memberId) {
				saveSelectedUsers?.([memberId]);
			}
			setSelectedMember(member);
		},
		[saveSelectedUsers]
	);

	const handleCloseModal = useCallback(() => {
		setSelectedMember(null);
	}, []);

	const eligibleMembers = useMemo(() => {
		if (!needle) {
			return localNonOwner;
		}
		if (hasLocalMatch) {
			return rankByMatch(localMatches, needle, memberNames);
		}
		const remoteMatches = remoteUsers.filter((user) => Boolean(user.id) && user.id !== currentClanCreatorId).map(clanUserFromMentionUser);
		return rankByMatch(remoteMatches, needle, memberNames);
	}, [localNonOwner, localMatches, hasLocalMatch, currentClanCreatorId, needle, remoteUsers]);

	const getScrollElement = useCallback(() => parentRef.current, []);
	const estimateSize = useCallback(() => MEMBER_ROW_HEIGHT, []);
	const getItemKey = useCallback((index: number) => eligibleMembers[index]?.user?.id || eligibleMembers[index]?.id || index, [eligibleMembers]);

	const virtualizer = useVirtualizer({
		count: eligibleMembers.length,
		getScrollElement,
		estimateSize,
		getItemKey,
		overscan: 5
	});

	const virtualItems = virtualizer.getVirtualItems();
	const buttonLabel = tMemberTable('transferOwnership');

	return (
		<div className="pt-2" data-testid="transfer-ownership-page">
			<p className="text-sm text-theme-primary mb-4">{t('transferOwnership.description')}</p>
			<div className="mb-4">
				<InputField
					type="text"
					needOutline={true}
					placeholder={tClanRoles('setupMember.searchMembers')}
					value={searchTerm}
					onChange={handleSearchChange}
					className="w-full text-[15px] py-[7px] px-[16px] font-normal border-theme-primary bg-input-secondary focus:outline focus:outline-1 outline-[#006ce7]"
					data-testid="transfer-ownership-search"
				/>
			</div>
			{eligibleMembers.length === 0 ? (
				<div className="flex justify-center items-center py-12">
					{remotePending ? (
						<p role="status" className="text-theme-primary">
							{tClanRoles('setupMember.loading', { defaultValue: 'Searching...' })}
						</p>
					) : (
						<p className="text-theme-primary">{tClanRoles('setupMember.noMembersFound')}</p>
					)}
				</div>
			) : (
				<div
					ref={parentRef}
					onScroll={handleScroll}
					className={`h-[calc(100vh-260px)] min-h-[240px] w-full overflow-auto thread-scroll ${appearanceTheme === 'light' ? 'customScrollLightMode' : ''}`}
				>
					<div
						className="w-full relative"
						style={{
							height: `${virtualizer.getTotalSize()}px`
						}}
					>
						{virtualItems.map((virtualRow) => {
							const member = eligibleMembers[virtualRow.index];
							if (!member) {
								return null;
							}
							return (
								<div
									key={virtualRow.key}
									data-index={virtualRow.index}
									className="absolute top-0 left-0 w-full"
									style={{
										height: `${virtualRow.size}px`,
										transform: `translateY(${virtualRow.start}px)`
									}}
								>
									<TransferOwnershipRow member={member} buttonLabel={buttonLabel} onSelectMember={handleSelectMember} />
								</div>
							);
						})}
					</div>
				</div>
			)}
			{selectedMember && <TransferOwnerModal member={selectedMember} onClose={handleCloseModal} />}
		</div>
	);
};

export default TransferOwnership;
