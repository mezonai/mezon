import { useMemberStatus } from '@mezon/core';
import {
	EInvoice,
	selectAccountProPlan,
	selectChannelMembersSortedByStatus,
	selectCurrentChannelId,
	selectCurrentClanCreatorId,
	selectCurrentClanId,
	selectCurrentUserId,
	selectMemberClanByUserId,
	selectMemberCustomStatusByUserId,
	selectStatusInVoice,
	selectTheme,
	selectUserDecorationFrame,
	selectUserDecorationPro,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { EUserStatus, createImgproxyUrl, generateE2eId, useWindowSize, userFrameId } from '@mezon/utils';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage, useVirtualizer } from '../../components';
import { useMemberContextMenu } from '../../contexts';
import { UserStatusIconClan } from '../MemberProfile';
import { BaseMemberProfile, ClanUserName } from '../MemberProfile/MemberProfile';
import { ProAvatarFrame } from '../ProfileBadges';

type WithProPlan = { pro_plan?: boolean };

const heightTopBar = 50;

type TempMemberItemProps = {
	id: string;
	isOwner?: boolean;
	ownProUserId?: string;
};

const TempMemberItem = memo(({ id, isOwner, ownProUserId }: TempMemberItemProps) => {
	const { t } = useTranslation('memberPage');
	const user = useAppSelector((state) => selectMemberClanByUserId(state, id));
	const userMeta = useMemberStatus(id);
	const currentChannelID = useAppSelector(selectCurrentChannelId);
	const userCustomStatus = useAppSelector((state) => selectMemberCustomStatusByUserId(state, user.user?.id || ''));
	const userVoiceStatus = useAppSelector((state) => selectStatusInVoice(state, user.user?.id || ''));
	const avatar = user.clan_avatar ? user.clan_avatar : (user?.user?.avatar_url ?? '');
	const username = user?.clan_nick || user?.user?.display_name || user?.user?.username || '';
	const isOffline = userMeta?.status === EUserStatus.INVISIBLE || !userMeta?.online;
	const memberUser = user?.user as WithProPlan | undefined;
	const isOwnPro = Boolean(ownProUserId && id === ownProUserId);
	const frameUserId = user?.user?.id || user?.id || id;
	const decorationPro = useAppSelector((state) => selectUserDecorationPro(state, frameUserId) === true);
	const isPro = Boolean(memberUser?.pro_plan) || isOwnPro || decorationPro;
	const frame = useAppSelector((state) => selectUserDecorationFrame(state, frameUserId));
	const resolvedFrameId = userFrameId(isPro, frame, frameUserId);
	const secondaryLine =
		userVoiceStatus && userMeta?.online ? (
			<span className="flex items-center gap-1" data-e2e={generateE2eId('clan_page.secondary_side_bar.member.in_voice')}>
				{userVoiceStatus?.status === EInvoice.INVOICE ? (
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
		) : (
			userMeta?.user_status || userCustomStatus
		);

	return (
		<div className={`relative group w-full ${isOffline ? 'opacity-50' : ''}`}>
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
						<UserStatusIconClan channelId={currentChannelID || ''} userId={id || ''} status={userMeta?.status} />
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
	const user = useAppSelector((state) => selectMemberClanByUserId(state, id));
	const userMeta = useMemberStatus(id);
	const userCustomStatus = useAppSelector((state) => selectMemberCustomStatusByUserId(state, user?.user?.id || ''));
	const userVoiceStatus = useAppSelector((state) => selectStatusInVoice(state, user.user?.id || ''));
	const avatar = user.clan_avatar ? user.clan_avatar : (user?.user?.avatar_url ?? '');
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
			userStatus={
				userVoiceStatus && userMeta.online ? (
					<span className="flex items-center gap-1" data-e2e={generateE2eId('clan_page.secondary_side_bar.member.in_voice')}>
						{userVoiceStatus?.status === EInvoice.INVOICE ? (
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
				) : (
					userMeta?.user_status || userCustomStatus
				)
			}
			user={user}
			userMeta={{
				status: userMeta.status,
				online: userMeta.online
			}}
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

const ListMember = () => {
	const { t } = useTranslation('memberPage');
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClanCreatorId = useSelector(selectCurrentClanCreatorId);

	const [showFullList, setShowFullList] = useState(false);
	useEffect(() => {
		setShowFullList(false);
	}, [currentClanId]);

	const currentChannelId = useSelector(selectCurrentChannelId);
	const members = useAppSelector((state) => selectChannelMembersSortedByStatus(state, currentChannelId as string));

	const [height, setHeight] = useState(window.innerHeight - heightTopBar);

	const lisMembers = useMemo(() => {
		if (!members) {
			return {
				users: [{ onlineSeparate: true }, { offlineSeparate: true }],
				onlineCount: 0,
				offlineCount: 0
			};
		}

		const { online: onlines, offline: offlines } = members;
		const onlineCount = onlines.length;
		const offlineCount = offlines.length;

		let userList;
		if (!showFullList) {
			const countItems = Math.round(height / 48);
			const maxItems = countItems > 20 ? countItems : 20;

			const onlinesToShow = Math.min(onlineCount, maxItems);
			const offlinesToShow = onlineCount >= maxItems ? 0 : Math.min(offlineCount, maxItems - onlinesToShow);

			userList = [
				{ onlineSeparate: true },
				...onlines.slice(0, onlinesToShow),
				{ offlineSeparate: true },
				...offlines.slice(0, offlinesToShow)
			];
		} else {
			userList = [{ onlineSeparate: true }, ...onlines, { offlineSeparate: true }, ...offlines];
		}

		return {
			users: userList,
			onlineCount,
			offlineCount,
			fullCount: onlineCount + offlineCount
		};
	}, [members, showFullList, height]);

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

	const parentRef = useRef(null);
	const rowVirtualizer = useVirtualizer({
		count: lisMembers.users.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => 48,
		overscan: 5
	});

	return (
		<div
			ref={parentRef}
			className={`custom-member-list ${appearanceTheme === 'light' ? 'customSmallScrollLightMode' : 'thread-scroll'} `}
			style={{
				height: `calc(${height}px - var(--mz-audio-bar-h, 0px))`,
				overflow: 'auto'
			}}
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
								{typeof user === 'object' && 'onlineSeparate' in user ? (
									<p className="text-theme-primary text-[14px] font-semibold flex items-center gap-[4px] font-title text-xs tracking-wide uppercase">
										{t('onlineCount', { count: lisMembers.onlineCount })}
									</p>
								) : typeof user === 'object' && 'offlineSeparate' in user ? (
									<p className="text-theme-primary text-[14px] font-semibold flex items-center gap-[4px] font-title text-xs tracking-wide uppercase">
										{t('offlineCount', { count: lisMembers.offlineCount })}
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
		</div>
	);
};

export default ListMember;
