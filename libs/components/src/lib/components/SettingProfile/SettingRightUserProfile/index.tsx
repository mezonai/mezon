import { mezonAppIcon } from '@mezon/assets';
import { useAccount, useAuth } from '@mezon/core';
import type { ClanBadge, RootState } from '@mezon/store';
import {
	accountActions,
	clansActions,
	classifyDecorationSaveError,
	classifyMyClanBadgesSaveError,
	decorationsActions,
	directActions,
	formatClanBadgeRef,
	parseClanBadgeRef,
	selectAccountProPlan,
	selectAllClans,
	selectClanBadgesByClan,
	selectCurrentClanId,
	selectCurrentUserId,
	selectLogoCustom,
	selectTheme,
	selectUserDecorationClanBadgesLoaded,
	selectUserDecorationFrame,
	selectUserDecorationMessageClanBadge,
	selectUserDecorationProfileClanBadges,
	selectUserDecorationShowProBadge,
	toastActions,
	useAppDispatch,
	useAppSelector,
	userChannelsActions,
	usersClanActions
} from '@mezon/store';
import { handleUploadPublicFile, useMezon } from '@mezon/transport';
import { DeleteAccountModal, InputField, MezonIcon, MzIcons32 } from '@mezon/ui';
import type { AvatarFrameId, ImageSourceObject, UserFrameEntry, UserFrameGroupKey } from '@mezon/utils';
import {
	MAX_FILE_SIZE_10MB,
	MAX_FILE_SIZE_1MB,
	MEZON_AVATAR_URL,
	USER_FRAME_AUTO,
	USER_FRAME_GROUPS,
	USER_FRAME_HIDDEN,
	createImgproxyUrl,
	defaultAvatarFrameForUser,
	fileTypeImage,
	generateE2eId,
	isSupportedUserFrameValue,
	userFrameId
} from '@mezon/utils';
import type { ChangeEvent, Dispatch, SetStateAction } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector, useStore } from 'react-redux';
import Select from 'react-select';
import { toast } from 'react-toastify';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import type { Coords } from '../../ChannelLink';
import { ELimitSize } from '../../ModalValidateFile';
import { ModalErrorTypeUpload, ModalOverData } from '../../ModalValidateFile/ModalOverData';
import PanelClan from '../../PanelClan';
import { ClanBadgeChip, ProAvatarFrame, useClanBadgesInView } from '../../ProfileBadges';
import ImageEditor from '../ImageEditor/ImageEditor';
import type { Profilesform } from '../SettingUserClanProfileCard';
import PreviewSetting from '../SettingUserClanProfileCard';
import { processImage } from '../helper';
import { useProfileCoverDraft } from './useProfileCoverDraft';

type UserFrameAvatarProps = {
	size: 'md' | 'lg';
	avatar: string;
	username: string;
};

const UserFrameAvatar = ({ size, avatar, username }: UserFrameAvatarProps) => {
	const sizeClass = size === 'lg' ? 'w-20 h-20 min-w-20 min-h-20' : 'w-10 h-10 min-w-10 min-h-10';
	const proxySize = size === 'lg' ? 160 : 100;

	return (
		<AvatarImage
			alt={username}
			username={username}
			className={`${sizeClass} rounded-full object-cover`}
			classNameText={size === 'lg' ? '!text-3xl' : 'font-semibold'}
			srcImgProxy={avatar ? createImgproxyUrl(avatar, { width: proxySize, height: proxySize, resizeType: 'fill-down' }) : undefined}
			src={avatar}
			useUserPlaceholder
		/>
	);
};

const USER_FRAME_GROUP_TITLE_KEYS: Record<
	UserFrameGroupKey,
	| 'proAvatarFrame.groups.cosmos'
	| 'proAvatarFrame.groups.tet'
	| 'proAvatarFrame.groups.xmas'
	| 'proAvatarFrame.groups.avengers_doomsday'
	| 'proAvatarFrame.groups.birthday'
	| 'proAvatarFrame.groups.zodiac'
	| 'proAvatarFrame.groups.legend'
	| 'proAvatarFrame.groups.basic'
	| 'proAvatarFrame.groups.it'
> = {
	cosmos: 'proAvatarFrame.groups.cosmos',
	tet: 'proAvatarFrame.groups.tet',
	xmas: 'proAvatarFrame.groups.xmas',
	avengers_doomsday: 'proAvatarFrame.groups.avengers_doomsday',
	birthday: 'proAvatarFrame.groups.birthday',
	zodiac: 'proAvatarFrame.groups.zodiac',
	legend: 'proAvatarFrame.groups.legend',
	basic: 'proAvatarFrame.groups.basic',
	it: 'proAvatarFrame.groups.it'
};

const showsAutomaticFrame = (frame: number): boolean => frame === USER_FRAME_AUTO || (frame > 0 && !isSupportedUserFrameValue(frame));

type UserFrameTileProps = {
	frameId?: AvatarFrameId;
	frameValue: number;
	label?: string;
	selected: boolean;
	disabled: boolean;
	avatar: string;
	username: string;
	onSelect: (frame: number) => void;
};

const UserFrameTile = memo(({ frameId, frameValue, label, selected, disabled, avatar, username, onSelect }: UserFrameTileProps) => {
	const handleClick = useCallback(() => {
		onSelect(frameValue);
	}, [onSelect, frameValue]);

	const stateClasses = selected ? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme' : 'border-theme-primary';
	const interactionClasses = disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer bg-item-theme-hover';
	const layoutClasses = label ? 'flex-col gap-1.5' : '';

	return (
		<button
			type="button"
			disabled={disabled}
			aria-pressed={selected}
			onClick={disabled ? undefined : handleClick}
			className={`flex items-center justify-center min-w-0 rounded-lg p-2.5 bg-theme-setting-nav transition-colors ${layoutClasses} ${stateClasses} ${interactionClasses}`}
		>
			<div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center">
				<ProAvatarFrame isPro={Boolean(frameId)} userId="" frameId={frameId}>
					<UserFrameAvatar size="md" avatar={avatar} username={username} />
				</ProAvatarFrame>
			</div>
			{label && <span className="text-xs text-theme-primary truncate max-w-full">{label}</span>}
		</button>
	);
});

type UserFrameGroupSectionProps = {
	title: string;
	frames: readonly UserFrameEntry[];
	selectedFrame: number;
	disabled: boolean;
	avatar: string;
	username: string;
	onSelect: (frame: number) => void;
};

const UserFrameGroupSection = memo(({ title, frames, selectedFrame, disabled, avatar, username, onSelect }: UserFrameGroupSectionProps) => (
	<div className="mt-4">
		<h4 className="text-xs font-semibold uppercase tracking-wide text-theme-primary mb-2">{title}</h4>
		<div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-3">
			{frames.map((frame) => (
				<UserFrameTile
					key={frame.id}
					frameId={frame.id}
					frameValue={frame.value}
					selected={selectedFrame === frame.value}
					disabled={disabled}
					avatar={avatar}
					username={username}
					onSelect={onSelect}
				/>
			))}
		</div>
	</div>
));

const MAX_PROFILE_CLAN_BADGES = 5;

type EligibleClanBadgeEntry = {
	ref: string;
	clanId: string;
	clanName: string;
	logo?: string;
	badge: ClanBadge;
};

type EligibleClanGroup = {
	clanId: string;
	clanName: string;
	logo?: string;
	badges: EligibleClanBadgeEntry[];
};

type MessageBadgeOption = {
	value: string;
	label: string;
	entry?: EligibleClanBadgeEntry;
};

const MESSAGE_BADGE_SELECT_STYLES = {
	control: (provided: Record<string, unknown>) => ({
		...provided,
		backgroundColor: 'var(--bg-input-secondary)',
		borderColor: 'var(--border-theme-primary)',
		borderRadius: '8px',
		minHeight: '40px'
	}),
	menu: (provided: Record<string, unknown>) => ({
		...provided,
		backgroundColor: 'var(--bg-option-theme)',
		zIndex: 30
	}),
	option: (provided: Record<string, unknown>, state: { isFocused: boolean }) => ({
		...provided,
		backgroundColor: state.isFocused ? 'var(--bg-option-active)' : '',
		color: 'var(--text-secondary)',
		cursor: 'pointer'
	}),
	input: (provided: Record<string, unknown>) => ({
		...provided,
		color: 'var(--text-secondary)'
	}),
	singleValue: (provided: Record<string, unknown>) => ({
		...provided,
		color: 'var(--text-secondary)'
	}),
	placeholder: (provided: Record<string, unknown>) => ({
		...provided,
		color: 'var(--text-theme-primary)'
	})
};

const ClanOptionAvatar = ({ logo, clanName }: { logo?: string; clanName: string }) => {
	if (logo) {
		return (
			<img
				src={createImgproxyUrl(logo, { width: 40, height: 40, resizeType: 'fill-down' }) || logo}
				alt=""
				className="w-5 h-5 rounded-full object-cover shrink-0"
			/>
		);
	}
	return (
		<span className="w-5 h-5 rounded-full bg-item-theme text-theme-primary text-[10px] font-semibold flex items-center justify-center shrink-0 select-none">
			{(clanName || '').trim().charAt(0).toUpperCase()}
		</span>
	);
};

type ProfileClanBadgeToggleProps = {
	entry: EligibleClanBadgeEntry;
	selected: boolean;
	disabled: boolean;
	onToggle: (badgeRef: string, selected: boolean) => void;
};

const ProfileClanBadgeToggle = memo(({ entry, selected, disabled, onToggle }: ProfileClanBadgeToggleProps) => {
	const handleClick = useCallback(() => {
		onToggle(entry.ref, !selected);
	}, [entry.ref, onToggle, selected]);

	const stateClasses = selected
		? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-theme-setting-nav'
		: 'border border-theme-primary bg-theme-setting-nav';
	const interactionClasses = disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer bg-item-theme-hover';

	return (
		<button
			type="button"
			id={`profile-clan-badge-${entry.ref}`}
			data-testid={`profile-clan-badge-${entry.ref}`}
			aria-pressed={selected}
			aria-label={`${entry.badge.name} - ${entry.clanName}`}
			disabled={disabled}
			onClick={disabled ? undefined : handleClick}
			className={`min-h-[28px] px-2 py-1 rounded-md inline-flex items-center gap-1.5 transition-colors ${stateClasses} ${interactionClasses}`}
		>
			<ClanBadgeChip badge={entry.badge} />
			{selected && (
				<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="w-3.5 h-3.5 shrink-0 text-[var(--bg-button-primary,#5865f2)]">
					<path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
				</svg>
			)}
		</button>
	);
});

type ProfileClanBadgesRowProps = {
	group: EligibleClanGroup;
	selectedRefs: readonly string[];
	isSaving: boolean;
	isMaxed: boolean;
	onToggle: (badgeRef: string, selected: boolean) => void;
};

const ProfileClanBadgesRow = memo(({ group, selectedRefs, isSaving, isMaxed, onToggle }: ProfileClanBadgesRowProps) => (
	<div
		data-testid={`profile-clan-badges-row-${group.clanId}`}
		className="flex flex-col gap-2.5 rounded-lg border-theme-primary bg-item-theme px-3 py-2.5"
	>
		<div className="flex items-center gap-2 min-w-0">
			<ClanOptionAvatar logo={group.logo} clanName={group.clanName} />
			<span className="text-sm font-medium text-theme-primary-active truncate">{group.clanName}</span>
		</div>
		<div className="flex flex-wrap items-center gap-2">
			{group.badges.map((entry) => {
				const selected = selectedRefs.includes(entry.ref);
				const disabled = isSaving || (!selected && isMaxed);
				return <ProfileClanBadgeToggle key={entry.ref} entry={entry} selected={selected} disabled={disabled} onToggle={onToggle} />;
			})}
		</div>
	</div>
));

const OWN_BADGES_RETRY_MS = 11_000;

const useFollowSavedValue = <T,>(saved: T, setDraft: Dispatch<SetStateAction<T>>) => {
	const savedKey = String(saved);
	const previousRef = useRef(savedKey);
	useEffect(() => {
		const previousKey = previousRef.current;
		previousRef.current = savedKey;
		setDraft((draft) => (String(draft) === previousKey ? saved : draft));
	}, [savedKey]);
};

const SettingRightUser = ({
	onClanProfileClick,
	name,
	avatar,
	currentDisplayName,
	aboutMe,
	isDM,
	dob,
	logo
}: {
	onClanProfileClick?: () => void;
	name: string;
	avatar: string;
	currentDisplayName: string;
	aboutMe: string;
	isDM: boolean;
	dob: number;
	logo: string;
}) => {
	const { t } = useTranslation('profileSetting');
	const { t: tAccount } = useTranslation('accountSetting');
	const { t: tInvitation } = useTranslation('invitation');
	const [editAboutUser, setEditAboutUser] = useState(aboutMe);
	const { sessionRef, clientRef } = useMezon();
	const { userProfile } = useAuth();
	const currentUserId = userProfile?.user?.id || '';
	const store = useStore<RootState>();
	const cover = useProfileCoverDraft(userProfile?.banner ?? userProfile?.user?.banner ?? '');
	const coverInputRef = useRef<HTMLInputElement>(null);
	const [isSaving, setIsSaving] = useState(false);
	const savingRef = useRef(false);
	const [urlImage, setUrlImage] = useState(avatar);
	const { updateUser } = useAccount();
	const [flags, setFlags] = useState(true);
	const [flagsRemoveAvartar, setFlagsRemoveAvartar] = useState(false);
	const [openModal, setOpenModal] = useState(false);
	const [openModalType, setOpenModalType] = useState(false);
	const logoCustom = useSelector(selectLogoCustom);
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId) || '';
	const sizeWarning = useRef<ELimitSize | null>(null);

	const [valueDisplayName, setValueDisplayName] = useState<string>(currentDisplayName || '');

	const handleUpdateUser = async () => {
		if (savingRef.current || cover.isPreparing || isLoading) return;
		savingRef.current = true;
		setIsSaving(true);
		try {
			const coverChange = await cover.uploadForSave();
			if (!coverChange || selectCurrentUserId(store.getState()) !== currentUserId) return;
			const result = await updateUser(
				name,
				urlImage,
				valueDisplayName.trim(),
				editAboutUser,
				dob,
				userProfile?.logo || '',
				undefined,
				coverChange.banner
			);
			if (result !== true) {
				// The global error listener handles saves without a banner change.
				if (coverChange.banner !== undefined) toast.error(t('updateProfileError'));
				return;
			}
			handleSaveClose();
			if (currentClanId && userProfile?.user?.id) {
				await dispatch(
					usersClanActions.updateUserDisplayName({
						clanId: currentClanId,
						userId: userProfile.user.id,
						displayName: valueDisplayName.trim(),
						avatarUrl: urlImage
					})
				);
			}
			if (userProfile?.user?.id) {
				dispatch(
					userChannelsActions.updateUserInfo({
						userId: userProfile.user.id,
						displayName: valueDisplayName.trim(),
						avatarUrl: urlImage
					})
				);
				dispatch(
					directActions.updateCurrentUserInDMs({
						userId: userProfile.user.id,
						displayName: valueDisplayName.trim(),
						avatarUrl: urlImage
					})
				);
			}
		} catch {
			toast.error(t('updateProfileError'));
		} finally {
			savingRef.current = false;
			setIsSaving(false);
		}
	};

	const [isLoading, setIsLoading] = useState<boolean>(false);
	const [imageObject, setImageObject] = useState<ImageSourceObject | null>(null);
	const [imageCropped, setImageCropped] = useState<File | null>(null);
	const [openModalEditor, closeModalEditor] = useModal(
		() =>
			imageObject ? (
				<ImageEditor setImageCropped={setImageCropped} setImageObject={setImageObject} onClose={closeModalEditor} imageSource={imageObject} />
			) : null,
		[imageObject]
	);

	useEffect(() => {
		if (!imageCropped) return;

		processImage(
			imageCropped,
			dispatch,
			clientRef,
			sessionRef,
			currentClanId || '0',
			userProfile,
			setUrlImage as any,
			setImageObject as any,
			setImageCropped as any,
			setIsLoading,
			setOpenModal
		);
	}, [imageCropped]);

	const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;
		e.target.value = '';
		if (!fileTypeImage.includes(file.type)) {
			setOpenModalType(true);
			return;
		}
		if (file.size > MAX_FILE_SIZE_10MB) {
			sizeWarning.current = ELimitSize.MB_10;
			setOpenModal(true);
			return;
		}
		if (file.type === fileTypeImage[2]) {
			if (!clientRef.current || !sessionRef.current) {
				dispatch(toastActions.addToastError({ message: 'Client or session is not initialized' }));
				return;
			}
			setIsLoading(true);
			try {
				const attachment = await handleUploadPublicFile(clientRef.current, sessionRef.current, file.name, file);
				if (!attachment?.url) throw new Error('Missing avatar URL');
				setUrlImage(attachment.url);
				setFlags(true);
			} catch {
				toast.error(t('updateProfileError'));
			} finally {
				setIsLoading(false);
			}
		} else {
			const newImageObject: ImageSourceObject = {
				filename: file.name,
				filetype: file.type,
				size: file.size,
				url: URL.createObjectURL(file)
			};
			setFlags(true);
			setImageObject(newImageObject);
			openModalEditor();
		}
	};

	const handleClose = () => {
		if (savingRef.current) return;
		cover.reset();
		setValueDisplayName(currentDisplayName);
		setEditAboutUser(aboutMe);
		setUrlImage(avatar);
		setFlags(false);
		setFlagsRemoveAvartar(false);
	};
	const handleSaveClose = () => {
		cover.reset();
		setFlags(false);
		setFlagsRemoveAvartar(false);
	};
	const editProfile: Profilesform = {
		displayName: valueDisplayName || '',
		urlImage: urlImage === MEZON_AVATAR_URL ? mezonAppIcon : urlImage || '',
		banner: cover.banner
	};
	const handleDisplayName = (e: React.ChangeEvent<HTMLInputElement>) => {
		if (!e.target.value.startsWith(' ')) {
			setValueDisplayName(e.target.value);
			setFlags(true);
		}
	};

	const handleRemoveButtonClick = () => {
		setFlagsRemoveAvartar(true);
		setFlags(true);
		setUrlImage(MEZON_AVATAR_URL);
	};
	const onchangeAboutUser = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
		setEditAboutUser(e.target.value);
		setFlags(true);
	};
	const appearanceTheme = useSelector(selectTheme);
	const isPro = useSelector(selectAccountProPlan);
	const savedFrameRaw = useAppSelector((state) => selectUserDecorationFrame(state, currentUserId));
	const savedShowProBadgeRaw = useAppSelector((state) => selectUserDecorationShowProBadge(state, currentUserId));
	const savedMessageBadgeRefRaw = useAppSelector((state) => selectUserDecorationMessageClanBadge(state, currentUserId));
	const savedProfileBadgeRefsRaw = useAppSelector((state) => selectUserDecorationProfileClanBadges(state, currentUserId));
	const areOwnClanBadgesLoaded = useAppSelector((state) => selectUserDecorationClanBadgesLoaded(state, currentUserId));
	const allClans = useSelector(selectAllClans);
	const clanBadgesByClan = useAppSelector(selectClanBadgesByClan);
	const savedFrame = savedFrameRaw ?? USER_FRAME_AUTO;
	const savedShowProBadge = savedShowProBadgeRaw ?? false;
	const isOwnDecorationLoaded = savedFrameRaw !== undefined && savedShowProBadgeRaw !== undefined;
	const [draftFrame, setDraftFrame] = useState<number>(savedFrame);
	const [draftShowProBadge, setDraftShowProBadge] = useState<boolean>(savedShowProBadge);
	const [isSavingFrame, setIsSavingFrame] = useState<boolean>(false);

	const joinedProClans = useMemo(() => {
		return (allClans ?? []).filter((clan) => {
			const clanId = clan?.clan_id || clan?.id;
			return Boolean(clan?.pro_plan && clanId && clanId !== '0');
		});
	}, [allClans]);

	const joinedProClanIds = useMemo(() => joinedProClans.map((clan) => (clan.clan_id || clan.id) as string), [joinedProClans]);

	useClanBadgesInView(joinedProClanIds);

	const eligibleClanGroups = useMemo<EligibleClanGroup[]>(() => {
		const groups: EligibleClanGroup[] = [];
		for (const clan of joinedProClans) {
			const clanId = clan.clan_id || clan.id;
			if (!clanId || clanId === '0') {
				continue;
			}
			const badges = clanBadgesByClan[clanId];
			if (!Array.isArray(badges) || badges.length === 0) {
				continue;
			}
			const clanName = clan.clan_name || clanId;
			const groupBadges: EligibleClanBadgeEntry[] = [];
			for (const badge of badges) {
				const ref = formatClanBadgeRef({ clanId, badgeId: badge.id });
				if (ref && badge.name) {
					groupBadges.push({
						ref,
						clanId,
						clanName,
						logo: clan.logo,
						badge
					});
				}
			}
			if (groupBadges.length > 0) {
				groups.push({
					clanId,
					clanName,
					logo: clan.logo,
					badges: groupBadges
				});
			}
		}
		return groups;
	}, [joinedProClans, clanBadgesByClan]);

	const eligibleBadgeEntries = useMemo(() => eligibleClanGroups.flatMap((group) => group.badges), [eligibleClanGroups]);

	const eligibleBadgeMap = useMemo(() => {
		const map = new Map<string, EligibleClanBadgeEntry>();
		for (const entry of eligibleBadgeEntries) {
			map.set(entry.ref, entry);
		}
		return map;
	}, [eligibleBadgeEntries]);

	const isWearableRef = useCallback(
		(ref: string) => {
			const clanId = parseClanBadgeRef(ref)?.clanId ?? '';
			return eligibleBadgeMap.has(ref) || (joinedProClanIds.includes(clanId) && clanBadgesByClan[clanId] === undefined);
		},
		[eligibleBadgeMap, joinedProClanIds, clanBadgesByClan]
	);

	const savedMessageBadgeRef = savedMessageBadgeRefRaw && isWearableRef(savedMessageBadgeRefRaw) ? savedMessageBadgeRefRaw : '';
	const savedProfileBadgeRefs = useMemo(() => savedProfileBadgeRefsRaw.filter(isWearableRef), [savedProfileBadgeRefsRaw, isWearableRef]);

	const [draftMessageBadgeRef, setDraftMessageBadgeRef] = useState<string>(savedMessageBadgeRef);
	const [draftProfileBadgeRefs, setDraftProfileBadgeRefs] = useState<string[]>(savedProfileBadgeRefs);

	useEffect(() => {
		if (!currentUserId || areOwnClanBadgesLoaded) {
			return;
		}
		const readOwnBadges = () => {
			dispatch(decorationsActions.markUnconfirmedUserStale(currentUserId));
			dispatch(decorationsActions.fetchUserDecorations([currentUserId]));
		};
		readOwnBadges();
		const retry = setInterval(readOwnBadges, OWN_BADGES_RETRY_MS);
		return () => clearInterval(retry);
	}, [dispatch, currentUserId, areOwnClanBadgesLoaded]);

	useFollowSavedValue(savedFrame, setDraftFrame);
	useFollowSavedValue(savedShowProBadge, setDraftShowProBadge);
	useFollowSavedValue(savedMessageBadgeRef, setDraftMessageBadgeRef);
	useFollowSavedValue(savedProfileBadgeRefs, setDraftProfileBadgeRefs);

	const effectiveDraftMessageBadgeRef = isWearableRef(draftMessageBadgeRef) ? draftMessageBadgeRef : '';
	const effectiveDraftProfileBadgeRefs = useMemo(() => draftProfileBadgeRefs.filter(isWearableRef), [draftProfileBadgeRefs, isWearableRef]);

	const hasFrameChanges = draftFrame !== savedFrame;
	const hasProBadgeChanges = isPro && isOwnDecorationLoaded && draftShowProBadge !== savedShowProBadge;
	const hasFrameOrProBadgeChanges = hasFrameChanges || hasProBadgeChanges;
	const hasClanBadgeChanges =
		areOwnClanBadgesLoaded &&
		(effectiveDraftMessageBadgeRef !== savedMessageBadgeRef ||
			effectiveDraftProfileBadgeRefs.length !== savedProfileBadgeRefs.length ||
			effectiveDraftProfileBadgeRefs.some((ref, idx) => ref !== savedProfileBadgeRefs[idx]));
	const hasDecorationChanges = hasFrameOrProBadgeChanges || hasClanBadgeChanges;
	const isSavingChanges = isSaving || isSavingFrame;
	const isProBadgeToggleDisabled = !isPro || !isOwnDecorationLoaded || isSavingFrame;
	const isProBadgeChecked = isPro && draftShowProBadge;
	const isProfileBadgesMaxed = effectiveDraftProfileBadgeRefs.length >= MAX_PROFILE_CLAN_BADGES;
	const previewMessageClanBadge = useMemo(
		() => (effectiveDraftMessageBadgeRef ? (eligibleBadgeMap.get(effectiveDraftMessageBadgeRef)?.badge ?? null) : null),
		[effectiveDraftMessageBadgeRef, eligibleBadgeMap]
	);
	const previewProfileClanBadges = useMemo(
		() => effectiveDraftProfileBadgeRefs.map((ref) => eligibleBadgeMap.get(ref)?.badge).filter((badge): badge is ClanBadge => Boolean(badge)),
		[effectiveDraftProfileBadgeRefs, eligibleBadgeMap]
	);
	const messageBadgeOptions = useMemo<MessageBadgeOption[]>(
		() => [
			{ value: '', label: t('clanBadges.none') },
			...eligibleBadgeEntries.map((entry) => ({
				value: entry.ref,
				label: `${entry.badge.name} ${entry.clanName}`,
				entry
			}))
		],
		[eligibleBadgeEntries, t]
	);
	const selectedMessageBadgeOption = useMemo(
		() => messageBadgeOptions.find((option) => option.value === effectiveDraftMessageBadgeRef) ?? messageBadgeOptions[0],
		[messageBadgeOptions, effectiveDraftMessageBadgeRef]
	);
	const formatMessageBadgeOptionLabel = useCallback((option: MessageBadgeOption) => {
		if (!option.entry) {
			return <span className="text-sm text-theme-primary">{option.label}</span>;
		}
		return (
			<div className="flex items-center gap-2 min-w-0">
				<ClanOptionAvatar logo={option.entry.logo} clanName={option.entry.clanName} />
				<ClanBadgeChip badge={option.entry.badge} />
				<span className="text-sm text-theme-primary-active truncate">{option.entry.clanName}</span>
			</div>
		);
	}, []);
	const filterMessageBadgeOption = useCallback((option: { label: string; value: string; data: MessageBadgeOption }, rawInput: string) => {
		const query = rawInput.normalize('NFC').trim().toLowerCase();
		if (!query) {
			return true;
		}
		const entry = option.data.entry;
		if (!entry) {
			return option.label.normalize('NFC').toLowerCase().includes(query);
		}
		return entry.badge.name.normalize('NFC').toLowerCase().includes(query) || entry.clanName.normalize('NFC').toLowerCase().includes(query);
	}, []);
	const hasProfileChanges =
		cover.hasChanges ||
		cover.isPreparing ||
		(flags && (urlImage !== avatar || valueDisplayName !== currentDisplayName || flagsRemoveAvartar || editAboutUser !== aboutMe));
	const canSelectFallback = isPro || savedFrame > 0;
	const isAutomaticSelected = showsAutomaticFrame(draftFrame);
	const autoFrameId = useMemo(() => (currentUserId ? defaultAvatarFrameForUser(currentUserId) : undefined), [currentUserId]);
	const sectionPreviewFrameId = useMemo(() => userFrameId(isPro, draftFrame, currentUserId), [isPro, draftFrame, currentUserId]);
	const frameGroups = useMemo(
		() =>
			USER_FRAME_GROUPS.map((group) => ({
				key: group.key,
				title: t(USER_FRAME_GROUP_TITLE_KEYS[group.key]),
				frames: group.frames
			})),
		[t]
	);
	const previewUsername = userProfile?.user?.username || valueDisplayName || name;
	const previewAvatar = editProfile.urlImage || avatar || '';

	const handleSelectFrame = useCallback((frame: number) => {
		setDraftFrame(frame);
	}, []);

	const handleToggleProBadge = useCallback(
		(e: ChangeEvent<HTMLInputElement>) => {
			if (isProBadgeToggleDisabled) {
				return;
			}
			setDraftShowProBadge(e.target.checked);
		},
		[isProBadgeToggleDisabled]
	);

	const handleSelectMessageClanBadge = useCallback((option: MessageBadgeOption | null) => {
		setDraftMessageBadgeRef(option?.value ?? '');
	}, []);

	const handleToggleProfileClanBadge = useCallback(
		(badgeRef: string, selected: boolean) => {
			setDraftProfileBadgeRefs((prev) => {
				const others = prev.filter((ref) => ref !== badgeRef && isWearableRef(ref));
				if (!selected) {
					return others;
				}
				return others.length >= MAX_PROFILE_CLAN_BADGES ? prev : [...others, badgeRef];
			});
		},
		[isWearableRef]
	);

	const handleResetDecoration = useCallback(() => {
		setDraftFrame(savedFrame);
		setDraftShowProBadge(savedShowProBadge);
		setDraftMessageBadgeRef(savedMessageBadgeRef);
		setDraftProfileBadgeRefs(savedProfileBadgeRefs);
	}, [savedFrame, savedShowProBadge, savedMessageBadgeRef, savedProfileBadgeRefs]);

	const handleSaveDecoration = useCallback(async () => {
		if (isSavingFrame || !hasDecorationChanges) {
			return;
		}
		const proBadgeOnly = hasProBadgeChanges && !hasFrameChanges;
		const payload = hasProBadgeChanges ? { frame: draftFrame, showProBadge: draftShowProBadge } : draftFrame;
		setIsSavingFrame(true);
		try {
			if (hasClanBadgeChanges) {
				try {
					await dispatch(
						decorationsActions.updateMyClanBadges({
							messageClanBadge: effectiveDraftMessageBadgeRef,
							profileClanBadges: effectiveDraftProfileBadgeRefs
						})
					).unwrap();
				} catch (error) {
					const reason = classifyMyClanBadgesSaveError(error);
					const messageKey =
						reason === 'rateLimited'
							? 'clanBadges.rateLimited'
							: reason === 'notEligible'
								? 'clanBadges.notEligible'
								: 'clanBadges.saveFailed';
					dispatch(toastActions.addToast({ message: t(messageKey), type: 'error' }));
					return;
				}
			}

			if (hasFrameOrProBadgeChanges) {
				try {
					await dispatch(decorationsActions.updateUserDecoration(payload)).unwrap();
				} catch (error) {
					if (hasClanBadgeChanges) {
						dispatch(toastActions.addToast({ message: t('clanBadges.partialSaveFailed'), type: 'error' }));
						return;
					}
					const reason = classifyDecorationSaveError(error);
					const prefix = proBadgeOnly || (hasProBadgeChanges && reason === 'unsupported') ? 'proBadge' : 'proAvatarFrame';
					const messageKey =
						reason === 'notPro'
							? `${prefix}.notPro`
							: reason === 'rateLimited'
								? `${prefix}.rateLimited`
								: reason === 'unsupported'
									? `${prefix}.unsupported`
									: `${prefix}.saveFailed`;
					dispatch(toastActions.addToast({ message: t(messageKey), type: 'error' }));
					return;
				}
			}

			const successKey = hasFrameOrProBadgeChanges ? (proBadgeOnly ? 'proBadge.saved' : 'proAvatarFrame.saved') : 'clanBadges.saved';
			dispatch(toastActions.addToast({ message: t(successKey), type: 'success' }));
		} finally {
			setIsSavingFrame(false);
		}
	}, [
		isSavingFrame,
		hasDecorationChanges,
		hasClanBadgeChanges,
		hasFrameOrProBadgeChanges,
		hasProBadgeChanges,
		hasFrameChanges,
		dispatch,
		draftFrame,
		draftShowProBadge,
		effectiveDraftMessageBadgeRef,
		effectiveDraftProfileBadgeRefs,
		t
	]);

	const handleChangeLogo = (e: ChangeEvent<HTMLInputElement>) => {
		if (!e.target.files || e.target.files.length === 0) {
			return;
		}
		const allowedTypes = fileTypeImage;
		if (!allowedTypes.includes(e.target.files[0].type)) {
			setOpenModalType(true);
			return;
		}

		if (e.target.files[0].size > MAX_FILE_SIZE_1MB) {
			sizeWarning.current = ELimitSize.MB;
			e.target.value = '';
			setOpenModal(true);
			return;
		}
		const session = sessionRef.current;
		const client = clientRef.current;

		if (!client || !session) {
			throw new Error('Client or file is not initialized');
		}

		handleUploadPublicFile(client, session, e.target.files[0].name || '', e.target.files[0]).then((attachment) => {
			dispatch(
				clansActions.updateUser({
					avatar_url: urlImage,
					display_name: valueDisplayName,
					about_me: editAboutUser,
					dob,
					logo: attachment.url
				})
			);
		});
	};
	const [coords, setCoords] = useState<Coords>({
		mouseX: 0,
		mouseY: 0,
		distanceToBottom: 0
	});

	const [openRightClickModal, closeRightClickModal] = useModal(() => {
		return <PanelClan coords={coords} setShowClanListMenuContext={closeRightClickModal} userProfile={userProfile || undefined} />;
	}, [coords]);
	const handleMouseClick = async (event: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
		const mouseX = event.clientX;
		const mouseY = event.clientY;
		const windowHeight = window.innerHeight;
		const distanceToBottom = windowHeight - event.clientY;
		setCoords({ mouseX, mouseY, distanceToBottom });
		openRightClickModal();
	};
	const [openModalDeleteAcc, setOpenModalDeleteAcc] = useState<boolean>(false);
	const [isDeleting, setIsDeleting] = useState(false);
	const handleOpenModalDeleteAcc = () => {
		setOpenModalDeleteAcc(true);
	};
	const handleDeleteAccount = async () => {
		setIsDeleting(true);
		await dispatch(accountActions.deleteAccount());
	};
	const handleCloseModal = () => {
		setOpenModalDeleteAcc(false);
	};

	const qrCodeProfile = useMemo(() => {
		const qrData = {
			id: userProfile?.user?.id || '',
			name: userProfile?.user?.display_name || userProfile?.user?.username || '',
			avatar: userProfile?.user?.avatar_url || ''
		};
		const endcodeData = btoa(encodeURIComponent(JSON.stringify(qrData)));
		const qrDataLink = `https://mezon.ai/chat/${userProfile?.user?.username}?data=${endcodeData}`;

		return qrDataLink;
	}, [userProfile]);

	const containerRef = useRef<HTMLDivElement | null>(null);

	const handleCopyQR = async () => {
		if (!containerRef.current) return;
		const svg = containerRef.current.querySelector('svg');
		if (!svg) return;

		const serializer = new XMLSerializer();
		const svgString = serializer.serializeToString(svg);

		const img = new Image();
		const svgBase64 = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`;
		img.src = svgBase64;

		img.onload = async () => {
			const border = 40;
			const canvas = document.createElement('canvas');
			canvas.width = img.width + border * 2;
			canvas.height = img.height + border * 2;

			const ctx = canvas.getContext('2d');
			if (!ctx) return;

			ctx.fillStyle = 'white';
			ctx.fillRect(0, 0, canvas.width, canvas.height);

			ctx.drawImage(img, border, border);

			canvas.toBlob(async (blob) => {
				if (!blob) return;
				try {
					await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
					const successMessage = tInvitation('messages.qrCopiedSuccess');
					toast.success(successMessage);
				} catch (err) {
					console.error(tInvitation('errors.copyFailed'), err);
				}
			});
		};
	};
	return (
		<>
			<div className="flex-1 flex flex-col min-w-0 z-0">
				<div className="flex gap-8 sbm:flex-row flex-col">
					<fieldset disabled={isSaving} className="flex-1 min-w-0">
						<div className="mb-8">
							<p className="font-semibold tracking-wide text-sm">{t('coverPhoto.label')}</p>
							<div className="grid grid-cols-2 mt-[10px] gap-x-5">
								<button
									type="button"
									className="font-medium bg-[var(--button-theme-primary)] hover:bg-[var(--bg-button-primary-hover)] text-white rounded-lg p-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
									onClick={() => coverInputRef.current?.click()}
									disabled={isSaving || cover.isPreparing}
									data-e2e={generateE2eId('user_setting.profile.user_profile.button.change_cover')}
								>
									{t('coverPhoto.change')}
								</button>
								<button
									type="button"
									className="bg-[var(--bg-tertiary)] text-theme-primary-hover bg-secondary-button-hover border-theme-primary font-medium rounded-lg p-2 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
									onClick={cover.remove}
									disabled={isSaving || cover.isPreparing || !cover.banner}
									data-e2e={generateE2eId('user_setting.profile.user_profile.button.remove_cover')}
								>
									{t('coverPhoto.remove')}
								</button>
							</div>
							<input
								ref={coverInputRef}
								type="file"
								accept="image/jpeg,image/png,image/gif,image/webp"
								className="hidden"
								aria-label={t('coverPhoto.change')}
								disabled={isSaving || cover.isPreparing}
								onChange={(event) => {
									const file = event.target.files?.[0];
									event.target.value = '';
									if (file && !savingRef.current) return cover.selectFile(file);
								}}
								data-e2e={generateE2eId('user_setting.profile.user_profile.upload.cover_photo')}
							/>
						</div>
						<div data-e2e={generateE2eId(`user_setting.profile.user_profile.input.display_name`)}>
							<label htmlFor="inputField" className="font-semibold tracking-wide text-sm">
								{t('displayName')}
							</label>
							<br />
							<InputField
								id="inputField"
								onChange={handleDisplayName}
								type="text"
								className="rounded-lg color-text-secondary bg-input-theme w-full px-4 py-2 mt-2 focus:outline-none font-normal text-sm tracking-wide border-theme-primary"
								placeholder={valueDisplayName || name}
								value={valueDisplayName}
								maxLength={32}
							/>
						</div>

						<div className="mt-8">
							<p className="font-semibold tracking-wide text-sm">{t('avatar')}</p>
							<div className="flex mt-[10px] gap-x-5">
								<label>
									<div className="font-medium btn-primary btn-primary-hover rounded-lg p-[8px] pr-[10px] pl-[10px] cursor-pointer text-[14px]">
										{t('changeAvatar')}
									</div>
									<input type="file" onChange={(e) => handleFile(e)} className="w-full text-sm  hidden" />
								</label>
								<button
									className="bg-theme-input text-theme-primary-hover bg-secondary-button-hover border-theme-primary  font-medium rounded-lg p-[8px] pr-[10px] pl-[10px] text-nowrap text-[14px]"
									onClick={handleRemoveButtonClick}
								>
									{t('removeAvatar')}
								</button>
							</div>
							<div className="mt-[30px] w-full">
								<textarea
									className={`rounded-lg bg-input-secondary p-[10px] border-theme-primary w-full outline-none min-h-[50px] max-h-[250px] thread-scroll ${appearanceTheme === 'light' ? 'customScrollLightMode' : ''}`}
									onChange={(e) => {
										onchangeAboutUser(e);
									}}
									value={editAboutUser}
									rows={4}
									maxLength={128}
									data-e2e={generateE2eId('user_setting.profile.user_profile.input.about_me')}
								></textarea>
								<div className="w-full flex justify-end">
									<span
										className={`text-${editAboutUser.length > 128 ? '[#EF1515]' : '[#797878]'}`}
										data-e2e={generateE2eId('user_setting.profile.user_profile.text.about_me_length')}
									>
										{editAboutUser.length}/{128}
									</span>
								</div>
							</div>
						</div>

						<div
							className="mt-8 flex items-center  bg-theme-input border-theme-primary p-4 rounded-lg justify-between"
							onContextMenu={handleMouseClick}
						>
							<p className="font-semibold tracking-wide text-sm">{t('directMessageIcon')}</p>
							<div className="flex gap-x-5  text-theme-primary text-theme-primary-hover bg-secondary-button-hover bg-button-secondary rounded-lg border-theme-primary group/mzi">
								<label
									htmlFor="logo"
									className=" relative  font-medium flex items-center w-11 aspect-square justify-center  rounded-lg cursor-pointer text-[14px]"
								>
									{logoCustom ? (
										<img
											src={createImgproxyUrl(logoCustom, { width: 100, height: 100, resizeType: 'fill-down' })}
											className="w-11 aspect-square object-cover rounded"
										/>
									) : (
										<MezonIcon
											icon={MzIcons32.mzPlusCircle}
											className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]"
										/>
									)}

									<input
										accept="image/*"
										type="file"
										name="logo"
										id="logo"
										onChange={handleChangeLogo}
										className="w-full absolute top-0 left-0 h-full text-sm hidden"
										data-e2e={generateE2eId('user_setting.profile.user_profile.upload.direct_message_icon_input')}
									/>
								</label>
							</div>
						</div>
					</fieldset>
					<div className="flex-1 min-w-0 flex flex-col gap-2 relative">
						<p className="font-semibold tracking-wide text-sm">{t('preview')}</p>
						<PreviewSetting
							isLoading={isLoading}
							profiles={editProfile}
							draftFrame={draftFrame}
							draftShowProBadge={draftShowProBadge}
							draftMessageClanBadge={previewMessageClanBadge}
							draftProfileClanBadges={previewProfileClanBadges}
						/>
					</div>
				</div>
				<div className="mt-8 rounded-lg border-theme-primary bg-theme-input p-4">
					<div className="flex items-center justify-between gap-4">
						<div className="flex min-w-0 flex-col gap-1">
							<h3 id="show-pro-badge-label" className="text-base font-semibold text-theme-primary-active">
								{t('proBadge.title')}
							</h3>
							<p id="show-pro-badge-description" className="text-sm text-theme-primary">
								{t('proBadge.description')}
							</p>
						</div>
						<label
							className={`relative inline-flex shrink-0 rounded-full border-2 border-transparent p-px ${isProBadgeToggleDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
							data-e2e={generateE2eId('user_setting.profile.user_profile.switch.show_pro_badge')}
						>
							<input
								type="checkbox"
								role="switch"
								checked={isProBadgeChecked}
								disabled={isProBadgeToggleDisabled}
								onChange={handleToggleProBadge}
								aria-labelledby="show-pro-badge-label"
								aria-describedby="show-pro-badge-description"
								className="peer sr-only"
							/>
							<span
								className={`flex h-5 w-8 items-center rounded-full border px-0.5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-500 ${isProBadgeChecked ? 'justify-end border-[#5865f2] bg-[#5865f2] hover:bg-[#4752c4]' : 'justify-start border-color-primary bg-theme-input bg-item-hover'}`}
							>
								<span className={`h-3 w-3 rounded-full bg-[var(--text-secondary)] ${isProBadgeChecked ? '' : 'opacity-50'}`} />
							</span>
						</label>
					</div>
					{!isPro && (
						<div className="mt-3 rounded-lg border-theme-primary bg-item-theme px-4 py-3 text-sm text-theme-primary">
							{t('proBadge.notPro')}
						</div>
					)}
				</div>
				<div className="mt-8 rounded-lg border-theme-primary bg-theme-input p-4">
					<h3 className="text-base font-semibold text-theme-primary-active mb-1">{t('clanBadges.title')}</h3>
					<p className="text-sm text-theme-primary mb-4">{t('clanBadges.description')}</p>
					{eligibleClanGroups.length === 0 ? (
						<p className="rounded-lg border-theme-primary bg-item-theme px-4 py-3 text-sm text-theme-primary">
							{t('clanBadges.noEligibleClans')}
						</p>
					) : (
						<div className="flex flex-col gap-6">
							<div>
								<label id="clan-message-badge-label" className="block text-sm font-semibold text-theme-primary-active mb-1">
									{t('clanBadges.messageBadgeTitle')}
								</label>
								<p className="text-xs text-theme-primary mb-2">{t('clanBadges.messageBadgeDescription')}</p>
								<Select<MessageBadgeOption, false>
									inputId="clan-message-badge-select"
									aria-labelledby="clan-message-badge-label"
									isSearchable={true}
									isClearable={false}
									isDisabled={isSavingFrame || !areOwnClanBadgesLoaded}
									options={messageBadgeOptions}
									value={selectedMessageBadgeOption}
									onChange={handleSelectMessageClanBadge}
									formatOptionLabel={formatMessageBadgeOptionLabel}
									filterOption={filterMessageBadgeOption}
									placeholder={t('clanBadges.searchPlaceholder')}
									styles={MESSAGE_BADGE_SELECT_STYLES}
									className="text-theme-primary-active bg-input-secondary rounded-lg"
									classNamePrefix="select"
								/>
							</div>
							<div>
								<p className="text-sm font-semibold text-theme-primary-active mb-1">{t('clanBadges.profileBadgesTitle')}</p>
								<p className="text-xs text-theme-primary mb-3">{t('clanBadges.profileBadgesDescription')}</p>
								<div className="flex flex-col gap-2">
									{eligibleClanGroups.map((group) => (
										<ProfileClanBadgesRow
											key={group.clanId}
											group={group}
											selectedRefs={effectiveDraftProfileBadgeRefs}
											isSaving={isSavingFrame || !areOwnClanBadgesLoaded}
											isMaxed={isProfileBadgesMaxed}
											onToggle={handleToggleProfileClanBadge}
										/>
									))}
								</div>
								{isProfileBadgesMaxed && <p className="mt-2 text-xs text-theme-primary">{t('clanBadges.maxReached')}</p>}
							</div>
						</div>
					)}
				</div>
				<div className="mt-8 rounded-lg border-theme-primary bg-theme-input p-4">
					<h3 className="text-base font-semibold text-theme-primary-active mb-1">{t('proAvatarFrame.title')}</h3>
					<p className="text-sm text-theme-primary mb-4">{t('proAvatarFrame.description')}</p>

					{!isPro && (
						<div className="mb-4 rounded-lg border-theme-primary bg-item-theme px-4 py-3 text-sm text-theme-primary">
							{t('proAvatarFrame.notPro')}
						</div>
					)}

					<div className="p-6 mb-4 rounded-lg bg-item-theme border-theme-primary flex items-center justify-center">
						<ProAvatarFrame isPro={Boolean(sectionPreviewFrameId)} userId="" frameId={sectionPreviewFrameId} animated>
							<UserFrameAvatar size="lg" avatar={previewAvatar} username={previewUsername} />
						</ProAvatarFrame>
					</div>

					<div className="grid grid-cols-2 max-w-[332px] gap-3">
						<UserFrameTile
							frameValue={USER_FRAME_HIDDEN}
							label={t('proAvatarFrame.noFrame')}
							selected={draftFrame === USER_FRAME_HIDDEN}
							disabled={!canSelectFallback}
							avatar={previewAvatar}
							username={previewUsername}
							onSelect={handleSelectFrame}
						/>
						<UserFrameTile
							frameId={autoFrameId}
							frameValue={USER_FRAME_AUTO}
							label={t('proAvatarFrame.automatic')}
							selected={isAutomaticSelected}
							disabled={!canSelectFallback}
							avatar={previewAvatar}
							username={previewUsername}
							onSelect={handleSelectFrame}
						/>
					</div>

					{frameGroups.map((group) => (
						<UserFrameGroupSection
							key={group.key}
							title={group.title}
							frames={group.frames}
							selectedFrame={draftFrame}
							disabled={!isPro}
							avatar={previewAvatar}
							username={previewUsername}
							onSelect={handleSelectFrame}
						/>
					))}
				</div>
				<div className="mt-8">
					<div className="flex mt-[10px] gap-x-5">
						<button
							className="bg-danger-readable bg-danger-readable-hover text-white font-medium rounded-lg p-[8px] pr-[10px] pl-[10px] text-nowrap text-[14px]"
							onClick={handleOpenModalDeleteAcc}
							disabled={isSaving}
						>
							{tAccount('deleteAccount')}
						</button>
					</div>
				</div>
			</div>
			{hasProfileChanges || hasDecorationChanges ? (
				<div className="flex flex-col sm:flex-row gap-2 border-theme-primary shadow-sm bg-modal-theme absolute max-w-[815px] w-[calc(100%-1rem)] sm:w-full left-2 sm:left-1/2 sm:translate-x-[-50%] bottom-4 min-w-0 sm:min-w-96 h-fit p-3 rounded-lg transform z-10">
					<div className="flex-1 flex items-center min-w-0">
						<p className="text-theme-message text-sm sm:text-base">{t('unsavedChangesWarning')}</p>
					</div>
					<div className="flex flex-row justify-end gap-3 shrink-0">
						<button
							className="rounded-[4px] px-2 hover:underline text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
							disabled={isSavingChanges}
							onClick={() => {
								if (hasProfileChanges) handleClose();
								if (hasDecorationChanges) handleResetDecoration();
							}}
							data-e2e={generateE2eId(`user_setting.profile.user_profile.button.reset`)}
						>
							{t('reset')}
						</button>

						<button
							className="btn-primary btn-primary-hover rounded-lg px-2 text-nowrap py-1 text-sm sm:text-base disabled:opacity-50 disabled:cursor-not-allowed"
							disabled={isSavingChanges || cover.isPreparing || isLoading}
							onClick={() => {
								if (hasProfileChanges) handleUpdateUser();
								if (hasDecorationChanges) handleSaveDecoration();
							}}
							data-e2e={generateE2eId(`user_setting.profile.user_profile.button.save_changes`)}
						>
							{t(isSavingChanges ? 'coverPhoto.saving' : 'saveChanges')}
						</button>
					</div>
				</div>
			) : null}
			{openModalDeleteAcc && <DeleteAccountModal handleLogOut={handleDeleteAccount} onClose={handleCloseModal} isDeleting={isDeleting} />}

			<ModalOverData size={sizeWarning.current || ELimitSize.MB} open={openModal} onClose={() => setOpenModal(false)} />
			<ModalErrorTypeUpload open={openModalType} onClose={() => setOpenModalType(false)} />
		</>
	);
};
export default SettingRightUser;
