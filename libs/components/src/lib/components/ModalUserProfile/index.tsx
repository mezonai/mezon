import {
	getTagById,
	selectShownUser,
	useAppNavigation,
	useAuth,
	useDirect,
	useEnsureClanMember,
	useEscapeKeyClose,
	useFormatDate,
	useMemberStatus,
	useMenu,
	useOnClickOutside,
	useSendInviteMessage,
	useSettingFooter,
	useUserById
} from '@mezon/core';
import type { RootState } from '@mezon/store';
import {
	EStateFriend,
	decorationsActions,
	selectAllAccount,
	selectClanRosterCapped,
	selectCloseMenu,
	selectCurrentClanId,
	selectCurrentDM,
	selectDmGroupCurrentId,
	selectFriendById,
	selectIsProUser,
	selectProfileBannerByUserId,
	selectStatusInVoice,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import type { IconData } from '@mezon/ui';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { ChannelMembersEntity, IMessageWithUser } from '@mezon/utils';
import { EUserStatus, generateE2eId, isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { RefObject } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import VerifiedBadge from '../ContactLinkReminder/VerifiedBadge';
import { isContactVerified } from '../ContactLinkReminder/contactLink';
import { ProNameBadge, UserProfileClanBadges } from '../ProfileBadges';
import ProfileCover from '../ProfileCover';
import { getColorAverageFromURL } from '../SettingProfile/AverageColor';
import AvatarProfile from './AvatarProfile';
import PersonalRemindersSection from './PersonalRemindersSection';
import RoleUserProfile from './RoleUserProfile';
import StatusProfile from './StatusProfile';
import GroupIconBanner from './StatusProfile/groupIconBanner';
import UserDescription from './UserDescription';
import PendingFriend from './pendingFriend';
import { getRosterMissedAuthorDmMeta, isRosterMissedMessageAuthor } from './rosterMissedAuthor';

const mzFolderCloud: IconData = {
	id: 'folder',
	anim: 'hop',
	size: 24,
	parts: [
		['s', 'M11 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v3'],
		['s', 'M3 9h18'],
		['s', 'M14.5 20h6a2 2 0 0 0 0.3-3.98a3 3 0 0 0-5.8-0.6a2.3 2.3 0 0 0-0.5 4.58z']
	]
};

type ModalUserProfileProps = {
	userID?: string;
	isFooterProfile?: boolean;
	classWrapper?: string;
	classBanner?: string;
	showNote?: boolean;
	message?: IMessageWithUser;
	showPopupLeft?: boolean;
	mode?: number;
	avatar?: string;
	positionType?: string;
	name?: string;
	status?: boolean;
	user?: ChannelMembersEntity;
	isDM?: boolean;
	userStatusProfile?: string;
	onClose: () => void;
	rootRef?: RefObject<HTMLElement>;
	isUserRemoved?: boolean;
	checkAnonymous?: boolean;
	modalControlRef?: RefObject<HTMLDivElement>;
	onOpenHistory?: () => void;
};

export type OpenModalProps = {
	openFriend: boolean;
	openOption: boolean;
};

enum ETileDetail {
	AboutMe = 'aboutMe',
	MemberSince = 'memberSince',
	Actitity = 'activity'
}

const ModalUserProfile = ({
	userID,
	isFooterProfile,
	classWrapper,
	classBanner,
	showNote,
	message,
	showPopupLeft,
	mode,
	avatar,
	positionType,
	isDM,
	user,
	onClose,
	rootRef,
	isUserRemoved,
	checkAnonymous,
	modalControlRef,
	onOpenHistory
}: ModalUserProfileProps) => {
	const { t } = useTranslation('userProfile');
	const { userId } = useAuth();
	const location = useLocation();
	const isMounted = useRef(false);
	const profileContext = useMemo(() => ({ userID, userId, isFooterProfile, location }), [userID, userId, isFooterProfile, location]);
	const activeProfile = useRef(profileContext);
	activeProfile.current = profileContext;
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	const userProfile = useSelector(selectAllAccount);

	const effectiveUserId = isFooterProfile ? userProfile?.user?.id || userID : userID;
	const isOwnProfile = isFooterProfile || (!!userId && userId === userID);
	const isProFromStore = useAppSelector((state) => selectIsProUser(state, effectiveUserId));
	const isPro = Boolean(!isUserRemoved && !checkAnonymous && isProFromStore);
	const shouldFetchDecoration = Boolean(effectiveUserId && !isUserRemoved && !checkAnonymous);
	const dispatch = useAppDispatch();
	useEffect(() => {
		if (effectiveUserId && shouldFetchDecoration) {
			dispatch(decorationsActions.fetchUnknownUserDecorations([effectiveUserId]));
		}
	}, [dispatch, effectiveUserId, shouldFetchDecoration]);
	const isDmPanel = Boolean(isDM && showPopupLeft);
	const showProAvatar = isPro && !isDmPanel;

	const banner = useAppSelector((state) =>
		selectProfileBannerByUserId(state, checkAnonymous || isUserRemoved ? '' : (isFooterProfile ? userId : userID) || '', user?.user)
	);
	const { createDirectMessageWithUser } = useDirect();
	const { sendInviteMessage } = useSendInviteMessage();
	const userInvoice = useSelector((state) => selectStatusInVoice(state, userID as string));
	const status = useMemberStatus(userID || '');
	const currentClanId = useAppSelector(selectCurrentClanId);
	useEnsureClanMember(currentClanId, userID, Boolean(!isDM && !isFooterProfile && !isUserRemoved && !checkAnonymous));
	const memberById = useUserById(userID);
	const currentUserId = useAppSelector((state: RootState) =>
		userID ? selectShownUser(state, userID, isDM ? selectDmGroupCurrentId(state) : undefined) : undefined
	);
	const userById = useMemo(() => {
		if (!isDM || !currentUserId?.username) return memberById;
		const { username, display_name } = currentUserId;
		const avatar_url = currentUserId.avatar_url || (isOwnProfile ? '' : memberById?.user?.avatar_url);
		return {
			...memberById,
			id: userID,
			user: { ...memberById?.user, id: userID, username, display_name, avatar_url }
		} as ChannelMembersEntity;
	}, [memberById, isDM, isOwnProfile, currentUserId, userID]);
	const isClanRosterCapped = useAppSelector((state: RootState) =>
		isRealClanId(currentClanId) ? selectClanRosterCapped(state, currentClanId) : false
	);
	const isRosterMissedAuthorBlocked = useAppSelector(
		(state: RootState) => !userById && Boolean(userID) && selectFriendById(state, userID || '')?.state === EStateFriend.BLOCK
	);
	const canMessageRosterMissedAuthor = useMemo(
		() =>
			isRosterMissedMessageAuthor({
				isFooterProfile,
				isDM,
				hasRosterMember: Boolean(userById),
				isRosterCapped: isClanRosterCapped,
				userId: userID,
				messageSenderId: message?.sender_id,
				checkAnonymous,
				isUserRemoved,
				isBlocked: isRosterMissedAuthorBlocked,
				currentUserId: userProfile?.user?.id || userId
			}),
		[
			isFooterProfile,
			isDM,
			userById,
			isClanRosterCapped,
			userID,
			message?.sender_id,
			checkAnonymous,
			isUserRemoved,
			isRosterMissedAuthorBlocked,
			userProfile?.user?.id,
			userId
		]
	);
	const rosterMissedAuthorDmMeta = useMemo(() => getRosterMissedAuthorDmMeta(message), [message]);
	const userStatusById = useMemberStatus(userID || '');
	const userStatus = useMemo(() => {
		if (userID === userId) {
			return {
				status: userProfile?.user?.status || EUserStatus.ONLINE,
				user_status: userProfile?.user?.user_status || ''
			};
		}
		return userStatusById;
	}, [userStatusById, userID, userProfile, userId]);

	const modalRef = useRef<boolean>(false);
	const [isSending, setIsSending] = useState(false);

	const createTimeMs =
		Number((userById?.user as { join_time_seconds?: number })?.join_time_seconds ?? userById?.user?.create_time_seconds ?? 0) * 1000;
	const date = new Date(createTimeMs || 0);
	const { timeFormatted } = useFormatDate({ date });

	const avatarByUserId = userById ? (!isDM && userById.clan_avatar) || userById.user?.avatar_url : currentUserId?.avatar_url;

	const [content, setContent] = useState<string>('');
	useEffect(() => {
		setContent('');
		setIsSending(false);
	}, [profileContext]);

	const initOpenModal = {
		openFriend: false,
		openOption: false
	};
	const [openModal, setOpenModal] = useState<OpenModalProps>(initOpenModal);

	const { toDmGroupPageFromMainApp, navigate } = useAppNavigation();
	const { setStatusMenu } = useMenu();
	const closeMenu = useAppSelector(selectCloseMenu);
	const isSelfDmOpen = useAppSelector((state) => {
		if (!isOwnProfile) return false;
		const dm = selectCurrentDM(state);
		return (
			dm?.type === ChannelType.CHANNEL_TYPE_DM &&
			location.pathname === toDmGroupPageFromMainApp(dm.id, dm.type) &&
			!!dm.user_ids?.length &&
			dm.user_ids.every((id) => id === userId)
		);
	});

	const openDirectMessage = async (targetId: string, display_name?: string, username?: string, avatar?: string) => {
		const sendingProfile = profileContext;
		const isCurrentProfile = () => isMounted.current && activeProfile.current === sendingProfile;
		try {
			const response = await createDirectMessageWithUser(targetId, display_name, username, avatar);
			if (response?.channel_id && response.channel_id !== '0') {
				if (!isOwnProfile) {
					await sendInviteMessage(content.trim(), response.channel_id, ChannelStreamMode.STREAM_MODE_DM);
				}
				if (!isCurrentProfile()) return;
				setContent('');
				const directChat = toDmGroupPageFromMainApp(response.channel_id, Number(response.type));
				onClose();
				navigate(directChat);
				if (isOwnProfile && closeMenu) setStatusMenu(false);
			} else if (isOwnProfile && isCurrentProfile()) {
				toast.error(t('myDocuments.openError'));
			}
		} catch {
			if (isCurrentProfile()) {
				toast.error(isOwnProfile ? t('myDocuments.openError') : t('errors.failedToSendMessage', { defaultValue: 'Failed to send message' }));
			}
		} finally {
			if (isCurrentProfile()) setIsSending(false);
		}
	};
	const openMyDocuments = () => {
		const me = userProfile?.user;
		if (!me?.id || isSending) return;
		setIsSending(true);
		return openDirectMessage(me.id, me.display_name || me.username, me.username, me.avatar_url);
	};
	const handleContent = (e: React.ChangeEvent<HTMLInputElement>) => {
		setContent(e.target.value);
	};

	const checkUrl = (url: string | undefined) => {
		if (url !== undefined && url !== '') return true;
		return false;
	};
	const [color, setColor] = useState<string>('');

	useEffect(() => {
		const getColor = async () => {
			if ((isFooterProfile && checkUrl(userProfile?.user?.avatar_url)) || checkUrl(message?.avatar) || checkUrl(userById?.user?.avatar_url)) {
				const url = userById?.user?.avatar_url;
				const colorImg = await getColorAverageFromURL(url || '');
				if (colorImg) setColor(colorImg);
			}
		};

		getColor();
	}, [userProfile?.user?.avatar_url, isFooterProfile, userID, message?.avatar, userById?.user?.avatar_url]);
	const infoFriend = useAppSelector((state: RootState) => selectFriendById(state, userById?.user?.id || ''));
	const checkAddFriend = useMemo(() => {
		return infoFriend?.state;
	}, [infoFriend]);
	const checkUser = useMemo(() => userProfile?.user?.id === userID, [userID, userProfile?.user?.id]);
	const showVerified =
		(isFooterProfile || checkUser) && !checkAnonymous && !isUserRemoved && isContactVerified(userProfile?.email, userProfile?.user?.phone_number);
	const isBlockUser = useMemo(() => {
		return infoFriend?.state === EStateFriend.BLOCK;
	}, [userById?.user?.id, infoFriend]);
	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab } = useSettingFooter();
	const openSetting = () => {
		setIsShowSettingFooterStatus(true);
		setIsShowSettingFooterInitTab('Profiles');
		onClose();
	};

	const profileRef = useRef<HTMLDivElement>(null);
	useEscapeKeyClose(rootRef || profileRef, onClose);
	useOnClickOutside(rootRef || profileRef, (event) => {
		if (modalControlRef?.current && modalControlRef.current.contains(event.target as Node)) {
			return;
		}
		if (!modalRef.current) onClose();
	});

	const usernameShow = useMemo(() => {
		if (isFooterProfile) {
			return userProfile?.user?.username || currentUserId?.username;
		}
		if (userById) {
			return userById?.user?.username;
		}
		if (checkAnonymous) {
			return 'Anonymous';
		}
		if (userID === message?.sender_id) {
			return message?.username;
		}
		return message?.references?.[0]?.message_sender_username;
	}, [userById, userID, currentUserId?.username, userProfile?.user?.username, isFooterProfile, checkAnonymous, message]);

	const hasProfileDetails = Boolean(isFooterProfile || userById || currentUserId || usernameShow || checkAnonymous || isUserRemoved);
	const canMessage = effectiveUserId !== '0' && !checkAnonymous && !isUserRemoved && !isBlockUser;
	const showMessageSection = canMessage && !isOwnProfile && !isSending && (userById || canMessageRosterMissedAuthor);
	const hasMessageInputTarget = Boolean((isFooterProfile ? userProfile?.user?.username : userById?.user?.username) || canMessageRosterMissedAuthor);
	const messagePlaceholderName = isFooterProfile
		? userById?.user?.display_name || userProfile?.user?.display_name || userById?.user?.username || userProfile?.user?.username || usernameShow
		: !isDM
			? userById?.clan_nick || userById?.user?.display_name || userById?.user?.username || usernameShow || rosterMissedAuthorDmMeta.displayName
			: userById?.user?.display_name || userById?.user?.username || usernameShow;

	const handleOnKeyPress = useCallback(
		(e: React.KeyboardEvent<HTMLInputElement>) => {
			if (e.key === 'Enter' && content.trim() && !isSending) {
				setIsSending(true);
				if (userById) {
					openDirectMessage(
						isFooterProfile ? userId || userById?.user?.id || '' : userById?.user?.id || '',
						userById?.user?.display_name || userById?.user?.username,
						userById?.user?.username,
						userById?.user?.avatar_url
					);
					return;
				}
				if (canMessageRosterMissedAuthor) {
					openDirectMessage(message?.sender_id || '', rosterMissedAuthorDmMeta.displayName, undefined, rosterMissedAuthorDmMeta.avatar);
					return;
				}
				openDirectMessage(
					(isFooterProfile ? userId : userID === message?.sender_id ? message?.sender_id : message?.references?.[0]?.message_sender_id) ||
						''
				);
			}
		},
		[
			userById,
			content,
			isFooterProfile,
			userId,
			userID,
			message,
			isSending,
			profileContext,
			canMessageRosterMissedAuthor,
			rosterMissedAuthorDmMeta
		]
	);

	return (
		<div
			tabIndex={-1}
			ref={profileRef}
			className={`mz-profile-card outline-none ${classWrapper ?? ''} ${isOwnProfile && !isFooterProfile && !isDmPanel ? 'max-h-[100dvh] overflow-y-auto' : ''}`}
			onClick={() => setOpenModal(initOpenModal)}
		>
			<ProfileCover
				className={`${classBanner ? classBanner : 'rounded-tl-lg bg-indigo-400 rounded-tr-lg h-[105px]'} ${!color && !banner ? 'mz-profile-cover-fallback ' : ''}flex justify-end gap-x-2 p-2 `}
				color={color}
				banner={banner}
			>
				{userInvoice && !isFooterProfile && !isDM && <MemberInVoiceButton channelId={userInvoice?.channelId} />}
				{!checkUser && !checkAnonymous && (
					<GroupIconBanner
						checkAddFriend={checkAddFriend}
						openModal={openModal}
						setOpenModal={setOpenModal}
						user={userById as ChannelMembersEntity}
						showPopupLeft={showPopupLeft}
						kichUser={message?.user}
					/>
				)}
			</ProfileCover>
			<AvatarProfile
				avatar={avatar || avatarByUserId}
				username={
					(isFooterProfile && userProfile?.user?.username) || message?.username || userById?.user?.username || currentUserId?.username
				}
				userToDisplay={isFooterProfile ? userProfile : userById}
				customStatus={status.user_status}
				isAnonymous={checkAnonymous}
				userID={userID}
				frameUserId={effectiveUserId}
				positionType={positionType}
				isFooterProfile={isFooterProfile}
				statusOnline={isOwnProfile ? (userStatus?.status as EUserStatus) : undefined}
				isPro={showProAvatar}
			/>
			<div className="px-[16px]">
				<div className="mz-profile-info-card w-full border border-color-theme p-2 my-[16px] text-theme-primary rounded-[10px] flex flex-col bg-theme-surface">
					{!hasProfileDetails && (
						<p
							className="py-3 text-center text-sm text-theme-primary opacity-70"
							data-e2e={generateE2eId('short_profile.no_information')}
						>
							{t('labels.noInformation')}
						</p>
					)}
					<div>
						<div className="flex items-center gap-1.5 min-w-0">
							<p
								className="font-semibold text-lg one-line text-theme-message my-0 truncate"
								data-e2e={generateE2eId('short_profile.display_name')}
							>
								{isUserRemoved
									? t('labels.unknownUser')
									: checkAnonymous
										? t('labels.anonymous')
										: isFooterProfile
											? userById?.user?.display_name || userProfile?.user?.display_name || userById?.user?.username
											: userById?.clan_nick ||
												userById?.user?.display_name ||
												userById?.user?.username ||
												currentUserId?.display_name ||
												usernameShow ||
												currentUserId?.username}
							</p>
							{showVerified && <VerifiedBadge className="w-[18px] h-[18px]" label={t('verifiedAccount')} />}
							<ProNameBadge userId={effectiveUserId} anonymous={Boolean(isUserRemoved || checkAnonymous)} large />
						</div>
						<p className="text-base font-semibold text-theme-message my-0 truncate" data-e2e={generateE2eId('short_profile.username')}>
							{isUserRemoved ? t('labels.unknownUser') : usernameShow || currentUserId?.username || ''}
						</p>
						{!isUserRemoved && !checkAnonymous && <UserProfileClanBadges userId={effectiveUserId} className="mt-1.5" />}
					</div>

					{checkAddFriend === EStateFriend.MY_PENDING && !showPopupLeft && <PendingFriend user={userById as ChannelMembersEntity} />}

					{mode !== 4 && mode !== 3 && !isFooterProfile && (
						<UserDescription
							title={t(`labels.${ETileDetail.AboutMe}`)}
							detail={checkUser ? (userProfile?.user?.about_me as string) : (userById?.user?.about_me as string)}
						/>
					)}
					{mode !== 4 && mode !== 3 && !isFooterProfile && !!createTimeMs && (
						<UserDescription title={t(`labels.${ETileDetail.MemberSince}`)} detail={timeFormatted} />
					)}

					{isFooterProfile ? (
						<StatusProfile
							userById={userProfile?.user as ChannelMembersEntity}
							modalRef={modalRef}
							onClose={onClose}
							onOpenHistory={onOpenHistory}
						/>
					) : (
						mode !== 4 && mode !== 3 && !isDM && userById && <RoleUserProfile userID={userID} />
					)}

					{isFooterProfile && (effectiveUserId || userId) ? (
						<PersonalRemindersSection userId={effectiveUserId || userId || ''} modalRef={modalRef} />
					) : null}

					{canMessage && isOwnProfile && userId && !isSelfDmOpen && (
						<button
							type="button"
							className="mz-profile-action mz-hover mt-2 flex w-full items-center gap-2.5 rounded-lg bg-button-secondary bg-secondary-button-hover px-3 py-2 text-left text-theme-message hover:opacity-85 disabled:cursor-wait"
							onClick={openMyDocuments}
							disabled={isSending}
							aria-busy={isSending}
							aria-label={t('myDocuments.title')}
							data-e2e={generateE2eId('short_profile.button.my_documents')}
						>
							<MezonIcon icon={mzFolderCloud} className="shrink-0 text-[var(--mz-icon)]" />
							<span className="min-w-0 flex-1">
								<span className="block text-sm font-medium">{t('myDocuments.title')}</span>
								<span className="block text-xs opacity-75">{t('myDocuments.description')}</span>
							</span>
							<MezonIcon icon={MzIcons16.mzChevronRight} className="shrink-0 opacity-75" />
						</button>
					)}
					{showMessageSection ? (
						hasMessageInputTarget ? (
							<div className="w-full items-center mt-2">
								<input
									type="text"
									className="mz-profile-input w-full border-theme-primary text-theme-primary color-text-secondary rounded-[5px] bg-theme-contexify p-[5px]"
									placeholder={t('placeholders.messageUser', {
										username: messagePlaceholderName
									})}
									value={content}
									onKeyPress={handleOnKeyPress}
									onChange={handleContent}
									data-e2e={generateE2eId('short_profile.input.send_message')}
								/>
							</div>
						) : (
							<div className="w-full items-center mt-2">
								<div className="w-full p-2 rounded-[5px] bg-item-theme text-theme-primary text-sm text-center italic">
									{t('labels.userNotFound')}
								</div>
							</div>
						)
					) : null}
					{!isFooterProfile && checkUser && (
						<button
							className="mz-profile-action flex items-center justify-center h-9 rounded bg-button-secondary text-theme-primary text-sm font-medium hover:opacity-85 mt-2"
							onClick={openSetting}
							data-e2e={generateE2eId('short_profile.button.edit_profile')}
						>
							{t('labels.editProfile')}
						</button>
					)}
				</div>
			</div>
		</div>
	);
};

const MemberInVoiceButton = ({ channelId }: { channelId: string }) => {
	const channelData = getTagById(channelId);
	const navigate = useNavigate();

	const handleNavigateRoom = useCallback(() => {
		if (channelData?.clan_id && channelData?.channel_id) {
			navigate(`/chat/clans/${channelData?.clan_id}/channels/${channelData?.channel_id}`);
		}
	}, [channelId]);

	if (!channelData) return null;
	return (
		<div
			className="group flex min-w-8 w-fit h-8 items-center text-sm justify-end bg bg-buttonMore hover:bg-buttonMoreHover cursor-pointer py-1 px-2 text-white rounded-full"
			onClick={handleNavigateRoom}
			data-e2e={generateE2eId('invoice.button.component')}
		>
			<div className="opacity-0 truncate w-0 group-hover:animate-expand flex items-center justify-center leading-4 font-medium">
				{channelData?.channel_label}
			</div>
			<MezonIcon icon={MzIcons16.mzSpeaker} className="text-green-500 pointer-events-none" />
		</div>
	);
};

export default memo(ModalUserProfile);
