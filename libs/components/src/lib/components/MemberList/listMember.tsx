import { useMemberStatus } from '@mezon/core';
import {
	EInvoice,
	getStore,
	selectAccountProPlan,
	selectChannelMemberByUserId,
	selectChannelMembersSortedByName,
	selectClanMembersHasMore,
	selectClanMembersPaginationLoading,
	selectClanMembersTotalCount,
	selectCurrentChannelId,
	selectCurrentClanCreatorId,
	selectCurrentClanId,
	selectCurrentUserId,
	selectIsPublicClanMemberList,
	selectMemberClanByUserId,
	selectMemberCustomStatusByUserId,
	selectStatusInVoice,
	selectTheme,
	selectUserDecorationFrame,
	selectUserDecorationPro,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId, useWindowSize, userFrameId } from '@mezon/utils';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage, useVirtualizer } from '../../components';
import { useMemberContextMenu } from '../../contexts';
import { UserStatusIconClan } from '../MemberProfile';
import { BaseMemberProfile, ClanUserName } from '../MemberProfile/MemberProfile';
import { ProAvatarFrame } from '../ProfileBadges';

type WithProPlan = { pro_plan?: boolean };

const heightTopBar = 50;
const SCROLL_THRESHOLD = 100;

const renderVoiceActivityLabel = (status: number | undefined, t: (key: string) => string) => {
	if (!status) return null;
	return (
		<span className="flex items-center gap-1" data-e2e={generateE2eId('clan_page.secondary_side_bar.member.in_voice')}>
			{status === EInvoice.INVOICE ? (
				<>
					<MezonIcon icon={MzIcons16.mzSpeaker} className="text-[#23a55a]" />
					<span className="opacity-60">{t('inVoice')}</span>
				</>
			) : (
				<>
					<MezonIcon icon={MzIcons16.mzScreenShare} className="text-[#23a55a]" />
					<span className="opacity-60">{t('shareScreen')}</span>
				</>
			)}
		</span>
	);
};

type TempMemberItemProps = {
	id: string;
	isOwner?: boolean;
	ownProUserId?: string;
};

const TempMemberItem = memo(({ id, isOwner, ownProUserId }: TempMemberItemProps) => {
	const { t } = useTranslation('memberPage');
	const currentChannelID = useAppSelector(selectCurrentChannelId);
	const user = useAppSelector((state) => selectChannelMemberByUserId(state, currentChannelID || '', id) ?? selectMemberClanByUserId(state, id));
	const userMeta = useMemberStatus(id);
	const userCustomStatus = useAppSelector((state) => selectMemberCustomStatusByUserId(state, user?.user?.id || id));
	const userVoiceStatus = useAppSelector((state) => selectStatusInVoice(state, user?.user?.id || id));
	const avatar = user?.clan_avatar ? user.clan_avatar : (user?.user?.avatar_url ?? '');
	const username = user?.clan_nick || user?.user?.display_name || user?.user?.username || '';
	const memberUser = user?.user as WithProPlan | undefined;
	const isOwnPro = Boolean(ownProUserId && id === ownProUserId);
	const frameUserId = user?.user?.id || user?.id || id;
	const decorationPro = useAppSelector((state) => selectUserDecorationPro(state, frameUserId) === true);
	const isPro = Boolean(memberUser?.pro_plan) || isOwnPro || decorationPro;
	const frame = useAppSelector((state) => selectUserDecorationFrame(state, frameUserId));
	const resolvedFrameId = userFrameId(isPro, frame, frameUserId);
	const secondaryLine = renderVoiceActivityLabel(userVoiceStatus?.status, t) || userMeta?.user_status || userCustomStatus;

	return (
		<div className="relative group w-full">
			<div className="cursor-pointer flex items-center gap-[9px] relative">
				<div className="relative">
					<ProAvatarFrame isPro={Boolean(resolvedFrameId)} userId="" frameId={resolvedFrameId}>
						<AvatarImage
							alt={username}
							username={user?.user?.username ?? username}
							className="min-w-8 min-h-8 max-w-8 max-h-8"
							classNameText="font-semibold"
							srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
							src={avatar}
						/>
					</ProAvatarFrame>
					<div className="absolute right-[-1px] bottom-[-1px] z-10 inline-flex items-end justify-center text-sm text-theme-primary">
						<UserStatusIconClan channelId={currentChannelID || ''} userId={id || ''} />
					</div>
				</div>
				<div className="flex flex-col font-medium min-w-0 flex-1">
					<ClanUserName userId={frameUserId} name={username} isOwner={!!isOwner} />
					<p
						className={`text-xs text-left text-theme-primary line-clamp-1 truncate overflow-hidden flex-nowrap max-w-[100px] ${typeof secondaryLine === 'string' ? 'opacity-60' : ''}`}
					>
						{secondaryLine}
					</p>
				</div>
			</div>
		</div>
	);
});

type MemberClanProps = {
	id: string;
	isOwner?: boolean;
	temp: boolean;
	clanId: string;
	ownProUserId: string;
};

const MemoizedMemberItem = memo((props: MemberClanProps) => {
	const { t } = useTranslation('memberPage');
	const { id, isOwner, temp, clanId, ownProUserId } = props;
	const currentChannelID = useAppSelector(selectCurrentChannelId);
	const user = useAppSelector((state) => selectChannelMemberByUserId(state, currentChannelID || '', id) ?? selectMemberClanByUserId(state, id));
	const userMeta = useMemberStatus(id);
	const userCustomStatus = useAppSelector((state) => selectMemberCustomStatusByUserId(state, user?.user?.id || id));
	const userVoiceStatus = useAppSelector((state) => selectStatusInVoice(state, user?.user?.id || id));
	const avatar = user?.clan_avatar ? user.clan_avatar : (user?.user?.avatar_url ?? '');
	const username = user?.clan_nick || user?.user?.display_name || user?.user?.username || '';
	const { showContextMenu, openProfileItem, setCurrentUser } = useMemberContextMenu();
	const handleClick = (event: React.MouseEvent) => {
		setCurrentUser({
			...user,
			clan_id: clanId
		});
		openProfileItem(event, user);
	};
	return temp ? (
		<TempMemberItem id={id} isOwner={isOwner} ownProUserId={ownProUserId} />
	) : (
		<BaseMemberProfile
			userStatus={renderVoiceActivityLabel(userVoiceStatus?.status, t) || userMeta?.user_status || userCustomStatus}
			user={user}
			avatar={avatar}
			username={username}
			id={id}
			isOwner={isOwner}
			ownProUserId={ownProUserId}
			onContextMenu={showContextMenu}
			onClick={handleClick}
		/>
	);
});

const MemberPaginationLoadingIndicator = memo(({ clanId }: { clanId: string }) => {
	const paginationLoading = useAppSelector((state) => selectClanMembersPaginationLoading(state, clanId));

	if (!paginationLoading) {
		return null;
	}

	return (
		<div className="flex justify-center py-2">
			<div className="w-5 h-5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
		</div>
	);
});

const ListMember = () => {
	const { t } = useTranslation(['memberPage', 'common']);
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClanCreatorId = useSelector(selectCurrentClanCreatorId);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const memberIds = useAppSelector((state) => selectChannelMembersSortedByName(state, currentChannelId as string));
	const isPublicClanRoster = useAppSelector((state) => selectIsPublicClanMemberList(state, currentChannelId));
	const totalClanMembersCount = useAppSelector((state) => selectClanMembersTotalCount(state, currentClanId));

	const [showFullList, setShowFullList] = useState(false);
	const scrollRAF = useRef(0);
	const isFetchingRef = useRef(false);
	const activeFetchRef = useRef<object | null>(null);

	useEffect(() => {
		setShowFullList(false);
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

	const [height, setHeight] = useState(window.innerHeight - heightTopBar);

	const lisMembers = useMemo(() => {
		const allIds = memberIds ?? [];
		const maxItems = Math.max(Math.round(height / 48), 20);
		const visibleIds = showFullList ? allIds : allIds.slice(0, maxItems);
		const headerCount = isPublicClanRoster ? Math.max(totalClanMembersCount, allIds.length) : allIds.length;

		return {
			users: [{ memberHeader: true } as const, ...visibleIds],
			totalCount: headerCount
		};
	}, [memberIds, showFullList, height, isPublicClanRoster, totalClanMembersCount]);

	const appearanceTheme = useSelector(selectTheme);
	const currentUserId = useSelector(selectCurrentUserId);
	const isOwnPro = useSelector(selectAccountProPlan);
	const ownProUserId = isOwnPro ? currentUserId : '';

	useWindowSize(() => {
		setHeight(window.innerHeight - heightTopBar);
	});

	useEffect(() => {
		const idleCallback = window.requestIdleCallback(
			() => {
				setShowFullList(true);
			},
			{ timeout: 1000 }
		);

		return () => {
			window.cancelIdleCallback(idleCallback);
		};
	}, [currentClanId]);

	const parentRef = useRef<HTMLDivElement>(null);
	const rowVirtualizer = useVirtualizer({
		count: lisMembers.users.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => 48,
		overscan: 5
	});

	const handleScroll = useCallback(() => {
		if (!isPublicClanRoster || !currentClanId || scrollRAF.current) return;
		scrollRAF.current = requestAnimationFrame(() => {
			scrollRAF.current = 0;
			if (isFetchingRef.current) return;
			const scrollElement = parentRef.current;
			const state = getStore().getState();
			const hasMore = selectClanMembersHasMore(state, currentClanId);
			const isLoading = selectClanMembersPaginationLoading(state, currentClanId);
			if (!scrollElement || !hasMore || isLoading) return;

			const { scrollTop, scrollHeight, clientHeight } = scrollElement;
			const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
			if (distanceFromBottom < SCROLL_THRESHOLD) {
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
	}, [currentClanId, dispatch, isPublicClanRoster]);

	return (
		<div
			ref={parentRef}
			className={`custom-member-list ${appearanceTheme === 'light' ? 'customSmallScrollLightMode' : 'thread-scroll'} `}
			style={{
				height: `calc(${height}px - var(--mz-audio-bar-h, 0px))`,
				overflow: 'auto'
			}}
			onScroll={handleScroll}
		>
			<div
				style={{
					height: `${rowVirtualizer.getTotalSize()}px`,
					width: '100%',
					position: 'relative'
				}}
			>
				{rowVirtualizer.getVirtualItems().map((virtualRow) => {
					const user = lisMembers.users[virtualRow.index];
					return (
						<div
							key={virtualRow.index}
							style={{
								position: 'absolute',
								top: 0,
								left: 0,
								width: '100%',
								height: `${virtualRow.size}px`,
								transform: `translateY(${virtualRow.start}px)`
							}}
							data-e2e={generateE2eId('chat.channel_message.member_list.item')}
						>
							<div className="flex items-center px-4 h-full">
								{typeof user === 'object' && 'memberHeader' in user ? (
									<p className="text-theme-primary text-[14px] font-semibold flex items-center gap-[4px] font-title text-xs tracking-wide uppercase">
										{t('common:members').toUpperCase()} - {lisMembers.totalCount}
									</p>
								) : (
									<MemoizedMemberItem
										id={user}
										temp={!showFullList}
										isOwner={currentClanCreatorId === user}
										clanId={currentClanId || ''}
										ownProUserId={ownProUserId}
									/>
								)}
							</div>
						</div>
					);
				})}
			</div>
			{isPublicClanRoster && currentClanId && <MemberPaginationLoadingIndicator clanId={currentClanId} />}
		</div>
	);
};

export default ListMember;
