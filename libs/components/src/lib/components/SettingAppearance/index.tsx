import { useApp, useAuth } from '@mezon/core';
import { accountActions, clansActions, selectAccountProPlan, selectTheme, toastActions, useAppDispatch, walletActions } from '@mezon/store';
import type { CustomThemeSpecV1, StandardThemeName } from '@mezon/themes';
import {
	DEFAULT_STANDARD_THEME,
	QUY_DAO_PRESETS,
	ThemeManager,
	deriveCustomTheme,
	dismissExpiredFallbackNotice,
	isCustomThemeId,
	loadCustomThemeStore,
	removeCustomTheme,
	upsertCustomTheme
} from '@mezon/themes';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { USER_PRO_PLAN_MIN_PRICE, USER_PRO_PLAN_PRICE } from '@mezon/utils';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import BenefitModal, { type BenefitPlanId, type CouponValidationResult } from '../BenefitModal';
import { getCouponFailureKey } from '../BenefitModal/couponError';
import { ProMarkSvg } from '../ProfileBadges';
import IconMotionSwitch from './IconMotionSwitch';
import ProModStudio, { UnsavedChangesBar } from './ProModStudio';
import SurfaceMaterialSection from './SurfaceMaterialSection';
import TestThemeBlock from './TestThemeBlock';
import ThemeOptions from './ThemeOptions';

interface SettingAppearanceProps {
	menuIsOpen: boolean;
}

type StudioTopTab = 'presets' | 'mod';

function cloneSpec(spec: CustomThemeSpecV1): CustomThemeSpecV1 {
	return JSON.parse(JSON.stringify(spec)) as CustomThemeSpecV1;
}

function getSpecForThemeId(themeId: string, savedThemes: CustomThemeSpecV1[]): CustomThemeSpecV1 {
	if (isCustomThemeId(themeId)) {
		const id = themeId.slice(7);
		const found = savedThemes.find((m) => m.id === id);
		if (found) return cloneSpec(found);
	}
	const preset = QUY_DAO_PRESETS.find((p) => p.key === themeId) ?? QUY_DAO_PRESETS[0];
	return cloneSpec(preset.spec);
}

const SettingAppearance = (_props: SettingAppearanceProps) => {
	const { t, i18n } = useTranslation(['common', 'userProfile']);
	const dispatch = useAppDispatch();
	const { userProfile } = useAuth();
	const userId = userProfile?.user?.id || null;
	const isPro = useSelector(selectAccountProPlan);
	const appearanceTheme = useSelector(selectTheme);
	const { setAppearanceTheme } = useApp();

	const [storeSnapshot, setStoreSnapshot] = useState(() => loadCustomThemeStore(userId));
	const [studioTab, setStudioTab] = useState<StudioTopTab>(() => (isCustomThemeId(appearanceTheme) ? 'mod' : 'presets'));
	const [editingSpec, setEditingSpec] = useState<CustomThemeSpecV1>(() => getSpecForThemeId(appearanceTheme, storeSnapshot.customThemes));
	const [isDirtyDraft, setIsDirtyDraft] = useState(false);
	const [isTryOnPreview, setIsTryOnPreview] = useState(false);
	const [isBuyingUserPro, setIsBuyingUserPro] = useState(false);
	const [unsavedAlertTick, setUnsavedAlertTick] = useState(0);
	const [isUnsavedAlerting, setIsUnsavedAlerting] = useState(false);
	const unsavedAlertTimerRef = useRef<number | null>(null);

	const committedThemeRef = useRef(appearanceTheme);
	committedThemeRef.current = appearanceTheme;
	const previewActiveRef = useRef(false);
	previewActiveRef.current = isTryOnPreview || isDirtyDraft;
	const editingSpecRef = useRef(editingSpec);
	editingSpecRef.current = editingSpec;

	useEffect(() => {
		ThemeManager.setActiveUserId(userId);
		const fresh = loadCustomThemeStore(userId);
		setStoreSnapshot(fresh);
		if (!previewActiveRef.current) {
			setEditingSpec(getSpecForThemeId(committedThemeRef.current, fresh.customThemes));
		}
	}, [userId, isPro, appearanceTheme]);

	useEffect(() => {
		if (!isDirtyDraft && !isTryOnPreview) {
			setEditingSpec(getSpecForThemeId(appearanceTheme, storeSnapshot.customThemes));
		}
	}, [appearanceTheme, isDirtyDraft, isTryOnPreview, storeSnapshot.customThemes]);

	useEffect(() => {
		if (isPro && isTryOnPreview) {
			setIsTryOnPreview(false);
		}
	}, [isPro, isTryOnPreview]);

	useEffect(() => {
		return () => {
			if (unsavedAlertTimerRef.current !== null) {
				window.clearTimeout(unsavedAlertTimerRef.current);
			}
			if (previewActiveRef.current || ThemeManager.isPreviewActive()) {
				ThemeManager.clearPreviewSpec(committedThemeRef.current);
			}
		};
	}, []);

	const notify = useCallback(
		(message: string, type: 'success' | 'info' | 'error' = 'info') => {
			dispatch(toastActions.addToast({ message, type }));
		},
		[dispatch]
	);

	const proPlanRecipientUserId = process.env.NX_PRO_PLAN_RECIPIENT_ID?.trim() ?? '';

	const handleBuyUserProPlan = useCallback(async (): Promise<boolean> => {
		const senderUserId = userProfile?.user?.id;
		if (!senderUserId || isPro || isBuyingUserPro) return false;
		if (!proPlanRecipientUserId || USER_PRO_PLAN_PRICE < USER_PRO_PLAN_MIN_PRICE) {
			notify(t('userProfile:statusProfile.userProPlan.purchaseUnavailable'), 'error');
			return false;
		}
		setIsBuyingUserPro(true);
		try {
			const result = await dispatch(
				walletActions.buyUserProPlan({
					senderUserId,
					senderUsername: userProfile?.user?.username || '',
					recipientUserId: proPlanRecipientUserId
				})
			);
			if (walletActions.buyUserProPlan.fulfilled.match(result)) {
				notify(t('userProfile:statusProfile.userProPlan.purchaseSubmitted'), 'success');
				return true;
			}
			return false;
		} finally {
			setIsBuyingUserPro(false);
		}
	}, [dispatch, isBuyingUserPro, isPro, notify, proPlanRecipientUserId, t, userProfile?.user?.id, userProfile?.user?.username]);

	const handleApplyUserProCoupon = useCallback(
		async (_plan: BenefitPlanId, couponCode: string): Promise<CouponValidationResult> => {
			const result = await dispatch(clansActions.applyCouponPro({ clanId: undefined, code: couponCode }));
			const success = clansActions.applyCouponPro.fulfilled.match(result);
			if (success) dispatch(accountActions.setUserProPlan(true));
			const messageKey = success ? 'couponApplied' : getCouponFailureKey(result.payload ?? result.error);
			return {
				success,
				message: t(`userProfile:statusProfile.userProPlan.${messageKey}`)
			};
		},
		[dispatch, t]
	);

	const [openUserBenefitModal, closeUserBenefitModal] = useModal(
		() => (
			<BenefitModal
				open
				onClose={closeUserBenefitModal}
				availablePlans={['user']}
				activePlans={{ user: Boolean(isPro) }}
				couponPlans={['user']}
				onConfirmPlan={handleBuyUserProPlan}
				onApplyCoupon={handleApplyUserProCoupon}
				getConfirmation={(_plan, action) => {
					const price = new Intl.NumberFormat(i18n.language).format(USER_PRO_PLAN_PRICE);
					return {
						title: t(
							action === 'coupon'
								? 'userProfile:statusProfile.userProPlan.couponTitle'
								: 'userProfile:statusProfile.userProPlan.confirmTitle'
						),
						message: t(
							action === 'coupon'
								? 'userProfile:statusProfile.userProPlan.couponMessage'
								: 'userProfile:statusProfile.userProPlan.confirmMessage',
							{
								price,
								userName: userProfile?.user?.username || t('userProfile:statusProfile.userProPlan.yourAccount')
							}
						),
						highlightTerms: action === 'purchase' ? [price] : undefined,
						buttonName: t(
							action === 'coupon'
								? 'userProfile:statusProfile.userProPlan.couponConfirmButton'
								: 'userProfile:statusProfile.userProPlan.confirmButton'
						),
						processingButtonName: t(
							action === 'coupon'
								? 'userProfile:statusProfile.userProPlan.couponProcessing'
								: 'userProfile:statusProfile.userProPlan.processing'
						),
						buttonColor: 'btn-primary btn-primary-hover'
					};
				}}
			/>
		),
		[handleApplyUserProCoupon, handleBuyUserProPlan, i18n.language, isPro, t, userProfile?.user?.username]
	);

	const clearUnsavedAlert = useCallback(() => {
		if (unsavedAlertTimerRef.current !== null) {
			window.clearTimeout(unsavedAlertTimerRef.current);
			unsavedAlertTimerRef.current = null;
		}
		setIsUnsavedAlerting(false);
	}, []);

	const triggerUnsavedAlert = useCallback(() => {
		setUnsavedAlertTick((prev) => prev + 1);
		setIsUnsavedAlerting(true);
		if (unsavedAlertTimerRef.current !== null) {
			window.clearTimeout(unsavedAlertTimerRef.current);
		}
		unsavedAlertTimerRef.current = window.setTimeout(() => {
			setIsUnsavedAlerting(false);
			unsavedAlertTimerRef.current = null;
		}, 950);
	}, []);

	const handleSelectStandardTheme = useCallback(
		(themeName: StandardThemeName) => {
			if (isDirtyDraft) {
				triggerUnsavedAlert();
				return;
			}
			ThemeManager.clearPreviewSpec(themeName);
			clearUnsavedAlert();
			setIsDirtyDraft(false);
			setIsTryOnPreview(false);
			setAppearanceTheme(themeName);
			setStoreSnapshot(loadCustomThemeStore(userId));
		},
		[clearUnsavedAlert, isDirtyDraft, setAppearanceTheme, triggerUnsavedAlert, userId]
	);

	const handleResetDefault = useCallback(() => {
		ThemeManager.clearPreviewSpec(DEFAULT_STANDARD_THEME);
		clearUnsavedAlert();
		setIsDirtyDraft(false);
		setIsTryOnPreview(false);
		setAppearanceTheme(DEFAULT_STANDARD_THEME);
		setStoreSnapshot(loadCustomThemeStore(userId));
		notify(t('themeStudio.resetSuccess'), 'success');
	}, [clearUnsavedAlert, notify, setAppearanceTheme, t, userId]);

	const handleEditSpec = useCallback(
		(mutator: (draft: CustomThemeSpecV1) => void) => {
			const next = cloneSpec(editingSpecRef.current);
			if (!next.id.startsWith('mod_')) {
				next.id = `mod_${Math.random().toString(36).slice(2, 8)}`;
				next.name = `${next.name} Mod`.slice(0, 32);
			}
			mutator(next);
			next.updatedAt = Date.now();
			setEditingSpec(next);
			ThemeManager.applyPreviewSpec(next);
			setIsDirtyDraft(true);
			if (!isPro) setIsTryOnPreview(true);
		},
		[isPro]
	);

	const handleCreateNewDraft = useCallback(
		(template?: CustomThemeSpecV1) => {
			const base = cloneSpec(template ?? editingSpec);
			base.id = `mod_${Math.random().toString(36).slice(2, 8)}`;
			if (!template) {
				base.name = `Mod #${storeSnapshot.customThemes.length + 1}`;
			}
			base.updatedAt = Date.now();
			setEditingSpec(base);
			setIsDirtyDraft(true);
			setStudioTab('mod');
			if (!isPro) setIsTryOnPreview(true);
			ThemeManager.applyPreviewSpec(base);
		},
		[editingSpec, isPro, storeSnapshot.customThemes.length]
	);

	const handleDuplicateDraft = useCallback(() => {
		const copy = cloneSpec(editingSpec);
		copy.id = `mod_${Math.random().toString(36).slice(2, 8)}`;
		copy.name = `${copy.name} Copy`.slice(0, 32);
		copy.updatedAt = Date.now();
		setEditingSpec(copy);
		setIsDirtyDraft(true);
		if (!isPro) setIsTryOnPreview(true);
		ThemeManager.applyPreviewSpec(copy);
	}, [editingSpec, isPro]);

	const handleDiscardDraft = useCallback(() => {
		clearUnsavedAlert();
		setIsDirtyDraft(false);
		setIsTryOnPreview(false);
		ThemeManager.clearPreviewSpec(appearanceTheme);
		setEditingSpec(getSpecForThemeId(appearanceTheme, storeSnapshot.customThemes));
	}, [appearanceTheme, clearUnsavedAlert, storeSnapshot.customThemes]);

	const handleSelectSavedSlot = useCallback(
		(mod: CustomThemeSpecV1) => {
			if (editingSpec.id !== mod.id && isDirtyDraft) {
				triggerUnsavedAlert();
				return;
			}
			const copy = cloneSpec(mod);
			setEditingSpec(copy);
			clearUnsavedAlert();
			setIsDirtyDraft(false);
			if (isPro) {
				setIsTryOnPreview(false);
				setAppearanceTheme(`custom:${mod.id}`);
			} else {
				setIsTryOnPreview(true);
				ThemeManager.applyPreviewSpec(copy);
			}
		},
		[clearUnsavedAlert, editingSpec.id, isDirtyDraft, isPro, setAppearanceTheme, triggerUnsavedAlert]
	);

	const handleSaveApply = useCallback(() => {
		if (!isPro) {
			openUserBenefitModal();
			return;
		}
		const candidate = cloneSpec(editingSpec);
		if (!candidate.id.startsWith('mod_')) {
			candidate.id = `mod_${Math.random().toString(36).slice(2, 8)}`;
		}
		const result = upsertCustomTheme(candidate, userId);
		if (!result.ok || !result.saved) {
			notify(result.error || 'Failed to save theme.', 'error');
			return;
		}
		const nextThemeId = `custom:${result.saved.id}`;
		clearUnsavedAlert();
		setStoreSnapshot(result.store);
		setEditingSpec(cloneSpec(result.saved));
		setIsDirtyDraft(false);
		setIsTryOnPreview(false);
		setAppearanceTheme(nextThemeId);
		void ThemeManager.loadTheme(nextThemeId, false);
		notify(t('themeStudio.savedSuccess', { name: result.saved.name }), 'success');
	}, [clearUnsavedAlert, editingSpec, isPro, notify, openUserBenefitModal, setAppearanceTheme, t, userId]);

	const handleDeleteSaved = useCallback(
		(modId: string) => {
			if (!isPro) {
				openUserBenefitModal();
				return;
			}
			const updated = removeCustomTheme(modId, userId);
			setStoreSnapshot(updated);
			setIsDirtyDraft(false);
			setIsTryOnPreview(false);
			const fallback = updated.lastStandardTheme || DEFAULT_STANDARD_THEME;
			const nextThemeId = appearanceTheme === `custom:${modId}` ? fallback : appearanceTheme;
			if (appearanceTheme === `custom:${modId}`) {
				setAppearanceTheme(fallback);
			} else {
				ThemeManager.clearPreviewSpec(appearanceTheme);
			}
			setEditingSpec(getSpecForThemeId(nextThemeId, updated.customThemes));
			notify(t('themeStudio.deletedSuccess'), 'info');
		},
		[appearanceTheme, isPro, notify, openUserBenefitModal, setAppearanceTheme, t, userId]
	);

	const handleImportSpec = useCallback(
		(spec: CustomThemeSpecV1) => {
			const imported = cloneSpec(spec);
			imported.id = `mod_${Math.random().toString(36).slice(2, 8)}`;
			setEditingSpec(imported);
			setIsDirtyDraft(true);
			setStudioTab('mod');
			if (!isPro) setIsTryOnPreview(true);
			ThemeManager.applyPreviewSpec(imported);
			notify(t('themeStudio.importSuccess', { name: imported.name }), 'success');
		},
		[isPro, notify, t]
	);

	const derivedPreview = useMemo(() => deriveCustomTheme(editingSpec), [editingSpec]);

	const showTryOnBanner = isTryOnPreview && !isPro;
	const showExpiryNotice = storeSnapshot.expiredFallbackNotice && !isPro && !showTryOnBanner;
	const fallbackPresetLabel = useMemo(() => {
		const preset = QUY_DAO_PRESETS.find((p) => p.key === storeSnapshot.lastStandardTheme) ?? QUY_DAO_PRESETS[0];
		return t(`themeOptions.${preset.key}`, { defaultValue: preset.name });
	}, [storeSnapshot.lastStandardTheme, t]);

	return (
		<div className={`w-full min-w-0 flex flex-col text-sm gap-4 ${isDirtyDraft ? 'pb-16' : ''}`} data-testid="setting-appearance-root">
			<div className="flex items-start justify-between gap-3 flex-wrap">
				<div>
					<h1 className="font-bold text-xl text-[var(--mz-t1,var(--text-theme-message))] flex items-center gap-2">
						<MezonIcon icon={MzIcons20.mzPalette} className="text-[var(--mz-accent-ink,var(--mz-accent))]" />
						<span>{t('appearance')}</span>
					</h1>
					<p className="text-xs text-[var(--mz-muted,var(--text-muted))] mt-0.5">{t('themeStudio.subtitle')}</p>
				</div>
				<button
					type="button"
					data-testid="mz-reset-default-btn"
					onClick={handleResetDefault}
					className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
					style={{
						background: 'var(--mz-hover, var(--bg-hover))',
						borderColor: 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<MezonIcon icon={MzIcons16.mzRefresh} />
					<span>{t('themeStudio.resetDefault')}</span>
				</button>
			</div>

			{showTryOnBanner && (
				<div
					data-testid="mz-tryon-banner"
					className="rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap text-xs"
					style={{ background: '#5c0f97', color: '#ffffff' }}
				>
					<div className="flex items-center gap-2 flex-1 min-w-[220px]">
						<MezonIcon icon={MzIcons16.mzSparkles} className="shrink-0" />
						<span>{t('themeStudio.tryOnBanner')}</span>
					</div>
					<div className="flex items-center gap-2 shrink-0">
						<button
							type="button"
							data-testid="mz-tryon-upgrade-btn"
							onClick={openUserBenefitModal}
							className="px-3 py-1 rounded-full font-bold cursor-pointer"
							style={{ background: '#ffffff', color: '#49007c' }}
						>
							{t('themeStudio.upgradePro')}
						</button>
						<button
							type="button"
							data-testid="mz-tryon-exit-btn"
							onClick={handleDiscardDraft}
							className="px-3 py-1 rounded-full font-semibold cursor-pointer"
							style={{ background: 'rgba(255, 255, 255, 0.16)', color: '#ffffff' }}
						>
							{t('themeStudio.exitTryOn')}
						</button>
					</div>
				</div>
			)}

			{showExpiryNotice && (
				<div
					data-testid="mz-expiry-notice"
					className="rounded-xl px-4 py-3 border flex items-center justify-between gap-3 flex-wrap text-xs"
					style={{
						background: 'color-mix(in srgb, var(--mz-idle, #f1bf4e) 16%, var(--mz-raised, var(--bg-modal-theme)))',
						borderColor: 'var(--mz-idle, #f1bf4e)',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<div className="flex items-start gap-2 flex-1 min-w-[220px]">
						<MezonIcon icon={MzIcons20.mzWarning} className="text-[var(--mz-idle,#f1bf4e)] shrink-0 mt-0.5" />
						<div>
							<strong>{t('themeStudio.expiryTitle')}</strong> {t('themeStudio.expiryDesc', { theme: fallbackPresetLabel })}
						</div>
					</div>
					<div className="flex items-center gap-2 shrink-0">
						<button
							type="button"
							onClick={openUserBenefitModal}
							className="px-3 py-1.5 rounded-lg font-bold cursor-pointer"
							style={{
								background: 'var(--mz-accent, var(--button-theme-primary))',
								color: 'var(--mz-on-accent, #ffffff)'
							}}
						>
							{t('themeStudio.renewPro')}
						</button>
						<button
							type="button"
							onClick={() => setStoreSnapshot(dismissExpiredFallbackNotice(userId))}
							className="px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer"
							style={{
								background: 'var(--mz-hover, var(--bg-hover))',
								borderColor: 'var(--mz-line, var(--border-primary))',
								color: 'var(--mz-t1, var(--text-theme-message))'
							}}
						>
							{t('themeStudio.dismiss')}
						</button>
					</div>
				</div>
			)}

			<TestThemeBlock spec={editingSpec} derived={derivedPreview} />

			<div className="grid grid-cols-2 gap-2" role="tablist" aria-label={t('appearance')}>
				<button
					type="button"
					role="tab"
					aria-selected={studioTab === 'presets'}
					data-testid="mz-studio-tab-presets"
					onClick={() => setStudioTab('presets')}
					className="px-3 py-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
					style={{
						background: studioTab === 'presets' ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
						borderColor: studioTab === 'presets' ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<MezonIcon icon={MzIcons16.mzPalette} />
					<span>{t('themeStudio.tabPresets')}</span>
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={studioTab === 'mod'}
					data-testid="mz-studio-tab-mod"
					onClick={() => {
						setStudioTab('mod');
					}}
					className="px-3 py-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
					style={{
						background: studioTab === 'mod' ? 'var(--mz-active, var(--bg-active-button))' : 'var(--mz-hover, var(--bg-hover))',
						borderColor: studioTab === 'mod' ? 'var(--mz-accent-ink, var(--mz-accent))' : 'var(--mz-line, var(--border-primary))',
						color: 'var(--mz-t1, var(--text-theme-message))'
					}}
				>
					<MezonIcon icon={MzIcons16.mzSliders} />
					<span>{t('themeStudio.tabMod')}</span>
					<ProMarkSvg compact />
				</button>
			</div>

			{studioTab === 'presets' ? (
				<ThemeOptions
					activeThemeOverride={isDirtyDraft || isTryOnPreview ? '' : appearanceTheme}
					onSelectStandardTheme={handleSelectStandardTheme}
				/>
			) : (
				<ProModStudio
					isPro={Boolean(isPro)}
					activeThemeId={appearanceTheme}
					savedThemes={storeSnapshot.customThemes}
					editingSpec={editingSpec}
					isDirtyDraft={isDirtyDraft}
					onEditSpec={handleEditSpec}
					onCreateNewDraft={handleCreateNewDraft}
					onDuplicateDraft={handleDuplicateDraft}
					onDiscardDraft={handleDiscardDraft}
					onSelectSavedSlot={handleSelectSavedSlot}
					onSaveApply={handleSaveApply}
					onDeleteSaved={handleDeleteSaved}
					onImportSpec={handleImportSpec}
					onRequestProUpgrade={openUserBenefitModal}
					onNotify={(msg) => notify(msg, 'info')}
					showUnsavedBar={false}
				/>
			)}

			{isDirtyDraft && (
				<UnsavedChangesBar
					isPro={Boolean(isPro)}
					alertTick={unsavedAlertTick}
					isAlerting={isUnsavedAlerting}
					onDiscard={handleDiscardDraft}
					onSave={handleSaveApply}
				/>
			)}

			<SurfaceMaterialSection />
			<IconMotionSwitch />
		</div>
	);
};

export default SettingAppearance;
export { default as ProModStudio } from './ProModStudio';
export { default as TestThemeBlock } from './TestThemeBlock';
export { default as ThemeOptions } from './ThemeOptions';
