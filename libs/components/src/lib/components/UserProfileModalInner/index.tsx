import { useEscapeKeyClose, useMemberStatus, useOnClickOutside, useSettingFooter, useUserById } from '@mezon/core';
import type { ChannelMembersEntity, RootState } from '@mezon/store';
import {
	decorationsActions,
	selectAllAccount,
	selectClanMemberInLoadedClans,
	selectCurrentClanId,
	selectCurrentUserId,
	selectFriendById,
	selectIsProUser,
	selectModeResponsive,
	selectUserDecorationFrame,
	selectUserDecorationShowProBadge,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { INotification } from '@mezon/utils';
import { EUserSettings, EUserStatus, ModeResponsive, createImgproxyUrl, generateE2eId, userFrameId } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../AvatarImage/AvatarImage';
import { UserStatusIcon } from '../MemberProfile/IconStatus';
import type { OpenModalProps } from '../ModalUserProfile';
import GroupIconBanner from '../ModalUserProfile/StatusProfile/groupIconBanner';
import ItemPanel from '../PanelChannel/ItemPanel';
import { ProAvatarFrame, ProfileBadges, proCardStyle, useProPalette } from '../ProfileBadges';
import { getColorAverageFromURL } from '../SettingProfile/AverageColor';
import { EActiveType } from '../SettingProfile/SettingRightProfile';
import AboutMe from './AboutMe';

type UserProfileModalInnerProps = {
	onClose?: () => void;
	userId?: string;
	notify?: INotification;
	isDM?: boolean;
	directId?: string;
	user?: any;
	avatar?: string;
	name?: string;
	usernameAva?: string;
	status?: { status?: boolean; isMobile?: boolean };
	customStatus?: string;
};

const initOpenModal = {
	openFriend: false,
	openOption: false
};

const VISIBLE_STATUSES: (EUserStatus | undefined)[] = [EUserStatus.ONLINE, EUserStatus.IDLE, EUserStatus.DO_NOT_DISTURB];

const UserProfileModalInner = ({ userId, notify, onClose, isDM, user, avatar, name, usernameAva, customStatus }: UserProfileModalInnerProps) => {
	const { t } = useTranslation('common');
	const userProfileRef = useRef<HTMLDivElement | null>(null);
	const modeResponsive = useAppSelector(selectModeResponsive);
	const userById = useUserById(userId);
	const clanMember = useAppSelector((state) => selectClanMemberInLoadedClans(state as RootState, userId));
	const account = useSelector(selectAllAccount);

	const infoFriend = useAppSelector((state: RootState) => selectFriendById(state, userById?.user?.id || userId || ''));
	const checkAddFriend = infoFriend?.state;
	const [openGroupIconBanner, setGroupIconBanner] = useState<OpenModalProps>(initOpenModal);
	const [color, setColor] = useState<string>('');
	const currentUserId = useAppSelector(selectCurrentUserId);
	const isSelf = currentUserId === userId;
	const isPro = useAppSelector((state) => selectIsProUser(state, userId));
	const showProBadge = useAppSelector((state) => (isPro ? selectUserDecorationShowProBadge(state, userId) === true : false));
	const storedFrame = useAppSelector((state) => selectUserDecorationFrame(state, userId || ''));
	const frameId = userFrameId(isPro, storedFrame, userId || '');
	const shouldFetchDecoration = Boolean(userId && (isPro || !isSelf));
	const dispatch = useAppDispatch();
	useEffect(() => {
		if (userId && shouldFetchDecoration) {
			dispatch(decorationsActions.fetchUnknownUserDecorations([userId]));
		}
	}, [dispatch, userId, shouldFetchDecoration]);

	const needsClanLookup = Boolean(userId && !isSelf && !clanMember);
	useEffect(() => {
		if (needsClanLookup && userId) {
			dispatch(usersClanActions.fetchClanMemberAcrossClans({ userId }));
		}
	}, [dispatch, needsClanLookup, userId]);

	const proPalette = useProPalette();
	const cardStyle = useMemo(() => (isPro ? proCardStyle(proPalette) : undefined), [isPro, proPalette]);
	const [isOPenEditOption, setIsOPenEditOption] = useState(false);
	const panelRef = useRef<HTMLDivElement | null>(null);
	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile, setIsShowSettingProfileInitTab, setClanIdSettingProfile } =
		useSettingFooter();
	const userStatus = useMemberStatus(userId || '');
	const currentClanId = useSelector(selectCurrentClanId);

	const peerIndex = userId && Array.isArray(user?.user_ids) ? (user.user_ids as string[]).indexOf(userId) : -1;
	const peerUsername: string | undefined = peerIndex >= 0 ? user?.usernames?.[peerIndex] : undefined;
	const peerDisplayName: string | undefined = peerIndex >= 0 ? user?.display_names?.[peerIndex] : undefined;
	const peerAvatar: string | undefined = peerIndex >= 0 ? user?.avatars?.[peerIndex] : undefined;

	const username = usernameAva || userById?.user?.username || peerUsername || clanMember?.user?.username || notify?.content?.username || '';
	const resolvedUsername = isSelf ? account?.user?.username || username : username;
	const displayName =
		name ||
		userById?.clan_nick ||
		userById?.user?.display_name ||
		peerDisplayName ||
		clanMember?.user?.display_name ||
		(isSelf ? account?.user?.display_name : undefined) ||
		resolvedUsername;
	const displayAvatar =
		avatar ||
		userById?.clan_avatar ||
		userById?.user?.avatar_url ||
		peerAvatar ||
		clanMember?.user?.avatar_url ||
		(isSelf ? account?.user?.avatar_url : undefined) ||
		'';
	const aboutMe = isSelf ? account?.user?.about_me : userById?.user?.about_me || clanMember?.user?.about_me;
	const createTime =
		(userById?.user as any)?.create_time ||
		user?.create_time_seconds ||
		(userById?.user as any)?.create_time_seconds ||
		(user?.user as any)?.create_time_seconds;
	const statusText = customStatus || (userStatus.user_status as string) || '';
	const showStatusIcon = VISIBLE_STATUSES.includes(userStatus?.status as EUserStatus);

	const bannerUser = useMemo<ChannelMembersEntity | null>(() => {
		if (userById?.user?.id) return userById;
		if (!userId) return null;
		return {
			id: userId,
			user: {
				id: userId,
				username: resolvedUsername,
				display_name: peerDisplayName || clanMember?.user?.display_name || resolvedUsername,
				avatar_url: peerAvatar || clanMember?.user?.avatar_url || displayAvatar
			}
		} as ChannelMembersEntity;
	}, [userById, userId, resolvedUsername, peerDisplayName, peerAvatar, clanMember, displayAvatar]);

	useEffect(() => {
		let cancelled = false;
		setColor('');
		if (!displayAvatar) return;
		getColorAverageFromURL(displayAvatar).then((colorImg) => {
			if (!cancelled && colorImg) setColor(colorImg);
		});
		return () => {
			cancelled = true;
		};
	}, [displayAvatar]);

	useOnClickOutside(userProfileRef, () => onClose?.());

	const handleOpenEditOption = useCallback(() => {
		setIsOPenEditOption(!isOPenEditOption);
	}, [isOPenEditOption]);

	useOnClickOutside(panelRef, () => setIsOPenEditOption(false));

	const handleKeydownESC = useCallback(() => {
		if (isOPenEditOption) {
			setIsOPenEditOption(false);
		} else if (onClose) {
			onClose();
		}
	}, [isOPenEditOption, onClose]);

	const handleOpenUserProfileSetting = () => {
		setIsUserProfile(true);
		setIsShowSettingFooterInitTab(EUserSettings.PROFILES);
		setIsShowSettingProfileInitTab(EActiveType.USER_SETTING);
		setIsShowSettingFooterStatus(true);
		if (onClose) {
			onClose();
		}
	};

	const handleOpenClanProfileSetting = () => {
		setIsUserProfile(false);
		setIsShowSettingFooterInitTab(EUserSettings.PROFILES);
		setIsShowSettingProfileInitTab(EActiveType.CLAN_SETTING);
		setClanIdSettingProfile(currentClanId || '');
		setIsShowSettingFooterStatus(true);
		if (onClose) {
			onClose();
		}
	};

	const modalRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(modalRef, handleKeydownESC);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="outline-none w-[100vw] h-[100vh] fixed top-0 left-0 z-50 bg-modal-overlay flex flex-row justify-center items-center px-4 text-theme-primary"
		>
			<div
				ref={userProfileRef}
				role="dialog"
				aria-modal="true"
				className="mz-glass-modal relative w-[600px] max-w-full h-[640px] max-h-full flex flex-col rounded-2xl overflow-hidden border border-theme-primary bg-modal-theme shadow-2xl"
				style={cardStyle}
			>
				<div
					className={`relative w-full h-[180px] shrink-0 rounded-t-2xl ${
						color
							? ''
							: 'bg-[linear-gradient(135deg,color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_28%,var(--mz-side,var(--theme-setting-nav))),color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_10%,var(--mz-chat,var(--theme-setting-primary))))]'
					}`}
					style={color ? { backgroundColor: color } : undefined}
					onClick={() => setGroupIconBanner(initOpenModal)}
				>
					<div className="absolute top-[10px] right-[10px] flex items-center gap-2">
						<GroupIconBanner
							checkAddFriend={checkAddFriend}
							openModal={openGroupIconBanner}
							setOpenModal={setGroupIconBanner}
							user={bannerUser}
						/>
						{onClose && (
							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation();
									onClose();
								}}
								aria-label="Close"
								className="h-8 w-8 rounded-full flex items-center justify-center bg-theme-setting-primary border border-theme-primary text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] backdrop-blur-sm cursor-pointer transition-colors"
							>
								<MezonIcon icon={MzIcons16.mzClose} />
							</button>
						)}
					</div>
				</div>

				<div className="flex-1 min-h-0 overflow-y-auto thread-scroll pt-[72px] px-5 pb-4 rounded-b-2xl flex flex-col gap-4 bg-transparent">
					<div className="w-full min-w-0 shrink-0">
						<div className="flex items-center gap-1.5 min-w-0">
							<h3 className="text-2xl font-semibold text-theme-primary truncate">{displayName}</h3>
							{showProBadge && <ProfileBadges isPro palette={proPalette} />}
						</div>
						<p className="text-sm text-theme-primary truncate">{resolvedUsername}</p>
					</div>
					<AboutMe aboutMe={aboutMe} createTime={createTime} isConversation={isDM} userId={userId} />
				</div>

				<div className="absolute left-5 top-[132px] w-[108px] h-[108px] rounded-full p-[6px] bg-[var(--mz-raised,var(--bg-modal-theme))] ring-1 ring-[var(--border-primary)]">
					<ProAvatarFrame isPro={Boolean(frameId)} userId="" frameId={frameId} animated>
						<AvatarImage
							alt={resolvedUsername}
							username={resolvedUsername}
							className="w-[96px] h-[96px] min-w-[96px] min-h-[96px] rounded-full object-cover my-0"
							srcImgProxy={
								displayAvatar ? createImgproxyUrl(displayAvatar, { width: 300, height: 300, resizeType: 'fill-down' }) : undefined
							}
							src={displayAvatar}
							useUserPlaceholder
							classNameText="!text-5xl"
						/>
					</ProAvatarFrame>
					{showStatusIcon && (
						<div
							className="absolute right-[5px] bottom-[5px] z-10 flex rounded-full p-[2px] bg-modal-theme"
							data-e2e={generateE2eId('icon.profile_status')}
						>
							<UserStatusIcon status={userStatus?.status as EUserStatus} />
						</div>
					)}
					{statusText && (
						<div className="absolute right-[-20px] top-[25px] w-[14px] h-[14px] rounded-full bg-theme-chat border border-[var(--bg-modal-theme)]" />
					)}
				</div>

				{statusText && (
					<div className="absolute left-[134px] top-[194px] max-w-[250px] w-fit">
						<div className="px-4 py-3 rounded-xl bg-theme-chat border-theme-primary shadow-md text-sm text-theme-primary">
							<p className="break-words whitespace-normal line-clamp-2 hover:line-clamp-none">{statusText}</p>
						</div>
					</div>
				)}

				{isSelf && (
					<div className="absolute right-[18px] top-[200px]">
						<button
							type="button"
							onClick={handleOpenEditOption}
							className="relative flex items-center gap-1 h-[34px] px-3 rounded text-theme-primary text-theme-primary-hover bg-item-hover group/mzi"
						>
							<MezonIcon icon={MzIcons20.mzEdit} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
							<span className="text-sm font-semibold one-line text-theme-primary-active">{t('userProfile.editProfile')}</span>
						</button>
						{isOPenEditOption && (
							<div
								ref={panelRef}
								className="absolute right-0 top-[38px] z-20 min-w-[180px] p-1.5 rounded-xl border border-theme-primary bg-theme-setting-primary [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.32))] outline-none"
							>
								{modeResponsive === ModeResponsive.MODE_CLAN && (
									<ItemPanel children={t('userProfile.editClanProfile')} onClick={handleOpenClanProfileSetting} />
								)}
								<ItemPanel children={t('userProfile.editMainProfile')} onClick={handleOpenUserProfileSetting} />
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
};

export default UserProfileModalInner;
