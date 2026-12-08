import { useEscapeKeyClose, useMemberStatus, useOnClickOutside, useSettingFooter, useUserById } from '@mezon/core';
import type { ChannelMembersEntity, RootState } from '@mezon/store';
import {
	decorationsActions,
	selectCurrentClanId,
	selectCurrentUserId,
	selectFriendById,
	selectIsProUser,
	selectModeResponsive,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { INotification } from '@mezon/utils';
import { EUserSettings, ModeResponsive } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import type { OpenModalProps } from '../ModalUserProfile';
import AvatarProfile from '../ModalUserProfile/AvatarProfile';
import GroupIconBanner from '../ModalUserProfile/StatusProfile/groupIconBanner';
import ItemPanel from '../PanelChannel/ItemPanel';
import { ProfileBadges, proCardStyle, useProPalette } from '../ProfileBadges';
import { getColorAverageFromURL } from '../SettingProfile/AverageColor';
import { EActiveType } from '../SettingProfile/SettingRightProfile';
import AboutMe from './AboutMe';
import Activity from './Activity';
import MutualFriends from './MutualFriends';
import MutualServers from './MutualServers';
import ProfileTabs, { typeTab } from './ProfileTabs';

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

const UserProfileModalInner = ({
	userId,
	directId,
	notify,
	onClose,
	isDM,
	user,
	avatar,
	name,
	usernameAva,
	status,
	customStatus
}: UserProfileModalInnerProps) => {
	const { t } = useTranslation('common');
	const userProfileRef = useRef<HTMLDivElement | null>(null);
	const modeResponsive = useAppSelector(selectModeResponsive);
	const userById = useUserById(userId);

	const infoFriend = useAppSelector((state: RootState) => selectFriendById(state, userById?.user?.id || userId || ''));
	const checkAddFriend = useMemo(() => {
		return infoFriend?.state;
	}, [infoFriend]);
	const [openGroupIconBanner, setGroupIconBanner] = useState<OpenModalProps>(initOpenModal);
	const [activeTab, setActiveTab] = useState<string>(typeTab.ABOUT_ME);
	const [color, setColor] = useState<string>('');
	const currentUserId = useAppSelector(selectCurrentUserId);
	const isSelf = currentUserId === userId;
	const isPro = useAppSelector((state) => selectIsProUser(state, userId));
	const shouldFetchDecoration = Boolean(userId && (isPro || !isSelf));
	const dispatch = useAppDispatch();
	useEffect(() => {
		if (userId && shouldFetchDecoration) {
			dispatch(decorationsActions.fetchUnknownUserDecorations([userId]));
		}
	}, [dispatch, userId, shouldFetchDecoration]);
	const proPalette = useProPalette();
	const cardStyle = useMemo(() => (isPro ? proCardStyle(proPalette) : undefined), [isPro, proPalette]);
	const [isOPenEditOption, setIsOPenEditOption] = useState(false);
	const panelRef = useRef<HTMLDivElement | null>(null);
	const { setIsShowSettingFooterStatus, setIsShowSettingFooterInitTab, setIsUserProfile, setIsShowSettingProfileInitTab, setClanIdSettingProfile } =
		useSettingFooter();
	const displayAvatar = userById?.clan_avatar || userById?.user?.avatar_url;
	const displayUsername = name || userById?.clan_nick || userById?.user?.display_name || userById?.user?.username;
	const userStatus = useMemberStatus(userId || '');
	const currentClanId = useSelector(selectCurrentClanId);

	const handleActiveTabChange = (tabId: string) => {
		setActiveTab(tabId);
	};

	const checkUrl = (url: string | undefined) => {
		if (url !== undefined && url !== '') return true;
		return false;
	};

	useEffect(() => {
		const getColor = async () => {
			if (checkUrl(userById?.user?.avatar_url)) {
				const url = userById?.user?.avatar_url;
				const colorImg = await getColorAverageFromURL(url || '');
				if (colorImg) setColor(colorImg);
			}
		};

		getColor();
	}, [userById?.user?.avatar_url]);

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
			className="outline-none w-[100vw] h-[100vh] fixed top-0 left-0 z-50 bg-modal-overlay backdrop-blur-[2px] flex flex-row justify-center items-center px-4 text-theme-primary"
		>
			<div
				ref={userProfileRef}
				className="w-[520px] max-w-full max-h-[85vh] bg-theme-setting-primary border border-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] rounded-2xl flex flex-col overflow-hidden"
				style={cardStyle}
			>
				<div
					className={`relative shrink-0 flex justify-end w-full h-[136px] ${
						!color
							? 'bg-[linear-gradient(135deg,color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_28%,var(--theme-setting-nav)),color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_10%,var(--theme-setting-primary)))]'
							: ''
					}`}
					style={color ? { backgroundColor: color } : undefined}
					onClick={() => setGroupIconBanner(initOpenModal)}
				>
					<div className="h-12 flex items-center justify-end gap-2 px-3 pt-2">
						<GroupIconBanner
							checkAddFriend={checkAddFriend}
							openModal={openGroupIconBanner}
							setOpenModal={setGroupIconBanner}
							user={userById as ChannelMembersEntity}
						/>
						{onClose && (
							<button
								type="button"
								onClick={(e) => {
									e.stopPropagation();
									onClose();
								}}
								aria-label="Close"
								className="h-8 w-8 rounded-full flex items-center justify-center bg-theme-setting-primary/80 border border-theme-primary text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] backdrop-blur-sm cursor-pointer transition-colors"
							>
								<MezonIcon icon={MzIcons16.mzClose} />
							</button>
						)}
					</div>
					<div className="flex items-end justify-between absolute -bottom-[46px] left-0 right-0 px-1">
						<AvatarProfile
							avatar={avatar || displayAvatar}
							username={displayUsername || notify?.content?.username}
							userToDisplay={userById}
							customStatus={customStatus || (userStatus.user_status as string)}
							userID={userId}
							statusOnline={userStatus?.status}
							styleAvatar="w-[96px] h-[96px] min-w-[96px] min-h-[96px] xl:w-[96px] xl:h-[96px] rounded-full"
							isPro={isPro}
						/>
						{isSelf ? (
							<div className="relative flex items-end pr-4 pb-1 shrink-0">
								<button
									type="button"
									onClick={handleOpenEditOption}
									className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors group/mzi"
								>
									<MezonIcon
										icon={MzIcons16.mzEdit}
										className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
									/>
									<span>{t('userProfile.editProfile')}</span>
								</button>
								{isOPenEditOption && (
									<div
										ref={panelRef}
										className="absolute right-4 top-10 bg-theme-setting-primary border border-theme-primary rounded-xl p-1.5 z-20 min-w-[180px] [box-shadow:var(--mz-shadow-card,0_12px_32px_rgba(0,0,0,0.32))] outline-none"
									>
										{modeResponsive === ModeResponsive.MODE_CLAN && (
											<ItemPanel children={t('userProfile.editClanProfile')} onClick={handleOpenClanProfileSetting} />
										)}
										<ItemPanel children={t('userProfile.editMainProfile')} onClick={handleOpenUserProfileSetting} />
									</div>
								)}
							</div>
						) : null}
					</div>
				</div>
				<div className="bg-theme-contexify pt-[54px] pb-5 px-5 w-full flex flex-col gap-4 overflow-y-auto hide-scrollbar">
					<div className="flex flex-col gap-0.5 min-w-0">
						<div className="flex items-center gap-1.5 min-w-0">
							<h3 className="text-xl font-bold text-theme-primary-active truncate">
								{name || userById?.clan_nick || userById?.user?.display_name || userById?.user?.username || notify?.content?.username}
							</h3>
							{isPro && <ProfileBadges isPro={isPro} palette={proPalette} />}
						</div>
						<p className="text-xs font-medium text-theme-muted truncate">
							@{usernameAva || userById?.user?.username || notify?.content?.username}
						</p>
					</div>
					<div className="bg-theme-setting-primary rounded-xl border border-theme-primary overflow-hidden">
						<ProfileTabs activeTab={activeTab} onActiveTabChange={handleActiveTabChange} />
						<div className="p-4 text-theme-primary">
							{activeTab === typeTab.ABOUT_ME && (
								<AboutMe
									userId={userId}
									isDM={isDM}
									createTime={
										(userById?.user as any)?.create_time ||
										user?.create_time_seconds ||
										(userById?.user as any)?.create_time_seconds ||
										(user?.user as any)?.create_time_seconds
									}
								/>
							)}
							{activeTab === typeTab.ACTIVITY && <Activity />}
							{activeTab === typeTab.MUTUAL_FRIENDS && <MutualFriends />}
							{activeTab === typeTab.MUTUAL_SERVERS && <MutualServers />}
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};

export default UserProfileModalInner;
