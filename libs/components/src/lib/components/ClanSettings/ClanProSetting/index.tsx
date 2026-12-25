import type { ClanBadge } from '@mezon/store';
import {
	clanBadgesActions,
	clansActions,
	classifyClanBadgeSaveError,
	selectAllAccount,
	selectClanBadges,
	selectCurrentClan,
	toastActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Image } from '@mezon/ui';
import type { AvatarFrameId, ClanBadgeIconKey } from '@mezon/utils';
import {
	CLAN_BADGE_COLORS,
	CLAN_BADGE_COLOR_NEUTRAL,
	CLAN_BADGE_ICONS,
	CLAN_BADGE_ICON_NONE,
	CLAN_BADGE_MAX_PER_CLAN,
	CLAN_BADGE_NAME_MAX,
	CLAN_FRAMES,
	clanBadgeIconStyle,
	clanBadgeNameLength,
	createImgproxyUrl,
	isValidClanBadgeName,
	normalizeClanBadgeName,
	sanitizeClanBadgeNameInput
} from '@mezon/utils';
import type { MezonUpdateClanDescBody } from 'mezon-js';
import type { ChangeEvent, CompositionEvent } from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { ClanBadgeChip, ProAvatarFrame, useClanBadgesInView } from '../../ProfileBadges';
import ModalSaveChanges from '../ClanSettingOverview/ModalSaveChanges';

const EMPTY_BADGE_LIST: ClanBadge[] = [];
const EMPTY_CLAN_IDS: string[] = [];
const COLOR_SWATCHES = [{ id: CLAN_BADGE_COLOR_NEUTRAL, key: 'neutral' as const }, ...CLAN_BADGE_COLORS];
const DEFAULT_SWATCH_ICON_ID = 11;

type BadgeDraft = {
	key: string;
	id: string;
	name: string;
	icon: number;
	color: number;
};

const toBadgeDrafts = (badges: readonly ClanBadge[]): BadgeDraft[] =>
	badges.map((badge) => ({
		key: `saved-${badge.id}`,
		id: badge.id,
		name: badge.name,
		icon: badge.icon,
		color: badge.color
	}));

const areDraftsDifferentFromSaved = (drafts: readonly BadgeDraft[], saved: readonly ClanBadge[]): boolean => {
	if (drafts.length !== saved.length) {
		return true;
	}
	return drafts.some((draft, index) => {
		const item = saved[index];
		return (
			!item ||
			(draft.id !== '0' && draft.id !== item.id) ||
			normalizeClanBadgeName(draft.name) !== item.name ||
			draft.icon !== item.icon ||
			draft.color !== item.color
		);
	});
};

const isBadgeDraftNameValid = (draft: BadgeDraft, saved: readonly ClanBadge[]): boolean => {
	if (isValidClanBadgeName(draft.name)) {
		return true;
	}
	if (draft.id === '0') {
		return false;
	}
	const savedBadge = saved.find((item) => item.id === draft.id);
	return Boolean(savedBadge && normalizeClanBadgeName(draft.name) === normalizeClanBadgeName(savedBadge.name));
};

type ClanIconCircleProps = {
	size: 'md' | 'lg';
	logo?: string;
	initial: string;
};

const ClanIconCircle = ({ size, logo, initial }: ClanIconCircleProps) => {
	const sizeClass = size === 'lg' ? 'w-20 h-20 text-3xl' : 'w-12 h-12 text-lg';

	if (logo) {
		return (
			<Image
				draggable="false"
				src={createImgproxyUrl(logo, { width: 160, height: 160, resizeType: 'fill-down' }) || ''}
				placeholder="clan"
				className={`${sizeClass} rounded-full object-cover`}
			/>
		);
	}

	return (
		<div className={`${sizeClass} rounded-full bg-item-theme text-theme-primary font-semibold flex items-center justify-center select-none`}>
			{initial}
		</div>
	);
};

type FrameTileProps = {
	frameId: AvatarFrameId;
	frameValue: number;
	selected: boolean;
	disabled: boolean;
	logo?: string;
	initial: string;
	onSelect: (frame: number) => void;
};

const FrameTile = ({ frameId, frameValue, selected, disabled, logo, initial, onSelect }: FrameTileProps) => {
	const handleClick = useCallback(() => {
		onSelect(frameValue);
	}, [onSelect, frameValue]);

	const stateClasses = selected ? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme' : 'border-theme-primary';
	const interactionClasses = disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer bg-item-theme-hover';

	return (
		<button
			type="button"
			disabled={disabled}
			aria-pressed={selected}
			onClick={disabled ? undefined : handleClick}
			className={`flex items-center justify-center rounded-lg p-3 bg-theme-setting-nav transition-colors ${stateClasses} ${interactionClasses}`}
		>
			<ProAvatarFrame isPro userId="" frameId={frameId}>
				<ClanIconCircle size="md" logo={logo} initial={initial} />
			</ProAvatarFrame>
		</button>
	);
};

type BadgeDraftTileProps = {
	index: number;
	draft: BadgeDraft;
	selected: boolean;
	hasError: boolean;
	fallbackLabel: string;
	onSelect: (index: number) => void;
};

const BadgeDraftTile = memo(({ index, draft, selected, hasError, fallbackLabel, onSelect }: BadgeDraftTileProps) => {
	const handleClick = useCallback(() => {
		onSelect(index);
	}, [index, onSelect]);

	const normalizedName = normalizeClanBadgeName(draft.name);
	const stateClasses = hasError
		? 'ring-2 ring-red-500 bg-item-theme'
		: selected
			? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme'
			: 'border border-theme-primary bg-theme-setting-nav bg-item-theme-hover';

	return (
		<button
			type="button"
			aria-pressed={selected}
			data-testid={`clan-badge-tile-${index}`}
			onClick={handleClick}
			className={`inline-flex items-center justify-center rounded-lg px-3 py-2 transition-colors cursor-pointer ${stateClasses}`}
		>
			{normalizedName ? (
				<ClanBadgeChip badge={{ name: normalizedName, icon: draft.icon, color: draft.color }} />
			) : (
				<ClanBadgeChip badge={{ name: fallbackLabel }} className="opacity-60" />
			)}
		</button>
	);
});

type BadgeColorSwatchProps = {
	colorId: number;
	label: string;
	iconId: number;
	selected: boolean;
	disabled: boolean;
	onSelect: (colorId: number) => void;
};

const BadgeColorSwatch = memo(({ colorId, label, iconId, selected, disabled, onSelect }: BadgeColorSwatchProps) => {
	const handleClick = useCallback(() => {
		onSelect(colorId);
	}, [colorId, onSelect]);

	const stateClasses = selected
		? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme'
		: 'border border-theme-primary bg-theme-setting-nav';
	const interactionClasses = disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer bg-item-theme-hover';

	return (
		<button
			type="button"
			disabled={disabled}
			aria-pressed={selected}
			aria-label={label}
			onClick={disabled ? undefined : handleClick}
			className={`inline-flex items-center justify-center rounded-lg p-1.5 transition-colors ${stateClasses} ${interactionClasses}`}
		>
			<ClanBadgeChip badge={{ name: label, icon: iconId || DEFAULT_SWATCH_ICON_ID, color: colorId }} />
		</button>
	);
});

type BadgeIconTileProps = {
	iconId: number;
	iconKey: ClanBadgeIconKey;
	selected: boolean;
	disabled: boolean;
	onSelect: (iconId: number) => void;
};

const BadgeIconTile = memo(({ iconId, iconKey, selected, disabled, onSelect }: BadgeIconTileProps) => {
	const handleClick = useCallback(() => {
		onSelect(iconId);
	}, [onSelect, iconId]);

	const stateClasses = selected ? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme' : 'border-theme-primary';
	const interactionClasses = disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer bg-item-theme-hover';
	const iconStyle = clanBadgeIconStyle(iconId);

	return (
		<button
			type="button"
			disabled={disabled}
			aria-pressed={selected}
			aria-label={iconKey}
			onClick={disabled ? undefined : handleClick}
			className={`flex items-center justify-center rounded-lg p-3 bg-theme-setting-nav transition-colors ${stateClasses} ${interactionClasses}`}
		>
			{iconStyle ? <span aria-hidden="true" className="w-5 h-5 inline-block text-theme-primary-active" style={iconStyle} /> : null}
		</button>
	);
});

const ClanProSetting = () => {
	const { t } = useTranslation('clanSettings');
	const dispatch = useAppDispatch();
	const currentClan = useSelector(selectCurrentClan);
	const userProfile = useSelector(selectAllAccount);
	const savedBadgesRaw = useAppSelector((state) => selectClanBadges(state, currentClan?.clan_id));
	const isBadgeSetLoaded = savedBadgesRaw !== undefined;
	const savedBadges = savedBadgesRaw ?? EMPTY_BADGE_LIST;

	const isPro = Boolean(currentClan?.pro_plan);
	const savedFrame = currentClan?.frame ?? 0;

	const [draftFrame, setDraftFrame] = useState<number>(savedFrame);
	const [draftBadges, setDraftBadges] = useState<BadgeDraft[]>(() => toBadgeDrafts(savedBadges));
	const [selectedIndex, setSelectedIndex] = useState<number | null>(() => (savedBadges.length > 0 ? 0 : null));
	const [badgeErrors, setBadgeErrors] = useState<Record<string, string>>({});
	const [sectionError, setSectionError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState<boolean>(false);
	const isComposingRef = useRef<boolean>(false);
	const nextDraftKeyRef = useRef<number>(0);
	const draftBadgesRef = useRef<BadgeDraft[]>(draftBadges);
	draftBadgesRef.current = draftBadges;
	const prevSavedRef = useRef({ clanId: currentClan?.clan_id, badges: savedBadgesRaw });

	useClanBadgesInView(currentClan?.clan_id ? [currentClan.clan_id] : EMPTY_CLAN_IDS);

	useEffect(() => {
		setSectionError(null);
	}, [currentClan?.clan_id]);

	useEffect(() => {
		setDraftFrame(savedFrame);
	}, [currentClan?.clan_id, savedFrame]);

	useEffect(() => {
		const prev = prevSavedRef.current;
		const clanId = currentClan?.clan_id;
		if (prev.clanId === clanId && prev.badges === savedBadgesRaw) {
			return;
		}
		prevSavedRef.current = { clanId, badges: savedBadgesRaw };
		const nextBadges = savedBadgesRaw ?? EMPTY_BADGE_LIST;
		const drafts = draftBadgesRef.current;
		const editsLost =
			prev.clanId === clanId &&
			prev.badges !== undefined &&
			savedBadgesRaw !== undefined &&
			areDraftsDifferentFromSaved(drafts, prev.badges ?? EMPTY_BADGE_LIST) &&
			areDraftsDifferentFromSaved(drafts, nextBadges);
		setDraftBadges(toBadgeDrafts(nextBadges));
		setSelectedIndex(nextBadges.length > 0 ? 0 : null);
		setBadgeErrors({});
		isComposingRef.current = false;
		if (editsLost) {
			const message = t('clanPro.badge.changedByOther');
			setSectionError(message);
			dispatch(toastActions.addToast({ message, type: 'info' }));
		}
	}, [currentClan?.clan_id, savedBadgesRaw, dispatch, t]);

	const hasFrameChanges = draftFrame !== savedFrame;
	const hasBadgeChanges = useMemo(
		() => isBadgeSetLoaded && areDraftsDifferentFromSaved(draftBadges, savedBadges),
		[isBadgeSetLoaded, draftBadges, savedBadges]
	);
	const hasChanges = hasFrameChanges || hasBadgeChanges;
	const canSelectNoFrame = isPro || savedFrame > 0;
	const previewFrameId: AvatarFrameId | undefined = draftFrame >= 1 && draftFrame <= CLAN_FRAMES.length ? CLAN_FRAMES[draftFrame - 1] : undefined;
	const clanInitial = (currentClan?.clan_name || '').trim().charAt(0).toUpperCase();
	const sampleName = userProfile?.user?.display_name || userProfile?.user?.username || t('clanPro.badge.sampleName');
	const selectedBadge = selectedIndex !== null ? draftBadges[selectedIndex] : undefined;
	const selectedNameLength = selectedBadge ? clanBadgeNameLength(selectedBadge.name) : 0;
	const savedNameLength = clanBadgeNameLength(savedBadges.find((badge) => badge.id === selectedBadge?.id)?.name ?? '');
	const nameMaxLength = Math.max(CLAN_BADGE_NAME_MAX, savedNameLength);
	const selectedNormalizedName = selectedBadge ? normalizeClanBadgeName(selectedBadge.name) : '';
	const displayedNameError = selectedBadge
		? badgeErrors[selectedBadge.key] ||
			(!isComposingRef.current && selectedBadge.name.trim().length > 0 && !isBadgeDraftNameValid(selectedBadge, savedBadges)
				? t('clanPro.badge.invalidName')
				: null)
		: null;

	const handleSelectFrame = useCallback((frame: number) => {
		setDraftFrame(frame);
	}, []);

	const handleSelectNoFrame = useCallback(() => {
		setDraftFrame(0);
	}, []);

	const handleSelectBadgeTile = useCallback((index: number) => {
		isComposingRef.current = false;
		setSelectedIndex(index);
	}, []);

	const handleAddBadge = useCallback(() => {
		if (!isPro || draftBadges.length >= CLAN_BADGE_MAX_PER_CLAN) {
			return;
		}
		if (!isBadgeSetLoaded) {
			if (currentClan?.clan_id) {
				dispatch(clanBadgesActions.fetchClanBadges([currentClan.clan_id]));
			}
			return;
		}
		isComposingRef.current = false;
		const nextKey = `new-${++nextDraftKeyRef.current}`;
		const nextIndex = draftBadges.length;
		setDraftBadges((prev) => [
			...prev,
			{
				key: nextKey,
				id: '0',
				name: '',
				icon: CLAN_BADGE_ICON_NONE,
				color: CLAN_BADGE_COLOR_NEUTRAL
			}
		]);
		setSelectedIndex(nextIndex);
		setSectionError(null);
	}, [isPro, isBadgeSetLoaded, draftBadges.length, currentClan?.clan_id, dispatch]);

	const updateSelectedDraftName = useCallback(
		(nextName: string) => {
			if (selectedIndex === null) {
				return;
			}
			const editedKey = selectedBadge?.key;
			setDraftBadges((prev) => prev.map((badge, index) => (index === selectedIndex ? { ...badge, name: nextName } : badge)));
			if (editedKey) {
				setBadgeErrors((prev) => {
					if (!prev[editedKey]) {
						return prev;
					}
					const { [editedKey]: _removed, ...rest } = prev;
					return rest;
				});
			}
			setSectionError(null);
		},
		[selectedIndex, selectedBadge?.key]
	);

	const handleNameCompositionStart = useCallback(() => {
		isComposingRef.current = true;
	}, []);

	const handleNameChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const nativeComposing = Boolean((event.nativeEvent as { isComposing?: boolean } | undefined)?.isComposing);
			const nextValue =
				isComposingRef.current || nativeComposing ? event.target.value : sanitizeClanBadgeNameInput(event.target.value, nameMaxLength);
			updateSelectedDraftName(nextValue);
		},
		[nameMaxLength, updateSelectedDraftName]
	);

	const handleNameCompositionEnd = useCallback(
		(event: CompositionEvent<HTMLInputElement>) => {
			isComposingRef.current = false;
			updateSelectedDraftName(sanitizeClanBadgeNameInput(event.currentTarget.value, nameMaxLength));
		},
		[nameMaxLength, updateSelectedDraftName]
	);

	const handleSelectColor = useCallback(
		(colorId: number) => {
			if (selectedIndex === null) {
				return;
			}
			setDraftBadges((prev) => prev.map((badge, index) => (index === selectedIndex ? { ...badge, color: colorId } : badge)));
			setSectionError(null);
		},
		[selectedIndex]
	);

	const handleSelectIcon = useCallback(
		(iconId: number) => {
			if (selectedIndex === null) {
				return;
			}
			setDraftBadges((prev) => prev.map((badge, index) => (index === selectedIndex ? { ...badge, icon: iconId } : badge)));
			setSectionError(null);
		},
		[selectedIndex]
	);

	const handleSelectNoIcon = useCallback(() => {
		handleSelectIcon(CLAN_BADGE_ICON_NONE);
	}, [handleSelectIcon]);

	const handleRemoveBadge = useCallback(() => {
		if (selectedIndex === null) {
			return;
		}
		isComposingRef.current = false;
		const removed = draftBadges[selectedIndex];
		const nextDrafts = draftBadges.filter((_, index) => index !== selectedIndex);
		setDraftBadges(nextDrafts);
		setSelectedIndex(nextDrafts.length === 0 ? null : Math.min(selectedIndex, nextDrafts.length - 1));
		if (removed) {
			setBadgeErrors((prev) => {
				if (!prev[removed.key]) {
					return prev;
				}
				const { [removed.key]: _removed, ...rest } = prev;
				return rest;
			});
		}
		setSectionError(null);
	}, [draftBadges, selectedIndex]);

	const handleReset = useCallback(() => {
		isComposingRef.current = false;
		setDraftFrame(savedFrame);
		setDraftBadges(toBadgeDrafts(savedBadges));
		setSelectedIndex(savedBadges.length > 0 ? 0 : null);
		setBadgeErrors({});
		setSectionError(null);
	}, [savedFrame, savedBadges]);

	const handleSave = useCallback(async () => {
		if (!currentClan?.clan_id || isSaving) {
			return;
		}
		setSectionError(null);
		const shouldSaveBadges = isBadgeSetLoaded && hasBadgeChanges;
		if (shouldSaveBadges) {
			const invalidErrors: Record<string, string> = {};
			let firstInvalidIndex: number | null = null;
			draftBadges.forEach((badge, index) => {
				if (!isBadgeDraftNameValid(badge, savedBadges)) {
					invalidErrors[badge.key] = t('clanPro.badge.invalidName');
					if (firstInvalidIndex === null) {
						firstInvalidIndex = index;
					}
				}
			});
			if (firstInvalidIndex !== null) {
				setBadgeErrors(invalidErrors);
				setSelectedIndex(firstInvalidIndex);
				return;
			}
		}

		setIsSaving(true);
		try {
			if (hasFrameChanges) {
				try {
					const request: MezonUpdateClanDescBody = {
						prevent_anonymous: !!currentClan.prevent_anonymous,
						welcome_channel_id: currentClan.welcome_channel_id ?? '',
						frame: draftFrame
					};
					await dispatch(clansActions.updateClan({ clan_id: currentClan.clan_id, request })).unwrap();
				} catch {
					dispatch(toastActions.addToast({ message: t('clanPro.saveFailed'), type: 'error' }));
					return;
				}
			}
			if (shouldSaveBadges) {
				try {
					await dispatch(
						clanBadgesActions.updateClanBadges({
							clanId: currentClan.clan_id,
							badges: draftBadges.map((badge) => ({
								id: badge.id,
								name: normalizeClanBadgeName(badge.name),
								icon: badge.icon,
								color: badge.color
							}))
						})
					).unwrap();
				} catch (error) {
					const reason = classifyClanBadgeSaveError(error);
					if (reason === 'invalidName') {
						const message = t('clanPro.badge.invalidName');
						setSectionError(message);
						dispatch(toastActions.addToast({ message, type: 'error' }));
					} else if (reason === 'notPro') {
						const message = t('clanPro.badge.needsPro');
						setSectionError(message);
						dispatch(toastActions.addToast({ message, type: 'error' }));
					} else if (reason === 'notFound') {
						const message = t('clanPro.badge.changedByOther');
						setSectionError(message);
						dispatch(toastActions.addToast({ message, type: 'error' }));
						setDraftBadges(toBadgeDrafts(savedBadges));
						setSelectedIndex(savedBadges.length > 0 ? 0 : null);
						dispatch(clanBadgesActions.fetchClanBadges([currentClan.clan_id]));
					} else {
						dispatch(toastActions.addToast({ message: t('clanPro.badge.saveFailed'), type: 'error' }));
					}
					return;
				}
			}
			dispatch(toastActions.addToast({ message: hasFrameChanges ? t('clanPro.saved') : t('clanPro.badge.saved'), type: 'success' }));
		} finally {
			setIsSaving(false);
		}
	}, [currentClan, draftFrame, draftBadges, isBadgeSetLoaded, savedBadges, hasFrameChanges, hasBadgeChanges, isSaving, dispatch, t]);

	const noFrameStateClasses = draftFrame === 0 ? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme' : 'border-theme-primary';
	const noFrameInteractionClasses = canSelectNoFrame ? 'cursor-pointer bg-item-theme-hover' : 'opacity-50 cursor-not-allowed';
	const noIconStateClasses =
		selectedBadge?.icon === CLAN_BADGE_ICON_NONE ? 'ring-2 ring-[var(--bg-button-primary,#5865f2)] bg-item-theme' : 'border-theme-primary';
	const noIconInteractionClasses = isPro ? 'cursor-pointer bg-item-theme-hover' : 'opacity-50 cursor-not-allowed';
	const canAddBadge = isPro && isBadgeSetLoaded && draftBadges.length < CLAN_BADGE_MAX_PER_CLAN;
	const addButtonClasses = canAddBadge ? 'cursor-pointer bg-item-theme-hover' : 'opacity-50 cursor-not-allowed';

	return (
		<div className="h-full pb-24">
			<h3 className="text-base font-semibold text-theme-primary-active mb-1">{t('clanPro.title')}</h3>
			<p className="text-sm text-theme-primary mb-6">{t('clanPro.description')}</p>

			{!isPro && (
				<div className="mb-6 rounded-lg border-theme-primary bg-item-theme px-4 py-3 text-sm text-theme-primary">{t('clanPro.notPro')}</div>
			)}

			<div className="p-6 mb-6 rounded-lg bg-item-theme border-theme-primary flex items-center justify-center">
				<ProAvatarFrame isPro={Boolean(previewFrameId)} userId="" frameId={previewFrameId} animated>
					<ClanIconCircle size="lg" logo={currentClan?.logo} initial={clanInitial} />
				</ProAvatarFrame>
			</div>

			<div className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] md:grid-cols-5 gap-3">
				<button
					type="button"
					disabled={!canSelectNoFrame}
					aria-pressed={draftFrame === 0}
					onClick={canSelectNoFrame ? handleSelectNoFrame : undefined}
					className={`flex flex-col items-center justify-center gap-2 rounded-lg p-3 bg-theme-setting-nav transition-colors ${noFrameStateClasses} ${noFrameInteractionClasses}`}
				>
					<ClanIconCircle size="md" logo={currentClan?.logo} initial={clanInitial} />
					<span className="text-xs text-theme-primary truncate max-w-full">{t('clanPro.noFrame')}</span>
				</button>

				{CLAN_FRAMES.map((frameId, idx) => (
					<FrameTile
						key={frameId}
						frameId={frameId}
						frameValue={idx + 1}
						selected={draftFrame === idx + 1}
						disabled={!isPro}
						logo={currentClan?.logo}
						initial={clanInitial}
						onSelect={handleSelectFrame}
					/>
				))}
			</div>

			<div className="mt-8 pt-8 border-t-theme-primary">
				<h3 className="text-base font-semibold text-theme-primary-active mb-1">{t('clanPro.badge.title')}</h3>
				<p className="text-sm text-theme-primary mb-6">{t('clanPro.badge.description')}</p>

				{sectionError && (
					<p role="alert" className="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-500 font-medium">
						{sectionError}
					</p>
				)}

				<div className="flex flex-wrap items-center gap-2.5 mb-6">
					{draftBadges.map((draft, index) => (
						<BadgeDraftTile
							key={draft.key}
							index={index}
							draft={draft}
							selected={selectedIndex === index}
							hasError={Boolean(badgeErrors[draft.key])}
							fallbackLabel={t('clanPro.badge.newBadge')}
							onSelect={handleSelectBadgeTile}
						/>
					))}

					{draftBadges.length < CLAN_BADGE_MAX_PER_CLAN && (
						<button
							type="button"
							disabled={!isPro}
							aria-busy={isPro && !isBadgeSetLoaded ? true : undefined}
							onClick={isPro ? handleAddBadge : undefined}
							className={`inline-flex items-center justify-center rounded-lg border border-dashed border-theme-primary px-3 py-2 text-xs font-semibold text-theme-primary transition-colors ${addButtonClasses}`}
						>
							{t('clanPro.badge.add')}
						</button>
					)}
				</div>

				{selectedBadge && (
					<div className="rounded-lg border border-theme-primary bg-item-theme/40 p-4">
						<div className="p-4 mb-6 rounded-lg bg-item-theme border-theme-primary flex items-center justify-between gap-4">
							<span className="text-xs uppercase font-semibold text-theme-primary">{t('clanPro.badge.previewLabel')}</span>
							<div className="flex items-center gap-1.5 min-w-0">
								<span className="text-base font-medium text-theme-primary-active truncate">{sampleName}</span>
								<ClanBadgeChip
									badge={{
										name: selectedNormalizedName,
										icon: selectedBadge.icon,
										color: selectedBadge.color
									}}
								/>
							</div>
						</div>

						<div className="mb-6">
							<div className="flex items-center justify-between mb-2 gap-3">
								<div className="flex items-center gap-2">
									<label htmlFor="clan-badge-name-input" className="block text-xs font-semibold uppercase text-theme-primary">
										{t('clanPro.badge.nameLabel')}
									</label>
									<span className="text-xs text-theme-primary tabular-nums">
										{selectedNameLength}/{CLAN_BADGE_NAME_MAX}
									</span>
								</div>
								<button
									type="button"
									onClick={handleRemoveBadge}
									className="text-xs font-medium text-red-500 hover:underline cursor-pointer"
								>
									{t('clanPro.badge.remove')}
								</button>
							</div>
							<input
								id="clan-badge-name-input"
								type="text"
								disabled={!isPro}
								value={selectedBadge.name}
								onChange={handleNameChange}
								onCompositionStart={handleNameCompositionStart}
								onCompositionEnd={handleNameCompositionEnd}
								placeholder={t('clanPro.badge.namePlaceholder')}
								className={`w-full max-w-xs px-3 py-2 rounded-md border border-theme-primary bg-theme-setting-nav text-theme-primary-active text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[var(--bg-button-primary,#5865f2)] ${
									isPro ? '' : 'opacity-50 cursor-not-allowed'
								}`}
							/>
							<p className="mt-1.5 text-xs text-theme-primary">{t('clanPro.badge.nameHint')}</p>
							{displayedNameError && (
								<p role="alert" className="mt-1.5 text-xs text-red-500 font-medium">
									{displayedNameError}
								</p>
							)}
						</div>

						<div className="mb-6">
							<span className="block text-xs font-semibold uppercase text-theme-primary mb-2">{t('clanPro.badge.colorLabel')}</span>
							<div className="flex flex-wrap gap-2">
								{COLOR_SWATCHES.map((swatch) => (
									<BadgeColorSwatch
										key={swatch.key}
										colorId={swatch.id}
										label={t(`clanPro.badge.colors.${swatch.key}`)}
										iconId={selectedBadge.icon}
										selected={selectedBadge.color === swatch.id}
										disabled={!isPro}
										onSelect={handleSelectColor}
									/>
								))}
							</div>
						</div>

						<div>
							<span className="block text-xs font-semibold uppercase text-theme-primary mb-2">{t('clanPro.badge.iconLabel')}</span>
							<div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] sm:grid-cols-7 gap-2.5">
								<button
									type="button"
									disabled={!isPro}
									aria-pressed={selectedBadge.icon === CLAN_BADGE_ICON_NONE}
									onClick={isPro ? handleSelectNoIcon : undefined}
									className={`flex items-center justify-center rounded-lg p-3 bg-theme-setting-nav transition-colors ${noIconStateClasses} ${noIconInteractionClasses}`}
								>
									<span className="text-[11px] leading-tight text-center text-theme-primary">{t('clanPro.badge.noIcon')}</span>
								</button>

								{CLAN_BADGE_ICONS.map((entry) => (
									<BadgeIconTile
										key={entry.key}
										iconId={entry.id}
										iconKey={entry.key}
										selected={selectedBadge.icon === entry.id}
										disabled={!isPro}
										onSelect={handleSelectIcon}
									/>
								))}
							</div>
						</div>
					</div>
				)}
			</div>

			{hasChanges && <ModalSaveChanges onSave={handleSave} onReset={handleReset} disableSave={isSaving} />}
		</div>
	);
};

export default ClanProSetting;
